import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { SuccessStoryStatus } from '../entities/success-story.entity';

export class CreateSuccessStoryDto {
  @IsOptional()
  @IsString()
  @MaxLength(180)
  beneficiary_name?: string | null;

  @IsOptional()
  @IsBoolean()
  is_anonymous?: boolean;

  @IsOptional()
  @IsString()
  photograph_url?: string | null;

  @IsString()
  @MaxLength(255)
  story_title: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  location?: string | null;

  @IsString()
  short_testimonial: string;

  @IsOptional()
  @IsString()
  full_story_content?: string | null;

  @IsOptional()
  @IsString()
  problem_faced?: string | null;

  @IsOptional()
  @IsString()
  hrsjm_support?: string | null;

  @IsOptional()
  @IsString()
  positive_changes?: string | null;

  @IsOptional()
  @IsBoolean()
  consent_confirmed?: boolean;

  @IsOptional()
  @IsEnum(SuccessStoryStatus)
  status?: SuccessStoryStatus;

  @IsOptional()
  @IsBoolean()
  is_featured?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  display_order?: number;

  @IsOptional()
  @IsString()
  published_at?: string | null;
}
