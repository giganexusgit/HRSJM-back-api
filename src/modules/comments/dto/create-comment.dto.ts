import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CommentModuleType } from '../entities/comment.entity';

export class CreateCommentDto {
  @ApiProperty({ enum: CommentModuleType })
  @IsEnum(CommentModuleType)
  module_type: CommentModuleType;

  @ApiProperty({ description: 'Post UUID or slug' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  post_id: string;

  @ApiPropertyOptional({ description: 'Post title for admin reference' })
  @IsString()
  @IsOptional()
  @MaxLength(300)
  post_title?: string;

  @ApiProperty({ description: 'Visitor full name' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(120)
  visitor_name: string;

  @ApiProperty({ description: 'Visitor email address (private, not shown publicly)' })
  @IsEmail()
  @IsNotEmpty()
  @MaxLength(180)
  visitor_email: string;

  @ApiProperty({ description: 'Comment text' })
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(2000)
  content: string;

  @ApiPropertyOptional({ description: 'Optional spam honeypot field (must remain empty)' })
  @IsString()
  @IsOptional()
  @MaxLength(120)
  website?: string;
}
