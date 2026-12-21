import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SuccessStoriesService } from './success-stories.service';
import {
  SuccessStoryEntity,
  SuccessStoryStatus,
} from '../entities/success-story.entity';

describe('SuccessStoriesService', () => {
  let service: SuccessStoriesService;
  let mockRepo: {
    count: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let qbMock: Record<string, jest.Mock>;

  beforeEach(() => {
    qbMock = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    };

    mockRepo = {
      count: jest.fn().mockResolvedValue(0),
      findOne: jest.fn(),
      create: jest.fn((data) => ({ id: 'story-1', ...data })),
      save: jest.fn(async (entity) => entity),
      createQueryBuilder: jest.fn(() => qbMock),
    };

    service = new SuccessStoriesService(mockRepo as any);
  });

  it('rejects publishing without beneficiary consent confirmation', async () => {
    await expect(
      service.create(
        {
          story_title: 'Test Story',
          short_testimonial: 'Short quote',
          consent_confirmed: false,
          status: SuccessStoryStatus.PUBLISHED,
        },
        'admin-1',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('creates a draft without consent and publishes once consent is confirmed', async () => {
    const draft = await service.create(
      {
        beneficiary_name: 'Asha Devi',
        story_title: 'Legal Aid Support',
        short_testimonial: 'HRSJM helped me get justice.',
        consent_confirmed: false,
        status: SuccessStoryStatus.DRAFT,
      },
      'admin-1',
    );
    expect(draft.status).toBe(SuccessStoryStatus.DRAFT);

    mockRepo.findOne.mockResolvedValue({ ...draft, consent_confirmed: true });
    const published = await service.publish(draft.id, 'admin-1');
    expect(published.status).toBe(SuccessStoryStatus.PUBLISHED);
    expect(published.published_at).toBeInstanceOf(Date);
  });

  it('masks beneficiary_name in public responses when is_anonymous is true', async () => {
    const anonStory = {
      id: 'story-anon',
      beneficiary_name: 'Private Name',
      is_anonymous: true,
      story_title: 'Anonymous Victory',
      short_testimonial: 'Thank you HRSJM.',
      consent_confirmed: true,
      status: SuccessStoryStatus.PUBLISHED,
    } as SuccessStoryEntity;

    qbMock.getMany.mockResolvedValue([anonStory]);
    const res = await service.findPublic();
    expect(res.totalCount).toBe(1);
    expect(res.items[0].beneficiary_name).toBeNull();
  });

  it('unpublishes a story back to DRAFT and soft-deletes stories', async () => {
    const existing = {
      id: 'story-2',
      story_title: 'Education Support',
      status: SuccessStoryStatus.PUBLISHED,
      consent_confirmed: true,
    } as SuccessStoryEntity;

    mockRepo.findOne.mockResolvedValue(existing);
    const unpublished = await service.unpublish('story-2', 'admin-1');
    expect(unpublished.status).toBe(SuccessStoryStatus.DRAFT);

    const deleted = await service.remove('story-2', 'admin-1');
    expect(deleted).toEqual({ deleted: true, id: 'story-2' });
    expect(existing.deleted_at).toBeInstanceOf(Date);
  });

  it('throws NotFoundException when public story is not found', async () => {
    mockRepo.findOne.mockResolvedValue(null);
    await expect(service.findPublicOne('missing-id')).rejects.toThrow(
      NotFoundException,
    );
  });
});
