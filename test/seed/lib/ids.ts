import { createHash } from "node:crypto";

// Namespace for everything this seed owns.
export const TEST_EMAIL_DOMAIN = "remotesea.test"; // RFC 2606 reserved: never routable
export const SLUG_PREFIX = "qa-";

/**
 * Deterministic primary key from a stable seed key. Same key, same id, on every
 * run and every machine: that is what makes the seed idempotent for tables that
 * have no natural unique key (messages, notifications, status events...).
 * Starts with "c" and has no dashes, so it passes the API's z.string().cuid()
 * validation when a tester passes it in a URL or body.
 */
export const qaId = (key: string): string =>
  `cqa${createHash("sha256").update(`remotesea-qa-seed:${key}`).digest("hex").slice(0, 22)}`;

export const testEmail = (local: string): string =>
  `${local}@${TEST_EMAIL_DOMAIN}`;

export const isTestEmail = (email: string): boolean =>
  email.toLowerCase().endsWith(`@${TEST_EMAIL_DOMAIN}`);

export const slugify = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");

export const qaSlug = (text: string): string =>
  `${SLUG_PREFIX}${slugify(text)}`.slice(0, 120);
