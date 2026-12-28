import {
  Column,
  Entity,
  Index,
} from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';

export enum PetitionStatus {
  PUBLISHED = 'PUBLISHED',
  DRAFT = 'DRAFT',
  ARCHIVED = 'ARCHIVED',
}

@Entity('petitions')
@Index('idx_petitions_status', ['status'])
@Index('idx_petitions_category', ['category'])
@Index('idx_petitions_published_at', ['published_at'])
@Index('idx_petitions_slug', ['slug'])
export class PetitionEntity extends BaseEntity {
  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  slug: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  reference_number: string | null;

  @Column({ type: 'varchar', length: 100, default: 'Tribal Rights' })
  category: string;

  @Column({ type: 'date', nullable: true })
  incident_date: string | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'text', nullable: true })
  content: string | null;

  @Column({ type: 'text', nullable: true })
  featured_image_url: string | null;

  @Column({ type: 'text', nullable: true })
  petition_pdf_url: string | null;

  @Column({
    type: 'varchar',
    length: 30,
    default: PetitionStatus.PUBLISHED,
  })
  status: PetitionStatus;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  published_at: Date;

  @Column({ type: 'integer', default: 0 })
  views_count: number;

  @Column({ type: 'integer', default: 0 })
  shares_count: number;

  @Column({ type: 'integer', default: 1 })
  pages_count: number;
}
