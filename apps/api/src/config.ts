// Central, typed configuration read once from environment variables.
// Every external service falls back to a mock when its keys are missing,
// so the whole platform runs locally with only a Postgres database.

export interface AppConfig {
  env: string;
  port: number;
  jwtSecret: string;
  accessTokenTtl: string;
  refreshTokenDays: number;
  otp: {
    provider: 'mock' | 'msg91';
    echoInResponse: boolean; // dev only: return the OTP in the API response
    msg91AuthKey?: string;
    msg91TemplateId?: string;
  };
  razorpay: {
    keyId?: string;
    keySecret?: string;
    webhookSecret?: string;
  };
  dispatch: {
    radiusKm: number;
    offerTtlSeconds: number;
    maxRounds: number;
    urgentFanout: number;
    scheduledFanout: number;
    locationFreshMinutes: number;
  };
  payoutCron: string;
  corsOrigins: string[];
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Env ${name} must be a number`);
  return n;
}

export function loadConfig(): AppConfig {
  const env = process.env.NODE_ENV ?? 'development';
  const jwtSecret = process.env.JWT_SECRET ?? '';
  if (env === 'production' && jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production');
  }
  return {
    env,
    port: int('PORT', 4000),
    jwtSecret: jwtSecret || 'dev-only-secret-change-me-dev-only-secret',
    accessTokenTtl: process.env.ACCESS_TOKEN_TTL ?? '30m',
    refreshTokenDays: int('REFRESH_TOKEN_DAYS', 30),
    otp: {
      provider: process.env.MSG91_AUTH_KEY ? 'msg91' : 'mock',
      echoInResponse: env !== 'production' && process.env.OTP_ECHO !== 'false',
      msg91AuthKey: process.env.MSG91_AUTH_KEY,
      msg91TemplateId: process.env.MSG91_TEMPLATE_ID,
    },
    razorpay: {
      keyId: process.env.RAZORPAY_KEY_ID || undefined,
      keySecret: process.env.RAZORPAY_KEY_SECRET || undefined,
      webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || undefined,
    },
    dispatch: {
      radiusKm: int('DISPATCH_RADIUS_KM', 10),
      offerTtlSeconds: int('DISPATCH_OFFER_TTL_SECONDS', 30),
      maxRounds: int('DISPATCH_MAX_ROUNDS', 3),
      urgentFanout: int('DISPATCH_URGENT_FANOUT', 3),
      scheduledFanout: int('DISPATCH_SCHEDULED_FANOUT', 1),
      locationFreshMinutes: int('DISPATCH_LOCATION_FRESH_MINUTES', 120),
    },
    // 21:00 IST every day = 15:30 UTC
    payoutCron: process.env.PAYOUT_CRON ?? '30 15 * * *',
    corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
