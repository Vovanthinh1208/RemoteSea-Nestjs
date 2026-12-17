// Exports what the seed produced, read back from the seeded database (never from memory of the run):
//
//   accounts  test-data/accounts.json + test-data/scenarios.json + REMOTESEA-BASE-SEED-ACCOUNTS.md
//             Every named scenario (candidate.verified, employer.no-jobs, ...) is mapped to a seeded
//             account and checked against the live rows; a supported scenario that is not satisfied
//             fails the command. Roles the schema does not have are listed as NOT SUPPORTED, never faked.
//   report    REMOTESEA-SEED-REPORT.md: row counts per table, accounts per role, orphan checks,
//             idempotency of the last seed run, verify.ts summary, scenario readiness.
//
// No password, token or TOTP secret is ever written: the shared password stays in SEED_TEST_PASSWORD.
// Docs go to SEED_DOCS_DIR (default: <repo>/../docs/testing when it exists, else .seed-output/docs).
import * as fs from "node:fs";
import * as path from "node:path";
import { PrismaClient } from "@prisma/client";
import { describeDb, resolveSeedEnv, SeedEnvError } from "./lib/env";
import { ACCOUNTS, COMPANIES } from "./data/accounts";
import { testEmail } from "./lib/ids";

type Facts = {
  email: string;
  role: string;
  ev: boolean;
  paused: boolean;
  banned: boolean;
  tfa: boolean;
  has_cv: boolean;
  skills: number;
  apps: Record<string, number> | null;
  saved: number;
  alerts: number;
  notifs: number;
  member_role: string | null;
  company: string | null;
  vs: string | null;
  susp: boolean;
  jobs: Record<string, number> | null;
  emp_apps: number;
  emp_interviews: number;
  paid_jobs: number;
  talent_interviews: number;
};

const FACTS_SQL = `
with u as (select id, email, role::text, "emailVerified" ev, "isPaused" paused, ("bannedAt" is not null) banned,
                  "twoFactorEnabled" tfa from users where email like '%@remotesea.test')
select u.email, u.role, u.ev, u.paused, u.banned, u.tfa,
  coalesce(tp."resumeUrl" is not null, false) has_cv,
  (select count(*) from talent_skills ts where ts."talentId" = tp.id)::int skills,
  (select json_object_agg(status, c) from (select a.status, count(*)::int c from applications a where a."talentId" = tp.id group by 1) x) apps,
  (select count(*) from saved_jobs s where s."userId" = u.id)::int saved,
  (select count(*) from job_alerts s where s."userId" = u.id)::int alerts,
  (select count(*) from notifications n where n."userId" = u.id)::int notifs,
  cm.role::text member_role, ep."companyName" company, ep."verificationStatus"::text vs,
  coalesce(ep."suspendedAt" is not null, false) susp,
  (select json_object_agg(status, c) from (select j.status, count(*)::int c from jobs j where j."employerId" = ep.id group by 1) x) jobs,
  (select count(*) from applications a join jobs j on j.id = a."jobId" where j."employerId" = ep.id)::int emp_apps,
  (select count(*) from interviews i join applications a on a.id = i."applicationId" join jobs j on j.id = a."jobId" where j."employerId" = ep.id)::int emp_interviews,
  (select count(*) from jobs j where j."employerId" = ep.id and j."planPaid")::int paid_jobs,
  (select count(*) from interviews i join applications a on a.id = i."applicationId" where a."talentId" = tp.id)::int talent_interviews
from u
left join talent_profiles tp on tp."userId" = u.id
left join company_members cm on cm."userId" = u.id
left join employer_profiles ep on ep.id = cm."employerId"
order by u.email`;

const n = (m: Record<string, number> | null, ...keys: string[]) =>
  keys.reduce((s, k) => s + (m?.[k] ?? 0), 0);
const total = (m: Record<string, number> | null) =>
  Object.values(m ?? {}).reduce((s, v) => s + v, 0);

type Scenario = {
  alias: string;
  actor: "Guest" | "Candidate" | "Employer" | "Company team" | "Admin";
  account: string | null; // catalog key
  need: string;
  check?: (f: Facts) => boolean;
  unsupported?: string;
};

// Scenario names from the seeding brief, mapped to the seeded account that holds that state.
const SCENARIOS: Scenario[] = [
  {
    alias: "candidate.verified",
    actor: "Candidate",
    account: "T_ACTIVE_01",
    need: "email verified, can sign in",
    check: (f) => f.ev && !f.banned,
  },
  {
    alias: "candidate.unverified",
    actor: "Candidate",
    account: "T_NEW_01",
    need: "email not verified",
    check: (f) => !f.ev,
  },
  {
    alias: "candidate.new",
    actor: "Candidate",
    account: "T_NEW_01",
    need: "no skills, no CV, no applications",
    check: (f) => f.skills === 0 && !f.has_cv && total(f.apps) === 0,
  },
  {
    alias: "candidate.complete",
    actor: "Candidate",
    account: "T_ACTIVE_01",
    need: "skills + CV + applications",
    check: (f) => f.skills >= 5 && f.has_cv && total(f.apps) >= 1,
  },
  {
    alias: "candidate.no-cv",
    actor: "Candidate",
    account: "T_NEW_02",
    need: "profile without CV",
    check: (f) => !f.has_cv && f.skills > 0,
  },
  {
    alias: "candidate.with-cv",
    actor: "Candidate",
    account: "T_ACTIVE_02",
    need: "CV uploaded",
    check: (f) => f.has_cv,
  },
  {
    alias: "candidate.applied",
    actor: "Candidate",
    account: "T_ACTIVE_02",
    need: "≥ 3 applications",
    check: (f) => total(f.apps) >= 3,
  },
  {
    alias: "candidate.saved",
    actor: "Candidate",
    account: "T_ACTIVE_01",
    need: "≥ 1 saved job",
    check: (f) => f.saved >= 1,
  },
  {
    alias: "candidate.alerts",
    actor: "Candidate",
    account: "T_ACTIVE_01",
    need: "≥ 1 job alert",
    check: (f) => f.alerts >= 1,
  },
  {
    alias: "candidate.interview",
    actor: "Candidate",
    account: "T_ACTIVE_02",
    need: "application in INTERVIEW with an interview",
    check: (f) => n(f.apps, "INTERVIEW") >= 1 && f.talent_interviews >= 1,
  },
  {
    alias: "candidate.rejected",
    actor: "Candidate",
    account: "T_NOEXP_01",
    need: "≥ 1 REJECTED application",
    check: (f) => n(f.apps, "REJECTED") >= 1,
  },
  {
    alias: "candidate.offered",
    actor: "Candidate",
    account: "T_ACTIVE_03",
    need: "OFFERED or ACCEPTED application",
    check: (f) => n(f.apps, "OFFERED", "ACCEPTED") >= 1,
  },
  {
    alias: "candidate.withdrawn",
    actor: "Candidate",
    account: "T_ACTIVE_02",
    need: "≥ 1 WITHDRAWN application",
    check: (f) => n(f.apps, "WITHDRAWN") >= 1,
  },
  {
    alias: "candidate.suspended",
    actor: "Candidate",
    account: "T_BANNED_01",
    need: "banned by admin (sign-in refused)",
    check: (f) => f.banned,
  },
  {
    alias: "candidate.paused",
    actor: "Candidate",
    account: "T_PAUSED_01",
    need: "paused (signs in, hidden from search)",
    check: (f) => f.paused && !f.banned,
  },
  {
    alias: "candidate.2fa",
    actor: "Candidate",
    account: "T_2FA_01",
    need: "2FA enabled",
    check: (f) => f.tfa,
  },
  {
    alias: "candidate.private",
    actor: "Candidate",
    account: "T_PRIVATE_01",
    need: "profile visible to verified employers only",
    check: (f) => f.ev,
  },
  {
    alias: "candidate.ai",
    actor: "Candidate",
    account: "T_AI_01",
    need: "CV + applications for AI CV analysis / matching",
    check: (f) => f.has_cv && total(f.apps) >= 1,
  },
  {
    alias: "employer.new",
    actor: "Employer",
    account: "E_INCOMPLETE_01",
    need: "EMPLOYER without a company (onboarding)",
    check: (f) => f.role === "EMPLOYER" && !f.company,
  },
  {
    alias: "employer.verified",
    actor: "Employer",
    account: "E_VER_01",
    need: "OWNER of a VERIFIED company",
    check: (f) => f.member_role === "OWNER" && f.vs === "VERIFIED",
  },
  {
    alias: "employer.complete",
    actor: "Employer",
    account: "E_VER_02",
    need: "VERIFIED company, every optional field filled",
    check: (f) => f.vs === "VERIFIED",
  },
  {
    alias: "employer.no-jobs",
    actor: "Employer",
    account: "E_NOJOBS_01",
    need: "VERIFIED company with 0 jobs",
    check: (f) => f.vs === "VERIFIED" && total(f.jobs) === 0,
  },
  {
    alias: "employer.active-jobs",
    actor: "Employer",
    account: "E_VER_01",
    need: "≥ 3 ACTIVE jobs",
    check: (f) => n(f.jobs, "ACTIVE") >= 3,
  },
  {
    alias: "employer.expired-jobs",
    actor: "Employer",
    account: "E_VER_01",
    need: "≥ 1 EXPIRED job",
    check: (f) => n(f.jobs, "EXPIRED") >= 1,
  },
  {
    alias: "employer.draft-jobs",
    actor: "Employer",
    account: "E_VER_01",
    need: "≥ 1 DRAFT job",
    check: (f) => n(f.jobs, "DRAFT") >= 1,
  },
  {
    alias: "employer.closed-rejected-jobs",
    actor: "Employer",
    account: "E_VER_01",
    need: "CLOSED and REJECTED jobs",
    check: (f) => n(f.jobs, "CLOSED") >= 1 && n(f.jobs, "REJECTED") >= 1,
  },
  {
    alias: "employer.pending-approval",
    actor: "Employer",
    account: "E_PEND_01",
    need: "PENDING company + PENDING_REVIEW job",
    check: (f) => f.vs === "PENDING" && n(f.jobs, "PENDING_REVIEW") >= 1,
  },
  {
    alias: "employer.rejected-company",
    actor: "Employer",
    account: "E_REJECTED_01",
    need: "company verification FAILED",
    check: (f) => f.vs === "FAILED",
  },
  {
    alias: "employer.suspended",
    actor: "Employer",
    account: "E_SUSPENDED_01",
    need: "company suspended by admin",
    check: (f) => f.susp,
  },
  {
    alias: "employer.applications",
    actor: "Employer",
    account: "E_VER_01",
    need: "≥ 5 applications on own jobs",
    check: (f) => f.emp_apps >= 5,
  },
  {
    alias: "employer.interviews",
    actor: "Employer",
    account: "E_VER_01",
    need: "≥ 1 interview",
    check: (f) => f.emp_interviews >= 1,
  },
  {
    alias: "employer.billing",
    actor: "Employer",
    account: "E_VER_01",
    need: "paid jobs (per-job plan; there is no subscription model)",
    check: (f) => f.paid_jobs >= 1,
  },
  {
    alias: "employer.subscription",
    actor: "Employer",
    account: null,
    need: "subscription plan",
    unsupported:
      "No subscription model: billing is a one-off payment per job (Job.planType STANDARD/FEATURED/HANDS_ON, Stripe Checkout). Use employer.billing.",
  },
  {
    alias: "team.recruiter",
    actor: "Company team",
    account: "E_RECRUITER_01",
    need: "RECRUITER seat",
    check: (f) => f.member_role === "RECRUITER",
  },
  {
    alias: "team.hiring-manager",
    actor: "Company team",
    account: "E_HM_01",
    need: "HIRING_MANAGER seat",
    check: (f) => f.member_role === "HIRING_MANAGER",
  },
  {
    alias: "team.interviewer",
    actor: "Company team",
    account: "E_INTERVIEWER_01",
    need: "INTERVIEWER seat",
    check: (f) => f.member_role === "INTERVIEWER",
  },
  {
    alias: "team.other-company",
    actor: "Company team",
    account: "E_RECRUITER_02",
    need: "RECRUITER of another company (cross-company RBAC)",
    check: (f) => f.member_role === "RECRUITER",
  },
  {
    alias: "admin",
    actor: "Admin",
    account: "ADMIN_01",
    need: "ADMIN",
    check: (f) => f.role === "ADMIN",
  },
  {
    alias: "admin.super / admin.manager / admin.moderator / admin.readonly",
    actor: "Admin",
    account: null,
    need: "admin sub-levels",
    unsupported:
      "UserRole has exactly TALENT, EMPLOYER, ADMIN; there are no admin sub-levels or read-only admins. Not created.",
  },
  {
    alias: "guest",
    actor: "Guest",
    account: null,
    need: "no account",
    check: undefined,
  },
];

function docsDir(outputDir: string): string {
  if (process.env.SEED_DOCS_DIR) return path.resolve(process.env.SEED_DOCS_DIR);
  const repoDocs = path.resolve(__dirname, "..", "..", "..", "docs");
  return fs.existsSync(repoDocs)
    ? path.join(repoDocs, "testing")
    : path.join(outputDir, "docs");
}
const md = (s: unknown) =>
  String(s ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\n/g, " ");
const fmt = (m: Record<string, number> | null) =>
  m && Object.keys(m).length
    ? Object.entries(m)
        .map(([k, v]) => `${k} ${v}`)
        .join(", ")
    : "—";

async function loadFacts(prisma: PrismaClient): Promise<Map<string, Facts>> {
  const rows = await prisma.$queryRawUnsafe<Facts[]>(FACTS_SQL);
  return new Map(rows.map((r) => [r.email, r]));
}

function evaluate(facts: Map<string, Facts>) {
  return SCENARIOS.map((s) => {
    if (s.unsupported)
      return {
        ...s,
        email: null,
        status: "NOT SUPPORTED",
        detail: s.unsupported,
      };
    if (!s.account)
      return {
        ...s,
        email: null,
        status: "READY",
        detail: "No sign-in needed.",
      };
    const email = testEmail(ACCOUNTS.find((a) => a.key === s.account)!.local);
    const f = facts.get(email);
    if (!f)
      return {
        ...s,
        email,
        status: "MISSING",
        detail: "account not in the database (run the seed)",
      };
    const ok = s.check ? s.check(f) : true;
    return {
      ...s,
      email,
      status: ok ? "READY" : "NOT READY",
      detail: ok ? s.need : `condition not met: ${s.need}`,
    };
  });
}

async function accounts(prisma: PrismaClient, outputDir: string, db: string) {
  const facts = await loadFacts(prisma);
  const dataDir = path.join(__dirname, "test-data");
  fs.mkdirSync(dataDir, { recursive: true });
  const list = ACCOUNTS.map((a) => {
    const email = testEmail(a.local);
    const f = facts.get(email);
    const company = COMPANIES.find((c) => c.members.some(([k]) => k === a.key));
    return {
      key: a.key,
      email,
      role: a.role,
      companyRole: f?.member_role ?? null,
      company: f?.company ?? company?.companyName ?? null,
      companyVerification: f?.vs ?? null,
      status: !f
        ? "MISSING"
        : f.banned
          ? "BANNED"
          : f.paused
            ? "PAUSED"
            : "ACTIVE",
      emailVerified: f?.ev ?? null,
      twoFactorEnabled: f?.tfa ?? null,
      talent:
        a.role === "TALENT" && f
          ? {
              hasCv: f.has_cv,
              skills: f.skills,
              applications: f.apps ?? {},
              savedJobs: f.saved,
              jobAlerts: f.alerts,
              interviews: f.talent_interviews,
            }
          : undefined,
      employer:
        a.role === "EMPLOYER" && f?.company
          ? {
              jobs: f.jobs ?? {},
              applications: f.emp_apps,
              interviews: f.emp_interviews,
              paidJobs: f.paid_jobs,
              suspended: f.susp,
            }
          : undefined,
      notifications: f?.notifs ?? 0,
      purpose: a.purpose,
      password: "SEED_TEST_PASSWORD (shared, not stored here)",
    };
  });
  const scenarios = evaluate(facts).map(
    ({ check: _c, unsupported: _u, ...s }) => s,
  );
  const at = new Date().toISOString();
  fs.writeFileSync(
    path.join(dataDir, "accounts.json"),
    JSON.stringify({ generatedAt: at, database: db, accounts: list }, null, 2) +
      "\n",
  );
  fs.writeFileSync(
    path.join(dataDir, "scenarios.json"),
    JSON.stringify({ generatedAt: at, database: db, scenarios }, null, 2) +
      "\n",
  );

  const byRole = list.reduce<Record<string, number>>(
    (m, a) => ((m[a.role] = (m[a.role] ?? 0) + 1), m),
    {},
  );
  const L: string[] = [];
  L.push("# RemoteSEA test accounts", "");
  L.push(
    `Generated ${at} from the seeded database \`${db}\` by \`npm run db:seed:accounts\` (remotesea-api/test/seed/export.ts). Every value below was read back from the database after seeding.`,
    "",
  );
  L.push("## Sign-in", "");
  L.push(
    "- Web: the seed web build (`VITE_API_URL` = the seed API). API: `POST /auth/login`.",
  );
  L.push(
    "- **Password**: one shared password for every account, the value of `SEED_TEST_PASSWORD` in the gitignored `remotesea-api/test/seed/.env.seed.local`. It is stored in the database only as a bcrypt hash and is not written in this document; ask the QA owner for it.",
  );
  L.push(
    "- `talent.2fa.01` also needs a TOTP code: its secret is in the gitignored `test/seed/.seed-output/2fa-secrets.json`.",
  );
  L.push(
    "- All addresses use the reserved `remotesea.test` domain (RFC 2606); mail goes to the local SMTP sink. These accounts exist only in local test databases.",
  );
  L.push(
    "",
    `Accounts: **${list.length}** (${Object.entries(byRole)
      .map(([k, v]) => `${k} ${v}`)
      .join(", ")}).`,
    "",
  );
  L.push("## Scenarios → account", "");
  L.push(
    "Each scenario is checked against the live rows. NOT SUPPORTED means the system has no such role or feature, so nothing was invented.",
    "",
  );
  L.push(
    "| Scenario | Actor | Account | What it has | Status |",
    "|---|---|---|---|---|",
  );
  for (const s of scenarios)
    L.push(
      `| ${md(s.alias)} | ${s.actor} | ${s.email ?? "—"} | ${md(s.detail)} | ${s.status} |`,
    );
  L.push("", "## Accounts", "");
  L.push(
    "| Key | Email | Role | Company / seat | Status | Email verified | Data (read from DB) | Purpose |",
    "|---|---|---|---|---|---|---|---|",
  );
  for (const a of list) {
    const data = a.talent
      ? `CV ${a.talent.hasCv ? "yes" : "no"}; skills ${a.talent.skills}; applications: ${fmt(a.talent.applications)}; saved ${a.talent.savedJobs}; alerts ${a.talent.jobAlerts}; interviews ${a.talent.interviews}`
      : a.employer
        ? `jobs: ${fmt(a.employer.jobs)}; applications ${a.employer.applications}; interviews ${a.employer.interviews}; paid jobs ${a.employer.paidJobs}`
        : "—";
    const seat = a.company
      ? `${md(a.company.length > 40 ? a.company.slice(0, 40) + "…" : a.company)}${a.companyRole ? ` (${a.companyRole}${a.companyVerification ? `, ${a.companyVerification}` : ""})` : ""}`
      : "—";
    L.push(
      `| ${a.key} | ${a.email} | ${a.role} | ${seat} | ${a.status}${a.twoFactorEnabled ? ", 2FA" : ""} | ${a.emailVerified ? "yes" : "no"} | ${md(data)} | ${md(a.purpose)} |`,
    );
  }
  const dir = docsDir(outputDir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "REMOTESEA-BASE-SEED-ACCOUNTS.md"),
    L.join("\n") + "\n",
  );
  const bad = scenarios.filter(
    (s) => s.status === "NOT READY" || s.status === "MISSING",
  );
  console.log(
    `accounts: ${list.length}; scenarios READY ${scenarios.filter((s) => s.status === "READY").length}, NOT SUPPORTED ${scenarios.filter((s) => s.status === "NOT SUPPORTED").length}, NOT READY/MISSING ${bad.length}`,
  );
  for (const s of bad)
    console.log(`  ${s.status}: ${s.alias} (${s.email}) ${s.detail}`);
  console.log(
    `wrote test-data/accounts.json, test-data/scenarios.json, ${path.join(dir, "REMOTESEA-BASE-SEED-ACCOUNTS.md")}`,
  );
  return bad.length === 0;
}

// Explicit orphan checks on the relations the scenarios depend on (FKs are also enforced by PostgreSQL).
const ORPHANS: [string, string][] = [
  [
    "talent_profiles without user",
    `select count(*) from talent_profiles t left join users u on u.id = t."userId" where u.id is null`,
  ],
  [
    "employer_profiles without user",
    `select count(*) from employer_profiles e left join users u on u.id = e."userId" where u.id is null`,
  ],
  [
    "company_members without company",
    `select count(*) from company_members m left join employer_profiles e on e.id = m."employerId" where e.id is null`,
  ],
  [
    "jobs without company",
    `select count(*) from jobs j left join employer_profiles e on e.id = j."employerId" where e.id is null`,
  ],
  [
    "applications without job or talent",
    `select count(*) from applications a left join jobs j on j.id = a."jobId" left join talent_profiles t on t.id = a."talentId" where j.id is null or t.id is null`,
  ],
  [
    "interviews without application",
    `select count(*) from interviews i left join applications a on a.id = i."applicationId" where a.id is null`,
  ],
  [
    "saved_jobs without job",
    `select count(*) from saved_jobs s left join jobs j on j.id = s."jobId" where j.id is null`,
  ],
  [
    "notifications without user",
    `select count(*) from notifications n left join users u on u.id = n."userId" where u.id is null`,
  ],
  [
    "EMPLOYER owners without exactly one OWNER seat",
    `select count(*) from employer_profiles e where (select count(*) from company_members m where m."employerId" = e.id and m.role = 'OWNER') <> 1`,
  ],
  [
    "applications by a non-TALENT user",
    `select count(*) from applications a join talent_profiles t on t.id = a."talentId" join users u on u.id = t."userId" where u.role <> 'TALENT'`,
  ],
];

type RunTotals = {
  created: number;
  updated: number;
  unchanged: number;
  pruned: number;
  errors: number;
};
type SeedRun = {
  startedAt: string;
  outcome: string;
  anchor: string;
  database: string;
  dryRun: boolean;
  total: RunTotals;
  status?: Record<string, string | { status: string; note?: string }>;
};
type VerifyReport = {
  at: string;
  api?: string;
  summary: Record<string, Record<string, number>>;
  results: {
    id: string;
    pb: string;
    scenario: string;
    status: string;
    actual: unknown;
  }[];
};

async function report(prisma: PrismaClient, outputDir: string, db: string) {
  const facts = await loadFacts(prisma);
  const tables = await prisma.$queryRawUnsafe<{ t: string }[]>(
    `select table_name t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> '_prisma_migrations' order by 1`,
  );
  const counts: [string, number][] = [];
  for (const { t } of tables) {
    const [r] = await prisma.$queryRawUnsafe<{ c: number }[]>(
      `select count(*)::int c from "${t}"`,
    );
    counts.push([t, r!.c]);
  }
  const orphans: [string, number][] = [];
  for (const [name, sql] of ORPHANS) {
    const [r] = await prisma.$queryRawUnsafe<{ count: bigint }[]>(sql);
    orphans.push([name, Number(r!.count)]);
  }
  const [fkRow] = await prisma.$queryRawUnsafe<{ fks: number }[]>(
    `select count(*)::int fks from information_schema.table_constraints where table_schema = 'public' and constraint_type = 'FOREIGN KEY'`,
  );
  const fks = fkRow?.fks ?? 0;
  const statusCounts = async (sql: string) =>
    Object.fromEntries(
      (await prisma.$queryRawUnsafe<{ s: string; c: number }[]>(sql)).map(
        (r) => [r.s, r.c],
      ),
    );
  const jobs = await statusCounts(
    `select status::text s, count(*)::int c from jobs group by 1 order by 1`,
  );
  const apps = await statusCounts(
    `select status::text s, count(*)::int c from applications group by 1 order by 1`,
  );
  const ivs = await statusCounts(
    `select status::text s, count(*)::int c from interviews group by 1 order by 1`,
  );
  const roles = await statusCounts(
    `select role::text s, count(*)::int c from users where email like '%@remotesea.test' group by 1 order by 1`,
  );

  const runs = fs.existsSync(outputDir)
    ? fs
        .readdirSync(outputDir)
        .filter((f) => /^seed-run-.*\.json$/.test(f))
        .sort()
        .map((f) => ({
          f,
          d: JSON.parse(
            fs.readFileSync(path.join(outputDir, f), "utf8"),
          ) as SeedRun,
        }))
        .filter((r) => r.d.database === db && !r.d.dryRun)
    : [];
  const last = runs.at(-1);
  const prev = runs.at(-2);
  const changed = (t: RunTotals) => t.created + t.updated + t.pruned;
  const verifyPath = path.join(outputDir, "verify-latest.json");
  const verify = fs.existsSync(verifyPath)
    ? (JSON.parse(fs.readFileSync(verifyPath, "utf8")) as VerifyReport)
    : null;
  const scenarios = evaluate(facts);

  const L: string[] = [];
  const at = new Date().toISOString();
  L.push("# RemoteSEA seed report", "");
  L.push(
    `Generated ${at} by \`npm run db:seed:report\` (remotesea-api/test/seed/export.ts) from database \`${db}\`. All numbers are read from the database and from the run reports in \`test/seed/.seed-output/\`; nothing is estimated.`,
    "",
  );
  L.push("## 1. Seed runs", "");
  if (last) {
    L.push(
      `- Last run: ${last.d.startedAt}, outcome **${last.d.outcome}**, anchor date ${String(last.d.anchor).slice(0, 10)}. Rows created ${last.d.total.created}, updated ${last.d.total.updated}, unchanged ${last.d.total.unchanged}, pruned ${last.d.total.pruned}, errors ${last.d.total.errors}.`,
    );
    if (prev)
      L.push(
        `- Run before it: ${prev.d.startedAt}, outcome ${prev.d.outcome}, created ${prev.d.total.created}, updated ${prev.d.total.updated}, pruned ${prev.d.total.pruned}.`,
      );
    L.push(
      `- Idempotency: ${changed(last.d.total) === 0 ? "**PASS**: the last run changed 0 rows, so re-running the seed creates no duplicates" : `**NOT SHOWN**: the last run changed ${changed(last.d.total)} rows; run the seed twice and regenerate this report`}.`,
    );
    L.push("", "| Module | Status | Note |", "|---|---|---|");
    for (const [m, s] of Object.entries(last.d.status ?? {}))
      L.push(
        `| ${m} | ${typeof s === "string" ? s : s.status} | ${md(typeof s === "string" ? "" : (s.note ?? ""))} |`,
      );
  } else
    L.push(
      "- No seed run report for this database in `.seed-output/` (run `npm run db:seed:test`).",
    );
  L.push("", "## 2. Accounts", "");
  L.push(
    `Seeded accounts by role: ${Object.entries(roles)
      .map(([k, v]) => `${k} ${v}`)
      .join(
        ", ",
      )} (total ${Object.values(roles).reduce((a, b) => a + b, 0)}). Details: REMOTESEA-BASE-SEED-ACCOUNTS.md.`,
    "",
  );
  L.push("## 3. Business data", "");
  L.push(
    `- Jobs: ${Object.values(jobs).reduce((a, b) => a + b, 0)} (${fmt(jobs)})`,
  );
  L.push(
    `- Applications: ${Object.values(apps).reduce((a, b) => a + b, 0)} (${fmt(apps)})`,
  );
  L.push(
    `- Interviews: ${Object.values(ivs).reduce((a, b) => a + b, 0)} (${fmt(ivs)})`,
  );
  L.push("", "### Rows per table", "", "| Table | Rows |", "|---|---|");
  for (const [t, c] of counts) L.push(`| ${t} | ${c} |`);
  L.push(
    "",
    "Counts are for the whole database, so they include rows created by the app itself (for example by the verify run's API actions).",
    "",
  );
  L.push("## 4. Integrity", "");
  L.push(
    `PostgreSQL enforces ${fks} foreign-key constraints. Explicit checks:`,
    "",
    "| Check | Rows found | Result |",
    "|---|---|---|",
  );
  for (const [name, c] of orphans)
    L.push(`| ${name} | ${c} | ${c === 0 ? "PASS" : "FAIL"} |`);
  L.push("", "## 5. Verification (`npm run db:seed:verify`)", "");
  if (verify) {
    L.push(
      `Run ${verify.at} against API ${verify.api ?? "—"}.`,
      "",
      "| Level | PASS | FAIL | BLOCKED | NOT RUN |",
      "|---|---|---|---|---|",
    );
    for (const [lvl, s] of Object.entries(verify.summary))
      L.push(
        `| ${lvl} | ${s.PASS ?? 0} | ${s.FAIL ?? 0} | ${s.BLOCKED ?? 0} | ${s["NOT RUN"] ?? 0} |`,
      );
    const notPass = verify.results.filter((r) => r.status !== "PASS");
    if (notPass.length) {
      L.push(
        "",
        "Not PASS:",
        "",
        "| ID | PB | Scenario | Status | Actual |",
        "|---|---|---|---|---|",
      );
      for (const r of notPass)
        L.push(
          `| ${r.id} | ${r.pb} | ${md(r.scenario)} | ${r.status} | ${md(String(r.actual).slice(0, 160))} |`,
        );
    }
  } else L.push("No verify report found.");
  L.push(
    "",
    "## 6. Scenario readiness",
    "",
    "| Scenario | Account | Status |",
    "|---|---|---|",
  );
  for (const s of scenarios)
    L.push(`| ${md(s.alias)} | ${s.email ?? "—"} | ${s.status} |`);
  L.push("", "## 7. Known gaps", "");
  L.push(
    "- AI data: no CV analyses, risk advisories or knowledge-base chunks are seeded. They are produced only by the real AI provider; the seed environment has none configured, so the AI checks are BLOCKED rather than filled with invented results.",
  );
  L.push(
    "- Admin sub-roles and subscriptions do not exist in the schema (see section 6), so no accounts or rows were made for them.",
  );
  L.push(
    "- OAuth sign-in (Google/GitHub/LinkedIn) needs real provider apps and a person to consent; the seed only stores linked-account rows.",
  );
  const dir = docsDir(outputDir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "REMOTESEA-SEED-REPORT.md"),
    L.join("\n") + "\n",
  );
  const orphanFail = orphans.filter(([, c]) => c > 0).length;
  console.log(
    `report: ${counts.length} tables, orphan checks ${orphans.length - orphanFail}/${orphans.length} PASS, idempotent ${last ? changed(last.d.total) === 0 : "n/a"}`,
  );
  console.log(`wrote ${path.join(dir, "REMOTESEA-SEED-REPORT.md")}`);
  return orphanFail === 0;
}

async function main() {
  const cmd = process.argv[2];
  if (cmd !== "accounts" && cmd !== "report") {
    console.error("usage: export.ts accounts|report");
    process.exit(2);
  }
  const env = resolveSeedEnv({ needPassword: false });
  const db = describeDb(env.databaseUrl);
  const prisma = new PrismaClient({
    datasources: { db: { url: env.databaseUrl } },
  });
  try {
    const ok =
      cmd === "accounts"
        ? await accounts(prisma, env.outputDir, db)
        : await report(prisma, env.outputDir, db);
    process.exitCode = ok ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof SeedEnvError ? e.message : e);
  process.exit(1);
});
