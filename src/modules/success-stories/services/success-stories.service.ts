import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import {
  SuccessStoryEntity,
  SuccessStoryStatus,
} from '../entities/success-story.entity';
import { CreateSuccessStoryDto } from '../dto/create-success-story.dto';
import { UpdateSuccessStoryDto } from '../dto/update-success-story.dto';
import { ListSuccessStoriesDto } from '../dto/list-success-stories.dto';

export interface SuccessStoryStatsSummary {
  total: number;
  published: number;
  drafts: number;
  pending: number;
}

export interface SuccessStoriesListResponse {
  items: SuccessStoryEntity[];
  stats: SuccessStoryStatsSummary;
  totalCount: number;
  page: number;
  limit: number;
}

@Injectable()
export class SuccessStoriesService {
  constructor(
    @InjectRepository(SuccessStoryEntity)
    private readonly storyRepo: Repository<SuccessStoryEntity>,
  ) {}

  private parseDateSafe(val?: string | null): Date | null {
    if (!val) return null;
    const parsed = new Date(val);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

  private assertConsentForPublish(
    status: SuccessStoryStatus,
    consentConfirmed: boolean,
  ): void {
    if (status === SuccessStoryStatus.PUBLISHED && !consentConfirmed) {
      throw new BadRequestException(
        'Beneficiary consent confirmation is required before publishing a success story.',
      );
    }
  }

  private sanitizeForPublic(story: SuccessStoryEntity): SuccessStoryEntity {
    return {
      ...story,
      beneficiary_name: story.is_anonymous ? null : story.beneficiary_name,
    };
  }

  async findPublic(): Promise<{ items: SuccessStoryEntity[]; totalCount: number }> {
    const items = await this.storyRepo
      .createQueryBuilder('s')
      .where('s.deleted_at IS NULL')
      .andWhere('s.status = :status', { status: SuccessStoryStatus.PUBLISHED })
      .andWhere('s.consent_confirmed = :consent', { consent: true })
      .orderBy('s.is_featured', 'DESC')
      .addOrderBy('s.display_order', 'ASC')
      .addOrderBy('s.published_at', 'DESC')
      .addOrderBy('s.created_at', 'DESC')
      .getMany();

    const sanitized = items.map((item) => this.sanitizeForPublic(item));
    return {
      items: sanitized,
      totalCount: sanitized.length,
    };
  }

  async findPublicOne(id: string): Promise<SuccessStoryEntity> {
    const story = await this.storyRepo.findOne({
      where: {
        id,
        status: SuccessStoryStatus.PUBLISHED,
        consent_confirmed: true,
        deleted_at: IsNull(),
      },
    });
    if (!story) {
      throw new NotFoundException(`Published success story with ID ${id} not found`);
    }
    return this.sanitizeForPublic(story);
  }

  async findAll(dto: ListSuccessStoriesDto): Promise<SuccessStoriesListResponse> {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 50;
    const skip = (page - 1) * limit;

    const [total, published, drafts, pending] = await Promise.all([
      this.storyRepo.count({ where: { deleted_at: IsNull() } }),
      this.storyRepo.count({
        where: { status: SuccessStoryStatus.PUBLISHED, deleted_at: IsNull() },
      }),
      this.storyRepo.count({
        where: { status: SuccessStoryStatus.DRAFT, deleted_at: IsNull() },
      }),
      this.storyRepo.count({
        where: { status: SuccessStoryStatus.PENDING, deleted_at: IsNull() },
      }),
    ]);

    const qb = this.storyRepo
      .createQueryBuilder('s')
      .where('s.deleted_at IS NULL');

    if (dto.status) {
      qb.andWhere('s.status = :status', { status: dto.status });
    }

    if (dto.search && dto.search.trim()) {
      const s = `%${dto.search.trim().toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(s.story_title) LIKE :s OR LOWER(COALESCE(s.beneficiary_name, \'\')) LIKE :s OR LOWER(s.short_testimonial) LIKE :s OR LOWER(COALESCE(s.location, \'\')) LIKE :s)',
        { s },
      );
    }

    qb.orderBy('s.display_order', 'ASC')
      .addOrderBy('s.is_featured', 'DESC')
      .addOrderBy('s.created_at', 'DESC');
    qb.skip(skip).take(limit);

    const [items, totalCount] = await qb.getManyAndCount();

    return {
      items,
      stats: { total, published, drafts, pending },
      totalCount,
      page,
      limit,
    };
  }

  async findOne(id: string): Promise<SuccessStoryEntity> {
    const story = await this.storyRepo.findOne({
      where: { id, deleted_at: IsNull() },
    });
    if (!story) {
      throw new NotFoundException(`Success story with ID ${id} not found`);
    }
    return story;
  }

  async create(
    dto: CreateSuccessStoryDto,
    userId?: string,
  ): Promise<SuccessStoryEntity> {
    const status = dto.status ?? SuccessStoryStatus.DRAFT;
    const consentConfirmed = Boolean(dto.consent_confirmed);
    this.assertConsentForPublish(status, consentConfirmed);

    const isAnonymous = Boolean(dto.is_anonymous);
    const parsedPublishedAt = this.parseDateSafe(dto.published_at);

    const entity = this.storyRepo.create({
      beneficiary_name: isAnonymous
        ? null
        : dto.beneficiary_name?.trim() || null,
      is_anonymous: isAnonymous,
      photograph_url: dto.photograph_url?.trim() || null,
      story_title: dto.story_title.trim(),
      location: dto.location?.trim() || null,
      short_testimonial: dto.short_testimonial.trim(),
      full_story_content: dto.full_story_content?.trim() || null,
      problem_faced: dto.problem_faced?.trim() || null,
      hrsjm_support: dto.hrsjm_support?.trim() || null,
      positive_changes: dto.positive_changes?.trim() || null,
      consent_confirmed: consentConfirmed,
      status,
      is_featured: Boolean(dto.is_featured),
      display_order: dto.display_order ?? 0,
      published_at:
        parsedPublishedAt ??
        (status === SuccessStoryStatus.PUBLISHED ? new Date() : null),
      created_by: userId ?? null,
      updated_by: userId ?? null,
    });

    return this.storyRepo.save(entity);
  }

  async update(
    id: string,
    dto: UpdateSuccessStoryDto,
    userId?: string,
  ): Promise<SuccessStoryEntity> {
    const existing = await this.findOne(id);

    const nextStatus = dto.status ?? existing.status;
    const nextConsent =
      dto.consent_confirmed !== undefined
        ? Boolean(dto.consent_confirmed)
        : existing.consent_confirmed;
    this.assertConsentForPublish(nextStatus, nextConsent);

    const nextAnonymous =
      dto.is_anonymous !== undefined
        ? Boolean(dto.is_anonymous)
        : existing.is_anonymous;

    if (dto.story_title !== undefined) {
      existing.story_title = dto.story_title.trim();
    }
    if (dto.beneficiary_name !== undefined || dto.is_anonymous !== undefined) {
      existing.beneficiary_name = nextAnonymous
        ? null
        : (dto.beneficiary_name !== undefined
            ? dto.beneficiary_name?.trim() || null
            : existing.beneficiary_name);
    }
    existing.is_anonymous = nextAnonymous;

    if (dto.photograph_url !== undefined) {
      existing.photograph_url = dto.photograph_url?.trim() || null;
    }
    if (dto.location !== undefined) {
      existing.location = dto.location?.trim() || null;
    }
    if (dto.short_testimonial !== undefined) {
      existing.short_testimonial = dto.short_testimonial.trim();
    }
    if (dto.full_story_content !== undefined) {
      existing.full_story_content = dto.full_story_content?.trim() || null;
    }
    if (dto.problem_faced !== undefined) {
      existing.problem_faced = dto.problem_faced?.trim() || null;
    }
    if (dto.hrsjm_support !== undefined) {
      existing.hrsjm_support = dto.hrsjm_support?.trim() || null;
    }
    if (dto.positive_changes !== undefined) {
      existing.positive_changes = dto.positive_changes?.trim() || null;
    }
    existing.consent_confirmed = nextConsent;
    existing.status = nextStatus;

    if (dto.is_featured !== undefined) {
      existing.is_featured = Boolean(dto.is_featured);
    }
    if (dto.display_order !== undefined) {
      existing.display_order = dto.display_order;
    }
    if (dto.published_at !== undefined) {
      existing.published_at = this.parseDateSafe(dto.published_at);
    } else if (
      nextStatus === SuccessStoryStatus.PUBLISHED &&
      !existing.published_at
    ) {
      existing.published_at = new Date();
    }
    existing.updated_by = userId ?? existing.updated_by;

    return this.storyRepo.save(existing);
  }

  async publish(id: string, userId?: string): Promise<SuccessStoryEntity> {
    const existing = await this.findOne(id);
    this.assertConsentForPublish(
      SuccessStoryStatus.PUBLISHED,
      existing.consent_confirmed,
    );
    existing.status = SuccessStoryStatus.PUBLISHED;
    if (!existing.published_at) {
      existing.published_at = new Date();
    }
    existing.updated_by = userId ?? existing.updated_by;
    return this.storyRepo.save(existing);
  }

  async unpublish(id: string, userId?: string): Promise<SuccessStoryEntity> {
    const existing = await this.findOne(id);
    existing.status = SuccessStoryStatus.DRAFT;
    existing.updated_by = userId ?? existing.updated_by;
    return this.storyRepo.save(existing);
  }

  async remove(id: string, userId?: string): Promise<{ deleted: true; id: string }> {
    const existing = await this.findOne(id);
    existing.deleted_at = new Date();
    existing.deleted_by = userId ?? null;
    await this.storyRepo.save(existing);
    return { deleted: true, id: existing.id };
  }
}
