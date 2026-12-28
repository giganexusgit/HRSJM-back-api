import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import {
  WhistleblowerLetterEntity,
  WhistleblowerLetterStatus,
} from '../entities/whistleblower-letter.entity';
import { CreateWhistleblowerLetterDto } from '../dto/create-whistleblower-letter.dto';
import { UpdateWhistleblowerLetterDto } from '../dto/update-whistleblower-letter.dto';
import { ListWhistleblowerLettersDto } from '../dto/list-whistleblower-letters.dto';

export interface WhistleblowerLetterStats {
  total: number;
  published: number;
  drafts: number;
}

@Injectable()
export class WhistleblowerLettersService {
  constructor(
    @InjectRepository(WhistleblowerLetterEntity)
    private readonly letterRepo: Repository<WhistleblowerLetterEntity>,
  ) {}

  private toSlug(title: string): string {
    return title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 180);
  }

  private parseDateSafe(val?: string | null): Date | null {
    if (!val) return null;
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }

  async findPublic(search?: string): Promise<{
    items: WhistleblowerLetterEntity[];
    totalCount: number;
  }> {
    const qb = this.letterRepo
      .createQueryBuilder('l')
      .where('l.deleted_at IS NULL')
      .andWhere('l.status = :status', {
        status: WhistleblowerLetterStatus.PUBLISHED,
      });

    if (search && search.trim()) {
      const s = `%${search.trim().toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(l.title) LIKE :s OR LOWER(l.short_description) LIKE :s OR LOWER(COALESCE(l.reference_number, \'\')) LIKE :s)',
        { s },
      );
    }

    qb.orderBy('l.published_at', 'DESC').addOrderBy('l.created_at', 'DESC');
    const items = await qb.getMany();
    return { items, totalCount: items.length };
  }

  async findPublicOne(idOrSlug: string): Promise<WhistleblowerLetterEntity> {
    const clean = (idOrSlug || '').trim();
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        clean,
      );

    const letter = await this.letterRepo.findOne({
      where: isUuid
        ? {
            id: clean,
            status: WhistleblowerLetterStatus.PUBLISHED,
            deleted_at: IsNull(),
          }
        : {
            slug: clean.toLowerCase(),
            status: WhistleblowerLetterStatus.PUBLISHED,
            deleted_at: IsNull(),
          },
    });

    if (!letter) {
      throw new NotFoundException(
        `Published whistleblower letter "${idOrSlug}" not found`,
      );
    }
    return letter;
  }

  async findAll(dto: ListWhistleblowerLettersDto): Promise<{
    items: WhistleblowerLetterEntity[];
    stats: WhistleblowerLetterStats;
    totalCount: number;
  }> {
    const [total, published, drafts] = await Promise.all([
      this.letterRepo.count({ where: { deleted_at: IsNull() } }),
      this.letterRepo.count({
        where: { status: WhistleblowerLetterStatus.PUBLISHED, deleted_at: IsNull() },
      }),
      this.letterRepo.count({
        where: { status: WhistleblowerLetterStatus.DRAFT, deleted_at: IsNull() },
      }),
    ]);

    const qb = this.letterRepo
      .createQueryBuilder('l')
      .where('l.deleted_at IS NULL');

    if (dto.status) {
      qb.andWhere('l.status = :status', { status: dto.status });
    }

    if (dto.search && dto.search.trim()) {
      const s = `%${dto.search.trim().toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(l.title) LIKE :s OR LOWER(l.short_description) LIKE :s OR LOWER(COALESCE(l.reference_number, \'\')) LIKE :s)',
        { s },
      );
    }

    qb.orderBy('l.published_at', 'DESC').addOrderBy('l.created_at', 'DESC');
    const items = await qb.getMany();

    return {
      items,
      stats: { total, published, drafts },
      totalCount: items.length,
    };
  }

  async findOne(id: string): Promise<WhistleblowerLetterEntity> {
    const letter = await this.letterRepo.findOne({
      where: { id, deleted_at: IsNull() },
    });
    if (!letter) {
      throw new NotFoundException(`Whistleblower letter ${id} not found`);
    }
    return letter;
  }

  async create(
    dto: CreateWhistleblowerLetterDto,
    userId?: string,
  ): Promise<WhistleblowerLetterEntity> {
    const status = dto.status ?? WhistleblowerLetterStatus.DRAFT;
    const baseSlug = dto.slug?.trim() || this.toSlug(dto.title);
    const parsedDate = this.parseDateSafe(dto.published_at);

    const entity = this.letterRepo.create({
      title: dto.title.trim(),
      slug: baseSlug ? `${baseSlug}-${Date.now().toString(36).slice(-4)}` : null,
      reference_number: dto.reference_number?.trim() || null,
      short_description: dto.short_description.trim(),
      content: dto.content?.trim() || null,
      pdf_url: dto.pdf_url?.trim() || null,
      pdf_filename: dto.pdf_filename?.trim() || null,
      status,
      published_at:
        parsedDate ??
        (status === WhistleblowerLetterStatus.PUBLISHED ? new Date() : null),
      created_by: userId ?? null,
      updated_by: userId ?? null,
    });

    return this.letterRepo.save(entity);
  }

  async update(
    id: string,
    dto: UpdateWhistleblowerLetterDto,
    userId?: string,
  ): Promise<WhistleblowerLetterEntity> {
    const existing = await this.findOne(id);

    if (dto.title !== undefined) existing.title = dto.title.trim();
    if (dto.slug !== undefined) existing.slug = dto.slug?.trim() || existing.slug;
    if (dto.reference_number !== undefined) {
      existing.reference_number = dto.reference_number?.trim() || null;
    }
    if (dto.short_description !== undefined) {
      existing.short_description = dto.short_description.trim();
    }
    if (dto.content !== undefined) existing.content = dto.content?.trim() || null;
    if (dto.pdf_url !== undefined) existing.pdf_url = dto.pdf_url?.trim() || null;
    if (dto.pdf_filename !== undefined) {
      existing.pdf_filename = dto.pdf_filename?.trim() || null;
    }
    if (dto.status !== undefined) existing.status = dto.status;

    if (dto.published_at !== undefined) {
      existing.published_at = this.parseDateSafe(dto.published_at);
    } else if (
      existing.status === WhistleblowerLetterStatus.PUBLISHED &&
      !existing.published_at
    ) {
      existing.published_at = new Date();
    }

    existing.updated_by = userId ?? existing.updated_by;
    return this.letterRepo.save(existing);
  }

  async remove(id: string, userId?: string): Promise<{ deleted: true; id: string }> {
    const existing = await this.findOne(id);
    existing.deleted_at = new Date();
    existing.deleted_by = userId ?? null;
    await this.letterRepo.save(existing);
    return { deleted: true, id: existing.id };
  }
}
