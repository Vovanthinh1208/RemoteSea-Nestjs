import { z } from "zod";

const optionalNonEmptyString = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().min(1).optional(),
);

const optionalHttpUrl = optionalNonEmptyString.refine((value) => {
  if (!value) return true;
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}, "Must be an absolute HTTP(S) URL");

const optionalMailSecure = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
);

const frontendOriginSchema = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash
    );
  }, "FRONTEND_URL must be an origin without a path, query, or fragment");

const envBaseSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().default(4000),

  // Required — the app cannot run without these.
  DATABASE_URL: z.string().url(),
  // Prisma sizes its connection pool from these two URL params; when unset it
  // defaults to num_CPUs × 2 + 1 connections, which silently varies per machine
  // and can exhaust a hosted Postgres's connection budget (e.g. Supabase's
  // session-mode pooler holds one real DB connection per pooled client
  // connection). These knobs make the pool explicit without editing the
  // DATABASE_URL secret itself: when set, PrismaService appends them to the
  // datasource URL as connection_limit / pool_timeout (seconds). Unset = the
  // exact Prisma defaults, same behavior as before these existed.
  DATABASE_CONNECTION_LIMIT: z.coerce.number().int().min(1).optional(),
  DATABASE_POOL_TIMEOUT: z.coerce.number().int().min(0).optional(),
  // Seconds before Postgres cancels a running statement. Unset = no timeout
  // (Prisma/Postgres default), same as today. A lock-contended or runaway
  // query with no timeout holds its pool connection indefinitely — under load
  // that queues every other request behind it just to acquire a connection.
  DATABASE_STATEMENT_TIMEOUT: z.coerce.number().int().min(1).optional(),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  // Stable at-rest key for PB10. Unset uses AUTH_SECRET as a compatibility
  // fallback; production can use a separately managed key for independent
  // rotation and access control.
  TWO_FACTOR_ENCRYPTION_KEY: z.string().min(32).optional(),
  FRONTEND_URL: frontendOriginSchema.default("http://localhost:3000"),
  // Extra origins CORS should also accept, beyond FRONTEND_URL — comma-
  // separated (e.g. "https://remotesea-web.fly.dev,https://preview.example.com").
  // Deliberately separate from FRONTEND_URL, not a list-ified version of it:
  // FRONTEND_URL is also the single canonical redirect target for OAuth
  // callbacks (auth.controller.ts), billing return URLs (billing.service.ts),
  // and email links (email.service.ts) — those need exactly one URL, not a
  // set, so overloading it to accept a list would break all three. This
  // exists for running a second frontend deployment (a parallel host
  // migration, a preview environment) that only needs API access, not to be
  // the OAuth/email/billing target. Unset = CORS behavior unchanged from
  // before this existed (FRONTEND_URL only).
  ADDITIONAL_CORS_ORIGINS: z.string().optional(),
  // 7d, not the previous 30d default — there's no refresh-token rotation yet
  // (the access token itself is the only credential, stored in localStorage
  // under "remember me"), so its lifetime is directly the window an XSS
  // token theft stays valid for. Short enough to meaningfully shrink that
  // window, long enough that most users won't hit a forced re-login weekly.
  JWT_EXPIRES_IN: z.string().default("7d"),
  // Number of reverse-proxy hops in front of this app (load balancer, CDN, etc.) —
  // passed to Express's `trust proxy` setting so req.ip resolves to the real client
  // IP instead of the last proxy's, which the per-IP rate limiter depends on. Trusting
  // more hops than actually exist lets a client spoof X-Forwarded-For and bypass
  // rate limiting entirely, so this must match the real deployment topology, not be
  // set generously "to be safe." Defaults to 1 (a single load balancer/reverse proxy),
  // the common case for this kind of deployment (Railway/Render/Fly.io/a single nginx).
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),

  // Optional integrations — features degrade gracefully when unset.
  AUTH_GOOGLE_ID: optionalNonEmptyString,
  AUTH_GOOGLE_SECRET: optionalNonEmptyString,
  AUTH_GOOGLE_CALLBACK_URL: optionalHttpUrl,
  AUTH_GITHUB_ID: optionalNonEmptyString,
  AUTH_GITHUB_SECRET: optionalNonEmptyString,
  AUTH_GITHUB_CALLBACK_URL: optionalHttpUrl,
  AUTH_LINKEDIN_ID: optionalNonEmptyString,
  AUTH_LINKEDIN_SECRET: optionalNonEmptyString,
  AUTH_LINKEDIN_CALLBACK_URL: optionalHttpUrl,
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  MAIL_HOST: optionalNonEmptyString,
  MAIL_PORT: z.preprocess(
    (value) => (value === "" || value === undefined ? "587" : value),
    z.coerce.number().int().min(1).max(65535).default(587),
  ),
  MAIL_SECURE: optionalMailSecure,
  MAIL_USER: optionalNonEmptyString,
  MAIL_PASSWORD: optionalNonEmptyString,
  MAIL_FROM: optionalNonEmptyString,
  CRON_SECRET: z.string().optional(),
  // PB44 AC2.1: comma-separated keywords that keep a paid job out of
  // auto-approval (it goes to PENDING_REVIEW instead). Unset = the default
  // list in job-verification.util.ts; empty = check disabled.
  JOB_BANNED_KEYWORDS: z.string().optional(),
  // Unset means no error tracking, not a boot failure — same convention as
  // every other optional integration here. See main.ts's Sentry.init call.
  SENTRY_DSN: z.string().optional(),
  // Tags every Sentry event with a release so a regression can be pinned to
  // the deploy that introduced it, not just "sometime in production."
  // Deliberately a free-form string set by the deploy pipeline (e.g. a git
  // SHA), not derived from package.json here — a build-time value, not a
  // path this app should be reading its own package.json to reconstruct at
  // runtime. Unset means events go up without a release tag, same
  // graceful-degradation convention as every other optional field here.
  RELEASE_VERSION: z.string().optional(),
  // Gates GET /metrics the same way CRON_SECRET gates the cron endpoints —
  // unset means the route always 401s (fail closed), not "open to anyone".
  METRICS_SECRET: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  CDN_URL: z.string().optional(),
  // AI features (CV analysis, etc.) — unset API keys mean the feature 503s
  // rather than the app failing to boot, same convention as every other
  // optional integration above. AI_PROVIDER picks which one AiService
  // delegates to (see ai.service.ts); only that provider's key needs to
  // actually be set for AI features to work — the other can stay empty.
  AI_PROVIDER: z.enum(["ANTHROPIC", "GEMINI"]).default("ANTHROPIC"),
  ANTHROPIC_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  // Gemini model id (see GeminiProvider). Configurable so a retired model or an
  // exhausted per-model quota is an env change, not a deploy. Must be a 3.x
  // model that accepts thinkingLevel MINIMAL.
  // An empty value (as in .env.example) means "use the default".
  GEMINI_MODEL: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z
      .string()
      .trim()
      .regex(/^gemini-[a-z0-9.-]+$/, "GEMINI_MODEL must be a Gemini model id")
      .default("gemini-3.6-flash"),
  ),

  // remotesea-ai (separate FastAPI/Python service — the AI Orchestrator,
  // RAG, and Qwen inference live there, not here) — unset means
  // AiOrchestratorService reports the integration as not configured rather
  // than the app failing to boot, same convention as the AI keys above.
  // AI_SERVICE_SECRET must be the exact same value configured on
  // remotesea-ai's side: it's both the legacy bearer secret for its
  // pre-orchestrator endpoints and the HS256 signing key this service uses
  // to mint short-lived per-request orchestrator context tokens (see
  // AiOrchestratorService.mintContextToken).
  AI_SERVICE_URL: z.string().url().default("http://localhost:8000"),
  AI_SERVICE_SECRET: z.string().optional(),
});

const envSchema = envBaseSchema.superRefine((config, context) => {
  if (config.NODE_ENV === "production") {
    const frontendUrl = new URL(config.FRONTEND_URL);
    const isLoopback =
      frontendUrl.hostname === "localhost" ||
      frontendUrl.hostname.endsWith(".localhost") ||
      frontendUrl.hostname === "127.0.0.1" ||
      frontendUrl.hostname === "0.0.0.0" ||
      frontendUrl.hostname === "[::1]";

    if (frontendUrl.protocol !== "https:" || isLoopback) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["FRONTEND_URL"],
        message:
          "Production requires FRONTEND_URL to be set to a public HTTPS frontend origin",
      });
    }
  }

  if (Boolean(config.MAIL_USER) !== Boolean(config.MAIL_PASSWORD)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: [config.MAIL_USER ? "MAIL_PASSWORD" : "MAIL_USER"],
      message: "MAIL_USER and MAIL_PASSWORD must be configured together",
    });
  }

  if (!config.MAIL_HOST && (config.MAIL_USER || config.MAIL_PASSWORD)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["MAIL_HOST"],
      message: "MAIL_HOST is required when SMTP credentials are configured",
    });
  }

  if (
    config.MAIL_HOST &&
    config.MAIL_PORT === 587 &&
    config.MAIL_SECURE === true
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["MAIL_SECURE"],
      message: "Port 587 must use STARTTLS (MAIL_SECURE=false)",
    });
  }
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.flatten().fieldErrors;
    throw new Error(
      `Invalid environment variables:\n${JSON.stringify(issues, null, 2)}`,
    );
  }
  return parsed.data;
}
