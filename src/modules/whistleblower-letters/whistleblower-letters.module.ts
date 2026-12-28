import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WhistleblowerLetterEntity } from './entities/whistleblower-letter.entity';
import { WhistleblowerLettersService } from './services/whistleblower-letters.service';
import { WhistleblowerLettersController } from './controllers/whistleblower-letters.controller';

@Module({
  imports: [TypeOrmModule.forFeature([WhistleblowerLetterEntity])],
  controllers: [WhistleblowerLettersController],
  providers: [WhistleblowerLettersService],
  exports: [WhistleblowerLettersService],
})
export class WhistleblowerLettersModule {}
