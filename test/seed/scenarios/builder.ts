/* eslint-disable @typescript-eslint/no-explicit-any */
// Writes one scenario fixture into the test database.
//
//  seed  : upsert only. Rows a fixture describes are created or put back to
//          their initial state (status, password hash, flags, roles); nothing
//          is deleted. Rows a test created afterwards (a new application, a
//          read notification...) are only counted and reported as "drift".
//  reset : the same upserts, preceded by deleting the drift rows. Only rows
//          attached to this fixture's own users / companies / jobs are ever
//          deleted, and only after --confirm=<database name>.
import * as fs from "node:fs";
import * as path from "node:path";
import * as bcrypt from "bcrypt";
import { createHash } from "node:crypto";
import PDFDocument from "pdfkit";
import { generate as generateTotp } from "otplib";
import type { ApplicationStatus } from "@prisma/client";
import { qaId } from "../lib/ids";
import { daysAgo, daysFromNow, dateOnly } from "../lib/time";
import { upsert, type SeedContext } from "../lib/sync";
import type { SeedEnv } from "../lib/env";
import type { Refs } from "../modules/db";
import { apiClient, login } from "../modules/external";
import {
  scAppId,
  scCompanyId,
  scCompanySlug,
  scEmail,
  scJobId,
  scJobSlug,
  scTalentId,
  scTalentSlug,
  scUserId,
  type AccountSpec,
  type Fixture,
} from "./model";

const BCRYPT_SALT_ROUNDS = 12; // src/common/constants/bcrypt.constants.ts
const HOUR = 3_600_000;
const DEFAULT_SKILLS = ["React", "TypeScript", "Node.js"];
const REQ =
  "- 3+ years building production web services\n- Solid TypeScript and SQL\n- Clear written English for async remote work";
const RESP =
  "- Ship features end to end\n- Review pull requests\n- Keep services observable and well tested";
const DESC =
  "RemoteSEA QA scenario job. We are a remote-first team building products for customers across Southeast Asia. You will own features end to end, collaborate with design and product, and help keep our services fast, observable and well tested.";

export interface Builder {
  ctx: SeedContext;
  env: SeedEnv;
  refs: Refs;
  reset: boolean;
  drift: Map<string, number>; // fixture id → rows that differ from the initial state and were not deleted
}

// ─── helpers ───────────────────────────────────────────────────────────────
let cachedHash: string | null = null;
async function passwordHash(env: SeedEnv): Promise<string> {
  return (cachedHash ??= await bcrypt.hash(env.password!, BCRYPT_SALT_ROUNDS));
}

export const cvFiles = (a: AccountSpec): string[] =>
  Array.from(
    { length: a.talent?.cvs ?? 0 },
    (_, i) => `cv-${a.local.replace(/\./g, "-")}-${i + 1}.pdf`,
  );
export const cvUrl = (
  env: SeedEnv,
  a: AccountSpec,
  file: string,
): string | null =>
  env.cdnUrl
    ? `${env.cdnUrl}/uploads/resume/${scUserId(a.local)}/${file}`
    : null;

const PATH: Record<ApplicationStatus, ApplicationStatus[]> = {
  APPLIED: ["APPLIED"],
  REVIEWING: ["APPLIED", "REVIEWING"],
  SHORTLISTED: ["APPLIED", "REVIEWING", "SHORTLISTED"],
  INTERVIEW: ["APPLIED", "REVIEWING", "SHORTLISTED", "INTERVIEW"],
  OFFERED: ["APPLIED", "REVIEWING", "SHORTLISTED", "INTERVIEW", "OFFERED"],
  ACCEPTED: [
    "APPLIED",
    "REVIEWING",
    "SHORTLISTED",
    "INTERVIEW",
    "OFFERED",
    "ACCEPTED",
  ],
  DECLINED: [
    "APPLIED",
    "REVIEWING",
    "SHORTLISTED",
    "INTERVIEW",
    "OFFERED",
    "DECLINED",
  ],
  REJECTED: ["APPLIED", "REVIEWING", "REJECTED"],
  WITHDRAWN: ["APPLIED", "WITHDRAWN"],
};

function renderCv(a: AccountSpec, n: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      info: {
        Title: "CV",
        Author: "RemoteSEA QA scenario seed",
        CreationDate: new Date("2026-01-01T00:00:00Z"),
      },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const ascii = (s: string) =>
      s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d");
    const skills = a.talent?.skills ?? DEFAULT_SKILLS;
    doc.font("Helvetica-Bold").fontSize(16).text(ascii(a.name));
    doc.font("Helvetica").fontSize(10).text(scEmail(a.local)).text(" ");
    doc
      .font("Helvetica-Bold")
      .fontSize(12)
      .text(n === 1 ? "SUMMARY" : "SUMMARY (alternate CV)");
    doc
      .font("Helvetica")
      .fontSize(10)
      .text(
        `${a.talent?.level ?? "MID"} software engineer with 5 years of remote experience. Skills: ${skills.join(", ") || "none listed"}.`,
      )
      .text(" ");
    doc.font("Helvetica-Bold").fontSize(12).text("EXPERIENCE");
    doc
      .font("Helvetica")
      .fontSize(10)
      .text(
        "QA Scenario Labs - Software Engineer (2021 - present): built REST APIs with Node.js and PostgreSQL, React front ends, CI pipelines.",
      )
      .text(" ");
    doc.font("Helvetica-Bold").fontSize(12).text("EDUCATION");
    doc
      .font("Helvetica")
      .fontSize(10)
      .text(
        "University of Science, Ho Chi Minh City - B.Sc. Computer Science (2015 - 2019)",
      );
    doc.end();
  });
}

function renderDoc(company: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      info: {
        Title: "Business registration",
        CreationDate: new Date("2026-01-01T00:00:00Z"),
      },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc
      .fontSize(14)
      .text("CERTIFICATE OF BUSINESS REGISTRATION (QA TEST FIXTURE)");
    doc
      .fontSize(10)
      .text(`Company: ${company}`)
      .text("Registration no.: QA-SCENARIO (fictitious, test data only)");
    doc.end();
  });
}

/** Upload each talent's CV PDFs to the local S3 stub (skipped when already there with the same size). */
export async function uploadCvs(b: Builder, f: Fixture): Promise<void> {
  const stats = b.ctx.bucket("sc:cvFile(upload)");
  for (const a of f.accounts) {
    const files = cvFiles(a);
    for (const [i, file] of files.entries()) {
      if (!b.env.s3PutBase || !b.env.cdnUrl) {
        stats.errors += 1;
        b.ctx.note(
          `${f.id}: CV not uploaded for ${a.local} (SEED_S3_PUT_BASE / SEED_CDN_URL not set)`,
        );
        continue;
      }
      const bytes = await renderCv(a, i + 1);
      const key = `uploads/resume/${scUserId(a.local)}/${file}`;
      if (b.ctx.dryRun) {
        stats.unchanged += 1;
        continue;
      }
      const head = await fetch(`${b.env.cdnUrl}/${key}`, {
        method: "HEAD",
      }).catch(() => null);
      if (
        head?.ok &&
        Number(head.headers.get("content-length")) === bytes.length
      ) {
        stats.unchanged += 1;
        continue;
      }
      const res = await fetch(`${b.env.s3PutBase}/${key}`, {
        method: "PUT",
        body: new Uint8Array(bytes),
        headers: {
          "Content-Type": "application/pdf",
          "Content-Length": String(bytes.length),
        },
      }).catch(() => null);
      if (res?.ok) stats.created += 1;
      else {
        stats.errors += 1;
        b.ctx.note(
          `${f.id}: CV upload failed for ${a.local}: HTTP ${res?.status ?? "network"}`,
        );
      }
    }
  }
}

// ─── expected ids (what the fixture owns) ─────────────────────────────────
export function fixtureIds(f: Fixture) {
  const users = f.accounts.map((a) => scUserId(a.local));
  const talents = f.accounts
    .filter((a) => a.talent)
    .map((a) => scTalentId(a.local));
  const owners = f.accounts.filter((a) => a.company).map((a) => a.local);
  const companies = owners.map(scCompanyId);
  const jobs = (f.jobs ?? []).map((j) => scJobId(f.id, j.key));
  const apps = (f.applications ?? []).map((a) => scAppId(f.id, a.key));
  const emails = f.accounts.map((a) => scEmail(a.local));
  return { users, talents, owners, companies, jobs, apps, emails };
}

const companyOf = (f: Fixture, local: string): string => {
  const a = f.accounts.find((x) => x.local === local);
  if (!a) throw new Error(`${f.id}: unknown account ${local}`);
  if (a.company) return scCompanyId(a.local);
  if (a.memberOf) return scCompanyId(a.memberOf.owner);
  throw new Error(`${f.id}: ${local} has no company`);
};

/** Rows attached to the fixture that are not part of its initial state. */
export function driftQueries(f: Fixture): [string, Record<string, unknown>][] {
  const ids = fixtureIds(f);
  const expectedMembers = f.accounts
    .filter((a) => a.company || a.memberOf)
    .map((a) => scUserId(a.local));
  const n = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => qaId(`${prefix}:${i}`));
  const ex = {
    events: (f.applications ?? []).flatMap((a) =>
      PATH[a.status].map((_, i) => qaId(`sc:event:${f.id}:${a.key}:${i}`)),
    ),
    interviews: (f.applications ?? [])
      .filter((a) => a.interview)
      .map((a) => scAppId(f.id, a.key)),
    messages: (f.messages ?? []).map((_, i) => qaId(`sc:msg:${f.id}:${i}`)),
    comments: (f.comments ?? []).map((_, i) => qaId(`sc:comment:${f.id}:${i}`)),
    scorecards: (f.scorecards ?? []).map((s) =>
      qaId(`sc:scorecard:${f.id}:${s.app}:${s.author}`),
    ),
    reviews: (f.reviews ?? []).map((r) =>
      qaId(`sc:review:${f.id}:${r.app}:${r.direction}`),
    ),
    reports: (f.reports ?? []).map((r) =>
      qaId(`sc:report:${f.id}:${r.job}:${r.reporter}`),
    ),
    invitations: (f.jobInvitations ?? []).map((i) =>
      qaId(`sc:jobinv:${f.id}:${i.job}:${i.talent}`),
    ),
    views: (f.profileViews ?? []).map((v) =>
      qaId(`sc:view:${f.id}:${v.viewer}:${v.talent}:${v.daysAgo}`),
    ),
    teamInvites: (f.teamInvites ?? []).map((t) =>
      qaId(`sc:teaminv:${f.id}:${t.key}`),
    ),
    alerts: (f.alerts ?? []).map((a) =>
      qaId(`sc:alert:${f.id}:${a.user}:${a.name}`),
    ),
    notifications: f.accounts.flatMap((a) =>
      n(
        `sc:notif:${a.local}`,
        (a.notifications?.unread ?? 0) + (a.notifications?.read ?? 0),
      ),
    ),
    sessions: f.accounts.flatMap((a) =>
      n(`sc:session:${a.local}`, a.sessions ?? 0),
    ),
    oauth: f.accounts.flatMap((a) =>
      (a.oauth ?? []).map((p) => qaId(`sc:oauth:${a.local}:${p}`)),
    ),
    experience: f.accounts.flatMap((a) =>
      n(
        `sc:exp:${a.local}`,
        a.talent?.profile === "complete" ? (a.talent.experience ?? 1) : 0,
      ),
    ),
    highlights: f.accounts.flatMap((a) =>
      a.talent?.profile === "complete" && a.talent.highlights !== false
        ? ["edu", "lang", "portfolio"].map((k) => qaId(`sc:hl:${a.local}:${k}`))
        : [],
    ),
  };
  const notIn = (list: string[]) => ({ notIn: list });
  return [
    ["job", { employerId: { in: ids.companies }, id: notIn(ids.jobs) }],
    [
      "employerProfile",
      { userId: { in: ids.users }, id: notIn(ids.companies) },
    ],
    [
      "companyMember",
      {
        OR: [
          { userId: { in: ids.users } },
          { employerId: { in: ids.companies } },
        ],
        userId: notIn(expectedMembers),
      },
    ],
    [
      "application",
      {
        OR: [{ talentId: { in: ids.talents } }, { jobId: { in: ids.jobs } }],
        id: notIn(ids.apps),
      },
    ],
    [
      "applicationStatusEvent",
      { applicationId: { in: ids.apps }, id: notIn(ex.events) },
    ],
    [
      "interview",
      {
        applicationId: { in: ids.apps },
        NOT: { applicationId: { in: ex.interviews } },
      },
    ],
    ["cvAnalysis", { applicationId: { in: ids.apps } }],
    ["message", { applicationId: { in: ids.apps }, id: notIn(ex.messages) }],
    [
      "applicationComment",
      { applicationId: { in: ids.apps }, id: notIn(ex.comments) },
    ],
    [
      "interviewScorecard",
      { applicationId: { in: ids.apps }, id: notIn(ex.scorecards) },
    ],
    [
      "review",
      {
        OR: [
          { reviewerId: { in: ids.users } },
          { revieweeId: { in: ids.users } },
        ],
        id: notIn(ex.reviews),
      },
    ],
    [
      "jobReport",
      {
        OR: [{ reporterId: { in: ids.users } }, { jobId: { in: ids.jobs } }],
        id: notIn(ex.reports),
      },
    ],
    [
      "jobInvitation",
      {
        OR: [{ talentId: { in: ids.talents } }, { jobId: { in: ids.jobs } }],
        id: notIn(ex.invitations),
      },
    ],
    [
      "profileView",
      {
        OR: [
          { talentId: { in: ids.talents } },
          { viewerId: { in: ids.users } },
        ],
        id: notIn(ex.views),
      },
    ],
    [
      "teamInvitation",
      {
        OR: [
          { employerId: { in: ids.companies } },
          { email: { in: ids.emails } },
        ],
        id: notIn(ex.teamInvites),
      },
    ],
    [
      "savedJob",
      {
        userId: { in: ids.users },
        NOT: {
          OR: (f.savedJobs ?? []).map(([u, j]) => ({
            userId: scUserId(u),
            jobId: scJobId(f.id, j),
          })),
        },
      },
    ],
    ["jobAlert", { userId: { in: ids.users }, id: notIn(ex.alerts) }],
    [
      "notification",
      { userId: { in: ids.users }, id: notIn(ex.notifications) },
    ],
    ["session", { userId: { in: ids.users }, id: notIn(ex.sessions) }],
    ["account", { userId: { in: ids.users }, id: notIn(ex.oauth) }],
    [
      "workExperience",
      { talentId: { in: ids.talents }, id: notIn(ex.experience) },
    ],
    [
      "profileHighlight",
      { talentId: { in: ids.talents }, id: notIn(ex.highlights) },
    ],
  ];
}

/** Count (seed) or delete (reset) rows that are not part of the fixture's initial state. */
export async function handleDrift(b: Builder, f: Fixture): Promise<number> {
  let total = 0;
  for (const [model, where] of driftQueries(f)) {
    const delegate = (b.ctx.db as any)[model];
    // Every real sign-in adds a Session row and the API has no server-side sign-out
    // (the web client just drops its token), so extra sessions are normal and are
    // not drift. Reset still removes them so PB19's session list starts clean.
    if (model === "session" && !b.reset) continue;
    const count: number = await delegate.count({ where });
    if (!count) continue;
    total += count;
    if (b.reset && !b.ctx.dryRun) {
      if (model === "employerProfile") {
        // Jobs are ON DELETE RESTRICT: remove the stray company's jobs first.
        const stray = await delegate.findMany({ where, select: { id: true } });
        await (b.ctx.db as any).job.deleteMany({
          where: { employerId: { in: stray.map((s: { id: string }) => s.id) } },
        });
      }
      await delegate.deleteMany({ where });
    }
    if (b.reset) b.ctx.bucket(model).pruned += count;
  }
  // A user re-registered with a fixture email (different id) blocks the upsert.
  const ids = fixtureIds(f);
  const clash = await (b.ctx.db as any).user.findMany({
    where: { email: { in: ids.emails }, id: { notIn: ids.users } },
    select: { id: true, email: true },
  });
  if (clash.length) {
    total += clash.length;
    if (b.reset && !b.ctx.dryRun) {
      const strayCompanies = await (b.ctx.db as any).employerProfile.findMany({
        where: { userId: { in: clash.map((c: { id: string }) => c.id) } },
        select: { id: true },
      });
      await (b.ctx.db as any).job.deleteMany({
        where: {
          employerId: { in: strayCompanies.map((s: { id: string }) => s.id) },
        },
      });
      await (b.ctx.db as any).user.deleteMany({
        where: { id: { in: clash.map((c: { id: string }) => c.id) } },
      });
    } else if (!b.reset) {
      throw new Error(
        `${f.id}: ${clash.map((c: { email: string }) => c.email).join(", ")} exist with a different id (re-registered by a test). Run the reset for this scenario.`,
      );
    }
  }
  if (!b.reset && total) b.drift.set(f.id, total);
  return total;
}

// ─── writers ───────────────────────────────────────────────────────────────
export async function writeFixture(b: Builder, f: Fixture): Promise<void> {
  const { ctx, env, refs } = b;
  const skillId = (s: string) => {
    const id = refs.skill.get(s);
    if (!id) throw new Error(`${f.id}: unknown skill ${s}`);
    return id;
  };

  for (const a of f.accounts) {
    const id = scUserId(a.local);
    const current = await ctx.db.user.findUnique({ where: { id } });
    const sameHash = a.oauthOnly
      ? current?.passwordHash === null
      : current?.passwordHash
        ? await bcrypt.compare(env.password!, current.passwordHash)
        : false;
    const data: Record<string, unknown> = {
      id,
      email: scEmail(a.local),
      name: a.name,
      role: a.role,
      emailVerified: a.emailVerified ?? true,
      phone: a.phone ?? null,
      language: "English",
      region: "Vietnam",
      currencyDisplay: "USD ($)",
      isPaused: !!a.paused,
      pausedAt: a.paused ? daysAgo(3) : null,
      bannedAt: a.banned ? daysAgo(2) : null,
      image: null,
      createdAt: daysAgo(60),
    };
    if (!sameHash)
      data.passwordHash = a.oauthOnly ? null : await passwordHash(env);
    // 2FA accounts are enabled through the real API (enable2fa); everyone else is put back to "off".
    if (!a.twoFactor)
      Object.assign(data, {
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorBackupCodes: [],
      });
    await upsert(ctx, "user", { id }, data);

    for (const [i] of Array.from({ length: a.sessions ?? 0 }).entries()) {
      const sid = qaId(`sc:session:${a.local}:${i}`);
      await upsert(
        ctx,
        "session",
        { id: sid },
        {
          id: sid,
          userId: id,
          userAgent:
            i % 2 === 0
              ? "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
              : "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
          ip: `203.0.113.${10 + i}`,
          createdAt: daysAgo(4 + i),
          lastSeenAt: daysAgo(1 + i),
          revokedAt: null,
        },
      );
    }
    for (const provider of a.oauth ?? []) {
      const oid = qaId(`sc:oauth:${a.local}:${provider}`);
      await upsert(
        ctx,
        "account",
        { id: oid },
        {
          id: oid,
          userId: id,
          type: "oauth",
          provider,
          providerAccountId: `qa-sc-${provider}-${a.local}`,
          createdAt: daysAgo(20),
        },
      );
    }
    const nTotal =
      (a.notifications?.unread ?? 0) + (a.notifications?.read ?? 0);
    for (let i = 0; i < nTotal; i += 1) {
      const nid = qaId(`sc:notif:${a.local}:${i}`);
      const unread = i < (a.notifications?.unread ?? 0);
      await upsert(
        ctx,
        "notification",
        { id: nid },
        {
          id: nid,
          userId: id,
          type: i % 2 === 0 ? "APPLICATION_STATUS_CHANGED" : "MESSAGE_RECEIVED",
          title: `${f.id} notification #${i + 1}${unread ? " (unread)" : ""}`,
          body: `Scenario notification ${i + 1} for ${a.local}.`,
          link:
            a.role === "EMPLOYER"
              ? "/employer-dashboard"
              : "/talent/applications",
          readAt: unread ? null : daysAgo(1),
          createdAt: new Date(daysAgo(1).getTime() - i * HOUR),
        },
      );
    }

    if (a.talent) {
      const t = a.talent;
      const tid = scTalentId(a.local);
      const complete = t.profile === "complete";
      const files = cvFiles(a);
      await upsert(
        ctx,
        "talentProfile",
        { id: tid },
        {
          id: tid,
          userId: id,
          slug: scTalentSlug(a.local),
          headline: complete
            ? (t.headline ?? `${f.id} ${a.local.split(".")[2]} engineer`)
            : null,
          bio: complete
            ? `QA scenario profile for ${f.id} (${a.state}).`
            : null,
          location: complete ? "Ho Chi Minh City" : null,
          country: complete ? (t.country ?? "Vietnam") : null,
          timezone: complete ? "Asia/Ho_Chi_Minh" : null,
          yearsExperience: complete ? 5 : null,
          level: t.level ?? "MID",
          resumeUrl: files[0] ? cvUrl(env, a, files[0]) : null,
          portfolioUrl: complete ? "https://portfolio.remotesea.test/qa" : null,
          githubUrl: null,
          linkedinUrl: null,
          isOpenToWork: true,
          visibility: t.visibility ?? "PUBLIC",
          desiredSalaryMin: complete ? (t.salary?.[0] ?? 2000) : null,
          desiredSalaryMax: complete ? (t.salary?.[1] ?? 3500) : null,
          currency: "USD",
          primaryRole: complete ? "Software Engineer" : null,
          rightToWork: null,
          employmentTypes: complete ? ["FULL_TIME"] : [],
          timezoneOverlap: [],
          noticePeriod: complete ? "2 weeks" : null,
          isVerified: t.verification === "VERIFIED",
          verifiedAt: t.verification === "VERIFIED" ? daysAgo(30) : null,
          verificationEmail:
            t.verification && t.verification !== "NOT_SUBMITTED"
              ? scEmail(a.local)
              : null,
          verificationStatus: t.verification ?? "NOT_SUBMITTED",
          createdAt: daysAgo(60),
        },
      );
      const skills = complete ? (t.skills ?? DEFAULT_SKILLS) : [];
      for (const s of skills)
        await upsert(
          ctx,
          "talentSkill",
          { talentId_skillId: { talentId: tid, skillId: skillId(s) } },
          { talentId: tid, skillId: skillId(s), yearsExp: 3 },
        );
      if (b.reset && !ctx.dryRun)
        await ctx.db.talentSkill.deleteMany({
          where: { talentId: tid, skillId: { notIn: skills.map(skillId) } },
        });
      if (complete) {
        for (let i = 0; i < (t.experience ?? 1); i += 1) {
          const eid = qaId(`sc:exp:${a.local}:${i}`);
          await upsert(
            ctx,
            "workExperience",
            { id: eid },
            {
              id: eid,
              talentId: tid,
              company: `QA Scenario Labs ${i + 1}`,
              title: "Software Engineer",
              location: "Remote",
              startDate: daysAgo(900 + i * 400),
              endDate: i === 0 ? null : daysAgo(500 + i * 400),
              description: "Built and operated web services.",
              createdAt: daysAgo(60),
            },
          );
        }
        if (t.highlights !== false) {
          const hl: [string, Record<string, unknown>][] = [
            [
              "edu",
              {
                type: "EDUCATION",
                title: "University of Science, HCMC",
                subtitle: "B.Sc. · Computer Science",
                startYear: 2015,
                endYear: 2019,
              },
            ],
            [
              "lang",
              { type: "LANGUAGE", title: "English", subtitle: "Professional" },
            ],
            [
              "portfolio",
              {
                type: "PORTFOLIO",
                title: `${f.id} portfolio project`,
                subtitle: "Lead developer · 6 months",
                description: "A scenario portfolio entry.",
                tag: "Engineering",
                url: "https://portfolio.remotesea.test/qa/project",
              },
            ],
          ];
          for (const [k, row] of hl) {
            const hid = qaId(`sc:hl:${a.local}:${k}`);
            await upsert(
              ctx,
              "profileHighlight",
              { id: hid },
              {
                id: hid,
                talentId: tid,
                description: null,
                tag: null,
                url: null,
                startYear: null,
                endYear: null,
                subtitle: null,
                ...row,
                createdAt: daysAgo(60),
              },
            );
          }
        }
      }
    }
  }

  for (const a of f.accounts.filter((x) => x.company)) {
    const c = a.company!;
    const cid = scCompanyId(a.local);
    const verified = c.verification === "VERIFIED" && !c.suspended;
    await upsert(
      ctx,
      "employerProfile",
      { id: cid },
      {
        id: cid,
        userId: scUserId(a.local),
        companyName: c.name,
        slug: scCompanySlug(a.local),
        logoUrl: null,
        websiteUrl:
          c.website ?? `https://${scCompanySlug(a.local)}.remotesea.test`,
        description: `${c.name} is a QA scenario company for ${f.id}.`,
        industry: "Software",
        size: "11-50",
        founded: 2019,
        hqCountry: "Vietnam",
        hqCity: "Ho Chi Minh City",
        hqAddress: null,
        benefits: [],
        linkedinUrl: null,
        facebookUrl: null,
        videoUrl: null,
        coverImageUrl: null,
        isVerified: verified,
        verifiedAt: verified ? daysAgo(40) : null,
        suspendedAt: c.suspended ? daysAgo(2) : null,
        verificationEmail: null,
        verificationStatus: c.verification,
        createdAt: daysAgo(60),
      },
    );
    await upsert(
      ctx,
      "companyMember",
      { userId: scUserId(a.local) },
      { employerId: cid, role: "OWNER", createdAt: daysAgo(60) },
      { createExtra: { id: qaId(`sc:member:${a.local}`) } },
    );
    if (c.document) {
      const bytes = await renderDoc(c.name);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      await upsert(
        ctx,
        "companyVerificationDocument",
        { employerId_sha256: { employerId: cid, sha256 } },
        {
          employerId: cid,
          sha256,
          filename: `business-registration-${scCompanySlug(a.local)}.pdf`,
          byteLength: bytes.length,
          contents: bytes,
          createdAt: daysAgo(3),
        },
        { createOnly: true, createExtra: { id: qaId(`sc:doc:${a.local}`) } },
      );
    }
  }
  for (const a of f.accounts.filter((x) => x.memberOf))
    await upsert(
      ctx,
      "companyMember",
      { userId: scUserId(a.local) },
      {
        employerId: scCompanyId(a.memberOf!.owner),
        role: a.memberOf!.role,
        createdAt: daysAgo(50),
      },
      { createExtra: { id: qaId(`sc:member:${a.local}`) } },
    );

  const applyCount = new Map<string, number>();
  for (const ap of f.applications ?? [])
    applyCount.set(ap.job, (applyCount.get(ap.job) ?? 0) + 1);
  for (const j of f.jobs ?? []) {
    const id = scJobId(f.id, j.key);
    const age = j.age ?? 5;
    const paid = j.status !== "DRAFT";
    const published = ["ACTIVE", "CLOSED", "EXPIRED"].includes(j.status);
    const expiresAt =
      j.expiresInHours !== undefined
        ? new Date(
            Math.ceil(Date.now() / HOUR) * HOUR + j.expiresInHours * HOUR,
          ) // hour-aligned: reruns within the hour change nothing
        : j.status === "ACTIVE"
          ? daysFromNow(25)
          : j.status === "CLOSED" || j.status === "EXPIRED"
            ? daysAgo(1)
            : null;
    await upsert(
      ctx,
      "job",
      { id },
      {
        id,
        employerId: companyOf(f, j.owner),
        title: j.title,
        slug: scJobSlug(f.id, j.key, j.title),
        description: j.description ?? DESC,
        requirements: REQ,
        responsibilities: RESP,
        jobType: j.jobType ?? "FULL_TIME",
        level: j.level ?? "MID",
        salaryMin: (j.salary ?? [2000, 3500])[0],
        salaryMax: (j.salary ?? [2000, 3500])[1],
        currency: "USD",
        isRemote: true,
        timezone: "Asia/Ho_Chi_Minh",
        country: j.country ?? "Vietnam",
        applicationUrl: null,
        status: j.status,
        planType: j.plan ?? "STANDARD",
        planPaid: paid,
        paidAt: paid ? daysAgo(age) : null,
        benefits: j.benefits ?? [],
        reviewNote: j.reviewNote ?? null,
        isFeatured: j.plan === "FEATURED" && j.status === "ACTIVE",
        viewCount: published ? 20 + age : 0,
        applyCount: applyCount.get(j.key) ?? 0,
        publishedAt: published ? daysAgo(age) : null,
        expiresAt,
        rejectedAt: j.status === "REJECTED" ? daysAgo(1) : null,
        stripeSessionId: j.stripeSessionId ?? null,
        createdAt: daysAgo(age + 1),
      },
    );
    const categoryId = refs.category.get(j.category ?? "Engineering")!;
    await upsert(
      ctx,
      "jobCategory",
      { jobId_categoryId: { jobId: id, categoryId } },
      { jobId: id, categoryId },
    );
    if (b.reset && !ctx.dryRun)
      await ctx.db.jobCategory.deleteMany({
        where: { jobId: id, categoryId: { not: categoryId } },
      });
    const rows = [
      ...(j.required ?? ["TypeScript", "Node.js"]).map(
        (s) => [s, true] as const,
      ),
      ...(j.optional ?? []).map((s) => [s, false] as const),
    ];
    for (const [s, isRequired] of rows)
      await upsert(
        ctx,
        "jobSkill",
        { jobId_skillId: { jobId: id, skillId: skillId(s) } },
        { jobId: id, skillId: skillId(s), isRequired },
      );
    if (b.reset && !ctx.dryRun)
      await ctx.db.jobSkill.deleteMany({
        where: { jobId: id, skillId: { notIn: rows.map(([s]) => skillId(s)) } },
      });
  }

  for (const ap of f.applications ?? []) {
    const id = scAppId(f.id, ap.key);
    const talent = f.accounts.find((x) => x.local === ap.talent)!;
    const files = cvFiles(talent);
    const withCv = ap.withCv ?? files.length > 0;
    const steps = PATH[ap.status];
    const appliedAt = daysAgo(ap.daysAgo ?? 10);
    const offer =
      ap.offer || ["OFFERED", "ACCEPTED", "DECLINED"].includes(ap.status);
    await upsert(
      ctx,
      "application",
      { id },
      {
        id,
        jobId: scJobId(f.id, ap.job),
        talentId: scTalentId(ap.talent),
        coverLetter: `Cover letter for ${f.id} (${ap.key}). I am excited to apply and can start within two weeks.`,
        resumeUrl: withCv
          ? cvUrl(env, talent, files[files.length > 1 ? 1 : 0]!)
          : null,
        status: ap.status,
        notes: null,
        appliedAt,
        viewedAt:
          ap.viewed === false || ap.status === "APPLIED" ? null : daysAgo(8),
        lastReminderSentAt: null,
        contactPhone: "+84901234567",
        rejectionReason:
          ap.status === "REJECTED"
            ? (ap.rejectionReason ?? "Not a fit for this role.")
            : null,
        offerSalary: offer ? "3,000 USD / month" : null,
        offerBenefits: offer ? "Remote stipend, 13th month salary" : null,
        offerStartDate: offer ? daysFromNow(30) : null,
        offerDeclineReason:
          ap.status === "DECLINED" ? "Accepted another offer." : null,
        cvAnalysisRegeneratedAt: null,
      },
    );
    for (const [i, status] of steps.entries()) {
      const eid = qaId(`sc:event:${f.id}:${ap.key}:${i}`);
      await upsert(
        ctx,
        "applicationStatusEvent",
        { id: eid },
        {
          id: eid,
          applicationId: id,
          status,
          createdAt: new Date(appliedAt.getTime() + i * 24 * HOUR),
        },
      );
    }
    if (ap.interview) {
      const iv = ap.interview;
      const slots =
        iv.when === "past"
          ? [daysAgo(3, 3)]
          : [daysFromNow(3, 3), daysFromNow(4, 7)];
      const owner = f.jobs!.find((j) => j.key === ap.job)!.owner;
      await upsert(
        ctx,
        "interview",
        { applicationId: id },
        {
          durationMinutes: 45,
          proposedSlots: slots,
          confirmedSlot: iv.status === "CONFIRMED" ? slots[0] : null,
          meetingUrl:
            iv.meetingUrl ??
            `https://meet.google.com/qa-${f.id.toLowerCase()}-${ap.key}`,
          status: iv.status,
          interviewerId: scUserId(iv.interviewer ?? owner),
          title: "Vòng 1 - Kỹ thuật",
          platform: "GOOGLE_MEET",
          cancelReason: null,
          cancelledAt: null,
        },
        { createExtra: { id: qaId(`sc:interview:${f.id}:${ap.key}`) } },
      );
    }
  }

  for (const [u, j] of f.savedJobs ?? [])
    await upsert(
      ctx,
      "savedJob",
      { userId_jobId: { userId: scUserId(u), jobId: scJobId(f.id, j) } },
      { userId: scUserId(u), jobId: scJobId(f.id, j), createdAt: daysAgo(4) },
    );
  for (const al of f.alerts ?? []) {
    const id = qaId(`sc:alert:${f.id}:${al.user}:${al.name}`);
    await upsert(
      ctx,
      "jobAlert",
      { id },
      {
        id,
        userId: scUserId(al.user),
        name: al.name,
        keywords: al.keywords ?? null,
        jobType: null,
        level: null,
        salaryMin: null,
        country: null,
        timezone: null,
        frequency: al.frequency ?? "DAILY",
        isActive: al.active,
        lastSentAt: null,
        createdAt: daysAgo(7),
      },
    );
  }
  for (const [i, m] of (f.messages ?? []).entries()) {
    const id = qaId(`sc:msg:${f.id}:${i}`);
    await upsert(
      ctx,
      "message",
      { id },
      {
        id,
        applicationId: scAppId(f.id, m.app),
        senderId: scUserId(m.from),
        body: m.body,
        createdAt: new Date(daysAgo(2).getTime() + i * HOUR),
      },
    );
  }
  for (const [i, c] of (f.comments ?? []).entries()) {
    const id = qaId(`sc:comment:${f.id}:${i}`);
    await upsert(
      ctx,
      "applicationComment",
      { id },
      {
        id,
        applicationId: scAppId(f.id, c.app),
        authorId: scUserId(c.author),
        body: c.body,
        createdAt: daysAgo(2),
      },
    );
  }
  for (const s of f.scorecards ?? []) {
    const id = qaId(`sc:scorecard:${f.id}:${s.app}:${s.author}`);
    await upsert(
      ctx,
      "interviewScorecard",
      { id },
      {
        id,
        applicationId: scAppId(f.id, s.app),
        authorId: scUserId(s.author),
        round: s.round ?? 1,
        roundName: "Vòng 1 - Kỹ thuật",
        recommendation: "RECOMMEND",
        note: "Solid fundamentals, clear communication.",
        technicalRating: 4,
        communicationRating: 4,
        cultureFitRating: 5,
        strengths: "System design, testing discipline.",
        improvements: "Deeper SQL tuning experience.",
        createdAt: daysAgo(2),
      },
    );
  }
  for (const r of f.reviews ?? []) {
    const id = qaId(`sc:review:${f.id}:${r.app}:${r.direction}`);
    const ap = f.applications!.find((x) => x.key === r.app)!;
    const owner = f.jobs!.find((j) => j.key === ap.job)!.owner;
    const toEmployer = r.direction === "TALENT_TO_EMPLOYER";
    await upsert(
      ctx,
      "review",
      { id },
      {
        id,
        applicationId: scAppId(f.id, r.app),
        direction: r.direction,
        reviewerId: scUserId(toEmployer ? ap.talent : owner),
        revieweeId: scUserId(toEmployer ? owner : ap.talent),
        overallRating: r.rating,
        communicationRating: r.rating,
        professionalismRating: r.rating,
        interviewProcessRating: toEmployer ? r.rating : null,
        reliabilityRating: toEmployer ? null : r.rating,
        title: `${r.rating}-star review (${f.id})`,
        comment: `Scenario review for ${f.id}: ${r.rating} out of 5, written after a real interview.`,
        status: "PUBLISHED",
        createdAt: daysAgo(1),
      },
    );
  }
  for (const r of f.reports ?? []) {
    const id = qaId(`sc:report:${f.id}:${r.job}:${r.reporter}`);
    await upsert(
      ctx,
      "jobReport",
      { id },
      {
        id,
        jobId: scJobId(f.id, r.job),
        reporterId: scUserId(r.reporter),
        reason: r.reason ?? "MISLEADING",
        details: `Scenario report for ${f.id}.`,
        status: r.status,
        resolvedAt: r.status === "OPEN" ? null : daysAgo(1),
        legacyDuplicate: false,
        createdAt: daysAgo(2),
      },
    );
  }
  for (const inv of f.jobInvitations ?? []) {
    const id = qaId(`sc:jobinv:${f.id}:${inv.job}:${inv.talent}`);
    const job = f.jobs!.find((j) => j.key === inv.job)!;
    await upsert(
      ctx,
      "jobInvitation",
      { id },
      {
        id,
        jobId: scJobId(f.id, inv.job),
        talentId: scTalentId(inv.talent),
        employerId: companyOf(f, job.owner),
        message: "We think you would be a great fit — please apply!",
        status: inv.status,
        respondedAt: inv.status === "PENDING" ? null : daysAgo(1),
        createdAt: daysAgo(3),
      },
    );
  }
  for (const v of f.profileViews ?? []) {
    const id = qaId(`sc:view:${f.id}:${v.viewer}:${v.talent}:${v.daysAgo}`);
    const viewDate = dateOnly(-v.daysAgo);
    if (b.reset && !ctx.dryRun)
      await ctx.db.profileView.deleteMany({ where: { id, NOT: { viewDate } } });
    await upsert(
      ctx,
      "profileView",
      { id },
      { createdAt: daysAgo(v.daysAgo) },
      {
        createExtra: {
          viewerId: scUserId(v.viewer),
          talentId: scTalentId(v.talent),
          viewDate,
        },
      },
    );
  }
  for (const t of f.teamInvites ?? []) {
    const id = qaId(`sc:teaminv:${f.id}:${t.key}`);
    await upsert(
      ctx,
      "teamInvitation",
      { id },
      {
        id,
        employerId: scCompanyId(t.owner),
        email: scEmail(t.email),
        role: t.role,
        status: t.status,
        invitedById: scUserId(t.owner),
        expiresAt: daysFromNow(t.expiresInDays ?? 6),
        respondedAt: t.status === "PENDING" ? null : daysAgo(1),
        createdAt: daysAgo(1),
      },
      {
        createExtra: {
          token: createHash("sha256")
            .update(`sc-team-invite:${f.id}:${t.key}:${Date.now()}`)
            .digest("hex"),
        },
      },
    );
  }
}

// ─── 2FA through the real API ─────────────────────────────────────────────
export function secretsFile(env: SeedEnv): string {
  return path.join(env.outputDir, "2fa-secrets.json");
}
export function readSecrets(
  env: SeedEnv,
): Record<string, { totpSecret: string; backupCodes: string[] | null }> {
  const file = secretsFile(env);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
}

export async function enable2fa(b: Builder, f: Fixture): Promise<void> {
  const accounts = f.accounts.filter((a) => a.twoFactor);
  if (!accounts.length) return;
  const stats = b.ctx.bucket("sc:api:2fa");
  if (!b.env.apiUrl) {
    stats.errors += accounts.length;
    b.ctx.note(
      `${f.id}: SEED_API_URL not set — 2FA not enabled for ${accounts.map((a) => a.local).join(", ")}`,
    );
    return;
  }
  if (b.ctx.dryRun) {
    stats.unchanged += accounts.length;
    return;
  }
  const api = apiClient(b.env.apiUrl);
  for (const a of accounts) {
    const secrets = readSecrets(b.env);
    const email = scEmail(a.local);
    const user = await b.ctx.db.user.findUnique({
      where: { id: scUserId(a.local) },
    });
    const fresh = (secrets[email]?.backupCodes?.length ?? 0) >= 10;
    if (user?.twoFactorEnabled && secrets[email] && (!b.reset || fresh)) {
      stats.unchanged += 1;
      continue;
    }
    if (user?.twoFactorEnabled)
      await b.ctx.db.user.update({
        where: { id: user.id },
        data: {
          twoFactorEnabled: false,
          twoFactorSecret: null,
          twoFactorBackupCodes: [],
        },
      });
    const l = await login(api, email, b.env.password!);
    const setup = await api.call("POST", "/auth/2fa/setup", undefined, l.token);
    const secret: string | undefined = setup.json?.secret;
    if (!l.token || !secret) {
      stats.errors += 1;
      b.ctx.note(
        `${f.id}: 2FA setup failed for ${a.local}: login ${l.status}, setup ${setup.status}`,
      );
      continue;
    }
    const verify = await api.call(
      "POST",
      "/auth/2fa/verify",
      { token: await generateTotp({ secret }) },
      l.token,
    );
    if (verify.status >= 300) {
      stats.errors += 1;
      b.ctx.note(
        `${f.id}: 2FA verify failed for ${a.local}: HTTP ${verify.status}`,
      );
      continue;
    }
    const all = readSecrets(b.env);
    all[email] = {
      totpSecret: secret,
      backupCodes: verify.json?.backupCodes ?? null,
    };
    fs.mkdirSync(b.env.outputDir, { recursive: true });
    fs.writeFileSync(secretsFile(b.env), JSON.stringify(all, null, 2), {
      mode: 0o600,
    });
    stats.created += 1;
  }
}
