// Environment guard for the QA seed. Every entrypoint (seed, verify, cleanup)
// calls resolveSeedEnv() before touching any database or service.
//
// Why this is strict: remotesea-api/.env points at the live Supabase
// database, and the generated Prisma client loads that file into
// process.env on import. The seed therefore never uses DATABASE_URL
// implicitly: it needs SEED_DATABASE_URL, checks that it is a local, test-named
// database, and passes it to PrismaClient explicitly.
import * as fs from "node:fs";
import * as path from "node:path";

export interface SeedEnv {
  databaseUrl: string;
  dbHost: string;
  dbName: string;
  /** Shared password for every seeded account. Never logged. */
  password: string | undefined;
  apiUrl: string | undefined;
  /** S3-compatible PUT endpoint (path-style, bucket included) for CV fixtures. */
  s3PutBase: string | undefined;
  /** Must equal the API's CDN_URL so resume URLs pass isOwnedUploadUrl. */
  cdnUrl: string | undefined;
  aiServiceUrl: string | undefined;
  aiServiceSecret: string | undefined;
  outputDir: string;
}

const LOCAL_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
  "postgres",
]);
const FORBIDDEN_HOST_PATTERNS = [
  /supabase\.(co|com)$/i,
  /pooler\./i,
  /\.fly\.dev$/i,
  /rds\.amazonaws\.com$/i,
];
const TEST_DB_NAME = /(qa|test|seed|e2e|local|dev)/i;

export class SeedEnvError extends Error {}

function readLiveDatabaseHost(): string | null {
  // Only the host is compared, so the credentials never leave this function.
  const envFile = path.resolve(__dirname, "../../../.env");
  if (!fs.existsSync(envFile)) return null;
  const line = fs
    .readFileSync(envFile, "utf8")
    .split("\n")
    .find((l) => l.startsWith("DATABASE_URL="));
  if (!line) return null;
  try {
    const u = new URL(
      line.slice("DATABASE_URL=".length).trim().replace(/^"|"$/g, ""),
    );
    return `${u.hostname}:${u.port}${u.pathname}`;
  } catch {
    return null;
  }
}

export function describeDb(url: string): string {
  const u = new URL(url);
  return `${u.hostname}:${u.port || "5432"}${u.pathname}`;
}

export function resolveSeedEnv(opts: { needPassword: boolean }): SeedEnv {
  if (process.env.NODE_ENV === "production") {
    throw new SeedEnvError("Refusing to run with NODE_ENV=production.");
  }
  const databaseUrl = process.env.SEED_DATABASE_URL;
  if (!databaseUrl) {
    throw new SeedEnvError(
      "SEED_DATABASE_URL is required (a local test database). DATABASE_URL is never used implicitly.",
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new SeedEnvError("SEED_DATABASE_URL is not a valid URL.");
  }
  const host = parsed.hostname;
  const dbName = parsed.pathname.replace(/^\//, "");
  if (FORBIDDEN_HOST_PATTERNS.some((re) => re.test(host))) {
    throw new SeedEnvError(`Refusing to seed a hosted database (${host}).`);
  }
  const allowedRemote = process.env.SEED_ALLOW_REMOTE_HOST;
  if (!LOCAL_HOSTS.has(host) && allowedRemote !== host) {
    throw new SeedEnvError(
      `Database host ${host} is not local. Set SEED_ALLOW_REMOTE_HOST=${host} only for a dedicated test server.`,
    );
  }
  if (!TEST_DB_NAME.test(dbName)) {
    throw new SeedEnvError(
      `Database name "${dbName}" does not look like a test database (must contain qa/test/seed/e2e/local/dev).`,
    );
  }
  const live = readLiveDatabaseHost();
  if (live && live === `${parsed.hostname}:${parsed.port}${parsed.pathname}`) {
    throw new SeedEnvError(
      "SEED_DATABASE_URL matches remotesea-api/.env DATABASE_URL. Refusing.",
    );
  }

  const password = process.env.SEED_TEST_PASSWORD;
  if (opts.needPassword) {
    if (!password)
      throw new SeedEnvError(
        "SEED_TEST_PASSWORD is required to seed accounts.",
      );
    if (password.length < 12 || password.length > 200) {
      throw new SeedEnvError("SEED_TEST_PASSWORD must be 12–200 characters.");
    }
  }

  return {
    databaseUrl,
    dbHost: host,
    dbName,
    password,
    apiUrl: process.env.SEED_API_URL?.replace(/\/$/, ""),
    s3PutBase: process.env.SEED_S3_PUT_BASE?.replace(/\/$/, ""),
    cdnUrl: process.env.SEED_CDN_URL?.replace(/\/$/, ""),
    aiServiceUrl: process.env.SEED_AI_SERVICE_URL?.replace(/\/$/, ""),
    aiServiceSecret: process.env.SEED_AI_SERVICE_SECRET,
    // SEED_OUTPUT_DIR (relative to test/seed) keeps reports and the 2FA secret of each target apart.
    outputDir: path.resolve(
      __dirname,
      "..",
      process.env.SEED_OUTPUT_DIR || ".seed-output",
    ),
  };
}
