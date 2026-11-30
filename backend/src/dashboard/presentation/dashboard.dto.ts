import { IsOptional, IsString, Matches } from 'class-validator';

export class DashboardProvinceQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}$/)
  province?: string;
}

export class DashboardDateRangeQueryDto extends DashboardProvinceQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}
