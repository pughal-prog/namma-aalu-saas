import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsLatitude, IsLongitude, IsOptional, IsString, IsUrl, Length, Matches, Max, Min } from 'class-validator';
import { and, count, desc, eq, gte, inArray, notInArray, sum } from 'drizzle-orm';
import { Auth, AuthUser, CurrentUser } from '../common/auth';
import { maskPhone } from '../common/util';
import { BookingsService } from '../bookings/bookings.service';
import { DbService } from '../db/db';
import { bookings, BookingStatus, categories, partners, partnerSkills, payments, payouts, users } from '../db/schema';
import { DispatchService } from '../dispatch/dispatch.service';
import { Accounts, LedgerService } from '../payments/ledger.service';

class OnboardingDto {
  @IsString() @Length(2, 60) displayName!: string;
  @IsString() @Length(2, 40) city!: string;
  @IsArray() @ArrayMinSize(1) @IsString({ each: true }) categorySlugs!: string[];
  @Matches(/^[\w.-]{2,}@[a-zA-Z]{2,}$/, { message: 'Enter a valid UPI ID, like name@okaxis' }) upiId!: string;
  @IsOptional() @Matches(/^\d{4}$/) bankLast4?: string;
}

class StatusDto {
  @IsBoolean() online!: boolean;
}

class LocationDto {
  @IsLatitude() lat!: number;
  @IsLongitude() lng!: number;
}

class OtpDto {
  @Matches(/^\d{4}$/) otp!: string;
}

class AddonDto {
  @IsString() @Length(2, 120) title!: string;
  @IsInt() @Min(100) @Max(50_000_00) amount!: number; // paise: Rs 1 to Rs 50,000
  @IsBoolean() isPart!: boolean;
  @IsOptional() @IsUrl() photoUrl?: string;
}

class JobsQuery {
  @IsOptional() @IsIn(['active', 'history']) scope?: 'active' | 'history';
}

const ACTIVE: BookingStatus[] = ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED'];

function startOfTodayUtc() {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

@ApiTags('partner')
@Controller('v1/partner')
@Auth('PARTNER')
export class PartnersController {
  constructor(
    private readonly dbs: DbService,
    private readonly dispatch: DispatchService,
    private readonly bookings: BookingsService,
    private readonly ledger: LedgerService,
  ) {}

  private get db() {
    return this.dbs.db;
  }

  private async partnerOf(u: AuthUser) {
    const p = await this.db.query.partners.findFirst({
      where: eq(partners.userId, u.id),
      with: { skills: { with: { category: true } } },
    });
    if (!p) throw new NotFoundException('Partner profile not found');
    return p;
  }

  private async approved(u: AuthUser) {
    const p = await this.partnerOf(u);
    if (p.status !== 'APPROVED') throw new ForbiddenException('Your profile is not approved yet');
    return p;
  }

  @Get('me')
  async me(@CurrentUser() u: AuthUser) {
    const p = await this.partnerOf(u);
    return {
      id: p.id,
      status: p.status,
      displayName: p.displayName,
      city: p.city,
      upiId: p.upiId,
      kycVerified: p.kycVerified,
      online: p.online,
      rating: Math.round(p.ratingAvg * 10) / 10,
      ratingCount: p.ratingCount,
      jobsDone: p.jobsDone,
      skills: p.skills.map((s) => ({ slug: s.category.slug, name: s.category.name, nameTa: s.category.nameTa })),
    };
  }

  /**
   * Profile, skills and payout details. KYC here is a mock that marks the
   * partner verified; plug DigiLocker / IDfy into this step before launch.
   */
  @Post('onboarding')
  @HttpCode(200)
  async onboarding(@CurrentUser() u: AuthUser, @Body() dto: OnboardingDto) {
    const p = await this.partnerOf(u);
    if (p.status === 'SUSPENDED') throw new ForbiddenException('Your account is suspended. Contact support.');
    const cats = await this.db.query.categories.findMany({
      where: and(inArray(categories.slug, dto.categorySlugs), eq(categories.active, true)),
    });
    if (cats.length !== new Set(dto.categorySlugs).size) throw new BadRequestException('One or more skills are not offered');
    await this.db.transaction(async (tx) => {
      await tx.delete(partnerSkills).where(eq(partnerSkills.partnerId, p.id));
      await tx.insert(partnerSkills).values(cats.map((c) => ({ partnerId: p.id, categoryId: c.id })));
      await tx
        .update(partners)
        .set({
          displayName: dto.displayName,
          city: dto.city,
          upiId: dto.upiId,
          bankLast4: dto.bankLast4,
          kycVerified: true,
          status: p.status === 'APPROVED' ? 'APPROVED' : 'PENDING_REVIEW',
        })
        .where(eq(partners.id, p.id));
      await tx.update(users).set({ name: dto.displayName }).where(eq(users.id, u.id));
    });
    return this.me(u);
  }

  @Patch('status')
  async status(@CurrentUser() u: AuthUser, @Body() dto: StatusDto) {
    const p = await this.approved(u);
    await this.db.update(partners).set({ online: dto.online }).where(eq(partners.id, p.id));
    return { online: dto.online };
  }

  @Post('location')
  @HttpCode(200)
  async location(@CurrentUser() u: AuthUser, @Body() dto: LocationDto) {
    const p = await this.partnerOf(u);
    await this.db.update(partners).set({ lat: dto.lat, lng: dto.lng, locationAt: new Date() }).where(eq(partners.id, p.id));
    return { ok: true };
  }

  @Get('offers')
  async offers(@CurrentUser() u: AuthUser) {
    const p = await this.approved(u);
    return this.dispatch.pendingOffers(p.id);
  }

  @Post('offers/:id/accept')
  @HttpCode(200)
  async accept(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const p = await this.approved(u);
    return this.dispatch.accept(p.id, id);
  }

  @Post('offers/:id/decline')
  @HttpCode(200)
  async decline(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const p = await this.approved(u);
    return this.dispatch.decline(p.id, id);
  }

  @Get('jobs')
  async jobs(@CurrentUser() u: AuthUser, @Query() q: JobsQuery) {
    const p = await this.partnerOf(u);
    const list = await this.db.query.bookings.findMany({
      where: and(eq(bookings.partnerId, p.id), q.scope === 'history' ? notInArray(bookings.status, ACTIVE) : inArray(bookings.status, ACTIVE)),
      with: { service: true, address: true },
      orderBy: desc(bookings.createdAt),
      limit: 50,
    });
    return list.map((b) => ({
      id: b.id,
      code: b.code,
      status: b.status,
      service: b.service.name,
      serviceTa: b.service.nameTa,
      area: b.address.area,
      slotStart: b.slotStart,
      urgent: b.urgent,
      createdAt: b.createdAt,
    }));
  }

  @Get('jobs/:id')
  async job(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const p = await this.partnerOf(u);
    const b = await this.bookings.load(id);
    if (b.partnerId !== p.id) throw new NotFoundException('Job not found');
    const price = this.bookings.breakdown(b);
    return {
      id: b.id,
      code: b.code,
      status: b.status,
      urgent: b.urgent,
      slotStart: b.slotStart,
      notes: b.notes,
      quantity: b.quantity,
      service: { name: b.service.name, nameTa: b.service.nameTa, checklist: b.service.checklist, durationMins: b.service.durationMins },
      customer: { name: b.customer.name ?? 'Customer', maskedPhone: maskPhone(b.customer.phone) },
      address: b.address,
      addons: b.addons,
      earning: price.partnerShare,
      price,
    };
  }

  @Post('jobs/:id/arrived')
  @HttpCode(200)
  async arrived(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const p = await this.partnerOf(u);
    return this.bookings.partnerArrived(p.id, id);
  }

  @Post('jobs/:id/start')
  @HttpCode(200)
  async start(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: OtpDto) {
    const p = await this.partnerOf(u);
    return this.bookings.partnerStart(p.id, id, dto.otp);
  }

  @Post('jobs/:id/addons')
  async addon(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AddonDto) {
    const p = await this.partnerOf(u);
    return this.bookings.partnerProposeAddon(p.id, id, dto);
  }

  @Post('jobs/:id/complete')
  @HttpCode(200)
  async complete(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: OtpDto) {
    const p = await this.partnerOf(u);
    return this.bookings.partnerComplete(p.id, id, dto.otp);
  }

  @Get('earnings')
  async earnings(@CurrentUser() u: AuthUser) {
    const p = await this.partnerOf(u);
    const earnedSince = async (since: Date) => {
      const [row] = await this.db
        .select({ amount: sum(payments.partnerShare).mapWith(Number), jobs: count() })
        .from(payments)
        .innerJoin(bookings, eq(payments.bookingId, bookings.id))
        .where(and(eq(payments.status, 'CAPTURED'), gte(payments.capturedAt, since), eq(bookings.partnerId, p.id)));
      return { amount: row?.amount ?? 0, jobs: row?.jobs ?? 0 };
    };
    const [today, last7Days, history, pendingPayout] = await Promise.all([
      earnedSince(startOfTodayUtc()),
      earnedSince(new Date(Date.now() - 7 * 86400_000)),
      this.db.query.payouts.findMany({ where: eq(payouts.partnerId, p.id), orderBy: desc(payouts.createdAt), limit: 20 }),
      this.ledger.balance(Accounts.partnerPayable(p.id)),
    ]);
    return { today, last7Days, pendingPayout, payouts: history };
  }
}
