// Namma Aalu data model (Drizzle ORM, PostgreSQL).
// Money is stored in paise as integers. Timestamps are UTC.
import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const roleEnum = pgEnum('role', ['CUSTOMER', 'PARTNER', 'ADMIN']);
export const partnerStatusEnum = pgEnum('partner_status', ['ONBOARDING', 'PENDING_REVIEW', 'APPROVED', 'SUSPENDED']);
export const bookingStatusEnum = pgEnum('booking_status', [
  'SEARCHING', // looking for a partner
  'ASSIGNED', // partner accepted, travelling
  'ARRIVED',
  'IN_PROGRESS', // started with the start OTP
  'COMPLETED', // finished with the end OTP, awaiting payment
  'PAID',
  'CANCELLED',
  'UNFULFILLED', // nobody accepted after all dispatch rounds
]);
export const offerStatusEnum = pgEnum('offer_status', ['PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CLOSED']);
export const addonStatusEnum = pgEnum('addon_status', ['PROPOSED', 'APPROVED', 'REJECTED']);
export const paymentStatusEnum = pgEnum('payment_status', ['CREATED', 'CAPTURED', 'FAILED', 'REFUNDED']);
export const payoutStatusEnum = pgEnum('payout_status', ['PENDING', 'PROCESSED', 'FAILED']);

export type Role = (typeof roleEnum.enumValues)[number];
export type PartnerStatus = (typeof partnerStatusEnum.enumValues)[number];
export type BookingStatus = (typeof bookingStatusEnum.enumValues)[number];
export type OfferStatus = (typeof offerStatusEnum.enumValues)[number];
export type AddonStatus = (typeof addonStatusEnum.enumValues)[number];

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/** Multi-tenant from day one: platform, RWAs, property managers, contractors. */
export const tenants = pgTable('tenants', {
  id: id(),
  name: text('name').notNull(),
  kind: text('kind').notNull(), // PLATFORM | RWA | PROPERTY_MANAGER | CONTRACTOR
  createdAt: createdAt(),
});

export const users = pgTable(
  'users',
  {
    id: id(),
    phone: text('phone').notNull(),
    role: roleEnum('role').notNull(),
    name: text('name'),
    language: text('language').notNull().default('en'), // en | ta
    tenantId: uuid('tenant_id').references(() => tenants.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('users_phone_role').on(t.phone, t.role)],
);

export const otpCodes = pgTable(
  'otp_codes',
  {
    id: id(),
    phone: text('phone').notNull(),
    role: roleEnum('role').notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('otp_phone_role').on(t.phone, t.role)],
);

export const refreshTokens = pgTable('refresh_tokens', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: createdAt(),
});

export const addresses = pgTable('addresses', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id),
  label: text('label').notNull(),
  line1: text('line1').notNull(),
  line2: text('line2'),
  area: text('area').notNull(),
  city: text('city').notNull(),
  pincode: text('pincode').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  archived: boolean('archived').notNull().default(false),
  createdAt: createdAt(),
});

export const categories = pgTable('categories', {
  id: id(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  nameTa: text('name_ta').notNull(),
  icon: text('icon').notNull(),
  commissionBps: integer('commission_bps').notNull(), // 1800 = 18%
  taxBps: integer('tax_bps').notNull().default(0), // set after CA review of GST classification
  sortOrder: integer('sort_order').notNull().default(0),
  active: boolean('active').notNull().default(true),
});

export const services = pgTable('services', {
  id: id(),
  categoryId: uuid('category_id').notNull().references(() => categories.id),
  name: text('name').notNull(),
  nameTa: text('name_ta').notNull(),
  description: text('description').notNull(),
  basePrice: integer('base_price').notNull(), // paise
  visitFee: integer('visit_fee').notNull(), // paise
  durationMins: integer('duration_mins').notNull(),
  warrantyDays: integer('warranty_days').notNull().default(30),
  checklist: text('checklist').array().notNull().default(sql`'{}'::text[]`),
  active: boolean('active').notNull().default(true),
});

export const partners = pgTable('partners', {
  id: id(),
  userId: uuid('user_id').notNull().unique().references(() => users.id),
  status: partnerStatusEnum('status').notNull().default('ONBOARDING'),
  displayName: text('display_name').notNull().default(''),
  city: text('city').notNull().default('Chennai'),
  upiId: text('upi_id'),
  bankLast4: text('bank_last4'),
  linkedAccountId: text('linked_account_id'), // Razorpay Route linked account
  kycVerified: boolean('kyc_verified').notNull().default(false),
  online: boolean('online').notNull().default(false),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  locationAt: timestamp('location_at', { withTimezone: true }),
  ratingAvg: doublePrecision('rating_avg').notNull().default(5),
  ratingCount: integer('rating_count').notNull().default(0),
  offersSeen: integer('offers_seen').notNull().default(0),
  offersAccepted: integer('offers_accepted').notNull().default(0),
  jobsDone: integer('jobs_done').notNull().default(0),
  createdAt: createdAt(),
});

export const partnerSkills = pgTable(
  'partner_skills',
  {
    partnerId: uuid('partner_id').notNull().references(() => partners.id),
    categoryId: uuid('category_id').notNull().references(() => categories.id),
  },
  (t) => [primaryKey({ columns: [t.partnerId, t.categoryId] })],
);

export const bookings = pgTable(
  'bookings',
  {
    id: id(),
    code: text('code').notNull().unique(), // e.g. NA-7K2Q9M
    customerId: uuid('customer_id').notNull().references(() => users.id),
    addressId: uuid('address_id').notNull().references(() => addresses.id),
    serviceId: uuid('service_id').notNull().references(() => services.id),
    partnerId: uuid('partner_id').references(() => partners.id),
    status: bookingStatusEnum('status').notNull().default('SEARCHING'),
    urgent: boolean('urgent').notNull().default(false),
    slotStart: timestamp('slot_start', { withTimezone: true }),
    quantity: integer('quantity').notNull().default(1),
    notes: text('notes'),
    // price snapshot at booking time (paise)
    servicePrice: integer('service_price').notNull(),
    visitFee: integer('visit_fee').notNull(),
    commissionBps: integer('commission_bps').notNull(),
    taxBps: integer('tax_bps').notNull(),
    startOtp: text('start_otp').notNull(),
    endOtp: text('end_otp').notNull(),
    dispatchRound: integer('dispatch_round').notNull().default(0),
    lastDispatchAt: timestamp('last_dispatch_at', { withTimezone: true }),
    warrantyUntil: timestamp('warranty_until', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [index('bookings_status').on(t.status), index('bookings_partner_status').on(t.partnerId, t.status)],
);

export const bookingEvents = pgTable(
  'booking_events',
  {
    id: id(),
    bookingId: uuid('booking_id').notNull().references(() => bookings.id),
    type: text('type').notNull(),
    actor: text('actor').notNull(), // CUSTOMER | PARTNER | ADMIN | SYSTEM
    data: jsonb('data'),
    createdAt: createdAt(),
  },
  (t) => [index('booking_events_booking').on(t.bookingId)],
);

export const addons = pgTable('addons', {
  id: id(),
  bookingId: uuid('booking_id').notNull().references(() => bookings.id),
  title: text('title').notNull(),
  amount: integer('amount').notNull(), // paise
  isPart: boolean('is_part').notNull().default(false),
  photoUrl: text('photo_url'),
  status: addonStatusEnum('status').notNull().default('PROPOSED'),
  createdAt: createdAt(),
});

export const jobOffers = pgTable(
  'job_offers',
  {
    id: id(),
    bookingId: uuid('booking_id').notNull().references(() => bookings.id),
    partnerId: uuid('partner_id').notNull().references(() => partners.id),
    round: integer('round').notNull(),
    score: doublePrecision('score').notNull(),
    distanceKm: doublePrecision('distance_km').notNull(),
    status: offerStatusEnum('status').notNull().default('PENDING'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('job_offers_booking_partner').on(t.bookingId, t.partnerId),
    index('job_offers_partner_status').on(t.partnerId, t.status),
    index('job_offers_status_expiry').on(t.status, t.expiresAt),
  ],
);

export const payments = pgTable('payments', {
  id: id(),
  bookingId: uuid('booking_id').notNull().references(() => bookings.id),
  provider: text('provider').notNull(), // razorpay | mock
  providerOrderId: text('provider_order_id').notNull().unique(),
  providerPaymentId: text('provider_payment_id').unique(),
  amount: integer('amount').notNull(),
  status: paymentStatusEnum('status').notNull().default('CREATED'),
  partnerShare: integer('partner_share').notNull().default(0),
  commission: integer('commission').notNull().default(0),
  visitFee: integer('visit_fee').notNull().default(0),
  tax: integer('tax').notNull().default(0),
  transferId: text('transfer_id'),
  createdAt: createdAt(),
  capturedAt: timestamp('captured_at', { withTimezone: true }),
});

/** Double-entry ledger: the legs of one txnId always balance. */
export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: id(),
    txnId: text('txn_id').notNull(),
    account: text('account').notNull(),
    debit: integer('debit').notNull().default(0),
    credit: integer('credit').notNull().default(0),
    memo: text('memo').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('ledger_txn').on(t.txnId), index('ledger_account').on(t.account)],
);

export const payouts = pgTable('payouts', {
  id: id(),
  partnerId: uuid('partner_id').notNull().references(() => partners.id),
  amount: integer('amount').notNull(),
  status: payoutStatusEnum('status').notNull().default('PENDING'),
  providerRef: text('provider_ref'),
  createdAt: createdAt(),
  processedAt: timestamp('processed_at', { withTimezone: true }),
});

export const ratings = pgTable('ratings', {
  id: id(),
  bookingId: uuid('booking_id').notNull().unique().references(() => bookings.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  stars: integer('stars').notNull(),
  comment: text('comment'),
  createdAt: createdAt(),
});

export const webhookEvents = pgTable('webhook_events', {
  id: text('id').primaryKey(), // provider event id, for idempotency
  provider: text('provider').notNull(),
  type: text('type').notNull(),
  payload: jsonb('payload').notNull(),
  createdAt: createdAt(),
});

// ---------- relations (for the query API) ----------

export const usersRelations = relations(users, ({ one, many }) => ({
  partner: one(partners, { fields: [users.id], references: [partners.userId] }),
  addresses: many(addresses),
}));

export const partnersRelations = relations(partners, ({ one, many }) => ({
  user: one(users, { fields: [partners.userId], references: [users.id] }),
  skills: many(partnerSkills),
}));

export const partnerSkillsRelations = relations(partnerSkills, ({ one }) => ({
  partner: one(partners, { fields: [partnerSkills.partnerId], references: [partners.id] }),
  category: one(categories, { fields: [partnerSkills.categoryId], references: [categories.id] }),
}));

export const addressesRelations = relations(addresses, ({ one }) => ({
  user: one(users, { fields: [addresses.userId], references: [users.id] }),
}));

export const categoriesRelations = relations(categories, ({ many }) => ({
  services: many(services),
}));

export const servicesRelations = relations(services, ({ one }) => ({
  category: one(categories, { fields: [services.categoryId], references: [categories.id] }),
}));

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  customer: one(users, { fields: [bookings.customerId], references: [users.id] }),
  address: one(addresses, { fields: [bookings.addressId], references: [addresses.id] }),
  service: one(services, { fields: [bookings.serviceId], references: [services.id] }),
  partner: one(partners, { fields: [bookings.partnerId], references: [partners.id] }),
  events: many(bookingEvents),
  addons: many(addons),
  offers: many(jobOffers),
  payments: many(payments),
  rating: one(ratings, { fields: [bookings.id], references: [ratings.bookingId] }),
}));

export const bookingEventsRelations = relations(bookingEvents, ({ one }) => ({
  booking: one(bookings, { fields: [bookingEvents.bookingId], references: [bookings.id] }),
}));

export const addonsRelations = relations(addons, ({ one }) => ({
  booking: one(bookings, { fields: [addons.bookingId], references: [bookings.id] }),
}));

export const jobOffersRelations = relations(jobOffers, ({ one }) => ({
  booking: one(bookings, { fields: [jobOffers.bookingId], references: [bookings.id] }),
  partner: one(partners, { fields: [jobOffers.partnerId], references: [partners.id] }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  booking: one(bookings, { fields: [payments.bookingId], references: [bookings.id] }),
}));

export const payoutsRelations = relations(payouts, ({ one }) => ({
  partner: one(partners, { fields: [payouts.partnerId], references: [partners.id] }),
}));

export const ratingsRelations = relations(ratings, ({ one }) => ({
  booking: one(bookings, { fields: [ratings.bookingId], references: [bookings.id] }),
}));
