#!/usr/bin/env ts-node
/* eslint-disable @typescript-eslint/no-explicit-any */
// Scenario seed CLI (per Product Backlog item / per test case).
//
//   seed              [all|PB53|TC-PB53-02] [--dry-run]   upsert only, never deletes
//   reset             <PB53|TC-PB53-02|all> --confirm=<db> [--dry-run]
//                     deletes rows tests added to that fixture's own accounts, then re-seeds
//   verify-accounts   [all|PB..|TC-..] [--no-login]        DB state + real API login per account
//   verify-scenarios  [all|PB..|TC-..]                     required data / preconditions per test case
//   export                                                 mapping JSON + docs (+ XLSX via python)
//   check                                                  static catalog checks (no database)
//
// Guarded by lib/env.ts: SEED_DATABASE_URL must be a local, test-named database.
import * as fs from "node:fs";
import * as path from "node:path";
import * as bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";
import { generate as generateTotp } from "otplib";
import {
  describeDb,
  resolveSeedEnv,
  SeedEnvError,
  type SeedEnv,
} from "../lib/env";
import { SeedContext } from "../lib/sync";
import { seedTaxonomy } from "../modules/db";
import { apiClient, login } from "../modules/external";
import { assertMigrated } from "../seed";
import { FIXTURES, accountIndex, fixtureById } from "./fixtures";
import { TC_ACCOUNTS, type TcAccounts } from "./tc-map";
import {
  GUEST,
  SYSTEM,
  PERSONA,
  scAppId,
  scCompanyId,
  scEmail,
  scJobId,
  scTalentId,
  scUserId,
  type AccountSpec,
  type Fixture,
} from "./model";
import {
  cvFiles,
  driftQueries,
  enable2fa,
  handleDrift,
  readSecrets,
  uploadCvs,
  writeFixture,
  type Builder,
} from "./builder";

const ROOT = path.resolve(__dirname, "..");
const TEST_DATA = path.join(ROOT, "test-data");
const CASES_FILE = path.join(TEST_DATA, "test-case-mapping.json");
const UNKNOWN_EMAIL = "unknown.pb02@remotesea.test"; // PB02 "unknown email" must NOT exist

interface CaseInfo {
  testCaseId: string;
  testCaseName: string;
  productBacklog: string[];
  acceptanceCriteria: string;
  module: string;
  actor: string;
  type: string;
  layer: string;
  preconditions: string;
  apiEndpoints: string[];
  databaseTables: string[];
  expectedResult: string;
  executionStatus: string;
  executedOn: string;
}
const loadCases = (): CaseInfo[] =>
  JSON.parse(fs.readFileSync(CASES_FILE, "utf8")).mapping;

// External dependencies that the seed cannot provide (shown next to readiness, never hidden).
const EXTERNAL: [RegExp, string][] = [
  [/^TC-PB04-02$/, "real Google/GitHub/LinkedIn OAuth app + consent"],
  [
    /PB43|PB44|PB80|PB81|checkout-to-job-live|apply-to-hire/,
    "Stripe test-mode keys + webhook secret on the API",
  ],
  [
    /PB66|PB67|PB87|PB94|PB95|PB96|AI-CHAT/,
    "AI service + real LLM (Gemini/Cloudflare) configured",
  ],
  [
    /PB46|PB78|REG-D22|REG-D16/,
    "CRON_SECRET (SEED_CRON_SECRET) to call the cron endpoint",
  ],
  [
    /PB06|PB07|PB22|PB32|PB35|PB36/,
    "email read from the local SMTP sink (tools/local_infra.py)",
  ],
];
const externalFor = (tc: string): string =>
  EXTERNAL.filter(([re]) => re.test(tc))
    .map(([, why]) => why)
    .join("; ");

// ─── target resolution ────────────────────────────────────────────────────
function fixturesFor(target: string | undefined): Fixture[] {
  if (!target || target === "all") return FIXTURES;
  const pb = target.toUpperCase();
  if (fixtureById.has(pb)) return [fixtureById.get(pb)!];
  const tc = TC_ACCOUNTS.find((t) => t.tc === target);
  if (!tc)
    throw new SeedEnvError(
      `Unknown target "${target}". Use all, a PB id (PB53, XC-UI) or a test case id (TC-PB53-02).`,
    );
  const ids = new Set(
    [tc.primary, ...tc.supporting]
      .filter((a) => a !== GUEST && a !== SYSTEM)
      .map((a) => accountIndex.get(a)!.fixture.id),
  );
  return FIXTURES.filter((f) => ids.has(f.id));
}
const casesFor = (target: string | undefined): TcAccounts[] => {
  if (!target || target === "all") return TC_ACCOUNTS;
  const pb = target.toUpperCase();
  if (fixtureById.has(pb)) {
    const f = fixtureById.get(pb)!;
    const locals = new Set(f.accounts.map((a) => a.local));
    return TC_ACCOUNTS.filter(
      (t) =>
        [t.primary, ...t.supporting].some((a) => locals.has(a)) ||
        pbOf(t.tc) === pb,
    );
  }
  return TC_ACCOUNTS.filter((t) => t.tc === target);
};
const pbOf = (tc: string): string => {
  const c = loadCasesCached().get(tc);
  return c?.productBacklog[0] ?? "";
};
let casesCache: Map<string, CaseInfo> | null = null;
const loadCasesCached = () =>
  (casesCache ??= new Map(loadCases().map((c) => [c.testCaseId, c])));

// ─── static checks ────────────────────────────────────────────────────────
function check(): string[] {
  const problems: string[] = [];
  const cases = loadCases();
  const mapped = new Map(TC_ACCOUNTS.map((t) => [t.tc, t]));
  const seen = new Set<string>();
  for (const t of TC_ACCOUNTS) {
    if (seen.has(t.tc)) problems.push(`duplicate mapping for ${t.tc}`);
    seen.add(t.tc);
    if (!t.primary) problems.push(`${t.tc}: no primary actor`);
    for (const a of [t.primary, ...t.supporting])
      if (a !== GUEST && a !== SYSTEM && !accountIndex.has(a))
        problems.push(`${t.tc}: unknown account ${a}`);
  }
  for (const c of cases)
    if (!mapped.has(c.testCaseId))
      problems.push(`${c.testCaseId}: not mapped to any account`);
  for (const t of TC_ACCOUNTS)
    if (!cases.some((c) => c.testCaseId === t.tc))
      problems.push(`${t.tc}: mapped but not in the test case catalog`);
  const locals = new Set<string>();
  for (const f of FIXTURES)
    for (const a of f.accounts) {
      if (locals.has(a.local))
        problems.push(`account ${a.local} defined twice`);
      locals.add(a.local);
      if (
        !/^(candidate|employer|admin)\.(pb\d\d|xc-[a-z]+)\.[a-z0-9-]+$/.test(
          a.local,
        )
      )
        problems.push(
          `account ${a.local}: name does not follow <role>.<pbi>.<scenario>`,
        );
      if (PERSONA[a.role] !== a.local.split(".")[0])
        problems.push(
          `account ${a.local}: persona does not match role ${a.role}`,
        );
      if (!a.state) problems.push(`account ${a.local}: no initial state`);
    }
  const used = new Set(
    TC_ACCOUNTS.flatMap((t) => [t.primary, ...t.supporting]),
  );
  for (const l of locals)
    if (!used.has(l))
      problems.push(`account ${l} is not used by any test case`);
  return problems;
}

// ─── seed / reset ─────────────────────────────────────────────────────────
async function runSeed(
  prisma: PrismaClient,
  env: SeedEnv,
  fixtures: Fixture[],
  reset: boolean,
  dryRun: boolean,
) {
  const ctx = new SeedContext(prisma, dryRun);
  const refs = await seedTaxonomy(ctx);
  const b: Builder = { ctx, env, refs, reset, drift: new Map() };
  const log: { fixture: string; ms: number; error?: string }[] = [];
  for (const f of fixtures) {
    const t0 = Date.now();
    try {
      await uploadCvs(b, f);
      await prisma
        .$transaction(
          async (tx) => {
            ctx.db = tx;
            await handleDrift(b, f);
            await writeFixture(b, f);
            if (dryRun) throw new DryRunRollback();
          },
          { timeout: 120_000, maxWait: 30_000 },
        )
        .catch((e) => {
          if (!(e instanceof DryRunRollback)) throw e;
        });
      ctx.db = prisma;
      await enable2fa(b, f);
      log.push({ fixture: f.id, ms: Date.now() - t0 });
      console.log(
        `  ${f.id.padEnd(7)} ok   ${f.accounts.length} accounts${b.drift.get(f.id) ? `  drift=${b.drift.get(f.id)} (run reset)` : ""}`,
      );
    } catch (e) {
      ctx.db = prisma;
      log.push({
        fixture: f.id,
        ms: Date.now() - t0,
        error: (e as Error).message,
      });
      console.log(
        `  ${f.id.padEnd(7)} FAIL ${(e as Error).message.slice(0, 300)}`,
      );
    }
  }
  const totals = { created: 0, updated: 0, unchanged: 0, pruned: 0, errors: 0 };
  for (const s of ctx.stats.values())
    for (const k of Object.keys(totals) as (keyof typeof totals)[])
      totals[k] += s[k];
  const run = {
    at: new Date().toISOString(),
    mode: reset ? "reset" : "seed",
    dryRun,
    database: describeDb(env.databaseUrl),
    fixtures: log,
    totals,
    perModel: Object.fromEntries(ctx.stats),
    drift: Object.fromEntries(b.drift),
    notes: ctx.notes,
  };
  fs.mkdirSync(env.outputDir, { recursive: true });
  fs.writeFileSync(
    path.join(env.outputDir, `scenario-${run.mode}-latest.json`),
    JSON.stringify(run, null, 2),
  );
  console.log(
    `\n${dryRun ? "[dry-run] " : ""}${run.mode}: created ${totals.created}, updated ${totals.updated}, unchanged ${totals.unchanged}, deleted ${totals.pruned}, errors ${totals.errors}`,
  );
  for (const n of ctx.notes) console.log(`  note: ${n}`);
  if (log.some((l) => l.error) || totals.errors) process.exitCode = 1;
}
class DryRunRollback extends Error {}

// ─── verification ─────────────────────────────────────────────────────────
interface Check {
  name: string;
  ok: boolean;
  detail: string;
}
interface AccountResult {
  local: string;
  email: string;
  fixture: string;
  role: string;
  db: Check[];
  login: Check | null;
  ok: boolean;
}

async function verifyAccountDb(
  prisma: PrismaClient,
  env: SeedEnv,
  a: AccountSpec,
): Promise<Check[]> {
  const out: Check[] = [];
  const c = (name: string, ok: boolean, detail = "") =>
    out.push({ name, ok, detail });
  const u = await prisma.user.findUnique({
    where: { email: scEmail(a.local) },
    include: {
      talent: true,
      companyMembership: true,
      employer: true,
      accounts: true,
      sessions: { where: { revokedAt: null } },
    },
  });
  c("exists", !!u, u ? "" : "no user row");
  if (!u) return out;
  c("deterministic id", u.id === scUserId(a.local), u.id);
  c("role", u.role === a.role, `${u.role} (expected ${a.role})`);
  if (a.oauthOnly) c("no password (OAuth-only)", u.passwordHash === null);
  else
    c(
      "password hash = bcrypt(SEED_TEST_PASSWORD)",
      !!u.passwordHash &&
        /^\$2[aby]\$12\$/.test(u.passwordHash) &&
        (await bcrypt.compare(env.password!, u.passwordHash)),
    );
  c(
    "emailVerified",
    u.emailVerified === (a.emailVerified ?? true),
    String(u.emailVerified),
  );
  c("banned flag", !!u.bannedAt === !!a.banned, String(!!u.bannedAt));
  c("paused flag", u.isPaused === !!a.paused, String(u.isPaused));
  c(
    "2FA flag",
    u.twoFactorEnabled === !!a.twoFactor,
    String(u.twoFactorEnabled),
  );
  if (a.twoFactor)
    c(
      "2FA secret stored locally (gitignored)",
      !!readSecrets(env)[scEmail(a.local)],
    );
  if (a.talent) {
    c("talent profile", !!u.talent && u.talent.id === scTalentId(a.local));
    const files = cvFiles(a);
    c(
      files.length ? "profile CV set" : "no CV",
      files.length ? !!u.talent?.resumeUrl : !u.talent?.resumeUrl,
      u.talent?.resumeUrl ? "resumeUrl set" : "resumeUrl null",
    );
    if (files.length && env.cdnUrl && u.talent?.resumeUrl) {
      const head = await fetch(u.talent.resumeUrl, { method: "HEAD" }).catch(
        () => null,
      );
      c(
        "CV file reachable",
        !!head?.ok,
        `HTTP ${head?.status ?? "network error"}`,
      );
    }
    if (a.talent.visibility)
      c(
        "visibility",
        u.talent?.visibility === a.talent.visibility,
        String(u.talent?.visibility),
      );
  }
  if (a.company) {
    c(
      "company (OWNER)",
      u.employer?.id === scCompanyId(a.local) &&
        u.companyMembership?.role === "OWNER",
      `${u.employer?.verificationStatus ?? "none"}/${u.companyMembership?.role ?? "-"}`,
    );
    c(
      "company verification",
      u.employer?.verificationStatus === a.company.verification,
      String(u.employer?.verificationStatus),
    );
  } else if (a.memberOf) {
    c(
      "company member",
      u.companyMembership?.employerId === scCompanyId(a.memberOf.owner) &&
        u.companyMembership.role === a.memberOf.role,
      `${u.companyMembership?.role ?? "none"}`,
    );
  } else if (a.role === "EMPLOYER") {
    c("no company", !u.employer && !u.companyMembership);
  }
  if (a.oauth?.length)
    c(
      "linked providers",
      a.oauth.every((p) => u.accounts.some((x) => x.provider === p)),
      u.accounts.map((x) => x.provider).join(","),
    );
  if (a.sessions)
    c(
      "seeded sessions",
      u.sessions.filter((s) => s.id.startsWith("cqa")).length >= a.sessions,
      `${u.sessions.length} active`,
    );
  if (a.notifications) {
    const unread = await prisma.notification.count({
      where: { userId: u.id, readAt: null },
    });
    c(
      "unread notifications",
      unread === a.notifications.unread,
      `${unread} (expected ${a.notifications.unread})`,
    );
  }
  return out;
}

async function verifyLogin(env: SeedEnv, a: AccountSpec): Promise<Check> {
  const api = apiClient(env.apiUrl!);
  const email = scEmail(a.local);
  const expected = a.loginExpected ?? "ok";
  const l = await login(api, email, env.password!);
  // No server-side sign-out exists (PB09: the client drops its token), so each check leaves one Session row.
  if (expected === "refused")
    return {
      name: "API login refused",
      ok: l.status === 401 || l.status === 403,
      detail: `HTTP ${l.status}`,
    };
  if (expected === "2fa") {
    const secret = readSecrets(env)[email]?.totpSecret;
    if (!l.twoFactor || !secret)
      return {
        name: "API login (2FA)",
        ok: false,
        detail: `HTTP ${l.status} twoFactor=${l.twoFactor} secret=${!!secret}`,
      };
    const ch = await api.call("POST", "/auth/2fa/challenge", {
      challengeToken: (l.json as any).challengeToken,
      code: await generateTotp({ secret }),
    });
    const token: string | undefined = ch.json?.accessToken;
    const me = token
      ? await api.call("GET", "/auth/me", undefined, token)
      : null;
    return {
      name: "API login (password + TOTP)",
      ok:
        ch.status === 200 &&
        (me?.json?.role ?? me?.json?.user?.role) === a.role,
      detail: `challenge ${ch.status}, role ${me?.json?.role ?? "-"}`,
    };
  }
  const me = l.token
    ? await api.call("GET", "/auth/me", undefined, l.token)
    : null;
  const role = me?.json?.role ?? me?.json?.user?.role;
  return {
    name: "API login + /auth/me",
    ok: l.status === 200 && role === a.role,
    detail: `HTTP ${l.status}, role ${role ?? "-"}`,
  };
}

async function verifyAccounts(
  prisma: PrismaClient,
  env: SeedEnv,
  fixtures: Fixture[],
  doLogin: boolean,
): Promise<AccountResult[]> {
  const results: AccountResult[] = [];
  if (doLogin && !env.apiUrl)
    console.log("SEED_API_URL not set: login checks NOT RUN");
  for (const f of fixtures)
    for (const a of f.accounts) {
      const db = await verifyAccountDb(prisma, env, a);
      const lg =
        doLogin && env.apiUrl && db.every((x) => x.ok)
          ? await verifyLogin(env, a)
          : null;
      const ok =
        db.every((x) => x.ok) && (lg ? lg.ok : !doLogin || !env.apiUrl);
      results.push({
        local: a.local,
        email: scEmail(a.local),
        fixture: f.id,
        role: a.role,
        db,
        login: lg,
        ok,
      });
      if (!ok)
        console.log(
          `  FAIL ${a.local}: ${[...db.filter((x) => !x.ok), ...(lg && !lg.ok ? [lg] : [])].map((x) => `${x.name} (${x.detail})`).join("; ")}`,
        );
    }
  return results;
}

interface ScenarioResult {
  tc: string;
  fixtures: string[];
  checks: Check[];
  drift: number;
  external: string;
  status: "READY" | "NOT READY" | "NEEDS RESET";
}

async function fixtureDataChecks(
  prisma: PrismaClient,
  f: Fixture,
  locals: Set<string>,
): Promise<Check[]> {
  const out: Check[] = [];
  const c = (name: string, ok: boolean, detail = "") =>
    out.push({ name, ok, detail });
  const touches = (...xs: (string | undefined)[]) =>
    xs.some((x) => x && locals.has(x));
  for (const j of f.jobs ?? []) {
    const appsOnJob = (f.applications ?? [])
      .filter((a) => a.job === j.key)
      .map((a) => a.talent);
    if (!touches(j.owner, ...appsOnJob)) continue;
    const row = await prisma.job.findUnique({
      where: { id: scJobId(f.id, j.key) },
      include: { employer: true, categories: true, skills: true },
    });
    c(
      `job "${j.title}" ${j.status}`,
      !!row &&
        row.status === j.status &&
        row.employer.id ===
          (f.accounts.find((a) => a.local === j.owner)?.company
            ? scCompanyId(j.owner)
            : row.employer.id) &&
        row.categories.length > 0 &&
        row.skills.length > 0,
      row ? `${row.status}` : "missing",
    );
    if (row && j.status === "ACTIVE" && j.expiresInHours === undefined)
      c(
        `job "${j.title}" not expired`,
        !!row.expiresAt && row.expiresAt > new Date(),
        String(row.expiresAt?.toISOString()),
      );
  }
  for (const ap of f.applications ?? []) {
    const owner = f.jobs!.find((j) => j.key === ap.job)!.owner;
    if (!touches(ap.talent, owner)) continue;
    const row = (await prisma.application.findUnique({
      where: { id: scAppId(f.id, ap.key) },
      include: {
        interview: true,
        job: true,
        talent: true,
        statusEvents: true,
      } as any,
    })) as any;
    c(
      `application ${ap.key} ${ap.status}`,
      !!row &&
        row.status === ap.status &&
        row.jobId === scJobId(f.id, ap.job) &&
        row.talentId === scTalentId(ap.talent),
      row ? row.status : "missing",
    );
    if (row)
      c(
        `application ${ap.key} timeline`,
        row.statusEvents.length >= 1,
        `${row.statusEvents.length} events`,
      );
    if (ap.interview) {
      const iv = row?.interview;
      const when = iv?.confirmedSlot ?? iv?.proposedSlots?.[0];
      c(
        `interview ${ap.key} ${ap.interview.status} (${ap.interview.when})`,
        !!iv &&
          iv.status === ap.interview.status &&
          !!when &&
          (ap.interview.when === "past"
            ? when < new Date()
            : when > new Date()),
        iv ? `${iv.status} ${when?.toISOString?.()}` : "missing",
      );
    }
  }
  for (const [u, j] of f.savedJobs ?? [])
    if (touches(u))
      c(
        `saved job ${j}`,
        !!(await prisma.savedJob.findUnique({
          where: {
            userId_jobId: { userId: scUserId(u), jobId: scJobId(f.id, j) },
          },
        })),
      );
  for (const al of f.alerts ?? [])
    if (touches(al.user)) {
      const row = await prisma.jobAlert.findFirst({
        where: { userId: scUserId(al.user), name: al.name },
      });
      c(
        `alert "${al.name}" ${al.active ? "active" : "paused"}`,
        !!row && row.isActive === al.active,
      );
    }
  for (const r of f.reports ?? [])
    if (touches(r.reporter)) {
      const row = await prisma.jobReport.findFirst({
        where: {
          reporterId: scUserId(r.reporter),
          jobId: scJobId(f.id, r.job),
        },
      });
      c(
        `report on ${r.job} ${r.status}`,
        !!row && row.status === r.status,
        row?.status ?? "missing",
      );
    }
  for (const inv of f.jobInvitations ?? [])
    if (touches(inv.talent, f.jobs!.find((j) => j.key === inv.job)!.owner)) {
      const row = await prisma.jobInvitation.findFirst({
        where: {
          talentId: scTalentId(inv.talent),
          jobId: scJobId(f.id, inv.job),
        },
      });
      c(
        `job invitation ${inv.status}`,
        !!row && row.status === inv.status,
        row?.status ?? "missing",
      );
    }
  for (const t of f.teamInvites ?? [])
    if (touches(t.owner, t.email)) {
      const row = await prisma.teamInvitation.findFirst({
        where: { employerId: scCompanyId(t.owner), email: scEmail(t.email) },
      });
      c(
        `team invite → ${t.email} ${t.status}`,
        !!row && row.status === t.status && row.expiresAt > new Date(),
        row ? `${row.status}` : "missing",
      );
    }
  for (const s of f.scorecards ?? [])
    if (touches(s.author))
      c(
        `scorecard by ${s.author}`,
        (await prisma.interviewScorecard.count({
          where: {
            applicationId: scAppId(f.id, s.app),
            authorId: scUserId(s.author),
          },
        })) > 0,
      );
  for (const r of f.reviews ?? [])
    c(
      `review ${r.direction} on ${r.app}`,
      (await prisma.review.count({
        where: {
          applicationId: scAppId(f.id, r.app),
          direction: r.direction,
          status: "PUBLISHED",
        },
      })) > 0,
    );
  for (const m of f.messages ?? [])
    if (touches(m.from))
      c(
        `message from ${m.from}`,
        (await prisma.message.count({
          where: {
            applicationId: scAppId(f.id, m.app),
            senderId: scUserId(m.from),
          },
        })) > 0,
      );
  for (const cm of f.comments ?? [])
    if (touches(cm.author))
      c(
        `internal note by ${cm.author}`,
        (await prisma.applicationComment.count({
          where: {
            applicationId: scAppId(f.id, cm.app),
            authorId: scUserId(cm.author),
          },
        })) > 0,
      );
  for (const v of f.profileViews ?? [])
    if (touches(v.talent))
      c(
        `profile view by ${v.viewer}`,
        (await prisma.profileView.count({
          where: {
            talentId: scTalentId(v.talent),
            viewerId: scUserId(v.viewer),
          },
        })) > 0,
      );
  for (const a of f.accounts)
    if (locals.has(a.local) && a.company?.document)
      c(
        `verification document for ${a.local}`,
        (await prisma.companyVerificationDocument.count({
          where: { employerId: scCompanyId(a.local) },
        })) > 0,
      );
  return out;
}

async function fixtureDrift(prisma: PrismaClient, f: Fixture): Promise<number> {
  let n = 0;
  for (const [model, where] of driftQueries(f)) {
    if (model === "session") continue; // sign-ins always add sessions; see builder.handleDrift
    n += await (prisma as any)[model].count({ where });
  }
  return n;
}

async function verifyScenarios(
  prisma: PrismaClient,
  env: SeedEnv,
  cases: TcAccounts[],
  accountResults: Map<string, AccountResult>,
): Promise<ScenarioResult[]> {
  const out: ScenarioResult[] = [];
  const driftCache = new Map<string, number>();
  for (const t of cases) {
    const checks: Check[] = [];
    const accounts = [t.primary, ...t.supporting].filter(
      (a) => a !== GUEST && a !== SYSTEM,
    );
    const fixtures = [
      ...new Set(accounts.map((a) => accountIndex.get(a)!.fixture)),
    ];
    for (const a of accounts) {
      const r =
        accountResults.get(a) ??
        ({
          db: await verifyAccountDb(prisma, env, accountIndex.get(a)!.account),
          login: null,
        } as AccountResult);
      const bad = r.db.filter((x) => !x.ok);
      checks.push({
        name: `account ${a}`,
        ok: bad.length === 0,
        detail: bad.map((x) => `${x.name}: ${x.detail}`).join("; "),
      });
      if (r.login)
        checks.push({
          name: `login ${a}`,
          ok: r.login.ok,
          detail: r.login.detail,
        });
    }
    for (const f of fixtures)
      checks.push(...(await fixtureDataChecks(prisma, f, new Set(accounts))));
    if (t.tc === "TC-PB02-02")
      checks.push({
        name: `${UNKNOWN_EMAIL} does not exist`,
        ok: !(await prisma.user.findUnique({
          where: { email: UNKNOWN_EMAIL },
        })),
        detail: "",
      });
    if (t.primary === SYSTEM && /PB46|PB78|REG-D22|REG-D16/.test(t.tc))
      checks.push({
        name: "SEED_CRON_SECRET available",
        ok: !!process.env.SEED_CRON_SECRET,
        detail: "",
      });
    let drift = 0;
    for (const f of fixtures) {
      if (!driftCache.has(f.id))
        driftCache.set(f.id, await fixtureDrift(prisma, f));
      drift += driftCache.get(f.id)!;
    }
    const failing = checks.some((x) => !x.ok);
    out.push({
      tc: t.tc,
      fixtures: fixtures.map((f) => f.id),
      checks,
      drift,
      external: externalFor(t.tc),
      status: failing
        ? drift
          ? "NEEDS RESET"
          : "NOT READY"
        : drift
          ? "NEEDS RESET"
          : "READY",
    });
  }
  return out;
}

// ─── export ───────────────────────────────────────────────────────────────
function describeData(f: Fixture, local: string): string {
  const parts: string[] = [];
  const a = f.accounts.find((x) => x.local === local)!;
  if (a.company)
    parts.push(
      `company "${a.company.name}" ${a.company.verification}${a.company.document ? " + document" : ""}`,
    );
  if (a.memberOf)
    parts.push(`${a.memberOf.role} of ${a.memberOf.owner}'s company`);
  if (a.talent)
    parts.push(
      `${a.talent.profile} profile, ${a.talent.cvs ?? 0} CV${(a.talent.cvs ?? 0) === 1 ? "" : "s"}${a.talent.visibility ? `, ${a.talent.visibility}` : ""}`,
    );
  const jobs = (f.jobs ?? []).filter((j) => j.owner === local);
  if (jobs.length)
    parts.push(
      `jobs: ${jobs.map((j) => `${j.title} [${j.status}]`).join(", ")}`,
    );
  const apps = (f.applications ?? []).filter((x) => x.talent === local);
  if (apps.length)
    parts.push(
      `applications: ${apps.map((x) => `${f.jobs!.find((j) => j.key === x.job)!.title} [${x.status}${x.interview ? `, interview ${x.interview.status} ${x.interview.when}` : ""}]`).join(", ")}`,
    );
  const saved = (f.savedJobs ?? []).filter(([u]) => u === local).length;
  if (saved) parts.push(`${saved} saved job(s)`);
  const alerts = (f.alerts ?? []).filter((x) => x.user === local);
  if (alerts.length)
    parts.push(
      `alerts: ${alerts.map((x) => `${x.name} [${x.active ? "active" : "paused"}]`).join(", ")}`,
    );
  if (a.notifications)
    parts.push(
      `notifications: ${a.notifications.unread} unread, ${a.notifications.read} read`,
    );
  if (a.sessions) parts.push(`${a.sessions} seeded session(s)`);
  if (a.oauth?.length) parts.push(`linked: ${a.oauth.join(", ")}`);
  const reports = (f.reports ?? []).filter((r) => r.reporter === local);
  if (reports.length)
    parts.push(
      `${reports.length} job report(s) ${reports.map((r) => r.status).join("/")}`,
    );
  const inv = (f.teamInvites ?? []).filter((t) => t.email === local);
  if (inv.length)
    parts.push(
      `team invite ${inv.map((t) => `${t.role} ${t.status}`).join(", ")}`,
    );
  const jinv = (f.jobInvitations ?? []).filter((t) => t.talent === local);
  if (jinv.length)
    parts.push(`job invitation ${jinv.map((t) => t.status).join(", ")}`);
  return parts.join("; ") || "account only";
}

function exportMapping(
  env: SeedEnv,
  verify: { accounts?: AccountResult[]; scenarios?: ScenarioResult[] } | null,
) {
  const cases = loadCasesCached();
  const accountRes = new Map((verify?.accounts ?? []).map((r) => [r.local, r]));
  const scenarioRes = new Map((verify?.scenarios ?? []).map((r) => [r.tc, r]));
  const rows: Record<string, unknown>[] = [];
  for (const t of TC_ACCOUNTS) {
    const ci = cases.get(t.tc)!;
    const actors = [t.primary, ...t.supporting];
    for (const [i, actor] of actors.entries()) {
      const isGuest = actor === GUEST || actor === SYSTEM;
      const entry = isGuest ? null : accountIndex.get(actor)!;
      const sr = scenarioRes.get(t.tc);
      rows.push({
        pbi: ci.productBacklog.join(", "),
        testCaseId: t.tc,
        scenario: ci.testCaseName,
        acceptanceCriteria: ci.acceptanceCriteria,
        accountType: i === 0 ? "Primary" : "Supporting",
        actor:
          actor === GUEST
            ? "Guest / Anonymous"
            : actor === SYSTEM
              ? "System (cron / Stripe webhook)"
              : `${PERSONA[entry!.account.role]} (${entry!.account.local.split(".")[2]})`,
        role:
          actor === GUEST
            ? "GUEST (no account)"
            : actor === SYSTEM
              ? "SYSTEM (no user account)"
              : entry!.account.memberOf
                ? `EMPLOYER / ${entry!.account.memberOf.role}`
                : entry!.account.company
                  ? "EMPLOYER / OWNER"
                  : entry!.account.role,
        account: isGuest
          ? actor === GUEST
            ? "— (anonymous, not signed in)"
            : "— (CRON_SECRET / Stripe signature)"
          : scEmail(actor),
        accountStatus: isGuest
          ? "n/a"
          : entry!.account.banned
            ? "BANNED"
            : entry!.account.paused
              ? "PAUSED"
              : entry!.account.twoFactor
                ? "ACTIVE + 2FA"
                : entry!.account.oauthOnly
                  ? "ACTIVE (OAuth only)"
                  : (entry!.account.emailVerified ?? true)
                    ? "ACTIVE"
                    : "ACTIVE (email unverified)",
        initialState: isGuest
          ? actor === GUEST
            ? "Not signed in"
            : "Server-side caller, no session"
          : entry!.account.state,
        requiredData: isGuest ? "—" : describeData(entry!.fixture, actor),
        fixture: isGuest ? "—" : entry!.fixture.id,
        preconditions: ci.preconditions || "—",
        input: `${ci.testCaseName}${ci.apiEndpoints?.length ? ` — ${ci.apiEndpoints.join(", ")}` : ""}`,
        expectedResult: ci.expectedResult,
        dbRecordsNeeded: isGuest ? "—" : describeData(entry!.fixture, actor),
        dbRecordsChanged: ci.databaseTables?.join(", ") || "—",
        executionStatus: ci.executionStatus,
        executedOn: ci.executedOn,
        loginVerified: isGuest
          ? "n/a"
          : accountRes.get(actor)?.login
            ? accountRes.get(actor)!.login!.ok
              ? "YES"
              : "NO"
            : "NOT RUN",
        scenarioReadiness: sr?.status ?? "NOT VERIFIED",
        externalDependency: externalFor(t.tc) || "—",
      });
    }
  }
  const accounts = FIXTURES.flatMap((f) =>
    f.accounts.map((a) => ({
      accountId: scUserId(a.local),
      email: scEmail(a.local),
      role: a.role,
      companyRole: a.company ? "OWNER" : (a.memberOf?.role ?? null),
      pbi: f.id,
      fixtureTitle: f.title,
      status: a.banned ? "BANNED" : a.paused ? "PAUSED" : "ACTIVE",
      twoFactor: !!a.twoFactor,
      initialState: a.state,
      data: describeData(f, a.local),
      testCases: TC_ACCOUNTS.filter((t) =>
        [t.primary, ...t.supporting].includes(a.local),
      ).map((t) => t.tc),
      loginExpected: a.loginExpected ?? "ok",
      loginVerified: accountRes.get(a.local)?.login
        ? accountRes.get(a.local)!.login!.ok
        : null,
      password: a.oauthOnly
        ? "(none: OAuth-only account)"
        : "SEED_TEST_PASSWORD (shared; value kept in .env.seed.local, not in git)",
    })),
  );
  fs.writeFileSync(
    path.join(TEST_DATA, "tc-account-mapping.json"),
    JSON.stringify({ generatedAt: new Date().toISOString(), rows }, null, 2),
  );
  fs.writeFileSync(
    path.join(TEST_DATA, "scenario-accounts.json"),
    JSON.stringify(
      { generatedAt: new Date().toISOString(), accounts },
      null,
      2,
    ),
  );
  fs.writeFileSync(
    path.join(TEST_DATA, "scenario-fixtures.json"),
    JSON.stringify(FIXTURES, null, 2),
  );
  console.log(
    `wrote test-data/tc-account-mapping.json (${rows.length} rows), scenario-accounts.json (${accounts.length}), scenario-fixtures.json (${FIXTURES.length})`,
  );
  return { rows, accounts };
}

// ─── main ────────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  const [cmd = "help", ...rest] = process.argv.slice(2);
  const flags = new Set(rest.filter((a) => a.startsWith("--")));
  const target = rest.find((a) => !a.startsWith("--"));
  const dryRun = flags.has("--dry-run");
  const confirm = rest.find((a) => a.startsWith("--confirm="))?.split("=")[1];

  if (cmd === "check") {
    const p = check();
    console.log(
      `${TC_ACCOUNTS.length} test cases mapped, ${accountIndex.size} accounts in ${FIXTURES.length} fixtures`,
    );
    for (const x of p) console.log(`  PROBLEM ${x}`);
    if (p.length) process.exitCode = 1;
    else console.log("catalog OK");
    return;
  }
  if (
    ![
      "seed",
      "reset",
      "verify-accounts",
      "verify-scenarios",
      "verify",
      "export",
    ].includes(cmd)
  ) {
    console.log(
      fs.readFileSync(__filename, "utf8").split("\n").slice(2, 13).join("\n"),
    );
    return;
  }
  const problems = check();
  if (problems.length)
    throw new SeedEnvError(
      `catalog has ${problems.length} problem(s); run "check" first:\n  ${problems.slice(0, 10).join("\n  ")}`,
    );

  const env = resolveSeedEnv({ needPassword: cmd !== "export" });
  const prisma = new PrismaClient({
    datasources: { db: { url: env.databaseUrl } },
  });
  try {
    await assertMigrated(prisma);
    console.log(`database: ${describeDb(env.databaseUrl)}`);
    const outFile = path.join(env.outputDir, "scenario-verify-latest.json");
    if (cmd === "seed")
      return await runSeed(prisma, env, fixturesFor(target), false, dryRun);
    if (cmd === "reset") {
      if (!target)
        throw new SeedEnvError("reset needs a target: PB53, TC-PB53-02 or all");
      if (!dryRun && confirm !== env.dbName)
        throw new SeedEnvError(
          `reset deletes rows that tests added to the ${target} scenario accounts in ${describeDb(env.databaseUrl)}. Re-run with --confirm=${env.dbName} (or --dry-run to see the counts).`,
        );
      return await runSeed(prisma, env, fixturesFor(target), true, dryRun);
    }
    if (
      cmd === "verify-accounts" ||
      cmd === "verify-scenarios" ||
      cmd === "verify"
    ) {
      const fixtures = fixturesFor(target);
      const prev = fs.existsSync(outFile)
        ? JSON.parse(fs.readFileSync(outFile, "utf8"))
        : {};
      let accounts: AccountResult[] = prev.accounts ?? [];
      if (cmd !== "verify-scenarios") {
        const fresh = await verifyAccounts(
          prisma,
          env,
          fixtures,
          !flags.has("--no-login"),
        );
        const keep = accounts.filter(
          (a) => !fresh.some((f) => f.local === a.local),
        );
        accounts = [...keep, ...fresh];
        const ok = fresh.filter((r) => r.ok).length;
        const logins = fresh.filter((r) => r.login);
        console.log(
          `accounts: ${ok}/${fresh.length} OK; API login verified ${logins.filter((r) => r.login!.ok).length}/${logins.length}`,
        );
        if (ok !== fresh.length) process.exitCode = 1;
      }
      let scenarios: ScenarioResult[] = prev.scenarios ?? [];
      if (cmd !== "verify-accounts") {
        const fresh = await verifyScenarios(
          prisma,
          env,
          casesFor(target),
          new Map(accounts.map((a) => [a.local, a])),
        );
        scenarios = [
          ...scenarios.filter((s) => !fresh.some((f) => f.tc === s.tc)),
          ...fresh,
        ];
        const by = (s: string) => fresh.filter((r) => r.status === s).length;
        console.log(
          `scenarios: READY ${by("READY")}, NEEDS RESET ${by("NEEDS RESET")}, NOT READY ${by("NOT READY")} (of ${fresh.length})`,
        );
        for (const r of fresh.filter((x) => x.status !== "READY"))
          console.log(
            `  ${r.status} ${r.tc}: ${
              r.checks
                .filter((c) => !c.ok)
                .map((c) => `${c.name}${c.detail ? ` (${c.detail})` : ""}`)
                .join("; ") || `drift ${r.drift}`
            }`,
          );
        if (fresh.some((r) => r.status !== "READY")) process.exitCode = 1;
      }
      fs.mkdirSync(env.outputDir, { recursive: true });
      fs.writeFileSync(
        outFile,
        JSON.stringify(
          {
            at: new Date().toISOString(),
            database: describeDb(env.databaseUrl),
            accounts,
            scenarios,
          },
          null,
          2,
        ),
      );
      return;
    }
    if (cmd === "export") {
      const verify = fs.existsSync(outFile)
        ? JSON.parse(fs.readFileSync(outFile, "utf8"))
        : null;
      exportMapping(env, verify);
      return;
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e instanceof SeedEnvError ? `Refused: ${e.message}` : e);
    process.exitCode = 1;
  });
}
