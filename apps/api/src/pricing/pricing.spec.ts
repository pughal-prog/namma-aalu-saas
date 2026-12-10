import { scoreCandidate } from '../dispatch/dispatch.service';
import { priceBreakdown } from './pricing';

describe('priceBreakdown', () => {
  it('charges commission on labour only, never on parts', () => {
    const p = priceBreakdown({
      servicePrice: 19900,
      quantity: 1,
      visitFee: 4900,
      commissionBps: 1800,
      taxBps: 0,
      addons: [
        { amount: 10000, isPart: false }, // extra labour Rs 100
        { amount: 25000, isPart: true }, // part Rs 250
      ],
    });
    expect(p.labour).toBe(29900);
    expect(p.parts).toBe(25000);
    expect(p.commission).toBe(5382); // 18% of 299.00
    expect(p.partnerShare).toBe(29900 + 25000 - 5382);
    expect(p.total).toBe(29900 + 25000 + 4900);
    expect(p.platformRevenue).toBe(5382 + 4900);
  });

  it('adds tax on the item total when configured', () => {
    const p = priceBreakdown({ servicePrice: 10000, quantity: 2, visitFee: 0, commissionBps: 2000, taxBps: 500, addons: [] });
    expect(p.itemTotal).toBe(20000);
    expect(p.tax).toBe(1000);
    expect(p.total).toBe(21000);
    // what the platform keeps + partner + tax always equals what the customer paid
    expect(p.partnerShare + p.commission + p.visitFee + p.tax).toBe(p.total);
  });
});

describe('scoreCandidate', () => {
  const base = { radiusKm: 10, ratingAvg: 4.8, offersSeen: 10, offersAccepted: 9, earnedTodayPaise: 0 };

  it('prefers nearer partners', () => {
    expect(scoreCandidate({ ...base, distanceKm: 1 })).toBeGreaterThan(scoreCandidate({ ...base, distanceKm: 6 }));
  });

  it('lifts partners who earned less today', () => {
    const busy = scoreCandidate({ ...base, distanceKm: 2, earnedTodayPaise: 200000 });
    const idle = scoreCandidate({ ...base, distanceKm: 2, earnedTodayPaise: 0 });
    expect(idle).toBeGreaterThan(busy);
  });
});
