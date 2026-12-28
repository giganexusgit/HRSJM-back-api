import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import * as path from 'path';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedRequest, JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { PermissionsGuard, RequirePermissions } from '../../common/guards/permissions.guard';
import { CreatePetitionDto } from './dto/create-petition.dto';
import { ListPetitionsDto } from './dto/list-petitions.dto';
import { UpdatePetitionStatusDto } from './dto/update-petition-status.dto';
import { UpdatePetitionDto } from './dto/update-petition.dto';
import { UploadPetitionDocumentDto } from './dto/upload-petition-document.dto';
import { PetitionsService } from './services/petitions.service';

@ApiTags('petitions')
@Controller('petitions')
export class PetitionsController {
  constructor(private readonly petitionsService: PetitionsService) {}

  // ==================== PUBLIC ENDPOINTS ====================

  @Get('public')
  @ApiOperation({ summary: 'List published petitions for public website' })
  findAllPublic(@Query() query: ListPetitionsDto) {
    return this.petitionsService.findAllPublic(query);
  }

  @Get('public/:idOrSlug')
  @ApiOperation({ summary: 'Get a single published petition by ID or slug' })
  findOnePublic(@Param('idOrSlug') idOrSlug: string) {
    return this.petitionsService.findOnePublic(idOrSlug);
  }

  @Post('public/:idOrSlug/view')
  @ApiOperation({ summary: 'Track a view on a published petition' })
  incrementViews(@Param('idOrSlug') idOrSlug: string) {
    return this.petitionsService.incrementViews(idOrSlug);
  }

  @Post('public/:idOrSlug/share')
  @ApiOperation({ summary: 'Track a share on a published petition' })
  incrementShares(@Param('idOrSlug') idOrSlug: string) {
    return this.petitionsService.incrementShares(idOrSlug);
  }

  @Get('documents/:docId/download')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Download or view a petition document (public if authorized, or admin)' })
  async downloadDocument(
    @Param('docId', ParseUUIDPipe) docId: string,
    @Query('inline') inline: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const roles = (req.user?.roles || []).map((r) => r.toUpperCase());
    const isAdmin = roles.includes('ADMIN') || roles.includes('SUPER_ADMIN');
    const doc = await this.petitionsService.getDocumentForDownload(docId, isAdmin);

    const basePath = path.resolve(process.cwd(), 'uploads', 'petitions');
    const absolutePath = path.resolve(process.cwd(), doc.storage_path);
    if (!absolutePath.startsWith(basePath)) {
      throw new BadRequestException('Invalid document storage path');
    }

    if (inline === '1' || inline === 'true') {
      const safeName = (doc.original_file_name || 'document.pdf').replace(/["\r\n]/g, '_');
      res.setHeader('Content-Type', doc.mime_type || 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      return res.sendFile(absolutePath);
    }

    return res.download(absolutePath, doc.original_file_name);
  }

  // ==================== ADMIN ENDPOINTS ====================

  @Get('admin')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('petitions.read')
  @ApiOperation({ summary: 'List all petitions with dashboard stats for Admin Portal' })
  findAllAdmin(@Query() query: ListPetitionsDto) {
    return this.petitionsService.findAllAdmin(query);
  }

  @Get('admin/next-reference')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('petitions.read')
  @ApiOperation({ summary: 'Generate next suggested petition reference number' })
  async getNextReference() {
    const reference_number = await this.petitionsService.generateNextReferenceNumber();
    return { reference_number };
  }

  @Get('admin/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('petitions.read')
  @ApiOperation({ summary: 'Get single petition with all documents for Admin Portal' })
  findOneAdmin(@Param('id', ParseUUIDPipe) id: string) {
    return this.petitionsService.findOneAdmin(id);
  }

  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('petitions.create')
  @ApiOperation({ summary: 'Create a new petition' })
  create(
    @Body() dto: CreatePetitionDto,
    @AuthenticatedUser() user: { sub: string },
  ) {
    return this.petitionsService.create(dto, user.sub);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('petitions.manage')
  @ApiOperation({ summary: 'Update an existing petition' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePetitionDto,
    @AuthenticatedUser() user: { sub: string },
  ) {
    return this.petitionsService.update(id, dto, user.sub);
  }

  @Patch(':id/status')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('petitions.manage')
  @ApiOperation({ summary: 'Update petition publication status (DRAFT, PUBLISHED, ARCHIVED)' })
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePetitionStatusDto,
    @AuthenticatedUser() user: { sub: string },
  ) {
    return this.petitionsService.updateStatus(id, dto.status, user.sub);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('petitions.manage')
  @ApiOperation({ summary: 'Soft delete a petition' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @AuthenticatedUser() user: { sub: string },
  ) {
    return this.petitionsService.remove(id, user.sub);
  }

  @Post(':id/documents')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('petitions.create')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload an official letter, petition PDF, image, or department reply' })
  uploadDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: UploadPetitionDocumentDto,
    @AuthenticatedUser() user: { sub: string },
  ) {
    return this.petitionsService.uploadDocument(id, file, dto, user.sub);
  }

  @Put(':id/documents/:docId')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('petitions.manage')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Replace an existing petition document' })
  replaceDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('docId', ParseUUIDPipe) docId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: UploadPetitionDocumentDto,
    @AuthenticatedUser() user: { sub: string },
  ) {
    return this.petitionsService.replaceDocument(id, docId, file, dto, user.sub);
  }

  @Delete(':id/documents/:docId')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('petitions.manage')
  @ApiOperation({ summary: 'Delete a petition document' })
  deleteDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('docId', ParseUUIDPipe) docId: string,
    @AuthenticatedUser() user: { sub: string },
  ) {
    return this.petitionsService.deleteDocument(id, docId, user.sub);
  }
}
