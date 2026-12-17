// Scenario layer of the QA seed: one fixture per Product Backlog item (plus a
// few cross-cutting ones), each owning its own accounts named
// <persona>.<pbi>.<scenario>@remotesea.test, so test cases never share
// mutable state. Nothing here writes; builder.ts does.
import type {
  ApplicationStatus,
  CompanyMemberRole,
  EmployerVerificationStatus,
  ExperienceLevel,
  InterviewStatus,
  JobReportReason,
  JobReportStatus,
  JobStatus,
  JobType,
  PlanType,
  ReviewDirection,
  TalentVerificationStatus,
  TalentVisibility,
  TeamInvitationStatus,
  UserRole,
  InvitationStatus,
  AlertFrequency,
  NotificationType,
} from "@prisma/client";
import { qaId, qaSlug, testEmail } from "../lib/ids";

export interface TalentSpec {
  /** "minimal" = slug only, what registration creates; "complete" = every editable section filled. */
  profile: "minimal" | "complete";
  cvs?: number; // 0 = no CV; 1 = profile CV; 2+ = extra CV files uploaded (multiple CVs)
  skills?: string[]; // default for complete profiles: React, TypeScript, Node.js
  visibility?: TalentVisibility;
  verification?: TalentVerificationStatus;
  experience?: number; // work-experience rows (default 1 for complete)
  highlights?: boolean; // education + language + portfolio (default true for complete)
  level?: ExperienceLevel;
  country?: string;
  salary?: [number, number];
  headline?: string;
}

export interface CompanySpec {
  name: string;
  verification: EmployerVerificationStatus;
  suspended?: boolean;
  website?: string;
  document?: boolean; // a verification document uploaded (PB83)
}

export interface AccountSpec {
  local: string;
  role: UserRole;
  name: string;
  /** Initial state as a tester reads it. */
  state: string;
  emailVerified?: boolean;
  banned?: boolean;
  paused?: boolean;
  twoFactor?: boolean; // enabled through the real /auth/2fa endpoints
  oauth?: string[]; // linked providers (Account rows)
  oauthOnly?: boolean; // no password at all (OAuth sign-in only)
  sessions?: number; // extra Session rows (other devices)
  phone?: string;
  talent?: TalentSpec;
  company?: CompanySpec; // this account is the OWNER
  memberOf?: { owner: string; role: Exclude<CompanyMemberRole, "OWNER"> };
  notifications?: { unread: number; read: number };
  /** Login is expected to be refused (banned) — still a valid account for its test. */
  loginExpected?: "ok" | "refused" | "2fa";
}

export interface JobSpec {
  key: string;
  owner: string; // account local of the company owner
  title: string;
  status: JobStatus;
  plan?: PlanType;
  jobType?: JobType;
  level?: ExperienceLevel;
  country?: string;
  category?: string;
  required?: string[];
  optional?: string[];
  salary?: [number, number];
  age?: number; // days since posted
  expiresInHours?: number; // ACTIVE jobs: hours until expiry (negative = already past)
  stripeSessionId?: string;
  description?: string;
  benefits?: string[];
  reviewNote?: string;
}

export interface InterviewSpec {
  status: InterviewStatus;
  when: "past" | "future";
  interviewer?: string; // account local; default = job owner
  meetingUrl?: string;
}

export interface AppSpec {
  key: string;
  talent: string;
  job: string; // job key in the same fixture
  status: ApplicationStatus;
  withCv?: boolean; // default: true when the talent has a CV
  daysAgo?: number;
  viewed?: boolean;
  interview?: InterviewSpec;
  offer?: boolean;
  rejectionReason?: string;
}

export interface Fixture {
  id: string; // PB53, or XC-* for cross-cutting fixtures
  title: string;
  accounts: AccountSpec[];
  jobs?: JobSpec[];
  applications?: AppSpec[];
  savedJobs?: [string, string][]; // [account, job]
  alerts?: {
    user: string;
    name: string;
    keywords?: string;
    active: boolean;
    frequency?: AlertFrequency;
  }[];
  messages?: { app: string; from: string; body: string }[];
  comments?: { app: string; author: string; body: string }[];
  scorecards?: { app: string; author: string; round?: number }[];
  reviews?: {
    app: string;
    direction: ReviewDirection;
    rating: number;
  }[];
  reports?: {
    job: string;
    reporter: string;
    status: JobReportStatus;
    reason?: JobReportReason;
  }[];
  jobInvitations?: { job: string; talent: string; status: InvitationStatus }[];
  profileViews?: { viewer: string; talent: string; daysAgo: number }[];
  teamInvites?: {
    key: string;
    owner: string;
    email: string; // local part (an account of this fixture)
    role: Exclude<CompanyMemberRole, "OWNER">;
    status: TeamInvitationStatus;
    expiresInDays?: number;
  }[];
  notificationTypes?: NotificationType[];
}

// ─── deterministic ids (namespace "sc:" — never collides with the base seed) ─
export const scUserId = (local: string): string => qaId(`sc:user:${local}`);
export const scTalentId = (local: string): string => qaId(`sc:talent:${local}`);
export const scCompanyId = (owner: string): string =>
  qaId(`sc:company:${owner}`);
export const scJobId = (fx: string, key: string): string =>
  qaId(`sc:job:${fx}:${key}`);
export const scAppId = (fx: string, key: string): string =>
  qaId(`sc:app:${fx}:${key}`);
export const scEmail = (local: string): string => testEmail(local);
export const scTalentSlug = (local: string): string =>
  qaSlug(`sc-${local.replace(/\./g, "-")}`);
export const scCompanySlug = (owner: string): string =>
  qaSlug(`sc-co-${owner.replace(/\./g, "-")}`);
export const scJobSlug = (fx: string, key: string, title: string): string =>
  qaSlug(`sc-${fx}-${key}-${title}`).slice(0, 80);

export const GUEST = "GUEST";
export const SYSTEM = "SYSTEM";
export const PERSONA: Record<UserRole, string> = {
  TALENT: "candidate",
  EMPLOYER: "employer",
  ADMIN: "admin",
};
