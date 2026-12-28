import { Column, Entity, Index } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity';

export enum WhistleblowerLetterStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
}

@Entity('whistleblower_letters')
@Index('idx_whistleblower_letters_status', ['status'])
@Index('idx_whistleblower_letters_slug', ['slug'])
@Index('idx_whistleblower_letters_published_at', ['published_at'])
export class WhistleblowerLetterEntity extends BaseEntity {
  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  slug: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  reference_number: string | null;

  @Column({ type: 'text' })
  short_description: string;

  @Column({ type: 'text', nullable: true })
  content: string | null;

  @Column({ type: 'text', nullable: true })
  pdf_url: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  pdf_filename: string | null;

  @Column({
    type: 'varchar',
    length: 30,
    default: WhistleblowerLetterStatus.DRAFT,
  })
  status: WhistleblowerLetterStatus;

  @Column({ type: 'timestamptz', nullable: true })
  published_at: Date | null;
}
