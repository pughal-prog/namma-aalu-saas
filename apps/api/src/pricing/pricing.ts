import { bps } from '../common/util';

export interface PriceInput {
  servicePrice: number; // paise, per unit
  quantity: number;
  visitFee: number;
  commissionBps: number;
  taxBps: number;
  addons: { amount: number; isPart: boolean }[]; // approved add-ons only
}

export interface PriceBreakdown {
  labour: number;
  parts: number;
  itemTotal: number;
  visitFee: number;
  tax: number;
  total: number; // what the customer pays
  commission: number; // platform keeps (labour only, never on parts)
  partnerShare: number; // partner receives
  platformRevenue: number; // commission + visit fee
}

/**
 * Single source of truth for money maths. Commission is charged on labour
 * only, so partners are not taxed on parts they bought for the job.
 */
export function priceBreakdown(p: PriceInput): PriceBreakdown {
  const base = p.servicePrice * p.quantity;
  const addonLabour = p.addons.filter((a) => !a.isPart).reduce((s, a) => s + a.amount, 0);
  const parts = p.addons.filter((a) => a.isPart).reduce((s, a) => s + a.amount, 0);
  const labour = base + addonLabour;
  const itemTotal = labour + parts;
  const tax = bps(itemTotal, p.taxBps);
  const commission = bps(labour, p.commissionBps);
  const partnerShare = itemTotal - commission;
  return {
    labour,
    parts,
    itemTotal,
    visitFee: p.visitFee,
    tax,
    total: itemTotal + p.visitFee + tax,
    commission,
    partnerShare,
    platformRevenue: commission + p.visitFee,
  };
}
