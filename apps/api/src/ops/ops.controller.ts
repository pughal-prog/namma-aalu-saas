import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { and, asc, count, desc, eq, gte, ilike, inArray, or, sum } from 'drizzle-orm';
import { Auth } from '../common/auth';
import { BookingsService, loadBooking } from '../bookings/bookings.service';
import { DbService } from '../db/db';
import { bookings, bookingStatusEnum, BookingStatus, jobOffers, partners, partnerStatusEnum, PartnerStatus, payments, payouts, users } from '../db/schema';
import { LedgerService } from '../payments/ledger.service';
import { PaymentsService } from '../payments/payments.service';

class BookingsQuery {
  @IsOptional() @IsIn(bookingStatusEnum.enumValues) status?: BookingStatus;
  @IsOptional() @IsString() @MaxLength(40) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) take?: number;
}

class PartnersQuery {
  @IsOptional() @IsIn(partnerStatusEnum.enumValues) status?: PartnerStatus;
}

class AssignDto {
  @IsUUID() partnerId!: string;
}

class ReasonDto {
  @IsString() @MaxLength(200) reason!: string;
}

function startOfTodayUtc() {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

@ApiTags('ops')
@Controller('v1/ops')
@Auth('ADMIN')
export class OpsController {
  constructor(
    private readonly dbs: DbService,
    private readonly bookings: BookingsService,
    private readonly payments: PaymentsService,
    private readonly ledger: LedgerService,
  ) {}

  private get db() {
    return this.dbs.db;
  }

  @Get('dashboard')
  async dashboard() {
    const today = startOfTodayUtc();
    const [byStatus, [created], [money], [online], [pending], [unfulfilled]] = await Promise.all([
      this.db.select({ status: bookings.status, n: count() }).from(bookings).groupBy(bookings.status),
      this.db.select({ n: count() }).from(bookings).where(gte(bookings.createdAt, today)),
      this.db
        .select({
          gmv: sum(payments.amount).mapWith(Number),
          commission: sum(payments.commission).mapWith(Number),
          visitFee: sum(payments.visitFee).mapWith(Number),
        })
        .from(payments)
        .where(and(eq(payments.status, 'CAPTURED'), gte(payments.capturedAt, today))),
      this.db.select({ n: count() }).from(partners).where(and(eq(partners.online, true), eq(partners.status, 'APPROVED'))),
      this.db.select({ n: count() }).from(partners).where(eq(partners.status, 'PENDING_REVIEW')),
      this.db.select({ n: count() }).from(bookings).where(eq(bookings.status, 'UNFULFILLED')),
    ]);
    return {
      bookingsToday: created.n,
      byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s.n])),
      gmvToday: money?.gmv ?? 0,
      platformRevenueToday: (money?.commission ?? 0) + (money?.visitFee ?? 0),
      onlinePartners: online.n,
      pendingPartners: pending.n,
      unfulfilled: unfulfilled.n,
    };
  }

  @Get('bookings')
  async listBookings(@Query() q: BookingsQuery) {
    const search = q.q?.trim();
    const customerIds = search
      ? (await this.db.select({ id: users.id }).from(users).where(ilike(users.phone, `%${search}%`))).map((r) => r.id)
      : [];
    const list = await this.db.query.bookings.findMany({
      where: and(
        q.status ? eq(bookings.status, q.status) : undefined,
        search
          ? or(ilike(bookings.code, `%${search}%`), customerIds.length ? inArray(bookings.customerId, customerIds) : undefined)
          : undefined,
      ),
      with: { service: true, address: true, customer: true, partner: true },
      orderBy: desc(bookings.createdAt),
      limit: q.take ?? 50,
    });
    return list.map((b) => ({
      id: b.id,
      code: b.code,
      status: b.status,
      urgent: b.urgent,
      slotStart: b.slotStart,
      createdAt: b.createdAt,
      service: b.service.name,
      area: b.address.area,
      customerPhone: b.customer.phone,
      partner: b.partner ? { id: b.partner.id, name: b.partner.displayName } : null,
    }));
  }

  @Get('bookings/:id')
  async booking(@Param('id', ParseUUIDPipe) id: string) {
    const b = await loadBooking(this.db, id);
    if (!b) throw new NotFoundException('Booking not found');
    const offers = await this.db.query.jobOffers.findMany({
      where: eq(jobOffers.bookingId, id),
      with: { partner: true },
      orderBy: asc(jobOffers.createdAt),
    });
    return {
      id: b.id,
      code: b.code,
      status: b.status,
      urgent: b.urgent,
      slotStart: b.slotStart,
      notes: b.notes,
      createdAt: b.createdAt,
      warrantyUntil: b.warrantyUntil,
      service: { name: b.service.name, category: b.service.category.name },
      address: b.address,
      customer: { id: b.customer.id, phone: b.customer.phone, name: b.customer.name },
      partner: b.partner ? { id: b.partner.id, name: b.partner.displayName, phone: b.partner.user.phone, rating: b.partner.ratingAvg } : null,
      price: this.bookings.breakdown(b),
      addons: b.addons,
      events: b.events,
      payments: b.payments,
      rating: b.rating,
      offers: offers.map((o) => ({
        id: o.id,
        partner: o.partner.displayName,
        round: o.round,
        score: Math.round(o.score * 1000) / 1000,
        distanceKm: Math.round(o.distanceKm * 10) / 10,
        status: o.status,
      })),
    };
  }

  /** Manual assignment by the city team, e.g. for unfulfilled jobs. */
  @Post('bookings/:id/assign')
  @HttpCode(200)
  async assign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDto) {
    const partner = await this.db.query.partners.findFirst({ where: eq(partners.id, dto.partnerId) });
    if (!partner || partner.status !== 'APPROVED') throw new BadRequestException('Partner is not approved');
    await this.db.transaction(async (tx) => {
      await this.bookings.transition(tx, id, ['SEARCHING', 'UNFULFILLED'], 'ASSIGNED', { partnerId: partner.id });
      await tx
        .update(jobOffers)
        .set({ status: 'CLOSED' })
        .where(and(eq(jobOffers.bookingId, id), eq(jobOffers.status, 'PENDING')));
      await this.bookings.event(tx, id, 'ASSIGNED', 'ADMIN', { partnerId: partner.id, manual: true });
    });
    const b = await this.bookings.load(id);
    this.bookings.notify(b, 'ASSIGNED');
    return { ok: true };
  }

  @Post('bookings/:id/cancel')
  @HttpCode(200)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    return this.bookings.cancel(id, 'ADMIN', dto.reason);
  }

  @Post('bookings/:id/refund')
  @HttpCode(200)
  refund(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    return this.payments.refund(id, dto.reason);
  }

  @Get('partners')
  async partners(@Query() q: PartnersQuery) {
    const list = await this.db.query.partners.findMany({
      where: q.status ? eq(partners.status, q.status) : undefined,
      with: { user: true, skills: { with: { category: true } } },
      orderBy: desc(partners.createdAt),
      limit: 200,
    });
    return list.map((p) => ({
      id: p.id,
      name: p.displayName || '(not set)',
      phone: p.user.phone,
      city: p.city,
      status: p.status,
      kycVerified: p.kycVerified,
      online: p.online,
      rating: Math.round(p.ratingAvg * 10) / 10,
      jobsDone: p.jobsDone,
      acceptRate: p.offersSeen ? Math.round((p.offersAccepted / p.offersSeen) * 100) : null,
      skills: p.skills.map((s) => s.category.name),
      upiId: p.upiId,
      createdAt: p.createdAt,
    }));
  }

  @Post('partners/:id/approve')
  @HttpCode(200)
  async approve(@Param('id', ParseUUIDPipe) id: string) {
    const p = await this.db.query.partners.findFirst({ where: eq(partners.id, id) });
    if (!p) throw new NotFoundException('Partner not found');
    if (!p.kycVerified || !p.displayName) throw new BadRequestException('Partner has not finished onboarding and KYC');
    await this.db.update(partners).set({ status: 'APPROVED' }).where(eq(partners.id, id));
    return { ok: true };
  }

  @Post('partners/:id/suspend')
  @HttpCode(200)
  async suspend(@Param('id', ParseUUIDPipe) id: string) {
    const rows = await this.db.update(partners).set({ status: 'SUSPENDED', online: false }).where(eq(partners.id, id)).returning({ id: partners.id });
    if (!rows.length) throw new NotFoundException('Partner not found');
    return { ok: true };
  }

  @Get('payouts')
  payouts() {
    return this.db.query.payouts.findMany({ with: { partner: true }, orderBy: desc(payouts.createdAt), limit: 100 });
  }

  @Post('payouts/run')
  @HttpCode(200)
  runPayouts() {
    return this.payments.runPayouts();
  }

  @Get('ledger/trial-balance')
  trialBalance() {
    return this.ledger.trialBalance();
  }
}
