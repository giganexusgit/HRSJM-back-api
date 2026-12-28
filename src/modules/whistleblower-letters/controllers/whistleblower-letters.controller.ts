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
import { WhistleblowerLettersService } from '../services/whistleblower-letters.service';
import { CreateWhistleblowerLetterDto } from '../dto/create-whistleblower-letter.dto';
import { UpdateWhistleblowerLetterDto } from '../dto/update-whistleblower-letter.dto';
import { ListWhistleblowerLettersDto } from '../dto/list-whistleblower-letters.dto';

function assertAdmin(req: AuthenticatedRequest): void {
  const isAdmin = req.user?.roles?.includes('ADMIN') ?? false;
  if (!isAdmin) {
    throw new ForbiddenException(
      'Admin access is required to manage whistleblower letters.',
    );
  }
}

@ApiTags('whistleblower-letters')
@Controller('whistleblower-letters')
export class WhistleblowerLettersController {
  constructor(private readonly service: WhistleblowerLettersService) {}

  @Get('public')
  @ApiOperation({ summary: 'List published whistleblower letters (public)' })
  findPublic(@Query('search') search?: string) {
    return this.service.findPublic(search);
  }

  @Get('public/:idOrSlug')
  @ApiOperation({ summary: 'Get single published whistleblower letter (public)' })
  findPublicOne(@Param('idOrSlug') idOrSlug: string) {
    return this.service.findPublicOne(idOrSlug);
  }

  @Get()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'List all whistleblower letters (admin)' })
  findAll(
    @Query() query: ListWhistleblowerLettersDto,
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.service.findAll(query);
  }

  @Get(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get single whistleblower letter (admin)' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.service.findOne(id);
  }

  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Create a whistleblower letter (admin)' })
  create(
    @Body() dto: CreateWhistleblowerLetterDto,
    @AuthenticatedUser() user: { sub: string },
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.service.create(dto, user?.sub);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Update a whistleblower letter (admin)' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWhistleblowerLetterDto,
    @AuthenticatedUser() user: { sub: string },
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.service.update(id, dto, user?.sub);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Delete a whistleblower letter (admin)' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @AuthenticatedUser() user: { sub: string },
    @Req() req: AuthenticatedRequest,
  ) {
    assertAdmin(req);
    return this.service.remove(id, user?.sub);
  }
}
