# Architecture

## Pieces

```
Customer app (Flutter) ─┐
Partner app (Flutter) ──┼──> API (NestJS) ──> PostgreSQL
Ops console (Next.js) ──┘        │
                                 ├──> Razorpay (orders, Route, webhooks)
                                 ├──> MSG91 (OTP)
                                 └──> Socket.IO (live events)
```

The API is a modular monolith. Bookings, dispatch, payments and ops share one module because they share one transaction domain; each still lives in its own folder (`src/bookings`, `src/dispatch`, `src/payments`, `src/ops`) and can be split into a service later.

## Booking states

```
SEARCHING ──accept──> ASSIGNED ──arrived──> ARRIVED ──start OTP──> IN_PROGRESS ──end OTP──> COMPLETED ──payment──> PAID
    │                    │                     │
    └──no taker after 3 rounds──> UNFULFILLED  └──── cancel (customer or ops) ──> CANCELLED
```

Every transition is a conditional update (`WHERE status IN (...)`), so a double tap or a race between two partners returns 409 instead of corrupting state. Every change writes a `booking_events` row, which the console shows as a timeline.

## Dispatch

1. On booking, and every 5 seconds for bookings whose round has no pending offers, `DispatchService.runRound` runs.
2. Candidates: approved, online partners with the category skill, location updated in the last 2 hours, inside the radius, and not on another job.
3. Score = 0.45 nearness + 0.25 rating + 0.15 acceptance rate + 0.15 fairness (less earned today scores higher).
4. Urgent jobs go to the top 3 at once, scheduled jobs to the top 1. Offers expire in 30 seconds.
5. After 3 rounds the booking becomes `UNFULFILLED` and shows on the ops dashboard for manual assignment.

## Money

All amounts are integers in paise. `src/pricing/pricing.ts` is the single source of truth:

- `labour` = service price × quantity + approved labour extras
- `parts` = approved parts
- `commission` = commission % × labour (never on parts)
- `partnerShare` = labour + parts − commission
- `total` = labour + parts + visit fee + tax

Ledger postings (double entry, each transaction must balance or it is rejected):

| Event | Debit | Credit |
| --- | --- | --- |
| Payment captured | GATEWAY_CLEARING (total) | PARTNER_PAYABLE (share), REVENUE_COMMISSION, REVENUE_VISIT_FEE, TAX_PAYABLE |
| Route transfer or payout | PARTNER_PAYABLE | GATEWAY_CLEARING |
| Refund | all the credited accounts | GATEWAY_CLEARING |

The trial balance (`GET /v1/ops/ledger/trial-balance`, also on the console's Payouts page) must always show debits equal to credits.

## Data model

See `apps/api/src/db/schema.ts`. Main tables: `users`, `partners`, `partner_skills`, `addresses`, `categories`, `services`, `bookings`, `booking_events`, `addons`, `job_offers`, `payments`, `ledger_entries`, `payouts`, `ratings`, `webhook_events`, plus `tenants` so RWAs, property managers and contractors can become tenants of the business portal.

Migrations are SQL files in `apps/api/drizzle/`, generated with `pnpm --filter @namma-aalu/api db:generate` after editing the schema.
