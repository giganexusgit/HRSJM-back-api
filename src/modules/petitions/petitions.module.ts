import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PetitionEntity } from './entities/petition.entity';
import { PetitionsService } from './services/petitions.service';
import { PetitionsController } from './controllers/petitions.controller';

@Module({
  imports: [TypeOrmModule.forFeature([PetitionEntity])],
  controllers: [PetitionsController],
  providers: [PetitionsService],
  exports: [PetitionsService],
})
export class PetitionsModule {}
