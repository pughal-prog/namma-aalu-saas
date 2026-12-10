import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { and, count, desc, eq, gt, isNull } from 'drizzle-orm';
import { APP_CONFIG, AppConfig } from '../config';
import { INDIAN_MOBILE, numericCode, randomToken, safeEqual, sha256 } from '../common/util';
import { DbService } from '../db/db';
import { otpCodes, partners, refreshTokens, Role, users } from '../db/schema';
import { OtpSender } from './sms.provider';

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_PER_HOUR = 5;

type UserRow = typeof users.$inferSelect;

@Injectable()
export class AuthService {
  constructor(
    private readonly dbs: DbService,
    private readonly jwt: JwtService,
    private readonly sms: OtpSender,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get db() {
    return this.dbs.db;
  }

  private findUser(phone: string, role: Role) {
    return this.db.query.users.findFirst({ where: and(eq(users.phone, phone), eq(users.role, role)) });
  }

  async requestOtp(phone: string, role: Role) {
    if (!INDIAN_MOBILE.test(phone)) throw new BadRequestException('Enter a valid Indian mobile number (+91XXXXXXXXXX)');
    if (role === 'ADMIN' && !(await this.findUser(phone, role))) throw new ForbiddenException('Not an admin number');
    const [{ n }] = await this.db
      .select({ n: count() })
      .from(otpCodes)
      .where(and(eq(otpCodes.phone, phone), eq(otpCodes.role, role), gt(otpCodes.createdAt, new Date(Date.now() - 3600_000))));
    if (n >= OTP_MAX_PER_HOUR) throw new HttpException('Too many OTP requests. Try again in an hour.', HttpStatus.TOO_MANY_REQUESTS);

    const code = numericCode(6);
    await this.db.insert(otpCodes).values({ phone, role, codeHash: sha256(`${phone}:${code}`), expiresAt: new Date(Date.now() + OTP_TTL_MS) });
    await this.sms.sendOtp(phone, code);
    return { sent: true, expiresInSeconds: OTP_TTL_MS / 1000, ...(this.config.otp.echoInResponse ? { devOtp: code } : {}) };
  }

  async verifyOtp(phone: string, role: Role, code: string) {
    const otp = await this.db.query.otpCodes.findFirst({
      where: and(eq(otpCodes.phone, phone), eq(otpCodes.role, role), isNull(otpCodes.usedAt), gt(otpCodes.expiresAt, new Date())),
      orderBy: desc(otpCodes.createdAt),
    });
    if (!otp) throw new UnauthorizedException('OTP expired. Request a new one.');
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw new UnauthorizedException('Too many wrong attempts. Request a new OTP.');
    if (!safeEqual(otp.codeHash, sha256(`${phone}:${code}`))) {
      await this.db.update(otpCodes).set({ attempts: otp.attempts + 1 }).where(eq(otpCodes.id, otp.id));
      throw new UnauthorizedException('Wrong OTP');
    }
    await this.db.update(otpCodes).set({ usedAt: new Date() }).where(eq(otpCodes.id, otp.id));

    let user = await this.findUser(phone, role);
    if (!user) {
      if (role === 'ADMIN') throw new ForbiddenException('Not an admin number');
      user = await this.db.transaction(async (tx) => {
        const [u] = await tx.insert(users).values({ phone, role }).returning();
        if (role === 'PARTNER') await tx.insert(partners).values({ userId: u.id });
        return u;
      });
    }
    return { ...(await this.issueTokens(user)), user: this.publicUser(user) };
  }

  async refresh(refreshToken: string) {
    const row = await this.db.query.refreshTokens.findFirst({ where: eq(refreshTokens.tokenHash, sha256(refreshToken)) });
    if (!row || row.revokedAt || row.expiresAt < new Date()) throw new UnauthorizedException('Session expired. Log in again.');
    await this.db.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.id, row.id));
    const user = await this.db.query.users.findFirst({ where: eq(users.id, row.userId) });
    if (!user) throw new UnauthorizedException('Account not found');
    return { ...(await this.issueTokens(user)), user: this.publicUser(user) };
  }

  async logout(refreshToken: string) {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.tokenHash, sha256(refreshToken)), isNull(refreshTokens.revokedAt)));
    return { ok: true };
  }

  private async issueTokens(user: UserRow) {
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, role: user.role },
      { secret: this.config.jwtSecret, expiresIn: this.config.accessTokenTtl as never },
    );
    const refreshToken = randomToken();
    await this.db.insert(refreshTokens).values({
      userId: user.id,
      tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + this.config.refreshTokenDays * 86400_000),
    });
    return { accessToken, refreshToken };
  }

  publicUser(user: UserRow) {
    return { id: user.id, phone: user.phone, role: user.role, name: user.name, language: user.language };
  }
}
