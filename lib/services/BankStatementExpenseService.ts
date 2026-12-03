import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, format } from 'date-fns';
import { BaseService } from './BaseService';
import { AUTO_ADD_FROM_KEY } from './InboxAutomationService';
import { BankStatementLineRepository, type BankStatementLineWrite } from '@/lib/repositories/BankStatementLineRepository';
import { StatementTransactionRepository } from '@/lib/repositories/StatementTransactionRepository';
import { ExpenseRepository } from '@/lib/repositories/ExpenseRepository';
import { InboxRepository } from '@/lib/repositories/InboxRepository';
import { TransferRepository } from '@/lib/repositories/TransferRepository';
import { CategoryRepository } from '@/lib/repositories/CategoryRepository';
import { UserRepository } from '@/lib/repositories/UserRepository';
import { AppConfigRepository } from '@/lib/repositories/AppConfigRepository';
import { TagRepository } from '@/lib/repositories/TagRepository';
import { CommitmentRepository } from '@/lib/repositories/CommitmentRepository';
import { ownerUsername } from '@/lib/household';
import { matchCategoryByKeyword } from '@/lib/expenses/categoryMatcher';
import { categoryFromHistory } from '@/lib/expenses/merchantHistory';
import { AUTO_TAG_NAME } from '@/lib/expenses/autoTag';
import { findCommitment } from '@/lib/cashflow/commitments';
import { accountAliases, matchStatementLines, type StatementAccountLines } from '@/lib/inbox/automation/statementNarration';
import {
  findLineAlert,
  matchStatementLine,
  statementDescription,
  statementMerchant,
  STATEMENT_MATCH_WINDOW_DAYS,
  type LineAlert,
} from '@/lib/statements/reconcile';
import { readBankDebit } from '@/lib/statements/bankDebits';
import type { StatementLine } from '@/lib/statements/accountStatements';
import { parseAppDate, toAppTimezoneDate } from '@/lib/utils/dateUtils';
import type { InboxOwner, InboxTransactionData, StatementTransactionStatus } from '@/types';

export interface BankExpenseInput {
  /** The statement email. */
  inboxItemId: string;
  /** Whose account it is, and whose expenses new lines become. */
  owner: InboxOwner;
  /** "Kotak Bank", as its alerts name it. */
  bank: string;
  /** Accounts whose every line reconciled. */
  accounts: readonly StatementAccountLines[];
  now?: Date;
}

export type BankExpenseOutcome =
  | { status: 'reconciled'; counts: Record<StatementTransactionStatus, number>; added: number }
  | { status: 'skipped'; reason: string };

const shiftDays = (date: string, days: number) => format(addDays(parseAppDate(date), days), 'yyyy-MM-dd');
const isDuplicateKey = (error: unknown) => error instanceof Error && /duplicate key/i.test(error.message);

/**
 * Adds the spending a bank-account statement shows and nothing else recorded. Kotak emails
 * no alert for most UPI spends, so for its account the statement is the only record of them.
 *
 * Each debit line, in order:
 *  - a transfer (waiting or confirmed) that is this line → *ignored*: money moved, not spent;
 *  - a narration that says where the money went that is not a purchase — the other member,
 *    a card bill, tax, cash, an investment, the owner's own account or deposit — → *ignored*;
 *  - a commitment's payment (premium, EMI) → *ignored*: recorded against the commitment;
 *  - an expense of the same amount within three days → *matched*, and it gains how it was paid;
 *  - this account's alert for it, already decided by automation or a person → *ignored*;
 *    one not decided yet → *unmatched*, for automation to decide;
 *  - otherwise, from the auto-add cut on, *added* as a needs_review expense; before it, *unmatched*.
 * Credits are not stored. A line once matched, added or ignored is final.
 */
export class BankStatementExpenseService extends BaseService {
  private lines: BankStatementLineRepository;
  private cardLines: StatementTransactionRepository;
  private expenses: ExpenseRepository;
  private inbox: InboxRepository;
  private transfers: TransferRepository;
  private categories: CategoryRepository;
  private users: UserRepository;
  private appConfig: AppConfigRepository;
  private tags: TagRepository;
  private commitments: CommitmentRepository;

  constructor(supabase: SupabaseClient) {
    super();
    this.lines = new BankStatementLineRepository(supabase);
    this.cardLines = new StatementTransactionRepository(supabase);
    this.expenses = new ExpenseRepository(supabase);
    this.inbox = new InboxRepository(supabase);
    this.transfers = new TransferRepository(supabase);
    this.categories = new CategoryRepository(supabase);
    this.users = new UserRepository(supabase);
    this.appConfig = new AppConfigRepository(supabase);
    this.tags = new TagRepository(supabase);
    this.commitments = new CommitmentRepository(supabase);
  }

  async addMissing(input: BankExpenseInput): Promise<BankExpenseOutcome> {
    const debits = input.accounts.flatMap((a) => a.lines.filter((l) => l.direction === 'debit'));
    if (debits.length === 0) return { status: 'skipped', reason: 'no debits on the statement' };

    const dates = debits.map((l) => l.date).sort();
    const start = shiftDays(dates[0], -STATEMENT_MATCH_WINDOW_DAYS);
    const end = shiftDays(dates[dates.length - 1], STATEMENT_MATCH_WINDOW_DAYS);
    const claimWindow = [shiftDays(start, -STATEMENT_MATCH_WINDOW_DAYS), shiftDays(end, STATEMENT_MATCH_WINDOW_DAYS)] as const;

    const [existing, expenses, claimedByBank, claimedByCard, transfers, alertItems, categories, configRes, user, autoTag, commitments] =
      await Promise.all([
        this.lines.listForStatement(input.inboxItemId),
        this.expenses.findReconcileCandidates(start, end),
        this.lines.listExpenseIdsBetween(...claimWindow),
        this.cardLines.listExpenseIdsBetween(...claimWindow),
        this.transfers.listBetween(shiftDays(start, -2), shiftDays(end, 2)),
        this.inbox.listTransactionsBetween(`${shiftDays(start, -1)}T00:00:00+05:30`, `${shiftDays(end, 1)}T23:59:59+05:30`),
        this.categories.findAllSorted(),
        this.appConfig.getKeys([AUTO_ADD_FROM_KEY]),
        this.users.findByUsername(ownerUsername(input.owner)),
        // Best-effort: without the tag the row is simply left unlabelled.
        this.tags.findByName(AUTO_TAG_NAME).catch(() => null),
        // Best-effort: without them a premium is judged by its narration alone.
        this.commitments.listAll().catch(() => []),
      ]);
    if (configRes.error) throw new Error(`Failed to load app config: ${configRes.error.message}`);
    const configured = configRes.data?.find((row) => row.key === AUTO_ADD_FROM_KEY)?.value ?? null;
    const autoAddFrom = configured && /^\d{4}-\d{2}-\d{2}$/.test(configured) ? configured : null;
    const miscellaneousId = categories.find((c) => c.name.toLowerCase() === 'miscellaneous')?.id ?? null;

    const key = (last4: string, lineNo: number) => `${last4}:${lineNo}`;
    const settled = new Map(
      existing.filter((row) => row.status !== 'unmatched').map((row) => [key(row.account_last4, row.line_no), row])
    );

    const ownTransfers = transfers.filter((t) => t.owner === input.owner);
    const transferLines = new Set<StatementLine>(
      matchStatementLines(ownTransfers, input.accounts, { includeConfirmed: true }).map((m) => m.line)
    );
    const aliases = new Map(input.accounts.flatMap((a) => Array.from(accountAliases(a.lines).entries())));

    const linkedByAlert = new Map(expenses.filter((e) => e.inbox_item_id).map((e) => [e.inbox_item_id as string, e.id]));
    const debitAlerts = alertItems
      .map((item) => ({ item, data: item.data as InboxTransactionData }))
      .filter(({ data }) => data.kind === 'transaction' && data.direction === 'debit' && data.currency === 'INR');
    // Per account: an alert of this bank and account is this account's (true); another bank's never
    // is (false); this bank's with no or other digits is unknown (absent) — HDFC UPI alerts print
    // a VPA-linked number, and an expense must never be added twice over a label.
    const alertsFor = (last4: string) =>
      debitAlerts.map(({ item, data }) => ({
        id: item.id,
        date: data.txnDate ?? toAppTimezoneDate(new Date(item.received_at)),
        amount: data.amount,
        ofThisCard: data.bank !== input.bank ? false : data.last4 === last4 ? true : null,
        linkedExpenseId: linkedByAlert.get(item.id) ?? null,
        consumedAction: item.consumed?.action ?? null,
      })) satisfies LineAlert[];

    const claimed = new Set([...claimedByBank, ...claimedByCard]);
    const claimedAlerts = new Set<string>();
    const counts: Record<StatementTransactionStatus, number> = { matched: 0, added: 0, unmatched: 0, ignored: 0 };
    const rows: BankStatementLineWrite[] = [];
    let added = 0;

    for (const account of input.accounts) {
      const alerts = alertsFor(account.last4);
      const alertOfThisAccount = new Map(alerts.filter((a) => a.ofThisCard !== null).map((a) => [a.id, a.ofThisCard as boolean]));
      const method = `${input.bank} account ••${account.last4}`;

      for (let index = 0; index < account.lines.length; index++) {
        const line = account.lines[index];
        if (line.direction !== 'debit') continue;
        const lineNo = index + 1;

        const prior = settled.get(key(account.last4, lineNo));
        if (prior) {
          if (prior.expense_id) claimed.add(prior.expense_id);
          counts[prior.status] += 1;
          continue;
        }

        const merchant = statementMerchant(line.narration);
        const record = (status: StatementTransactionStatus, expenseId: string | null, reason: string | null = null) => {
          rows.push({
            inbox_item_id: input.inboxItemId,
            owner: input.owner,
            account_last4: account.last4,
            line_no: lineNo,
            txn_date: line.date,
            description: statementDescription(line.narration),
            merchant,
            amount: line.amount,
            status,
            reason,
            expense_id: expenseId,
          });
          counts[status] += 1;
        };

        if (transferLines.has(line)) {
          record('ignored', null, 'transfer');
          continue;
        }
        const reading = readBankDebit(line.narration, input.owner, aliases);
        if (!reading.spend) {
          record('ignored', null, reading.reason);
          continue;
        }
        if (findCommitment(commitments, { text: line.narration, date: line.date, amount: line.amount })) {
          record('ignored', null, 'commitment');
          continue;
        }

        const expense = matchStatementLine(line, expenses, { claimed, alertOfThisCard: alertOfThisAccount });
        if (expense) {
          claimed.add(expense.id);
          const patch = {
            ...(expense.payment_method ? {} : { payment_method: method }),
            ...(expense.merchant ? {} : { merchant }),
          };
          if (Object.keys(patch).length > 0) {
            try {
              await this.expenses.update(expense.id, patch);
            } catch (error) {
              this.warn('BankStatementExpenseService', `could not enrich expense ${expense.id}`, error);
            }
          }
          record('matched', expense.id);
          continue;
        }

        const lineAlert = findLineAlert(line, alerts, claimedAlerts);
        if (lineAlert) {
          claimedAlerts.add(lineAlert.id);
          // Automation or a person already decided what this alert was; a statement does not overrule them.
          if (lineAlert.consumedAction) record('ignored', null, `alert:${lineAlert.consumedAction}`);
          else record('unmatched', null, 'alert pending');
          continue;
        }

        const categoryId = (await this.categorise(merchant, categories)) ?? miscellaneousId;
        if (!autoAddFrom || line.date < autoAddFrom || !user || !categoryId) {
          record('unmatched', null, !autoAddFrom || line.date < autoAddFrom ? 'before auto-add cut' : null);
          continue;
        }

        let createdId: string;
        try {
          const created = await this.expenses.create({
            date: line.date,
            amount: line.amount,
            category_id: categoryId,
            description: merchant,
            user_id: user.id,
            source: 'statement',
            inbox_item_id: null,
            payment_method: method,
            merchant,
            needs_review: true,
          });
          createdId = created.id;
        } catch (error) {
          if (!isDuplicateKey(error)) throw error;
          record('unmatched', null, 'duplicate');
          continue;
        }
        claimed.add(createdId);
        added += 1;

        // Provenance label, best-effort: the expense is written.
        if (autoTag?.id) {
          try {
            await this.expenses.linkTags(createdId, [autoTag.id]);
          } catch (error) {
            this.warn('BankStatementExpenseService', `could not label expense ${createdId} "${AUTO_TAG_NAME}"`, error);
          }
        }
        record('added', createdId);
      }
    }

    await this.lines.upsertMany(rows);
    this.log(
      'BankStatementExpenseService.addMissing',
      `${input.owner} ${input.bank}: ${counts.matched} matched, ${counts.added} added, ${counts.unmatched} unmatched, ${counts.ignored} ignored`
    );
    return { status: 'reconciled', counts, added };
  }

  /**
   * What this household already confirmed for the payee, else the keyword table, as inbox
   * automation files an alert's spend. Best-effort: a failed lookup falls through to keywords.
   */
  private async categorise(merchant: string, categories: Parameters<typeof matchCategoryByKeyword>[1]): Promise<string | null> {
    try {
      const decided = categoryFromHistory(merchant, await this.expenses.findByMerchant(merchant));
      if (decided) return decided.categoryId;
    } catch (error) {
      this.warn('BankStatementExpenseService.categorise', `history lookup failed for ${merchant}`, error);
    }
    return matchCategoryByKeyword(merchant, categories)?.categoryId ?? null;
  }
}
