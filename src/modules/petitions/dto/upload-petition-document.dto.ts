import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PetitionDocumentKind } from '../entities/petition-document.entity';

export class UploadPetitionDocumentDto {
  @ApiPropertyOptional({ enum: PetitionDocumentKind, default: PetitionDocumentKind.OFFICIAL_LETTER })
  @IsOptional()
  @IsEnum(PetitionDocumentKind)
  document_kind?: PetitionDocumentKind;

  @ApiPropertyOptional({ example: 'NHRC Submission Letter' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  title?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page_count?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return true;
  })
  @IsBoolean()
  is_public?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reply_authority?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  reply_reference?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reply_date?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}
