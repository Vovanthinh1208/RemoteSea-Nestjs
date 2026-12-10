# QA seed (remotesea-api/test/seed)

Idempotent, namespaced test data for end-to-end testing of RemoteSEA against an **isolated local database**. It never targets production: `lib/env.ts` refuses hosted, non-local or non-test-named databases and `NODE_ENV=production`.

```bash
set -a; source test/seed/.env.seed.local; set +a   # gitignored; copy from .env.seed.example
npm run seed:qa:dry-run                              # validate the catalog with the app's Zod schemas and plan
npm run seed:qa                                      # seed (one transaction for DB modules; rerun-safe)
npm run seed:qa -- --module jobs                     # one module plus its dependencies
npm run seed:qa -- --reset --confirm=<dbname>        # wipe the test namespace and reseed
npm run seed:qa:verify                               # data checks + API E2E + match score + AI
npm run seed:qa:cleanup -- --confirm=<dbname>        # remove test data
```

| Path                                 | What                                                                                               |
| ------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `seed.ts`, `verify.ts`, `cleanup.ts` | CLIs                                                                                               |
| `lib/`                               | env guard, deterministic IDs, diff-aware upsert, catalog validation                                |
| `data/`                              | the catalog: accounts, companies, jobs, pipeline, engagement, taxonomy                             |
| `modules/`                           | DB writers (`db.ts`) and external steps (`external.ts`: CV upload, real API actions, AI ingestion) |
| `fixtures/`                          | CV PDF builder, invalid upload files, AI knowledge base, questions and match pairs                 |
| `tools/`                             | local SMTP sink + S3 stub, isolated API env generator, API launcher                                |
| `.seed-output/`                      | run reports, generated env, 2FA secret, fixtures (gitignored)                                      |

Docs: `docs/qa/TEST_DATA_USAGE_GUIDE.md` (how to run), `TEST_ACCOUNTS.md`, `TEST_DATA_CATALOG.md`, `TEST_DATA_ANALYSIS.md`, `SEED_EXECUTION_REPORT.md`, `TEST_DATA_VALIDATION_REPORT.md`, `SEED_TO_PRODUCT_BACKLOG_MAPPING.md`.

Rules: no passwords, tokens or keys in code or logs (the password comes from `SEED_TEST_PASSWORD`). No fake AI vectors. No changes to business logic for the sake of seeding.
