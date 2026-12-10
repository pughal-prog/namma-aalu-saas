import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { Auth, AuthUser, CurrentUser } from '../common/auth';
import { BookingsService } from './bookings.service';

class QuoteQuery {
  @IsUUID() serviceId!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) quantity?: number;
}

class CreateBookingDto {
  @IsUUID() serviceId!: string;
  @IsUUID() addressId!: string;
  @IsBoolean() urgent!: boolean;
  @IsOptional() @IsISO8601() slotStart?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) quantity?: number;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

class CancelDto {
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

class RateDto {
  @IsInt() @Min(1) @Max(5) stars!: number;
  @IsOptional() @IsString() @MaxLength(500) comment?: string;
}

@ApiTags('bookings')
@Controller('v1/bookings')
@Auth('CUSTOMER')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get('quote')
  quote(@Query() q: QuoteQuery) {
    return this.bookings.quote(q.serviceId, q.quantity ?? 1);
  }

  @Post()
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateBookingDto) {
    return this.bookings.create(u.id, dto);
  }

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.bookings.listForCustomer(u.id);
  }

  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.getForCustomer(u.id, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelDto) {
    return this.bookings.cancel(id, 'CUSTOMER', dto.reason ?? 'Cancelled by customer', u.id);
  }

  @Post(':id/addons/:addonId/approve')
  @HttpCode(200)
  approve(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('addonId', ParseUUIDPipe) addonId: string) {
    return this.bookings.decideAddon(u.id, id, addonId, true);
  }

  @Post(':id/addons/:addonId/reject')
  @HttpCode(200)
  reject(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('addonId', ParseUUIDPipe) addonId: string) {
    return this.bookings.decideAddon(u.id, id, addonId, false);
  }

  @Post(':id/rating')
  @HttpCode(200)
  rate(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RateDto) {
    return this.bookings.rate(u.id, id, dto.stars, dto.comment);
  }
}
