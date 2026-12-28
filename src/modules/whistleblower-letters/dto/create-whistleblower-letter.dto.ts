import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { WhistleblowerLetterStatus } from '../entities/whistleblower-letter.entity';

export class CreateWhistleblowerLetterDto {
  @IsString()
  @MaxLength(255)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  slug?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference_number?: string | null;

  @IsString()
  short_description: string;

  @IsOptional()
  @IsString()
  content?: string | null;

  @IsOptional()
  @IsString()
  pdf_url?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  pdf_filename?: string | null;

  @IsOptional()
  @IsEnum(WhistleblowerLetterStatus)
  status?: WhistleblowerLetterStatus;

  @IsOptional()
  @IsString()
  published_at?: string | null;
}
