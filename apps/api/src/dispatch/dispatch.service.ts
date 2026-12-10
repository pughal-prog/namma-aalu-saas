import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { and, between, count, desc, eq, exists, gt, gte, inArray, isNull, lt, notExists, notInArray, or, sql, sum } from 'drizzle-orm';
import { APP_CONFIG, AppConfig } from '../config';
import { haversineKm } from '../common/util';
import { DbService } from '../db/db';
import { bookingEvents, bookings, BookingStatus, jobOffers, partners, partnerSkills, payments } from '../db/schema';
import { priceBreakdown } from '../pricing/pricing';
import { RealtimeService } from '../realtime/realtime';

const ACTIVE_JOB: BookingStatus[] = ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'];
const FAIRNESS_CAP_PAISE = 2_000_00; // Rs 2,000 earned today = no more fairness boost

export interface Candidate {
  partnerId: string;
  userId: string;
  distanceKm: number;
  score: number;
}

/**
 * Scores a partner for a job. Weights favour the nearest good partner, but
 * the fairness term lifts partners who have earned less today so work is
 * spread across the network instead of piling onto the top few.
 */
export function scoreCandidate(input: {
  distanceKm: number;
  radiusKm: number;
  ratingAvg: number;
  offersSeen: number;
  offersAccepted: number;
  earnedTodayPaise: number;
}): number {
  const nearness = Math.max(0, 1 - input.distanceKm / input.radiusKm);
  const rating = Math.min(1, Math.max(0, input.ratingAvg / 5));
  const acceptance = input.offersSeen > 0 ? input.offersAccepted / input.offersSeen : 1;
  const fairness = 1 - Math.min(1, input.earnedTodayPaise / FAIRNESS_CAP_PAISE);
  return 0.45 * nearness + 0.25 * rating + 0.15 * acceptance + 0.15 * fairness;
}

function startOfTodayUtc() {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

@Injectable()
export class DispatchService {
  private readonly log = new Logger('Dispatch');
  private ticking = false;

  constructor(
    private readonly dbs: DbService,
    private readonly realtime: RealtimeService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get db() {
    return this.dbs.db;
  }

  /** Ranked, free, nearby, approved partners with the right skill who were not offered this job yet. */
  async findCandidates(bookingId: string): Promise<Candidate[]> {
    const b = await this.db.query.bookings.findFirst({
      where: eq(bookings.id, bookingId),
      with: { address: true, service: true, offers: { columns: { partnerId: true } } },
    });
    if (!b) return [];
    const { radiusKm, locationFreshMinutes } = this.config.dispatch;
    const dLat = radiusKm / 111;
    const dLng = radiusKm / (111 * Math.cos((b.address.lat * Math.PI) / 180));
    const offered = b.offers.map((o) => o.partnerId);

    const rows = await this.db
      .select()
      .from(partners)
      .where(
        and(
          eq(partners.status, 'APPROVED'),
          eq(partners.online, true),
          offered.length ? notInArray(partners.id, offered) : undefined,
          exists(
            this.db
              .select({ one: sql`1` })
              .from(partnerSkills)
              .where(and(eq(partnerSkills.partnerId, partners.id), eq(partnerSkills.categoryId, b.service.categoryId))),
          ),
          between(partners.lat, b.address.lat - dLat, b.address.lat + dLat),
          between(partners.lng, b.address.lng - dLng, b.address.lng + dLng),
          gte(partners.locationAt, new Date(Date.now() - locationFreshMinutes * 60_000)),
          notExists(
            this.db
              .select({ one: sql`1` })
              .from(bookings)
              .where(and(eq(bookings.partnerId, partners.id), inArray(bookings.status, ACTIVE_JOB))),
          ),
        ),
      );
    if (rows.length === 0) return [];

    const earned = await this.db
      .select({ partnerId: bookings.partnerId, total: sum(payments.partnerShare).mapWith(Number) })
      .from(payments)
      .innerJoin(bookings, eq(payments.bookingId, bookings.id))
      .where(
        and(
          eq(payments.status, 'CAPTURED'),
          gte(payments.capturedAt, startOfTodayUtc()),
          inArray(
            bookings.partnerId,
            rows.map((p) => p.id),
          ),
        ),
      )
      .groupBy(bookings.partnerId);
    const earnedBy = new Map(earned.map((e) => [e.partnerId, e.total ?? 0]));

    return rows
      .map((p) => {
        const distanceKm = haversineKm(b.address.lat, b.address.lng, p.lat!, p.lng!);
        return {
          partnerId: p.id,
          userId: p.userId,
          distanceKm,
          score: scoreCandidate({
            distanceKm,
            radiusKm,
            ratingAvg: p.ratingAvg,
            offersSeen: p.offersSeen,
            offersAccepted: p.offersAccepted,
            earnedTodayPaise: earnedBy.get(p.id) ?? 0,
          }),
        };
      })
      .filter((c) => c.distanceKm <= radiusKm)
      .sort((a, b) => b.score - a.score);
  }

  /** Runs the next offer round, or marks the booking unfulfilled after the last one. */
  async runRound(bookingId: string) {
    const b = await this.db.query.bookings.findFirst({ where: eq(bookings.id, bookingId) });
    if (!b || b.status !== 'SEARCHING') return;
    const { maxRounds, offerTtlSeconds, urgentFanout, scheduledFanout } = this.config.dispatch;
    const round = b.dispatchRound + 1;

    if (round > maxRounds) {
      const moved = await this.db
        .update(bookings)
        .set({ status: 'UNFULFILLED' })
        .where(and(eq(bookings.id, bookingId), eq(bookings.status, 'SEARCHING')))
        .returning({ id: bookings.id });
      if (moved.length === 1) {
        await this.db.insert(bookingEvents).values({ bookingId, type: 'UNFULFILLED', actor: 'SYSTEM', data: { rounds: maxRounds } });
        this.realtime.toUser(b.customerId, 'booking.updated', { bookingId, type: 'UNFULFILLED' });
        this.realtime.toOps('booking.unfulfilled', { bookingId });
      }
      return;
    }

    const candidates = (await this.findCandidates(bookingId)).slice(0, b.urgent ? urgentFanout : scheduledFanout);
    const expiresAt = new Date(Date.now() + offerTtlSeconds * 1000);
    await this.db.transaction(async (tx) => {
      await tx.update(bookings).set({ dispatchRound: round, lastDispatchAt: new Date() }).where(eq(bookings.id, bookingId));
      for (const c of candidates) {
        await tx.insert(jobOffers).values({ bookingId, partnerId: c.partnerId, round, score: c.score, distanceKm: c.distanceKm, expiresAt });
        await tx
          .update(partners)
          .set({ offersSeen: sql`${partners.offersSeen} + 1` })
          .where(eq(partners.id, c.partnerId));
      }
      await tx.insert(bookingEvents).values({ bookingId, type: 'DISPATCH_ROUND', actor: 'SYSTEM', data: { round, offered: candidates.length } });
    });
    for (const c of candidates) this.realtime.toUser(c.userId, 'offer.created', { bookingId });
  }

  async accept(partnerId: string, offerId: string) {
    const offer = await this.db.query.jobOffers.findFirst({ where: eq(jobOffers.id, offerId) });
    if (!offer || offer.partnerId !== partnerId) throw new NotFoundException('Offer not found');
    if (offer.status !== 'PENDING' || offer.expiresAt < new Date()) throw new ConflictException('This offer has expired');
    const [{ busy }] = await this.db
      .select({ busy: count() })
      .from(bookings)
      .where(and(eq(bookings.partnerId, partnerId), inArray(bookings.status, ACTIVE_JOB)));
    if (busy > 0) throw new BadRequestException('Finish your current job before accepting another');

    const booking = await this.db.transaction(async (tx) => {
      const taken = await tx
        .update(bookings)
        .set({ status: 'ASSIGNED', partnerId })
        .where(and(eq(bookings.id, offer.bookingId), eq(bookings.status, 'SEARCHING')))
        .returning();
      if (taken.length !== 1) {
        await tx.update(jobOffers).set({ status: 'CLOSED' }).where(eq(jobOffers.id, offerId));
        return null;
      }
      await tx.update(jobOffers).set({ status: 'ACCEPTED' }).where(eq(jobOffers.id, offerId));
      await tx
        .update(jobOffers)
        .set({ status: 'CLOSED' })
        .where(and(eq(jobOffers.bookingId, offer.bookingId), eq(jobOffers.status, 'PENDING')));
      await tx
        .update(partners)
        .set({ offersAccepted: sql`${partners.offersAccepted} + 1` })
        .where(eq(partners.id, partnerId));
      await tx.insert(bookingEvents).values({ bookingId: offer.bookingId, type: 'ASSIGNED', actor: 'PARTNER', data: { partnerId } });
      return taken[0];
    });
    if (!booking) throw new ConflictException('Another partner took this job first');
    this.realtime.toUser(booking.customerId, 'booking.updated', { bookingId: booking.id, type: 'ASSIGNED' });
    this.realtime.toOps('booking.updated', { bookingId: booking.id, type: 'ASSIGNED' });
    return { ok: true, bookingId: booking.id };
  }

  async decline(partnerId: string, offerId: string) {
    const rows = await this.db
      .update(jobOffers)
      .set({ status: 'DECLINED' })
      .where(and(eq(jobOffers.id, offerId), eq(jobOffers.partnerId, partnerId), eq(jobOffers.status, 'PENDING')))
      .returning({ id: jobOffers.id });
    if (rows.length !== 1) throw new ConflictException('This offer is no longer open');
    return { ok: true };
  }

  async pendingOffers(partnerId: string) {
    const offers = await this.db.query.jobOffers.findMany({
      where: and(eq(jobOffers.partnerId, partnerId), eq(jobOffers.status, 'PENDING'), gt(jobOffers.expiresAt, new Date())),
      with: { booking: { with: { service: { with: { category: true } }, address: true } } },
      orderBy: desc(jobOffers.createdAt),
    });
    return offers.map((o) => {
      const price = priceBreakdown({
        servicePrice: o.booking.servicePrice,
        quantity: o.booking.quantity,
        visitFee: o.booking.visitFee,
        commissionBps: o.booking.commissionBps,
        taxBps: o.booking.taxBps,
        addons: [],
      });
      return {
        id: o.id,
        bookingId: o.bookingId,
        expiresAt: o.expiresAt,
        distanceKm: Math.round(o.distanceKm * 10) / 10,
        service: o.booking.service.name,
        serviceTa: o.booking.service.nameTa,
        category: o.booking.service.category.name,
        area: o.booking.address.area, // full address only after accepting
        urgent: o.booking.urgent,
        slotStart: o.booking.slotStart,
        estimatedEarning: price.partnerShare,
      };
    });
  }

  /**
   * Every few seconds: expire stale offers, then start the next round for
   * bookings whose last round produced no taker.
   */
  @Interval('dispatch-tick', 5000)
  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.db
        .update(jobOffers)
        .set({ status: 'EXPIRED' })
        .where(and(eq(jobOffers.status, 'PENDING'), lt(jobOffers.expiresAt, new Date())));
      const ttlAgo = new Date(Date.now() - this.config.dispatch.offerTtlSeconds * 1000);
      const stale = await this.db
        .select({ id: bookings.id })
        .from(bookings)
        .where(
          and(
            eq(bookings.status, 'SEARCHING'),
            notExists(
              this.db
                .select({ one: sql`1` })
                .from(jobOffers)
                .where(and(eq(jobOffers.bookingId, bookings.id), eq(jobOffers.status, 'PENDING'))),
            ),
            or(isNull(bookings.lastDispatchAt), lt(bookings.lastDispatchAt, ttlAgo)),
          ),
        )
        .limit(50);
      for (const s of stale) await this.runRound(s.id);
    } catch (e) {
      this.log.error(`Dispatch tick failed: ${(e as Error).message}`);
    } finally {
      this.ticking = false;
    }
  }
}
