import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SuccessStoryEntity } from './entities/success-story.entity';
import { SuccessStoriesService } from './services/success-stories.service';
import { SuccessStoriesController } from './controllers/success-stories.controller';

@Module({
  imports: [TypeOrmModule.forFeature([SuccessStoryEntity])],
  controllers: [SuccessStoriesController],
  providers: [SuccessStoriesService],
  exports: [SuccessStoriesService],
})
export class SuccessStoriesModule {}
