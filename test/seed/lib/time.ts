// All seeded dates are relative to ANCHOR = 00:00 UTC of the day the seed runs.
// Re-running on the same day changes nothing (idempotent). Running on a later
// day moves the relative dates forward, so an "upcoming" interview stays
// upcoming and an "expired" job stays expired.
const DAY = 24 * 60 * 60 * 1000;

const anchorOverride = process.env.SEED_ANCHOR_DATE; // YYYY-MM-DD, for reproducible reports
export const ANCHOR: Date = (() => {
  if (anchorOverride) return new Date(`${anchorOverride}T00:00:00.000Z`);
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
})();

export const daysAgo = (days: number, hourUtc = 3): Date =>
  new Date(ANCHOR.getTime() - days * DAY + hourUtc * 60 * 60 * 1000);

export const daysFromNow = (days: number, hourUtc = 3): Date =>
  new Date(ANCHOR.getTime() + days * DAY + hourUtc * 60 * 60 * 1000);

/** Calendar date (for @db.Date columns). */
export const dateOnly = (daysOffset: number): Date =>
  new Date(ANCHOR.getTime() + daysOffset * DAY);

export const yearsAgo = (years: number, month = 0): Date =>
  new Date(Date.UTC(ANCHOR.getUTCFullYear() - years, month, 1));
