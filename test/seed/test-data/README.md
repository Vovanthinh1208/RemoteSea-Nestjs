# Seed test data exports

Generated files. Regenerate them, don't edit them by hand. None of them holds a password, token or TOTP secret.

| File                     | Made by                                            | What                                                                                                                                                                                                                                                           |
| ------------------------ | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accounts.json`          | `npm run db:seed:accounts`                         | Every seeded account and its state, read back from the database: role, company seat, status, verification, CV, applications, jobs, interviews.                                                                                                                 |
| `scenarios.json`         | `npm run db:seed:accounts`                         | Named scenarios (`candidate.verified`, `employer.no-jobs`, …) mapped to an account. Each one is checked against the database: READY, NOT READY or NOT SUPPORTED. NOT SUPPORTED means the schema has no such role or feature (admin sub-levels, subscriptions). |
| `test-case-mapping.json` | `python3 artifacts/qa/scripts/gen_seed_mapping.py` | Every executed test case (`docs/qa/TEST_CASES.md`) with its PB, actor, preconditions, seeded accounts and data, endpoints, tables, result, and the seed verify checks for the same PB.                                                                         |
| `flows.json`             | `python3 artifacts/qa/scripts/gen_seed_mapping.py` | The 13 end-to-end flows: accounts, input, endpoints, tables, readiness.                                                                                                                                                                                        |

## Commands (from `remotesea-api`, after `set -a; source test/seed/.env.seed.local; set +a`)

| Command                                       | Does                                                                                                                                   |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run db:seed:test`                        | Seed the test database. Rerun-safe: a second run changes 0 rows. Same as `seed:qa`.                                                    |
| `npm run db:seed:verify`                      | Data checks, API end-to-end checks on the seeded accounts, match scores, AI checks. Same as `seed:qa:verify`.                          |
| `npm run db:seed:accounts`                    | Write `accounts.json`, `scenarios.json` and `docs/testing/REMOTESEA-TEST-ACCOUNTS.md`. Fails if a supported scenario is not satisfied. |
| `npm run db:seed:report`                      | Write `docs/testing/REMOTESEA-SEED-REPORT.md`: rows per table, orphan checks, idempotency, verify summary.                             |
| `npm run db:reset:test -- --confirm=<dbname>` | Delete the seed's own rows and reseed. Without `--confirm` naming the target database it refuses.                                      |

Every command goes through `lib/env.ts`. It refuses `NODE_ENV=production`, hosted or non-local hosts, and database names without qa/test/seed/e2e/local/dev. `DATABASE_URL` is never used implicitly.
