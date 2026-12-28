import { IsEnum, IsOptional, IsString } from 'class-validator';
import { WhistleblowerLetterStatus } from '../entities/whistleblower-letter.entity';

export class ListWhistleblowerLettersDto {
  @IsOptional()
  @IsEnum(WhistleblowerLetterStatus)
  status?: WhistleblowerLetterStatus;

  @IsOptional()
  @IsString()
  search?: string;
}
