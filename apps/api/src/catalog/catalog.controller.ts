import { Body, Controller, Get, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { and, asc, eq } from 'drizzle-orm';
import { Auth } from '../common/auth';
import { DbService } from '../db/db';
import { categories, services } from '../db/schema';

class UpdateCategoryDto {
  @IsOptional() @IsInt() @Min(0) @Max(5000) commissionBps?: number;
  @IsOptional() @IsInt() @Min(0) @Max(2800) taxBps?: number;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsInt() sortOrder?: number;
}

class CreateServiceDto {
  @IsUUID() categoryId!: string;
  @IsString() @Length(2, 80) name!: string;
  @IsString() @Length(1, 120) nameTa!: string;
  @IsString() @Length(2, 400) description!: string;
  @IsInt() @Min(0) basePrice!: number;
  @IsInt() @Min(0) visitFee!: number;
  @IsInt() @Min(10) durationMins!: number;
  @IsOptional() @IsInt() @Min(0) warrantyDays?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) checklist?: string[];
}

class UpdateServiceDto {
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsString() @Length(1, 120) nameTa?: string;
  @IsOptional() @IsString() @Length(2, 400) description?: string;
  @IsOptional() @IsInt() @Min(0) basePrice?: number;
  @IsOptional() @IsInt() @Min(0) visitFee?: number;
  @IsOptional() @IsInt() @Min(10) durationMins?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

@ApiTags('catalog')
@Controller('v1/catalog')
export class CatalogController {
  constructor(private readonly dbs: DbService) {}

  /** Public: powers the customer app's home screen. */
  @Get('categories')
  list() {
    return this.dbs.db.query.categories.findMany({
      where: eq(categories.active, true),
      orderBy: asc(categories.sortOrder),
      with: { services: { where: eq(services.active, true), orderBy: asc(services.basePrice) } },
    });
  }

  @Get('services/:id')
  async service(@Param('id', ParseUUIDPipe) id: string) {
    const s = await this.dbs.db.query.services.findFirst({
      where: and(eq(services.id, id), eq(services.active, true)),
      with: { category: true },
    });
    if (!s) throw new NotFoundException('Service not found');
    return s;
  }
}

@ApiTags('ops')
@Controller('v1/ops/catalog')
@Auth('ADMIN')
export class CatalogAdminController {
  constructor(private readonly dbs: DbService) {}

  @Get('categories')
  all() {
    return this.dbs.db.query.categories.findMany({ orderBy: asc(categories.sortOrder), with: { services: { orderBy: asc(services.name) } } });
  }

  @Patch('categories/:id')
  async updateCategory(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCategoryDto) {
    const [row] = await this.dbs.db.update(categories).set(dto).where(eq(categories.id, id)).returning();
    if (!row) throw new NotFoundException('Category not found');
    return row;
  }

  @Post('services')
  async createService(@Body() dto: CreateServiceDto) {
    const [row] = await this.dbs.db.insert(services).values({ ...dto, checklist: dto.checklist ?? [] }).returning();
    return row;
  }

  @Patch('services/:id')
  async updateService(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateServiceDto) {
    const [row] = await this.dbs.db.update(services).set(dto).where(eq(services.id, id)).returning();
    if (!row) throw new NotFoundException('Service not found');
    return row;
  }
}

@Module({ controllers: [CatalogController, CatalogAdminController] })
export class CatalogModule {}
