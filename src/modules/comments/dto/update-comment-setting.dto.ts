import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CommentModuleType } from '../entities/comment.entity';

export class UpdateCommentSettingDto {
  @ApiProperty({ enum: CommentModuleType })
  @IsEnum(CommentModuleType)
  module_type: CommentModuleType;

  @ApiProperty({ description: 'Post UUID or slug' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  post_id: string;

  @ApiPropertyOptional({ description: 'Post title' })
  @IsString()
  @IsOptional()
  @MaxLength(300)
  post_title?: string;

  @ApiProperty({ description: 'Whether comments are enabled for this post' })
  @IsBoolean()
  comments_enabled: boolean;
}
