import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PetitionStatus } from '../entities/petition.entity';

export class CreatePetitionDto {
  @ApiProperty({ example: 'Complaint Seeking Strict Legal Action Against Humiliation of Five Tribal Women in Balaghat, MP' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  title: string;

  @ApiPropertyOptional({ example: '471-HRSJM-DEC-2026' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference_number?: string;

  @ApiProperty({ example: 'Tribal Rights' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category: string;

  @ApiPropertyOptional({ example: '2026-12-15' })
  @IsOptional()
  @IsString()
  incident_date?: string;

  @ApiProperty({ example: 'Formal petition submitted to NHRC and State Authorities seeking immediate legal action.' })
  @IsString()
  @IsNotEmpty()
  description: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  content?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  featured_image_url?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  petition_pdf_url?: string;

  @ApiPropertyOptional({ enum: PetitionStatus, default: PetitionStatus.DRAFT })
  @IsOptional()
  @IsEnum(PetitionStatus)
  status?: PetitionStatus;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  pages_count?: number;
}
