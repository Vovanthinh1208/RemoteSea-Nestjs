#!/usr/bin/env ts-node
// RemoteSEA QA test-data seed. See ./README.md.
//
//   npm run seed:qa -- --dry-run
//   npm run seed:qa -- --module accounts,jobs
//   npm run seed:qa                       (all modules)
//   npm run seed:qa -- --reset --confirm=<database name>
import * as fs from "node:fs";
import * as path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  describeDb,
  resolveSeedEnv,
  SeedEnvError,
  type SeedEnv,
} from "./lib/env";
import { SeedContext } from "./lib/sync";
import { validateCatalog } from "./lib/validate";
import { ANCHOR } from "./lib/time";
import {
  seedAccounts,
  seedApplications,
  seedCompanyDetails,
  seedEngagement,
  seedInterviews,
  seedJobs,
  seedTalentDetails,
  seedTaxonomy,
  type Refs,
} from "./modules/db";
import { seedAi, seedApiActions, seedFixtures } from "./modules/external";
import { buildVerificationPdf } from "./fixtures/cv";
import { cleanupNamespace } from "./cleanup";

const DB_MODULES = [
  "taxonomy",
  "accounts",
  "talents",
  "companies",
  "jobs",
  "applications",
  "interviews",
  "engagement",
] as const;
const EXTERNAL_MODULES = ["fixtures", "api", "ai"] as const;
type ModuleName =
  (typeof DB_MODULES)[number] | (typeof EXTERNAL_MODULES)[number];

const DEPENDS: Record<ModuleName, ModuleName[]> = {
  taxonomy: [],
  accounts: [],
  fixtures: [],
  ai: [],
  talents: ["taxonomy", "accounts"],
  companies: ["accounts"],
  jobs: ["taxonomy", "accounts"],
  applications: ["accounts", "jobs"],
  interviews: ["applications"],
  engagement: ["applications", "taxonomy"],
  api: ["accounts", "jobs", "engagement"],
};

function parseArgs(argv: string[]) {
  const get = (name: string) =>
    argv
      .find((a) => a.startsWith(`--${name}=`))
      ?.split("=")
      .slice(1)
      .join("=");
  const moduleArg =
    get("module") ??
    (argv.includes("--module")
      ? argv[argv.indexOf("--module") + 1]
      : undefined);
  return {
    dryRun: argv.includes("--dry-run"),
    reset: argv.includes("--reset"),
    confirm: get("confirm"),
    modules: moduleArg ? moduleArg.split(",").map((m) => m.trim()) : null,
    skipValidate: argv.includes("--skip-validate"),
  };
}

function closure(requested: string[]): ModuleName[] {
  const all = [...DB_MODULES, ...EXTERNAL_MODULES] as string[];
  for (const m of requested)
    if (!all.includes(m))
      throw new SeedEnvError(`Unknown module "${m}". Known: ${all.join(", ")}`);
  const out = new Set<ModuleName>();
  const visit = (m: ModuleName) => {
    for (const d of DEPENDS[m]) visit(d);
    out.add(m);
  };
  requested.forEach((m) => visit(m as ModuleName));
  return all.filter((m) => out.has(m as ModuleName)) as ModuleName[];
}

export async function assertMigrated(prisma: PrismaClient): Promise<string> {
  const dir = path.resolve(__dirname, "../../prisma/migrations");
  const expected = fs
    .readdirSync(dir)
    .filter((d) => /^\d{14}_/.test(d))
    .sort()
    .pop()!;
  const rows = await prisma
    .$queryRawUnsafe<{ migration_name: string }[]>(
      `SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name DESC LIMIT 1`,
    )
    .catch(() => []);
  if (rows[0]?.migration_name !== expected) {
    throw new SeedEnvError(
      `Database is not migrated to ${expected} (found ${rows[0]?.migration_name ?? "none"}). Run prisma migrate deploy against it first.`,
    );
  }
  return expected;
}

async function runDbModules(
  ctx: SeedContext,
  env: SeedEnv,
  modules: ModuleName[],
): Promise<void> {
  const has = (m: ModuleName) => modules.includes(m);
  const refs: Refs = await seedTaxonomy(ctx); // cheap; also resolves ids for every other module
  if (has("accounts")) await seedAccounts(ctx, env);
  if (has("talents")) await seedTalentDetails(ctx, refs);
  if (has("companies"))
    await seedCompanyDetails(ctx, await buildVerificationPdf());
  if (has("jobs")) await seedJobs(ctx, refs);
  if (has("applications")) await seedApplications(ctx, env);
  if (has("interviews")) await seedInterviews(ctx);
  if (has("engagement")) await seedEngagement(ctx, refs);
}

function printSummary(
  ctx: SeedContext,
  env: SeedEnv,
  modules: ModuleName[],
  startedAt: Date,
  outcome: string,
): string {
  const rows = [...ctx.stats.entries()].sort(([a], [b]) => a.localeCompare(b));
  const total = { created: 0, updated: 0, unchanged: 0, pruned: 0, errors: 0 };
  const lines = [
    `\nRemoteSEA QA seed — ${ctx.dryRun ? "DRY RUN (nothing written)" : "APPLIED"} — ${outcome}`,
    `database: ${describeDb(env.databaseUrl)}   anchor: ${ANCHOR.toISOString().slice(0, 10)}   modules: ${modules.join(", ")}`,
    "",
  ];
  lines.push(
    `${"model".padEnd(30)}${"created".padStart(9)}${"updated".padStart(9)}${"unchanged".padStart(11)}${"pruned".padStart(8)}${"errors".padStart(8)}`,
  );
  for (const [model, s] of rows) {
    lines.push(
      `${model.padEnd(30)}${String(s.created).padStart(9)}${String(s.updated).padStart(9)}${String(s.unchanged).padStart(11)}${String(s.pruned).padStart(8)}${String(s.errors).padStart(8)}`,
    );
    for (const k of Object.keys(total) as (keyof typeof total)[])
      total[k] += s[k];
  }
  lines.push(
    `${"TOTAL".padEnd(30)}${String(total.created).padStart(9)}${String(total.updated).padStart(9)}${String(total.unchanged).padStart(11)}${String(total.pruned).padStart(8)}${String(total.errors).padStart(8)}`,
  );
  if (ctx.status.size) {
    lines.push("", "module status:");
    for (const [m, s] of ctx.status)
      lines.push(`  ${m.padEnd(10)} ${s.status.padEnd(8)} ${s.detail}`);
  }
  if (ctx.notes.length)
    lines.push("", "notes:", ...ctx.notes.map((n) => `  - ${n}`));
  lines.push(
    `\nduration: ${((Date.now() - startedAt.getTime()) / 1000).toFixed(1)}s`,
  );
  const text = lines.join("\n");
  console.log(text);
  fs.mkdirSync(env.outputDir, { recursive: true });
  const stamp = startedAt.toISOString().replace(/[:.]/g, "-");
  fs.writeFileSync(
    path.join(
      env.outputDir,
      `seed-${ctx.dryRun ? "dryrun" : "run"}-${stamp}.json`,
    ),
    JSON.stringify(
      {
        startedAt,
        dryRun: ctx.dryRun,
        outcome,
        database: describeDb(env.databaseUrl),
        anchor: ANCHOR,
        modules,
        stats: Object.fromEntries(ctx.stats),
        total,
        status: Object.fromEntries(ctx.status),
        notes: ctx.notes,
      },
      null,
      2,
    ),
  );
  return text;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const modules = closure(args.modules ?? [...DB_MODULES, ...EXTERNAL_MODULES]);
  const env = resolveSeedEnv({
    needPassword: modules.includes("accounts") || modules.includes("api"),
  });
  console.log(
    `Target database: ${describeDb(env.databaseUrl)} (local test DB check passed)`,
  );

  if (!args.skipValidate) {
    const v = validateCatalog();
    console.log(
      `Catalog validation against the app's DTO schemas: ${v.checked} checks, ${v.errors.length} errors`,
    );
    if (v.errors.length) {
      v.errors.forEach((e) => console.error(`  ✗ ${e}`));
      process.exitCode = 1;
      return;
    }
  }

  const prisma = new PrismaClient({
    datasources: { db: { url: env.databaseUrl } },
  });
  const startedAt = new Date();
  try {
    const migration = await assertMigrated(prisma);
    console.log(`Schema at ${migration}`);

    if (args.reset) {
      if (args.dryRun)
        throw new SeedEnvError(
          "--reset cannot be combined with --dry-run (use cleanup.ts --dry-run to preview).",
        );
      if (args.confirm !== env.dbName)
        throw new SeedEnvError(
          `--reset deletes all test-namespace data. Re-run with --confirm=${env.dbName} to proceed.`,
        );
      const removed = await cleanupNamespace(prisma, env, false);
      console.log(`Reset: removed namespace data ${JSON.stringify(removed)}`);
    }

    const ctx = new SeedContext(prisma, args.dryRun);
    if (modules.includes("fixtures")) await seedFixtures(ctx, env);
    const dbModules = modules.filter((m) =>
      (DB_MODULES as readonly string[]).includes(m),
    );
    if (dbModules.length) {
      if (args.dryRun) await runDbModules(ctx, env, modules);
      else {
        await prisma.$transaction(
          async (tx) => {
            ctx.db = tx;
            await runDbModules(ctx, env, modules);
          },
          { timeout: 10 * 60 * 1000, maxWait: 30_000 },
        );
        ctx.db = prisma;
      }
      for (const m of dbModules)
        ctx.setStatus(
          m,
          args.dryRun ? "NOT RUN" : "PASS",
          args.dryRun
            ? "planned only (dry-run)"
            : "committed in one transaction",
        );
    }
    if (modules.includes("api")) await seedApiActions(ctx, env);
    if (modules.includes("ai")) await seedAi(ctx, env);
    printSummary(ctx, env, modules, startedAt, "OK");
  } catch (error) {
    console.error(
      `\nSEED FAILED — the database transaction was rolled back, nothing from the DB modules was kept.\n${(error as Error).message}`,
    );
    process.exitCode = 1;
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
