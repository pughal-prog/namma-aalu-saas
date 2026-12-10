import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';
import { hmacSha256Hex, randomToken, safeEqual } from '../common/util';

export interface PaymentGateway {
  readonly name: 'razorpay' | 'mock';
  readonly publicKeyId: string | null;
  createOrder(amountPaise: number, receipt: string, notes: Record<string, string>): Promise<{ orderId: string }>;
  verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean;
  verifyWebhook(rawBody: Buffer, signature: string): boolean;
  /** Razorpay Route: move the partner's share to their linked account at source. */
  transfer(paymentId: string, linkedAccountId: string, amountPaise: number): Promise<{ transferId: string }>;
  refund(paymentId: string, amountPaise: number): Promise<{ refundId: string }>;
}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');

const MOCK_SECRET = 'mock_key_secret';

/** Lets the whole booking-to-payout flow run with no gateway account. */
export class MockGateway implements PaymentGateway {
  readonly name = 'mock' as const;
  readonly publicKeyId = null;

  async createOrder() {
    return { orderId: `order_mock_${randomToken(9)}` };
  }

  /** What the checkout sheet would return; used by the dev-only mock pay endpoint. */
  simulateCheckout(orderId: string) {
    const paymentId = `pay_mock_${randomToken(9)}`;
    return { paymentId, signature: hmacSha256Hex(MOCK_SECRET, `${orderId}|${paymentId}`) };
  }

  verifyPaymentSignature(orderId: string, paymentId: string, signature: string) {
    return safeEqual(hmacSha256Hex(MOCK_SECRET, `${orderId}|${paymentId}`), signature);
  }

  verifyWebhook() {
    return false; // mock mode has no webhooks
  }

  async transfer() {
    return { transferId: `trf_mock_${randomToken(9)}` };
  }

  async refund() {
    return { refundId: `rfnd_mock_${randomToken(9)}` };
  }
}

/** Razorpay over plain HTTPS (test or live keys, same code). */
export class RazorpayGateway implements PaymentGateway {
  readonly name = 'razorpay' as const;
  private readonly log = new Logger('Razorpay');

  constructor(
    private readonly keyId: string,
    private readonly keySecret: string,
    private readonly webhookSecret?: string,
  ) {}

  get publicKeyId() {
    return this.keyId;
  }

  private async call<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`https://api.razorpay.com/v1${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Basic ' + Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64'),
      },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as T & { error?: { description?: string } };
    if (!res.ok) {
      this.log.error(`POST ${path} failed: ${res.status} ${json.error?.description ?? ''}`);
      throw new Error(json.error?.description ?? `Razorpay error ${res.status}`);
    }
    return json;
  }

  async createOrder(amountPaise: number, receipt: string, notes: Record<string, string>) {
    const order = await this.call<{ id: string }>('/orders', { amount: amountPaise, currency: 'INR', receipt, notes });
    return { orderId: order.id };
  }

  verifyPaymentSignature(orderId: string, paymentId: string, signature: string) {
    return safeEqual(hmacSha256Hex(this.keySecret, `${orderId}|${paymentId}`), signature);
  }

  verifyWebhook(rawBody: Buffer, signature: string) {
    if (!this.webhookSecret) return false;
    return safeEqual(hmacSha256Hex(this.webhookSecret, rawBody), signature);
  }

  async transfer(paymentId: string, linkedAccountId: string, amountPaise: number) {
    const res = await this.call<{ items: { id: string }[] }>(`/payments/${paymentId}/transfers`, {
      transfers: [{ account: linkedAccountId, amount: amountPaise, currency: 'INR' }],
    });
    return { transferId: res.items[0].id };
  }

  async refund(paymentId: string, amountPaise: number) {
    const r = await this.call<{ id: string }>(`/payments/${paymentId}/refund`, { amount: amountPaise });
    return { refundId: r.id };
  }
}

export const paymentGatewayProvider = {
  provide: PAYMENT_GATEWAY,
  inject: [APP_CONFIG],
  useFactory: (config: AppConfig): PaymentGateway => {
    const { keyId, keySecret, webhookSecret } = config.razorpay;
    if (keyId && keySecret) return new RazorpayGateway(keyId, keySecret, webhookSecret);
    new Logger('Payments').warn('RAZORPAY_KEY_ID not set: using the mock payment gateway');
    return new MockGateway();
  },
};

/**
 * Partner payouts. RazorpayX needs its own onboarding (current account,
 * contacts, fund accounts), so this ships as a logged mock with the same
 * interface; swap in a RazorpayX implementation once that account is live.
 */
export interface PayoutRail {
  pay(partner: { id: string; upiId: string | null }, amountPaise: number): Promise<{ reference: string }>;
}

@Injectable()
export class MockPayoutRail implements PayoutRail {
  private readonly log = new Logger('Payouts');
  constructor(@Inject(APP_CONFIG) _config: AppConfig) {}

  async pay(partner: { id: string; upiId: string | null }, amountPaise: number) {
    this.log.log(`[mock] paid Rs ${(amountPaise / 100).toFixed(2)} to partner ${partner.id} (${partner.upiId ?? 'no UPI'})`);
    return { reference: `payout_mock_${randomToken(9)}` };
  }
}
