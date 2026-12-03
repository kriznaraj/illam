import { describe, it, expect } from 'vitest';
import { bankOfSource, readBankDebit } from '../bankDebits';

// Narrations shaped like a real Kotak statement of July 2026; names and numbers invented.
const accounts = { alice: ['2918'], bob: ['3101'] };
const read = (narration: string) => readBankDebit(narration, 'alice', new Map(), accounts);

describe('readBankDebit', () => {
  it('reads a UPI payment to a shop or a person as spending', () => {
    expect(read('UPI/TEST MUTTON /UTIB/••3225/UPI UPI-••7')).toEqual({ spend: true });
    expect(read('UPI/R MEENA/HDFC/••9709/UPIUPI-••13')).toEqual({ spend: true });
    expect(read('UPI/Google Play/UTIB/••2016/MandateExecu UPI-••1')).toEqual({ spend: true });
  });

  it("never reads the ActivMoney sweep or a deposit as spending", () => {
    expect(read('SWEEP TRANSFER TO [••6677]')).toEqual({ spend: false, reason: 'own_deposit' });
    expect(read('FD BOOKING ••6239')).toEqual({ spend: false, reason: 'own_deposit' });
    expect(read('RD INSTALMENT ••1122')).toEqual({ spend: false, reason: 'own_deposit' });
  });

  it('leaves money to the other member, card bills and cash to the transfer rules', () => {
    expect(read('IMPS-123456789012-BOB-HDFC-50100000003101')).toMatchObject({ spend: false, reason: 'family' });
    expect(read('UPI/CRED Club/AXIS/••1111/credit card bill')).toMatchObject({ spend: false, reason: 'card_bill' });
  });
});

describe('bankOfSource', () => {
  it('names the bank the way its alerts do', () => {
    expect(bankOfSource('kotak_account_statement')).toBe('Kotak Bank');
    expect(bankOfSource('hdfc_account_statement')).toBe('HDFC Bank');
    expect(bankOfSource('nps_protean')).toBeNull();
  });
});
