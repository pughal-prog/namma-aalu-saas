import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';

export interface SmsProvider {
  sendOtp(phone: string, code: string): Promise<void>;
}

/**
 * Sends OTPs through MSG91 when MSG91_AUTH_KEY is set, otherwise logs them.
 * Swap or extend here for WhatsApp OTP as a fallback channel.
 */
@Injectable()
export class OtpSender implements SmsProvider {
  private readonly log = new Logger('OtpSender');

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async sendOtp(phone: string, code: string): Promise<void> {
    if (this.config.otp.provider === 'mock') {
      this.log.log(`[mock] OTP for ${phone}: ${code}`);
      return;
    }
    const res = await fetch('https://control.msg91.com/api/v5/otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authkey: this.config.otp.msg91AuthKey! },
      body: JSON.stringify({
        template_id: this.config.otp.msg91TemplateId,
        mobile: phone.replace('+', ''),
        otp: code,
      }),
    });
    if (!res.ok) {
      this.log.error(`MSG91 send failed: ${res.status}`);
      throw new Error('Could not send OTP');
    }
  }
}
