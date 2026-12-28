import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { PetitionsService } from '../services/petitions.service';
import { CreatePetitionDto } from '../dto/create-petition.dto';
import { UpdatePetitionDto } from '../dto/update-petition.dto';
import { ListPetitionsDto } from '../dto/list-petitions.dto';

@ApiTags('petitions')
@Controller('petitions')
export class PetitionsController {
  constructor(private readonly petitionsService: PetitionsService) {}

  @Get()
  @ApiOperation({ summary: 'List all petitions with filters and summary stats' })
  findAll(@Query() query: ListPetitionsDto) {
    return this.petitionsService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get single petition by ID' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.petitionsService.findOne(id);
  }

  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Create a new petition' })
  create(
    @Body() dto: CreatePetitionDto,
    @AuthenticatedUser() user: { sub: string },
  ) {
    return this.petitionsService.create(dto, user?.sub);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Update an existing petition' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePetitionDto,
    @AuthenticatedUser() user: { sub: string },
  ) {
    return this.petitionsService.update(id, dto, user?.sub);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Delete a petition' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @AuthenticatedUser() user: { sub: string },
  ) {
    return this.petitionsService.remove(id, user?.sub);
  }

  @Post(':id/sign')
  @ApiOperation({ summary: 'Sign a petition (increment signature count)' })
  sign(@Param('id', ParseUUIDPipe) id: string) {
    return this.petitionsService.sign(id);
  }
}
