import { BadRequestException, Body, Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { IsString, IsUUID } from 'class-validator';
import type { Request } from 'express';
import { Auth, AuthUser, CurrentUser } from '../common/auth';
import { PaymentsService } from './payments.service';

class CreateOrderDto {
  @IsUUID() bookingId!: string;
}

class VerifyDto {
  @IsString() orderId!: string;
  @IsString() paymentId!: string;
  @IsString() signature!: string;
}

class MockCheckoutDto {
  @IsString() orderId!: string;
}

@ApiTags('payments')
@Controller('v1/payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('order')
  @HttpCode(200)
  @Auth('CUSTOMER')
  order(@CurrentUser() u: AuthUser, @Body() dto: CreateOrderDto) {
    return this.payments.createOrder(u.id, dto.bookingId);
  }

  @Post('verify')
  @HttpCode(200)
  @Auth('CUSTOMER')
  verify(@CurrentUser() u: AuthUser, @Body() dto: VerifyDto) {
    return this.payments.verify(u.id, dto.orderId, dto.paymentId, dto.signature);
  }

  /** Dev only (mock gateway): returns what the checkout sheet would. */
  @Post('mock-checkout')
  @HttpCode(200)
  @Auth('CUSTOMER')
  mockCheckout(@Body() dto: MockCheckoutDto) {
    return this.payments.mockCheckout(dto.orderId);
  }
}

@Controller('v1/webhooks')
export class WebhooksController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('razorpay')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  razorpay(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-razorpay-signature') signature: string,
    @Headers('x-razorpay-event-id') eventId: string,
  ) {
    if (!req.rawBody || !signature || !eventId) throw new BadRequestException('Missing webhook data');
    return this.payments.handleWebhook(req.rawBody, signature, eventId);
  }
}
