import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { bookingCode, maskPhone, numericCode } from '../common/util';
import { DbService, Tx } from '../db/db';
import {
  addons,
  addresses,
  bookingEvents,
  bookings,
  BookingStatus,
  jobOffers,
  partners,
  payments,
  ratings,
  services,
} from '../db/schema';
import { DispatchService } from '../dispatch/dispatch.service';
import { priceBreakdown } from '../pricing/pricing';
import { RealtimeService } from '../realtime/realtime';

export type Actor = 'CUSTOMER' | 'PARTNER' | 'ADMIN' | 'SYSTEM';

export function loadBooking(db: Tx, id: string) {
  return db.query.bookings.findFirst({
    where: eq(bookings.id, id),
    with: {
      service: { with: { category: true } },
      address: true,
      partner: { with: { user: true } },
      addons: { orderBy: asc(addons.createdAt) },
      events: { orderBy: asc(bookingEvents.createdAt) },
      payments: { orderBy: desc(payments.createdAt) },
      rating: true,
      customer: true,
    },
  });
}

export type FullBooking = NonNullable<Awaited<ReturnType<typeof loadBooking>>>;

const CANCELLABLE: BookingStatus[] = ['SEARCHING', 'ASSIGNED', 'ARRIVED', 'UNFULFILLED'];

@Injectable()
export class BookingsService {
  constructor(
    private readonly dbs: DbService,
    private readonly dispatch: DispatchService,
    private readonly realtime: RealtimeService,
  ) {}

  private get db() {
    return this.dbs.db;
  }

  // ---------- helpers ----------

  breakdown(b: Pick<FullBooking, 'servicePrice' | 'quantity' | 'visitFee' | 'commissionBps' | 'taxBps' | 'addons'>) {
    return priceBreakdown({
      servicePrice: b.servicePrice,
      quantity: b.quantity,
      visitFee: b.visitFee,
      commissionBps: b.commissionBps,
      taxBps: b.taxBps,
      addons: b.addons.filter((a) => a.status === 'APPROVED'),
    });
  }

  async event(tx: Tx, bookingId: string, type: string, actor: Actor, data?: Record<string, unknown>) {
    await tx.insert(bookingEvents).values({ bookingId, type, actor, data: data ?? null });
  }

  /**
   * Moves a booking between states atomically. Fails with 409 when another
   * request already moved it, so two taps never double-apply.
   */
  async transition(tx: Tx, bookingId: string, from: BookingStatus[], to: BookingStatus, extra: Partial<typeof bookings.$inferInsert> = {}) {
    const rows = await tx
      .update(bookings)
      .set({ ...extra, status: to })
      .where(and(eq(bookings.id, bookingId), inArray(bookings.status, from)))
      .returning({ id: bookings.id });
    if (rows.length !== 1) throw new ConflictException('This booking has already moved on. Refresh and try again.');
  }

  async load(id: string): Promise<FullBooking> {
    const b = await loadBooking(this.db, id);
    if (!b) throw new NotFoundException('Booking not found');
    return b;
  }

  notify(b: { id: string; customerId: string; partner?: { userId: string } | null }, type: string) {
    const payload = { bookingId: b.id, type };
    this.realtime.toUser(b.customerId, 'booking.updated', payload);
    if (b.partner) this.realtime.toUser(b.partner.userId, 'booking.updated', payload);
    this.realtime.toOps('booking.updated', payload);
  }

  /** What the customer may see. OTPs appear only when the customer needs to read them out. */
  customerView(b: FullBooking) {
    const showStart = b.status === 'ASSIGNED' || b.status === 'ARRIVED';
    const showEnd = b.status === 'IN_PROGRESS';
    return {
      id: b.id,
      code: b.code,
      status: b.status,
      urgent: b.urgent,
      slotStart: b.slotStart,
      quantity: b.quantity,
      notes: b.notes,
      createdAt: b.createdAt,
      warrantyUntil: b.warrantyUntil,
      service: {
        id: b.service.id,
        name: b.service.name,
        nameTa: b.service.nameTa,
        category: b.service.category.name,
        warrantyDays: b.service.warrantyDays,
      },
      address: b.address,
      partner: b.partner
        ? {
            name: b.partner.displayName,
            rating: Math.round(b.partner.ratingAvg * 10) / 10,
            jobsDone: b.partner.jobsDone,
            lat: b.partner.lat,
            lng: b.partner.lng,
            maskedPhone: maskPhone(b.partner.user.phone),
          }
        : null,
      startOtp: showStart ? b.startOtp : null,
      endOtp: showEnd ? b.endOtp : null,
      addons: b.addons,
      price: this.breakdown(b),
      events: b.events.map((e) => ({ type: e.type, actor: e.actor, at: e.createdAt })),
      rating: b.rating ? { stars: b.rating.stars, comment: b.rating.comment } : null,
      payment: b.payments[0] ? { status: b.payments[0].status, amount: b.payments[0].amount } : null,
    };
  }

  // ---------- customer ----------

  private activeService(id: string) {
    return this.db.query.services.findFirst({ where: and(eq(services.id, id), eq(services.active, true)), with: { category: true } });
  }

  async quote(serviceId: string, quantity: number) {
    const s = await this.activeService(serviceId);
    if (!s) throw new NotFoundException('Service not found');
    return priceBreakdown({
      servicePrice: s.basePrice,
      quantity,
      visitFee: s.visitFee,
      commissionBps: s.category.commissionBps,
      taxBps: s.category.taxBps,
      addons: [],
    });
  }

  async create(
    customerId: string,
    dto: { serviceId: string; addressId: string; urgent: boolean; slotStart?: string; quantity?: number; notes?: string },
  ) {
    const [service, address] = await Promise.all([
      this.activeService(dto.serviceId),
      this.db.query.addresses.findFirst({
        where: and(eq(addresses.id, dto.addressId), eq(addresses.userId, customerId), eq(addresses.archived, false)),
      }),
    ]);
    if (!service || !service.category.active) throw new NotFoundException('Service not available');
    if (!address) throw new NotFoundException('Address not found');

    let slotStart: Date | null = null;
    if (!dto.urgent) {
      if (!dto.slotStart) throw new BadRequestException('Pick a time slot or choose urgent');
      slotStart = new Date(dto.slotStart);
      const now = Date.now();
      if (isNaN(slotStart.getTime()) || slotStart.getTime() < now + 30 * 60_000 || slotStart.getTime() > now + 14 * 86400_000) {
        throw new BadRequestException('Slot must be between 30 minutes and 14 days from now');
      }
    }

    const id = await this.db.transaction(async (tx) => {
      const [b] = await tx
        .insert(bookings)
        .values({
          code: bookingCode(),
          customerId,
          addressId: address.id,
          serviceId: service.id,
          urgent: dto.urgent,
          slotStart,
          quantity: dto.quantity ?? 1,
          notes: dto.notes,
          servicePrice: service.basePrice,
          visitFee: service.visitFee,
          commissionBps: service.category.commissionBps,
          taxBps: service.category.taxBps,
          startOtp: numericCode(4),
          endOtp: numericCode(4),
        })
        .returning({ id: bookings.id });
      await this.event(tx, b.id, 'CREATED', 'CUSTOMER', { urgent: dto.urgent });
      return b.id;
    });

    // MVP: scheduled jobs are offered right away so a partner commits to the slot early.
    await this.dispatch.runRound(id);
    return this.customerView(await this.load(id));
  }

  async listForCustomer(customerId: string) {
    const rows = await this.db.query.bookings.findMany({
      where: eq(bookings.customerId, customerId),
      orderBy: desc(bookings.createdAt),
      limit: 50,
      columns: { id: true },
    });
    const full = await Promise.all(rows.map((r) => this.load(r.id)));
    return full.map((b) => this.customerView(b));
  }

  async getForCustomer(customerId: string, id: string) {
    const b = await this.load(id);
    if (b.customerId !== customerId) throw new NotFoundException('Booking not found');
    return this.customerView(b);
  }

  async cancel(id: string, actor: Actor, reason: string, customerId?: string) {
    const b = await this.load(id);
    if (customerId && b.customerId !== customerId) throw new NotFoundException('Booking not found');
    if (!CANCELLABLE.includes(b.status)) throw new BadRequestException('This booking can no longer be cancelled');
    await this.db.transaction(async (tx) => {
      await this.transition(tx, id, CANCELLABLE, 'CANCELLED');
      await tx
        .update(jobOffers)
        .set({ status: 'CLOSED' })
        .where(and(eq(jobOffers.bookingId, id), eq(jobOffers.status, 'PENDING')));
      await this.event(tx, id, 'CANCELLED', actor, { reason });
    });
    this.notify(b, 'CANCELLED');
    return { ok: true };
  }

  async decideAddon(customerId: string, bookingId: string, addonId: string, approve: boolean) {
    const b = await this.load(bookingId);
    if (b.customerId !== customerId) throw new NotFoundException('Booking not found');
    if (b.status !== 'IN_PROGRESS') throw new BadRequestException('Extras can only be approved while the job is in progress');
    await this.db.transaction(async (tx) => {
      const rows = await tx
        .update(addons)
        .set({ status: approve ? 'APPROVED' : 'REJECTED' })
        .where(and(eq(addons.id, addonId), eq(addons.bookingId, bookingId), eq(addons.status, 'PROPOSED')))
        .returning({ id: addons.id });
      if (rows.length !== 1) throw new ConflictException('This extra was already decided');
      await this.event(tx, bookingId, approve ? 'ADDON_APPROVED' : 'ADDON_REJECTED', 'CUSTOMER', { addonId });
    });
    this.notify(b, approve ? 'ADDON_APPROVED' : 'ADDON_REJECTED');
    return { ok: true };
  }

  async rate(customerId: string, bookingId: string, stars: number, comment?: string) {
    const b = await this.load(bookingId);
    if (b.customerId !== customerId) throw new NotFoundException('Booking not found');
    if (b.status !== 'PAID' || !b.partnerId) throw new BadRequestException('You can rate after paying');
    if (b.rating) throw new ConflictException('Already rated');
    const partnerId = b.partnerId;
    await this.db.transaction(async (tx) => {
      await tx.insert(ratings).values({ bookingId, userId: customerId, stars, comment });
      // the first real rating replaces the 5.0 starting value
      await tx
        .update(partners)
        .set({
          ratingAvg: sql`CASE WHEN ${partners.ratingCount} = 0 THEN ${stars}::float8
                         ELSE (${partners.ratingAvg} * ${partners.ratingCount} + ${stars}) / (${partners.ratingCount} + 1) END`,
          ratingCount: sql`${partners.ratingCount} + 1`,
        })
        .where(eq(partners.id, partnerId));
      await this.event(tx, bookingId, 'RATED', 'CUSTOMER', { stars });
    });
    return { ok: true };
  }

  // ---------- partner ----------

  private async loadForPartner(partnerId: string, bookingId: string) {
    const b = await this.load(bookingId);
    if (b.partnerId !== partnerId) throw new ForbiddenException('This job is not assigned to you');
    return b;
  }

  async partnerArrived(partnerId: string, bookingId: string) {
    const b = await this.loadForPartner(partnerId, bookingId);
    await this.db.transaction(async (tx) => {
      await this.transition(tx, bookingId, ['ASSIGNED'], 'ARRIVED');
      await this.event(tx, bookingId, 'ARRIVED', 'PARTNER');
    });
    this.notify(b, 'ARRIVED');
    return { ok: true };
  }

  async partnerStart(partnerId: string, bookingId: string, otp: string) {
    const b = await this.loadForPartner(partnerId, bookingId);
    if (otp !== b.startOtp) throw new BadRequestException('Start OTP does not match. Ask the customer to read it from their app.');
    await this.db.transaction(async (tx) => {
      await this.transition(tx, bookingId, ['ASSIGNED', 'ARRIVED'], 'IN_PROGRESS');
      await this.event(tx, bookingId, 'STARTED', 'PARTNER');
    });
    this.notify(b, 'STARTED');
    return { ok: true };
  }

  async partnerProposeAddon(partnerId: string, bookingId: string, dto: { title: string; amount: number; isPart: boolean; photoUrl?: string }) {
    const b = await this.loadForPartner(partnerId, bookingId);
    if (b.status !== 'IN_PROGRESS') throw new BadRequestException('Extras can be added only while the job is in progress');
    const addon = await this.db.transaction(async (tx) => {
      const [a] = await tx.insert(addons).values({ bookingId, ...dto }).returning();
      await this.event(tx, bookingId, 'ADDON_PROPOSED', 'PARTNER', { addonId: a.id, amount: a.amount });
      return a;
    });
    this.notify(b, 'ADDON_PROPOSED');
    return addon;
  }

  async partnerComplete(partnerId: string, bookingId: string, otp: string) {
    const b = await this.loadForPartner(partnerId, bookingId);
    if (otp !== b.endOtp) throw new BadRequestException('End OTP does not match. Ask the customer to read it from their app.');
    await this.db.transaction(async (tx) => {
      await this.transition(tx, bookingId, ['IN_PROGRESS'], 'COMPLETED', {
        warrantyUntil: new Date(Date.now() + b.service.warrantyDays * 86400_000),
      });
      // extras the customer never answered are dropped, never charged
      await tx
        .update(addons)
        .set({ status: 'REJECTED' })
        .where(and(eq(addons.bookingId, bookingId), eq(addons.status, 'PROPOSED')));
      await tx
        .update(partners)
        .set({ jobsDone: sql`${partners.jobsDone} + 1` })
        .where(eq(partners.id, partnerId));
      await this.event(tx, bookingId, 'COMPLETED', 'PARTNER');
    });
    this.notify(b, 'COMPLETED');
    return { ok: true };
  }
}
