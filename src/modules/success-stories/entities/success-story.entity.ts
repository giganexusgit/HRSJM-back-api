import { Column, Entity, Index } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';

export enum SuccessStoryStatus {
  DRAFT = 'DRAFT',
  PENDING = 'PENDING',
  PUBLISHED = 'PUBLISHED',
}

@Entity('success_stories')
@Index('idx_success_stories_status', ['status'])
@Index('idx_success_stories_featured', ['is_featured'])
@Index('idx_success_stories_order', ['display_order'])
export class SuccessStoryEntity extends BaseEntity {
  @Column({ type: 'varchar', length: 180, nullable: true })
  beneficiary_name: string | null;

  @Column({ type: 'boolean', default: false })
  is_anonymous: boolean;

  @Column({ type: 'text', nullable: true })
  photograph_url: string | null;

  @Column({ type: 'varchar', length: 255 })
  story_title: string;

  @Column({ type: 'varchar', length: 160, nullable: true })
  location: string | null;

  @Column({ type: 'text' })
  short_testimonial: string;

  @Column({ type: 'text', nullable: true })
  full_story_content: string | null;

  @Column({ type: 'text', nullable: true })
  problem_faced: string | null;

  @Column({ type: 'text', nullable: true })
  hrsjm_support: string | null;

  @Column({ type: 'text', nullable: true })
  positive_changes: string | null;

  @Column({ type: 'boolean', default: false })
  consent_confirmed: boolean;

  @Column({
    type: 'varchar',
    length: 30,
    default: SuccessStoryStatus.DRAFT,
  })
  status: SuccessStoryStatus;

  @Column({ type: 'boolean', default: false })
  is_featured: boolean;

  @Column({ type: 'integer', default: 0 })
  display_order: number;

  @Column({ type: 'timestamptz', nullable: true })
  published_at: Date | null;
}
