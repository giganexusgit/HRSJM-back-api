import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PetitionStatus } from '../entities/petition.entity';

export class CreatePetitionDto {
  @ApiProperty({ description: 'Title of the petition / campaign' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title: string;

  @ApiPropertyOptional({ description: 'URL slug' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  slug?: string;

  @ApiPropertyOptional({ description: 'Reference number (e.g. 471-HRSJM-DEC-2026)' })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  reference_number?: string;

  @ApiProperty({ description: 'Petition category', example: 'Tribal Rights' })
  @IsString()
  @IsNotEmpty()
  category: string;

  @ApiPropertyOptional({ description: 'Incident date (YYYY-MM-DD)' })
  @IsString()
  @IsOptional()
  incident_date?: string;

  @ApiPropertyOptional({ description: 'Short summary / description' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ description: 'Full petition body / legal content' })
  @IsString()
  @IsOptional()
  content?: string;

  @ApiPropertyOptional({ description: 'Featured image URL' })
  @IsString()
  @IsOptional()
  featured_image_url?: string;

  @ApiPropertyOptional({ description: 'Petition PDF URL' })
  @IsString()
  @IsOptional()
  petition_pdf_url?: string;

  @ApiPropertyOptional({ enum: PetitionStatus, default: PetitionStatus.PUBLISHED })
  @IsEnum(PetitionStatus)
  @IsOptional()
  status?: PetitionStatus;

  @ApiPropertyOptional({ description: 'Publish date (ISO 8601)' })
  @IsDateString()
  @IsOptional()
  published_at?: string;

  @ApiPropertyOptional({ description: 'Number of pages in petition PDF', default: 1 })
  @IsInt()
  @Min(1)
  @IsOptional()
  @Type(() => Number)
  pages_count?: number;
}
