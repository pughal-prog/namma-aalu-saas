import { BadRequestException, ForbiddenException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { and, eq } from 'drizzle-orm';
import { BookingsService } from '../bookings/bookings.service';
import { DbService } from '../db/db';
import { partners, payments, payouts, webhookEvents } from '../db/schema';
import { Accounts, LedgerService } from './ledger.service';
import { MockGateway, MockPayoutRail, PAYMENT_GATEWAY, PaymentGateway } from './providers';

@Injectable()
export class PaymentsService {
  private readonly log = new Logger('Payments');

  constructor(
    private readonly dbs: DbService,
    private readonly bookings: BookingsService,
    private readonly ledger: LedgerService,
    private readonly payoutRail: MockPayoutRail,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
  ) {}

  private get db() {
    return this.dbs.db;
  }

  /** Step 1: customer taps Pay. Creates (or reuses) a gateway order for the final amount. */
  async createOrder(customerId: string, bookingId: string) {
    const b = await this.bookings.load(bookingId);
    if (b.customerId !== customerId) throw new NotFoundException('Booking not found');
    if (b.status !== 'COMPLETED') throw new BadRequestException('Payment opens after the job is marked done');
    const price = this.bookings.breakdown(b);

    let payment = b.payments.find((p) => p.status === 'CREATED' && p.amount === price.total);
    if (!payment) {
      const { orderId } = await this.gateway.createOrder(price.total, b.code, { bookingId: b.id, bookingCode: b.code });
      [payment] = await this.db
        .insert(payments)
        .values({
          bookingId: b.id,
          provider: this.gateway.name,
          providerOrderId: orderId,
          amount: price.total,
          partnerShare: price.partnerShare,
          commission: price.commission,
          visitFee: price.visitFee,
          tax: price.tax,
        })
        .returning();
    }
    return {
      provider: this.gateway.name,
      keyId: this.gateway.publicKeyId,
      orderId: payment.providerOrderId,
      amount: payment.amount,
      currency: 'INR',
      bookingCode: b.code,
      prefill: { contact: b.customer.phone, name: b.customer.name ?? '' },
      price,
    };
  }

  /** Dev only: stands in for the Razorpay checkout sheet when running on the mock gateway. */
  mockCheckout(orderId: string) {
    if (!(this.gateway instanceof MockGateway)) throw new ForbiddenException('Mock checkout is disabled when Razorpay keys are set');
    return this.gateway.simulateCheckout(orderId);
  }

  /** Step 2: the app returns the checkout result; verify the signature, then capture. */
  async verify(customerId: string, orderId: string, paymentId: string, signature: string) {
    const payment = await this.db.query.payments.findFirst({ where: eq(payments.providerOrderId, orderId), with: { booking: true } });
    if (!payment || payment.booking.customerId !== customerId) throw new NotFoundException('Payment not found');
    if (!this.gateway.verifyPaymentSignature(orderId, paymentId, signature)) throw new BadRequestException('Payment signature is invalid');
    await this.capture(payment.id, paymentId);
    return { ok: true, status: 'PAID' };
  }

  /**
   * Idempotent: the app callback and the webhook may both arrive; only the
   * first one moves money in the ledger.
   */
  async capture(paymentRowId: string, providerPaymentId: string) {
    const captured = await this.db.transaction(async (tx) => {
      const moved = await tx
        .update(payments)
        .set({ status: 'CAPTURED', providerPaymentId, capturedAt: new Date() })
        .where(and(eq(payments.id, paymentRowId), eq(payments.status, 'CREATED')))
        .returning();
      if (moved.length === 0) return null; // already captured
      const p = moved[0];
      const booking = await tx.query.bookings.findFirst({ where: (b, { eq: e }) => e(b.id, p.bookingId), with: { partner: true } });
      if (!booking?.partnerId || !booking.partner) throw new Error('Captured payment for a booking with no partner');
      await this.bookings.transition(tx, p.bookingId, ['COMPLETED'], 'PAID');
      await this.ledger.post(tx, `pay_${p.id}`, `Payment for ${booking.code}`, [
        { account: Accounts.gatewayClearing, debit: p.amount },
        { account: Accounts.partnerPayable(booking.partnerId), credit: p.partnerShare },
        { account: Accounts.revenueCommission, credit: p.commission },
        { account: Accounts.revenueVisitFee, credit: p.visitFee },
        { account: Accounts.taxPayable, credit: p.tax },
      ]);
      await this.bookings.event(tx, p.bookingId, 'PAID', 'CUSTOMER', { amount: p.amount, provider: p.provider });
      return { payment: p, booking, partner: booking.partner };
    });
    if (!captured) return;
    const { payment, booking, partner } = captured;

    // Razorpay Route: send the partner's share straight to their linked account.
    if (partner.linkedAccountId && this.gateway.name === 'razorpay' && payment.partnerShare > 0) {
      try {
        const { transferId } = await this.gateway.transfer(providerPaymentId, partner.linkedAccountId, payment.partnerShare);
        await this.db.transaction(async (tx) => {
          await tx.update(payments).set({ transferId }).where(eq(payments.id, payment.id));
          await this.ledger.post(tx, `trf_${payment.id}`, `Route transfer ${transferId}`, [
            { account: Accounts.partnerPayable(partner.id), debit: payment.partnerShare },
            { account: Accounts.gatewayClearing, credit: payment.partnerShare },
          ]);
        });
      } catch (e) {
        // the daily payout picks up anything a transfer missed
        this.log.error(`Route transfer failed for payment ${payment.id}: ${(e as Error).message}`);
      }
    }
    this.bookings.notify({ ...booking, partner }, 'PAID');
  }

  async handleWebhook(rawBody: Buffer, signature: string, eventId: string) {
    if (!this.gateway.verifyWebhook(rawBody, signature)) throw new BadRequestException('Bad webhook signature');
    const body = JSON.parse(rawBody.toString('utf8'));
    const inserted = await this.db
      .insert(webhookEvents)
      .values({ id: eventId, provider: 'razorpay', type: String(body.event), payload: body })
      .onConflictDoNothing()
      .returning({ id: webhookEvents.id });
    if (inserted.length === 0) return { ok: true, duplicate: true };
    if (body.event === 'payment.captured') {
      const entity = body.payload?.payment?.entity;
      const payment = entity?.order_id ? await this.db.query.payments.findFirst({ where: eq(payments.providerOrderId, entity.order_id) }) : null;
      if (payment) await this.capture(payment.id, entity.id);
    }
    return { ok: true };
  }

  /** Full refund, reversing every ledger leg of the original payment. */
  async refund(bookingId: string, reason: string) {
    const payment = await this.db.query.payments.findFirst({
      where: and(eq(payments.bookingId, bookingId), eq(payments.status, 'CAPTURED')),
      with: { booking: true },
    });
    if (!payment || !payment.providerPaymentId || !payment.booking.partnerId) throw new BadRequestException('No captured payment to refund');
    const partnerId = payment.booking.partnerId;
    const { refundId } = await this.gateway.refund(payment.providerPaymentId, payment.amount);
    await this.db.transaction(async (tx) => {
      const moved = await tx
        .update(payments)
        .set({ status: 'REFUNDED' })
        .where(and(eq(payments.id, payment.id), eq(payments.status, 'CAPTURED')))
        .returning({ id: payments.id });
      if (moved.length !== 1) throw new BadRequestException('Already refunded');
      // if the partner was already paid out, their payable goes negative and is recovered from future jobs
      await this.ledger.post(tx, `rfnd_${payment.id}`, `Refund ${refundId}: ${reason}`, [
        { account: Accounts.partnerPayable(partnerId), debit: payment.partnerShare },
        { account: Accounts.revenueCommission, debit: payment.commission },
        { account: Accounts.revenueVisitFee, debit: payment.visitFee },
        { account: Accounts.taxPayable, debit: payment.tax },
        { account: Accounts.gatewayClearing, credit: payment.amount },
      ]);
      await this.bookings.event(tx, bookingId, 'REFUNDED', 'ADMIN', { amount: payment.amount, reason, refundId });
    });
    return { ok: true, refundId };
  }

  /** Pays every partner whatever the ledger says they are owed. */
  async runPayouts() {
    const balances = await this.ledger.partnerBalances();
    const results: { partnerId: string; amount: number; status: string }[] = [];
    for (const { partnerId, owed } of balances) {
      if (owed <= 0) continue;
      const partner = await this.db.query.partners.findFirst({ where: eq(partners.id, partnerId) });
      if (!partner) continue;
      const [payout] = await this.db.insert(payouts).values({ partnerId, amount: owed }).returning();
      try {
        const { reference } = await this.payoutRail.pay(partner, owed);
        await this.db.transaction(async (tx) => {
          await tx.update(payouts).set({ status: 'PROCESSED', providerRef: reference, processedAt: new Date() }).where(eq(payouts.id, payout.id));
          await this.ledger.post(tx, `po_${payout.id}`, `Payout ${reference}`, [
            { account: Accounts.partnerPayable(partnerId), debit: owed },
            { account: Accounts.gatewayClearing, credit: owed },
          ]);
        });
        results.push({ partnerId, amount: owed, status: 'PROCESSED' });
      } catch (e) {
        await this.db.update(payouts).set({ status: 'FAILED' }).where(eq(payouts.id, payout.id));
        this.log.error(`Payout ${payout.id} failed: ${(e as Error).message}`);
        results.push({ partnerId, amount: owed, status: 'FAILED' });
      }
    }
    return { count: results.length, results };
  }

  @Cron(process.env.PAYOUT_CRON ?? '30 15 * * *', { name: 'daily-payouts' })
  async dailyPayouts() {
    const r = await this.runPayouts();
    this.log.log(`Daily payouts: ${r.count} partners`);
  }
}
