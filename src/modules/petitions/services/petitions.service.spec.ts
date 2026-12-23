import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../../audit/services/audit.service';
import {
  PetitionDocumentEntity,
  PetitionDocumentKind,
} from '../entities/petition-document.entity';
import { PetitionEntity, PetitionStatus } from '../entities/petition.entity';
import { PetitionsService } from './petitions.service';

describe('PetitionsService', () => {
  let service: PetitionsService;

  const mockPetitionRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    count: jest.fn(),
    save: jest.fn(),
    increment: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  const mockDocRepo = {
    findOne: jest.fn(),
    save: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  const mockDataSource = {
    transaction: jest.fn(),
  };

  const mockAuditService = {
    record: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PetitionsService,
        { provide: getRepositoryToken(PetitionEntity), useValue: mockPetitionRepo },
        { provide: getRepositoryToken(PetitionDocumentEntity), useValue: mockDocRepo },
        { provide: DataSource, useValue: mockDataSource },
        { provide: AuditService, useValue: mockAuditService },
      ],
    }).compile();

    service = module.get<PetitionsService>(PetitionsService);
  });

  it('rejects duplicate reference numbers with ConflictException', async () => {
    mockPetitionRepo.findOne.mockResolvedValue({
      id: 'existing-id',
      reference_number: '471-HRSJM-DEC-2026',
    });

    await expect(
      service.create(
        {
          title: 'Test Petition',
          reference_number: '471-HRSJM-DEC-2026',
          category: 'Tribal Rights',
          description: 'Test description',
        },
        'admin-1',
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('hides DRAFT petitions from public findOnePublic', async () => {
    mockPetitionRepo.findOne.mockResolvedValue(null);
    await expect(service.findOnePublic('draft-petition-id')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('blocks non-admin download of private or draft petition documents', async () => {
    mockDocRepo.findOne.mockResolvedValue({
      id: 'doc-1',
      is_public: false,
      petition: { id: 'p-1', status: PetitionStatus.PUBLISHED, deleted_at: null },
    });

    await expect(service.getDocumentForDownload('doc-1', false)).rejects.toThrow(
      ForbiddenException,
    );

    const adminDoc = await service.getDocumentForDownload('doc-1', true);
    expect(adminDoc.id).toBe('doc-1');
  });

  it('filters out non-public documents on public petition retrieval', async () => {
    mockPetitionRepo.findOne.mockResolvedValue({
      id: 'p-1',
      title: 'Public Petition',
      reference_number: '471-HRSJM-DEC-2026',
      category: 'Civil Rights',
      description: 'Summary',
      status: PetitionStatus.PUBLISHED,
      pages_count: 2,
      views_count: 10,
      shares_count: 5,
      documents: [
        {
          id: 'doc-pub',
          document_kind: PetitionDocumentKind.DEPARTMENT_REPLY,
          is_public: true,
          page_count: 1,
          deleted_at: null,
        },
        {
          id: 'doc-priv',
          document_kind: PetitionDocumentKind.DEPARTMENT_REPLY,
          is_public: false,
          page_count: 1,
          deleted_at: null,
        },
      ],
    });

    const result = await service.findOnePublic('p-1');
    expect(result.documents).toHaveLength(1);
    expect(result.documents?.[0].id).toBe('doc-pub');
    expect(result.replies_count).toBe(1);
  });
});
