import { IsEnum } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { CommentStatus } from '../entities/comment.entity';

export class UpdateCommentStatusDto {
  @ApiProperty({ enum: [CommentStatus.APPROVED, CommentStatus.REJECTED] })
  @IsEnum([CommentStatus.APPROVED, CommentStatus.REJECTED])
  status: CommentStatus.APPROVED | CommentStatus.REJECTED;
}
