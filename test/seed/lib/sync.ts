/* eslint-disable @typescript-eslint/no-explicit-any */
// Diff-aware upsert used by every seed module. For each desired row it reads
// the current row by a unique key, compares only the fields the seed manages,
// and then creates, updates or leaves it alone. The counts it keeps are what
// the execution report prints (created / updated / unchanged / pruned / errors).
//
// In dry-run mode nothing is written: the same reads and comparisons happen,
// so the plan it reports is exactly what a real run would do.
import type { Prisma, PrismaClient } from "@prisma/client";

export type Db = PrismaClient | Prisma.TransactionClient;

export interface ModelStats {
  created: number;
  updated: number;
  unchanged: number;
  pruned: number;
  errors: number;
}

export class SeedContext {
  readonly stats = new Map<string, ModelStats>();
  readonly notes: string[] = [];
  readonly status = new Map<string, { status: string; detail: string }>();

  constructor(
    public db: Db,
    public readonly dryRun: boolean,
  ) {}

  bucket(model: string): ModelStats {
    let s = this.stats.get(model);
    if (!s) {
      s = { created: 0, updated: 0, unchanged: 0, pruned: 0, errors: 0 };
      this.stats.set(model, s);
    }
    return s;
  }

  note(msg: string): void {
    this.notes.push(msg);
  }

  setStatus(
    module: string,
    status: "PASS" | "FAIL" | "BLOCKED" | "NOT RUN" | "PARTIAL",
    detail: string,
  ): void {
    this.status.set(module, { status, detail });
  }
}

const same = (a: unknown, b: unknown): boolean => {
  if (a instanceof Date || b instanceof Date) {
    if (!(a instanceof Date) || !(b instanceof Date)) return false;
    return a.getTime() === b.getTime();
  }
  if (
    Buffer.isBuffer(a) ||
    Buffer.isBuffer(b) ||
    a instanceof Uint8Array ||
    b instanceof Uint8Array
  ) {
    return Buffer.from(a as Uint8Array).equals(Buffer.from(b as Uint8Array));
  }
  if (
    Array.isArray(a) ||
    Array.isArray(b) ||
    (a && typeof a === "object") ||
    (b && typeof b === "object")
  ) {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return (a ?? null) === (b ?? null);
};

export interface UpsertOptions {
  /** Create when missing; never touch an existing row (state owned by later API actions). */
  createOnly?: boolean;
  /** Fields set on create only (random tokens, secrets). */
  createExtra?: Record<string, unknown>;
  /** Custom equality for fields that cannot be compared directly (password hashes). */
  isSame?: (
    field: string,
    current: unknown,
    desired: unknown,
  ) => Promise<boolean> | boolean;
}

export type Outcome = "created" | "updated" | "unchanged";

export async function upsert(
  ctx: SeedContext,
  model: string,
  where: Record<string, unknown>,
  data: Record<string, unknown>,
  opts: UpsertOptions = {},
): Promise<Outcome> {
  const delegate = (ctx.db as any)[model];
  const stats = ctx.bucket(model);
  try {
    const current = await delegate.findUnique({ where });
    if (!current) {
      // Scalar unique keys (e.g. { userId }) are part of the row; composite keys are passed via data/createExtra.
      const keyFields = Object.fromEntries(
        Object.entries(where).filter(
          ([, v]) => v === null || typeof v !== "object",
        ),
      );
      if (!ctx.dryRun)
        await delegate.create({
          data: { ...keyFields, ...data, ...(opts.createExtra ?? {}) },
        });
      stats.created += 1;
      return "created";
    }
    if (opts.createOnly) {
      stats.unchanged += 1;
      return "unchanged";
    }
    const changed: Record<string, unknown> = {};
    for (const [field, desired] of Object.entries(data)) {
      const cur = current[field];
      const eq = opts.isSame
        ? await opts.isSame(field, cur, desired)
        : same(cur, desired);
      if (!eq) changed[field] = desired;
    }
    if (Object.keys(changed).length === 0) {
      stats.unchanged += 1;
      return "unchanged";
    }
    if (process.env.SEED_DEBUG)
      ctx.note(
        `${model} ${JSON.stringify(where)} changed: ${Object.keys(changed).join(", ")}`,
      );
    if (!ctx.dryRun) await delegate.update({ where, data: changed });
    stats.updated += 1;
    return "updated";
  } catch (error) {
    stats.errors += 1;
    throw new Error(
      `[${model}] upsert ${JSON.stringify(where)} failed: ${(error as Error).message}`,
    );
  }
}

/** Delete rows of a seed-owned collection that are no longer in the desired set. */
export async function prune(
  ctx: SeedContext,
  model: string,
  where: Record<string, unknown>,
): Promise<void> {
  const delegate = (ctx.db as any)[model];
  const count: number = await delegate.count({ where });
  if (count > 0 && !ctx.dryRun) await delegate.deleteMany({ where });
  ctx.bucket(model).pruned += count;
}
