import { Allow, IsOptional, IsString, Matches } from 'class-validator';

export class ExportProvinceQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}$/)
  province?: string;
}

export class ExportSitesGeoJsonQueryDto extends ExportProvinceQueryDto {
  @IsOptional()
  @Allow()
  bbox?: string;
}

export class ExportSurveysQueryDto extends ExportProvinceQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}
