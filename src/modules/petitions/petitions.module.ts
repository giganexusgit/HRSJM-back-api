import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { PetitionDocumentEntity } from './entities/petition-document.entity';
import { PetitionEntity } from './entities/petition.entity';
import { PetitionsController } from './petitions.controller';
import { PetitionsService } from './services/petitions.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([PetitionEntity, PetitionDocumentEntity]),
    AuditModule,
  ],
  controllers: [PetitionsController],
  providers: [PetitionsService],
  exports: [PetitionsService],
})
export class PetitionsModule {}
