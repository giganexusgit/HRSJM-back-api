import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class VerifyMembershipDocumentDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'], example: 'APPROVED' })
  @IsIn(['APPROVED', 'REJECTED'])
  status: 'APPROVED' | 'REJECTED';

  @ApiPropertyOptional({
    description: 'Mandatory remark explaining why the document was rejected',
    example: 'Aadhaar back side is blurry; please upload a clear front and back scan.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  rejection_remarks?: string;
}
