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
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedRequest,
  JwtAuthGuard,
} from '../../../common/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { SuccessStoriesService } from '../services/success-stories.service';
import { CreateSuccessStoryDto } from '../dto/create-success-story.dto';
import { UpdateSuccessStoryDto } from '../dto/update-success-story.dto';
import { ListSuccessStoriesDto } from '../dto/list-success-stories.dto';

function assertAdmin(req: AuthenticatedRequest): void {
  const isAdmin = req.user?.roles?.includes('ADMIN') ?? false;
  if (!isAdmin) {
    throw new ForbiddenException(
      'Admin access is required to manage success stories.',
    );
  }
}

@ApiTags('success-stories')
@Controller('success-stories')
export class SuccessStoriesController {
  constructor(private readonly successStoriesService: SuccessStoriesService) {}

  @Get('public')
  @ApiOperation({ summary: 'List published success stories (public)' })
  findPublic() {
    return this.successStoriesService.findPublic();
  }

  @Get('public/:id')
  @ApiOperation({ summary: 'Get single published success story (public)' })
  findPublicOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.successStoriesService.findPublicOne(id);
  }

  @Get()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'List all success stories with stats (admin)' })
  findAll(
    @Query() query: ListSuccessStoriesDto,
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.successStoriesService.findAll(query);
  }

  @Get(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get single success story by ID (admin)' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.successStoriesService.findOne(id);
  }

  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Create a new success story (admin)' })
  create(
    @Body() dto: CreateSuccessStoryDto,
    @AuthenticatedUser() user: { sub: string },
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.successStoriesService.create(dto, user?.sub);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Update an existing success story (admin)' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSuccessStoryDto,
    @AuthenticatedUser() user: { sub: string },
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.successStoriesService.update(id, dto, user?.sub);
  }

  @Patch(':id/publish')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Publish a success story (admin)' })
  publish(
    @Param('id', ParseUUIDPipe) id: string,
    @AuthenticatedUser() user: { sub: string },
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.successStoriesService.publish(id, user?.sub);
  }

  @Patch(':id/unpublish')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Unpublish a success story to draft (admin)' })
  unpublish(
    @Param('id', ParseUUIDPipe) id: string,
    @AuthenticatedUser() user: { sub: string },
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.successStoriesService.unpublish(id, user?.sub);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Soft-delete a success story (admin)' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @AuthenticatedUser() user: { sub: string },
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.successStoriesService.remove(id, user?.sub);
  }
}
