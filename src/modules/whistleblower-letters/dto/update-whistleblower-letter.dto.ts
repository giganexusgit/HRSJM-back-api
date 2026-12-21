import { PartialType } from '@nestjs/swagger';
import { CreateWhistleblowerLetterDto } from './create-whistleblower-letter.dto';

export class UpdateWhistleblowerLetterDto extends PartialType(
  CreateWhistleblowerLetterDto,
) {}
