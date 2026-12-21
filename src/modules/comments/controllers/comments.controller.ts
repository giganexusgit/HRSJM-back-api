import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AuthenticatedRequest,
  JwtAuthGuard,
} from '../../../common/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { CommentsService } from '../services/comments.service';
import { CommentModuleType, CommentStatus } from '../entities/comment.entity';
import { CreateCommentDto } from '../dto/create-comment.dto';
import { UpdateCommentStatusDto } from '../dto/update-comment-status.dto';
import { UpdateCommentSettingDto } from '../dto/update-comment-setting.dto';

function assertAdmin(req: AuthenticatedRequest): void {
  const isAdmin = req.user?.roles?.includes('ADMIN') ?? false;
  if (!isAdmin) {
    throw new ForbiddenException('Admin access is required to manage comments.');
  }
}

@ApiTags('comments')
@Controller()
export class CommentsController {
  constructor(private readonly commentsService: CommentsService) {}

  @Get('comments/post')
  @ApiOperation({ summary: 'Get approved comments and enabled status for a post (public)' })
  getPostComments(
    @Query('module') moduleType: CommentModuleType,
    @Query('post_id') postId: string,
  ) {
    return this.commentsService.getPublicPostComments(moduleType, postId);
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('comments')
  @ApiOperation({ summary: 'Submit a new comment for moderation (public, rate-limited)' })
  submitComment(@Body() dto: CreateCommentDto, @Req() req: any) {
    const ip =
      (req.headers?.['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.ip ||
      undefined;
    return this.commentsService.submitComment(dto, ip);
  }

  @Get('admin/comments')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'List all comments for moderation (admin)' })
  listAdminComments(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: CommentStatus,
    @Query('module') moduleType?: CommentModuleType,
    @Query('search') search?: string,
  ) {
    assertAdmin(req);
    return this.commentsService.listAdminComments({
      status,
      module_type: moduleType,
      search,
    });
  }

  @Patch('admin/comments/:id/status')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Approve or reject a comment (admin)' })
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCommentStatusDto,
    @AuthenticatedUser() user: { sub: string },
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.commentsService.updateCommentStatus(id, dto.status, user.sub);
  }

  @Delete('admin/comments/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Delete a comment (admin)' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.commentsService.deleteComment(id);
  }

  @Get('admin/comments/settings')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get comment settings for a post or list all (admin)' })
  getSettings(
    @Req() req: AuthenticatedRequest,
    @Query('module') moduleType?: CommentModuleType,
    @Query('post_id') postId?: string,
  ) {
    assertAdmin(req);
    if (moduleType && postId) {
      return this.commentsService.getPostCommentSetting(moduleType, postId);
    }
    return this.commentsService.listAdminCommentSettings(moduleType);
  }

  @Put('admin/comments/settings')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Enable or disable comments for a post (admin)' })
  upsertSetting(
    @Body() dto: UpdateCommentSettingDto,
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.commentsService.upsertPostCommentSetting(dto);
  }
}
