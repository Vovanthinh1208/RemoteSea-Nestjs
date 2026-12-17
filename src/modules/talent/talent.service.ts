import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as crypto from "crypto";
import { TalentRepository } from "./talent.repository";
import { TalentMapper } from "./talent.mapper";
import type { TalentProfileDto } from "./dto/update-talent-profile.dto";
import type { ListTalentSearchDto } from "./dto/list-talent-search.dto";
import type { SubmitVerificationDto } from "./dto/submit-verification.dto";
import type { ConfirmVerificationDto } from "./dto/confirm-verification.dto";
import { buildTalentSearchWhere } from "./talent-search.util";
import { VERIFICATION_TOKEN_TTL_MS } from "./constants";
import type { OwnTalentProfile, TalentProfileWithSkills } from "./interfaces";
import type { ActivityItem } from "./activity.interfaces";
import {
  ACTIVITY_FEED_LIMIT,
  interviewsToActivity,
  invitationsToActivity,
  mergeActivity,
  messagesToActivity,
  statusEventsToActivity,
} from "./activity.util";
import type { TalentSearchItem } from "@/common/types/talent-search-item.type";
import type { Pagination } from "@/common/interfaces/pagination.interface";
import { buildPagination, paginationSkip } from "@/common/utils/paginate";
import { uniqueSlug } from "@/common/utils/slugify";
import { assertFound } from "@/common/utils/assert-found";
import { isOwnedUploadUrl } from "@/modules/uploads/upload-url.util";
import { UploadsService } from "@/modules/uploads/uploads.service";
import type { EnvConfig } from "@/core/config/env.validation";
import { EmailService } from "@/common/services/email.service";
import { runInBackground } from "@/common/utils/background-task.util";
import {
  BadRequestApiException,
  ForbiddenApiException,
} from "@/common/exceptions/api.exception";
import { ErrorCode } from "@/common/exceptions/error-codes";
import { SalaryRange } from "@/modules/jobs/salary-range";
import type { AuthenticatedUser } from "@/common/interfaces/authenticated-user.interface";
import { ProfileViewsService } from "@/modules/profile-views/profile-views.service";
import {
  EMPTY_PROFILE_VIEW_ANALYTICS,
  type ProfileViewAnalytics,
} from "@/modules/profile-views/interfaces";
import { ApplicationsService } from "@/modules/applications/applications.service";
import { SavedService } from "@/modules/saved/saved.service";
import { AlertsService } from "@/modules/alerts/alerts.service";
import { InvitationsService } from "@/modules/invitations/invitations.service";
import { nullOnExpectedError } from "@/common/utils/null-on-expected-error.util";

const hashVerificationToken = (token: string): string =>
  crypto.createHash("sha256").update(token).digest("hex");

// Matches the frontend's own DASHBOARD_APPLICATIONS_LIMIT (TalentDashboard.tsx)
// — the dashboard's applications table/recommendations panel show a complete
// picture for the vast majority of talents without needing pager UI there;
// the KPI tiles above them use applicationStats instead, which is accurate
// beyond this cap.
const DASHBOARD_APPLICATIONS_LIMIT = 50;

@Injectable()
export class TalentService {
  private readonly logger = new Logger(TalentService.name);

  constructor(
    private readonly talentRepository: TalentRepository,
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly uploadsService: UploadsService,
    private readonly emailService: EmailService,
    private readonly profileViewsService: ProfileViewsService,
    private readonly applicationsService: ApplicationsService,
    private readonly savedService: SavedService,
    private readonly alertsService: AlertsService,
    private readonly invitationsService: InvitationsService,
  ) {}

  async getOwnProfile(userId: string): Promise<OwnTalentProfile> {
    const profile = await this.talentRepository.findByUserId(userId);
    assertFound(
      profile,
      "Profile not found",
      ErrorCode.TALENT_PROFILE_NOT_FOUND,
    );
    return profile;
  }

  // No talent profile yet -> no activity, same "empty, not an error" shape
  // as ApplicationsService.findAllForUser (a brand-new user hitting their
  // own dashboard isn't a 404).
  async getActivity(userId: string): Promise<ActivityItem[]> {
    const talent = await this.talentRepository.findTalentIdByUserId(userId);
    if (!talent) return [];

    const [statusEvents, messages, interviews, invitations] = await Promise.all(
      [
        this.talentRepository.findRecentStatusEvents(
          talent.id,
          ACTIVITY_FEED_LIMIT,
        ),
        this.talentRepository.findRecentMessagesReceived(
          talent.id,
          userId,
          ACTIVITY_FEED_LIMIT,
        ),
        this.talentRepository.findRecentInterviews(
          talent.id,
          ACTIVITY_FEED_LIMIT,
        ),
        this.talentRepository.findRecentInvitations(
          talent.id,
          ACTIVITY_FEED_LIMIT,
        ),
      ],
    );

    return mergeActivity(
      statusEventsToActivity(statusEvents),
      messagesToActivity(messages),
      interviewsToActivity(interviews),
      invitationsToActivity(invitations),
    );
  }

  async getPublicProfile(
    slug: string,
    viewer: AuthenticatedUser | null,
  ): Promise<Record<string, unknown>> {
    const profile = await this.talentRepository.findBySlug(slug);
    assertFound(
      profile,
      "Profile not found",
      ErrorCode.TALENT_PROFILE_NOT_FOUND,
    );

    if (profile.visibility === "VERIFIED_EMPLOYERS") {
      const allowed =
        viewer?.role === "EMPLOYER" &&
        (await this.talentRepository.isVerifiedEmployer(viewer.id));
      // PB28 AC2.2: hide every detail but tell the caller why — the page
      // asks them to sign in with a Verified Employer account. The body
      // carries no profile data, only this code (a nonexistent slug is
      // still a 404, AC2.3).
      if (!allowed) {
        throw new ForbiddenApiException(
          "This profile is visible to verified employers only",
          ErrorCode.TALENT_PROFILE_RESTRICTED,
        );
      }
    }

    // Best-effort — a profile view failing to record must never break the
    // profile page itself. Guarded internally (recordView no-ops for an
    // anonymous or non-Employer viewer), so this fires on every call and
    // lets the service decide who actually counts.
    runInBackground(
      this.profileViewsService.recordView(viewer, profile.id),
      this.logger,
      `Failed to record profile view for talent ${profile.id}`,
    );

    return TalentMapper.toPublicProfile(profile);
  }

  // "me/profile-views" twin of getActivity: returns a zero-value result
  // (not 404) for a caller with no talent profile yet, same reasoning —
  // simpler for the dashboard to render than a special-cased error state.
  async getProfileViewAnalytics(userId: string): Promise<ProfileViewAnalytics> {
    const talent = await this.talentRepository.findTalentIdByUserId(userId);
    if (!talent) return EMPTY_PROFILE_VIEW_ANALYTICS;
    return this.profileViewsService.getAnalytics(talent.id);
  }

  // Backs GET /talent/me/dashboard — one round trip for the whole dashboard
  // screen instead of the eight separate requests it used to take
  // (profile, applications, application stats, saved job ids, profile-view
  // analytics, alerts, invitations, activity — each its own hook/query key
  // on the frontend). Reuses the exact same methods each piece already has
  // (this service's own getOwnProfile/getActivity/getProfileViewAnalytics,
  // plus the injected ApplicationsService/SavedService/AlertsService/
  // InvitationsService) rather than re-deriving their logic here, so this
  // can never silently drift from what calling any of them individually
  // already does. Only getOwnProfile can actually throw for the caller
  // themselves (no talent profile yet) — every other piece here already
  // degrades to an empty/zero result on its own for that same case (see
  // each one's own comment) — but nullOnExpectedError wraps all eight
  // uniformly anyway, both for symmetry and so a future change to any of
  // them that starts throwing doesn't silently break this aggregate too.
  async getDashboard(userId: string) {
    const [
      profile,
      applications,
      applicationStats,
      savedJobIds,
      profileViewAnalytics,
      alerts,
      invitations,
      activity,
    ] = await Promise.all([
      this.getOwnProfile(userId).catch(nullOnExpectedError),
      this.applicationsService
        .findAllForUser(userId, 1, DASHBOARD_APPLICATIONS_LIMIT)
        .catch(nullOnExpectedError),
      this.applicationsService
        .getStatusCounts(userId)
        .catch(nullOnExpectedError),
      this.savedService.findJobIdsForUser(userId).catch(nullOnExpectedError),
      this.getProfileViewAnalytics(userId).catch(nullOnExpectedError),
      this.alertsService.listForUser(userId).catch(nullOnExpectedError),
      this.invitationsService.listForTalent(userId).catch(nullOnExpectedError),
      this.getActivity(userId).catch(nullOnExpectedError),
    ]);
    return {
      profile,
      applications,
      applicationStats,
      savedJobIds,
      profileViewAnalytics,
      alerts,
      invitations,
      activity,
    };
  }

  async search(
    viewer: AuthenticatedUser,
    query: ListTalentSearchDto,
  ): Promise<{ talents: TalentSearchItem[]; pagination: Pagination }> {
    const includeGated = await this.talentRepository.isVerifiedEmployer(
      viewer.id,
    );
    const where = buildTalentSearchWhere(query, includeGated);
    const { page, limit } = query;
    const skip = paginationSkip(page, limit);

    const [talents, total] = await Promise.all([
      this.talentRepository.search(where, skip, limit),
      this.talentRepository.count(where),
    ]);

    return { talents, pagination: buildPagination(page, limit, total) };
  }

  async upsertProfile(
    userId: string,
    dto: TalentProfileDto,
  ): Promise<TalentProfileWithSkills> {
    const { skills, ...profileData } = dto;

    // Two independent reads (different tables, no data dependency between them —
    // `slug` only needs `user.name`, the checks below only need `existing`), so
    // they run concurrently instead of one after the other.
    const [user, existing] = await Promise.all([
      this.talentRepository.findUserName(userId),
      // Only the 3 scalars below are read from `existing` — narrow query, not the
      // full skills+user join findByUserId does for the "get my profile" read endpoint.
      this.talentRepository.findSalaryAndResumeByUserId(userId),
    ]);
    assertFound(user, "User not found", ErrorCode.USER_NOT_FOUND);
    const slug = uniqueSlug(user.name ?? "talent");

    // upsertProfileWithSkills only touches fields present in this request (Prisma
    // `update: data`), so a caller that sends just one of the two salary fields
    // must be checked against the *effective* post-update pair, not just this
    // request's fields in isolation. Same rule as JobsService.update's
    // SalaryRange.merge(job, dto) — reuse it instead of re-deriving it here.
    SalaryRange.merge(
      {
        salaryMin: existing?.desiredSalaryMin ?? null,
        salaryMax: existing?.desiredSalaryMax ?? null,
      },
      { salaryMin: dto.desiredSalaryMin, salaryMax: dto.desiredSalaryMax },
    );

    // resumeUrl was only checked with z.string().url() — any URL passed the DTO,
    // completely bypassing the presign flow's content-type allowlist, size cap,
    // and rate limit. Only accept a URL this user could actually have obtained
    // from their own POST /uploads/presign call. Skipped when it's unchanged
    // from what's already stored — that value cleared this same check when it
    // was first set, and every other field on this form (headline, bio, ...)
    // resubmits its current value on every save, so re-validating an untouched
    // resumeUrl here would turn "edit your bio" into "re-prove you own your
    // resume" on every single save.
    if (
      dto.resumeUrl &&
      dto.resumeUrl !== existing?.resumeUrl &&
      !isOwnedUploadUrl(
        dto.resumeUrl,
        this.config.get("CDN_URL", { infer: true }),
        userId,
        "resume",
      )
    ) {
      throw new BadRequestApiException(
        "resumeUrl must be an uploaded file from this account",
        ErrorCode.UPLOAD_URL_NOT_OWNED,
      );
    }

    const profile = await this.talentRepository.upsertProfileWithSkills(
      userId,
      slug,
      profileData,
      skills,
    );

    // Best-effort cleanup of the replaced CV; must not fail a save that has
    // already been committed.
    if (
      dto.resumeUrl &&
      existing?.resumeUrl &&
      existing.resumeUrl !== dto.resumeUrl
    ) {
      runInBackground(
        this.deleteResumeIfUnused(userId, existing.resumeUrl),
        this.logger,
        `Failed to clean up replaced resume for user ${userId}`,
      );
    }

    const updated = await this.talentRepository.findByIdWithSkills(profile.id);
    assertFound(
      updated,
      "Profile not found",
      ErrorCode.TALENT_PROFILE_NOT_FOUND,
    );
    return updated;
  }

  // A CV already sent with an application is kept: the employer still opens it
  // from there. Account deletion removes it (UsersService.deleteAccount).
  private async deleteResumeIfUnused(
    userId: string,
    resumeUrl: string,
  ): Promise<void> {
    const inUse = await this.talentRepository.isResumeUsedByApplication(
      userId,
      resumeUrl,
    );
    if (!inUse) await this.uploadsService.deleteObjectByUrl(resumeUrl);
  }

  // Mirrors EmployerService.submitVerification exactly, minus the
  // domain-match precondition — a person has no company website to check
  // the address against, so submitting is just proving control of it.
  async submitVerification(
    userId: string,
    dto: SubmitVerificationDto,
  ): Promise<void> {
    const profile =
      await this.talentRepository.findProfileForVerification(userId);
    assertFound(
      profile,
      "Profile not found",
      ErrorCode.TALENT_PROFILE_NOT_FOUND,
    );
    // PB22 AC4: confirming sets emailVerified on the *account*, so only the
    // account's own address can be verified — otherwise any inbox the user
    // controls would earn the "Email verified" badge for a different email.
    if (
      dto.email.trim().toLowerCase() !== profile.user.email.trim().toLowerCase()
    ) {
      throw new BadRequestApiException(
        "Only your account email can be verified",
        ErrorCode.TALENT_VERIFICATION_EMAIL_MISMATCH,
      );
    }

    const token = crypto.randomBytes(32).toString("hex");
    await this.talentRepository.createEmailVerification(
      profile.id,
      dto.email,
      hashVerificationToken(token),
      new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS),
    );

    runInBackground(
      this.emailService.sendTalentVerificationEmail(dto.email, token),
      this.logger,
      `Failed to send verification email for talent ${profile.id}`,
    );
  }

  async confirmVerification(dto: ConfirmVerificationDto): Promise<void> {
    const tokenHash = hashVerificationToken(dto.token);
    // New records store only a digest. This raw-token lookup supports links
    // issued before this change; those legacy records expire after 24 hours.
    const record =
      (await this.talentRepository.findEmailVerificationByToken(tokenHash)) ??
      (await this.talentRepository.findEmailVerificationByToken(dto.token));
    if (!record || record.consumedAt) {
      throw new BadRequestApiException(
        "Invalid or expired token",
        ErrorCode.INVALID_OR_EXPIRED_TOKEN,
      );
    }

    if (record.expiresAt < new Date()) {
      await this.talentRepository.markVerificationFailed(record.talentId);
      throw new BadRequestApiException(
        "Invalid or expired token",
        ErrorCode.INVALID_OR_EXPIRED_TOKEN,
      );
    }

    const confirmed = await this.talentRepository.consumeEmailVerification(
      record.id,
      record.talentId,
    );
    if (!confirmed) {
      throw new BadRequestApiException(
        "Invalid or expired token",
        ErrorCode.INVALID_OR_EXPIRED_TOKEN,
      );
    }
  }
}
