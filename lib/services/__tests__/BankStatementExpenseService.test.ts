import { describe, it, expect, vi, beforeEach } from 'vitest';

const repos = vi.hoisted(() => ({
  lines: { listForStatement: vi.fn(), listExpenseIdsBetween: vi.fn(), upsertMany: vi.fn() },
  cardLines: { listExpenseIdsBetween: vi.fn() },
  expenses: { findReconcileCandidates: vi.fn(), update: vi.fn(), create: vi.fn(), linkTags: vi.fn(), findByMerchant: vi.fn() },
  inbox: { listTransactionsBetween: vi.fn() },
  transfers: { listBetween: vi.fn() },
  categories: { findAllSorted: vi.fn() },
  users: { findByUsername: vi.fn() },
  appConfig: { getKeys: vi.fn() },
  tags: { findByName: vi.fn() },
  commitments: { listAll: vi.fn() },
}));

const mockAs = vi.hoisted(
  () => (repo: unknown) =>
    class {
      constructor() {
        return repo as any;
      }
    }
);
vi.mock('@/lib/repositories/BankStatementLineRepository', () => ({ BankStatementLineRepository: mockAs(repos.lines) }));
vi.mock('@/lib/repositories/StatementTransactionRepository', () => ({ StatementTransactionRepository: mockAs(repos.cardLines) }));
vi.mock('@/lib/repositories/ExpenseRepository', () => ({ ExpenseRepository: mockAs(repos.expenses) }));
vi.mock('@/lib/repositories/InboxRepository', () => ({ InboxRepository: mockAs(repos.inbox) }));
vi.mock('@/lib/repositories/TransferRepository', () => ({ TransferRepository: mockAs(repos.transfers) }));
vi.mock('@/lib/repositories/CategoryRepository', () => ({ CategoryRepository: mockAs(repos.categories) }));
vi.mock('@/lib/repositories/UserRepository', () => ({ UserRepository: mockAs(repos.users) }));
vi.mock('@/lib/repositories/AppConfigRepository', () => ({ AppConfigRepository: mockAs(repos.appConfig) }));
vi.mock('@/lib/repositories/TagRepository', () => ({ TagRepository: mockAs(repos.tags) }));
vi.mock('@/lib/repositories/CommitmentRepository', () => ({ CommitmentRepository: mockAs(repos.commitments) }));

import { BankStatementExpenseService } from '../BankStatementExpenseService';

/*
 * Shaped like the real Kotak ••2918 statement of July 2026, where Kotak emailed an alert for
 * none of the UPI spends. Names, handles and references invented.
 */
const line = (date: string, direction: 'debit' | 'credit', amount: number, narration: string) => ({
  date,
  direction,
  amount,
  narration,
  balance: 0,
});
const lines = [
  line('2026-07-01', 'credit', 10000, 'NEFT HDFCH••6181 BOB V HDFC0000240 NEFTINW-••11'), // 1: credit, not stored
  line('2026-07-01', 'debit', 1000, 'UPI/PUNITHA /SBIN/••1647/for Chittu UPI-••028'), // 2: added
  line('2026-07-01', 'debit', 105000, 'SWEEP TRANSFER TO [••6677]'), // 3: own deposit
  line('2026-07-04', 'debit', 650, 'UPI/TEST MUTTON /UTIB/••3225/UPI UPI-••7'), // 4: a hand-entered expense
  line('2026-07-04', 'debit', 122, 'UPI/MUTHU/YESB/••1683/U PI UPI-••7'), // 5: alert someone ignored
  line('2026-07-20', 'debit', 149, 'UPI/Google Play/UTIB/••2016/MandateExecu UPI-••1'), // 6: added, Subscriptions
  line('2026-07-24', 'debit', 2500, 'NEFT ••9911 SHOP OWNER KKBK0000123'), // 7: a confirmed transfer
  line('2026-05-28', 'debit', 75, 'UPI/OLD SHOP/YESB/••1/UPI'), // 8: before the auto-add cut
];

const input = {
  inboxItemId: 'stmt-jul',
  owner: 'alice' as const,
  bank: 'Kotak Bank',
  accounts: [{ last4: '2918', lines }],
};

const debitAlert = (id: string, date: string, amount: number, consumed: unknown) => ({
  id,
  received_at: `${date}T10:00:00+05:30`,
  kind: 'transaction',
  consumed,
  data: { kind: 'transaction', bank: 'Kotak Bank', last4: '2918', amount, currency: 'INR', direction: 'debit', instrument: 'account', txnDate: date },
});

let service: BankStatementExpenseService;

beforeEach(() => {
  vi.clearAllMocks();
  repos.lines.listForStatement.mockResolvedValue([]);
  repos.lines.listExpenseIdsBetween.mockResolvedValue(new Set());
  repos.lines.upsertMany.mockResolvedValue(undefined);
  repos.cardLines.listExpenseIdsBetween.mockResolvedValue(new Set());
  repos.expenses.findReconcileCandidates.mockResolvedValue([
    {
      id: 'exp-mutton',
      date: '2026-07-04',
      amount: 650,
      user_id: 'u-alice',
      created_at: '2026-07-04T10:00:00Z',
      inbox_item_id: null,
      merchant: null,
      payment_method: null,
      description: 'Mutton',
      source: 'manual',
      needs_review: false,
    },
  ]);
  repos.expenses.update.mockResolvedValue({});
  repos.expenses.create.mockResolvedValueOnce({ id: 'exp-new-1' }).mockResolvedValueOnce({ id: 'exp-new-2' });
  repos.expenses.linkTags.mockResolvedValue(undefined);
  repos.expenses.findByMerchant.mockResolvedValue([]);
  repos.inbox.listTransactionsBetween.mockResolvedValue([debitAlert('alert-122', '2026-07-04', 122, { action: 'ignored', at: '2026-07-04T11:00:00Z' })]);
  repos.transfers.listBetween.mockResolvedValue([
    {
      id: 'tr-2500',
      owner: 'alice',
      date: '2026-07-24',
      amount: 2500,
      direction: 'debit',
      status: 'confirmed',
      payment_method: 'Kotak Bank account ••2918',
      created_at: '2026-07-24T10:00:00Z',
    },
  ]);
  repos.categories.findAllSorted.mockResolvedValue([
    { id: 'cat-misc', name: 'Miscellaneous' },
    { id: 'cat-subs', name: 'Subscriptions', keywords: ['google play'] },
  ]);
  repos.users.findByUsername.mockResolvedValue({ id: 'u-alice' });
  repos.appConfig.getKeys.mockResolvedValue({ data: [{ key: 'inbox_auto_add_from', value: '2026-06-01' }], error: null });
  repos.tags.findByName.mockResolvedValue({ id: 'tag-auto' });
  repos.commitments.listAll.mockResolvedValue([]);
  service = new BankStatementExpenseService({} as any);
});

describe('BankStatementExpenseService.addMissing', () => {
  it('adds the spends no alert reported, and stores how every debit was settled', async () => {
    const outcome = await service.addMissing(input);

    expect(outcome).toEqual({ status: 'reconciled', counts: { matched: 1, added: 2, unmatched: 1, ignored: 3 }, added: 2 });
    const rows = repos.lines.upsertMany.mock.calls[0][0];
    expect(rows.map((r: any) => [r.line_no, r.status, r.expense_id, r.reason])).toEqual([
      [2, 'added', 'exp-new-1', null],
      [3, 'ignored', null, 'own_deposit'],
      [4, 'matched', 'exp-mutton', null],
      [5, 'ignored', null, 'alert:ignored'],
      [6, 'added', 'exp-new-2', null],
      [7, 'ignored', null, 'transfer'],
      [8, 'unmatched', null, 'before auto-add cut'],
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/\d{8,}/);
  });

  it('adds each as a needs_review statement expense on the account, labelled auto', async () => {
    await service.addMissing(input);

    expect(repos.expenses.create).toHaveBeenNthCalledWith(1, {
      date: '2026-07-01',
      amount: 1000,
      category_id: 'cat-misc',
      description: 'PUNITHA',
      user_id: 'u-alice',
      source: 'statement',
      inbox_item_id: null,
      payment_method: 'Kotak Bank account ••2918',
      merchant: 'PUNITHA',
      needs_review: true,
    });
    expect(repos.expenses.create).toHaveBeenCalledTimes(2);
    expect(repos.expenses.linkTags).toHaveBeenCalledWith('exp-new-1', ['tag-auto']);
  });

  it("fills in how a hand-entered expense was paid, keeping the person's description", async () => {
    await service.addMissing(input);

    expect(repos.expenses.update).toHaveBeenCalledWith('exp-mutton', { payment_method: 'Kotak Bank account ••2918', merchant: 'TEST MUTTON' });
  });

  it('adds nothing twice when the statement is sent again', async () => {
    repos.lines.listForStatement.mockResolvedValue([
      { account_last4: '2918', line_no: 2, status: 'added', expense_id: null },
      { account_last4: '2918', line_no: 3, status: 'ignored', expense_id: null },
      { account_last4: '2918', line_no: 4, status: 'matched', expense_id: 'exp-mutton' },
      { account_last4: '2918', line_no: 5, status: 'ignored', expense_id: null },
      { account_last4: '2918', line_no: 6, status: 'added', expense_id: 'exp-new-2' },
      { account_last4: '2918', line_no: 7, status: 'ignored', expense_id: null },
      { account_last4: '2918', line_no: 8, status: 'unmatched', expense_id: null },
    ]);

    const outcome = await service.addMissing(input);

    // Line 2's expense was deleted by a person: it stays settled, never re-added.
    expect(repos.expenses.create).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ added: 0, counts: { added: 2, matched: 1, ignored: 3, unmatched: 1 } });
    expect(repos.lines.upsertMany.mock.calls[0][0].map((r: any) => r.line_no)).toEqual([8]);
  });

  it('leaves a line to automation when its alert has not been decided yet', async () => {
    repos.expenses.findReconcileCandidates.mockResolvedValue([]);
    repos.inbox.listTransactionsBetween.mockResolvedValue([debitAlert('alert-650', '2026-07-04', 650, null)]);

    await service.addMissing(input);

    const rows = repos.lines.upsertMany.mock.calls[0][0];
    expect(rows.find((r: any) => r.line_no === 4)).toMatchObject({ status: 'unmatched', reason: 'alert pending' });
  });

  it('files a payee where the household filed it before', async () => {
    repos.expenses.findByMerchant.mockImplementation(async (merchant: string) =>
      merchant === 'PUNITHA'
        ? [{ date: '2026-06-01', merchant: 'PUNITHA', description: 'Flowers', category_id: 'cat-flowers', category_name: 'Flowers', needs_review: false }]
        : []
    );

    await service.addMissing(input);

    expect(repos.expenses.create).toHaveBeenNthCalledWith(1, expect.objectContaining({ merchant: 'PUNITHA', category_id: 'cat-flowers' }));
  });

  it('adds nothing before the auto-add cut is set', async () => {
    repos.appConfig.getKeys.mockResolvedValue({ data: [], error: null });

    await service.addMissing(input);

    expect(repos.expenses.create).not.toHaveBeenCalled();
  });
});
