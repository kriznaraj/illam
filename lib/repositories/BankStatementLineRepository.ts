import type { SupabaseClient } from '@supabase/supabase-js';
import { BaseRepository } from './BaseRepository';
import type { BankStatementLine } from '@/types';

export type BankStatementLineWrite = Omit<BankStatementLine, 'id' | 'created_at' | 'updated_at'>;

/** Debit lines of bank-account statements and how each settled against expenses. */
export class BankStatementLineRepository extends BaseRepository<BankStatementLine> {
  constructor(supabase: SupabaseClient) {
    super(supabase, 'bank_statement_lines');
  }

  protected getSelectQuery(): string {
    return '*';
  }

  async listForStatement(inboxItemId: string): Promise<BankStatementLine[]> {
    const { data, error } = await this.withRetry(async () => {
      const res = await this.supabase.from(this.tableName).select('*').eq('inbox_item_id', inboxItemId).order('line_no');
      if (res.error && this.isTransientSupabaseError(res.error)) throw res.error;
      return res;
    });
    if (error) throw new Error(`Failed to load bank statement lines: ${error.message}`);
    return (data ?? []) as unknown as BankStatementLine[];
  }

  /** Expenses already accounted for by some bank statement line in a date range — one expense, one line. */
  async listExpenseIdsBetween(startDate: string, endDate: string): Promise<Set<string>> {
    const { data, error } = await this.withRetry(async () => {
      const res = await this.supabase
        .from(this.tableName)
        .select('expense_id')
        .gte('txn_date', startDate)
        .lte('txn_date', endDate)
        .not('expense_id', 'is', null);
      if (res.error && this.isTransientSupabaseError(res.error)) throw res.error;
      return res;
    });
    if (error) throw new Error(`Failed to load bank-reconciled expenses: ${error.message}`);
    return new Set(((data ?? []) as { expense_id: string }[]).map((row) => row.expense_id));
  }

  /** Idempotent on (inbox_item_id, account_last4, line_no), so safe to retry. */
  async upsertMany(rows: BankStatementLineWrite[]): Promise<void> {
    if (rows.length === 0) return;
    const { error } = await this.withRetry(async () => {
      const res = await this.supabase
        .from(this.tableName)
        .upsert(rows, { onConflict: 'inbox_item_id,account_last4,line_no' });
      if (res.error && this.isTransientSupabaseError(res.error)) throw res.error;
      return res;
    });
    if (error) throw new Error(`Failed to save bank statement lines: ${error.message}`);
  }
}
