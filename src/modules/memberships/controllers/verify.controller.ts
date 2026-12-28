import { Controller, Get, Header, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { MembershipsService } from '../services/memberships.service';

@ApiTags('verify')
@Controller('verify')
export class VerifyController {
  constructor(private readonly membershipsService: MembershipsService) {}

  @Get('manual/:membershipId')
  @Header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate')
  @ApiOperation({ summary: 'Public manual fallback verification by membership ID' })
  verifyByManualId(@Param('membershipId') membershipId: string) {
    return this.membershipsService.verifyPublicByTokenOrId(membershipId, true);
  }

  @Get(':token')
  @Header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate')
  @ApiOperation({ summary: 'Public QR token verification (no login required, minimal fields)' })
  verifyByToken(@Param('token') token: string) {
    return this.membershipsService.verifyPublicByTokenOrId(token, false);
  }
}
