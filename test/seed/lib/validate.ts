// Runs every catalog record through the application's own Zod DTO schemas and
// workflow tables, so the seed cannot contain data the real API would reject.
// Imported via the "@/..." alias (run with -r tsconfig-paths/register).
import type { ZodType } from "zod";
import { registerSchema } from "@/modules/auth/dto/register.dto";
import { talentProfileSchema } from "@/modules/talent/dto/update-talent-profile.dto";
import { createWorkExperienceSchema } from "@/modules/work-experience/dto/create-work-experience.dto";
import { createProfileHighlightSchema } from "@/modules/profile-highlights/dto/create-profile-highlight.dto";
import { createEmployerProfileSchema } from "@/modules/employer/dto/create-employer-profile.dto";
import { updateEmployerProfileSchema } from "@/modules/employer/dto/update-employer-profile.dto";
import { createJobSchema } from "@/modules/jobs/dto/create-job.dto";
import { applySchema } from "@/modules/applications/dto/apply.dto";
import {
  offerDetailsSchema,
  rejectionReasonSchema,
} from "@/modules/employer/dto/update-application.dto";
import { offerResponseSchema } from "@/modules/applications/dto/offer-response.dto";
import { proposeInterviewSchema } from "@/modules/interviews/dto/propose-interview.dto";
import { cancelInterviewSchema } from "@/modules/interviews/dto/cancel-interview.dto";
import { createScorecardSchema } from "@/modules/scorecards/dto/create-scorecard.dto";
import { createReviewSchema } from "@/modules/reviews/dto/create-review.dto";
import { createAlertSchema } from "@/modules/alerts/dto/create-alert.dto";
import { createJobReportSchema } from "@/modules/job-reports/dto/create-job-report.dto";
import { sendMessageSchema } from "@/modules/messages/dto/send-message.dto";
import { createCommentSchema } from "@/modules/comments/dto/create-comment.dto";
import { inviteMemberSchema } from "@/modules/team/dto/invite-member.dto";
import { sendInvitationSchema } from "@/modules/invitations/dto/send-invitation.dto";
import { ALLOWED_TRANSITIONS } from "@/modules/employer/constants";
import { WITHDRAWABLE_STATUSES } from "@/modules/applications/constants";
import { MAX_HIGHLIGHTS_PER_TYPE } from "@/modules/profile-highlights/constants";
import { MAX_WORK_EXPERIENCES_PER_PROFILE } from "@/modules/work-experience/constants";
import type { ApplicationStatus } from "@prisma/client";
import { ACCOUNTS, COMPANIES, TALENTS, accountByKey } from "../data/accounts";
import { JOBS, jobByKey, jobRequirements } from "../data/jobs";
import {
  APPLICATIONS,
  INTERVIEWS,
  PATHS,
  REVIEWS,
  SCORECARDS,
} from "../data/pipeline";
import {
  ALERTS,
  COMMENTS,
  JOB_INVITATIONS,
  MESSAGES,
  REPORTS,
  TEAM_INVITATIONS,
} from "../data/engagement";
import { CATEGORIES, SKILLS } from "../data/taxonomy";
import { qaId, testEmail } from "./ids";
import { daysFromNow } from "./time";

const FAKE_ID = qaId("validation-placeholder");

export interface ValidationResult {
  checked: number;
  errors: string[];
}

export function validateCatalog(): ValidationResult {
  const errors: string[] = [];
  let checked = 0;
  const check = (label: string, schema: ZodType, value: unknown): void => {
    checked += 1;
    const r = schema.safeParse(value);
    if (!r.success)
      errors.push(
        `${label}: ${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`,
      );
  };
  const assert = (label: string, ok: boolean, msg: string): void => {
    checked += 1;
    if (!ok) errors.push(`${label}: ${msg}`);
  };
  const skillSet = new Set(SKILLS);
  const categorySet = new Set(CATEGORIES.map(([n]) => n));

  // Accounts — ADMIN cannot self-register, so only name/email rules apply to it.
  const emails = new Set<string>();
  for (const a of ACCOUNTS) {
    const email = testEmail(a.local);
    assert(`account ${a.key}`, !emails.has(email), "duplicate email");
    emails.add(email);
    check(`account ${a.key}`, registerSchema, {
      name: a.name,
      email,
      password: "x".repeat(12),
      role: a.role === "ADMIN" ? "TALENT" : a.role,
    });
  }

  // Talent profiles, experience, highlights.
  for (const t of TALENTS) {
    assert(
      `talent ${t.account}`,
      accountByKey.get(t.account)?.role === "TALENT",
      "account is not a TALENT",
    );
    for (const [s] of t.skills)
      assert(`talent ${t.account}`, skillSet.has(s), `unknown skill ${s}`);
    if (t.minimal) continue;
    const {
      account: _a,
      minimal: _m,
      cv: _cv,
      verification: _v,
      skills,
      experience,
      education,
      languages,
      portfolio,
      ...profile
    } = t;
    check(`talent ${t.account} profile`, talentProfileSchema, {
      ...profile,
      resumeUrl: t.cv
        ? "https://cdn.remotesea.test/uploads/resume/x/cv.pdf"
        : undefined,
      skills: skills.map(([, years]) => ({
        skillId: FAKE_ID,
        yearsExp: years,
      })),
    });
    assert(
      `talent ${t.account}`,
      (experience?.length ?? 0) <= MAX_WORK_EXPERIENCES_PER_PROFILE,
      "too many work experiences",
    );
    for (const e of experience ?? []) {
      check(`talent ${t.account} experience`, createWorkExperienceSchema, {
        company: e.company,
        title: e.title,
        location: e.location,
        description: e.description,
        startDate: new Date(Date.UTC(e.from[0], e.from[1] - 1, 1)),
        endDate: e.to ? new Date(Date.UTC(e.to[0], e.to[1] - 1, 1)) : undefined,
      });
    }
    for (const [type, list] of [
      ["EDUCATION", education],
      ["LANGUAGE", languages],
      ["PORTFOLIO", portfolio],
    ] as const) {
      assert(
        `talent ${t.account}`,
        (list?.length ?? 0) <= MAX_HIGHLIGHTS_PER_TYPE,
        `too many ${type} highlights`,
      );
    }
    for (const e of education ?? [])
      check(`talent ${t.account} education`, createProfileHighlightSchema, {
        type: "EDUCATION",
        title: e.school,
        subtitle: e.degree,
        startYear: e.startYear,
        endYear: e.endYear,
      });
    for (const [name, level] of languages ?? [])
      check(`talent ${t.account} language`, createProfileHighlightSchema, {
        type: "LANGUAGE",
        title: name,
        subtitle: level,
      });
    for (const p of portfolio ?? [])
      check(`talent ${t.account} portfolio`, createProfileHighlightSchema, {
        type: "PORTFOLIO",
        ...p,
      });
  }

  // Companies: required onboarding fields + optional settings.
  for (const c of COMPANIES) {
    check(`company ${c.key} create`, createEmployerProfileSchema, {
      companyName: c.companyName,
      websiteUrl: c.websiteUrl,
      description: c.description,
      industry: c.industry,
      size: c.size,
      hqCountry: c.hqCountry,
      hqCity: c.hqCity,
      logoUrl: c.logoUrl,
    });
    check(`company ${c.key} settings`, updateEmployerProfileSchema, {
      founded: c.founded,
      hqAddress: c.hqAddress,
      benefits: c.benefits,
      linkedinUrl: c.linkedinUrl,
      facebookUrl: c.facebookUrl,
      videoUrl: c.videoUrl,
      coverImageUrl: c.coverImageUrl,
    });
    assert(
      `company ${c.key}`,
      c.members.filter(([, r]) => r === "OWNER").length === 1,
      "exactly one OWNER seat",
    );
  }

  // Jobs.
  for (const j of JOBS) {
    for (const s of [...j.required, ...(j.optional ?? [])])
      assert(`job ${j.key}`, skillSet.has(s), `unknown skill ${s}`);
    for (const c of j.categories)
      assert(`job ${j.key}`, categorySet.has(c), `unknown category ${c}`);
    check(`job ${j.key}`, createJobSchema, {
      title: j.title,
      description: j.description,
      requirements: jobRequirements(j) ?? undefined,
      jobType: j.jobType,
      level: j.level,
      salaryMin: j.salary[0],
      salaryMax: j.salary[1],
      currency: j.currency,
      timezone: j.timezone,
      country: j.country,
      benefits: j.benefits ?? [],
      planType: j.planType ?? "STANDARD",
      categoryIds: j.categories.map(() => FAKE_ID),
      skillIds: [...j.required, ...(j.optional ?? [])].map(() => FAKE_ID),
    });
    assert(
      `job ${j.key}`,
      j.salary[1] >= j.salary[0],
      "salaryMax < salaryMin (SalaryRange rule)",
    );
    if (j.status === "ACTIVE")
      assert(
        `job ${j.key}`,
        j.expiresIn !== undefined,
        "ACTIVE job needs expiresIn",
      );
  }

  // Applications: unique pairs, apply DTO, legal status path, job was open.
  const pairs = new Set<string>();
  const appByKey = new Map(APPLICATIONS.map((a) => [a.key, a]));
  const talentMoves: Record<string, ApplicationStatus[]> = {
    OFFERED: ["ACCEPTED", "DECLINED"],
  };
  for (const a of APPLICATIONS) {
    assert(
      `application ${a.key}`,
      !pairs.has(a.key),
      "duplicate (job, talent)",
    );
    pairs.add(a.key);
    const job = jobByKey.get(a.job);
    assert(
      `application ${a.key}`,
      !!job && ["ACTIVE", "CLOSED", "EXPIRED"].includes(job.status),
      "job was never open for applications",
    );
    assert(
      `application ${a.key}`,
      accountByKey.get(a.talent)?.role === "TALENT",
      "applicant is not a TALENT",
    );
    check(`application ${a.key}`, applySchema, {
      jobId: FAKE_ID,
      coverLetter: a.coverLetter,
      contactPhone: a.contactPhone,
      resumeUrl:
        a.resume === "none"
          ? undefined
          : "https://cdn.remotesea.test/uploads/resume/x/cv.pdf",
    });
    const path = PATHS[a.path]!;
    for (let i = 1; i < path.length; i += 1) {
      const from = path[i - 1]!;
      const to = path[i]!;
      const ok =
        ALLOWED_TRANSITIONS[from].includes(to) ||
        (to === "WITHDRAWN" && WITHDRAWABLE_STATUSES.includes(from)) ||
        (talentMoves[from]?.includes(to) ?? false);
      assert(`application ${a.key}`, ok, `illegal transition ${from} -> ${to}`);
    }
    const final = path[path.length - 1]!;
    if (a.rejectionReason) {
      assert(
        `application ${a.key}`,
        final === "REJECTED",
        "rejectionReason on a non-rejected application",
      );
      check(
        `application ${a.key} rejection`,
        rejectionReasonSchema,
        a.rejectionReason,
      );
    }
    if (["OFFERED", "ACCEPTED", "DECLINED"].includes(final)) {
      assert(
        `application ${a.key}`,
        !!a.offer,
        "offer stage needs offer details",
      );
      if (a.offer)
        check(`application ${a.key} offer`, offerDetailsSchema, {
          salary: a.offer.salary,
          benefits: a.offer.benefits,
          startDate: daysFromNow(a.offer.startInDays)
            .toISOString()
            .slice(0, 10),
        });
    }
    if (final === "DECLINED")
      check(`application ${a.key} decline`, offerResponseSchema, {
        response: "DECLINED",
        reason: a.offer?.declineReason,
      });
  }

  // Interviews / scorecards / reviews.
  const interviewByApp = new Map(INTERVIEWS.map((i) => [i.app, i]));
  for (const iv of INTERVIEWS) {
    const app = appByKey.get(iv.app);
    assert(
      `interview ${iv.app}`,
      !!app && PATHS[app.path]!.includes("INTERVIEW"),
      "application never reached INTERVIEW",
    );
    check(`interview ${iv.app}`, proposeInterviewSchema, {
      title: iv.title,
      platform: iv.platform,
      durationMinutes: iv.durationMinutes,
      meetingUrl: "https://meet.remotesea.test/x",
      proposedSlots: iv.slots.map(([d, h]) => daysFromNow(d, h).toISOString()),
      interviewerId: iv.interviewer ? FAKE_ID : undefined,
    });
    if (iv.status === "CONFIRMED")
      assert(
        `interview ${iv.app}`,
        iv.confirmedIndex !== undefined,
        "CONFIRMED needs confirmedIndex",
      );
    if (iv.status === "CANCELLED")
      check(`interview ${iv.app} cancel`, cancelInterviewSchema, {
        reason: iv.cancelReason,
      });
  }
  const completed = (appKey: string): boolean => {
    const iv = interviewByApp.get(appKey);
    return (
      !!iv && iv.status === "CONFIRMED" && iv.slots[iv.confirmedIndex!]![0] < 0
    );
  };
  const scorecardKeys = new Set<string>();
  for (const s of SCORECARDS) {
    const k = `${s.author}|${s.app}|${s.round}`;
    assert(
      `scorecard ${k}`,
      !scorecardKeys.has(k),
      "duplicate (author, application, round)",
    );
    scorecardKeys.add(k);
    assert(
      `scorecard ${k}`,
      completed(s.app),
      "interview not completed (eligibility rule)",
    );
    check(`scorecard ${k}`, createScorecardSchema, {
      round: s.round,
      roundName: s.roundName,
      technicalRating: s.ratings[0],
      communicationRating: s.ratings[1],
      cultureFitRating: s.ratings[2],
      strengths: s.strengths,
      improvements: s.improvements,
      recommendation: s.recommendation,
      note: s.note,
    });
    const iv = interviewByApp.get(s.app)!;
    if (accountByKey.get(s.author) && s.author === "E_INTERVIEWER_01")
      assert(
        `scorecard ${k}`,
        iv.interviewer === "E_INTERVIEWER_01",
        "INTERVIEWER seat not assigned to this interview",
      );
  }
  for (const r of REVIEWS) {
    assert(
      `review ${r.app} ${r.direction}`,
      completed(r.app),
      "interview not completed (eligibility rule)",
    );
    check(`review ${r.app} ${r.direction}`, createReviewSchema, {
      applicationId: FAKE_ID,
      overallRating: r.overall,
      communicationRating: r.communication,
      professionalismRating: r.professionalism,
      interviewProcessRating: r.interviewProcess,
      reliabilityRating: r.reliability,
      title: r.title,
      comment: r.comment,
    });
    assert(
      `review ${r.app}`,
      r.direction === "TALENT_TO_EMPLOYER"
        ? r.reliability === undefined
        : r.interviewProcess === undefined,
      "rating field not valid for this direction",
    );
  }

  // Engagement.
  for (const m of MESSAGES) {
    assert(`messages ${m.app}`, appByKey.has(m.app), "unknown application");
    for (const [, body] of m.thread)
      check(`message ${m.app}`, sendMessageSchema, { body });
  }
  for (const c of COMMENTS)
    check(`comment ${c.app}`, createCommentSchema, { body: c.body });
  for (const al of ALERTS)
    check(`alert ${al.key}`, createAlertSchema, {
      name: al.name,
      keywords: al.keywords,
      jobType: al.jobType,
      level: al.level,
      salaryMin: al.salaryMin,
      country: al.country,
      timezone: al.timezone,
      frequency: al.frequency,
      categoryIds: al.categories?.map(() => FAKE_ID),
    });
  for (const r of REPORTS)
    check(`report ${r.key}`, createJobReportSchema, {
      reason: r.reason,
      details: r.details,
    });
  for (const ji of JOB_INVITATIONS) {
    check(`job invitation ${ji.key}`, sendInvitationSchema, {
      jobId: FAKE_ID,
      talentId: FAKE_ID,
      message: ji.message,
    });
    if (ji.status === "ACCEPTED")
      assert(
        `job invitation ${ji.key}`,
        appByKey.has(`${ji.job}:${ji.talent}`),
        "ACCEPTED invitation without the application it creates",
      );
  }
  for (const ti of TEAM_INVITATIONS)
    check(`team invitation ${ti.key}`, inviteMemberSchema, {
      email: testEmail(ti.email),
      role: ti.role,
    });

  return { checked, errors };
}
