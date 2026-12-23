import { PartialType } from '@nestjs/swagger';
import { CreatePetitionDto } from './create-petition.dto';

export class UpdatePetitionDto extends PartialType(CreatePetitionDto) {}
