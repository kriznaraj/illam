-- migrate:up
-- Debit lines of emailed bank-account statements (Kotak, HDFC) and how each one was settled
-- against expenses (lib/services/BankStatementExpenseService.ts). Some banks never email an alert
-- for a UPI spend (Kotak), so the month's statement is the only record of it; a debit no expense,
-- transfer or commitment accounts for is added as an expense for review.
-- Like statement_transactions: a matched, added or ignored line is final, so re-sending the
-- statement, or deleting the expense a line added, never adds it again.
CREATE TABLE IF NOT EXISTS bank_statement_lines (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The statement email; re-sending it upserts the same inbox item.
  inbox_item_id UUID NOT NULL REFERENCES inbox_items(id) ON DELETE CASCADE,
  owner         TEXT NOT NULL,
  account_last4 TEXT NOT NULL,
  -- Position among the account's lines on the statement, credits included (1-based).
  line_no       INTEGER NOT NULL,
  txn_date      DATE NOT NULL,
  description   TEXT NOT NULL,
  merchant      TEXT,
  amount        DECIMAL(15, 2) NOT NULL CHECK (amount >= 0),
  status        TEXT NOT NULL CHECK (status IN ('matched', 'added', 'unmatched', 'ignored')),
  -- Why an ignored line is not spending: transfer, family, card_bill, investment, commitment, alert, ...
  reason        TEXT,
  expense_id    UUID REFERENCES expenses(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (inbox_item_id, account_last4, line_no)
);

CREATE INDEX IF NOT EXISTS idx_bank_statement_lines_txn_date ON bank_statement_lines(txn_date);
CREATE INDEX IF NOT EXISTS idx_bank_statement_lines_expense ON bank_statement_lines(expense_id) WHERE expense_id IS NOT NULL;

DROP TRIGGER IF EXISTS bank_statement_lines_updated_at ON bank_statement_lines;
CREATE TRIGGER bank_statement_lines_updated_at BEFORE UPDATE ON bank_statement_lines
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Same access as every other table (20261121000003_security.sql), stated here as well so it does
-- not depend on which role ran that migration's default privileges.
ALTER TABLE bank_statement_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS household_members ON bank_statement_lines;
CREATE POLICY household_members ON bank_statement_lines
  FOR ALL TO authenticated, service_role USING (true) WITH CHECK (true);
REVOKE ALL ON bank_statement_lines FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON bank_statement_lines TO authenticated, service_role;

-- migrate:down
DROP TABLE IF EXISTS bank_statement_lines;
