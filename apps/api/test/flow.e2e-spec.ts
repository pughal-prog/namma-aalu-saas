/*
 * End-to-end: a real booking from request to payout, against a real
 * Postgres database, with the mock OTP and payment gateway.
 * Uses TEST_DATABASE_URL (default: local namma_aalu_test), which it wipes.
 */
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/namma_aalu_test?schema=public';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-123';
delete process.env.RAZORPAY_KEY_ID;
delete process.env.MSG91_AUTH_KEY;

import { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import request from 'supertest';
import { createApp } from '../src/main';
import { runMigrations } from '../src/db/migrate';
import { seedDemo } from '../src/db/seed';

const CUSTOMER = '+919000000002';
const ADMIN = '+919000000001';
const MURUGAN = '+919000000011'; // plumbing
const ARUN = '+919000000013'; // plumbing too
const NEW_PARTNER = '+919876543210';

let app: INestApplication;
let http: ReturnType<typeof request>;

async function login(phone: string, role: string): Promise<string> {
  const r1 = await http.post('/v1/auth/otp/request').send({ phone, role }).expect(200);
  expect(r1.body.devOtp).toHaveLength(6);
  const r2 = await http.post('/v1/auth/otp/verify').send({ phone, role, code: r1.body.devOtp }).expect(200);
  return r2.body.accessToken;
}

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await pool.end();
  await runMigrations();
  await seedDemo();
  app = await createApp();
  await app.init();
  http = request(app.getHttpServer());
});

afterAll(async () => {
  await app?.close();
});

describe('Namma Aalu booking flow', () => {
  let customer: string;
  let murugan: string;
  let arun: string;
  let admin: string;
  let bookingId: string;

  it('logs everyone in with OTP', async () => {
    customer = await login(CUSTOMER, 'CUSTOMER');
    murugan = await login(MURUGAN, 'PARTNER');
    arun = await login(ARUN, 'PARTNER');
    admin = await login(ADMIN, 'ADMIN');
  });

  it('rejects a wrong OTP and unknown admins', async () => {
    await http.post('/v1/auth/otp/request').send({ phone: '+919111111111', role: 'CUSTOMER' }).expect(200);
    await http.post('/v1/auth/otp/verify').send({ phone: '+919111111111', role: 'CUSTOMER', code: '000000' }).expect(401);
    await http.post('/v1/auth/otp/request').send({ phone: '+919111111111', role: 'ADMIN' }).expect(403);
  });

  it('keeps roles apart', async () => {
    await http.get('/v1/ops/dashboard').set(bearer(customer)).expect(403);
    await http.get('/v1/partner/offers').set(bearer(customer)).expect(403);
    await http.get('/v1/bookings').expect(401);
  });

  it('books an urgent plumbing job and offers it to nearby plumbers', async () => {
    const cats = await http.get('/v1/catalog/categories').expect(200);
    const plumbing = cats.body.find((c: { slug: string }) => c.slug === 'plumbing');
    const tap = plumbing.services.find((s: { name: string }) => s.name === 'Tap or leak repair');
    const addresses = await http.get('/v1/me/addresses').set(bearer(customer)).expect(200);

    const quote = await http.get(`/v1/bookings/quote?serviceId=${tap.id}`).set(bearer(customer)).expect(200);
    expect(quote.body.total).toBe(19900 + 4900);

    const res = await http
      .post('/v1/bookings')
      .set(bearer(customer))
      .send({ serviceId: tap.id, addressId: addresses.body[0].id, urgent: true, notes: 'Kitchen tap dripping' })
      .expect(201);
    bookingId = res.body.id;
    expect(res.body.status).toBe('SEARCHING');
    expect(res.body.code).toMatch(/^NA-[A-Z0-9]{6}$/);
    expect(res.body.startOtp).toBeNull();

    const mOffers = await http.get('/v1/partner/offers').set(bearer(murugan)).expect(200);
    const aOffers = await http.get('/v1/partner/offers').set(bearer(arun)).expect(200);
    expect(mOffers.body).toHaveLength(1);
    expect(aOffers.body).toHaveLength(1);
    expect(mOffers.body[0].area).toBe('Velachery');
    expect(mOffers.body[0].estimatedEarning).toBe(19900 - 3582); // 18% commission on Rs 199
  });

  it('gives the job to the first partner who accepts', async () => {
    const m = await http.get('/v1/partner/offers').set(bearer(murugan));
    const a = await http.get('/v1/partner/offers').set(bearer(arun));
    await http.post(`/v1/partner/offers/${m.body[0].id}/accept`).set(bearer(murugan)).expect(200);
    await http.post(`/v1/partner/offers/${a.body[0].id}/accept`).set(bearer(arun)).expect(409);

    const b = await http.get(`/v1/bookings/${bookingId}`).set(bearer(customer)).expect(200);
    expect(b.body.status).toBe('ASSIGNED');
    expect(b.body.partner.name).toBe('Murugan K');
    expect(b.body.startOtp).toMatch(/^\d{4}$/);
    expect(b.body.partner.maskedPhone).not.toContain('900000001');
  });

  it('runs the job with OTP start, an approved part and OTP end', async () => {
    const before = await http.get(`/v1/bookings/${bookingId}`).set(bearer(customer));
    await http.post(`/v1/partner/jobs/${bookingId}/arrived`).set(bearer(murugan)).expect(200);
    const wrong = before.body.startOtp === '0000' ? '1111' : '0000';
    await http.post(`/v1/partner/jobs/${bookingId}/start`).set(bearer(murugan)).send({ otp: wrong }).expect(400);
    await http.post(`/v1/partner/jobs/${bookingId}/start`).set(bearer(murugan)).send({ otp: before.body.startOtp }).expect(200);

    const addon = await http
      .post(`/v1/partner/jobs/${bookingId}/addons`)
      .set(bearer(murugan))
      .send({ title: 'New tap cartridge', amount: 25000, isPart: true })
      .expect(201);
    await http.post(`/v1/bookings/${bookingId}/addons/${addon.body.id}/approve`).set(bearer(customer)).expect(200);
    await http.post(`/v1/bookings/${bookingId}/addons/${addon.body.id}/approve`).set(bearer(customer)).expect(409);

    const during = await http.get(`/v1/bookings/${bookingId}`).set(bearer(customer));
    expect(during.body.status).toBe('IN_PROGRESS');
    expect(during.body.endOtp).toMatch(/^\d{4}$/);
    expect(during.body.price.total).toBe(19900 + 25000 + 4900);

    // a scheduled job cannot be taken while busy
    await http.post(`/v1/partner/jobs/${bookingId}/complete`).set(bearer(murugan)).send({ otp: during.body.endOtp }).expect(200);
    const after = await http.get(`/v1/bookings/${bookingId}`).set(bearer(customer));
    expect(after.body.status).toBe('COMPLETED');
    expect(after.body.warrantyUntil).toBeTruthy();
  });

  it('takes payment once, even if confirmed twice, and balances the ledger', async () => {
    const order = await http.post('/v1/payments/order').set(bearer(customer)).send({ bookingId }).expect(200);
    expect(order.body.provider).toBe('mock');
    expect(order.body.amount).toBe(49800);
    const checkout = await http.post('/v1/payments/mock-checkout').set(bearer(customer)).send({ orderId: order.body.orderId }).expect(200);
    const verifyBody = { orderId: order.body.orderId, paymentId: checkout.body.paymentId, signature: checkout.body.signature };
    await http.post('/v1/payments/verify').set(bearer(customer)).send({ ...verifyBody, signature: 'bad' }).expect(400);
    await http.post('/v1/payments/verify').set(bearer(customer)).send(verifyBody).expect(200);
    await http.post('/v1/payments/verify').set(bearer(customer)).send(verifyBody).expect(200);

    const b = await http.get(`/v1/bookings/${bookingId}`).set(bearer(customer));
    expect(b.body.status).toBe('PAID');

    const tb = await http.get('/v1/ops/ledger/trial-balance').set(bearer(admin)).expect(200);
    expect(tb.body.balanced).toBe(true);
    expect(tb.body.totalDebit).toBe(49800); // captured once
    const commission = tb.body.accounts.find((a: { account: string }) => a.account === 'REVENUE_COMMISSION');
    expect(commission.credit).toBe(3582); // labour only: 18% of Rs 199, nothing on the Rs 250 part

    const earnings = await http.get('/v1/partner/earnings').set(bearer(murugan)).expect(200);
    expect(earnings.body.pendingPayout).toBe(19900 + 25000 - 3582);
    expect(earnings.body.today.jobs).toBe(1);
  });

  it('pays the partner out and lets the customer rate', async () => {
    const run = await http.post('/v1/ops/payouts/run').set(bearer(admin)).expect(200);
    expect(run.body.results).toEqual([expect.objectContaining({ amount: 41318, status: 'PROCESSED' })]);
    const earnings = await http.get('/v1/partner/earnings').set(bearer(murugan));
    expect(earnings.body.pendingPayout).toBe(0);

    await http.post(`/v1/bookings/${bookingId}/rating`).set(bearer(customer)).send({ stars: 4, comment: 'Quick and clean' }).expect(200);
    const me = await http.get('/v1/partner/me').set(bearer(murugan));
    expect(me.body.rating).toBe(4);
    expect(me.body.jobsDone).toBe(1);
  });

  it('refunds by reversing the ledger', async () => {
    await http.post(`/v1/ops/bookings/${bookingId}/refund`).set(bearer(admin)).send({ reason: 'Leak came back' }).expect(200);
    const tb = await http.get('/v1/ops/ledger/trial-balance').set(bearer(admin));
    expect(tb.body.balanced).toBe(true);
    const detail = await http.get(`/v1/ops/bookings/${bookingId}`).set(bearer(admin)).expect(200);
    expect(detail.body.payments[0].status).toBe('REFUNDED');
    expect(detail.body.offers.length).toBe(2);
  });

  it('onboards a new partner who goes live after approval', async () => {
    const token = await login(NEW_PARTNER, 'PARTNER');
    await http.patch('/v1/partner/status').set(bearer(token)).send({ online: true }).expect(403);
    const ob = await http
      .post('/v1/partner/onboarding')
      .set(bearer(token))
      .send({ displayName: 'Karthik S', city: 'Chennai', categorySlugs: ['electrical'], upiId: 'karthik@okicici' })
      .expect(200);
    expect(ob.body.status).toBe('PENDING_REVIEW');

    const pending = await http.get('/v1/ops/partners?status=PENDING_REVIEW').set(bearer(admin)).expect(200);
    const karthik = pending.body.find((p: { phone: string }) => p.phone === NEW_PARTNER);
    await http.post(`/v1/ops/partners/${karthik.id}/approve`).set(bearer(admin)).expect(200);
    await http.patch('/v1/partner/status').set(bearer(token)).send({ online: true }).expect(200);
    await http.post('/v1/partner/location').set(bearer(token)).send({ lat: 12.98, lng: 80.22 }).expect(200);

    const dash = await http.get('/v1/ops/dashboard').set(bearer(admin)).expect(200);
    expect(dash.body.onlinePartners).toBe(4);
  });

  it('lets ops assign a job by hand and the customer cancel one', async () => {
    const cats = await http.get('/v1/catalog/categories');
    const fan = cats.body.find((c: { slug: string }) => c.slug === 'electrical').services[0];
    const addr = await http.get('/v1/me/addresses').set(bearer(customer));
    const slot = new Date(Date.now() + 3 * 3600_000).toISOString();
    const b = await http
      .post('/v1/bookings')
      .set(bearer(customer))
      .send({ serviceId: fan.id, addressId: addr.body[0].id, urgent: false, slotStart: slot })
      .expect(201);
    const selvi = (await http.get('/v1/ops/partners').set(bearer(admin))).body.find((p: { name: string }) => p.name === 'Selvi R');
    await http.post(`/v1/ops/bookings/${b.body.id}/assign`).set(bearer(admin)).send({ partnerId: selvi.id }).expect(200);
    const assigned = await http.get(`/v1/bookings/${b.body.id}`).set(bearer(customer));
    expect(assigned.body.status).toBe('ASSIGNED');
    await http.post(`/v1/bookings/${b.body.id}/cancel`).set(bearer(customer)).send({ reason: 'Plans changed' }).expect(200);
    await http.post(`/v1/bookings/${b.body.id}/cancel`).set(bearer(customer)).send({}).expect(400);
  });
});
