#!/usr/bin/env ts-node
// Removes every row in the QA test namespace, and nothing else:
//   users with an @remotesea.test email (cascades to profiles, applications,
//   messages, notifications...) and the jobs of their companies (jobs are
//   ON DELETE RESTRICT, so they go first).
// Kept on purpose: taxonomy (shared), admin_audit_log (append-only by DB
// trigger), and rows of any other user. Optional: RAG documents whose source
// starts with qa-seed/ and uploaded CV files, when those services are configured.
//
//   npm run seed:qa:cleanup -- --dry-run
//   npm run seed:qa:cleanup -- --confirm=<database name>
import { PrismaClient } from "@prisma/client";
import {
  describeDb,
  resolveSeedEnv,
  SeedEnvError,
  type SeedEnv,
} from "./lib/env";
import { TEST_EMAIL_DOMAIN } from "./lib/ids";
import { TALENTS, userId } from "./data/accounts";
import { buildCvFixtures } from "./fixtures/cv";

export async function cleanupNamespace(
  prisma: PrismaClient,
  env: SeedEnv,
  dryRun: boolean,
): Promise<Record<string, number>> {
  const users = await prisma.user.findMany({
    where: { email: { endsWith: `@${TEST_EMAIL_DOMAIN}` } },
    select: { id: true },
  });
  const userIds = users.map((u) => u.id);
  const employers = await prisma.employerProfile.findMany({
    where: { userId: { in: userIds } },
    select: { id: true },
  });
  const employerIds = employers.map((e) => e.id);
  const counts: Record<string, number> = {
    users: userIds.length,
    companies: employerIds.length,
    jobs: await prisma.job.count({
      where: { employerId: { in: employerIds } },
    }),
    applications: await prisma.application.count({
      where: {
        OR: [
          { talent: { userId: { in: userIds } } },
          { job: { employerId: { in: employerIds } } },
        ],
      },
    }),
    teamInvitations: await prisma.teamInvitation.count({
      where: {
        email: { endsWith: `@${TEST_EMAIL_DOMAIN}` },
        employerId: { notIn: employerIds },
      },
    }),
    auditLogRowsKept: await prisma.adminAuditLog.count({
      where: {
        OR: [{ adminId: { in: userIds } }, { targetId: { in: userIds } }],
      },
    }),
  };
  if (dryRun) return counts;

  await prisma.$transaction(
    async (tx) => {
      await tx.job.deleteMany({ where: { employerId: { in: employerIds } } });
      // Invitations sent to test emails by companies outside the namespace.
      await tx.teamInvitation.deleteMany({
        where: { email: { endsWith: `@${TEST_EMAIL_DOMAIN}` } },
      });
      await tx.user.deleteMany({ where: { id: { in: userIds } } });
    },
    { timeout: 120_000 },
  );

  if (env.aiServiceUrl && env.aiServiceSecret) {
    const headers = { Authorization: `Bearer ${env.aiServiceSecret}` };
    const docs = await fetch(`${env.aiServiceUrl}/v1/rag/documents`, {
      headers,
    })
      .then((r) =>
        r.ok ? (r.json() as Promise<{ id: string; source: string }[]>) : [],
      )
      .catch(() => []);
    let n = 0;
    for (const d of docs.filter((x) => x.source.startsWith("qa-seed/"))) {
      const r = await fetch(`${env.aiServiceUrl}/v1/rag/documents/${d.id}`, {
        method: "DELETE",
        headers,
      }).catch(() => null);
      if (r?.ok) n += 1;
    }
    counts.ragDocuments = n;
  }
  if (env.s3PutBase) {
    let n = 0;
    for (const { fixture } of await buildCvFixtures()) {
      const r = await fetch(
        `${env.s3PutBase}/uploads/resume/${userId(fixture.account)}/${fixture.file}`,
        { method: "DELETE" },
      ).catch(() => null);
      if (r?.ok) n += 1;
    }
    counts.cvFiles = n;
  }
  void TALENTS;
  return counts;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes("--dry-run");
  const confirm = argv.find((a) => a.startsWith("--confirm="))?.split("=")[1];
  const env = resolveSeedEnv({ needPassword: false });
  if (!dryRun && confirm !== env.dbName)
    throw new SeedEnvError(
      `Cleanup deletes all ${TEST_EMAIL_DOMAIN} data in ${describeDb(env.databaseUrl)}. Re-run with --confirm=${env.dbName} (or --dry-run).`,
    );
  const prisma = new PrismaClient({
    datasources: { db: { url: env.databaseUrl } },
  });
  try {
    const counts = await cleanupNamespace(prisma, env, dryRun);
    console.log(
      `${dryRun ? "Would remove" : "Removed"} from ${describeDb(env.databaseUrl)}:`,
      counts,
    );
    console.log(
      "Kept: taxonomy, admin_audit_log (append-only), all non-test users.",
    );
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
