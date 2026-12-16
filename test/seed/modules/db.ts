// Database seed modules. Each one is idempotent: it upserts rows keyed by a
// deterministic id (or a natural unique key) and prunes rows of seed-owned
// collections that are no longer in the catalog. Rows outside the test
// namespace are never touched, apart from taxonomy (upsert-by-name, create only).
import * as bcrypt from "bcrypt";
import { createHash, randomBytes } from "node:crypto";
import type { ApplicationStatus } from "@prisma/client";
import {
  ACCOUNTS,
  COMPANIES,
  TALENTS,
  accountByKey,
  emailOf,
  employerId,
  talentId,
  talentSlug,
  userId,
} from "../data/accounts";
import {
  JOBS,
  jobByKey,
  jobId,
  jobRequirements,
  jobResponsibilities,
  jobSlug,
} from "../data/jobs";
import {
  APPLICATIONS,
  INTERVIEWS,
  PATHS,
  REVIEWS,
  SCORECARDS,
  applicationId,
  type ApplicationDef,
  type InterviewDef,
} from "../data/pipeline";
import {
  ALERTS,
  COMMENTS,
  JOB_INVITATIONS,
  LINKED_ACCOUNTS,
  MESSAGES,
  NOTIFICATIONS,
  NOTIFICATION_PREFS,
  PROFILE_VIEWS,
  REPORTS,
  SAVED_JOBS,
  TEAM_INVITATIONS,
} from "../data/engagement";
import { CATEGORIES, SKILLS } from "../data/taxonomy";
import { qaId, qaSlug, slugify, testEmail } from "../lib/ids";
import { ANCHOR, dateOnly, daysAgo, daysFromNow } from "../lib/time";
import { prune, upsert, type SeedContext } from "../lib/sync";
import type { SeedEnv } from "../lib/env";

const HOUR = 60 * 60 * 1000;
const BCRYPT_SALT_ROUNDS = 12; // src/common/constants/bcrypt.constants.ts

export interface Refs {
  skill: Map<string, string>;
  category: Map<string, string>;
}

const cvUrl = (env: SeedEnv, account: string, file: string): string | null =>
  env.cdnUrl ? `${env.cdnUrl}/uploads/resume/${userId(account)}/${file}` : null;

// ─── taxonomy ─────────────────────────────────────────────────────────────
export async function seedTaxonomy(ctx: SeedContext): Promise<Refs> {
  const skill = new Map<string, string>();
  const category = new Map<string, string>();
  for (const name of SKILLS) {
    const existing = await ctx.db.skill.findUnique({ where: { name } });
    if (existing) {
      ctx.bucket("skill").unchanged += 1;
      skill.set(name, existing.id);
    } else {
      const id = qaId(`skill:${name}`);
      await upsert(
        ctx,
        "skill",
        { id },
        { id, name, slug: slugify(name.replace("/", "-")) || id },
      );
      skill.set(name, id);
    }
  }
  for (const [name, icon] of CATEGORIES) {
    const existing = await ctx.db.category.findUnique({ where: { name } });
    if (existing) {
      ctx.bucket("category").unchanged += 1;
      category.set(name, existing.id);
    } else {
      const id = qaId(`category:${name}`);
      await upsert(
        ctx,
        "category",
        { id },
        { id, name, slug: slugify(name), icon },
      );
      category.set(name, id);
    }
  }
  return { skill, category };
}

// ─── accounts: users, base talent/employer profiles, company seats ──────
export async function seedAccounts(
  ctx: SeedContext,
  env: SeedEnv,
): Promise<void> {
  const password = env.password!;
  let hash: string | null = null;
  const passwordHash = async (): Promise<string> =>
    (hash ??= await bcrypt.hash(password, BCRYPT_SALT_ROUNDS));

  for (const a of ACCOUNTS) {
    const id = userId(a.key);
    const isNew = a.key.startsWith("T_NEW_");
    const data = {
      id,
      email: testEmail(a.local),
      name: a.name,
      role: a.role,
      emailVerified: a.emailVerified,
      phone: a.phone ?? null,
      language: a.language ?? "English",
      region: a.region ?? "Vietnam",
      currencyDisplay: "USD ($)",
      isPaused: !!a.isPaused,
      pausedAt: a.isPaused ? daysAgo(5) : null,
      bannedAt: a.banned ? daysAgo(7) : null,
      createdAt: isNew ? ANCHOR : daysAgo(120),
    };
    const current = await ctx.db.user.findUnique({ where: { id } });
    const sameHash = current?.passwordHash
      ? await bcrypt.compare(password, current.passwordHash)
      : false;
    await upsert(
      ctx,
      "user",
      { id },
      sameHash ? data : { ...data, passwordHash: await passwordHash() },
      {
        // 2FA fields are owned by the `api` module (enabled through the real endpoints).
      },
    );
  }

  for (const t of TALENTS) {
    const id = talentId(t.account);
    await upsert(
      ctx,
      "talentProfile",
      { id },
      {
        id,
        userId: userId(t.account),
        slug: talentSlug(t.account),
        headline: t.headline ?? null,
        bio: t.bio ?? null,
        location: t.location ?? null,
        country: t.country ?? null,
        timezone: t.timezone ?? null,
        yearsExperience: t.yearsExperience ?? null,
        level: t.level,
        resumeUrl: t.cv ? cvUrl(env, t.account, t.cv) : null,
        portfolioUrl: t.portfolioUrl ?? null,
        githubUrl: t.githubUrl ?? null,
        linkedinUrl: t.linkedinUrl ?? null,
        isOpenToWork: t.isOpenToWork ?? true,
        visibility: t.visibility ?? "PUBLIC",
        desiredSalaryMin: t.desiredSalaryMin ?? null,
        desiredSalaryMax: t.desiredSalaryMax ?? null,
        currency: t.currency ?? "USD",
        primaryRole: t.primaryRole ?? null,
        rightToWork: t.rightToWork ?? null,
        employmentTypes: t.employmentTypes ?? [],
        timezoneOverlap: t.timezoneOverlap ?? [],
        noticePeriod: t.noticePeriod ?? null,
        isVerified: t.verification === "VERIFIED",
        verifiedAt: t.verification === "VERIFIED" ? daysAgo(60) : null,
        verificationEmail:
          t.verification && t.verification !== "NOT_SUBMITTED"
            ? emailOf(t.account)
            : null,
        verificationStatus: t.verification ?? "NOT_SUBMITTED",
        createdAt: t.minimal ? ANCHOR : daysAgo(119),
      },
    );
  }

  for (const c of COMPANIES) {
    const id = employerId(c.key);
    const verified = c.verification === "VERIFIED" && !c.suspended;
    await upsert(
      ctx,
      "employerProfile",
      { id },
      {
        id,
        userId: userId(c.owner),
        companyName: c.companyName,
        slug: qaSlug(`company-${c.key.replace("CO_", "")}`),
        logoUrl: c.logoUrl ?? null,
        websiteUrl: c.websiteUrl ?? null,
        description: c.description ?? null,
        industry: c.industry ?? null,
        size: c.size ?? null,
        founded: c.founded ?? null,
        hqCountry: c.hqCountry ?? null,
        hqCity: c.hqCity ?? null,
        hqAddress: c.hqAddress ?? null,
        benefits: c.benefits ?? [],
        linkedinUrl: c.linkedinUrl ?? null,
        facebookUrl: c.facebookUrl ?? null,
        videoUrl: c.videoUrl ?? null,
        coverImageUrl: c.coverImageUrl ?? null,
        isVerified: verified,
        verifiedAt: verified ? daysAgo(90) : null,
        suspendedAt: c.suspended ? daysAgo(6) : null,
        verificationEmail: c.verificationEmail ?? null,
        verificationStatus: c.verification,
        createdAt: daysAgo(118),
      },
    );
    for (const [acct, role] of c.members) {
      await upsert(
        ctx,
        "companyMember",
        { userId: userId(acct) },
        {
          employerId: id,
          role,
          createdAt: daysAgo(acct === c.owner ? 118 : 100),
        },
        { createExtra: { id: qaId(`member:${acct}`) } },
      );
    }
  }
}

// ─── talents: skills, experience, highlights, verification, prefs ────────
export async function seedTalentDetails(
  ctx: SeedContext,
  refs: Refs,
): Promise<void> {
  for (const t of TALENTS) {
    const tid = talentId(t.account);
    const skillIds: string[] = [];
    for (const [name, years] of t.skills) {
      const skillId = refs.skill.get(name)!;
      skillIds.push(skillId);
      await upsert(
        ctx,
        "talentSkill",
        { talentId_skillId: { talentId: tid, skillId } },
        { talentId: tid, skillId, yearsExp: years ?? null },
      );
    }
    await prune(ctx, "talentSkill", {
      talentId: tid,
      skillId: { notIn: skillIds },
    });

    const expIds: string[] = [];
    for (const [i, e] of (t.experience ?? []).entries()) {
      const id = qaId(`exp:${t.account}:${i}`);
      expIds.push(id);
      await upsert(
        ctx,
        "workExperience",
        { id },
        {
          id,
          talentId: tid,
          company: e.company,
          title: e.title,
          location: e.location ?? null,
          description: e.description ?? null,
          startDate: new Date(Date.UTC(e.from[0], e.from[1] - 1, 1)),
          endDate: e.to ? new Date(Date.UTC(e.to[0], e.to[1] - 1, 1)) : null,
        },
      );
    }
    await prune(ctx, "workExperience", {
      talentId: tid,
      id: { notIn: expIds },
    });

    const hlIds: string[] = [];
    const hl = async (
      key: string,
      data: Record<string, unknown>,
    ): Promise<void> => {
      const id = qaId(`hl:${t.account}:${key}`);
      hlIds.push(id);
      await upsert(
        ctx,
        "profileHighlight",
        { id },
        {
          id,
          talentId: tid,
          subtitle: null,
          description: null,
          tag: null,
          url: null,
          startYear: null,
          endYear: null,
          ...data,
        },
      );
    };
    for (const [i, e] of (t.education ?? []).entries())
      await hl(`edu:${i}`, {
        type: "EDUCATION",
        title: e.school,
        subtitle: e.degree ?? null,
        startYear: e.startYear,
        endYear: e.endYear ?? null,
      });
    for (const [i, [name, level]] of (t.languages ?? []).entries())
      await hl(`lang:${i}`, { type: "LANGUAGE", title: name, subtitle: level });
    for (const [i, p] of (t.portfolio ?? []).entries())
      await hl(`pf:${i}`, {
        type: "PORTFOLIO",
        title: p.title,
        subtitle: p.subtitle ?? null,
        description: p.description ?? null,
        tag: p.tag ?? null,
        url: p.url ?? null,
      });
    await prune(ctx, "profileHighlight", {
      talentId: tid,
      id: { notIn: hlIds },
    });

    if (t.verification === "PENDING") {
      const id = qaId(`talent-verification:${t.account}`);
      await upsert(
        ctx,
        "talentEmailVerification",
        { id },
        {
          id,
          talentId: tid,
          email: emailOf(t.account),
          expiresAt: daysFromNow(1),
          consumedAt: null,
        },
        { createExtra: { token: randomBytes(32).toString("hex") } },
      );
    }
  }
  for (const [acct, prefs] of Object.entries(NOTIFICATION_PREFS)) {
    await upsert(
      ctx,
      "notificationPreference",
      { userId: userId(acct) },
      prefs,
      { createExtra: { id: qaId(`prefs:${acct}`), userId: userId(acct) } },
    );
  }
  for (const [acct, provider] of LINKED_ACCOUNTS) {
    const providerAccountId = `qa-${provider}-${acct.toLowerCase()}`;
    await upsert(
      ctx,
      "account",
      { provider_providerAccountId: { provider, providerAccountId } },
      { userId: userId(acct), type: "oauth", createdAt: daysAgo(30) },
      {
        createExtra: {
          id: qaId(`oauth:${acct}:${provider}`),
          provider,
          providerAccountId,
        },
      },
    );
  }
}

// ─── companies: verification documents, team invitations ─────────────────
export async function seedCompanyDetails(
  ctx: SeedContext,
  verificationPdf: Buffer,
): Promise<void> {
  const docId = qaId("company-doc:CO_PENDING");
  await upsert(
    ctx,
    "companyVerificationDocument",
    { id: docId },
    {
      id: docId,
      employerId: employerId("CO_PENDING"),
      filename: "business-registration-qa-saigon-robotics.pdf",
      byteLength: verificationPdf.length,
      sha256: createHash("sha256").update(verificationPdf).digest("hex"),
      contents: verificationPdf,
      createdAt: daysAgo(4),
    },
    { createOnly: true },
  );

  for (const ti of TEAM_INVITATIONS) {
    const id = qaId(`team-invite:${ti.key}`);
    await upsert(
      ctx,
      "teamInvitation",
      { id },
      {
        id,
        employerId: employerId(ti.company),
        email: testEmail(ti.email),
        role: ti.role,
        status: ti.status,
        invitedById: userId(ti.invitedBy),
        expiresAt: daysFromNow(ti.expiresInDays),
        respondedAt: ti.status === "REVOKED" ? daysAgo(1) : null,
        createdAt: daysAgo(Math.max(1, 7 - ti.expiresInDays)),
      },
      { createExtra: { token: randomBytes(32).toString("hex") } },
    );
  }
}

// ─── jobs ─────────────────────────────────────────────────────────────────
export async function seedJobs(ctx: SeedContext, refs: Refs): Promise<void> {
  const appCount = new Map<string, number>();
  for (const a of APPLICATIONS)
    appCount.set(a.job, (appCount.get(a.job) ?? 0) + 1);

  for (const j of JOBS) {
    const id = jobId(j.key);
    const paid = j.status !== "DRAFT";
    const published = ["ACTIVE", "CLOSED", "EXPIRED"].includes(j.status);
    const expiresAt =
      j.expiresIn !== undefined
        ? daysFromNow(j.expiresIn)
        : j.status === "CLOSED"
          ? daysAgo(Math.max(0, j.age - 30))
          : null;
    await upsert(
      ctx,
      "job",
      { id },
      {
        id,
        employerId: employerId(j.company),
        title: j.title,
        slug: jobSlug(j.key),
        description: j.description!,
        requirements: jobRequirements(j),
        responsibilities: jobResponsibilities(j),
        jobType: j.jobType,
        level: j.level,
        salaryMin: j.salary[0],
        salaryMax: j.salary[1],
        currency: j.currency ?? "USD",
        isRemote: j.isRemote,
        timezone: j.timezone ?? null,
        country: j.country ?? null,
        applicationUrl: null,
        status: j.status,
        planType: j.planType ?? "STANDARD",
        planPaid: paid,
        paidAt: paid ? daysAgo(j.age) : null,
        benefits: j.benefits ?? [],
        reviewNote: j.reviewNote ?? null,
        isFeatured: j.planType === "FEATURED" && j.status === "ACTIVE",
        viewCount: published ? (appCount.get(j.key) ?? 0) * 17 + j.age * 3 : 0,
        applyCount: appCount.get(j.key) ?? 0,
        publishedAt: published ? daysAgo(j.age) : null,
        expiresAt,
        rejectedAt:
          j.status === "REJECTED" ? daysAgo(Math.max(0, j.age - 1)) : null,
        stripeSessionId: null,
        createdAt: daysAgo(j.age + 1),
      },
      { createOnly: j.createOnly },
    );

    const catIds = j.categories.map((c) => refs.category.get(c)!);
    for (const categoryId of catIds)
      await upsert(
        ctx,
        "jobCategory",
        { jobId_categoryId: { jobId: id, categoryId } },
        { jobId: id, categoryId },
      );
    await prune(ctx, "jobCategory", {
      jobId: id,
      categoryId: { notIn: catIds },
    });
    const skillRows = [
      ...j.required.map((s) => [s, true] as const),
      ...(j.optional ?? []).map((s) => [s, false] as const),
    ];
    const skillIds = skillRows.map(([s]) => refs.skill.get(s)!);
    for (const [s, isRequired] of skillRows) {
      const skillId = refs.skill.get(s)!;
      await upsert(
        ctx,
        "jobSkill",
        { jobId_skillId: { jobId: id, skillId } },
        { jobId: id, skillId, isRequired },
      );
    }
    await prune(ctx, "jobSkill", { jobId: id, skillId: { notIn: skillIds } });
  }
}

// ─── applications + status timeline ──────────────────────────────────────
const interviewByApp = new Map(INTERVIEWS.map((i) => [i.app, i]));
const slotDate = ([d, h]: [number, number]): Date => daysFromNow(d, h);

/** Event timestamps consistent with the interview: pre-interview stages before it, offer/decision after it. */
export function eventTimes(
  a: ApplicationDef,
): { status: ApplicationStatus; at: Date }[] {
  const path = PATHS[a.path]!;
  const applied = daysAgo(a.appliedDaysAgo, 2);
  const now = ANCHOR; // deterministic for the day: same timeline on every run
  const iv = interviewByApp.get(a.key);
  const ivAt =
    iv && iv.status === "CONFIRMED"
      ? slotDate(iv.slots[iv.confirmedIndex!]!)
      : null;
  const split = path.indexOf("INTERVIEW");
  const preEnd =
    ivAt && ivAt < now && split >= 0
      ? new Date(ivAt.getTime() - 24 * HOUR)
      : new Date(applied.getTime() + (now.getTime() - applied.getTime()) * 0.6);
  const pre = split >= 0 ? path.slice(0, split + 1) : path;
  const post = split >= 0 ? path.slice(split + 1) : [];
  const out: { status: ApplicationStatus; at: Date }[] = [];
  pre.forEach((status, i) =>
    out.push({
      status,
      at: new Date(
        applied.getTime() +
          ((preEnd.getTime() - applied.getTime()) * i) /
            Math.max(1, pre.length - 1),
      ),
    }),
  );
  const postStart =
    ivAt && ivAt < now
      ? new Date(ivAt.getTime() + 6 * HOUR)
      : new Date(preEnd.getTime() + HOUR);
  post.forEach((status, i) =>
    out.push({
      status,
      at: new Date(
        postStart.getTime() +
          ((now.getTime() - postStart.getTime()) * 0.7 * i) /
            Math.max(1, post.length),
      ),
    }),
  );
  return out;
}

export async function seedApplications(
  ctx: SeedContext,
  env: SeedEnv,
): Promise<void> {
  const talentCv = new Map(TALENTS.map((t) => [t.account, t.cv]));
  for (const a of APPLICATIONS) {
    const id = applicationId(a.key);
    const events = eventTimes(a);
    const final = events[events.length - 1]!.status;
    const resume =
      a.resume === "none"
        ? null
        : a.resume === "profile" || !a.resume
          ? talentCv.get(a.talent)
            ? cvUrl(env, a.talent, talentCv.get(a.talent)!)
            : null
          : cvUrl(env, a.talent, a.resume);
    await upsert(
      ctx,
      "application",
      { id },
      {
        id,
        jobId: jobId(a.job),
        talentId: talentId(a.talent),
        coverLetter: a.coverLetter ?? null,
        resumeUrl: resume,
        status: final,
        notes: a.notes ?? null,
        appliedAt: events[0]!.at,
        viewedAt: events.length > 1 ? events[1]!.at : null,
        lastReminderSentAt: null,
        contactPhone: a.contactPhone ?? null,
        rejectionReason: a.rejectionReason ?? null,
        offerSalary: a.offer?.salary ?? null,
        offerBenefits: a.offer?.benefits ?? null,
        offerStartDate: a.offer
          ? new Date(
              `${daysFromNow(a.offer.startInDays).toISOString().slice(0, 10)}T00:00:00.000Z`,
            )
          : null,
        offerDeclineReason:
          final === "DECLINED" ? (a.offer?.declineReason ?? null) : null,
        cvAnalysisRegeneratedAt: null,
      },
    );
    const evtIds: string[] = [];
    for (const [i, e] of events.entries()) {
      const eid = qaId(`event:${a.key}:${i}`);
      evtIds.push(eid);
      await upsert(
        ctx,
        "applicationStatusEvent",
        { id: eid },
        { id: eid, applicationId: id, status: e.status, createdAt: e.at },
      );
    }
    await prune(ctx, "applicationStatusEvent", {
      applicationId: id,
      id: { notIn: evtIds },
    });
  }
}

// ─── interviews, scorecards, reviews ─────────────────────────────────────
const ivCreatedAt = (iv: InterviewDef): Date => {
  const app = APPLICATIONS.find((a) => a.key === iv.app)!;
  return eventTimes(app).find((e) => e.status === "INTERVIEW")!.at;
};

export async function seedInterviews(ctx: SeedContext): Promise<void> {
  for (const iv of INTERVIEWS) {
    const appId = applicationId(iv.app);
    const slots = iv.slots.map(slotDate);
    await upsert(
      ctx,
      "interview",
      { applicationId: appId },
      {
        durationMinutes: iv.durationMinutes,
        proposedSlots: slots,
        confirmedSlot:
          iv.confirmedIndex !== undefined ? slots[iv.confirmedIndex]! : null,
        meetingUrl: `https://meet.remotesea.test/${slugify(iv.app)}`,
        status: iv.status,
        interviewerId: iv.interviewer ? userId(iv.interviewer) : null,
        title: iv.title,
        platform: iv.platform,
        cancelReason: iv.cancelReason ?? null,
        cancelledAt: iv.status === "CANCELLED" ? daysAgo(1) : null,
        createdAt: ivCreatedAt(iv),
      },
      {
        createExtra: { id: qaId(`interview:${iv.app}`), applicationId: appId },
      },
    );
  }
  for (const s of SCORECARDS) {
    const iv = interviewByApp.get(s.app)!;
    const at = new Date(
      slotDate(iv.slots[iv.confirmedIndex!]!).getTime() + (s.round + 1) * HOUR,
    );
    await upsert(
      ctx,
      "interviewScorecard",
      {
        authorId_applicationId_round: {
          authorId: userId(s.author),
          applicationId: applicationId(s.app),
          round: s.round,
        },
      },
      {
        roundName: s.roundName,
        recommendation: s.recommendation,
        note: s.note ?? null,
        technicalRating: s.ratings[0],
        communicationRating: s.ratings[1],
        cultureFitRating: s.ratings[2],
        strengths: s.strengths,
        improvements: s.improvements,
        createdAt: at,
      },
      {
        createExtra: {
          id: qaId(`scorecard:${s.author}:${s.app}:${s.round}`),
          authorId: userId(s.author),
          applicationId: applicationId(s.app),
          round: s.round,
        },
      },
    );
  }
  for (const r of REVIEWS) {
    const app = APPLICATIONS.find((a) => a.key === r.app)!;
    const owner = COMPANIES.find(
      (c) => c.key === jobByKey.get(app.job)!.company,
    )!.owner;
    const reviewer = r.direction === "TALENT_TO_EMPLOYER" ? app.talent : owner;
    const reviewee = r.direction === "TALENT_TO_EMPLOYER" ? owner : app.talent;
    const iv = interviewByApp.get(r.app)!;
    await upsert(
      ctx,
      "review",
      {
        reviewerId_applicationId: {
          reviewerId: userId(reviewer),
          applicationId: applicationId(r.app),
        },
      },
      {
        direction: r.direction,
        revieweeId: userId(reviewee),
        overallRating: r.overall,
        communicationRating: r.communication ?? null,
        professionalismRating: r.professionalism ?? null,
        interviewProcessRating: r.interviewProcess ?? null,
        reliabilityRating: r.reliability ?? null,
        title: r.title,
        comment: r.comment,
        status: "PUBLISHED",
        createdAt: new Date(
          slotDate(iv.slots[iv.confirmedIndex!]!).getTime() + 20 * HOUR,
        ),
      },
      {
        createExtra: {
          id: qaId(`review:${reviewer}:${r.app}`),
          reviewerId: userId(reviewer),
          applicationId: applicationId(r.app),
        },
      },
    );
  }
}

// ─── engagement: messages, comments, notifications, saved, alerts, reports, invitations, views ──
export async function seedEngagement(
  ctx: SeedContext,
  refs: Refs,
): Promise<void> {
  const appliedAt = new Map(
    APPLICATIONS.map((a) => [a.key, eventTimes(a)[0]!.at]),
  );
  const cap = (d: Date): Date =>
    new Date(Math.min(d.getTime(), ANCHOR.getTime() - 60_000));

  for (const m of MESSAGES) {
    for (const [i, [sender, body, hours]] of m.thread.entries()) {
      const id = qaId(`message:${m.app}:${i}`);
      await upsert(
        ctx,
        "message",
        { id },
        {
          id,
          applicationId: applicationId(m.app),
          senderId: userId(sender),
          body,
          createdAt: cap(
            new Date(appliedAt.get(m.app)!.getTime() + hours * HOUR),
          ),
        },
      );
    }
  }
  for (const [i, c] of COMMENTS.entries()) {
    const id = qaId(`comment:${c.app}:${i}`);
    await upsert(
      ctx,
      "applicationComment",
      { id },
      {
        id,
        applicationId: applicationId(c.app),
        authorId: userId(c.author),
        body: c.body,
        createdAt: cap(
          new Date(appliedAt.get(c.app)!.getTime() + c.hoursAfter * HOUR),
        ),
      },
    );
  }
  for (const n of NOTIFICATIONS) {
    const id = qaId(`notification:${n.key}`);
    const link = n.link
      ?.replace(/\{app:([^}]+)\}/, (_, k: string) => applicationId(k))
      .replace(/\{job:([^}]+)\}/, (_, k: string) => jobSlug(k))
      .replace(/\{jobid:([^}]+)\}/, (_, k: string) => jobId(k));
    const createdAt = daysAgo(n.daysAgo, 2);
    await upsert(
      ctx,
      "notification",
      { id },
      {
        id,
        userId: userId(n.user),
        type: n.type,
        title: n.title,
        body: n.body ?? null,
        link: link ?? null,
        readAt: n.read ? new Date(createdAt.getTime() + HOUR) : null,
        createdAt,
      },
    );
  }
  for (const [acct, job, d] of SAVED_JOBS) {
    await upsert(
      ctx,
      "savedJob",
      { userId_jobId: { userId: userId(acct), jobId: jobId(job) } },
      {
        userId: userId(acct),
        jobId: jobId(job),
        createdAt: d === 0 ? ANCHOR : daysAgo(d, 1),
      },
    );
  }
  for (const al of ALERTS) {
    const id = qaId(`alert:${al.key}`);
    await upsert(
      ctx,
      "jobAlert",
      { id },
      {
        id,
        userId: userId(al.user),
        name: al.name,
        keywords: al.keywords ?? null,
        jobType: al.jobType ?? null,
        level: al.level ?? null,
        salaryMin: al.salaryMin ?? null,
        country: al.country ?? null,
        timezone: al.timezone ?? null,
        frequency: al.frequency,
        isActive: al.isActive,
        lastSentAt:
          al.lastSentDaysAgo !== undefined ? daysAgo(al.lastSentDaysAgo) : null,
        createdAt: daysAgo(30),
      },
    );
    const catIds = (al.categories ?? []).map((c) => refs.category.get(c)!);
    for (const categoryId of catIds)
      await upsert(
        ctx,
        "alertCategory",
        { alertId_categoryId: { alertId: id, categoryId } },
        { alertId: id, categoryId },
      );
    await prune(ctx, "alertCategory", {
      alertId: id,
      categoryId: { notIn: catIds },
    });
  }
  for (const r of REPORTS) {
    const id = qaId(`report:${r.key}`);
    await upsert(
      ctx,
      "jobReport",
      { id },
      {
        id,
        jobId: jobId(r.job),
        reporterId: userId(r.reporter),
        reason: r.reason,
        details: r.details ?? null,
        status: r.status,
        resolvedAt:
          r.status === "OPEN" ? null : daysAgo(Math.max(0, r.daysAgo - 1)),
        legacyDuplicate: false,
        createdAt: daysAgo(r.daysAgo),
      },
      { createOnly: r.createOnly },
    );
  }
  for (const ji of JOB_INVITATIONS) {
    const id = qaId(`job-invitation:${ji.key}`);
    await upsert(
      ctx,
      "jobInvitation",
      { id },
      {
        id,
        jobId: jobId(ji.job),
        talentId: talentId(ji.talent),
        employerId: employerId(jobByKey.get(ji.job)!.company),
        message: ji.message,
        status: ji.status,
        respondedAt:
          ji.status === "PENDING" ? null : daysAgo(Math.max(0, ji.daysAgo - 1)),
        createdAt: daysAgo(ji.daysAgo),
      },
    );
  }
  // Keyed by the deterministic id, not the (viewer, talent, viewDate) unique:
  // viewDate is relative to the run date, so on a later day the composite key
  // no longer matches the row an earlier run created and a create would collide
  // on id. A seed row whose date moved is removed first, then recreated, so the
  // shift never trips the composite unique either.
  for (const [viewer, talent, offset] of PROFILE_VIEWS) {
    const id = qaId(`view:${viewer}:${talent}:${offset}`);
    const viewDate = dateOnly(offset);
    await prune(ctx, "profileView", { id, NOT: { viewDate } });
    await upsert(
      ctx,
      "profileView",
      { id },
      { createdAt: daysFromNow(offset, 4) },
      {
        createExtra: {
          viewerId: userId(viewer),
          talentId: talentId(talent),
          viewDate,
        },
      },
    );
  }
  // Silence unused-import lint for accountByKey (kept for future scenarios).
  void accountByKey;
}
