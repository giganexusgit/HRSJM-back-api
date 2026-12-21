import { Column, Entity, Index } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';
import { CommentModuleType } from './comment.entity';

@Entity('post_comment_settings')
@Index('idx_post_comment_settings_unique', ['module_type', 'post_id'], { unique: true })
export class PostCommentSettingEntity extends BaseEntity {
  @Column({ type: 'varchar', length: 40 })
  module_type: CommentModuleType;

  @Column({ type: 'varchar', length: 255 })
  post_id: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  post_title: string | null;

  @Column({ type: 'boolean', default: false })
  comments_enabled: boolean;
}
