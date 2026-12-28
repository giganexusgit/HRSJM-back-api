import { IsEnum } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { PetitionStatus } from '../entities/petition.entity';

export class UpdatePetitionStatusDto {
  @ApiProperty({ enum: PetitionStatus })
  @IsEnum(PetitionStatus)
  status: PetitionStatus;
}
