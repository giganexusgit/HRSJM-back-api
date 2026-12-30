import {
  IsDateString,
  IsEmail,
  IsEnum,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MembershipStatus } from '../../../common/enums/membership-status.enum';

export class CreateMembershipDto {
  @ApiPropertyOptional({ description: 'Membership category UUID (auto-resolved to default active category if omitted by admin)', example: 'd0577be3-8547-4952-b88d-e6b77e8be2c7' })
  @IsOptional()
  @IsUUID()
  category_id?: string;

  @ApiPropertyOptional({ description: 'Optional user ID if applied by admin' })
  @IsOptional()
  @IsUUID()
  user_id?: string;

  @ApiPropertyOptional({ description: 'Applicant full name', example: 'John Doe' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  full_name?: string;

  @ApiPropertyOptional({ description: 'Applicant mobile number', example: '7021057853' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  mobile_number?: string;

  @ApiPropertyOptional({ description: 'Applicant email address', example: 'john.doe@example.com' })
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @ApiPropertyOptional({ description: 'Password for applicant account (min. 6 characters)', example: 'Secret123' })
  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  @ApiPropertyOptional({ description: 'Nearby police station', example: 'Connaught Place Police Station' })
  @IsOptional()
  @IsString()
  police_station?: string;

  @ApiPropertyOptional({ description: 'Applicant profile photo / avatar URL or URI' })
  @IsOptional()
  @IsString()
  avatar?: string;

  @ApiPropertyOptional({
    description: 'Personal details (dob, gender, address)',
    example: { dob: '1990-01-01', gender: 'MALE', address: '123 Main St, New Delhi' },
  })
  @IsOptional()
  @IsObject()
  personal_details?: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Additional application data payload' })
  @IsOptional()
  @IsObject()
  application_data?: Record<string, unknown>;

  @ApiPropertyOptional({ description: '6-digit Referral code of introducing active member', example: '582914' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  referral_code?: string;

  @ApiPropertyOptional({ description: 'Admin notes' })
  @IsOptional()
  @IsString()
  admin_notes?: string;

  @ApiPropertyOptional({ description: 'Optional custom Membership ID (admin only)' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  membership_number?: string;

  @ApiPropertyOptional({ enum: MembershipStatus, description: 'Initial membership status (admin only)' })
  @IsOptional()
  @IsEnum(MembershipStatus)
  status?: MembershipStatus;

  @ApiPropertyOptional({ description: 'Membership start date ISO string (admin only)' })
  @IsOptional()
  @IsDateString()
  start_date?: string;

  @ApiPropertyOptional({ description: 'Membership expiry date ISO string (admin only)' })
  @IsOptional()
  @IsDateString()
  expiry_date?: string;

  @ApiPropertyOptional({ description: 'Official designation / position (admin only)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  membership_position?: string;

  @ApiPropertyOptional({ description: 'Membership type (e.g. Annual, Lifetime, Honorary)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  membership_type?: string;

  @ApiPropertyOptional({ description: 'Initial payment status (SUCCESS, PENDING, EXEMPT)' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  payment_status?: string;

  @ApiPropertyOptional({ description: 'Membership fee amount in INR' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  payment_amount?: number;
}
