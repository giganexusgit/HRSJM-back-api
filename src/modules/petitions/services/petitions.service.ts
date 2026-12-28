import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import * as path from 'path';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AuditService } from '../../audit/services/audit.service';
import { CreatePetitionDto } from '../dto/create-petition.dto';
import { ListPetitionsDto } from '../dto/list-petitions.dto';
import { UpdatePetitionDto } from '../dto/update-petition.dto';
import { UploadPetitionDocumentDto } from '../dto/upload-petition-document.dto';
import {
  PetitionDocumentEntity,
  PetitionDocumentKind,
} from '../entities/petition-document.entity';
import { PetitionEntity, PetitionStatus } from '../entities/petition.entity';

const PETITIONS_UPLOAD_ROOT = path.resolve(process.cwd(), 'uploads', 'petitions');
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

const ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.doc', '.docx'];
const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export interface PetitionsStatsSummary {
  totalPetitions: number;
  activePetitions: number;
  draftPetitions: number;
  lettersUploaded: number;
  departmentReplies: number;
}

export interface PetitionWithMetrics extends PetitionEntity {
  letters_count: number;
  replies_count: number;
  total_pages: number;
}

export interface PetitionsListResponse {
  items: PetitionWithMetrics[];
  stats: PetitionsStatsSummary;
  categories: string[];
  totalCount: number;
  page: number;
  limit: number;
}

@Injectable()
export class PetitionsService {
  constructor(
    @InjectRepository(PetitionEntity)
    private readonly petitionRepo: Repository<PetitionEntity>,
    @InjectRepository(PetitionDocumentEntity)
    private readonly docRepo: Repository<PetitionDocumentEntity>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  private slugify(text: string): string {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 120);
  }

  async generateNextReferenceNumber(): Promise<string> {
    const now = new Date();
    const mon = MONTHS[now.getMonth()];
    const year = now.getFullYear();

    const rows = await this.petitionRepo.find({
      select: ['reference_number'],
      withDeleted: true,
    });

    let maxSeq = 470;
    for (const row of rows) {
      const match = /^(\d+)-HRSJM-/i.exec(row.reference_number || '');
      if (match) {
        const n = parseInt(match[1], 10);
        if (!isNaN(n) && n > maxSeq) maxSeq = n;
      }
    }

    return `${maxSeq + 1}-HRSJM-${mon}-${year}`;
  }

  private async ensureUniqueReference(referenceNumber: string, excludeId?: string): Promise<void> {
    const existing = await this.petitionRepo.findOne({
      where: { reference_number: referenceNumber, deleted_at: IsNull() },
    });
    if (existing && existing.id !== excludeId) {
      throw new ConflictException({
        message: `Petition reference number "${referenceNumber}" already exists`,
        code: 'DUPLICATE_REFERENCE_NUMBER',
        details: { reference_number: referenceNumber },
      });
    }
  }

  private async buildUniqueSlug(title: string, referenceNumber: string, excludeId?: string): Promise<string> {
    const base = this.slugify(title) || this.slugify(referenceNumber) || 'petition';
    const candidate = `${base}-${this.slugify(referenceNumber)}`.slice(0, 280);
    const existing = await this.petitionRepo.findOne({
      where: { slug: candidate, deleted_at: IsNull() },
    });
    if (!existing || existing.id === excludeId) {
      return candidate;
    }
    return `${candidate}-${Date.now().toString(36)}`;
  }

  private enrichPetition(petition: PetitionEntity): PetitionWithMetrics {
    const docs = (petition.documents || []).filter((d) => !d.deleted_at);
    const letterDocs = docs.filter(
      (d) =>
        d.document_kind === PetitionDocumentKind.OFFICIAL_LETTER ||
        d.document_kind === PetitionDocumentKind.SUBMITTED_PETITION ||
        d.document_kind === PetitionDocumentKind.SUPPORTING_DOC,
    );
    const replyDocs = docs.filter(
      (d) => d.document_kind === PetitionDocumentKind.DEPARTMENT_REPLY,
    );

    const docPages = letterDocs.reduce((sum, d) => sum + (Number(d.page_count) || 1), 0);
    const totalPages = Math.max(Number(petition.pages_count) || 0, docPages);

    return {
      ...petition,
      documents: docs,
      letters_count: letterDocs.length,
      replies_count: replyDocs.length,
      total_pages: totalPages,
    };
  }

  async getAdminStats(): Promise<PetitionsStatsSummary> {
    const [totalPetitions, activePetitions, draftPetitions, lettersUploaded, departmentReplies] =
      await Promise.all([
        this.petitionRepo.count({ where: { deleted_at: IsNull() } }),
        this.petitionRepo.count({
          where: { status: PetitionStatus.PUBLISHED, deleted_at: IsNull() },
        }),
        this.petitionRepo.count({
          where: { status: PetitionStatus.DRAFT, deleted_at: IsNull() },
        }),
        this.docRepo
          .createQueryBuilder('d')
          .innerJoin('d.petition', 'p', 'p.deleted_at IS NULL')
          .where('d.deleted_at IS NULL')
          .andWhere('d.document_kind IN (:...kinds)', {
            kinds: [
              PetitionDocumentKind.OFFICIAL_LETTER,
              PetitionDocumentKind.SUBMITTED_PETITION,
              PetitionDocumentKind.SUPPORTING_DOC,
            ],
          })
          .getCount(),
        this.docRepo
          .createQueryBuilder('d')
          .innerJoin('d.petition', 'p', 'p.deleted_at IS NULL')
          .where('d.deleted_at IS NULL')
          .andWhere('d.document_kind = :kind', {
            kind: PetitionDocumentKind.DEPARTMENT_REPLY,
          })
          .getCount(),
      ]);

    return {
      totalPetitions,
      activePetitions,
      draftPetitions,
      lettersUploaded,
      departmentReplies,
    };
  }

  async findAllAdmin(dto: ListPetitionsDto): Promise<PetitionsListResponse> {
    return this.queryPetitions(dto, false);
  }

  async findAllPublic(dto: ListPetitionsDto): Promise<PetitionsListResponse> {
    return this.queryPetitions({ ...dto, status: PetitionStatus.PUBLISHED }, true);
  }

  private async queryPetitions(
    dto: ListPetitionsDto,
    publicOnly: boolean,
  ): Promise<PetitionsListResponse> {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;
    const skip = (page - 1) * limit;

    const qb = this.petitionRepo
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.documents', 'd', 'd.deleted_at IS NULL')
      .where('p.deleted_at IS NULL');

    if (publicOnly) {
      qb.andWhere('p.status = :pubStatus', { pubStatus: PetitionStatus.PUBLISHED });
    } else if (dto.status && dto.status !== 'ALL') {
      qb.andWhere('p.status = :status', { status: dto.status });
    }

    if (dto.category && dto.category !== 'ALL' && dto.category !== 'All Categories') {
      qb.andWhere('LOWER(p.category) = LOWER(:category)', { category: dto.category.trim() });
    }

    if (dto.search && dto.search.trim()) {
      const s = `%${dto.search.trim().toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(p.title) LIKE :s OR LOWER(p.description) LIKE :s OR LOWER(p.reference_number) LIKE :s OR LOWER(p.category) LIKE :s)',
        { s },
      );
    }

    const sortDir = dto.sort === 'oldest' ? 'ASC' : 'DESC';
    qb.orderBy('p.created_at', sortDir);
    qb.skip(skip).take(limit);

    const [rows, totalCount] = await qb.getManyAndCount();

    const items = rows.map((p) => {
      const enriched = this.enrichPetition(p);
      if (publicOnly) {
        enriched.documents = (enriched.documents || []).filter((doc) => doc.is_public);
        enriched.replies_count = enriched.documents.filter(
          (doc) => doc.document_kind === PetitionDocumentKind.DEPARTMENT_REPLY,
        ).length;
      }
      return enriched;
    });

    const catQb = this.petitionRepo
      .createQueryBuilder('p')
      .select('DISTINCT p.category', 'category')
      .where('p.deleted_at IS NULL');
    if (publicOnly) {
      catQb.andWhere('p.status = :pubStatus', { pubStatus: PetitionStatus.PUBLISHED });
    }
    const catRows = await catQb.getRawMany<{ category: string }>();
    const categories = catRows.map((c) => c.category).filter(Boolean).sort();

    const stats = publicOnly
      ? {
          totalPetitions: totalCount,
          activePetitions: totalCount,
          draftPetitions: 0,
          lettersUploaded: items.reduce((s, i) => s + i.letters_count, 0),
          departmentReplies: items.reduce((s, i) => s + i.replies_count, 0),
        }
      : await this.getAdminStats();

    return {
      items,
      stats,
      categories,
      totalCount,
      page,
      limit,
    };
  }

  async findOneAdmin(id: string): Promise<PetitionWithMetrics> {
    const petition = await this.petitionRepo.findOne({
      where: { id, deleted_at: IsNull() },
      relations: { documents: true },
    });
    if (!petition) {
      throw new NotFoundException(`Petition "${id}" not found`);
    }
    return this.enrichPetition(petition);
  }

  async findOnePublic(idOrSlug: string): Promise<PetitionWithMetrics> {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);

    const petition = await this.petitionRepo.findOne({
      where: isUuid
        ? { id: idOrSlug, status: PetitionStatus.PUBLISHED, deleted_at: IsNull() }
        : { slug: idOrSlug, status: PetitionStatus.PUBLISHED, deleted_at: IsNull() },
      relations: { documents: true },
    });

    if (!petition) {
      throw new NotFoundException(`Published petition "${idOrSlug}" not found`);
    }

    const enriched = this.enrichPetition(petition);
    enriched.documents = (enriched.documents || []).filter((d) => d.is_public);
    enriched.replies_count = enriched.documents.filter(
      (d) => d.document_kind === PetitionDocumentKind.DEPARTMENT_REPLY,
    ).length;
    return enriched;
  }

  async create(dto: CreatePetitionDto, actingUserId: string): Promise<PetitionWithMetrics> {
    const refNumber =
      dto.reference_number && dto.reference_number.trim()
        ? dto.reference_number.trim().toUpperCase()
        : await this.generateNextReferenceNumber();

    await this.ensureUniqueReference(refNumber);
    const slug = await this.buildUniqueSlug(dto.title, refNumber);
    const status = dto.status ?? PetitionStatus.DRAFT;

    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(PetitionEntity);
      const entity = repo.create({
        title: dto.title.trim(),
        slug,
        reference_number: refNumber,
        category: dto.category.trim(),
        incident_date: dto.incident_date?.trim() || null,
        description: dto.description.trim(),
        content: dto.content?.trim() || null,
        featured_image_url: dto.featured_image_url?.trim() || null,
        petition_pdf_url: dto.petition_pdf_url?.trim() || null,
        status,
        published_at: status === PetitionStatus.PUBLISHED ? new Date() : null,
        pages_count: dto.pages_count ?? 0,
        created_by: actingUserId,
        updated_by: actingUserId,
      });
      return repo.save(entity);
    });

    await this.audit.record({
      event: 'PETITION_CREATED',
      actorId: actingUserId,
      entityType: 'PETITION',
      entityId: saved.id,
      metadata: { reference_number: saved.reference_number, status: saved.status },
    });

    return this.findOneAdmin(saved.id);
  }

  async update(
    id: string,
    dto: UpdatePetitionDto,
    actingUserId: string,
  ): Promise<PetitionWithMetrics> {
    const existing = await this.petitionRepo.findOne({
      where: { id, deleted_at: IsNull() },
    });
    if (!existing) {
      throw new NotFoundException(`Petition "${id}" not found`);
    }

    if (dto.reference_number && dto.reference_number.trim()) {
      const normalizedRef = dto.reference_number.trim().toUpperCase();
      await this.ensureUniqueReference(normalizedRef, id);
      existing.reference_number = normalizedRef;
    }

    if (dto.title !== undefined) {
      existing.title = dto.title.trim();
      existing.slug = await this.buildUniqueSlug(existing.title, existing.reference_number, id);
    }
    if (dto.category !== undefined) existing.category = dto.category.trim();
    if (dto.incident_date !== undefined) {
      existing.incident_date = dto.incident_date?.trim() || null;
    }
    if (dto.description !== undefined) existing.description = dto.description.trim();
    if (dto.content !== undefined) existing.content = dto.content?.trim() || null;
    if (dto.featured_image_url !== undefined) {
      existing.featured_image_url = dto.featured_image_url?.trim() || null;
    }
    if (dto.petition_pdf_url !== undefined) {
      existing.petition_pdf_url = dto.petition_pdf_url?.trim() || null;
    }
    if (dto.pages_count !== undefined) existing.pages_count = dto.pages_count;
    if (dto.status !== undefined) {
      existing.status = dto.status;
      if (dto.status === PetitionStatus.PUBLISHED && !existing.published_at) {
        existing.published_at = new Date();
      }
    }
    existing.updated_by = actingUserId;

    await this.petitionRepo.save(existing);

    await this.audit.record({
      event: 'PETITION_UPDATED',
      actorId: actingUserId,
      entityType: 'PETITION',
      entityId: existing.id,
      metadata: { status: existing.status },
    });

    return this.findOneAdmin(id);
  }

  async updateStatus(
    id: string,
    status: PetitionStatus,
    actingUserId: string,
  ): Promise<PetitionWithMetrics> {
    return this.update(id, { status }, actingUserId);
  }

  async remove(id: string, actingUserId: string): Promise<{ deleted: boolean }> {
    const existing = await this.petitionRepo.findOne({
      where: { id, deleted_at: IsNull() },
    });
    if (!existing) {
      throw new NotFoundException(`Petition "${id}" not found`);
    }

    existing.deleted_at = new Date();
    existing.deleted_by = actingUserId;
    await this.petitionRepo.save(existing);

    await this.audit.record({
      event: 'PETITION_DELETED',
      actorId: actingUserId,
      entityType: 'PETITION',
      entityId: id,
    });

    return { deleted: true };
  }

  private countPdfPages(buffer: Buffer): number {
    try {
      const content = buffer.toString('latin1');
      const pageMatches = content.match(/\/Type\s*\/Page\b(?!s)/g);
      if (pageMatches && pageMatches.length > 0) {
        return pageMatches.length;
      }
      const countMatches = [...content.matchAll(/\/Count\s+(\d+)/g)];
      if (countMatches.length > 0) {
        const counts = countMatches.map((m) => parseInt(m[1], 10)).filter((n) => !isNaN(n) && n > 0);
        if (counts.length > 0) return Math.max(...counts);
      }
    } catch {
      // Fallback to client-provided page count
    }
    return 0;
  }

  private validateUploadedFile(file: Express.Multer.File | undefined): string {
    if (!file) {
      throw new BadRequestException({
        message: 'File is required',
        code: 'FILE_REQUIRED',
      });
    }
    if (file.size > MAX_FILE_SIZE) {
      throw new BadRequestException({
        message: 'File is too large. Maximum size is 10 MB',
        code: 'FILE_TOO_LARGE',
      });
    }
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      throw new BadRequestException({
        message: `File extension not allowed: ${ext || '(none)'}`,
        code: 'INVALID_FILE_EXTENSION',
      });
    }
    if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      throw new BadRequestException({
        message: `MIME type not allowed: ${file.mimetype}`,
        code: 'INVALID_MIME_TYPE',
      });
    }
    return ext;
  }

  async uploadDocument(
    petitionId: string,
    file: Express.Multer.File | undefined,
    dto: UploadPetitionDocumentDto,
    actingUserId: string,
  ): Promise<PetitionDocumentEntity> {
    const petition = await this.petitionRepo.findOne({
      where: { id: petitionId, deleted_at: IsNull() },
    });
    if (!petition) {
      throw new NotFoundException(`Petition "${petitionId}" not found`);
    }

    const ext = this.validateUploadedFile(file);
    const safeFileName = `${randomUUID()}${ext}`;
    const targetDir = path.join(PETITIONS_UPLOAD_ROOT, petitionId);
    await mkdir(targetDir, { recursive: true });
    const absolutePath = path.join(targetDir, safeFileName);
    await writeFile(absolutePath, file!.buffer);

    const storagePath = path
      .join('uploads', 'petitions', petitionId, safeFileName)
      .replace(/\\/g, '/');

    const kind = dto.document_kind ?? PetitionDocumentKind.OFFICIAL_LETTER;
    if (kind === PetitionDocumentKind.RELATED_IMAGE) {
      if (!file!.mimetype.startsWith('image/')) {
        throw new BadRequestException({
          message: 'Related images must be JPG, JPEG, PNG, or WEBP image files.',
          code: 'INVALID_RELATED_IMAGE_TYPE',
        });
      }
      const existingRelatedCount = await this.docRepo.count({
        where: {
          petition_id: petitionId,
          document_kind: PetitionDocumentKind.RELATED_IMAGE,
          deleted_at: IsNull(),
        },
      });
      if (existingRelatedCount >= 3) {
        throw new BadRequestException({
          message: 'A maximum of 3 related images can be attached to a petition.',
          code: 'MAX_RELATED_IMAGES_REACHED',
        });
      }
    }
    const detectedPages =
      file!.mimetype === 'application/pdf' ? this.countPdfPages(file!.buffer) : 0;
    const resolvedPageCount =
      detectedPages > 0 ? detectedPages : (dto.page_count ?? 1);

    const savedDoc = await this.dataSource.transaction(async (manager) => {
      const docRepo = manager.getRepository(PetitionDocumentEntity);
      const pRepo = manager.getRepository(PetitionEntity);

      const doc = docRepo.create({
        petition_id: petitionId,
        document_kind: kind,
        title: dto.title?.trim() || file!.originalname,
        file_name: safeFileName,
        original_file_name: file!.originalname,
        mime_type: file!.mimetype,
        file_size: file!.size,
        storage_path: storagePath,
        page_count: resolvedPageCount,
        is_public: dto.is_public ?? true,
        reply_authority: dto.reply_authority?.trim() || null,
        reply_reference: dto.reply_reference?.trim() || null,
        reply_date: dto.reply_date ? new Date(dto.reply_date) : null,
        notes: dto.notes?.trim() || null,
        created_by: actingUserId,
        updated_by: actingUserId,
      });
      const persisted = await docRepo.save(doc);

      if (kind === PetitionDocumentKind.FEATURED_IMAGE) {
        petition.featured_image_url = `/${storagePath}`;
        petition.updated_by = actingUserId;
        await pRepo.save(petition);
      } else if (kind === PetitionDocumentKind.SUBMITTED_PETITION) {
        petition.petition_pdf_url = `/api/v1/petitions/documents/${persisted.id}/download`;
        petition.pages_count = resolvedPageCount;
        petition.updated_by = actingUserId;
        await pRepo.save(petition);
      } else if (kind === PetitionDocumentKind.OFFICIAL_LETTER) {
        if (!petition.petition_pdf_url) {
          petition.petition_pdf_url = `/api/v1/petitions/documents/${persisted.id}/download`;
        }
        petition.pages_count = resolvedPageCount;
        petition.updated_by = actingUserId;
        await pRepo.save(petition);
      }

      return persisted;
    });

    await this.audit.record({
      event: 'PETITION_DOCUMENT_UPLOADED',
      actorId: actingUserId,
      entityType: 'PETITION_DOCUMENT',
      entityId: savedDoc.id,
      metadata: { petitionId, kind, fileName: savedDoc.original_file_name },
    });

    return savedDoc;
  }

  async replaceDocument(
    petitionId: string,
    docId: string,
    file: Express.Multer.File | undefined,
    dto: UploadPetitionDocumentDto,
    actingUserId: string,
  ): Promise<PetitionDocumentEntity> {
    const existing = await this.docRepo.findOne({
      where: { id: docId, petition_id: petitionId, deleted_at: IsNull() },
    });
    if (!existing) {
      throw new NotFoundException(`Petition document "${docId}" not found`);
    }

    const ext = this.validateUploadedFile(file);
    const safeFileName = `${randomUUID()}${ext}`;
    const targetDir = path.join(PETITIONS_UPLOAD_ROOT, petitionId);
    await mkdir(targetDir, { recursive: true });
    const absolutePath = path.join(targetDir, safeFileName);
    await writeFile(absolutePath, file!.buffer);

    const oldAbsolutePath = path.resolve(process.cwd(), existing.storage_path);
    const newStoragePath = path
      .join('uploads', 'petitions', petitionId, safeFileName)
      .replace(/\\/g, '/');

    existing.file_name = safeFileName;
    existing.original_file_name = file!.originalname;
    existing.mime_type = file!.mimetype;
    existing.file_size = file!.size;
    existing.storage_path = newStoragePath;
    if (dto.title !== undefined) existing.title = dto.title.trim();
    if (dto.document_kind !== undefined) existing.document_kind = dto.document_kind;
    if (dto.page_count !== undefined) existing.page_count = dto.page_count;
    if (dto.is_public !== undefined) existing.is_public = dto.is_public;
    if (dto.reply_authority !== undefined) existing.reply_authority = dto.reply_authority || null;
    if (dto.reply_reference !== undefined) existing.reply_reference = dto.reply_reference || null;
    if (dto.reply_date !== undefined) {
      existing.reply_date = dto.reply_date ? new Date(dto.reply_date) : null;
    }
    if (dto.notes !== undefined) existing.notes = dto.notes || null;
    existing.updated_by = actingUserId;

    const saved = await this.docRepo.save(existing);

    if (oldAbsolutePath.startsWith(PETITIONS_UPLOAD_ROOT)) {
      await unlink(oldAbsolutePath).catch(() => undefined);
    }

    return saved;
  }

  async deleteDocument(
    petitionId: string,
    docId: string,
    actingUserId: string,
  ): Promise<{ deleted: boolean }> {
    const existing = await this.docRepo.findOne({
      where: { id: docId, petition_id: petitionId, deleted_at: IsNull() },
    });
    if (!existing) {
      throw new NotFoundException(`Petition document "${docId}" not found`);
    }

    existing.deleted_at = new Date();
    existing.deleted_by = actingUserId;
    await this.docRepo.save(existing);

    await this.audit.record({
      event: 'PETITION_DOCUMENT_DELETED',
      actorId: actingUserId,
      entityType: 'PETITION_DOCUMENT',
      entityId: docId,
      metadata: { petitionId },
    });

    return { deleted: true };
  }

  async getDocumentForDownload(
    docId: string,
    isAdmin: boolean,
  ): Promise<PetitionDocumentEntity> {
    const doc = await this.docRepo.findOne({
      where: { id: docId, deleted_at: IsNull() },
      relations: { petition: true },
    });
    if (!doc || !doc.petition || doc.petition.deleted_at) {
      throw new NotFoundException(`Petition document "${docId}" not found`);
    }

    if (!isAdmin) {
      if (doc.petition.status !== PetitionStatus.PUBLISHED || !doc.is_public) {
        throw new ForbiddenException({
          message: 'You are not authorized to access this document',
          code: 'DOCUMENT_ACCESS_DENIED',
        });
      }
    }

    return doc;
  }

  async incrementViews(idOrSlug: string): Promise<{ views_count: number }> {
    const petition = await this.findOnePublic(idOrSlug);
    await this.petitionRepo.increment({ id: petition.id }, 'views_count', 1);
    return { views_count: (petition.views_count || 0) + 1 };
  }

  async incrementShares(idOrSlug: string): Promise<{ shares_count: number }> {
    const petition = await this.findOnePublic(idOrSlug);
    await this.petitionRepo.increment({ id: petition.id }, 'shares_count', 1);
    return { shares_count: (petition.shares_count || 0) + 1 };
  }
}
