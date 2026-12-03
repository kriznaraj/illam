import { readNarration } from '@/lib/inbox/automation/statementNarration';
import type { InboxOwner } from '@/types';

/**
 * Which debits on a bank-account statement are spending. Pure; the writes live in
 * BankStatementExpenseService.
 *
 * Kotak emails no alert for most UPI spends, so its statement is the only record of them:
 * "UPI/AJMEER MUTTON /UTIB/••3225/UPI …". A debit is spending unless its narration says the
 * money stayed in the household or went somewhere that is not a purchase.
 */

/**
 * Money moved between the owner's own deposits: Kotak's ActivMoney sweep ("SWEEP TRANSFER TO
 * [••6677]"), a fixed or recurring deposit being opened or paid into.
 */
export const OWN_DEPOSIT_MOVE =
  /\bSWEEP\b|\bFIXED DEPOSIT\b|\b(?:FD|TD|RD)\s*(?:BOOKING|OPENING|OPEN|CREATION|CREATED|INSTAL(?:L?MENT)?)\b|\bAUTO\s*FD\b/i;

export type BankDebitReading =
  | { spend: true }
  /** Not spending; `reason` is what it is instead (a transfer kind, or `own_deposit`). */
  | { spend: false; reason: string };

export function readBankDebit(
  narration: string,
  owner: InboxOwner,
  aliases: ReadonlyMap<string, string> = new Map(),
  householdAccounts?: Record<InboxOwner, string[]>
): BankDebitReading {
  if (OWN_DEPOSIT_MOVE.test(narration)) return { spend: false, reason: 'own_deposit' };
  const reading = readNarration(narration, owner, householdAccounts, aliases);
  // `other` names a payee and nothing more: a shop, a person paid for something, a fee.
  if (reading && reading.kind !== 'other') return { spend: false, reason: reading.kind };
  return { spend: true };
}

/** "Kotak Bank" / "HDFC Bank": how alerts and expenses name the bank of a statement source. */
export function bankOfSource(sourceId: string): string | null {
  if (sourceId.startsWith('kotak_')) return 'Kotak Bank';
  if (sourceId.startsWith('hdfc_')) return 'HDFC Bank';
  if (sourceId.startsWith('sbi_')) return 'SBI';
  return null;
}
