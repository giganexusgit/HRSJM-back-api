import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { SuccessStoryStatus } from '../entities/success-story.entity';

export class ListSuccessStoriesDto {
  @IsOptional()
  @IsEnum(SuccessStoryStatus)
  status?: SuccessStoryStatus;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
