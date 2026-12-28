import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';
import { PetitionEntity } from './petition.entity';

export enum PetitionDocumentKind {
  OFFICIAL_LETTER = 'OFFICIAL_LETTER',
  SUBMITTED_PETITION = 'SUBMITTED_PETITION',
  DEPARTMENT_REPLY = 'DEPARTMENT_REPLY',
  SUPPORTING_DOC = 'SUPPORTING_DOC',
  FEATURED_IMAGE = 'FEATURED_IMAGE',
  RELATED_IMAGE = 'RELATED_IMAGE',
}

@Entity('petition_documents')
@Index('idx_petition_documents_petition_id', ['petition_id'])
@Index('idx_petition_documents_kind', ['document_kind'])
export class PetitionDocumentEntity extends BaseEntity {
  @Column({ type: 'uuid' })
  petition_id: string;

  @ManyToOne(() => PetitionEntity, (petition) => petition.documents, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'petition_id' })
  petition?: PetitionEntity;

  @Column({ type: 'varchar', length: 50 })
  document_kind: PetitionDocumentKind;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'varchar', length: 255 })
  file_name: string;

  @Column({ type: 'varchar', length: 255 })
  original_file_name: string;

  @Column({ type: 'varchar', length: 120 })
  mime_type: string;

  @Column({ type: 'integer' })
  file_size: number;

  @Column({ type: 'varchar', length: 500 })
  storage_path: string;

  @Column({ type: 'integer', default: 1 })
  page_count: number;

  @Column({ type: 'boolean', default: true })
  is_public: boolean;

  @Column({ type: 'varchar', length: 255, nullable: true })
  reply_authority: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  reply_reference: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  reply_date: Date | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;
}
