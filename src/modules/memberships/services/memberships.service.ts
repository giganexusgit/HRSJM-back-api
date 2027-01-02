import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, IsNull, Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { UserEntity } from '../../users/entities/user.entity';
import { UserRoleEntity } from '../../users/entities/user-role.entity';
import { RefreshTokenEntity } from '../../users/entities/refresh-token.entity';
import { PasswordResetTokenEntity } from '../../users/entities/password-reset-token.entity';
import { AdminResetPasswordDto } from '../dto/admin-reset-password.dto';
import { MembershipEntity } from '../entities/membership.entity';
import { MembershipCategoryEntity } from '../../membership-categories/entities/membership-category.entity';
import { MembershipPaymentEntity } from '../../membership-payments/entities/membership-payment.entity';
import { UsersService } from '../../users/services/users.service';
import { CreateMembershipDto } from '../dto/create-membership.dto';
import { UpdateMembershipDto } from '../dto/update-membership.dto';
import { KitFulfillmentDto } from '../dto/kit-fulfillment.dto';
import { VerifyMembershipDocumentDto } from '../dto/verify-membership-document.dto';
import { ResubmitMembershipDocumentDto } from '../dto/resubmit-membership-document.dto';
import { ListMembershipsDto } from '../dto/list-memberships.dto';
import { UpdateMembershipStatusDto } from '../dto/update-membership-status.dto';
import { CommonStatus } from '../../../common/enums/common-status.enum';
import { MembershipStatus } from '../../../common/enums/membership-status.enum';
import { PaymentStatus } from '../../../common/enums/payment-status.enum';
import { AuditService } from '../../audit/services/audit.service';
import { DocumentsService } from '../../documents/services/documents.service';
import {
  DocumentType,
  DocumentVerificationStatus,
  RelatedEntityType,
} from '../../documents/entities/document.entity';
import {
  MEMBERSHIP_POSITIONS,
  MEMBERSHIP_POSITIONS_DATA,
  isValidMembershipPosition,
  normalizeMembershipPosition,
} from '../constants/membership-positions.constant';

import {
  RenewalPaymentStatus,
  RenewalRequestEntity,
  RenewalStatus,
} from '../../renewals/entities/renewal-request.entity';
import { MembershipReferralEntity, ReferralStatus } from '../entities/membership-referral.entity';
import { ReceiptEntity } from '../../membership-payments/entities/receipt.entity';
import { addYearsSafe } from '../../renewals/services/renewal-calculation.service';
import { getReferralRewardYears, OFFICIAL_REFERRAL_TIERS } from '../utils/referral-reward.util';
import { NotificationsService } from '../../notifications/services/notifications.service';
import { MailService } from '../../mail/mail.service';
import { validateAgeEligibility } from '../../../common/utils/age.util';
import { resolveMembershipValidityDays } from '../utils/membership-validity.util';
import { AccountEntity } from '../../accounting/entities/account.entity';
import { AccountingEntryEntity } from '../../accounting/entities/accounting-entry.entity';
import { AccountingEntryLineEntity } from '../../accounting/entities/accounting-entry-line.entity';
import { AccountType, ReferenceType } from '../../accounting/enums/accounting.enums';
import { ReceiptEntryEntity } from '../../receipt-entries/entities/receipt-entry.entity';
import { ReceiptPaymentMethod, ReceiptStatus } from '../../receipt-entries/enums/receipt-entry.enums';

@Injectable()
export class MembershipsService {
  constructor(
    @InjectRepository(MembershipEntity)
    private readonly memberships: Repository<MembershipEntity>,
    @InjectRepository(MembershipReferralEntity)
    private readonly referralsRepo: Repository<MembershipReferralEntity>,
    @InjectRepository(MembershipCategoryEntity)
    private readonly categories: Repository<MembershipCategoryEntity>,
    @InjectRepository(MembershipPaymentEntity)
    private readonly payments: Repository<MembershipPaymentEntity>,
    @InjectRepository(RenewalRequestEntity)
    private readonly renewals: Repository<RenewalRequestEntity>,
    @InjectRepository(ReceiptEntity)
    private readonly receiptsRepo: Repository<ReceiptEntity>,
    private readonly audit: AuditService,
    private readonly documentsService: DocumentsService,
    private readonly usersService: UsersService,
    private readonly notifications: NotificationsService,
    private readonly mailService: MailService,
    private readonly dataSource: DataSource,
  ) { }

  async apply(
    dto: CreateMembershipDto,
    actingUserId?: string,
    isAdmin = false,
  ): Promise<MembershipEntity> {
    let category: MembershipCategoryEntity | null = null;
    if (dto.category_id) {
      category = await this.categories.findOne({
        where: { id: dto.category_id },
      });
    } else if (isAdmin) {
      category = await this.categories.findOne({
        where: { status: CommonStatus.ACTIVE },
        order: { fee: 'ASC', created_at: 'ASC' },
      });
    }

    if (!category) {
      throw new NotFoundException({
        message: 'Membership category not found',
        code: 'MEMBERSHIP_CATEGORY_NOT_FOUND',
        details: { category_id: dto.category_id },
      });
    }

    if (category.status !== CommonStatus.ACTIVE) {
      throw new BadRequestException({
        message: 'Cannot apply for an inactive membership category',
        code: 'INACTIVE_CATEGORY_SELECTION_BLOCKED',
        details: { category_id: dto.category_id, status: category.status },
      });
    }

    // 18+ Age Eligibility Enforcement for Members
    let rawDob =
      (dto.personal_details as any)?.dob ||
      (dto.personal_details as any)?.dateOfBirth ||
      (dto.personal_details as any)?.date_of_birth ||
      (dto as any).dob ||
      (dto as any).date_of_birth;

    if (!rawDob && actingUserId) {
      try {
        const actingUser = await this.usersService.findById(actingUserId);
        rawDob = actingUser?.dob;
      } catch { }
    }
    const ageCheck = validateAgeEligibility(rawDob);
    if (!ageCheck.isValid) {
      throw new BadRequestException({
        message: ageCheck.error || 'Date of birth is required for membership registration',
        code: ageCheck.errorCode || 'INVALID_DOB',
        details: null,
      });
    }
    if (!ageCheck.isEligible) {
      throw new BadRequestException({
        message: 'You must be at least 18 years old to register with HRSJM',
        code: 'AGE_NOT_ELIGIBLE',
        details: {
          minimum_age: 18,
          calculated_age: ageCheck.age,
        },
      });
    }

    const inputPersonal = (dto.personal_details as any) || {};
    const inputAppData = (dto.application_data as any) || {};

    // Enforce District-Level Only validation for district_only flow or when jurisdiction/designation is specified
    if (!isAdmin) {
      const DISTRICT_LEVEL_DESIGNATIONS = [
        'District President',
        'District Vice President',
        'District General Secretary',
        'District Secretary',
        'District Joint Secretary',
        'District Treasurer',
        'District Executive Member',
        'District Coordinator',
      ];
      const reqJurisdiction = String(inputAppData.jurisdiction_level || inputPersonal.jurisdiction_level || '').trim();
      if (reqJurisdiction && reqJurisdiction.toLowerCase() !== 'district level council') {
        throw new BadRequestException({
          message: 'Only District Level Council appointments are permitted in this application.',
          code: 'DISTRICT_LEVEL_ONLY',
        });
      }
      const reqDesignation = String(inputAppData.designation || inputPersonal.designation || '').trim();
      if (
        reqDesignation &&
        !DISTRICT_LEVEL_DESIGNATIONS.some((d) => d.toLowerCase() === reqDesignation.toLowerCase())
      ) {
        throw new BadRequestException({
          message: 'Only approved district-level designations are permitted.',
          code: 'INVALID_DISTRICT_DESIGNATION',
        });
      }
      if (
        inputAppData.application_flow === 'district_only' &&
        inputAppData.package_name &&
        /\b(national|state)\b/i.test(String(inputAppData.package_name))
      ) {
        throw new BadRequestException({
          message: 'National and State-level posts are not permitted in district-level applications.',
          code: 'DISTRICT_LEVEL_ONLY',
        });
      }
    }
    const resolvedStatusInput = isAdmin && dto.status ? dto.status : undefined;
    const isPaidInitial =
      dto.payment_status === 'SUCCESS' ||
      inputAppData.payment_status === 'SUCCESS' ||
      inputAppData.payment_completed === true;
    const adminRequestedActive =
      isAdmin &&
      (resolvedStatusInput === MembershipStatus.ACTIVE ||
        resolvedStatusInput === MembershipStatus.APPROVED ||
        (!resolvedStatusInput && isPaidInitial));
    let shouldBeActive = Boolean(adminRequestedActive || (!resolvedStatusInput && isAdmin && isPaidInitial));
    const rawDocs = (inputAppData.documents as any[]) || [];

    // Enforce 4 mandatory documents + format/size validation for applicant submissions (unless admin-created)
    const classifyDocSlot = (d: any): string => {
      const s = `${d?.type || ''} ${d?.id || ''} ${d?.title || ''} ${d?.name || ''} ${d?.fileName || ''}`.toLowerCase();
      if (s.includes('signature') || s.includes('sign')) return 'SIGNATURE';
      if (s.includes('qualification') || s.includes('education') || s.includes('marksheet') || s.includes('degree') || s.includes('school')) return 'QUALIFICATION';
      if (s.includes('photograph') || s.includes('photo') || s.includes('avatar') || s.includes('profile')) return 'PHOTOGRAPH';
      if (s.includes('aadhar') || s.includes('aadhaar') || s.includes('identity') || s.includes('id_proof') || s.includes('id-proof')) return 'AADHAAR_CARD';
      return '';
    };

    if (!isAdmin) {
      const providedSlots = new Set<string>();
      for (const d of rawDocs) {
        const hasContent = Boolean(d?.uri || d?.fileUri || d?.url || d?.storage_path);
        const slot = classifyDocSlot(d);
        if (slot && hasContent) {
          providedSlots.add(slot);

          // Validate extension, MIME type, and file size
          const fileName = String(d?.fileName || d?.file_name || d?.name || '');
          const uri = String(d?.uri || d?.fileUri || '');
          const isPhoto = slot === 'PHOTOGRAPH';
          const maxBytes = (slot === 'PHOTOGRAPH' || slot === 'SIGNATURE') ? 2 * 1024 * 1024 : 5 * 1024 * 1024;
          const maxLabel = (slot === 'PHOTOGRAPH' || slot === 'SIGNATURE') ? '2 MB' : '5 MB';

          if (fileName) {
            const extOk = isPhoto
              ? /\.(jpg|jpeg|png)$/i.test(fileName)
              : /\.(jpg|jpeg|png|pdf)$/i.test(fileName);
            if (!extOk) {
              throw new BadRequestException({
                message: `Invalid file extension for ${d?.title || slot}. Allowed: ${isPhoto ? 'JPG, JPEG, PNG' : 'JPG, JPEG, PNG, PDF'}.`,
                code: 'INVALID_FILE_EXTENSION',
              });
            }
          }

          if (uri.startsWith('data:')) {
            const match = uri.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
            if (!match) {
              throw new BadRequestException({
                message: `Invalid encoded file data for ${d?.title || slot}.`,
                code: 'INVALID_FILE_DATA',
              });
            }
            const mime = match[1].toLowerCase();
            const allowedMimes = isPhoto
              ? ['image/jpeg', 'image/jpg', 'image/png']
              : ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
            if (!allowedMimes.includes(mime)) {
              throw new BadRequestException({
                message: `Invalid MIME type (${mime}) for ${d?.title || slot}.`,
                code: 'INVALID_MIME_TYPE',
              });
            }
            const decodedBytes = Math.floor((match[2].length * 3) / 4);
            if (decodedBytes > maxBytes) {
              throw new BadRequestException({
                message: `${d?.title || slot} exceeds maximum size of ${maxLabel}.`,
                code: 'FILE_TOO_LARGE',
              });
            }
          }
        }
      }

      const requiredSlots: Array<{ key: string; label: string }> = [
        { key: 'PHOTOGRAPH', label: 'Passport Size Photograph' },
        { key: 'SIGNATURE', label: 'Applicant Signature' },
        { key: 'AADHAAR_CARD', label: 'Full Aadhaar Card' },
        { key: 'QUALIFICATION', label: 'Education Proof' },
      ];

      const missingLabels = requiredSlots
        .filter((r) => !providedSlots.has(r.key))
        .map((r) => r.label);

      if (missingLabels.length > 0) {
        throw new BadRequestException({
          message: `Missing mandatory documents: ${missingLabels.join(', ')}`,
          code: 'MISSING_MANDATORY_DOCUMENTS',
          details: { missing: missingLabels },
        });
      }
    }

    // Mask raw Aadhaar numbers if provided so full Aadhaar numbers are never stored in plaintext
    const maskAadhaar = (val: unknown): string | undefined => {
      if (typeof val !== 'string') return undefined;
      const digits = val.replace(/\D/g, '');
      if (digits.length === 12) {
        return `XXXX-XXXX-${digits.slice(-4)}`;
      }
      return val;
    };
    if (inputAppData.aadhaarNumber) {
      inputAppData.aadhaarNumber = maskAadhaar(inputAppData.aadhaarNumber);
    }
    if (inputPersonal.aadhaar_number) {
      inputPersonal.aadhaar_number = maskAadhaar(inputPersonal.aadhaar_number);
    }
    const photoDoc = Array.isArray(rawDocs)
      ? rawDocs.find((d: any) =>
        ['photograph', 'photo', 'profile'].some((k) =>
          (d.type || d.title || d.fileName || d.name || '').toLowerCase().includes(k),
        ),
      )
      : undefined;

    const resolvedAvatar =
      dto.avatar ||
      inputPersonal.avatar ||
      inputPersonal.avatar_url ||
      inputPersonal.profilePhotoUri ||
      inputPersonal.profile_photo_uri ||
      inputAppData.avatar ||
      inputAppData.avatar_url ||
      photoDoc?.uri ||
      photoDoc?.url ||
      null;

    let targetUserId: string;

    if (actingUserId && !isAdmin) {
      targetUserId = actingUserId;
      if (dto.password && dto.password.trim().length >= 6) {
        const actingUser = await this.usersService.findById(actingUserId);
        if (actingUser) {
          const passwordHash = await bcrypt.hash(dto.password.trim(), 10);
          await this.usersService.updatePassword(actingUser, passwordHash);
        }
      }
      if (resolvedAvatar) {
        await this.dataSource.getRepository(UserEntity).update(actingUserId, { avatar: resolvedAvatar });
      }
    } else if (dto.mobile_number) {
      // Validate mobile number and optional email for applicant
      const existingUser = await this.usersService.findByLoginIdentifier(dto.mobile_number);
      if (existingUser) {
        if (dto.email) {
          const emailUser = await this.usersService.findByLoginIdentifier(dto.email);
          if (emailUser && emailUser.id !== existingUser.id) {
            throw new ConflictException({
              message: 'Email is already registered by another account',
              code: 'EMAIL_TAKEN',
              details: { email: dto.email },
            });
          }
        }
        if (dto.password && dto.password.trim().length >= 6) {
          const passwordHash = await bcrypt.hash(dto.password.trim(), 10);
          await this.usersService.updatePassword(existingUser, passwordHash);
        }
        if (resolvedAvatar) {
          await this.dataSource.getRepository(UserEntity).update(existingUser.id, { avatar: resolvedAvatar });
        }
        targetUserId = existingUser.id;
      } else {
        // Check email duplicate if email provided
        if (dto.email) {
          const emailUser = await this.usersService.findByLoginIdentifier(dto.email);
          if (emailUser) {
            throw new ConflictException({
              message: 'Email is already registered by another account',
              code: 'EMAIL_TAKEN',
              details: { email: dto.email },
            });
          }
        }

        // Create new user with provided password (or default '123456') and role 'MEMBER'
        const rawPassword = dto.password && dto.password.trim().length >= 6 ? dto.password.trim() : '123456';
        const passwordHash = await bcrypt.hash(rawPassword, 10);
        const isSuspendedOrInactive =
          isAdmin &&
          (resolvedStatusInput === MembershipStatus.SUSPENDED ||
            resolvedStatusInput === MembershipStatus.EXPIRED ||
            resolvedStatusInput === MembershipStatus.REVOKED ||
            resolvedStatusInput === MembershipStatus.CANCELLED);
        const formattedAddress =
          [inputPersonal.address, inputPersonal.city, inputPersonal.district, inputPersonal.state, inputPersonal.pincode, inputPersonal.country]
            .filter(Boolean)
            .join(', ') || null;
        const newUser = await this.usersService.createUserWithRole({
          full_name: dto.full_name || 'Applicant',
          mobile_number: dto.mobile_number,
          email: dto.email ? dto.email.toLowerCase() : null,
          password_hash: passwordHash,
          roleName: shouldBeActive ? 'MEMBER' : 'USER',
          dob: rawDob,
          gender: inputPersonal.gender ?? null,
          avatar: resolvedAvatar,
          address: formattedAddress,
          status: isSuspendedOrInactive ? CommonStatus.INACTIVE : CommonStatus.ACTIVE,
        });
        targetUserId = newUser.id;
      }
    } else {
      const resolved = isAdmin && dto.user_id ? dto.user_id : actingUserId;
      if (!resolved) {
        throw new BadRequestException({
          message: 'Applicant user identification or mobile number is required',
          code: 'APPLICANT_ID_REQUIRED',
        });
      }
      targetUserId = resolved;
    }

    // Check if applicant already has an active, approved, pending, or rejected membership
    const existingActiveOrPending = await this.memberships.findOne({
      where: {
        user_id: targetUserId,
        status: In([
          MembershipStatus.PENDING,
          MembershipStatus.UNDER_REVIEW,
          MembershipStatus.APPROVED,
          MembershipStatus.ACTIVE,
          MembershipStatus.EXPIRED,
          MembershipStatus.SUSPENDED,
          MembershipStatus.REJECTED,
        ]),
      },
      order: { created_at: 'DESC' },
    });

    const policeStation =
      dto.police_station?.trim() ||
      (dto.personal_details as any)?.police_station?.trim() ||
      (dto.personal_details as any)?.nearby_police_station?.trim() ||
      (dto.application_data as any)?.police_station?.trim() ||
      (dto.application_data as any)?.nearby_police_station?.trim();

    const personalDetails = {
      ...(dto.personal_details ?? {}),
      ...(policeStation ? { police_station: policeStation } : {}),
    };

    // Merge personal_details and application_data
    const appData = {
      ...(dto.application_data ?? {}),
      ...(Object.keys(personalDetails).length > 0 ? { personal_details: personalDetails } : {}),
      ...(dto.full_name ? { full_name: dto.full_name } : {}),
      ...(dto.mobile_number ? { mobile_number: dto.mobile_number } : {}),
      ...(dto.email ? { email: dto.email } : {}),
      ...(policeStation ? { police_station: policeStation } : {}),
    };
    const extraData = appData as Record<string, any>;

    // Validate optional referral code from introducing member
    let referrerMembership: MembershipEntity | null = null;
    let cleanedReferralCode: string | null = null;
    const rawRefCode = dto.referral_code || (appData as any).referral_code;

    if (rawRefCode) {
      cleanedReferralCode = String(rawRefCode).trim().toUpperCase();
      referrerMembership = await this.memberships.findOne({
        where: [
          { referral_code: cleanedReferralCode },
          { membership_number: cleanedReferralCode },
        ],
        relations: ['user', 'category'],
      });

      if (!referrerMembership) {
        throw new BadRequestException({
          message: `Referral code "${rawRefCode}" is invalid or does not exist.`,
          code: 'INVALID_REFERRAL_CODE',
          details: { referral_code: rawRefCode },
        });
      }

      if (referrerMembership.user_id === targetUserId) {
        throw new BadRequestException({
          message: 'You cannot use your own referral code.',
          code: 'SELF_REFERRAL_NOT_ALLOWED',
        });
      }

      const activeStatuses: MembershipStatus[] = [MembershipStatus.ACTIVE, MembershipStatus.APPROVED];
      if (!activeStatuses.includes(referrerMembership.status)) {
        throw new BadRequestException({
          message: 'The referring member is not currently active or approved.',
          code: 'REFERRER_NOT_ACTIVE',
          details: { status: referrerMembership.status },
        });
      }
    }

    const requestedPosition =
      (isAdmin ? dto.membership_position?.trim() : undefined) ||
      (inputAppData.designation ? String(inputAppData.designation).trim() : undefined);
    const normalizedRequestedPosition = requestedPosition
      ? normalizeMembershipPosition(requestedPosition) || requestedPosition
      : null;

    const resolvedFeeAmount =
      isAdmin && dto.payment_amount !== undefined && dto.payment_amount !== null
        ? Number(dto.payment_amount)
        : category.fee
          ? Number(category.fee)
          : extraData.package_fee
            ? Number(String(extraData.package_fee).replace(/[^0-9.]/g, ''))
            : 0;
    const resolvedInitialPaymentStatus = (
      (isAdmin ? dto.payment_status : undefined) ||
      (extraData.payment_status as string) ||
      (isAdmin && resolvedFeeAmount > 0 ? 'SUCCESS' : resolvedFeeAmount === 0 ? 'EXEMPT' : 'PENDING')
    ).toUpperCase();

    if (isAdmin && dto.membership_type?.trim()) {
      (appData as any).membership_type = dto.membership_type.trim();
    }
    if (normalizedRequestedPosition) {
      (appData as any).designation = normalizedRequestedPosition;
    }
    if (isAdmin && dto.payment_amount !== undefined && dto.payment_amount !== null) {
      (appData as any).payment_amount = resolvedFeeAmount;
    }
    if (isAdmin) {
      (appData as any).payment_status = resolvedInitialPaymentStatus;
    }

    if (existingActiveOrPending) {
      if (isAdmin) {
        throw new ConflictException({
          message: 'A membership record already exists for this mobile number or email. Existing member records cannot be overwritten.',
          code: 'MEMBERSHIP_ALREADY_EXISTS',
          details: {
            membership_id: existingActiveOrPending.id,
            membership_number: existingActiveOrPending.membership_number,
            status: existingActiveOrPending.status,
          },
        });
      }
      if (!isAdmin) {
        if (
          existingActiveOrPending.status === MembershipStatus.ACTIVE ||
          existingActiveOrPending.status === MembershipStatus.APPROVED
        ) {
          throw new ConflictException({
            message: 'An active membership already exists for this mobile number or email. Please renew or manage your existing membership.',
            code: 'ACTIVE_MEMBERSHIP_EXISTS',
            details: {
              membership_id: existingActiveOrPending.id,
              status: existingActiveOrPending.status,
            },
          });
        }
        if (
          existingActiveOrPending.status === MembershipStatus.PENDING ||
          existingActiveOrPending.status === MembershipStatus.UNDER_REVIEW
        ) {
          const isSameApplicant = actingUserId && existingActiveOrPending.user_id === actingUserId;
          if (!isSameApplicant) {
            throw new ConflictException({
              message: 'A membership application is already submitted and currently under review for this mobile number or email.',
              code: 'PENDING_APPLICATION_EXISTS',
              details: {
                membership_id: existingActiveOrPending.id,
                status: existingActiveOrPending.status,
              },
            });
          }
        }
      }

      const isPaid = extraData.payment_status === 'SUCCESS' || extraData.payment_completed === true;
      // shouldBeActive resolved above

      existingActiveOrPending.application_data = Object.keys(appData).length > 0 ? appData : null;
      existingActiveOrPending.category_id = category.id;
      existingActiveOrPending.status = shouldBeActive ? MembershipStatus.ACTIVE : MembershipStatus.PENDING;
      existingActiveOrPending.applied_at = new Date();
      existingActiveOrPending.created_at = new Date();
      existingActiveOrPending.updated_at = new Date();
      if (!existingActiveOrPending.membership_number) {
        existingActiveOrPending.membership_number = await this.generateMemberNumber();
      }
      if (appData) {
        (appData as any).application_id = existingActiveOrPending.membership_number;
        (appData as any).membership_number = existingActiveOrPending.membership_number;
        existingActiveOrPending.application_data = appData;
      }
      if (shouldBeActive) {
        existingActiveOrPending.start_date = new Date();
        existingActiveOrPending.approval_date = new Date();
        const validityDays = category.validity_days || 365;
        const expiry = new Date();
        expiry.setDate(expiry.getDate() + validityDays);
        existingActiveOrPending.expiry_date = expiry;
        try {
          await this.usersService.assignMemberRole(targetUserId);
        } catch { }
      } else {
        existingActiveOrPending.approval_date = null;
      }
      if (referrerMembership && !existingActiveOrPending.referred_by_id) {
        existingActiveOrPending.referred_by_id = referrerMembership.id;
        existingActiveOrPending.referred_by_code = referrerMembership.referral_code || cleanedReferralCode;
      }
      if (shouldBeActive && !existingActiveOrPending.referral_code) {
        existingActiveOrPending.referral_code = await this.generateUniqueReferralCode();
      }
      existingActiveOrPending.rejection_reason = null;
      existingActiveOrPending.updated_by = actingUserId || targetUserId;
      const saved = await this.memberships.save(existingActiveOrPending);

      if (referrerMembership) {
        try {
          const rewardInfo = getReferralRewardYears(category.name, category.code);
          const referral = this.referralsRepo.create({
            referrer_membership_id: referrerMembership.id,
            referrer_user_id: referrerMembership.user_id,
            referred_membership_id: saved.id,
            referral_code: referrerMembership.referral_code || cleanedReferralCode!,
            category_name: category.name,
            reward_years: rewardInfo.rewardYears,
            status: shouldBeActive ? ReferralStatus.APPROVED : ReferralStatus.PENDING,
            free_renewal_applied: false,
          });
          await this.referralsRepo.save(referral);

          if (shouldBeActive) {
            await this.applyFreeRenewalForReferral(saved, actingUserId || targetUserId);
          }
        } catch (rErr) {
          console.warn('[MembershipsService] Could not process referral tracking on existing application:', rErr);
        }
      }

      this.dispatchMembershipApplicationEmail(saved, category, dto, appData);
      return saved;
    }

    // reuse extraData from above
    const rawPayInput = String(
      dto.payment_status || resolvedInitialPaymentStatus || extraData.payment_status || '',
    )
      .toUpperCase()
      .trim();
    const isPaid =
      rawPayInput === 'PAID' ||
      rawPayInput === 'SUCCESS' ||
      (rawPayInput === '' && extraData.payment_completed === true);

    let initialNumber: string;
    if (isAdmin && dto.membership_number?.trim()) {
      const candidateNum = dto.membership_number.trim().toUpperCase();
      const dupNum = await this.memberships.findOne({
        where: { membership_number: candidateNum },
      });
      if (dupNum) {
        throw new ConflictException({
          message: `Membership ID "${candidateNum}" is already assigned to another member.`,
          code: 'DUPLICATE_MEMBERSHIP_ID',
          details: { membership_number: candidateNum },
        });
      }
      initialNumber = candidateNum;
    } else {
      initialNumber = await this.generateMemberNumber();
    }
    let initialStartDate: Date | null = null;
    let initialExpiryDate: Date | null = null;
    let initialApprovalDate: Date | null = null;
    let initialRevokedAt: Date | null = null;

    if (dto.expiry_date) {
      const parsedExp = new Date(dto.expiry_date);
      if (!Number.isNaN(parsedExp.getTime())) {
        initialExpiryDate = parsedExp;
      }
    }

    let initialStatus: MembershipStatus = MembershipStatus.PENDING;
    if (isAdmin) {
      initialStartDate = new Date();
      initialApprovalDate = new Date();
      if (!initialExpiryDate) {
        const validityDays = category.validity_days || 365;
        const expiry = new Date();
        expiry.setDate(expiry.getDate() + validityDays);
        initialExpiryDate = expiry;
      }
      const requestedStatus = String(dto.status || '').toUpperCase().trim();
      if (initialExpiryDate && initialExpiryDate.getTime() < Date.now()) {
        initialStatus = MembershipStatus.EXPIRED;
      } else if (requestedStatus === MembershipStatus.INACTIVE || requestedStatus === MembershipStatus.SUSPENDED) {
        initialStatus = MembershipStatus.INACTIVE;
      } else if (requestedStatus === MembershipStatus.EXPIRED) {
        initialStatus = MembershipStatus.EXPIRED;
      } else {
        initialStatus = MembershipStatus.ACTIVE;
      }
    } else {
      shouldBeActive = Boolean(isPaid && false);
      initialStatus = MembershipStatus.PENDING;
    }

    shouldBeActive = initialStatus === MembershipStatus.ACTIVE;

    if (appData) {
      (appData as any).application_id = initialNumber;
      (appData as any).membership_number = initialNumber;
      if (isAdmin) {
        (appData as any).payment_status = isPaid ? 'SUCCESS' : 'UNPAID';
        (appData as any).payment_completed = isPaid;
      }
    }

    if (isAdmin && dto.start_date) {
      initialStartDate = new Date(dto.start_date);
    }

    if (shouldBeActive) {
      initialApprovalDate = initialStartDate || new Date();
    } else if (initialStatus === MembershipStatus.INACTIVE) {
      initialRevokedAt = new Date();
    }

    const membership = this.memberships.create({
      user_id: targetUserId,
      category_id: category.id,
      status: initialStatus,
      membership_number: initialNumber,
      membership_position: normalizedRequestedPosition,
      referral_code: shouldBeActive ? await this.generateUniqueReferralCode() : null,
      qr_token: shouldBeActive ? randomBytes(24).toString('base64url') : null,
      referred_by_id: referrerMembership ? referrerMembership.id : null,
      referred_by_code: referrerMembership ? (referrerMembership.referral_code || cleanedReferralCode) : null,
      start_date: initialStartDate,
      expiry_date: initialExpiryDate,
      approval_date: initialApprovalDate,
      revoked_at: initialRevokedAt,
      revoked_reason: initialRevokedAt ? (dto.admin_notes || 'Created with inactive/suspended status by admin') : null,
      application_data: Object.keys(appData).length > 0 ? appData : null,
      admin_notes: dto.admin_notes ?? null,
      created_by: actingUserId || targetUserId,
      updated_by: actingUserId || targetUserId,
    });

    const saved = await this.memberships.save(membership);

    if (isAdmin) {
      try {
        await this.usersService.assignMemberRole(targetUserId);
      } catch {}

      try {
        const paymentEntity = this.payments.create({
          membership_id: saved.id,
          user_id: targetUserId,
          amount: Number(category.fee || 0),
          payment_method: isPaid ? 'ADMIN_MANUAL' : 'PENDING',
          payment_status: isPaid ? PaymentStatus.SUCCESS : PaymentStatus.PENDING,
          payment_date: isPaid ? new Date() : null,
          notes: isPaid ? 'Recorded as Paid by admin' : 'Marked as Unpaid by admin',
          created_by: actingUserId || targetUserId,
          updated_by: actingUserId || targetUserId,
        });
        await this.payments.save(paymentEntity);
      } catch (payErr) {
        console.warn('Could not create initial admin membership payment record:', payErr);
      }
    }

    // Save all application documents into the dedicated application folder (preventing duplicate slots)
    const userNumber = 'USER' + (targetUserId.replace(/\D/g, '').slice(-4) || targetUserId.slice(0, 8).toUpperCase());
    const appNumber = saved.membership_number || initialNumber;

    const savedSlots = new Set<string>();
    const dedupedDocs: any[] = [];

    if (Array.isArray((appData as any)?.documents)) {
      for (const doc of (appData as any).documents) {
        const slot = classifyDocSlot(doc) || String(doc.id || doc.type || doc.title || '').toUpperCase();
        if (slot && savedSlots.has(slot)) {
          continue; // Prevent duplicate uploads for the same document slot
        }
        const docUri = doc.uri || doc.fileUri;
        if (docUri && typeof docUri === 'string' && docUri.startsWith('data:')) {
          try {
            const savedDoc = await this.documentsService.saveDocumentToApplicationFolder({
              userId: targetUserId,
              applicationNumber: appNumber,
              userNumber,
              documentName: doc.title || doc.name || 'Membership Document',
              documentType: DocumentType.MEMBERSHIP_DOCUMENT,
              relatedEntityType: RelatedEntityType.MEMBERSHIP,
              relatedEntityId: saved.id,
              fileName: doc.fileName || `${doc.id || 'doc'}.jpg`,
              dataUriOrBuffer: docUri,
              actingUserId: actingUserId || targetUserId,
            });
            if (savedDoc) {
              if (slot) savedSlots.add(slot);
              doc.id = savedDoc.id;
              doc.uri = `/${savedDoc.storage_path.replace(/\\/g, '/')}`;
              doc.storage_path = savedDoc.storage_path;
              doc.fileSize = savedDoc.file_size;
              doc.submittedAt = savedDoc.created_at;
              if (slot === 'PHOTOGRAPH') {
                if (appData) {
                  (appData as any).avatar = doc.uri;
                  (appData as any).avatarUrl = doc.uri;
                }
                try {
                  await this.dataSource.getRepository(UserEntity).update(targetUserId, { avatar: doc.uri });
                } catch { }
              }
            }
          } catch (docErr: any) {
            console.warn(`[MembershipsService] Could not save document ${doc.title}: ${docErr?.message}`);
          }
        }
        dedupedDocs.push(doc);
      }
      (appData as any).documents = dedupedDocs;
    }

    // Only save separate avatar file if no PHOTOGRAPH document was already saved
    const avatarCandidate = dto.avatar || (dto.personal_details as any)?.avatar || (appData as any)?.avatar || (appData as any)?.avatarUrl;
    if (!savedSlots.has('PHOTOGRAPH') && avatarCandidate && typeof avatarCandidate === 'string' && avatarCandidate.startsWith('data:')) {
      try {
        const savedAvatar = await this.documentsService.saveDocumentToApplicationFolder({
          userId: targetUserId,
          applicationNumber: appNumber,
          userNumber,
          documentName: 'Passport Size Photograph',
          documentType: DocumentType.MEMBERSHIP_DOCUMENT,
          relatedEntityType: RelatedEntityType.MEMBERSHIP,
          relatedEntityId: saved.id,
          fileName: 'applicant_photograph.jpg',
          dataUriOrBuffer: avatarCandidate,
          actingUserId: actingUserId || targetUserId,
        });
        if (savedAvatar) {
          const avatarUrl = `/${savedAvatar.storage_path.replace(/\\/g, '/')}`;
          if (appData) {
            (appData as any).avatar = avatarUrl;
            (appData as any).avatarUrl = avatarUrl;
          }
          if (saved.application_data) {
            (saved.application_data as any).avatar = avatarUrl;
            (saved.application_data as any).avatarUrl = avatarUrl;
          }
          try {
            await this.dataSource.getRepository(UserEntity).update(targetUserId, { avatar: avatarUrl });
          } catch (uErr: any) {
            console.warn(`[MembershipsService] Could not update user avatar_url: ${uErr?.message}`);
          }
        }
      } catch (avErr: any) {
        console.warn(`[MembershipsService] Could not save avatar file: ${avErr?.message}`);
      }
    }

    saved.application_data = appData;
    await this.memberships.save(saved);

    if (shouldBeActive) {
      try {
        await this.usersService.assignMemberRole(targetUserId);
        await this.dataSource.getRepository(UserEntity).update(targetUserId, { status: CommonStatus.ACTIVE });
      } catch (err: any) {
        console.warn(`[MembershipsService] Could not assign member role: ${err?.message}`);
      }
    }

    // Record initial membership payment if category/admin has fee and payment is not exempt
    const feeAmount = resolvedFeeAmount;

    if (feeAmount > 0 && resolvedInitialPaymentStatus !== 'EXEMPT') {
      try {
        const existingPayment = await this.payments.findOne({
          where: { membership_id: saved.id },
        });
        if (!existingPayment) {
          const paymentObj = extraData.payment as Record<string, any> | undefined;
          const resolvedGatewayRef =
            (extraData.gateway_payment_id as string) ||
            (extraData.payment_reference as string) ||
            (extraData.payment_order_id as string) ||
            (paymentObj?.transactionId as string) ||
            (paymentObj?.orderId as string) ||
            `PAY-${Date.now()}`;
          const resolvedMethod =
            (extraData.payment_mode as string) ||
            (paymentObj?.method as string) ||
            (isAdmin ? 'ADMIN_DIRECT' : 'CASHFREE');
          const resolvedPayStatusEnum =
            resolvedInitialPaymentStatus === 'PENDING' ? PaymentStatus.PENDING : PaymentStatus.SUCCESS;

          const newPayment = this.payments.create({
            membership_id: saved.id,
            user_id: targetUserId,
            amount: feeAmount,
            payment_method: resolvedMethod,
            payment_status: resolvedPayStatusEnum,
            gateway_payment_id: resolvedGatewayRef,
            payment_date: resolvedPayStatusEnum === PaymentStatus.SUCCESS ? new Date() : null,
            created_by: actingUserId || targetUserId,
            updated_by: actingUserId || targetUserId,
          });
          const savedPayment = await this.payments.save(newPayment);

          // Atomically generate double-entry accounting entry, official receipt, and receipt voucher when paid
          if (resolvedPayStatusEnum === PaymentStatus.SUCCESS) {
            try {
            const isCash = savedPayment.payment_method === 'CASH';
            const receivingCode = isCash ? '1002' : '1001';
            const entryDate = new Date();

            await this.dataSource.transaction(async (manager) => {
              let incAcc = await manager.findOne(AccountEntity, { where: { account_code: '4001' } });
              if (!incAcc) incAcc = await manager.findOne(AccountEntity, { where: { account_type: AccountType.INCOME } });
              let recAcc = await manager.findOne(AccountEntity, { where: { account_code: receivingCode } });
              if (!recAcc) recAcc = await manager.findOne(AccountEntity, { where: { account_type: AccountType.ASSET } });

              if (incAcc && recAcc) {
                const journal = await manager.save(AccountingEntryEntity, {
                  entry_number: `JV-${entryDate.getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`,
                  entry_date: entryDate,
                  reference_type: ReferenceType.MEMBERSHIP_PAYMENT,
                  reference_id: savedPayment.id,
                  narration: `Membership payment verified via ${savedPayment.payment_method}`,
                  total_debit: savedPayment.amount,
                  total_credit: savedPayment.amount,
                  is_balanced: true,
                  created_by: actingUserId || targetUserId,
                });

                await manager.save(AccountingEntryLineEntity, [
                  {
                    accounting_entry_id: journal.id,
                    account_id: recAcc.id,
                    debit: savedPayment.amount,
                    credit: 0,
                    narration: `Membership payment received (${savedPayment.payment_method})`,
                  },
                  {
                    accounting_entry_id: journal.id,
                    account_id: incAcc.id,
                    debit: 0,
                    credit: savedPayment.amount,
                    narration: 'Membership fee income',
                  },
                ]);

                const rand = Math.floor(10000 + Math.random() * 90000);
                const receiptNumber = `HRSJM-REC-${entryDate.getFullYear()}-${rand}`;
                const receipt = manager.create(ReceiptEntity, {
                  receipt_number: receiptNumber,
                  receipt_date: entryDate,
                  user_id: targetUserId,
                  membership_payment_id: savedPayment.id,
                  amount: savedPayment.amount,
                  payment_method: savedPayment.payment_method || 'ONLINE',
                  receipt_type: 'MEMBERSHIP',
                  issued_to: dto.full_name || 'Member',
                  notes: 'New Membership Registration Fee',
                  accounting_entry_id: journal.id,
                  created_by: actingUserId || targetUserId,
                });
                await manager.save(receipt);

                let seq = 1;
                try {
                  const seqRes = await manager.query(`SELECT nextval('receipt_voucher_number_seq') AS seq`);
                  seq = parseInt(seqRes?.[0]?.seq ?? '1', 10);
                } catch {
                  seq = Math.floor(1000 + Math.random() * 9000);
                }
                const y = entryDate.getUTCFullYear();
                const m = String(entryDate.getUTCMonth() + 1).padStart(2, '0');
                const d = String(entryDate.getUTCDate()).padStart(2, '0');
                const voucherNumber = `REC-${y}${m}${d}-${String(seq).padStart(5, '0')}`;

                let recMethod: ReceiptPaymentMethod = ReceiptPaymentMethod.BANK_TRANSFER;
                const rawMethod = String(savedPayment.payment_method || '').toUpperCase();
                if (rawMethod === 'CASH') recMethod = ReceiptPaymentMethod.CASH;
                else if (rawMethod === 'CHEQUE') recMethod = ReceiptPaymentMethod.CHEQUE;
                else if (rawMethod === 'CARD') recMethod = ReceiptPaymentMethod.CARD;
                else if (rawMethod === 'UPI' || rawMethod.includes('ONLINE') || rawMethod.includes('CASHFREE')) recMethod = ReceiptPaymentMethod.UPI;

                const memberNumber = saved.membership_number || 'Pending';
                const memberName = dto.full_name || 'Member';
                const contactParts = [dto.mobile_number, dto.email].filter(Boolean).join(' / ');
                const refNum = savedPayment.gateway_payment_id || `REF-${voucherNumber}`;

                const appSource = (extraData.source as string) || 'Website Portal';
                const receiptEntry = manager.create(ReceiptEntryEntity, {
                  voucher_number: voucherNumber,
                  receipt_date: entryDate,
                  received_from: `${memberName} (Member: ${memberNumber})`.slice(0, 150).trim(),
                  income_account_id: incAcc.id,
                  received_in_account_id: recAcc.id,
                  amount: savedPayment.amount,
                  payment_method: recMethod,
                  reference_number: refNum.slice(0, 100),
                  description: `[${appSource}] New Membership Registration | Member: ${memberName}${contactParts ? ` (${contactParts})` : ''} | Status: New Member (ID: ${memberNumber}) | Category: ${category.name} | Source: ${appSource} | Payment ID: ${refNum}`,
                  status: ReceiptStatus.POSTED,
                  accounting_entry_id: journal.id,
                  created_by: actingUserId || targetUserId,
                });
                await manager.save(receiptEntry);
              }
            });
            } catch (syncErr: any) {
              console.warn(`[MembershipsService] Could not auto-generate receipt voucher: ${syncErr?.message}`);
            }
          }
        }
      } catch (payErr: any) {
        console.warn(`[MembershipsService] Could not persist payment record: ${payErr?.message}`);
      }
    }

    await this.audit.record({
      event: 'membership.applied',
      actorId: actingUserId || targetUserId,
      entityType: 'memberships',
      entityId: saved.id,
      metadata: {
        userId: targetUserId,
        categoryId: category.id,
        categoryName: category.name,
        fee: category.fee,
      },
    });

    // Send real-time notification to applicant and administrators
    await this.notifications.sendToUser(
      targetUserId,
      isAdmin && shouldBeActive ? 'Membership Activated' : 'Membership Application Received',
      isAdmin && shouldBeActive
        ? `Your HRSJM membership (#${appNumber}) has been created and activated.`
        : `Your application for ${category.name} has been received and is pending verification.`,
      actingUserId || targetUserId,
    );
    await this.notifications.sendToAdmins(
      isAdmin && shouldBeActive ? 'New Member Added' : 'New Membership Application',
      isAdmin && shouldBeActive
        ? `New active member ${dto.full_name || 'Member'} (#${appNumber}) added by admin.`
        : `New membership application submitted by ${dto.full_name || 'Applicant'} (${dto.mobile_number || targetUserId}) for ${category.name}.`,
      actingUserId || targetUserId,
    );

    // Record referral link and reward tracking
    if (referrerMembership) {
      try {
        const rewardInfo = getReferralRewardYears(category.name, category.code);
        const referral = this.referralsRepo.create({
          referrer_membership_id: referrerMembership.id,
          referrer_user_id: referrerMembership.user_id,
          referred_membership_id: saved.id,
          referral_code: referrerMembership.referral_code || cleanedReferralCode!,
          category_name: category.name,
          reward_years: rewardInfo.rewardYears,
          status: shouldBeActive ? ReferralStatus.APPROVED : ReferralStatus.PENDING,
          free_renewal_applied: false,
        });
        await this.referralsRepo.save(referral);

        if (shouldBeActive) {
          await this.applyFreeRenewalForReferral(saved, actingUserId || targetUserId);
        } else {
          await this.notifications.sendToUser(
            referrerMembership.user_id,
            'New Referral Registered! 🤝',
            `${dto.full_name || 'A new applicant'} has applied for ${category.name} using your referral code (${referral.referral_code}). Your free renewal (${rewardInfo.rewardYears} year(s)) will be activated once their application is approved!`,
            actingUserId || targetUserId,
          );
        }
      } catch (refErr) {
        console.warn('[MembershipsService] Could not process referral tracking:', refErr);
      }
    }

    // Send confirmation email with payment and reference details
    this.dispatchMembershipApplicationEmail(saved, category, dto, appData);

    return saved;
  }

  private dispatchMembershipApplicationEmail(
    membership: MembershipEntity,
    category: MembershipCategoryEntity,
    dto: CreateMembershipDto,
    appData: Record<string, unknown>,
  ) {
    const extraData = appData as Record<string, any>;
    const appRef =
      membership.membership_number || `HRSJM-APP-${membership.id.slice(0, 8).toUpperCase()}`;
    const applicantEmail = dto.email || (appData.email as string);

    if (applicantEmail && applicantEmail.includes('@')) {
      const feeAmount = category.fee
        ? Number(category.fee)
        : appData.package_fee
          ? Number(String(appData.package_fee).replace(/[^0-9.]/g, ''))
          : 0;

      const paymentObj = extraData.payment as Record<string, any> | undefined;
      this.mailService
        .sendMembershipPaymentSuccessEmail({
          applicantName: dto.full_name || (appData.full_name as string) || 'Applicant',
          applicantEmail,
          applicantPhone: dto.mobile_number || (appData.mobile_number as string),
          applicationRef: appRef,
          categoryName: category.name || (appData.package_name as string) || 'Membership',
          amount: feeAmount,
          transactionId:
            (extraData.gateway_payment_id as string) ||
            (extraData.payment_reference as string) ||
            (extraData.payment_order_id as string) ||
            (paymentObj?.transactionId as string) ||
            (paymentObj?.orderId as string),
          paymentOrderRef:
            (extraData.payment_order_id as string) ||
            (extraData.payment_reference as string) ||
            (paymentObj?.orderId as string),
          paymentMethod:
            (extraData.payment_mode as string) ||
            (paymentObj?.method as string) ||
            'Online (Cashfree Payment Gateway)',
          paymentDate: new Date(),
          status: membership.status,
        })
        .catch((mailErr) => {
          console.error(
            `[MembershipsService] Failed to dispatch membership payment success email: ${mailErr.message}`,
          );
        });
    }
  }

  private async syncExpiredMemberships(): Promise<void> {
    try {
      await this.memberships
        .createQueryBuilder()
        .update(MembershipEntity)
        .set({ status: MembershipStatus.EXPIRED })
        .where('status IN (:...activeStatuses)', {
          activeStatuses: [MembershipStatus.ACTIVE, MembershipStatus.APPROVED],
        })
        .andWhere('expiry_date IS NOT NULL')
        .andWhere('expiry_date < :now', { now: new Date() })
        .execute();
    } catch (err) {
      console.warn('Could not sync expired memberships:', err);
    }
  }

  async list(dto: ListMembershipsDto): Promise<{
    items: MembershipEntity[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    await this.syncExpiredMemberships();
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 20;

    const qb = this.memberships
      .createQueryBuilder('membership')
      .leftJoinAndSelect('membership.category', 'category')
      .leftJoinAndSelect('membership.user', 'user')
      .orderBy('membership.created_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (dto.status) {
      if (dto.status === 'ACTIVE') {
        qb.andWhere(
          '(membership.status IN (:...activeStatuses) OR (user.status = :userActiveStatus AND membership.status NOT IN (:...excludeStatuses)))',
          {
            activeStatuses: [MembershipStatus.ACTIVE, MembershipStatus.APPROVED],
            userActiveStatus: 'ACTIVE',
            excludeStatuses: [
              MembershipStatus.EXPIRED,
              MembershipStatus.INACTIVE,
              MembershipStatus.CANCELLED,
              MembershipStatus.REJECTED,
              MembershipStatus.SUSPENDED,
            ],
          },
        );
      } else if (dto.status === MembershipStatus.EXPIRED) {
        qb.andWhere('membership.status = :expiredStatus', {
          expiredStatus: MembershipStatus.EXPIRED,
        });
      } else if ((dto.status as string) === 'INACTIVE' || dto.status === MembershipStatus.SUSPENDED) {
        qb.andWhere(
          '(membership.status IN (:...inactiveStatuses) OR user.status IN (:...userInactiveStatuses))',
          {
            inactiveStatuses: [
              MembershipStatus.INACTIVE,
              MembershipStatus.CANCELLED,
              MembershipStatus.REJECTED,
              MembershipStatus.SUSPENDED,
            ],
            userInactiveStatuses: [CommonStatus.INACTIVE],
          },
        );
      } else {
        qb.andWhere('membership.status = :status', { status: dto.status });
      }
    }
    if (dto.category_id) {
      qb.andWhere('membership.category_id = :categoryId', {
        categoryId: dto.category_id,
      });
    }
    if (dto.user_id) {
      qb.andWhere('membership.user_id = :userId', { userId: dto.user_id });
    }

    if (dto.search) {
      const term = `%${dto.search.toLowerCase()}%`;
      qb.andWhere(
        new Brackets((w) => {
          w.where('LOWER(membership.membership_number) LIKE :term')
            .orWhere('LOWER(user.full_name) LIKE :term')
            .orWhere('user.mobile_number LIKE :term')
            .orWhere('LOWER(user.email) LIKE :term');
        }),
      ).setParameter('term', term);
    }

    const [rawItems, total] = await qb.getManyAndCount();

    const membershipIds = rawItems.map((m) => m.id);
    const userIds = rawItems.map((m) => m.user_id).filter(Boolean);
    const paymentMap = new Map<string, MembershipPaymentEntity>();

    if (membershipIds.length > 0) {
      const paymentList = await this.payments.find({
        where: [
          { membership_id: In(membershipIds) },
          ...(userIds.length > 0 ? [{ user_id: In(userIds) }] : []),
        ],
        order: { created_at: 'DESC' },
      });
      for (const p of paymentList) {
        if (p.membership_id && !paymentMap.has(p.membership_id)) {
          paymentMap.set(p.membership_id, p);
        }
        if (p.user_id && !paymentMap.has(p.user_id)) {
          paymentMap.set(p.user_id, p);
        }
      }
    }

    // Sanitize user entity password hash and enrich with payment and category fee details
    const items = rawItems.map((m) => {
      if (m.user) {
        delete (m.user as { password_hash?: string }).password_hash;
      }
      return this.enrichMembershipPaymentDetails(m, paymentMap.get(m.id) || paymentMap.get(m.user_id));
    });

    return {
      items,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  private enrichMembershipPaymentDetails(
    membership: MembershipEntity,
    payment?: MembershipPaymentEntity | null,
  ): MembershipEntity {
    const categoryFee =
      membership.category?.fee !== undefined && membership.category?.fee !== null
        ? Number(membership.category.fee)
        : 0;
    const appData = (membership.application_data || {}) as Record<string, unknown>;
    const appAmount =
      appData.payment_amount ?? appData.amount ?? appData.package_fee;
    const resolvedAmount =
      payment?.amount !== undefined && payment?.amount !== null
        ? Number(payment.amount)
        : categoryFee > 0
          ? categoryFee
          : appAmount
            ? Number(String(appAmount).replace(/[^0-9.]/g, '')) || 0
            : 0;

    const isSeeker =
      (appData.type as string) === 'DONATION_SEEKER' ||
      (appData.membership_type as string) === 'Donation Seeker' ||
      (membership.category?.name as string) === 'Donation Seeker';

    const appPay = String(appData.payment_status || '').toUpperCase();
    const rawPay = String(payment?.payment_status || '').toUpperCase();
    const resolvedPaymentStatus =
      rawPay === 'SUCCESS' || rawPay === 'PAID'
        ? 'SUCCESS'
        : rawPay === 'PENDING' || rawPay === 'UNPAID' || rawPay === 'FAILED'
          ? 'UNPAID'
          : appPay === 'SUCCESS' || appPay === 'PAID'
            ? 'SUCCESS'
            : appPay === 'UNPAID' || appPay === 'PENDING'
              ? 'UNPAID'
              : isSeeker
                ? 'EXEMPT'
                : 'SUCCESS';

    membership.payment = payment || null;
    membership.payment_amount = resolvedAmount;
    membership.amount = resolvedAmount;
    membership.payment_status = resolvedPaymentStatus;

    const personal = (appData.personal_details || {}) as Record<string, any>;
    const existingKit = appData.kit_fulfillment || null;

    (membership as any).kit_fulfillment = existingKit || {
      status: membership.status === MembershipStatus.ACTIVE ? 'PROCESSING' : 'PENDING',
      courier_name: 'India Post Speed Post',
      tracking_number: membership.membership_number ? `SP-${membership.membership_number.replace(/[^a-zA-Z0-9]/g, '')}` : '',
      dispatch_date: membership.approval_date || membership.start_date || null,
      delivery_address: [personal.address, personal.city, personal.state, personal.pincode].filter(Boolean).join(', ') || 'Registered Address',
      items: [
        'Official Appointment Letter',
        'Membership Certificate',
        'Physical ID Card & Lanyard',
        'Car / Bike Sticker',
        'HRSJM Official T-Shirt',
      ],
      notes: 'Welcome kit prepared upon membership verification',
    };

    return membership;
  }

  async getStats(
    search?: string,
    categoryId?: string,
  ): Promise<{
    total: number;
    active: number;
    expiringSoon: number;
    inactive: number;
    expired: number;
    pending: number;
  }> {
    await this.syncExpiredMemberships();
    const applyFilters = (qb: any) => {
      qb.leftJoin('m.user', 'u');
      if (categoryId) {
        qb.andWhere('m.category_id = :categoryId', { categoryId });
      }
      if (search && search.trim()) {
        const term = `%${search.trim().toLowerCase()}%`;
        qb.andWhere(
          new Brackets((w) => {
            w.where('LOWER(m.membership_number) LIKE :term')
              .orWhere('LOWER(u.full_name) LIKE :term')
              .orWhere('u.mobile_number LIKE :term')
              .orWhere('LOWER(u.email) LIKE :term');
          }),
        ).setParameter('term', term);
      }
      return qb;
    };

    // Total = only real members (approved/active/expired/blocked); excludes pending applicants
    const totalQb = this.memberships
      .createQueryBuilder('m')
      .where('m.status NOT IN (:...excludedStatuses)', {
        excludedStatuses: [MembershipStatus.PENDING, MembershipStatus.UNDER_REVIEW],
      });
    applyFilters(totalQb);
    const total = await totalQb.getCount();

    const activeQb = this.memberships.createQueryBuilder('m');
    applyFilters(activeQb);
    activeQb.andWhere(
      '(m.status IN (:...activeStatuses) OR (u.status = :userActiveStatus AND m.status NOT IN (:...excludeStatuses)))',
      {
        activeStatuses: [MembershipStatus.ACTIVE, MembershipStatus.APPROVED],
        userActiveStatus: 'ACTIVE',
        excludeStatuses: [
          MembershipStatus.EXPIRED,
          MembershipStatus.INACTIVE,
          MembershipStatus.CANCELLED,
          MembershipStatus.REJECTED,
          MembershipStatus.SUSPENDED,
        ],
      },
    );
    const active = await activeQb.getCount();

    const now = new Date();
    const in30Days = new Date();
    in30Days.setDate(in30Days.getDate() + 30);

    const expiringSoonQb = this.memberships
      .createQueryBuilder('m')
      .where('m.status IN (:...expStatuses)', {
        expStatuses: [MembershipStatus.ACTIVE, MembershipStatus.APPROVED],
      })
      .andWhere('m.expiry_date >= :now', { now })
      .andWhere('m.expiry_date <= :in30Days', { in30Days });
    applyFilters(expiringSoonQb);
    const expiringSoon = await expiringSoonQb.getCount();

    const expiredQb = this.memberships
      .createQueryBuilder('m')
      .where('m.status = :expiredStatus', { expiredStatus: MembershipStatus.EXPIRED });
    applyFilters(expiredQb);
    const expired = await expiredQb.getCount();

    const inactiveQb = this.memberships.createQueryBuilder('m');
    applyFilters(inactiveQb);
    inactiveQb.andWhere(
      '(m.status IN (:...statuses) OR u.status IN (:...userInactiveStatuses))',
      {
        statuses: [
          MembershipStatus.INACTIVE,
          MembershipStatus.SUSPENDED,
          MembershipStatus.CANCELLED,
          MembershipStatus.REJECTED,
        ],
        userInactiveStatuses: [CommonStatus.INACTIVE],
      },
    );
    const inactive = await inactiveQb.getCount();

    const pendingQb = this.memberships
      .createQueryBuilder('m')
      .where('m.status IN (:...statuses)', {
        statuses: [MembershipStatus.PENDING, MembershipStatus.UNDER_REVIEW],
      });
    applyFilters(pendingQb);
    const pending = await pendingQb.getCount();

    return {
      total,
      active,
      expiringSoon,
      inactive,
      expired,
      pending,
    };
  }

  async getById(
    id: string,
    actingUserId: string,
    isAdmin = false,
  ): Promise<MembershipEntity> {
    const membership = await this.memberships.findOne({
      where: { id },
      relations: ['category', 'user'],
    });

    if (!membership) {
      throw new NotFoundException({
        message: 'Membership not found',
        code: 'MEMBERSHIP_NOT_FOUND',
        details: { id },
      });
    }

    if (!isAdmin && membership.user_id !== actingUserId) {
      throw new ForbiddenException({
        message: 'You are not authorized to view this membership',
        code: 'MEMBERSHIP_ACCESS_DENIED',
        details: null,
      });
    }

    if (membership.user) {
      delete (membership.user as { password_hash?: string }).password_hash;
    }

    const payment = (this.payments && typeof this.payments.findOne === 'function')
      ? await this.payments.findOne({
        where: [{ membership_id: id }, ...(membership.user_id ? [{ user_id: membership.user_id }] : [])],
        order: { created_at: 'DESC' },
      })
      : null;

    const enriched = this.enrichMembershipPaymentDetails(membership, payment);
    try {
      const docs = await this.documentsService.findByRelatedEntity(
        RelatedEntityType.MEMBERSHIP,
        id,
      );
      if (membership.user_id) {
        const userDocs = await this.documentsService.findByUser(membership.user_id);
        const map = new Map<string, any>();
        docs.forEach((d) => map.set(d.id, d));
        userDocs.forEach((d) => map.set(d.id, d));
        (enriched as any).documents = Array.from(map.values());
      } else {
        (enriched as any).documents = docs;
      }
    } catch {
      (enriched as any).documents = [];
    }
    return enriched;
  }

  async getMyMembership(userId: string): Promise<MembershipEntity | null> {
    const membership = await this.memberships.findOne({
      where: { user_id: userId },
      relations: ['category', 'user'],
      order: { created_at: 'DESC' },
    });

    if (membership && membership.user) {
      delete (membership.user as { password_hash?: string }).password_hash;
    }

    if (
      membership &&
      (membership.status === MembershipStatus.ACTIVE || membership.status === MembershipStatus.APPROVED) &&
      !membership.referral_code
    ) {
      try {
        membership.referral_code = await this.generateUniqueReferralCode();
        await this.memberships.save(membership);
      } catch (refErr) {
        console.warn('Could not lazily generate referral code in getMyMembership:', refErr);
      }
    }

    if (membership) {
      if (await this.isUserAdmin(userId)) {
        membership.expiry_date = null;
      }
      const payment = await this.payments.findOne({
        where: { membership_id: membership.id },
        order: { created_at: 'DESC' },
      });
      return this.enrichMembershipPaymentDetails(membership, payment);
    }

    return membership;
  }

  async update(
    id: string,
    dto: UpdateMembershipDto,
    actingUserId: string,
    isAdmin = false,
  ): Promise<MembershipEntity> {
    const membership = await this.getById(id, actingUserId, isAdmin);

    if (!isAdmin && membership.status !== MembershipStatus.PENDING) {
      throw new BadRequestException({
        message: 'Only pending membership applications can be modified',
        code: 'APPLICATION_NOT_PENDING',
        details: { currentStatus: membership.status },
      });
    }

    if (dto.category_id && dto.category_id !== membership.category_id) {
      const category = await this.categories.findOne({
        where: { id: dto.category_id },
      });
      if (!category) {
        throw new NotFoundException({
          message: 'Membership category not found',
          code: 'MEMBERSHIP_CATEGORY_NOT_FOUND',
          details: { category_id: dto.category_id },
        });
      }
      if (category.status !== CommonStatus.ACTIVE) {
        throw new BadRequestException({
          message: 'Cannot switch to an inactive membership category',
          code: 'INACTIVE_CATEGORY_SELECTION_BLOCKED',
          details: { category_id: dto.category_id },
        });
      }
      membership.category_id = category.id;
    }

    if (dto.application_data !== undefined) {
      membership.application_data = dto.application_data;

      // Sync user profile fields if admin updated personal identity in application_data
      if (membership.user_id && typeof dto.application_data === 'object' && dto.application_data !== null) {
        try {
          const userRepo = this.memberships.manager.getRepository(UserEntity);
          const user = await userRepo.findOne({ where: { id: membership.user_id } });
          if (user) {
            const appData = dto.application_data as Record<string, any>;
            if (typeof appData.full_name === 'string' && appData.full_name.trim()) {
              user.full_name = appData.full_name.trim();
            }
            if (typeof appData.mobile_number === 'string' && appData.mobile_number.trim()) {
              user.mobile_number = appData.mobile_number.trim();
            }
            if (typeof appData.email === 'string') {
              user.email = appData.email.trim() || null;
            }
            await userRepo.save(user);
            membership.user = user;
          }
        } catch (err) {
          console.warn('Could not sync user details on membership update:', err);
        }
      }
    }
    if (dto.admin_notes !== undefined) {
      membership.admin_notes = dto.admin_notes;
    }

    if (dto.start_date !== undefined) {
      if (!isAdmin) {
        throw new ForbiddenException({
          message: 'Only authorized admins can update membership start date',
          code: 'FORBIDDEN_DATE_UPDATE',
        });
      }
      const parsedStart = new Date(dto.start_date);
      if (Number.isNaN(parsedStart.getTime())) {
        throw new BadRequestException({
          message: 'Invalid start_date provided',
          code: 'INVALID_START_DATE',
        });
      }
      membership.start_date = parsedStart;
      membership.approval_date = parsedStart;
    }

    if (dto.expiry_date !== undefined) {
      if (!isAdmin) {
        throw new ForbiddenException({
          message: 'Only authorized admins can update membership expiry date',
          code: 'FORBIDDEN_DATE_UPDATE',
        });
      }
      const parsedExpiry = new Date(dto.expiry_date);
      if (Number.isNaN(parsedExpiry.getTime())) {
        throw new BadRequestException({
          message: 'Invalid expiry_date provided',
          code: 'INVALID_EXPIRY_DATE',
        });
      }
      if (membership.start_date && parsedExpiry < membership.start_date) {
        throw new BadRequestException({
          message: 'Membership expiry date cannot be earlier than start date',
          code: 'INVALID_DATE_RANGE',
        });
      }
      membership.expiry_date = parsedExpiry;

      // Extending expiry into the future on a suspended/expired membership reactivates both membership & user login
      if (
        parsedExpiry.getTime() > Date.now() &&
        (membership.status === MembershipStatus.SUSPENDED ||
          membership.status === MembershipStatus.EXPIRED ||
          membership.status === MembershipStatus.CANCELLED)
      ) {
        membership.status = MembershipStatus.ACTIVE;
        membership.revoked_at = null;
        membership.revoked_reason = null;
        if (membership.user_id) {
          try {
            await this.dataSource.getRepository(UserEntity).update(
              { id: membership.user_id },
              { status: CommonStatus.ACTIVE, updated_by: actingUserId },
            );
          } catch (err) {
            console.warn('Could not reactivate user on membership expiry extension:', err);
          }
        }
      }
    }

    if (dto.membership_position !== undefined) {
      if (!isAdmin) {
        throw new ForbiddenException({
          message: 'Only authorized admins can assign or update membership positions',
          code: 'FORBIDDEN_POSITION_ASSIGNMENT',
        });
      }
      if (dto.membership_position && dto.membership_position.trim()) {
        const normalized = normalizeMembershipPosition(dto.membership_position);
        if (!normalized) {
          throw new BadRequestException({
            message: `Invalid membership position '${dto.membership_position}'. Must be one of the 25 official HRSJM positions.`,
            code: 'INVALID_MEMBERSHIP_POSITION',
            details: { position: dto.membership_position, allowed: MEMBERSHIP_POSITIONS },
          });
        }
        membership.membership_position = normalized;
      } else {
        membership.membership_position = null;
      }
    }

    if (dto.membership_number !== undefined) {
      if (!isAdmin) {
        throw new ForbiddenException({
          message: 'Only authorized admins can edit membership IDs',
          code: 'FORBIDDEN_MEMBERSHIP_ID_EDIT',
        });
      }
      const cleanNumber = dto.membership_number.trim().toUpperCase();
      if (!cleanNumber || !/^[A-Z0-9][A-Z0-9_-]{2,49}$/.test(cleanNumber)) {
        throw new BadRequestException({
          message: 'Membership ID must be 3-50 characters (letters, numbers, hyphens, underscores).',
          code: 'INVALID_MEMBERSHIP_NUMBER',
        });
      }
      const previousNumber = membership.membership_number?.trim().toUpperCase() || null;
      if (cleanNumber !== previousNumber) {
        const existingByNum = await this.memberships
          .createQueryBuilder('m')
          .where('UPPER(m.membership_number) = :cleanNumber', { cleanNumber })
          .andWhere('m.id != :id', { id: membership.id })
          .getOne();

        if (existingByNum) {
          throw new ConflictException({
            message: `Membership ID "${cleanNumber}" is already assigned to another member.`,
            code: 'DUPLICATE_MEMBERSHIP_NUMBER',
          });
        }

        const appData = (
          typeof membership.application_data === 'object' && membership.application_data !== null
            ? { ...membership.application_data }
            : {}
        ) as Record<string, any>;
        const retired = Array.isArray(appData.retired_membership_numbers)
          ? [...appData.retired_membership_numbers]
          : [];
        if (previousNumber && !retired.includes(previousNumber)) {
          retired.push(previousNumber);
        }
        appData.retired_membership_numbers = retired;
        appData.membership_number = cleanNumber;
        membership.application_data = appData;
        membership.membership_number = cleanNumber;
      }
    }

    if (dto.kit_fulfillment !== undefined) {
      const appData = (membership.application_data || {}) as Record<string, any>;
      membership.application_data = {
        ...appData,
        kit_fulfillment: {
          ...(appData.kit_fulfillment || {}),
          ...dto.kit_fulfillment,
          updated_at: new Date().toISOString(),
        },
      };
    }

    if (isAdmin && dto.expiry_date !== undefined) {
      if (dto.expiry_date) {
        const parsedExp = new Date(dto.expiry_date);
        if (!Number.isNaN(parsedExp.getTime())) {
          membership.expiry_date = parsedExp;
        }
      }
    }

    if (isAdmin && dto.status !== undefined) {
      const nextStatus = String(dto.status).toUpperCase().trim() as MembershipStatus;
      if (Object.values(MembershipStatus).includes(nextStatus)) {
        membership.status = nextStatus;
        if (nextStatus === MembershipStatus.INACTIVE || nextStatus === MembershipStatus.SUSPENDED) {
          membership.revoked_at = new Date();
        } else if (nextStatus === MembershipStatus.ACTIVE) {
          membership.revoked_at = null;
          membership.revoked_reason = null;
        }
      }
    }

    if (
      membership.status === MembershipStatus.ACTIVE &&
      membership.expiry_date &&
      new Date(membership.expiry_date).getTime() < Date.now()
    ) {
      membership.status = MembershipStatus.EXPIRED;
    }

    if (isAdmin && dto.payment_status !== undefined) {
      const normalizedPay = String(dto.payment_status).toUpperCase().trim();
      const isPaid = normalizedPay === 'PAID' || normalizedPay === 'SUCCESS';
      const appData = (membership.application_data || {}) as Record<string, any>;
      membership.application_data = {
        ...appData,
        payment_status: isPaid ? 'SUCCESS' : 'UNPAID',
        payment_completed: isPaid,
      };

      try {
        const existingPay = await this.payments.findOne({
          where: { membership_id: membership.id },
          order: { created_at: 'DESC' },
        });
        if (existingPay) {
          existingPay.payment_status = isPaid ? PaymentStatus.SUCCESS : PaymentStatus.PENDING;
          existingPay.payment_date = isPaid ? existingPay.payment_date || new Date() : null;
          existingPay.updated_by = actingUserId;
          await this.payments.save(existingPay);
        } else {
          const newPay = this.payments.create({
            membership_id: membership.id,
            user_id: membership.user_id,
            amount: Number(membership.category?.fee || 0),
            payment_method: isPaid ? 'ADMIN_MANUAL' : 'PENDING',
            payment_status: isPaid ? PaymentStatus.SUCCESS : PaymentStatus.PENDING,
            payment_date: isPaid ? new Date() : null,
            notes: isPaid ? 'Marked Paid by admin' : 'Marked Unpaid by admin',
            created_by: actingUserId,
            updated_by: actingUserId,
          });
          await this.payments.save(newPay);
        }
      } catch (payErr) {
        console.warn('Could not sync payment status on membership update:', payErr);
      }
    }

    membership.updated_by = actingUserId;
    const saved = await this.memberships.save(membership);

    await this.audit.record({
      event: 'membership.updated',
      actorId: actingUserId,
      entityType: 'memberships',
      entityId: saved.id,
      metadata: { changes: dto },
    });

    return this.enrichMembershipPaymentDetails(saved, saved.payment);
  }

  async updateKitFulfillment(
    id: string,
    dto: KitFulfillmentDto,
    actingUserId: string,
  ): Promise<MembershipEntity> {
    const membership = await this.getById(id, actingUserId, true);

    const appData = (membership.application_data || {}) as Record<string, any>;
    const personal = (appData.personal_details || {}) as Record<string, any>;
    const currentKit = (appData.kit_fulfillment || {}) as Record<string, any>;

    const defaultItems = [
      'Official Appointment Letter',
      'Membership Certificate',
      'Physical ID Card & Lanyard',
      'Car / Bike Sticker',
      'HRSJM Official T-Shirt',
    ];

    const updatedKit = {
      ...currentKit,
      ...dto,
      items: dto.items && dto.items.length > 0 ? dto.items : currentKit.items || defaultItems,
      delivery_address:
        dto.delivery_address ||
        currentKit.delivery_address ||
        [personal.address, personal.city, personal.state, personal.pincode].filter(Boolean).join(', ') ||
        'Registered Address',
      updated_at: new Date().toISOString(),
    };

    membership.application_data = {
      ...appData,
      kit_fulfillment: updatedKit,
    };
    membership.updated_by = actingUserId;

    const saved = await this.memberships.save(membership);

    await this.audit.record({
      event: 'membership.kit_fulfillment_updated',
      actorId: actingUserId,
      entityType: 'memberships',
      entityId: saved.id,
      metadata: { kit_fulfillment: updatedKit },
    });

    return this.enrichMembershipPaymentDetails(saved, saved.payment);
  }

  getPositions() {
    return MEMBERSHIP_POSITIONS_DATA;
  }

  async assignPosition(
    id: string,
    rawPosition: string,
    actingUserId: string,
    isAdmin = false,
  ): Promise<MembershipEntity> {
    if (!isAdmin) {
      throw new ForbiddenException({
        message: 'Only authorized admins can assign or update membership positions',
        code: 'FORBIDDEN_POSITION_ASSIGNMENT',
      });
    }

    const membership = await this.memberships.findOne({
      where: { id },
      relations: ['category', 'user'],
    });

    if (!membership) {
      throw new NotFoundException({
        message: 'Membership not found',
        code: 'MEMBERSHIP_NOT_FOUND',
        details: { id },
      });
    }

    const normalized = normalizeMembershipPosition(rawPosition);
    if (!normalized) {
      throw new BadRequestException({
        message: `Invalid membership position '${rawPosition}'. Must be one of the 25 official HRSJM positions.`,
        code: 'INVALID_MEMBERSHIP_POSITION',
        details: { position: rawPosition, allowed: MEMBERSHIP_POSITIONS },
      });
    }

    membership.membership_position = normalized;
    membership.updated_by = actingUserId;

    const saved = await this.memberships.save(membership);

    await this.audit.record({
      event: 'membership.position_assigned',
      actorId: actingUserId,
      entityType: 'memberships',
      entityId: saved.id,
      metadata: { membership_position: normalized },
    });

    return this.enrichMembershipPaymentDetails(saved, saved.payment);
  }

  async updateStatus(
    id: string,
    dto: UpdateMembershipStatusDto,
    actingUserId: string,
  ): Promise<MembershipEntity> {
    const membership = await this.memberships.findOne({
      where: { id },
      relations: ['category', 'user'],
    });

    if (!membership) {
      throw new NotFoundException({
        message: 'Membership not found',
        code: 'MEMBERSHIP_NOT_FOUND',
        details: { id },
      });
    }

    const previousStatus = membership.status;
    membership.status = dto.status;
    membership.updated_by = actingUserId;

    if (dto.admin_notes !== undefined) {
      membership.admin_notes = dto.admin_notes;
    }

    if (
      dto.status === MembershipStatus.INACTIVE ||
      dto.status === MembershipStatus.REVOKED ||
      dto.status === MembershipStatus.SUSPENDED ||
      dto.status === MembershipStatus.CANCELLED
    ) {
      membership.revoked_at = new Date();
      membership.revoked_reason = dto.rejection_reason || dto.admin_notes || null;
    }

    if (dto.membership_position !== undefined) {
      if (dto.membership_position && dto.membership_position.trim()) {
        const normalized = normalizeMembershipPosition(dto.membership_position);
        if (!normalized) {
          throw new BadRequestException({
            message: `Invalid membership position '${dto.membership_position}'. Must be one of the 25 official HRSJM positions.`,
            code: 'INVALID_MEMBERSHIP_POSITION',
            details: { position: dto.membership_position, allowed: MEMBERSHIP_POSITIONS },
          });
        }
        membership.membership_position = normalized;
      } else {
        membership.membership_position = null;
      }
    }

    if (dto.status === MembershipStatus.APPROVED || dto.status === MembershipStatus.ACTIVE) {
      const isSeekerApp =
        membership.membership_number?.startsWith('HRSJM-SEK') ||
        (membership.application_data as any)?.type === 'DONATION_SEEKER' ||
        (membership.application_data as any)?.membership_type === 'Donation Seeker';

      const isPendingApproval =
        dto.status === MembershipStatus.APPROVED &&
        (previousStatus === MembershipStatus.PENDING ||
          previousStatus === MembershipStatus.UNDER_REVIEW);

      if (!isSeekerApp) {
        const assignedPos = membership.membership_position;
        if (isPendingApproval && !assignedPos) {
          throw new BadRequestException({
            message: 'Position assignment is required before approving a membership application',
            code: 'MEMBERSHIP_POSITION_REQUIRED',
          });
        }
        if (assignedPos && !isValidMembershipPosition(assignedPos)) {
          membership.membership_position = assignedPos;
        }
      }
      const now = new Date();
      membership.approval_date = membership.approval_date || now;
      if (!membership.start_date) {
        membership.start_date = now;
      }
      const appData = (membership.application_data || {}) as Record<string, any>;
      const validityInfo = resolveMembershipValidityDays(
        membership.category?.name,
        appData.membership_type,
        appData.validity,
        membership.category?.validity_days || 365,
      );
      if (
        !membership.expiry_date ||
        (dto.status === MembershipStatus.ACTIVE && membership.expiry_date.getTime() <= now.getTime())
      ) {
        const baseDate = !membership.expiry_date ? membership.start_date : now;
        membership.expiry_date = new Date(
          baseDate.getTime() + validityInfo.validityDays * 24 * 60 * 60 * 1000,
        );
      }
      if (!membership.membership_number) {
        membership.membership_number = await this.generateMemberNumber();
      }
      if (!membership.referral_code) {
        membership.referral_code = await this.generateUniqueReferralCode();
      }
      if (!membership.qr_token) {
        membership.qr_token = randomBytes(24).toString('base64url');
      }
      membership.revoked_at = null;
      membership.revoked_reason = null;
      membership.rejection_reason = null;

      // Reactivate user in users table if previously deactivated
      if (membership.user_id) {
        try {
          await this.dataSource.getRepository(UserEntity).update(
            { id: membership.user_id },
            { status: CommonStatus.ACTIVE, updated_by: actingUserId },
          );
        } catch (uErr) {
          console.warn('Could not reactivate user status:', uErr);
        }
      }

      // Convert applicant to appropriate role (MEMBER or DONATION_SEEKER)
      if (membership.user_id) {
        try {
          const isSeekerApp =
            membership.membership_number?.startsWith('HRSJM-SEK') ||
            (membership.application_data as any)?.type === 'DONATION_SEEKER' ||
            (membership.application_data as any)?.membership_type === 'Donation Seeker';

          if (isSeekerApp) {
            await this.usersService.assignSeekerRole(membership.user_id);
          } else {
            await this.usersService.assignMemberRole(membership.user_id);
          }
        } catch (roleErr) {
          console.warn('Could not assign role to applicant:', roleErr);
        }
      }
    } else if (
      dto.status === MembershipStatus.INACTIVE ||
      dto.status === MembershipStatus.SUSPENDED ||
      dto.status === MembershipStatus.CANCELLED
    ) {
      // Deactivate user in users table and revoke all active refresh tokens so they cannot login
      if (membership.user_id) {
        try {
          await this.dataSource.getRepository(UserEntity).update(
            { id: membership.user_id },
            { status: CommonStatus.INACTIVE, updated_by: actingUserId },
          );
          await this.dataSource.getRepository(RefreshTokenEntity).update(
            { user_id: membership.user_id, revoked_at: IsNull() },
            { revoked_at: new Date() },
          );
        } catch (uErr) {
          console.warn('Could not suspend user account in database:', uErr);
        }
      }
    } else if (dto.status === MembershipStatus.REJECTED) {
      membership.rejection_reason = dto.rejection_reason ?? 'Application rejected by admin';
      try {
        const pendingRef = await this.referralsRepo.findOne({
          where: { referred_membership_id: membership.id, status: ReferralStatus.PENDING },
        });
        if (pendingRef) {
          pendingRef.status = ReferralStatus.REJECTED;
          await this.referralsRepo.save(pendingRef);
        }
      } catch (rErr) {
        console.warn('Could not update referral rejection status:', rErr);
      }
      // Deactivate user in users table and revoke active refresh tokens so applicant cannot login
      if (membership.user_id) {
        try {
          await this.dataSource.getRepository(UserEntity).update(
            { id: membership.user_id },
            { status: CommonStatus.INACTIVE, updated_by: actingUserId },
          );
          await this.dataSource.getRepository(RefreshTokenEntity).update(
            { user_id: membership.user_id, revoked_at: IsNull() },
            { revoked_at: new Date() },
          );
        } catch (uErr) {
          console.warn('Could not deactivate rejected user account:', uErr);
        }
      }
    }

    const saved = await this.memberships.save(membership);

    // Apply free renewal if this membership was referred by another member
    if (saved.status === MembershipStatus.APPROVED || saved.status === MembershipStatus.ACTIVE) {
      await this.applyFreeRenewalForReferral(saved, actingUserId);
    }

    await this.audit.record({
      event: 'membership.status_updated',
      actorId: actingUserId,
      entityType: 'memberships',
      entityId: saved.id,
      metadata: {
        status: saved.status,
        membershipNumber: saved.membership_number,
        rejectionReason: saved.rejection_reason,
      },
    });

    // Real-time notification on status change
    if (saved.status === MembershipStatus.APPROVED || saved.status === MembershipStatus.ACTIVE) {
      await this.notifications.sendToUser(
        saved.user_id,
        'Membership Approved! 🎉',
        `Congratulations! Your membership #${saved.membership_number} has been approved and is now active.`,
        actingUserId,
      );
    } else if (saved.status === MembershipStatus.UNDER_REVIEW) {
      await this.notifications.sendToUser(
        saved.user_id,
        'Application Under Review ⏳',
        'Your membership application is currently under review by our administration team.',
        actingUserId,
      );
    } else if (saved.status === MembershipStatus.SUSPENDED) {
      await this.notifications.sendToUser(
        saved.user_id,
        'Account Suspended',
        'Your membership account has been suspended by an administrator. Please contact the HRSJM office.',
        actingUserId,
      );
    } else if (saved.status === MembershipStatus.REJECTED) {
      await this.notifications.sendToUser(
        saved.user_id,
        'Membership Application Update',
        `Your membership application was not approved. Reason: ${saved.rejection_reason || 'Incomplete details'}.`,
        actingUserId,
      );
    }

    // Dispatch official email notification on status change (Approved, Rejected, Under Review)
    try {
      const appData = (saved.application_data || {}) as Record<string, any>;
      const recipientEmail = saved.user?.email || appData.email;
      const recipientName = saved.user?.full_name || appData.full_name || 'Member';

      if (recipientEmail && recipientEmail.includes('@')) {
        this.mailService
          .sendMembershipStatusUpdateEmail({
            memberName: recipientName,
            memberEmail: recipientEmail,
            membershipNumber: saved.membership_number || `APP-${saved.id.slice(0, 8).toUpperCase()}`,
            categoryName: saved.category?.name || appData.package_name,
            status: saved.status as any,
            validFrom: saved.start_date || undefined,
            validUntil: saved.expiry_date || undefined,
            rejectionReason: saved.rejection_reason || undefined,
            notes: saved.admin_notes || undefined,
          })
          .catch((mailErr) => {
            console.error(`[MembershipsService] Failed to send status update email: ${mailErr.message}`);
          });
      }
    } catch (mailErr) {
      console.warn('Error initiating membership status update email:', mailErr);
    }

    if (saved.user) {
      delete (saved.user as { password_hash?: string }).password_hash;
    }

    return saved;
  }

  async adminResetPassword(
    id: string,
    dto: AdminResetPasswordDto,
    actingUserId: string,
  ): Promise<{ success: boolean; message: string; reset_token?: string; user_id: string; member_name: string }> {
    const membership = await this.memberships.findOne({
      where: { id },
      relations: ['user'],
    });

    if (!membership || !membership.user) {
      throw new NotFoundException({
        message: 'Membership or linked user account not found',
        code: 'MEMBER_NOT_FOUND',
        details: { id },
      });
    }

    const user = membership.user;

    if (dto?.new_password) {
      const password_hash = await bcrypt.hash(dto.new_password, 10);
      await this.dataSource.getRepository(UserEntity).update(
        { id: user.id },
        { password_hash, updated_by: actingUserId },
      );

      // Invalidate existing sessions
      await this.dataSource.getRepository(RefreshTokenEntity).update(
        { user_id: user.id, revoked_at: IsNull() },
        { revoked_at: new Date() },
      );

      await this.audit.record({
        event: 'membership.password_reset_by_admin',
        actorId: actingUserId,
        entityType: 'memberships',
        entityId: membership.id,
        metadata: {
          user_id: user.id,
          method: 'direct_password_set',
          membershipNumber: membership.membership_number,
        },
      });

      await this.notifications.sendToUser(
        user.id,
        'Password Updated',
        'Your account password was updated by an administrator. Please log in with your new password.',
        actingUserId,
      );

      if (user.email && user.email.includes('@')) {
        this.mailService
          .sendAdminPasswordResetEmail({
            recipientName: user.full_name || 'Member',
            recipientEmail: user.email,
            temporaryPassword: dto.new_password,
            resetDate: new Date(),
          })
          .catch((mailErr) => {
            console.error(`[MembershipsService] Failed to send temporary password email: ${mailErr.message}`);
          });
      }

      return {
        success: true,
        message: `Password has been reset successfully in the database for ${user.full_name || 'member'}.`,
        user_id: user.id,
        member_name: user.full_name || 'Member',
      };
    }

    // Generate secure password reset token in database
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');

    await this.dataSource.getRepository(PasswordResetTokenEntity).insert({
      user_id: user.id,
      token_hash: tokenHash,
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
    });

    await this.audit.record({
      event: 'membership.password_reset_requested_by_admin',
      actorId: actingUserId,
      entityType: 'memberships',
      entityId: membership.id,
      metadata: {
        user_id: user.id,
        method: 'reset_token',
        membershipNumber: membership.membership_number,
      },
    });

    await this.notifications.sendToUser(
      user.id,
      'Password Reset Initiated',
      'A secure password reset request was initiated by an administrator.',
      actingUserId,
    );

    return {
      success: true,
      message: `Password reset token generated and saved in database for ${user.full_name || 'member'}.`,
      reset_token: rawToken,
      user_id: user.id,
      member_name: user.full_name || 'Member',
    };
  }

  async getDocuments(
    id: string,
    actingUserId: string,
    isAdmin = false,
  ): Promise<{ membership_id: string; documents: unknown[] }> {
    const membership = await this.getById(id, actingUserId, isAdmin);
    const dbDocs = await this.documentsService.findByRelatedEntity(
      RelatedEntityType.MEMBERSHIP,
      id,
    );

    const appData = (membership.application_data as Record<string, any>) || {};
    const appDocs = Array.isArray(appData.documents) ? appData.documents : [];

    const normalizeDocType = (name: string, fileName: string, path: string): string => {
      const s = `${name} ${fileName} ${path}`.toLowerCase();
      if (s.includes('signature') || s.includes('sign')) return 'SIGNATURE';
      if (s.includes('payment') || s.includes('screenshot') || s.includes('receipt') || s.includes('utr') || s.includes('transaction')) return 'PAYMENT_SCREENSHOT';
      if (s.includes('photograph') || s.includes('photo') || s.includes('avatar') || s.includes('profile')) return 'PHOTOGRAPH';
      if (s.includes('aadhar') || s.includes('aadhaar') || s.includes('identity') || s.includes('id_proof') || s.includes('id-proof') || s.includes('pan') || s.includes('passport')) return 'AADHAAR_CARD';
      if (s.includes('address') || s.includes('electricity') || s.includes('bill') || s.includes('rent') || s.includes('residence') || s.includes('domicile')) return 'ELECTRICITY_BILL';
      if (s.includes('qualification') || s.includes('degree') || s.includes('marksheet') || s.includes('certificate') || s.includes('education')) return 'QUALIFICATION';
      return name.toLowerCase().trim();
    };

    const virtualVerifications = (appData.document_verifications as Record<string, any>) || {};
    const seenCategories = new Set<string>();
    const seenPaths = new Set<string>();
    const combined: any[] = [];

    // Prioritize official documents recorded in DB
    for (const d of dbDocs) {
      const cat = normalizeDocType(d.document_name || '', d.file_name || '', d.storage_path || '');
      const pathKey = (d.storage_path || d.file_name || '').toLowerCase().replace(/\\/g, '/').split('/').pop() || '';
      seenCategories.add(cat);
      if (pathKey) seenPaths.add(pathKey);
      combined.push({
        ...d,
        document_slot: cat,
        verification_status: d.verification_status || DocumentVerificationStatus.PENDING,
        rejection_remarks: d.rejection_remarks || null,
        reviewed_by: d.reviewed_by || null,
        reviewed_at: d.reviewed_at || null,
      });
    }

    // Only supplement with appDocs if category and filename are not already present
    for (const doc of appDocs) {
      const name = (doc.title || doc.name || doc.type || 'Membership Document').trim();
      const rawUri = doc.fileUri || doc.uri || doc.url || doc.file_url || doc.storage_path || '';
      const cat = normalizeDocType(name, doc.fileName || doc.file_name || '', rawUri);
      const pathKey = (rawUri || doc.fileName || '').toLowerCase().replace(/\\/g, '/').split('/').pop() || '';

      if (!seenCategories.has(cat) && (!pathKey || !seenPaths.has(pathKey))) {
        seenCategories.add(cat);
        if (pathKey) seenPaths.add(pathKey);
        const normalizedStorage = rawUri.startsWith('uploads/') ? `/${rawUri}` : rawUri;
        const docId = doc.id || `appdoc-${membership.id}-${cat.toLowerCase()}`;
        const vState = virtualVerifications[docId] || {};

        combined.push({
          id: docId,
          document_name: name,
          document_slot: cat,
          document_type: DocumentType.MEMBERSHIP_DOCUMENT,
          file_name: doc.fileName || doc.file_name || `${name.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`,
          mime_type: doc.mimeType || (normalizedStorage.startsWith('data:image') ? 'image/jpeg' : 'application/pdf'),
          file_size: typeof doc.fileSize === 'number' ? doc.fileSize : 1572864,
          storage_path: normalizedStorage,
          uri: normalizedStorage,
          user_id: membership.user_id,
          created_at: membership.created_at,
          verification_status: vState.verification_status || doc.verification_status || DocumentVerificationStatus.PENDING,
          rejection_remarks: vState.rejection_remarks ?? doc.rejection_remarks ?? null,
          reviewed_by: vState.reviewed_by ?? null,
          reviewed_at: vState.reviewed_at ?? null,
        });
      }
    }

    const avatarCandidate =
      appData.avatar ||
      appData.personal_details?.avatar ||
      (membership.user as any)?.avatar;

    if (avatarCandidate && !seenCategories.has('PHOTOGRAPH')) {
      const normalizedAvatar = avatarCandidate.startsWith('uploads/') ? `/${avatarCandidate}` : avatarCandidate;
      const avatarId = `avatar-${membership.id}`;
      const vState = virtualVerifications[avatarId] || {};
      combined.push({
        id: avatarId,
        document_name: 'Recent Passport Size Photograph',
        document_slot: 'PHOTOGRAPH',
        document_type: DocumentType.MEMBERSHIP_DOCUMENT,
        file_name: 'applicant_photograph.jpg',
        mime_type: 'image/jpeg',
        file_size: 524288,
        storage_path: normalizedAvatar,
        uri: normalizedAvatar,
        user_id: membership.user_id,
        created_at: membership.created_at,
        verification_status: vState.verification_status || DocumentVerificationStatus.PENDING,
        rejection_remarks: vState.rejection_remarks ?? null,
        reviewed_by: vState.reviewed_by ?? null,
        reviewed_at: vState.reviewed_at ?? null,
      });
    }

    return {
      membership_id: id,
      documents: combined,
    };
  }

  async verifyDocument(
    membershipId: string,
    docId: string,
    dto: VerifyMembershipDocumentDto,
    adminUserId: string,
  ): Promise<{ membership_id: string; document_id: string; verification_status: string; rejection_remarks: string | null }> {
    const membership = await this.memberships.findOne({ where: { id: membershipId } });
    if (!membership) {
      throw new NotFoundException('Membership application not found');
    }

    if (dto.status === 'REJECTED' && (!dto.rejection_remarks || !dto.rejection_remarks.trim())) {
      throw new BadRequestException('Rejection remarks are required when rejecting a document.');
    }

    const remarks = dto.status === 'REJECTED' ? dto.rejection_remarks!.trim() : null;
    const targetStatus =
      dto.status === 'APPROVED'
        ? DocumentVerificationStatus.APPROVED
        : DocumentVerificationStatus.REJECTED;

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(docId);
    if (isUuid) {
      const updated = await this.documentsService.updateVerificationStatus(
        docId,
        targetStatus,
        remarks,
        adminUserId,
      );
      return {
        membership_id: membershipId,
        document_id: updated.id,
        verification_status: updated.verification_status,
        rejection_remarks: updated.rejection_remarks,
      };
    }

    // Legacy virtual document (appdoc- / avatar-): store verification state in application_data.document_verifications
    const appData = ((membership.application_data as Record<string, any>) || {});
    const verifications = (appData.document_verifications as Record<string, any>) || {};
    verifications[docId] = {
      verification_status: targetStatus,
      rejection_remarks: remarks,
      reviewed_by: adminUserId,
      reviewed_at: new Date().toISOString(),
    };
    membership.application_data = {
      ...appData,
      document_verifications: verifications,
    };
    await this.memberships.save(membership);

    return {
      membership_id: membershipId,
      document_id: docId,
      verification_status: targetStatus,
      rejection_remarks: remarks,
    };
  }

  async resubmitDocument(
    membershipId: string,
    docId: string,
    dto: ResubmitMembershipDocumentDto,
    actingUserId: string,
    isAdmin = false,
  ): Promise<{ membership_id: string; document: unknown }> {
    const membership = await this.getById(membershipId, actingUserId, isAdmin);

    const allowedExt = /\.(pdf|jpg|jpeg|png|webp)$/i;
    const allowedMime = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (
      (dto.mime_type && !allowedMime.includes(dto.mime_type.toLowerCase())) &&
      !allowedExt.test(dto.file_name || '')
    ) {
      throw new BadRequestException('Only PDF, JPG, and PNG documents are supported.');
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(docId);
    let docTitle = dto.document_name || 'Membership Document';

    if (isUuid) {
      try {
        const existingDoc = await this.documentsService.getById(docId, actingUserId, isAdmin);
        docTitle = dto.document_name || existingDoc.document_name;
        await this.documentsService.archive(docId, actingUserId, isAdmin);
      } catch {
        // Ignore if already archived
      }
    } else {
      // Clear virtual verification entry so resubmitted document starts as PENDING
      const appData = ((membership.application_data as Record<string, any>) || {});
      if (appData.document_verifications && appData.document_verifications[docId]) {
        delete appData.document_verifications[docId];
        membership.application_data = { ...appData };
        await this.memberships.save(membership);
      }
    }

    const userNumber =
      'USER' +
      (membership.user_id.replace(/\D/g, '').slice(-4) ||
        membership.user_id.slice(0, 8).toUpperCase());
    const appNumber =
      membership.membership_number || `APP-${membership.id.slice(0, 8).toUpperCase()}`;

    const savedDoc = await this.documentsService.saveDocumentToApplicationFolder({
      userId: membership.user_id,
      applicationNumber: appNumber,
      userNumber,
      documentName: docTitle,
      documentType: DocumentType.MEMBERSHIP_DOCUMENT,
      relatedEntityType: RelatedEntityType.MEMBERSHIP,
      relatedEntityId: membership.id,
      fileName: dto.file_name,
      dataUriOrBuffer: dto.file_uri,
      actingUserId,
    });

    return {
      membership_id: membershipId,
      document: savedDoc ?? {
        id: docId,
        document_name: docTitle,
        file_name: dto.file_name,
        verification_status: DocumentVerificationStatus.PENDING,
        rejection_remarks: null,
      },
    };
  }

  async getPaymentHistory(
    id: string,
    actingUserId: string,
    isAdmin = false,
  ): Promise<{ membership_id: string; payments: unknown[] }> {
    await this.getById(id, actingUserId, isAdmin);
    const history = await this.payments.find({
      where: { membership_id: id },
      relations: ['receipt'],
      order: { created_at: 'DESC' },
    });
    return {
      membership_id: id,
      payments: history,
    };
  }

  async getDigitalId(membershipNumber: string): Promise<Record<string, unknown>> {
    const membership = await this.findByMembershipNumber(membershipNumber);
    const isAdmin = await this.isUserAdmin(membership.user_id);
    const expiryDate = isAdmin ? null : membership.expiry_date;
    return {
      membershipNumber: membership.membership_number,
      category: membership.category ? { id: membership.category.id, name: membership.category.name, code: membership.category.code } : null,
      status: membership.status,
      startDate: membership.start_date,
      expiryDate,
      isLifetime: isAdmin || !expiryDate,
      memberName: membership.user?.full_name || 'Member',
      mobileNumber: membership.user?.mobile_number,
      email: membership.user?.email,
      personalDetails: (membership.application_data as Record<string, unknown>)?.personal_details || null,
    };
  }

  async verifyPublicByTokenOrId(
    tokenOrId: string,
    isManualId = false,
  ): Promise<{
    status: 'ACTIVE' | 'EXPIRED' | 'REVOKED';
    photo: string | null;
    name: string;
    id: string;
    role: string;
    designation: string;
    expiry: string | null;
    isLifetime: boolean;
    joinedOn: string | null;
    state: string | null;
    district: string | null;
  }> {
    const cleaned = (tokenOrId || '').trim();
    if (!cleaned) {
      throw new NotFoundException({
        message: 'Verification token or membership ID is required',
        code: 'INVALID_VERIFICATION_INPUT',
      });
    }

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleaned);

    let membership: MembershipEntity | null = null;
    if (isUuid && !isManualId) {
      membership = await this.memberships.findOne({
        where: [{ id: cleaned }, { user_id: cleaned }],
        relations: ['category', 'user'],
        order: { created_at: 'DESC' },
      });
    } else {
      const qb = this.memberships
        .createQueryBuilder('m')
        .leftJoinAndSelect('m.category', 'category')
        .leftJoinAndSelect('m.user', 'user');

      if (isManualId) {
        qb.where('LOWER(m.membership_number) = LOWER(:q)', { q: cleaned });
      } else {
        qb.where('LOWER(m.qr_token) = LOWER(:q) OR LOWER(m.membership_number) = LOWER(:q)', {
          q: cleaned,
        });
      }

      membership = await qb.orderBy('m.created_at', 'DESC').getOne();
    }

    // Fallback for Admin/Staff/Member ID cards formatted as HRSJM-<8-char User UUID prefix>
    if (!membership) {
      const prefixMatch = cleaned.match(/^HRSJM-([0-9a-f]{8})$/i);
      if (prefixMatch) {
        const prefix = prefixMatch[1].toUpperCase();
        const user = await this.dataSource
          .getRepository(UserEntity)
          .createQueryBuilder('u')
          .leftJoinAndSelect('u.user_roles', 'ur')
          .leftJoinAndSelect('ur.role', 'role')
          .where('UPPER(LEFT(CAST(u.id AS text), 8)) = :prefix', { prefix })
          .getOne();

        if (user) {
          // Check if this user also has a membership record
          membership = await this.memberships.findOne({
            where: { user_id: user.id },
            relations: ['category', 'user'],
            order: { created_at: 'DESC' },
          });

          if (!membership) {
            const roleNames = (user.user_roles || [])
              .map((ur) => ur.role?.name)
              .filter(Boolean) as string[];
            const isAdmin = roleNames.some((r) => {
              const upper = r.toUpperCase();
              return upper === 'ADMIN' || upper === 'SUPER_ADMIN';
            });
            const primaryRole = isAdmin
              ? roleNames.find((r) => r.toUpperCase() === 'SUPER_ADMIN')
                ? 'Super Admin'
                : 'Admin'
              : roleNames[0] || 'Official Member';

            const userStatus = String(user.status || '').toUpperCase();
            const computedUserStatus: 'ACTIVE' | 'EXPIRED' | 'REVOKED' =
              userStatus === 'ACTIVE' ? 'ACTIVE' : 'REVOKED';

            return {
              status: computedUserStatus,
              photo: user.avatar || null,
              name: user.full_name || 'HRSJM Official',
              id: `HRSJM-${String(user.id).slice(0, 8).toUpperCase()}`,
              role: primaryRole,
              designation: primaryRole,
              expiry: null,
              isLifetime: isAdmin,
              joinedOn: user.created_at
                ? new Date(user.created_at).toISOString()
                : null,
              state: null,
              district: null,
            };
          }
        }
      }
    }

    if (!membership) {
      throw new NotFoundException({
        message: 'No matching HRSJM member record found',
        code: 'MEMBERSHIP_NOT_FOUND',
      });
    }

    const isAdmin = await this.isUserAdmin(membership.user_id);

    let computedStatus: 'ACTIVE' | 'EXPIRED' | 'REVOKED' = 'ACTIVE';
    if (
      membership.status === MembershipStatus.REVOKED ||
      membership.status === MembershipStatus.SUSPENDED ||
      membership.status === MembershipStatus.CANCELLED ||
      membership.status === MembershipStatus.REJECTED ||
      membership.revoked_at !== null
    ) {
      computedStatus = 'REVOKED';
    } else if (
      !isAdmin &&
      (membership.status === MembershipStatus.EXPIRED ||
        (membership.expiry_date && new Date(membership.expiry_date) < new Date()))
    ) {
      computedStatus = 'EXPIRED';
    } else if (
      membership.status !== MembershipStatus.ACTIVE &&
      membership.status !== MembershipStatus.APPROVED
    ) {
      computedStatus = 'REVOKED';
    }

    const appData = (membership.application_data || {}) as Record<string, any>;
    const photo =
      membership.user?.avatar ||
      (typeof appData.photo_url === 'string' ? appData.photo_url : null) ||
      null;

    const joinedDate =
      membership.start_date ||
      membership.approval_date ||
      membership.applied_at ||
      membership.created_at ||
      null;

    const designation =
      membership.membership_position ||
      (typeof appData.applied_post_name === 'string' ? appData.applied_post_name : '') ||
      membership.category?.name ||
      (typeof appData.membership_type === 'string' ? appData.membership_type : '') ||
      'Member';

    const effectiveExpiry = isAdmin
      ? null
      : membership.expiry_date
        ? new Date(membership.expiry_date).toISOString()
        : null;

    return {
      status: computedStatus,
      photo,
      name: membership.user?.full_name || appData.full_name || 'HRSJM Member',
      id: membership.membership_number || membership.id,
      role: membership.category?.name || appData.membership_type || designation,
      designation,
      expiry: effectiveExpiry,
      isLifetime: isAdmin || !membership.expiry_date,
      joinedOn: joinedDate ? new Date(joinedDate).toISOString() : null,
      state: typeof appData.state === 'string' ? appData.state : null,
      district: typeof appData.district === 'string' ? appData.district : null,
    };
  }

  async validateMembership(membershipNumber: string): Promise<Record<string, unknown>> {
    const membership = await this.findByMembershipNumber(membershipNumber);
    const isAdmin = await this.isUserAdmin(membership.user_id);
    const valid = isAdmin ? membership.status === MembershipStatus.ACTIVE : this.isCurrentlyValid(membership);
    const expiryDate = isAdmin ? null : membership.expiry_date;
    return {
      valid,
      status: membership.status,
      category: membership.category?.name || 'Standard',
      expiryDate,
      isLifetime: isAdmin || !expiryDate,
      memberName: membership.user?.full_name || 'Member',
      checkedAt: new Date().toISOString(),
    };
  }

  private async isUserAdmin(userId: string): Promise<boolean> {
    if (!userId) return false;
    const userRoles = await this.dataSource
      .getRepository(UserRoleEntity)
      .find({ where: { user_id: userId }, relations: ['role'] });
    return userRoles.some((ur) => {
      const name = ur.role?.name?.toUpperCase();
      return name === 'ADMIN' || name === 'SUPER_ADMIN';
    });
  }

  async findByMembershipNumber(membershipNumber: string): Promise<MembershipEntity> {
    const clean = (membershipNumber || '').trim();
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);

    let membership: MembershipEntity | null = null;
    if (isUuid) {
      membership = await this.memberships.findOne({
        where: [{ id: clean }, { user_id: clean }],
        relations: ['category', 'user'],
        order: { created_at: 'DESC' },
      });
    } else if (clean) {
      membership = await this.memberships
        .createQueryBuilder('m')
        .leftJoinAndSelect('m.category', 'category')
        .leftJoinAndSelect('m.user', 'user')
        .where('LOWER(m.membership_number) = LOWER(:num)', { num: clean })
        .orderBy('m.created_at', 'DESC')
        .getOne();
    }

    if (!membership) {
      throw new NotFoundException({
        message: `Membership ${membershipNumber} not found`,
        code: 'MEMBERSHIP_NOT_FOUND',
        details: { membership_number: membershipNumber },
      });
    }
    return membership;
  }

  private isCurrentlyValid(membership: MembershipEntity): boolean {
    if (membership.status !== MembershipStatus.ACTIVE) {
      return false;
    }
    if (!membership.expiry_date) {
      return true; // Lifetime
    }
    return new Date(membership.expiry_date) >= new Date();
  }

  async previewNextMemberNumber(after?: string): Promise<{ membership_number: string }> {
    let minAfter = 0;
    if (after && typeof after === 'string') {
      const m = after.trim().toUpperCase().match(/(\d+)$/);
      if (m) {
        const parsed = parseInt(m[1], 10);
        if (!isNaN(parsed)) minAfter = parsed;
      }
    }
    const membership_number = await this.generateMemberNumber(minAfter);
    return { membership_number };
  }

  private async generateMemberNumber(minAfter = 0): Promise<string> {
    try {
      const allMembers = await this.memberships
        .createQueryBuilder('m')
        .select(['m.id', 'm.membership_number', 'm.application_data'])
        .getRawMany();

      let maxNum = minAfter;
      for (const row of allMembers) {
        const val = row.m_membership_number || row.membership_number;
        if (val && typeof val === 'string' && val.startsWith('HRSJM-') && !val.startsWith('HRSJM-SEK')) {
          const num = parseInt(val.replace('HRSJM-', ''), 10);
          if (!isNaN(num) && num > maxNum) {
            maxNum = num;
          }
        }
        let appData = row.m_application_data || row.application_data;
        if (typeof appData === 'string') {
          try {
            appData = JSON.parse(appData);
          } catch { }
        }
        const appVal = appData?.application_id || appData?.applicationId || appData?.membership_number;
        const candidatesToCheck = [
          appVal,
          ...(Array.isArray(appData?.retired_membership_numbers)
            ? appData.retired_membership_numbers
            : []),
        ];
        for (const item of candidatesToCheck) {
          if (item && typeof item === 'string' && item.startsWith('HRSJM-') && !item.startsWith('HRSJM-SEK')) {
            const num = parseInt(item.replace('HRSJM-', ''), 10);
            if (!isNaN(num) && num > maxNum) {
              maxNum = num;
            }
          }
        }
      }

      // If user already had/saw HRSJM-00003 and there are existing membership records, ensure next number is at least 4
      if (maxNum < 3 && allMembers.length >= 2) {
        maxNum = Math.max(maxNum, 3);
      }

      let nextNum = maxNum + 1;
      let candidate = `HRSJM-${String(nextNum).padStart(5, '0')}`;
      while (await this.memberships.findOne({ where: { membership_number: candidate } })) {
        nextNum++;
        candidate = `HRSJM-${String(nextNum).padStart(5, '0')}`;
      }
      return candidate;
    } catch {
      return `HRSJM-${String(Date.now()).slice(-5)}`;
    }
  }

  async getRenewalHistory(
    id: string,
    actingUserId: string,
    isAdmin = false,
  ): Promise<{ membership_id: string; renewals: RenewalRequestEntity[] }> {
    await this.getById(id, actingUserId, isAdmin);
    const history = await this.renewals.find({
      where: { membership_id: id },
      order: { created_at: 'DESC' },
    });
    return {
      membership_id: id,
      renewals: history,
    };
  }

  async checkDuplicate(
    email?: string,
    phone?: string,
    membershipNumber?: string,
    excludeId?: string,
  ): Promise<{
    isDuplicate: boolean;
    field?: 'email' | 'phone' | 'both' | 'membership_number';
    message?: string;
    existingStatus?: string;
    membershipNumber?: string;
  }> {
    if (membershipNumber && membershipNumber.trim()) {
      const cleanId = membershipNumber.trim().toUpperCase();
      const qb = this.memberships
        .createQueryBuilder('m')
        .where('UPPER(m.membership_number) = :cleanId', { cleanId });
      if (excludeId && excludeId.trim()) {
        qb.andWhere('m.id != :excludeId', { excludeId: excludeId.trim() });
      }
      const existingByNum = await qb.getOne();
      if (existingByNum) {
        return {
          isDuplicate: true,
          field: 'membership_number',
          message: `Membership ID "${cleanId}" is already assigned to another member.`,
          existingStatus: existingByNum.status,
          membershipNumber: existingByNum.membership_number || cleanId,
        };
      }
    }
    const cleanPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '';
    const cleanEmail = email ? email.trim().toLowerCase() : '';

    let userByPhone: UserEntity | null = null;
    let userByEmail: UserEntity | null = null;

    if (cleanPhone && cleanPhone.length === 10) {
      userByPhone = await this.usersService.findByLoginIdentifier(cleanPhone);
    }
    if (cleanEmail && cleanEmail.includes('@')) {
      userByEmail = await this.usersService.findByLoginIdentifier(cleanEmail);
    }

    const targetUserIds = new Set<string>();
    if (userByPhone) targetUserIds.add(userByPhone.id);
    if (userByEmail) targetUserIds.add(userByEmail.id);

    if (targetUserIds.size > 0) {
      const activeOrPending = await this.memberships.findOne({
        where: {
          user_id: In([...targetUserIds]),
          status: In([
            MembershipStatus.PENDING,
            MembershipStatus.UNDER_REVIEW,
            MembershipStatus.APPROVED,
            MembershipStatus.ACTIVE,
          ]),
        },
        order: { created_at: 'DESC' },
      });

      if (activeOrPending) {
        const isBoth = Boolean(userByPhone && userByEmail && userByPhone.id === userByEmail.id);
        const field = isBoth ? 'both' : (userByPhone ? 'phone' : 'email');
        const isApproved =
          activeOrPending.status === MembershipStatus.ACTIVE ||
          activeOrPending.status === MembershipStatus.APPROVED;
        const msg = isApproved
          ? `An active membership already exists with this ${field === 'both' ? 'mobile number and email' : (field === 'phone' ? 'mobile number' : 'email')}.`
          : `A membership application with this ${field === 'both' ? 'mobile number and email' : (field === 'phone' ? 'mobile number' : 'email')} has already been submitted and is currently pending review.`;

        return {
          isDuplicate: true,
          field,
          message: msg,
          existingStatus: activeOrPending.status,
        };
      }

      if (userByPhone && userByEmail && userByPhone.id !== userByEmail.id) {
        return {
          isDuplicate: true,
          field: 'email',
          message: 'This email is already registered to another account. Please use your own email address.',
        };
      }

      // Check if user account already exists with phone or email
      if (userByPhone || userByEmail) {
        const isBoth = Boolean(userByPhone && userByEmail);
        const field = isBoth ? 'both' : (userByPhone ? 'phone' : 'email');
        return {
          isDuplicate: true,
          field,
          message: `An account is already registered with this ${field === 'both' ? 'mobile number and email' : (field === 'phone' ? 'mobile number' : 'email')}.`,
        };
      }
    }

    return { isDuplicate: false };
  }

  /**
   * Generates a unique 6-digit numeric referral code (e.g. 100000 to 999999).
   */
  async generateUniqueReferralCode(): Promise<string> {
    for (let i = 0; i < 20; i++) {
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      const existing = await this.memberships.findOne({
        where: { referral_code: code },
      });
      if (!existing) {
        return code;
      }
    }
    return Math.random().toString(36).substring(2, 8).toUpperCase();
  }

  /**
   * Returns official referral reward tiers and rules.
   */
  getReferralTiers() {
    return {
      title: 'Free Renewal by Referral Scheme',
      description: 'Introduce new members into official units and council posts to earn up to 5 years of free membership renewal.',
      tiers: OFFICIAL_REFERRAL_TIERS,
      rules: [
        'There is no need to wait for the renewal period to arrive. Renewal can be processed anytime.',
        'When you introduce a new member, your unique 6-digit Referral Code is submitted with their application.',
        'Once their application is approved by HRSJM administration, your membership validity is extended automatically.',
        'If you introduce new members multiple times within a year, you receive a free renewal each time, and an updated ID card will be issued every time.',
      ],
    };
  }

  /**
   * Verifies a 6-digit referral code or membership number before application submission.
   */
  async verifyReferralCode(code: string): Promise<{
    valid: boolean;
    referral_code: string;
    referrer_name?: string;
    membership_number?: string;
    message: string;
  }> {
    if (!code || !code.trim()) {
      return {
        valid: false,
        referral_code: code,
        message: 'Referral code cannot be empty.',
      };
    }

    const cleanCode = code.trim().toUpperCase();
    const referrer = await this.memberships.findOne({
      where: [
        { referral_code: cleanCode },
        { membership_number: cleanCode },
      ],
      relations: ['user', 'category'],
    });

    if (!referrer) {
      return {
        valid: false,
        referral_code: cleanCode,
        message: 'Invalid referral code. Member not found.',
      };
    }

    const activeStatuses: MembershipStatus[] = [MembershipStatus.ACTIVE, MembershipStatus.APPROVED];
    if (!activeStatuses.includes(referrer.status)) {
      return {
        valid: false,
        referral_code: cleanCode,
        message: 'Referral code belongs to an inactive or unapproved membership.',
      };
    }

    const memberName = referrer.user?.full_name || 'Registered Member';
    return {
      valid: true,
      referral_code: referrer.referral_code || cleanCode,
      referrer_name: memberName,
      membership_number: referrer.membership_number || undefined,
      message: `Verified: Referred by ${memberName} (${referrer.membership_number || cleanCode})`,
    };
  }

  /**
   * Public status lookup for member renewal verification (by membership number, registered phone, or referral code).
   */
  async verifyMemberStatusForRenewal(query: string): Promise<{
    found: boolean;
    membership_id?: string;
    membership_number?: string | null;
    member_name?: string;
    category_name?: string;
    status?: string;
    start_date?: string | null;
    expiry_date?: string | null;
    is_valid?: boolean;
    is_expired?: boolean;
    days_remaining?: number;
    days_overdue?: number;
    referral_code?: string | null;
    renewal_fee?: number;
    renewal_sequence?: number;
    eligible_for_free_renewal?: boolean;
    message: string;
  }> {
    if (!query || !query.trim()) {
      return {
        found: false,
        message: 'Please enter a valid Membership ID or registered mobile number.',
      };
    }

    const clean = query.trim();
    const cleanUpper = clean.toUpperCase();
    const digitsOnly = clean.replace(/\D/g, '');

    const qb = this.memberships
      .createQueryBuilder('m')
      .leftJoinAndSelect('m.user', 'u')
      .leftJoinAndSelect('m.category', 'c')
      .where('m.membership_number ILIKE :q', { q: cleanUpper })
      .orWhere('m.referral_code = :qExact', { qExact: cleanUpper });

    if (digitsOnly.length >= 10) {
      qb.orWhere('u.mobile_number LIKE :phone', { phone: `%${digitsOnly.slice(-10)}%` });
    }
    if (/^\d{1,6}$/.test(clean)) {
      qb.orWhere('m.membership_number ILIKE :padded', {
        padded: `HRSJM-${clean.padStart(5, '0')}`,
      });
    }

    const membership = await qb.orderBy('m.created_at', 'DESC').getOne();

    if (!membership) {
      return {
        found: false,
        message: `No active or registered membership found matching "${query}". Please check your ID/phone number or contact the administration desk.`,
      };
    }

    const now = new Date();
    const expiry = membership.expiry_date ? new Date(membership.expiry_date) : null;
    const isExpired = expiry ? expiry.getTime() < now.getTime() : false;
    const isValid = membership.status === MembershipStatus.ACTIVE && !isExpired;

    const daysRemaining =
      expiry && !isExpired ? Math.ceil((expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)) : 0;
    const daysOverdue =
      expiry && isExpired ? Math.ceil((now.getTime() - expiry.getTime()) / (1000 * 60 * 60 * 24)) : 0;

    let pastRenewalsCount = 0;
    try {
      pastRenewalsCount = await this.renewals.count({
        where: {
          membership_id: membership.id,
          payment_status: RenewalPaymentStatus.SUCCESS,
        },
      });
    } catch { }

    const renewalSequence = pastRenewalsCount + 1;
    const renewalFee = renewalSequence === 1 ? 500 : renewalSequence === 2 ? 400 : 300;

    if (
      !membership.referral_code &&
      (membership.status === MembershipStatus.ACTIVE || membership.status === MembershipStatus.APPROVED)
    ) {
      try {
        membership.referral_code = await this.generateUniqueReferralCode();
        await this.memberships.save(membership);
      } catch { }
    }

    const rawMemberName = membership.user?.full_name || 'Registered Member';
    // Protect citizen privacy on public lookups: partially mask last name (e.g. "Mubasshir F*****")
    const nameParts = rawMemberName.trim().split(/\s+/);
    const memberName = nameParts.length === 1
      ? (rawMemberName.length > 2 ? `${rawMemberName.slice(0, 2)}${'*'.repeat(Math.min(6, rawMemberName.length - 2))}` : rawMemberName)
      : nameParts.map((part, idx) => (idx === 0 ? part : `${part.slice(0, 1)}${'*'.repeat(Math.max(3, part.length - 1))}`)).join(' ');
    const catName = membership.category?.name || 'General Membership';

    let statusMsg = '';
    if (membership.status === MembershipStatus.ACTIVE) {
      statusMsg = isExpired
        ? `Membership expired on ${expiry?.toLocaleDateString('en-IN')}. Renewal is due.`
        : `Active membership. Valid until ${expiry?.toLocaleDateString('en-IN')} (${daysRemaining} days remaining).`;
    } else if (
      membership.status === MembershipStatus.PENDING ||
      membership.status === MembershipStatus.UNDER_REVIEW
    ) {
      statusMsg = 'Application is currently under review by HRSJM administration.';
    } else {
      statusMsg = `Current status: ${membership.status}.`;
    }

    return {
      found: true,
      membership_id: membership.id,
      membership_number: membership.membership_number,
      member_name: memberName,
      category_name: catName,
      status: membership.status,
      start_date: membership.start_date ? new Date(membership.start_date).toISOString() : null,
      expiry_date: expiry ? expiry.toISOString() : null,
      is_valid: isValid,
      is_expired: isExpired,
      days_remaining: daysRemaining,
      days_overdue: daysOverdue,
      referral_code: membership.referral_code,
      renewal_fee: renewalFee,
      renewal_sequence: renewalSequence,
      eligible_for_free_renewal: true,
      message: statusMsg,
    };
  }

  /**
   * Gets referral stats and list of referred applicants for the logged-in member.
   */
  async getMyReferralStats(userId: string): Promise<{
    referral_code: string | null;
    membership_number: string | null;
    current_expiry: Date | null;
    total_referrals: number;
    approved_referrals: number;
    pending_referrals: number;
    total_free_years_earned: number;
    referrals: any[];
  }> {
    const membership = await this.memberships.findOne({
      where: { user_id: userId },
      relations: ['user', 'category'],
      order: { created_at: 'DESC' },
    });

    if (!membership) {
      throw new NotFoundException({
        message: 'No membership record found for this user.',
        code: 'MEMBERSHIP_NOT_FOUND',
      });
    }

    // Ensure 6-digit referral code exists for active/approved member
    if (
      !membership.referral_code &&
      (membership.status === MembershipStatus.ACTIVE || membership.status === MembershipStatus.APPROVED)
    ) {
      membership.referral_code = await this.generateUniqueReferralCode();
      await this.memberships.save(membership);
    }

    const referrals = await this.referralsRepo.find({
      where: { referrer_membership_id: membership.id },
      relations: ['referred_membership', 'referred_membership.user', 'renewal'],
      order: { created_at: 'DESC' },
    });

    let approvedCount = 0;
    let pendingCount = 0;
    let freeYearsEarned = 0;

    const formattedReferrals = referrals.map((r) => {
      if (r.status === ReferralStatus.APPROVED) {
        approvedCount++;
        freeYearsEarned += r.reward_years || 0;
      } else if (r.status === ReferralStatus.PENDING) {
        pendingCount++;
      }

      return {
        id: r.id,
        referred_name: r.referred_membership?.user?.full_name || 'Applicant',
        category_name: r.category_name,
        reward_years: r.reward_years,
        status: r.status,
        free_renewal_applied: r.free_renewal_applied,
        applied_at: r.created_at,
        reward_applied_at: r.reward_applied_at,
      };
    });

    return {
      referral_code: membership.referral_code,
      membership_number: membership.membership_number,
      current_expiry: membership.expiry_date,
      total_referrals: referrals.length,
      approved_referrals: approvedCount,
      pending_referrals: pendingCount,
      total_free_years_earned: freeYearsEarned,
      referrals: formattedReferrals,
    };
  }

  /**
   * Applies the free renewal benefit to the referring member when the referred applicant's membership is approved.
   */
  private async applyFreeRenewalForReferral(
    membership: MembershipEntity,
    actingUserId: string,
  ): Promise<void> {
    try {
      const pendingReferral = await this.referralsRepo.findOne({
        where: {
          referred_membership_id: membership.id,
          status: ReferralStatus.PENDING,
        },
        relations: ['referrer_membership', 'referrer_membership.user'],
      });

      if (!pendingReferral) {
        return;
      }

      let referrer: MembershipEntity | null = pendingReferral.referrer_membership || null;
      if (!referrer) {
        referrer = await this.memberships.findOne({
          where: { id: pendingReferral.referrer_membership_id },
          relations: ['user', 'category'],
        });
      }

      if (!referrer) {
        return;
      }

      let cat: MembershipCategoryEntity | null = membership.category || null;
      if (!cat && membership.category_id) {
        cat = await this.categories.findOne({ where: { id: membership.category_id } });
      }
      const categoryName = cat?.name || pendingReferral.category_name;
      const categoryCode = cat?.code;
      const rewardInfo = getReferralRewardYears(categoryName, categoryCode);
      const rewardYears = rewardInfo.rewardYears || pendingReferral.reward_years || 1;

      const now = new Date();
      const currentExpiry = referrer.expiry_date ? new Date(referrer.expiry_date) : now;
      const baseDate = currentExpiry > now ? currentExpiry : now;
      const newExpiry = addYearsSafe(baseDate, rewardYears);

      referrer.expiry_date = newExpiry;
      if (referrer.status === MembershipStatus.EXPIRED) {
        referrer.status = MembershipStatus.ACTIVE;
      }
      referrer.updated_by = actingUserId;
      await this.memberships.save(referrer);

      const year = now.getFullYear();
      const rand = Math.floor(10000 + Math.random() * 90000);
      const receiptNumber = `HRSJM-REF-REC-${year}-${rand}`;

      const renewal = this.renewals.create({
        membership_id: referrer.id,
        requested_by: referrer.user_id,
        user_id: referrer.user_id,
        period_years: rewardYears,
        amount: 0,
        payment_method: 'REFERRAL_FREE_RENEWAL',
        payment_status: RenewalPaymentStatus.SUCCESS,
        status: RenewalStatus.ACTIVE,
        receipt_number: receiptNumber,
        previous_expiry: currentExpiry,
        new_expiry: newExpiry,
        admin_remark: `Free renewal policy awarded for introducing member #${membership.membership_number || 'new'} into ${categoryName} (${rewardInfo.tierName}).`,
        member_note: `Earned ${rewardYears} Year(s) Free Renewal via Referral Scheme.`,
        reviewed_by: actingUserId,
        reviewed_at: now,
        created_by: actingUserId,
        updated_by: actingUserId,
      });
      const savedRenewal = await this.renewals.save(renewal);

      try {
        const receipt = this.receiptsRepo.create({
          receipt_number: receiptNumber,
          receipt_date: now,
          user_id: referrer.user_id,
          amount: 0,
          payment_method: 'REFERRAL_REWARD',
          receipt_type: 'RENEWAL',
          issued_to: referrer.user?.full_name ?? 'Member',
          notes: `Free Membership Renewal (${rewardYears} Year Extension) via Referral Reward Scheme`,
          created_by: actingUserId,
        });
        await this.receiptsRepo.save(receipt);
      } catch (recErr) {
        console.warn('Could not persist receipt for free referral renewal:', recErr);
      }

      pendingReferral.status = ReferralStatus.APPROVED;
      pendingReferral.free_renewal_applied = true;
      pendingReferral.reward_years = rewardYears;
      pendingReferral.renewal_id = savedRenewal.id;
      pendingReferral.reward_applied_at = now;
      await this.referralsRepo.save(pendingReferral);

      try {
        const referredUserName =
          (membership.user as any)?.full_name ||
          (membership.application_data as any)?.full_name ||
          'Member';
        await this.notifications.sendToUser(
          referrer.user_id,
          'Free Renewal Activated! 🎉',
          `Congratulations! Your referral for ${referredUserName} (${categoryName}) was approved. You received ${rewardYears} year(s) of free membership renewal! Your new validity is until ${newExpiry.toISOString().slice(0, 10)}.`,
          actingUserId,
        );
      } catch (nErr) {
        console.warn('Could not send referral approval notification:', nErr);
      }

      try {
        if (referrer.user?.email && referrer.user.email.includes('@')) {
          this.mailService
            .sendMembershipStatusUpdateEmail({
              memberName: referrer.user.full_name || 'Member',
              memberEmail: referrer.user.email,
              membershipNumber: referrer.membership_number || '',
              categoryName: referrer.category?.name || 'Member',
              status: 'ACTIVE' as any,
              validFrom: referrer.start_date || undefined,
              validUntil: newExpiry,
              notes: `Free Renewal Benefit Applied: +${rewardYears} Year(s) for introducing approved member.`,
            })
            .catch((mailErr) => {
              console.warn('Could not send referral free renewal email:', mailErr.message);
            });
        }
      } catch (mErr) {
        console.warn('Error initiating free renewal email:', mErr);
      }

      await this.audit.record({
        event: 'referral.free_renewal_awarded',
        actorId: actingUserId,
        entityType: 'membership_referrals',
        entityId: pendingReferral.id,
        metadata: {
          referrerMembershipId: referrer.id,
          referredMembershipId: membership.id,
          rewardYears,
          newExpiry,
        },
      });
    } catch (err) {
      console.error('Failed to apply free renewal for referral:', err);
    }
  }
}
