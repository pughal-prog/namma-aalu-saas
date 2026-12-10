import { Body, Controller, Delete, Get, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsIn, IsLatitude, IsLongitude, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { and, count, desc, eq } from 'drizzle-orm';
import { Auth, AuthUser, CurrentUser } from '../common/auth';
import { DbService } from '../db/db';
import { addresses, bookings, users } from '../db/schema';

class UpdateMeDto {
  @IsOptional() @IsString() @Length(1, 80) name?: string;
  @IsOptional() @IsIn(['en', 'ta']) language?: string;
}

class AddressDto {
  @IsString() @Length(1, 30) label!: string;
  @IsString() @Length(3, 160) line1!: string;
  @IsOptional() @IsString() @MaxLength(160) line2?: string;
  @IsString() @Length(2, 80) area!: string;
  @IsString() @Length(2, 60) city!: string;
  @Matches(/^\d{6}$/) pincode!: string;
  @IsLatitude() lat!: number;
  @IsLongitude() lng!: number;
}

@ApiTags('me')
@Controller('v1/me')
@Auth()
export class UsersController {
  constructor(private readonly dbs: DbService) {}

  private view(u: typeof users.$inferSelect) {
    return { id: u.id, phone: u.phone, role: u.role, name: u.name, language: u.language };
  }

  @Get()
  async me(@CurrentUser() u: AuthUser) {
    const user = await this.dbs.db.query.users.findFirst({ where: eq(users.id, u.id) });
    if (!user) throw new NotFoundException('Account not found');
    return this.view(user);
  }

  @Patch()
  async update(@CurrentUser() u: AuthUser, @Body() dto: UpdateMeDto) {
    const [user] = await this.dbs.db.update(users).set(dto).where(eq(users.id, u.id)).returning();
    return this.view(user);
  }

  @Get('addresses')
  list(@CurrentUser() u: AuthUser) {
    return this.dbs.db.query.addresses.findMany({
      where: and(eq(addresses.userId, u.id), eq(addresses.archived, false)),
      orderBy: desc(addresses.createdAt),
    });
  }

  @Post('addresses')
  async add(@CurrentUser() u: AuthUser, @Body() dto: AddressDto) {
    const [row] = await this.dbs.db.insert(addresses).values({ ...dto, userId: u.id }).returning();
    return row;
  }

  @Delete('addresses/:id')
  async remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const address = await this.dbs.db.query.addresses.findFirst({ where: and(eq(addresses.id, id), eq(addresses.userId, u.id)) });
    if (!address) throw new NotFoundException('Address not found');
    const [{ n }] = await this.dbs.db.select({ n: count() }).from(bookings).where(eq(bookings.addressId, id));
    if (n > 0) {
      // keep booking history intact: hide instead of delete
      await this.dbs.db.update(addresses).set({ archived: true }).where(eq(addresses.id, id));
      return { ok: true, archived: true };
    }
    await this.dbs.db.delete(addresses).where(eq(addresses.id, id));
    return { ok: true };
  }
}

@Module({ controllers: [UsersController] })
export class UsersModule {}
