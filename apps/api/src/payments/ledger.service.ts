import { Injectable } from '@nestjs/common';
import { asc, eq, like, sum } from 'drizzle-orm';
import { DbService, Tx } from '../db/db';
import { ledgerEntries } from '../db/schema';

export const Accounts = {
  gatewayClearing: 'GATEWAY_CLEARING', // money held by the gateway / in settlement
  revenueCommission: 'REVENUE_COMMISSION',
  revenueVisitFee: 'REVENUE_VISIT_FEE',
  taxPayable: 'TAX_PAYABLE',
  partnerPayable: (partnerId: string) => `PARTNER_PAYABLE:${partnerId}`,
} as const;

export interface Leg {
  account: string;
  debit?: number;
  credit?: number;
}

/**
 * Double-entry ledger. Every money movement is a set of legs whose debits
 * equal credits; anything else is rejected before it reaches the database.
 */
@Injectable()
export class LedgerService {
  constructor(private readonly dbs: DbService) {}

  async post(tx: Tx, txnId: string, memo: string, legs: Leg[]) {
    const clean = legs.filter((l) => (l.debit ?? 0) !== 0 || (l.credit ?? 0) !== 0);
    if (clean.some((l) => (l.debit ?? 0) < 0 || (l.credit ?? 0) < 0)) throw new Error('Ledger amounts must be positive');
    const debits = clean.reduce((s, l) => s + (l.debit ?? 0), 0);
    const credits = clean.reduce((s, l) => s + (l.credit ?? 0), 0);
    if (debits !== credits) throw new Error(`Unbalanced ledger txn ${txnId}: ${debits} != ${credits}`);
    if (clean.length === 0) return;
    await tx.insert(ledgerEntries).values(clean.map((l) => ({ txnId, memo, account: l.account, debit: l.debit ?? 0, credit: l.credit ?? 0 })));
  }

  /** Credit-normal balance: what the platform owes on this account. */
  async balance(account: string, tx: Tx = this.dbs.db) {
    const [row] = await tx
      .select({ debit: sum(ledgerEntries.debit).mapWith(Number), credit: sum(ledgerEntries.credit).mapWith(Number) })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.account, account));
    return (row?.credit ?? 0) - (row?.debit ?? 0);
  }

  async partnerBalances() {
    const rows = await this.dbs.db
      .select({
        account: ledgerEntries.account,
        debit: sum(ledgerEntries.debit).mapWith(Number),
        credit: sum(ledgerEntries.credit).mapWith(Number),
      })
      .from(ledgerEntries)
      .where(like(ledgerEntries.account, 'PARTNER_PAYABLE:%'))
      .groupBy(ledgerEntries.account);
    return rows.map((r) => ({ partnerId: r.account.split(':')[1], owed: (r.credit ?? 0) - (r.debit ?? 0) }));
  }

  async trialBalance() {
    const rows = await this.dbs.db
      .select({
        account: ledgerEntries.account,
        debit: sum(ledgerEntries.debit).mapWith(Number),
        credit: sum(ledgerEntries.credit).mapWith(Number),
      })
      .from(ledgerEntries)
      .groupBy(ledgerEntries.account)
      .orderBy(asc(ledgerEntries.account));
    const accounts = rows.map((r) => ({ account: r.account, debit: r.debit ?? 0, credit: r.credit ?? 0 }));
    const totalDebit = accounts.reduce((s, a) => s + a.debit, 0);
    const totalCredit = accounts.reduce((s, a) => s + a.credit, 0);
    return { accounts, totalDebit, totalCredit, balanced: totalDebit === totalCredit };
  }
}
