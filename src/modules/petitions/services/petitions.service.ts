import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { PetitionEntity, PetitionStatus } from '../entities/petition.entity';
import { CreatePetitionDto } from '../dto/create-petition.dto';
import { UpdatePetitionDto } from '../dto/update-petition.dto';
import { ListPetitionsDto } from '../dto/list-petitions.dto';

export interface PetitionStatsSummary {
  total: number;
  published: number;
  drafts: number;
  archived: number;
}

export interface PetitionsListResponse {
  items: PetitionEntity[];
  stats: PetitionStatsSummary;
  totalCount: number;
  page: number;
  limit: number;
}

@Injectable()
export class PetitionsService {
  constructor(
    @InjectRepository(PetitionEntity)
    private readonly petitionRepo: Repository<PetitionEntity>,
  ) {}

  async findAll(dto: ListPetitionsDto): Promise<PetitionsListResponse> {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 50;
    const skip = (page - 1) * limit;

    const [total, published, drafts, archived] = await Promise.all([
      this.petitionRepo.count({ where: { deleted_at: IsNull() } }),
      this.petitionRepo.count({ where: { status: PetitionStatus.PUBLISHED, deleted_at: IsNull() } }),
      this.petitionRepo.count({ where: { status: PetitionStatus.DRAFT, deleted_at: IsNull() } }),
      this.petitionRepo.count({ where: { status: PetitionStatus.ARCHIVED, deleted_at: IsNull() } }),
    ]);

    const stats: PetitionStatsSummary = { total, published, drafts, archived };

    const qb = this.petitionRepo
      .createQueryBuilder('p')
      .where('p.deleted_at IS NULL');

    if (dto.status && dto.status !== 'ALL') {
      qb.andWhere('p.status = :status', { status: dto.status });
    }

    if (dto.category && dto.category.toLowerCase() !== 'all') {
      qb.andWhere('LOWER(p.category) = LOWER(:category)', { category: dto.category });
    }

    if (dto.search && dto.search.trim()) {
      const s = `%${dto.search.trim().toLowerCase()}%`;
      qb.andWhere(
        "(LOWER(p.title) LIKE :s OR LOWER(COALESCE(p.description, '')) LIKE :s OR LOWER(p.category) LIKE :s OR LOWER(COALESCE(p.reference_number, '')) LIKE :s)",
        { s },
      );
    }

    qb.orderBy('p.published_at', 'DESC').addOrderBy('p.created_at', 'DESC');
    qb.skip(skip).take(limit);

    const [items, totalCount] = await qb.getManyAndCount();

    return {
      items,
      stats,
      totalCount,
      page,
      limit,
    };
  }

  async findOne(id: string): Promise<PetitionEntity> {
    const item = await this.petitionRepo.findOne({
      where: { id, deleted_at: IsNull() },
    });
    if (!item) {
      throw new NotFoundException(`Petition with ID ${id} not found`);
    }
    return item;
  }

  private isValidUuid(id?: string | null): boolean {
    return (
      typeof id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
    );
  }

  private buildSlug(title: string, ref?: string | null, provided?: string | null): string {
    if (provided && provided.trim()) return provided.trim();
    const base = `${title}${ref ? `-${ref}` : ''}`;
    return base
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 200);
  }

  async create(dto: CreatePetitionDto, userId?: string): Promise<PetitionEntity> {
    const actor = this.isValidUuid(userId) ? userId : undefined;
    const ref = dto.reference_number?.trim() || null;
    const entity = this.petitionRepo.create({
      title: dto.title.trim(),
      slug: this.buildSlug(dto.title, ref, dto.slug),
      reference_number: ref,
      category: dto.category.trim(),
      incident_date: dto.incident_date?.trim() || null,
      description: dto.description?.trim() || null,
      content: dto.content?.trim() || null,
      featured_image_url: dto.featured_image_url?.trim() || null,
      petition_pdf_url: dto.petition_pdf_url?.trim() || null,
      status: dto.status ?? PetitionStatus.PUBLISHED,
      published_at: dto.published_at ? new Date(dto.published_at) : new Date(),
      pages_count: dto.pages_count ?? 1,
      created_by: actor ?? null,
      updated_by: actor ?? null,
    });

    return this.petitionRepo.save(entity);
  }

  async update(
    id: string,
    dto: UpdatePetitionDto,
    userId?: string,
  ): Promise<PetitionEntity> {
    const item = await this.findOne(id);
    const actor = this.isValidUuid(userId) ? userId : undefined;

    if (dto.title !== undefined) item.title = dto.title.trim();
    if (dto.reference_number !== undefined) {
      item.reference_number = dto.reference_number?.trim() || null;
    }
    if (dto.slug !== undefined) {
      item.slug = this.buildSlug(item.title, item.reference_number, dto.slug);
    }
    if (dto.category !== undefined) item.category = dto.category.trim();
    if (dto.incident_date !== undefined) item.incident_date = dto.incident_date?.trim() || null;
    if (dto.description !== undefined) item.description = dto.description?.trim() || null;
    if (dto.content !== undefined) item.content = dto.content?.trim() || null;
    if (dto.featured_image_url !== undefined) {
      item.featured_image_url = dto.featured_image_url?.trim() || null;
    }
    if (dto.petition_pdf_url !== undefined) {
      item.petition_pdf_url = dto.petition_pdf_url?.trim() || null;
    }
    if (dto.status !== undefined) item.status = dto.status;
    if (dto.published_at !== undefined) item.published_at = new Date(dto.published_at);
    if (dto.pages_count !== undefined) item.pages_count = dto.pages_count;
    if (actor) item.updated_by = actor;

    return this.petitionRepo.save(item);
  }

  async remove(id: string, userId?: string): Promise<{ deleted: true; id: string }> {
    const item = await this.findOne(id);
    const actor = this.isValidUuid(userId) ? userId : undefined;
    item.deleted_at = new Date();
    if (actor) item.deleted_by = actor;
    await this.petitionRepo.save(item);
    return { deleted: true, id };
  }

  async sign(id: string): Promise<PetitionEntity> {
    const item = await this.findOne(id);
    item.views_count = (item.views_count || 0) + 1;
    return this.petitionRepo.save(item);
  }
}
