import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { CommentsService } from './comments.service';
import { CommentModuleType, CommentStatus } from '../entities/comment.entity';

describe('CommentsService', () => {
  let service: CommentsService;
  let commentsRepo: Record<string, jest.Mock>;
  let settingsRepo: Record<string, jest.Mock>;
  let dataSource: Record<string, jest.Mock>;

  beforeEach(() => {
    commentsRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => ({ id: 'c-1', created_at: new Date(), ...x })),
      softDelete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    settingsRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => ({ id: 's-1', ...x })),
    };

    dataSource = {
      query: jest.fn().mockResolvedValue([]),
    };

    service = new CommentsService(
      commentsRepo as never,
      settingsRepo as never,
      dataSource as never,
    );
  });

  it('defaults comments_enabled to false when no explicit setting exists', async () => {
    const res = await service.getPublicPostComments(CommentModuleType.KNOW_YOUR_RIGHTS, 'womens-rights');
    expect(res.comments_enabled).toBe(false);
    expect(res.comments).toEqual([]);
  });

  it('returns only approved comments without exposing visitor_email when enabled', async () => {
    settingsRepo.findOne.mockResolvedValue({ comments_enabled: true });
    commentsRepo.find.mockResolvedValue([
      {
        id: 'c-1',
        visitor_name: 'Asha',
        content: 'Very informative!',
        created_at: new Date('2026-12-20T10:00:00Z'),
      },
    ]);

    const res = await service.getPublicPostComments(CommentModuleType.EVENT, 'event-1');
    expect(res.comments_enabled).toBe(true);
    expect(res.comments).toHaveLength(1);
    expect(res.comments[0]).not.toHaveProperty('visitor_email');
  });

  it('blocks comment submission when comments are disabled for the post', async () => {
    settingsRepo.findOne.mockResolvedValue({ comments_enabled: false });

    await expect(
      service.submitComment({
        module_type: CommentModuleType.NEWS_BLOG,
        post_id: 'news-1',
        visitor_name: 'Rohan',
        visitor_email: 'rohan@example.com',
        content: 'Hello world',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects honeypot spam submissions', async () => {
    await expect(
      service.submitComment({
        module_type: CommentModuleType.EVENT,
        post_id: 'event-1',
        visitor_name: 'Bot',
        visitor_email: 'bot@spam.com',
        content: 'Buy now',
        website: 'http://spam.example',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('saves valid comment with PENDING status when enabled', async () => {
    settingsRepo.findOne.mockResolvedValue({ comments_enabled: true });

    const res = await service.submitComment({
      module_type: CommentModuleType.WHAT_HRSJM_DOES,
      post_id: 'what-hrsjm-does',
      post_title: 'What HRSJM Does',
      visitor_name: 'Priya Sharma',
      visitor_email: 'priya@example.com',
      content: 'Great legal aid work across districts.',
    });

    expect(res.status).toBe(CommentStatus.PENDING);
    expect(commentsRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        module_type: CommentModuleType.WHAT_HRSJM_DOES,
        post_id: 'what-hrsjm-does',
        status: CommentStatus.PENDING,
      }),
    );
  });

  it('approves, rejects, and soft-deletes comments', async () => {
    commentsRepo.findOne.mockResolvedValue({ id: 'c-1', status: CommentStatus.PENDING });
    const approved = await service.updateCommentStatus('c-1', CommentStatus.APPROVED, 'admin-1');
    expect(approved.status).toBe(CommentStatus.APPROVED);

    const rejected = await service.updateCommentStatus('c-1', CommentStatus.REJECTED, 'admin-1');
    expect(rejected.status).toBe(CommentStatus.REJECTED);

    const deleted = await service.deleteComment('c-1');
    expect(deleted.deleted).toBe(true);
    expect(commentsRepo.softDelete).toHaveBeenCalledWith('c-1');
  });

  it('toggles comments_enabled without deleting existing comments', async () => {
    settingsRepo.findOne.mockResolvedValue({
      id: 's-1',
      module_type: CommentModuleType.EVENT,
      post_id: 'event-1',
      comments_enabled: true,
    });

    const updated = await service.upsertPostCommentSetting({
      module_type: CommentModuleType.EVENT,
      post_id: 'event-1',
      comments_enabled: false,
    });

    expect(updated.comments_enabled).toBe(false);
    expect(commentsRepo.softDelete).not.toHaveBeenCalled();
  });
});
