import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ResubmitMembershipDocumentDto {
  @ApiPropertyOptional({ description: 'Document display name', example: 'Full Aadhaar Card (Front and Back)' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  document_name?: string;

  @ApiProperty({ description: 'Original file name', example: 'aadhaar_front_back.pdf' })
  @IsString()
  @MaxLength(255)
  file_name: string;

  @ApiPropertyOptional({ description: 'MIME type (PDF, JPG, PNG)', example: 'application/pdf' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  mime_type?: string;

  @ApiPropertyOptional({ description: 'File size in bytes', example: 245760 })
  @IsOptional()
  @IsInt()
  @Min(1)
  file_size?: number;

  @ApiProperty({ description: 'Data URI or uploaded file URL' })
  @IsString()
  file_uri: string;
}
