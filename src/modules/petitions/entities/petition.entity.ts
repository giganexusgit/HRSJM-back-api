import { Column, Entity, Index, OneToMany } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';
import { PetitionDocumentEntity } from './petition-document.entity';

export enum PetitionStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  ARCHIVED = 'ARCHIVED',
}

@Entity('petitions')
@Index('idx_petitions_status', ['status'])
@Index('idx_petitions_category', ['category'])
@Index('idx_petitions_created_at', ['created_at'])
export class PetitionEntity extends BaseEntity {
  @Column({ type: 'varchar', length: 300 })
  title: string;

  @Column({ type: 'varchar', length: 320, nullable: true })
  slug: string | null;

  @Column({ type: 'varchar', length: 100 })
  reference_number: string;

  @Column({ type: 'varchar', length: 100 })
  category: string;

  @Column({ type: 'date', nullable: true })
  incident_date: string | null;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'text', nullable: true })
  content: string | null;

  @Column({ type: 'text', nullable: true })
  featured_image_url: string | null;

  @Column({ type: 'text', nullable: true })
  petition_pdf_url: string | null;

  @Column({
    type: 'varchar',
    length: 30,
    default: PetitionStatus.DRAFT,
  })
  status: PetitionStatus;

  @Column({ type: 'timestamptz', nullable: true })
  published_at: Date | null;

  @Column({ type: 'integer', default: 0 })
  views_count: number;

  @Column({ type: 'integer', default: 0 })
  shares_count: number;

  @Column({ type: 'integer', default: 0 })
  pages_count: number;

  @OneToMany(() => PetitionDocumentEntity, (doc) => doc.petition)
  documents?: PetitionDocumentEntity[];
}
