import { Body, Controller, HttpCode, Module, Post } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsString, Length, Matches } from 'class-validator';
import { Role, roleEnum } from '../db/schema';
import { AuthService } from './auth.service';
import { OtpSender } from './sms.provider';

class RequestOtpDto {
  @Matches(/^\+91[6-9]\d{9}$/, { message: 'phone must look like +91XXXXXXXXXX' })
  phone!: string;

  @IsIn(roleEnum.enumValues)
  role!: Role;
}

class VerifyOtpDto extends RequestOtpDto {
  @IsString()
  @Length(6, 6)
  code!: string;
}

class RefreshDto {
  @IsString()
  refreshToken!: string;
}

@ApiTags('auth')
@Controller('v1/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('otp/request')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  request(@Body() dto: RequestOtpDto) {
    return this.auth.requestOtp(dto.phone, dto.role);
  }

  @Post('otp/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verify(@Body() dto: VerifyOtpDto) {
    return this.auth.verifyOtp(dto.phone, dto.role, dto.code);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @Post('logout')
  @HttpCode(200)
  logout(@Body() dto: RefreshDto) {
    return this.auth.logout(dto.refreshToken);
  }
}

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [AuthService, OtpSender],
  exports: [AuthService],
})
export class AuthModule {}
