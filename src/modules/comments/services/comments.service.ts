import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  CommentEntity,
  CommentModuleType,
  CommentStatus,
} from '../entities/comment.entity';
import { PostCommentSettingEntity } from '../entities/post-comment-setting.entity';
import { CreateCommentDto } from '../dto/create-comment.dto';
import { UpdateCommentSettingDto } from '../dto/update-comment-setting.dto';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class CommentsService {
  constructor(
    @InjectRepository(CommentEntity)
    private readonly commentsRepo: Repository<CommentEntity>,
    @InjectRepository(PostCommentSettingEntity)
    private readonly settingsRepo: Repository<PostCommentSettingEntity>,
    private readonly dataSource: DataSource,
  ) {}

  async isCommentsEnabled(moduleType: CommentModuleType, postId: string): Promise<boolean> {
    const cleanPostId = postId.trim();
    const setting = await this.settingsRepo.findOne({
      where: { module_type: moduleType, post_id: cleanPostId },
    });
    if (setting) {
      return Boolean(setting.comments_enabled);
    }

    // Fallback check on entity tables if postId is a UUID
    if (UUID_REGEX.test(cleanPostId)) {
      try {
        if (moduleType === CommentModuleType.EVENT) {
          const rows = await this.dataSource.query(
            'SELECT comments_enabled FROM events WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
            [cleanPostId],
          );
          if (rows?.[0]) return Boolean(rows[0].comments_enabled);
        } else if (moduleType === CommentModuleType.NEWS_BLOG) {
          const newsRows = await this.dataSource.query(
            'SELECT comments_enabled FROM news WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
            [cleanPostId],
          );
          if (newsRows?.[0]) return Boolean(newsRows[0].comments_enabled);
          const blogRows = await this.dataSource.query(
            'SELECT comments_enabled FROM blogs WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
            [cleanPostId],
          );
          if (blogRows?.[0]) return Boolean(blogRows[0].comments_enabled);
        }
      } catch {
        // Ignore if column doesn't exist yet before migration
      }
    }

    // Default to disabled for existing posts without explicit configuration
    return false;
  }

  async getPublicPostComments(moduleType: CommentModuleType, postId: string) {
    if (!postId?.trim()) {
      throw new BadRequestException('post_id is required');
    }
    const cleanPostId = postId.trim();
    const commentsEnabled = await this.isCommentsEnabled(moduleType, cleanPostId);

    if (!commentsEnabled) {
      return {
        comments_enabled: false,
        comments: [],
      };
    }

    const approved = await this.commentsRepo.find({
      where: {
        module_type: moduleType,
        post_id: cleanPostId,
        status: CommentStatus.APPROVED,
      },
      order: { created_at: 'DESC' },
      select: ['id', 'visitor_name', 'content', 'created_at'],
    });

    return {
      comments_enabled: true,
      comments: approved.map((c) => ({
        id: c.id,
        visitor_name: c.visitor_name,
        content: c.content,
        created_at: c.created_at,
      })),
    };
  }

  async submitComment(dto: CreateCommentDto, ipAddress?: string) {
    // Honeypot spam protection
    if (dto.website && dto.website.trim().length > 0) {
      throw new BadRequestException('Invalid comment submission.');
    }

    const cleanPostId = dto.post_id.trim();
    const enabled = await this.isCommentsEnabled(dto.module_type, cleanPostId);
    if (!enabled) {
      throw new ForbiddenException('Comments are disabled for this post.');
    }

    const entity = this.commentsRepo.create({
      module_type: dto.module_type,
      post_id: cleanPostId,
      post_title: dto.post_title?.trim() || null,
      visitor_name: dto.visitor_name.trim(),
      visitor_email: dto.visitor_email.trim().toLowerCase(),
      content: dto.content.trim(),
      status: CommentStatus.PENDING,
      ip_address: ipAddress || null,
    });

    const saved = await this.commentsRepo.save(entity);
    return {
      id: saved.id,
      status: saved.status,
      message: 'Your comment has been submitted and is awaiting admin approval.',
    };
  }

  async listAdminComments(filters?: {
    status?: CommentStatus;
    module_type?: CommentModuleType;
    search?: string;
  }) {
    const qb = this.commentsRepo
      .createQueryBuilder('c')
      .orderBy('c.created_at', 'DESC');

    if (filters?.status) {
      qb.andWhere('c.status = :status', { status: filters.status });
    }

    if (filters?.module_type) {
      qb.andWhere('c.module_type = :moduleType', { moduleType: filters.module_type });
    }

    if (filters?.search?.trim()) {
      const q = `%${filters.search.trim().toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(c.visitor_name) LIKE :q OR LOWER(COALESCE(c.post_title, \'\')) LIKE :q OR LOWER(c.content) LIKE :q)',
        { q },
      );
    }

    const items = await qb.getMany();
    return {
      items,
      total: items.length,
    };
  }

  async updateCommentStatus(
    id: string,
    status: CommentStatus.APPROVED | CommentStatus.REJECTED,
    adminUserId: string,
  ) {
    const comment = await this.commentsRepo.findOne({ where: { id } });
    if (!comment) {
      throw new NotFoundException('Comment not found');
    }

    comment.status = status;
    comment.reviewed_by = adminUserId;
    comment.reviewed_at = new Date();
    return this.commentsRepo.save(comment);
  }

  async deleteComment(id: string) {
    const comment = await this.commentsRepo.findOne({ where: { id } });
    if (!comment) {
      throw new NotFoundException('Comment not found');
    }

    await this.commentsRepo.softDelete(id);
    return { deleted: true, id };
  }

  async getPostCommentSetting(moduleType: CommentModuleType, postId: string) {
    const cleanPostId = postId.trim();
    const setting = await this.settingsRepo.findOne({
      where: { module_type: moduleType, post_id: cleanPostId },
    });
    const enabled = setting
      ? Boolean(setting.comments_enabled)
      : await this.isCommentsEnabled(moduleType, cleanPostId);
    return {
      module_type: moduleType,
      post_id: cleanPostId,
      post_title: setting?.post_title || null,
      comments_enabled: enabled,
    };
  }

  async upsertPostCommentSetting(dto: UpdateCommentSettingDto) {
    const cleanPostId = dto.post_id.trim();
    let setting = await this.settingsRepo.findOne({
      where: { module_type: dto.module_type, post_id: cleanPostId },
    });

    if (!setting) {
      setting = this.settingsRepo.create({
        module_type: dto.module_type,
        post_id: cleanPostId,
        post_title: dto.post_title?.trim() || null,
        comments_enabled: Boolean(dto.comments_enabled),
      });
    } else {
      setting.comments_enabled = Boolean(dto.comments_enabled);
      if (dto.post_title?.trim()) {
        setting.post_title = dto.post_title.trim();
      }
    }

    const saved = await this.settingsRepo.save(setting);

    // Sync entity column if post_id is a UUID in events / news / blogs
    if (UUID_REGEX.test(cleanPostId)) {
      try {
        if (dto.module_type === CommentModuleType.EVENT) {
          await this.dataSource.query(
            'UPDATE events SET comments_enabled = $1 WHERE id = $2',
            [saved.comments_enabled, cleanPostId],
          );
        } else if (dto.module_type === CommentModuleType.NEWS_BLOG) {
          await this.dataSource.query(
            'UPDATE news SET comments_enabled = $1 WHERE id = $2',
            [saved.comments_enabled, cleanPostId],
          );
          await this.dataSource.query(
            'UPDATE blogs SET comments_enabled = $1 WHERE id = $2',
            [saved.comments_enabled, cleanPostId],
          );
        }
      } catch {
        // Ignore if table/column sync is not applicable
      }
    }

    return saved;
  }

  async listAdminCommentSettings(moduleType?: CommentModuleType) {
    const where = moduleType ? { module_type: moduleType } : {};
    const items = await this.settingsRepo.find({
      where,
      order: { updated_at: 'DESC' },
    });
    return { items };
  }
}
