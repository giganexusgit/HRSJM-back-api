import { Column, Entity, Index } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';

export enum CommentModuleType {
  EVENT = 'EVENT',
  NEWS_BLOG = 'NEWS_BLOG',
  KNOW_YOUR_RIGHTS = 'KNOW_YOUR_RIGHTS',
  WHAT_HRSJM_DOES = 'WHAT_HRSJM_DOES',
}

export enum CommentStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

@Entity('comments')
@Index('idx_comments_post_status', ['module_type', 'post_id', 'status'])
@Index('idx_comments_status_created', ['status', 'created_at'])
export class CommentEntity extends BaseEntity {
  @Column({ type: 'varchar', length: 40 })
  module_type: CommentModuleType;

  @Column({ type: 'varchar', length: 255 })
  post_id: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  post_title: string | null;

  @Column({ type: 'varchar', length: 120 })
  visitor_name: string;

  @Column({ type: 'varchar', length: 180 })
  visitor_email: string;

  @Column({ type: 'text' })
  content: string;

  @Column({
    type: 'varchar',
    length: 20,
    default: CommentStatus.PENDING,
  })
  status: CommentStatus;

  @Column({ type: 'uuid', nullable: true })
  reviewed_by: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  reviewed_at: Date | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip_address: string | null;
}
