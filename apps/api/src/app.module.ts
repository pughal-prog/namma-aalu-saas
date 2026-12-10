import { Controller, Get, Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.controller';
import { BookingsController } from './bookings/bookings.controller';
import { BookingsService } from './bookings/bookings.service';
import { CatalogModule } from './catalog/catalog.controller';
import { AuthGuard } from './common/auth';
import { APP_CONFIG, loadConfig } from './config';
import { DispatchService } from './dispatch/dispatch.service';
import { OpsController } from './ops/ops.controller';
import { PartnersController } from './partners/partners.controller';
import { LedgerService } from './payments/ledger.service';
import { PaymentsController, WebhooksController } from './payments/payments.controller';
import { PaymentsService } from './payments/payments.service';
import { MockPayoutRail, paymentGatewayProvider } from './payments/providers';
import { DbModule, DbService } from './db/db';
import { sql } from 'drizzle-orm';
import { RealtimeModule } from './realtime/realtime';
import { UsersModule } from './users/users.controller';

@Global()
@Module({
  imports: [JwtModule.register({ global: true })],
  providers: [{ provide: APP_CONFIG, useFactory: loadConfig }, AuthGuard],
  exports: [APP_CONFIG, AuthGuard],
})
class CoreModule {}

@Controller('health')
class HealthController {
  constructor(private readonly dbs: DbService) {}

  @Get()
  async health() {
    await this.dbs.db.execute(sql`select 1`);
    return { ok: true, service: 'namma-aalu-api', time: new Date().toISOString() };
  }
}

/** Booking, dispatch, partner, payment and ops flows share one module: they are one transaction domain. */
@Module({
  controllers: [BookingsController, PartnersController, PaymentsController, WebhooksController, OpsController],
  providers: [BookingsService, DispatchService, PaymentsService, LedgerService, MockPayoutRail, paymentGatewayProvider],
  exports: [BookingsService, DispatchService, PaymentsService, LedgerService],
})
class MarketplaceModule {}

@Module({
  imports: [
    CoreModule,
    DbModule,
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 120 }], skipIf: () => process.env.NODE_ENV === 'test' }),
    RealtimeModule,
    AuthModule,
    UsersModule,
    CatalogModule,
    MarketplaceModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
