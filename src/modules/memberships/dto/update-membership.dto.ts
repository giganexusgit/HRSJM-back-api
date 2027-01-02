import {
  IsDateString,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class UpdateMembershipDto {
  @IsOptional()
  @IsUUID()
  category_id?: string;

  @IsOptional()
  @IsDateString()
  start_date?: string;

  @IsOptional()
  @IsDateString()
  expiry_date?: string;

  @IsOptional()
  @IsObject()
  application_data?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  police_station?: string;

  @IsOptional()
  @IsString()
  password?: string;

  @IsOptional()
  @IsString()
  admin_notes?: string;

  @IsOptional()
  @IsObject()
  kit_fulfillment?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  membership_position?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  membership_number?: string;

  @IsOptional()
  @IsString()
  payment_status?: string;

  @IsOptional()
  @IsString()
  status?: string;
}
