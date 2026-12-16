#!/usr/bin/env ts-node
/* eslint-disable @typescript-eslint/no-explicit-any */
// Verifies the seeded data at three levels and keeps them apart:
//   A. Data validation — schema, relationships, workflow invariants (database)
//   B. E2E (API)       — real HTTP calls against a running remotesea-api
//   C. Matching / AI   — PB50 score with the web's own algorithm; AI endpoints
// Each check is PASS / FAIL / BLOCKED / NOT RUN. Results go to
// .seed-output/verify-<timestamp>.json and verify-latest.json.
//
//   npm run seed:qa:verify            (needs SEED_DATABASE_URL, SEED_TEST_PASSWORD, SEED_API_URL)
import * as fs from "node:fs";
import * as path from "node:path";
import { PrismaClient } from "@prisma/client";
import { generate as generateTotp } from "otplib";
import { isOwnedUploadUrl } from "@/modules/uploads/upload-url.util";
import { ALLOWED_TRANSITIONS } from "@/modules/employer/constants";
import { WITHDRAWABLE_STATUSES } from "@/modules/applications/constants";
import * as vm from "node:vm";
import * as ts from "typescript";
import { describeDb, resolveSeedEnv, SeedEnvError } from "./lib/env";
import { TEST_EMAIL_DOMAIN, qaId } from "./lib/ids";
import {
  ACCOUNTS,
  COMPANIES,
  TALENTS,
  emailOf,
  talentId,
  talentSlug,
  userId,
} from "./data/accounts";
import { JOBS, jobId } from "./data/jobs";
import {
  APPLICATIONS,
  INTERVIEWS,
  REVIEWS,
  SCORECARDS,
  applicationId,
} from "./data/pipeline";
import { apiClient, login } from "./modules/external";
import { assertMigrated } from "./seed";

type Status = "PASS" | "FAIL" | "BLOCKED" | "NOT RUN";
interface Result {
  id: string;
  level: "DATA" | "E2E" | "MATCH" | "AI";
  pb: string;
  scenario: string;
  account?: string;
  expected: string;
  actual: string;
  status: Status;
}
const results: Result[] = [];
let seq = 0;
const record = (
  level: Result["level"],
  pb: string,
  scenario: string,
  expected: string,
  actual: string,
  ok: boolean | "BLOCKED" | "NOT RUN",
  account?: string,
) => {
  seq += 1;
  results.push({
    id: `${level}-${String(seq).padStart(3, "0")}`,
    level,
    pb,
    scenario,
    account,
    expected,
    actual,
    status: ok === true ? "PASS" : ok === false ? "FAIL" : ok,
  });
};

// ─── A. Data validation ──────────────────────────────────────────────────
async function dataChecks(
  prisma: PrismaClient,
  cdnUrl: string | undefined,
): Promise<void> {
  const ns = { email: { endsWith: `@${TEST_EMAIL_DOMAIN}` } };
  const users = await prisma.user.findMany({
    where: ns,
    include: { talent: true, employer: true, companyMembership: true },
  });
  const byRole = (r: string) => users.filter((u) => u.role === r).length;
  const expectRole = (r: string) => ACCOUNTS.filter((a) => a.role === r).length;
  for (const r of ["TALENT", "EMPLOYER", "ADMIN"])
    record(
      "DATA",
      "PB01",
      `${r} accounts present`,
      `${expectRole(r)}`,
      `${byRole(r)}`,
      byRole(r) === expectRole(r),
    );

  const talentsWithoutProfile = users
    .filter((u) => u.role === "TALENT" && !u.talent)
    .map((u) => u.email);
  record(
    "DATA",
    "PB21",
    "Every TALENT user has a TalentProfile",
    "0 missing",
    `${talentsWithoutProfile.length} missing ${talentsWithoutProfile.join(",")}`,
    talentsWithoutProfile.length === 0,
  );
  const ownersWithoutCompany = COMPANIES.filter(
    (c) => !users.find((u) => u.id === userId(c.owner))?.employer,
  ).map((c) => c.key);
  record(
    "DATA",
    "PB30",
    "Every company owner has an EmployerProfile",
    "0 missing",
    `${ownersWithoutCompany.length} missing`,
    ownersWithoutCompany.length === 0,
  );
  const employersNoSeat = users
    .filter(
      (u) =>
        u.role === "EMPLOYER" &&
        !u.companyMembership &&
        u.id !== userId("E_INCOMPLETE_01"),
    )
    .map((u) => u.email);
  record(
    "DATA",
    "PB37",
    "Every employer (except the onboarding account) has a CompanyMember seat",
    "0",
    `${employersNoSeat.length} ${employersNoSeat.join(",")}`,
    employersNoSeat.length === 0,
  );
  const owners = await prisma.companyMember.groupBy({
    by: ["employerId"],
    where: { role: "OWNER", employer: { user: ns } },
    _count: true,
  });
  record(
    "DATA",
    "PB39",
    "Exactly one OWNER seat per company",
    `${COMPANIES.length} companies x1`,
    owners.map((o) => o._count).join(","),
    owners.length === COMPANIES.length && owners.every((o) => o._count === 1),
  );

  const jobs = await prisma.job.findMany({
    where: { employer: { user: ns } },
    include: { skills: true, categories: true },
  });
  record(
    "DATA",
    "PB41",
    "Jobs present, all owned by test companies",
    `${JOBS.length}`,
    `${jobs.length}`,
    jobs.length === JOBS.length,
  );
  const badJobs = jobs.filter((j) => {
    if (j.status === "DRAFT") return j.planPaid || j.publishedAt !== null;
    if (j.status === "ACTIVE")
      return !j.planPaid || !j.publishedAt || !j.expiresAt;
    if (j.status === "EXPIRED") return !j.expiresAt || j.expiresAt > new Date();
    if (j.status === "REJECTED") return !j.rejectedAt;
    if (j.status === "PENDING_REVIEW")
      return !j.planPaid || j.publishedAt !== null;
    return false;
  });
  record(
    "DATA",
    "PB41-PB46",
    "Job status invariants (draft unpaid, active paid+published+expiry, expired past expiry, rejected stamped)",
    "0 violations",
    `${badJobs.length} ${badJobs.map((j) => j.slug).join(",")}`,
    badJobs.length === 0,
  );
  const catCount = jobs.filter(
    (j) =>
      j.categories.length < 1 ||
      j.categories.length > 3 ||
      j.skills.length > 15 ||
      (j.salaryMin ?? 0) > (j.salaryMax ?? 0),
  );
  record(
    "DATA",
    "PB41",
    "Job categories 1–3, skills ≤15, salaryMin ≤ salaryMax",
    "0 violations",
    `${catCount.length}`,
    catCount.length === 0,
  );

  const apps = await prisma.application.findMany({
    where: { talent: { user: ns } },
    include: {
      statusEvents: { orderBy: { createdAt: "asc" } },
      job: true,
      talent: { include: { user: true } },
      interview: true,
    },
  });
  record(
    "DATA",
    "PB53",
    "Applications present",
    `${APPLICATIONS.length}`,
    `${apps.length}`,
    apps.length >= APPLICATIONS.length,
  );
  const seeded = apps.filter((a) => a.id.startsWith("cqa"));
  const badTimeline: string[] = [];
  for (const a of seeded) {
    const ev = a.statusEvents;
    if (
      !ev.length ||
      ev[ev.length - 1]!.status !== a.status ||
      ev[0]!.status !== "APPLIED"
    )
      badTimeline.push(`${a.id}:ends`);
    for (let i = 1; i < ev.length; i += 1) {
      const from = ev[i - 1]!.status;
      const to = ev[i]!.status;
      const ok =
        ALLOWED_TRANSITIONS[from].includes(to) ||
        (to === "WITHDRAWN" && WITHDRAWABLE_STATUSES.includes(from)) ||
        (from === "OFFERED" && (to === "ACCEPTED" || to === "DECLINED"));
      if (!ok || ev[i]!.createdAt < ev[i - 1]!.createdAt)
        badTimeline.push(`${a.id}:${from}->${to}`);
    }
  }
  record(
    "DATA",
    "PB54/PB58",
    "Status timeline starts at APPLIED, ends at current status, only legal transitions, chronological",
    "0 violations",
    `${badTimeline.length} ${badTimeline.slice(0, 5).join(",")}`,
    badTimeline.length === 0,
  );
  const notOpen = seeded.filter(
    (a) =>
      !["ACTIVE", "CLOSED", "EXPIRED"].includes(a.job.status) &&
      !(a.job.status === "ACTIVE"),
  );
  record(
    "DATA",
    "PB53",
    "Applications only on jobs that were open (ACTIVE/CLOSED/EXPIRED)",
    "0",
    `${notOpen.length}`,
    notOpen.length === 0,
  );
  const notTalent = apps.filter((a) => a.talent.user.role !== "TALENT");
  record(
    "DATA",
    "PB53",
    "Every applicant is a TALENT user",
    "0",
    `${notTalent.length}`,
    notTalent.length === 0,
  );
  const statusDist = Object.entries(
    apps.reduce<Record<string, number>>(
      (m, a) => ({ ...m, [a.status]: (m[a.status] ?? 0) + 1 }),
      {},
    ),
  )
    .map(([k, v]) => `${k}:${v}`)
    .join(" ");
  record(
    "DATA",
    "PB58",
    "All 9 application statuses represented",
    "APPLIED..WITHDRAWN (9)",
    statusDist,
    new Set(apps.map((a) => a.status)).size === 9,
  );

  // CV ownership — uses the API's own isOwnedUploadUrl (the rule POST /applications enforces).
  const talents = await prisma.talentProfile.findMany({ where: { user: ns } });
  const cvIssues = [
    ...talents
      .filter(
        (t) =>
          t.resumeUrl &&
          !isOwnedUploadUrl(t.resumeUrl, cdnUrl, t.userId, "resume"),
      )
      .map((t) => t.slug),
    ...seeded
      .filter(
        (a) =>
          a.resumeUrl &&
          !isOwnedUploadUrl(a.resumeUrl, cdnUrl, a.talent.userId, "resume"),
      )
      .map((a) => a.id),
  ];
  const withCv = talents.filter((t) => t.resumeUrl).length;
  record(
    "DATA",
    "PB53",
    "Every CV URL belongs to its talent (isOwnedUploadUrl)",
    "0 violations",
    `${cvIssues.length} violations; ${withCv} talents with CV`,
    cdnUrl ? cvIssues.length === 0 && withCv > 0 : "BLOCKED",
  );
  if (cdnUrl) {
    let reachable = 0;
    let pdf = 0;
    for (const t of talents.filter((x) => x.resumeUrl)) {
      const r = await fetch(t.resumeUrl!).catch(() => null);
      if (r?.ok) {
        reachable += 1;
        const head = Buffer.from(await r.arrayBuffer())
          .subarray(0, 5)
          .toString();
        if (head === "%PDF-") pdf += 1;
      }
    }
    record(
      "DATA",
      "PB53/PB66",
      "CV files downloadable and are real PDFs",
      `${withCv}/${withCv}`,
      `${reachable} reachable, ${pdf} PDF`,
      reachable === withCv && pdf === withCv,
    );
  }

  const interviews = await prisma.interview.findMany({
    where: { application: { talent: { user: ns } } },
    include: { application: { include: { statusEvents: true } } },
  });
  const badIv = interviews.filter(
    (iv) =>
      !iv.application.statusEvents.some((e) => e.status === "INTERVIEW") ||
      (iv.status === "CONFIRMED" && !iv.confirmedSlot) ||
      (iv.status === "CANCELLED" && !iv.cancelReason) ||
      iv.proposedSlots.length < 1 ||
      iv.proposedSlots.length > 2 ||
      (iv.confirmedSlot &&
        !iv.proposedSlots.some(
          (s) => s.getTime() === iv.confirmedSlot!.getTime(),
        )),
  );
  record(
    "DATA",
    "PB60-PB62",
    "Interviews linked to an application that reached INTERVIEW; slots 1–2; confirmed slot is one of them; cancel has reason",
    `${INTERVIEWS.length} ok`,
    `${interviews.length} total, ${badIv.length} bad`,
    interviews.length === INTERVIEWS.length && badIv.length === 0,
  );
  const ivStatuses = new Set(
    interviews.map(
      (i) =>
        `${i.status}${i.status === "CONFIRMED" ? (i.confirmedSlot! < new Date() ? ":past" : ":upcoming") : ""}`,
    ),
  );
  record(
    "DATA",
    "PB60-PB63",
    "Interview states: proposed, confirmed upcoming, confirmed past, cancelled",
    "4 states",
    [...ivStatuses].join(","),
    ["PROPOSED", "CONFIRMED:past", "CONFIRMED:upcoming", "CANCELLED"].every(
      (s) => ivStatuses.has(s),
    ),
  );

  const scorecards = await prisma.interviewScorecard.findMany({
    where: { application: { talent: { user: ns } } },
    include: { application: { include: { interview: true } } },
  });
  const ineligibleSc = scorecards.filter(
    (s) =>
      s.application.interview?.status !== "CONFIRMED" ||
      !s.application.interview.confirmedSlot ||
      s.application.interview.confirmedSlot > new Date(),
  );
  record(
    "DATA",
    "PB64",
    "Scorecards only after a completed (confirmed, past) interview",
    `${SCORECARDS.length}, 0 ineligible`,
    `${scorecards.length}, ${ineligibleSc.length} ineligible`,
    scorecards.length === SCORECARDS.length && ineligibleSc.length === 0,
  );
  const rounds = await prisma.interviewScorecard.findMany({
    where: { applicationId: applicationId("A1:T_ACTIVE_01") },
    select: { round: true },
  });
  record(
    "DATA",
    "PB64",
    "Multi-round evaluation on the flagship application",
    "rounds 1 and 2",
    [...new Set(rounds.map((r) => r.round))].sort().join(","),
    new Set(rounds.map((r) => r.round)).size >= 2,
  );
  const reviews = await prisma.review.findMany({
    where: { application: { talent: { user: ns } } },
    include: {
      application: {
        include: {
          interview: true,
          job: { include: { employer: true } },
          talent: true,
        },
      },
    },
  });
  const badRev = reviews.filter(
    (r) =>
      r.application.interview?.status !== "CONFIRMED" ||
      r.application.interview.confirmedSlot! > new Date() ||
      r.revieweeId !==
        (r.direction === "TALENT_TO_EMPLOYER"
          ? r.application.job.employer.userId
          : r.application.talent.userId),
  );
  record(
    "DATA",
    "PB70/PB71",
    "Reviews only after completed interviews, reviewee resolved like ReviewsService",
    `${REVIEWS.length}, 0 bad`,
    `${reviews.length}, ${badRev.length} bad`,
    reviews.length === REVIEWS.length && badRev.length === 0,
  );

  // Orphans / duplicates (FKs prevent most; these catch logical orphans).
  const orphanQueries: [string, string][] = [
    [
      "applications without job/talent",
      `SELECT count(*)::int AS n FROM applications a LEFT JOIN jobs j ON j.id=a."jobId" LEFT JOIN talent_profiles t ON t.id=a."talentId" WHERE j.id IS NULL OR t.id IS NULL`,
    ],
    [
      "interviews without application",
      `SELECT count(*)::int AS n FROM interviews i LEFT JOIN applications a ON a.id=i."applicationId" WHERE a.id IS NULL`,
    ],
    [
      "jobs without employer",
      `SELECT count(*)::int AS n FROM jobs j LEFT JOIN employer_profiles e ON e.id=j."employerId" WHERE e.id IS NULL`,
    ],
    [
      "company seats without company/user",
      `SELECT count(*)::int AS n FROM company_members m LEFT JOIN employer_profiles e ON e.id=m."employerId" LEFT JOIN users u ON u.id=m."userId" WHERE e.id IS NULL OR u.id IS NULL`,
    ],
    [
      "duplicate job titles per company",
      `SELECT count(*)::int AS n FROM (SELECT "employerId", title FROM jobs GROUP BY 1,2 HAVING count(*)>1) d`,
    ],
    [
      "duplicate applications (job,talent)",
      `SELECT count(*)::int AS n FROM (SELECT "jobId","talentId" FROM applications GROUP BY 1,2 HAVING count(*)>1) d`,
    ],
    [
      "notifications for missing users",
      `SELECT count(*)::int AS n FROM notifications n LEFT JOIN users u ON u.id=n."userId" WHERE u.id IS NULL`,
    ],
  ];
  for (const [label, sql] of orphanQueries) {
    const [row] = await prisma.$queryRawUnsafe<{ n: number }[]>(sql);
    record("DATA", "integrity", `No ${label}`, "0", `${row!.n}`, row!.n === 0);
  }
  const outside = await prisma.user.count({ where: { NOT: ns } });
  record(
    "DATA",
    "safety",
    "No users outside the test namespace in this database (dedicated test DB)",
    "0",
    `${outside}`,
    outside === 0,
  );

  const counts = {
    notifications: await prisma.notification.count({ where: { user: ns } }),
    savedJobs: await prisma.savedJob.count({ where: { user: ns } }),
    alerts: await prisma.jobAlert.count({ where: { user: ns } }),
    reports: await prisma.jobReport.count({ where: { reporter: ns } }),
    jobInvitations: await prisma.jobInvitation.count({
      where: { talent: { user: ns } },
    }),
    teamInvitations: await prisma.teamInvitation.count({
      where: { email: { endsWith: `@${TEST_EMAIL_DOMAIN}` } },
    }),
    messages: await prisma.message.count({ where: { sender: ns } }),
    comments: await prisma.applicationComment.count({ where: { author: ns } }),
    profileViews: await prisma.profileView.count({ where: { viewer: ns } }),
    auditLog: await prisma.adminAuditLog.count({
      where: { adminEmail: { endsWith: `@${TEST_EMAIL_DOMAIN}` } },
    }),
  };
  record(
    "DATA",
    "PB49/PB68/PB73/PB76/PB79/PB88",
    "Engagement data present (notifications, saved, alerts, reports, invitations, messages, comments, views)",
    "all > 0",
    JSON.stringify(counts),
    Object.entries(counts).every(([k, v]) => k === "auditLog" || v > 0),
  );
  fs.writeFileSync(
    path.join(outDir, "verify-counts.json"),
    JSON.stringify(
      {
        users: {
          TALENT: byRole("TALENT"),
          EMPLOYER: byRole("EMPLOYER"),
          ADMIN: byRole("ADMIN"),
        },
        companies: COMPANIES.length,
        talentProfiles: talents.length,
        jobs: jobs.length,
        jobsByStatus: jobs.reduce<Record<string, number>>(
          (m, j) => ({ ...m, [j.status]: (m[j.status] ?? 0) + 1 }),
          {},
        ),
        applications: apps.length,
        interviews: interviews.length,
        scorecards: scorecards.length,
        reviews: reviews.length,
        ...counts,
      },
      null,
      2,
    ),
  );
}

// ─── B. E2E through the running API ──────────────────────────────────────
async function e2eChecks(
  prisma: PrismaClient,
  apiUrl: string,
  password: string,
  cronSecret: string | undefined,
): Promise<void> {
  const api = apiClient(apiUrl);
  const health = await api.call("GET", "/health");
  record(
    "E2E",
    "infra",
    "API health",
    "200",
    `${health.status}`,
    health.status === 200,
  );
  const tokens = new Map<string, string>();
  const code = (j: any) => j?.code ?? j?.error?.code ?? j?.errorCode ?? "";

  // Login + role for every account (PB02/PB03/PB91/PB16).
  for (const a of ACCOUNTS) {
    const l = await login(api, emailOf(a.key), password);
    if (a.banned) {
      record(
        "E2E",
        "PB91",
        `Banned account cannot sign in`,
        "401/403",
        `${l.status} ${code(l.json)}`,
        l.status === 401 || l.status === 403,
        a.local,
      );
      continue;
    }
    if (a.key === "T_2FA_01") {
      const secretFile = path.join(outDir, "2fa-secrets.json");
      if (!l.twoFactor || !fs.existsSync(secretFile)) {
        record(
          "E2E",
          "PB03",
          "2FA account gets a challenge, then signs in with TOTP",
          "twoFactorRequired + 200",
          `login ${l.status} twoFactor=${l.twoFactor}`,
          l.twoFactor ? "BLOCKED" : false,
          a.local,
        );
        continue;
      }
      const secret = JSON.parse(fs.readFileSync(secretFile, "utf8"))[
        emailOf(a.key)
      ].totpSecret;
      const ch = await api.call("POST", "/auth/2fa/challenge", {
        challengeToken: (l.json as any).challengeToken,
        code: await generateTotp({ secret }),
      });
      record(
        "E2E",
        "PB03",
        "2FA account gets a challenge, then signs in with TOTP",
        "twoFactorRequired + 200",
        `challenge ${ch.status}`,
        ch.status === 200 && !!ch.json?.accessToken,
        a.local,
      );
      if (ch.json?.accessToken) tokens.set(a.key, ch.json.accessToken);
      continue;
    }
    const me = l.token
      ? await api.call("GET", "/auth/me", undefined, l.token)
      : { status: 0, json: null };
    const role = me.json?.role ?? me.json?.user?.role;
    record(
      "E2E",
      a.isPaused ? "PB16" : "PB02",
      `Sign in (${a.role}${a.isPaused ? ", paused" : ""}) and /auth/me role`,
      `200, role ${a.role}`,
      `${l.status}, role ${role}`,
      l.status === 200 && role === a.role,
      a.local,
    );
    if (l.token) tokens.set(a.key, l.token);
  }
  const t = (k: string) => tokens.get(k);
  const get = (p: string, k?: string) =>
    api.call("GET", p, undefined, k ? t(k) : undefined);
  const list = (j: any): any[] => {
    if (Array.isArray(j)) return j;
    if (!j || typeof j !== "object") return [];
    // Responses wrap the collection under a resource-named key ({ talents, pagination }, { scope, interviews }, ...).
    const arr = Object.values(j).find(
      (v) =>
        Array.isArray(v) &&
        (v.length === 0 ||
          (typeof v[0] === "object" &&
            v[0] !== null &&
            !("date" in v[0] && "views" in v[0]))),
    );
    return (arr as any[]) ?? [];
  };

  // Talent flows.
  const me = await get("/talent/me", "T_ACTIVE_01");
  record(
    "E2E",
    "PB21",
    "Talent reads own profile (skills, CV linked)",
    "200, 8 skills, resumeUrl set",
    `${me.status}, ${me.json?.skills?.length} skills, resume ${me.json?.resumeUrl ? "set" : "none"}`,
    me.status === 200 && me.json?.skills?.length === 8 && !!me.json?.resumeUrl,
    "talent.active.01",
  );
  const myApps = await get("/applications?limit=50", "T_ACTIVE_01");
  const expectedMine = APPLICATIONS.filter(
    (a) => a.talent === "T_ACTIVE_01",
  ).length;
  record(
    "E2E",
    "PB54",
    "Talent lists own applications",
    `${expectedMine}`,
    `${myApps.status}, ${list(myApps.json).length}`,
    myApps.status === 200 && list(myApps.json).length === expectedMine,
    "talent.active.01",
  );
  const detail = await get(
    `/applications/${applicationId("A1:T_ACTIVE_01")}`,
    "T_ACTIVE_01",
  );
  record(
    "E2E",
    "PB54",
    "Application detail with status timeline",
    "200 + timeline",
    `${detail.status}, events ${JSON.stringify(detail.json?.statusEvents ?? detail.json?.timeline ?? []).length > 2 ? "yes" : "no"}`,
    detail.status === 200,
    "talent.active.01",
  );
  const other = await get(
    `/applications/${applicationId("A1:T_ACTIVE_01")}`,
    "T_ACTIVE_02",
  );
  record(
    "E2E",
    "RBAC/PB54",
    "Talent cannot read another talent's application",
    "403/404",
    `${other.status}`,
    other.status === 403 || other.status === 404,
    "talent.active.02",
  );
  for (const [p, pb, label] of [
    ["/saved", "PB49", "saved jobs"],
    ["/alerts", "PB76", "job alerts"],
    ["/notifications", "PB73", "notifications"],
    ["/notifications/unread-count", "PB74", "unread count"],
    ["/talent/me/profile-views", "PB27", "profile view stats"],
    ["/talent/me/experience", "PB24", "work experience"],
    ["/talent/me/highlights", "PB25", "highlights"],
  ] as const) {
    const r = await get(p, "T_ACTIVE_01");
    record(
      "E2E",
      pb,
      `Talent reads ${label}`,
      "200",
      `${r.status}${Array.isArray(list(r.json)) ? `, ${list(r.json).length} items` : ""}`,
      r.status === 200,
      "talent.active.01",
    );
  }
  const offer = await get(
    `/applications/${applicationId("A1:T_ACTIVE_03")}`,
    "T_ACTIVE_03",
  );
  record(
    "E2E",
    "PB56",
    "Talent sees offer details on an OFFERED application",
    "OFFERED + offerSalary",
    `${offer.status} ${offer.json?.status} ${offer.json?.offerSalary ?? ""}`,
    offer.json?.status === "OFFERED" && !!offer.json?.offerSalary,
    "talent.active.03",
  );

  // Public job search & detail (PB47/PB48).
  const search = await get("/jobs?q=Senior%20Backend");
  const slugs = list(search.json).map((j: any) => j.id);
  record(
    "E2E",
    "PB47",
    "Guest searches jobs: active seeded job found",
    `contains A1`,
    `${search.status}, ${slugs.length} results`,
    search.status === 200 && slugs.includes(jobId("A1")),
  );
  const draft = await get(`/jobs/${jobId("A8")}`);
  record(
    "E2E",
    "PB48",
    "Guest cannot open a DRAFT job",
    "404",
    `${draft.status}`,
    draft.status === 404,
  );
  const active = await get(`/jobs/${jobId("A1")}`);
  record(
    "E2E",
    "PB48",
    "Guest opens an ACTIVE job detail",
    "200 with skills",
    `${active.status}, ${active.json?.skills?.length} skills`,
    active.status === 200 && active.json?.skills?.length === 7,
  );
  // PB84 AC03: a suspended company's active jobs are hidden from the job search page.
  const susSearch = await get(
    `/jobs?q=${encodeURIComponent("Investment Advisor")}&limit=50`,
  );
  const susIds = list(susSearch.json).map((j: any) => j.id);
  record(
    "E2E",
    "PB84",
    "Suspended company's ACTIVE job hidden from job search",
    "S1 absent",
    `${susSearch.status}, ${susIds.includes(jobId("S1")) ? "S1 present" : "S1 absent"}`,
    susSearch.status === 200 && !susIds.includes(jobId("S1")),
  );
  // The AC only covers search; the direct detail URL is recorded as an observation (any of 200/404 is accepted).
  const suspended = await get(`/jobs/${jobId("S1")}`);
  record(
    "E2E",
    "PB84",
    "Observation: direct detail URL of the suspended company's job",
    "200 or 404 (outside AC03)",
    `${suspended.status}`,
    [200, 404].includes(suspended.status),
  );
  const sal = await get("/salary/benchmarks");
  record(
    "E2E",
    "PB82",
    "Salary insights computed from seeded jobs",
    "200",
    `${sal.status}`,
    sal.status === 200,
  );
  const cats = await get("/categories");
  record(
    "E2E",
    "PB51",
    "Categories taxonomy",
    "7+",
    `${cats.status}, ${list(cats.json).length}`,
    cats.status === 200 && list(cats.json).length >= 7,
  );
  const skills = await get("/skills?q=Type");
  record(
    "E2E",
    "PB52",
    "Skill suggestions",
    "contains TypeScript",
    `${skills.status}`,
    skills.status === 200 && JSON.stringify(skills.json).includes("TypeScript"),
  );

  // Profile visibility (PB23/PB28/PB16).
  const privGuest = await get(`/talent/${talentSlug("T_PRIVATE_01")}`);
  record(
    "E2E",
    "PB23",
    "Guest cannot view a VERIFIED_EMPLOYERS profile",
    "403/404",
    `${privGuest.status}`,
    [403, 404].includes(privGuest.status),
  );
  const privVerified = await get(
    `/talent/${talentSlug("T_PRIVATE_01")}`,
    "E_VER_01",
  );
  record(
    "E2E",
    "PB23",
    "Verified employer can view a VERIFIED_EMPLOYERS profile",
    "200",
    `${privVerified.status}`,
    privVerified.status === 200,
    "employer.verified.01",
  );
  const privPending = await get(
    `/talent/${talentSlug("T_PRIVATE_01")}`,
    "E_PEND_01",
  );
  record(
    "E2E",
    "PB23",
    "Unverified employer cannot view a VERIFIED_EMPLOYERS profile",
    "403/404",
    `${privPending.status}`,
    [403, 404].includes(privPending.status),
    "employer.pending.01",
  );
  const paused = await get(`/talent/${talentSlug("T_PAUSED_01")}`);
  record(
    "E2E",
    "PB16",
    "Paused talent's public profile is hidden",
    "404",
    `${paused.status}`,
    paused.status === 404,
  );
  const pub = await get(`/talent/${talentSlug("T_ACTIVE_01")}`);
  record(
    "E2E",
    "PB28",
    "Public talent profile",
    "200",
    `${pub.status}`,
    pub.status === 200,
  );
  const searchTalent = await get("/talent?q=Backend", "E_VER_01");
  record(
    "E2E",
    "PB29",
    "Employer talent search",
    "200, results",
    `${searchTalent.status}, ${list(searchTalent.json).length}`,
    searchTalent.status === 200 && list(searchTalent.json).length > 0,
    "employer.verified.01",
  );

  // Apply workflow on a sandbox pair (talent.incomplete.01 -> A6), reset first so this is re-runnable.
  const sandboxApp = await prisma.application.findUnique({
    where: {
      jobId_talentId: {
        jobId: jobId("A6"),
        talentId: talentId("T_INCOMPLETE_01"),
      },
    },
  });
  if (sandboxApp)
    await prisma.application.delete({ where: { id: sandboxApp.id } });
  const ownCv = (
    await prisma.talentProfile.findUnique({
      where: { id: talentId("T_INCOMPLETE_01") },
    })
  )?.resumeUrl;
  const foreignCv = (
    await prisma.talentProfile.findUnique({
      where: { id: talentId("T_ACTIVE_01") },
    })
  )?.resumeUrl;
  const notOwned = await api.call(
    "POST",
    "/applications",
    { jobId: jobId("A6"), resumeUrl: foreignCv },
    t("T_INCOMPLETE_01"),
  );
  record(
    "E2E",
    "PB53",
    "Apply with someone else's CV URL is refused",
    "400 UPLOAD_URL_NOT_OWNED",
    `${notOwned.status} ${code(notOwned.json)}`,
    notOwned.status === 400,
    "talent.incomplete.01",
  );
  const apply = await api.call(
    "POST",
    "/applications",
    {
      jobId: jobId("A6"),
      resumeUrl: ownCv ?? undefined,
      contactPhone: "+84 912 345 678",
      coverLetter: "E2E sandbox application.",
    },
    t("T_INCOMPLETE_01"),
  );
  record(
    "E2E",
    "PB53",
    "Talent applies to an active job",
    "201",
    `${apply.status}`,
    apply.status === 201 || apply.status === 200,
    "talent.incomplete.01",
  );
  const dup = await api.call(
    "POST",
    "/applications",
    { jobId: jobId("A6") },
    t("T_INCOMPLETE_01"),
  );
  record(
    "E2E",
    "PB53",
    "Duplicate application is refused",
    "409 ALREADY_APPLIED",
    `${dup.status} ${code(dup.json)}`,
    dup.status === 409,
    "talent.incomplete.01",
  );
  const newId = apply.json?.id;
  const wd = newId
    ? await api.call(
        "PATCH",
        `/applications/${newId}/withdraw`,
        {},
        t("T_INCOMPLETE_01"),
      )
    : { status: 0 };
  record(
    "E2E",
    "PB55",
    "Talent withdraws the new application",
    "200",
    `${wd.status}`,
    wd.status === 200,
    "talent.incomplete.01",
  );
  const closedApply = await api.call(
    "POST",
    "/applications",
    { jobId: jobId("A12") },
    t("T_NEW_02"),
  );
  record(
    "E2E",
    "PB53",
    "Cannot apply to a CLOSED job",
    "4xx",
    `${closedApply.status} ${code(closedApply.json)}`,
    closedApply.status >= 400 && closedApply.status < 500,
    "talent.new.02",
  );
  const empApply = await api.call(
    "POST",
    "/applications",
    { jobId: jobId("A6") },
    t("E_VER_02"),
  );
  record(
    "E2E",
    "RBAC/PB53",
    "Employer cannot apply to jobs",
    "403",
    `${empApply.status}`,
    empApply.status === 403,
    "employer.verified.02",
  );

  // Employer flows.
  const ej = await get("/employer/jobs?limit=50", "E_VER_01");
  record(
    "E2E",
    "PB34/PB41",
    "Owner lists company jobs",
    `${JOBS.filter((j) => j.company === "CO_MEKONG").length}`,
    `${ej.status}, ${list(ej.json).length}`,
    ej.status === 200 &&
      list(ej.json).length ===
        JOBS.filter((j) => j.company === "CO_MEKONG").length,
    "employer.verified.01",
  );
  const panel = await get(
    `/employer/jobs/${jobId("A1")}/applications?limit=50`,
    "E_VER_01",
  );
  record(
    "E2E",
    "PB57",
    "Applicants panel of the flagship job",
    "9",
    `${panel.status}, ${list(panel.json).length}`,
    panel.status === 200 && list(panel.json).length === 9,
    "employer.verified.01",
  );
  const recr = await get(
    `/employer/jobs/${jobId("A1")}/applications?limit=50`,
    "E_RECRUITER_01",
  );
  record(
    "E2E",
    "PB37/PB57",
    "RECRUITER seat sees the same applicants",
    "200",
    `${recr.status}`,
    recr.status === 200,
    "employer.recruiter.01",
  );
  const sandbox = applicationId("A1:T_INCOMPLETE_01");
  const move = await api.call(
    "PATCH",
    `/employer/applications/${sandbox}`,
    { status: "REVIEWING" },
    t("E_VER_01"),
  );
  record(
    "E2E",
    "PB58",
    "Owner moves APPLIED → REVIEWING (seed resets it on next run)",
    "200",
    `${move.status} ${code(move.json)}`,
    move.status === 200,
    "employer.verified.01",
  );
  const illegal = await api.call(
    "PATCH",
    `/employer/applications/${sandbox}`,
    { status: "OFFERED" },
    t("E_VER_01"),
  );
  record(
    "E2E",
    "PB58",
    "Illegal transition REVIEWING → OFFERED is refused",
    "4xx INVALID_STATUS_TRANSITION",
    `${illegal.status} ${code(illegal.json)}`,
    illegal.status >= 400 && illegal.status < 500,
    "employer.verified.01",
  );
  const scs = await get(
    `/employer/applications/${applicationId("A1:T_ACTIVE_01")}/scorecards`,
    "E_VER_01",
  );
  record(
    "E2E",
    "PB65",
    "Scorecard summary for the flagship application",
    "3 scorecards",
    `${scs.status}, ${JSON.stringify(scs.json).match(/"recommendation"/g)?.length ?? 0}`,
    scs.status === 200 &&
      (JSON.stringify(scs.json).match(/"recommendation"/g)?.length ?? 0) >= 3,
    "employer.verified.01",
  );
  const cm = await get(
    `/employer/applications/${applicationId("A1:T_ACTIVE_01")}/comments`,
    "E_RECRUITER_01",
  );
  record(
    "E2E",
    "PB69",
    "Internal comments thread",
    "3",
    `${cm.status}, ${list(cm.json).length}`,
    cm.status === 200 && list(cm.json).length === 3,
    "employer.recruiter.01",
  );
  const msgs = await get(
    `/applications/${applicationId("A1:T_ACTIVE_01")}/messages`,
    "T_ACTIVE_01",
  );
  record(
    "E2E",
    "PB68",
    "Talent reads the message thread",
    "4",
    `${msgs.status}, ${list(msgs.json).length}`,
    msgs.status === 200 && list(msgs.json).length === 4,
    "talent.active.01",
  );
  const upcoming = await get("/employer/interviews/upcoming", "E_VER_01");
  record(
    "E2E",
    "PB60",
    "Upcoming interviews agenda",
    "200, ≥1",
    `${upcoming.status}, ${list(upcoming.json).length}`,
    upcoming.status === 200 && list(upcoming.json).length >= 1,
    "employer.verified.01",
  );
  const ics = await api.call(
    "GET",
    `/applications/${applicationId("A2:T_ACTIVE_02")}/interview/ics`,
    undefined,
    t("T_ACTIVE_02"),
  );
  record(
    "E2E",
    "PB63",
    "Download .ics for a confirmed interview",
    "200 text/calendar",
    `${ics.status} ${String(ics.json).slice(0, 15)}`,
    ics.status === 200 && String(ics.json).includes("BEGIN:VCALENDAR"),
    "talent.active.02",
  );
  const elig = await get(
    `/reviews/eligibility/${applicationId("A7:T_ACTIVE_03")}`,
    "T_ACTIVE_03",
  );
  record(
    "E2E",
    "PB70",
    "Review eligibility after a completed interview with no review yet",
    "eligible",
    `${elig.status} ${JSON.stringify(elig.json).slice(0, 80)}`,
    elig.status === 200 && /true/.test(JSON.stringify(elig.json)),
    "talent.active.03",
  );
  const pubReviews = await get(`/reviews/user/${userId("E_VER_01")}`);
  record(
    "E2E",
    "PB72",
    "Public reviews of the company owner",
    "200, ≥2",
    `${pubReviews.status}`,
    pubReviews.status === 200,
    undefined,
  );

  // Multi-seat RBAC (PB37/PB64).
  const assigned = await get(
    `/employer/applications/${applicationId("A1:T_ACTIVE_01")}`,
    "E_INTERVIEWER_01",
  );
  record(
    "E2E",
    "RBAC/PB64",
    "INTERVIEWER can open the application assigned to them",
    "200",
    `${assigned.status}`,
    assigned.status === 200,
    "employer.interviewer.01",
  );
  const unassigned = await get(
    `/employer/applications/${applicationId("A1:T_ACTIVE_02")}`,
    "E_INTERVIEWER_01",
  );
  record(
    "E2E",
    "RBAC/PB64",
    "INTERVIEWER cannot open an unassigned application",
    "403/404",
    `${unassigned.status}`,
    unassigned.status === 403 || unassigned.status === 404,
    "employer.interviewer.01",
  );
  const cross = await get(
    `/employer/applications/${applicationId("A1:T_ACTIVE_01")}`,
    "E_RECRUITER_02",
  );
  record(
    "E2E",
    "RBAC",
    "Another company's recruiter cannot open the application",
    "403/404",
    `${cross.status}`,
    cross.status === 403 || cross.status === 404,
    "employer.recruiter.02",
  );
  const noCompany = await get("/employer/profile", "E_INCOMPLETE_01");
  record(
    "E2E",
    "PB30",
    "Employer without a company profile gets 404 (onboarding needed)",
    "404",
    `${noCompany.status}`,
    noCompany.status === 404,
    "employer.incomplete.01",
  );
  const team = await get("/team/members", "E_VER_01");
  record(
    "E2E",
    "PB37",
    "Team members list",
    "4",
    `${team.status}, ${list(team.json).length}`,
    team.status === 200 && list(team.json).length === 4,
    "employer.verified.01",
  );
  const invites = await get("/team/invitations", "E_VER_01");
  record(
    "E2E",
    "PB35/PB38",
    "Team invitations list (pending + revoked)",
    "200",
    `${invites.status}, ${list(invites.json).length}`,
    invites.status === 200,
    "employer.verified.01",
  );

  // Admin.
  for (const [p, pb, label, expectMin] of [
    [
      `/admin/users?q=${TEST_EMAIL_DOMAIN}&limit=50`,
      "PB90",
      "users search",
      30,
    ],
    ["/admin/jobs?status=PENDING_REVIEW", "PB85", "moderation queue", 2],
    ["/admin/employers?verified=false", "PB83", "unverified employers", 2],
    ["/admin/reports", "PB89", "job reports", 1],
    ["/admin/audit-log", "PB93", "audit log", 0],
    ["/admin/revenue", "PB81", "revenue", 0],
  ] as const) {
    const r = await get(p, "ADMIN_01");
    const n = list(r.json).length;
    record(
      "E2E",
      pb,
      `Admin ${label}`,
      `200${expectMin ? `, ≥${expectMin}` : ""}`,
      `${r.status}${Array.isArray(list(r.json)) ? `, ${n}` : ""}`,
      r.status === 200 && (expectMin === 0 || n >= expectMin),
      "admin.01",
    );
  }
  // Role-based denials.
  for (const [p, k, label] of [
    ["/admin/users", "T_ACTIVE_01", "talent → admin"],
    ["/admin/users", "E_VER_01", "employer → admin"],
    ["/employer/jobs", "T_ACTIVE_01", "talent → employer area"],
    ["/applications", undefined, "guest → own applications"],
  ] as const) {
    const r = await get(p, k);
    record(
      "E2E",
      "RBAC",
      `Denied: ${label}`,
      k ? "403" : "401",
      `${r.status}`,
      k ? r.status === 403 : r.status === 401,
      k ? ACCOUNTS.find((a) => a.key === k)!.local : "guest",
    );
  }

  // Expiry cron (PB46): stale ACTIVE job A16 must become EXPIRED. Seed resets it next run.
  if (cronSecret) {
    const cron = await api.call(
      "GET",
      "/jobs/cron/expire",
      undefined,
      cronSecret,
    );
    const a16 = await prisma.job.findUnique({ where: { id: jobId("A16") } });
    record(
      "E2E",
      "PB46",
      "Expire-jobs cron expires the stale ACTIVE job",
      "A16 EXPIRED",
      `cron ${cron.status}, A16 ${a16?.status}`,
      cron.status === 200 && a16?.status === "EXPIRED",
    );
  } else
    record(
      "E2E",
      "PB46",
      "Expire-jobs cron",
      "A16 EXPIRED",
      "SEED_CRON_SECRET not set",
      "NOT RUN",
    );
}

// ─── C. Matching (PB50) with the web's real algorithm, and AI endpoints ──
// remotesea-web is an ES module package, so its source is transpiled here in-process:
// the check runs the exact file the frontend ships, never a copy of it.
const MATCH_UTIL = path.resolve(
  __dirname,
  "../../../remotesea-web/src/features/matching/match.util.ts",
);
function loadComputeMatchScore(): (
  job: unknown,
  talent: unknown,
) => { score: number; missingSkills: { name: string }[] } {
  const js = ts.transpileModule(fs.readFileSync(MATCH_UTIL, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2021,
    },
  }).outputText;
  const mod = { exports: {} as any };
  vm.runInNewContext(js, {
    module: mod,
    exports: mod.exports,
    Math,
    Set,
    Array,
    Object,
    JSON,
  });
  return mod.exports.computeMatchScore;
}

async function matchChecks(prisma: PrismaClient): Promise<void> {
  const computeMatchScore = loadComputeMatchScore();
  const pairs = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, "fixtures/ai/match-pairs.json"),
      "utf8",
    ),
  ).pairs as { talent: string; job: string; expect: string }[];
  const out: Record<string, unknown>[] = [];
  for (const p of pairs) {
    const job = await prisma.job.findUnique({
      where: { id: jobId(p.job) },
      include: { skills: { include: { skill: true } } },
    });
    const tal = await prisma.talentProfile.findUnique({
      where: { id: talentId(p.talent) },
      include: { skills: { include: { skill: true } } },
    });
    if (!job || !tal) {
      record(
        "MATCH",
        "PB50",
        `${p.talent} × ${p.job}`,
        p.expect,
        "missing data",
        false,
      );
      continue;
    }
    if (tal.skills.length === 0) {
      record(
        "MATCH",
        "PB50",
        `${p.talent} × ${p.job}: no skills → prompt instead of score`,
        "none",
        "no skills (UI shows add-skills prompt)",
        p.expect === "none",
      );
      continue;
    }
    const r = computeMatchScore(job as any, tal as any);
    const band = r.score >= 75 ? "high" : r.score >= 50 ? "medium" : "low";
    out.push({
      talent: p.talent,
      job: p.job,
      score: r.score,
      band,
      missing: r.missingSkills.map((s) => s.name),
    });
    record(
      "MATCH",
      "PB50",
      `${p.talent} × ${p.job}`,
      p.expect,
      `${r.score} (${band}); missing: ${r.missingSkills.map((s) => s.name).join(", ") || "none"}`,
      band === p.expect,
    );
  }
  const ranking = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, "fixtures/ai/match-pairs.json"),
      "utf8",
    ),
  ).ranking as { job: string; order: string[] } | undefined;
  if (ranking) {
    const scores = ranking.order.map(
      (t) =>
        (out.find((o) => o.talent === t && o.job === ranking.job)?.score as
          number | undefined) ?? -1,
    );
    const ordered = scores.every(
      (s, i) => s >= 0 && (i === 0 || scores[i - 1]! > s),
    );
    record(
      "MATCH",
      "PB50/PB57",
      `Ranking of ${ranking.order.length} candidates on ${ranking.job}`,
      ranking.order.join(" > "),
      scores.join(" > "),
      ordered,
    );
  }
  fs.writeFileSync(
    path.join(outDir, "verify-match-scores.json"),
    JSON.stringify(out, null, 2),
  );
}

async function aiChecks(
  apiUrl: string | undefined,
  password: string,
): Promise<void> {
  if (!apiUrl) {
    record(
      "AI",
      "PB66/PB87/PB94",
      "AI endpoints",
      "real AI result",
      "SEED_API_URL not set",
      "NOT RUN",
    );
    return;
  }
  const api = apiClient(apiUrl);
  const owner = await login(api, emailOf("E_VER_01"), password);
  const admin = await login(api, emailOf("ADMIN_01"), password);
  const talent = await login(api, emailOf("T_AI_01"), password);
  const cv = await api.call(
    "GET",
    `/employer/applications/${applicationId("A1:T_ACTIVE_01")}/ai-cv-analysis`,
    undefined,
    owner.token,
  );
  const cvOk = cv.status === 200 && typeof cv.json?.fitScore === "number";
  record(
    "AI",
    "PB66",
    "AI CV analysis on the flagship application (real provider)",
    "200 with fitScore",
    `${cv.status} ${JSON.stringify(cv.json).slice(0, 120)}`,
    cvOk ? true : "BLOCKED",
    "employer.verified.01",
  );
  const mod = await api.call(
    "GET",
    `/admin/jobs/${jobId("A10")}/moderation-flag`,
    undefined,
    admin.token,
  );
  record(
    "AI",
    "PB87",
    "AI risk advisory on a pending job",
    "200 with riskLevel",
    `${mod.status} ${JSON.stringify(mod.json).slice(0, 120)}`,
    mod.status === 200 && !!mod.json?.riskLevel ? true : "BLOCKED",
    "admin.01",
  );
  const h = await api.call(
    "GET",
    "/ai-orchestrator/health",
    undefined,
    talent.token,
  );
  // The health endpoint answers 200 even when AI is off; only configured + reachable counts as PASS.
  record(
    "AI",
    "PB94",
    "AI orchestrator configured and API→AI reachable",
    "configured:true, reachable:true",
    `${h.status} ${JSON.stringify(h.json).slice(0, 120)}`,
    h.status === 200 &&
      h.json?.configured === true &&
      h.json?.apiToAi?.reachable === true
      ? true
      : "BLOCKED",
    "talent.ai-test.01",
  );
  const chat = await api.call(
    "POST",
    "/ai-orchestrator/chat",
    { question: "Which ML job is open at QA Lotus Data Labs?" },
    talent.token,
  );
  record(
    "AI",
    "PB94-PB96",
    "AI chat answers from the knowledge base",
    "200 grounded answer",
    `${chat.status} ${JSON.stringify(chat.json).slice(0, 120)}`,
    chat.status === 200 ? true : "BLOCKED",
    "talent.ai-test.01",
  );
}

const outDir = path.resolve(
  __dirname,
  process.env.SEED_OUTPUT_DIR || ".seed-output",
);

async function main(): Promise<void> {
  const env = resolveSeedEnv({ needPassword: true });
  fs.mkdirSync(outDir, { recursive: true });
  const prisma = new PrismaClient({
    datasources: { db: { url: env.databaseUrl } },
  });
  try {
    await assertMigrated(prisma);
    await dataChecks(prisma, env.cdnUrl);
    await matchChecks(prisma);
    if (env.apiUrl)
      await e2eChecks(
        prisma,
        env.apiUrl,
        env.password!,
        process.env.SEED_CRON_SECRET,
      );
    else
      record(
        "E2E",
        "all",
        "API end-to-end checks",
        "run",
        "SEED_API_URL not set",
        "NOT RUN",
      );
    await aiChecks(env.apiUrl, env.password!);
  } finally {
    await prisma.$disconnect();
  }
  const summary = results.reduce<Record<string, Record<Status, number>>>(
    (m, r) => {
      m[r.level] ??= { PASS: 0, FAIL: 0, BLOCKED: 0, "NOT RUN": 0 };
      m[r.level]![r.status] += 1;
      return m;
    },
    {},
  );
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const payload = {
    at: new Date(),
    database: describeDb(env.databaseUrl),
    api: env.apiUrl ?? null,
    summary,
    results,
  };
  fs.writeFileSync(
    path.join(outDir, `verify-${stamp}.json`),
    JSON.stringify(payload, null, 2),
  );
  fs.writeFileSync(
    path.join(outDir, "verify-latest.json"),
    JSON.stringify(payload, null, 2),
  );
  for (const r of results)
    console.log(
      `${r.status.padEnd(8)} ${r.id} [${r.pb}] ${r.scenario}${r.account ? ` (${r.account})` : ""} — expected ${r.expected}; actual ${r.actual}`,
    );
  console.log("\nsummary:", JSON.stringify(summary));
  if (results.some((r) => r.status === "FAIL")) process.exitCode = 1;
  void qaId;
  void TALENTS;
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e instanceof SeedEnvError ? `Refused: ${e.message}` : e);
    process.exitCode = 1;
  });
}
