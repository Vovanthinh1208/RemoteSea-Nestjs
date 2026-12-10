// Seed modules that go through running services instead of the database:
//   fixtures — real CV PDFs PUT to the S3-compatible store behind CDN_URL
//   api      — real API calls: enable 2FA, admin moderation actions (audit log)
//   ai       — knowledge documents through the AI service's real RAG pipeline
// Each reports PASS / BLOCKED / FAIL honestly; none fakes a result.
import * as fs from "node:fs";
import * as path from "node:path";
import { generate as generateTotp } from "otplib";
import { emailOf, userId } from "../data/accounts";
import { jobId } from "../data/jobs";
import { qaId } from "../lib/ids";
import type { SeedEnv } from "../lib/env";
import type { SeedContext } from "../lib/sync";
import { buildCvFixtures, invalidFixtures } from "../fixtures/cv";

// ─── fixtures ─────────────────────────────────────────────────────────────
export async function seedFixtures(
  ctx: SeedContext,
  env: SeedEnv,
): Promise<void> {
  const cvs = await buildCvFixtures();
  const outDir = path.join(env.outputDir, "fixtures");
  if (!ctx.dryRun) {
    fs.mkdirSync(path.join(outDir, "cv"), { recursive: true });
    for (const { fixture, bytes } of cvs)
      fs.writeFileSync(path.join(outDir, "cv", fixture.file), bytes);
    for (const f of invalidFixtures())
      fs.writeFileSync(path.join(outDir, "cv", f.file), f.bytes);
    // Oversize file (10 MiB + 1 byte) generated on demand, never committed.
    fs.writeFileSync(
      path.join(outDir, "cv", "invalid-oversize.pdf"),
      Buffer.concat([
        Buffer.from("%PDF-1.4\n"),
        Buffer.alloc(10 * 1024 * 1024 + 1 - 9, 0x20),
      ]),
    );
  }
  const stats = ctx.bucket("cvFixture(upload)");
  if (!env.s3PutBase || !env.cdnUrl) {
    ctx.setStatus(
      "fixtures",
      "BLOCKED",
      "SEED_S3_PUT_BASE / SEED_CDN_URL not set: CV files generated locally but not uploaded; resumeUrl stays null.",
    );
    return;
  }
  let failed = 0;
  for (const { fixture, bytes } of cvs) {
    const key = `uploads/resume/${userId(fixture.account)}/${fixture.file}`;
    const getUrl = `${env.cdnUrl}/${key}`;
    if (ctx.dryRun) {
      stats.unchanged += 1;
      continue;
    }
    const head = await fetch(getUrl, { method: "HEAD" }).catch(() => null);
    if (
      head?.ok &&
      Number(head.headers.get("content-length")) === bytes.length
    ) {
      stats.unchanged += 1;
      continue;
    }
    const res = await fetch(`${env.s3PutBase}/${key}`, {
      method: "PUT",
      body: new Uint8Array(bytes),
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(bytes.length),
      },
    }).catch(
      (e: Error) =>
        ({ ok: false, status: 0, statusText: e.message }) as Response,
    );
    if (res.ok) stats.created += 1;
    else {
      stats.errors += 1;
      failed += 1;
      ctx.note(`CV upload failed for ${fixture.file}: HTTP ${res.status}`);
    }
  }
  if (ctx.dryRun)
    return ctx.setStatus(
      "fixtures",
      "NOT RUN",
      `planned only (dry-run): ${cvs.length} CV PDFs`,
    );
  ctx.setStatus(
    "fixtures",
    failed ? "PARTIAL" : "PASS",
    `${cvs.length} CV PDFs (${failed} failed), 5 invalid fixtures in .seed-output/fixtures/cv`,
  );
}

// ─── api ──────────────────────────────────────────────────────────────────
interface Api {
  call: (
    method: string,
    p: string,
    body?: unknown,
    token?: string,
  ) => Promise<{ status: number; json: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any
}
export function apiClient(base: string): Api {
  return {
    async call(method, p, body, token) {
      const res = await fetch(`${base}${p}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = text;
      }
      return { status: res.status, json };
    },
  };
}

export async function login(
  api: Api,
  email: string,
  password: string,
): Promise<{
  status: number;
  token?: string;
  twoFactor?: boolean;
  json: unknown;
}> {
  const r = await api.call("POST", "/auth/login", { email, password });
  return {
    status: r.status,
    token: r.json?.accessToken,
    twoFactor: !!r.json?.twoFactorRequired,
    json: r.json,
  };
}

export async function seedApiActions(
  ctx: SeedContext,
  env: SeedEnv,
): Promise<void> {
  if (!env.apiUrl) {
    ctx.setStatus(
      "api",
      "BLOCKED",
      "SEED_API_URL not set: 2FA account and admin audit-log actions not created.",
    );
    return;
  }
  if (ctx.dryRun) {
    ctx.setStatus("api", "NOT RUN", "dry-run: API actions are not simulated.");
    return;
  }
  const api = apiClient(env.apiUrl);
  const db = ctx.db;
  const done: string[] = [];
  const problems: string[] = [];
  const secretsFile = path.join(env.outputDir, "2fa-secrets.json");

  // 1. 2FA via the real setup/verify endpoints (PB10).
  const twoFaUser = await db.user.findUnique({
    where: { id: userId("T_2FA_01") },
  });
  const stats2fa = ctx.bucket("api:2fa");
  if (twoFaUser?.twoFactorEnabled && fs.existsSync(secretsFile)) {
    stats2fa.unchanged += 1;
  } else {
    if (twoFaUser?.twoFactorEnabled) {
      // Secret lost locally: reset through the DB so the account stays usable, then re-enable via the API.
      await db.user.update({
        where: { id: twoFaUser.id },
        data: {
          twoFactorEnabled: false,
          twoFactorSecret: null,
          twoFactorBackupCodes: [],
        },
      });
    }
    const l = await login(api, emailOf("T_2FA_01"), env.password!);
    const setup = await api.call("POST", "/auth/2fa/setup", undefined, l.token);
    const secret: string | undefined = setup.json?.secret;
    if (!l.token || !secret)
      problems.push(
        `2FA setup failed: login ${l.status}, setup ${setup.status}`,
      );
    else {
      const token = await generateTotp({ secret });
      const verify = await api.call(
        "POST",
        "/auth/2fa/verify",
        { token },
        l.token,
      );
      if (verify.status >= 300)
        problems.push(`2FA verify failed: HTTP ${verify.status}`);
      else {
        fs.mkdirSync(env.outputDir, { recursive: true });
        fs.writeFileSync(
          secretsFile,
          JSON.stringify(
            {
              [emailOf("T_2FA_01")]: {
                totpSecret: secret,
                backupCodes: verify.json?.backupCodes ?? null,
              },
            },
            null,
            2,
          ),
          { mode: 0o600 },
        );
        stats2fa.created += 1;
        done.push("2FA enabled for talent.2fa.01");
      }
    }
  }

  // 2. Admin actions that write real admin_audit_log rows (PB83–PB93). Guarded
  //    by the audit log itself so re-runs never add duplicate entries.
  const admin = await login(api, emailOf("ADMIN_01"), env.password!);
  if (!admin.token) {
    problems.push(`admin login failed: HTTP ${admin.status}`);
  } else {
    const audit = ctx.bucket("api:adminAudit");
    // Guard each action by the target's current state, so a re-run is a no-op and a
    // reset (targets re-created) applies it again. Ban/unban leaves no state, so it is
    // guarded by the append-only audit log itself.
    const act = async (
      label: string,
      shouldRun: () => Promise<boolean>,
      method: string,
      p: string,
      body: unknown,
    ) => {
      if (!(await shouldRun())) {
        audit.unchanged += 1;
        return;
      }
      const r = await api.call(method, p, body, admin.token);
      if (r.status >= 300) {
        audit.errors += 1;
        problems.push(
          `${label}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`,
        );
      } else {
        audit.created += 1;
        done.push(label);
      }
    };
    const noAudit = (action: string, targetId: string) => () =>
      db.adminAuditLog
        .count({ where: { action: action as never, targetId } })
        .then((n) => n === 0);
    const jobPending = (id: string) => () =>
      db.job
        .findUnique({ where: { id } })
        .then((j) => j?.status === "PENDING_REVIEW");
    const target = userId("T_AUDIT_01");
    await act(
      "ban talent.audit-target.01",
      noAudit("USER_BANNED", target),
      "PATCH",
      `/admin/users/${target}`,
      { action: "ban", reason: "QA seed: audit-log evidence (ban)." },
    );
    await act(
      "unban talent.audit-target.01",
      noAudit("USER_UNBANNED", target),
      "PATCH",
      `/admin/users/${target}`,
      { action: "unban", reason: "QA seed: audit-log evidence (unban)." },
    );
    await act(
      "approve job A11",
      jobPending(jobId("A11")),
      "PATCH",
      `/admin/jobs/${jobId("A11")}`,
      { action: "approve" },
    );
    await act(
      "reject job A15",
      jobPending(jobId("A15")),
      "PATCH",
      `/admin/jobs/${jobId("A15")}`,
      {
        action: "reject",
        note: "Requires a deposit from applicants (illegal fee).",
      },
    );
    const r5 = qaId("report:r5");
    await act(
      "resolve report r5 (closes job A17)",
      () =>
        db.jobReport
          .findUnique({ where: { id: r5 } })
          .then((r) => r?.status === "OPEN"),
      "PATCH",
      `/admin/reports/${r5}`,
      { action: "resolve", reason: "Duplicate confirmed; posting closed." },
    );
  }
  ctx.setStatus(
    "api",
    problems.length ? (done.length ? "PARTIAL" : "FAIL") : "PASS",
    [...done, ...problems.map((p) => `ERROR ${p}`)].join("; ") ||
      "all API actions already applied",
  );
}

// ─── ai ───────────────────────────────────────────────────────────────────
export async function seedAi(ctx: SeedContext, env: SeedEnv): Promise<void> {
  const dir = path.resolve(__dirname, "../fixtures/ai/knowledge");
  const docs = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort();
  if (!env.aiServiceUrl || !env.aiServiceSecret) {
    ctx.setStatus(
      "ai",
      "BLOCKED",
      `SEED_AI_SERVICE_URL / SEED_AI_SERVICE_SECRET not set. ${docs.length} knowledge docs + question set are ready in fixtures/ai but were not ingested (no non-production LLM, embedding provider or Qdrant available).`,
    );
    return;
  }
  if (ctx.dryRun) {
    ctx.setStatus(
      "ai",
      "NOT RUN",
      `dry-run: would ingest ${docs.length} documents.`,
    );
    return;
  }
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${env.aiServiceSecret}`,
  };
  const list = await fetch(`${env.aiServiceUrl}/v1/rag/documents`, { headers })
    .then((r) =>
      r.ok ? r.json() : Promise.reject(new Error(`list HTTP ${r.status}`)),
    )
    .catch((e: Error) => e);
  if (list instanceof Error) {
    ctx.setStatus("ai", "BLOCKED", `AI service unreachable: ${list.message}`);
    return;
  }
  const existing = new Set(
    (list as { title: string; source: string }[]).map(
      (d) => `${d.source}|${d.title}`,
    ),
  );
  const stats = ctx.bucket("ai:ragDocument");
  let failed = 0;
  for (const file of docs) {
    const content = fs.readFileSync(path.join(dir, file), "utf8");
    const title = content.split("\n")[0]!.replace(/^#\s*/, "").trim();
    const source = `qa-seed/${file}`;
    if (existing.has(`${source}|${title}`)) {
      stats.unchanged += 1;
      continue;
    }
    const r = await fetch(`${env.aiServiceUrl}/v1/rag/documents`, {
      method: "POST",
      headers,
      body: JSON.stringify({ title, source, content }),
    });
    if (r.ok) stats.created += 1;
    else {
      stats.errors += 1;
      failed += 1;
      ctx.note(
        `RAG ingest ${file}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`,
      );
    }
  }
  ctx.setStatus(
    "ai",
    failed ? "FAIL" : "PASS",
    `${docs.length} documents through POST /v1/rag/documents (${failed} failed). Verify retrieval with verify.ts.`,
  );
}
