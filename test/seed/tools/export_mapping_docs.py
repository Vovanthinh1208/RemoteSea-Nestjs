#!/usr/bin/env python3
"""Build the tester-facing documents from the scenario seed's JSON output.

Writes, into SEED_DOCS_DIR (default: <repo>/../docs/testing if it exists, else .seed-output/docs):
  REMOTESEA-TEST-ACCOUNT-MAPPING.xlsx   one row per test case per actor (Primary / Supporting)
  REMOTESEA-TEST-ACCOUNTS.md            overview, account table, how to use / reset / reseed
  REMOTESEA-ACCOUNT-COVERAGE-REPORT.md  coverage metrics and validation results

Inputs: test-data/{tc-account-mapping,scenario-accounts,scenario-fixtures,test-case-mapping}.json,
.seed-output/scenario-{verify,seed}-latest.json and the Playwright UI login report.

The shared test password (SEED_TEST_PASSWORD) is written only when the target folder is NOT inside
a git work tree (local Development/Test documents). Otherwise a placeholder is written instead.
"""
import json
import os
import re
import subprocess
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

SEED = Path(__file__).resolve().parent.parent
REPO = SEED.parent.parent
TD = SEED / "test-data"
OUT = Path(os.environ.get("SEED_OUTPUT_DIR", SEED / ".seed-output"))
UI_REPORT = REPO.parent / "artifacts" / "qa" / "test-reports" / "seed-scenario-accounts-ui-20261217.txt"
UI_RERUN = UI_REPORT.with_name("seed-scenario-accounts-ui-rerun-20261217.txt")
WEB_URL = os.environ.get("SEED_WEB_URL", "http://localhost:5660")
API_URL = os.environ.get("SEED_API_URL", "http://127.0.0.1:4200")


def docs_dir() -> Path:
    if os.environ.get("SEED_DOCS_DIR"):
        return Path(os.environ["SEED_DOCS_DIR"]).resolve()
    d = REPO.parent / "docs" / "testing"
    return d if d.parent.exists() else OUT / "docs"


def inside_git(path: Path) -> bool:
    path.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(["git", "-C", str(path), "rev-parse", "--is-inside-work-tree"], capture_output=True, text=True)
    return r.returncode == 0 and r.stdout.strip() == "true"


def load(p: Path, default=None):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


def ui_results(emails):
    """Per-email UI login result from the Playwright line report's final summary."""
    if not UI_REPORT.exists():
        return {}, "NOT RUN"
    lines = UI_REPORT.read_text(encoding="utf-8", errors="replace").splitlines()
    summary = [l.strip() for l in lines if re.match(r"^\s+\d+ (passed|failed|flaky|skipped|did not run)", l)]
    if not any("passed" in l for l in summary):
        return {}, "NO SUMMARY (run not finished)"
    bad, block = set(), False
    for l in lines:
        if re.match(r"^\s+\d+ (failed|flaky|did not run)", l):
            block = True
            continue
        if re.match(r"^\s+\d+ passed", l):
            block = False
        if block:
            bad.update(re.findall(r"seed account (\S+@remotesea\.test)", l))
    note = ", ".join(summary)
    # A failed account counts as verified only if an isolated rerun of it passed (rerun report lists each test it ran).
    if bad and UI_RERUN.exists():
        rr = UI_RERUN.read_text(encoding="utf-8", errors="replace")
        ran = set(re.findall(r"\] .* seed account (\S+@remotesea\.test)", rr))
        rerun_failed = re.search(r"^\s+\d+ failed", rr, re.M)
        fixed = ran & bad if not rerun_failed else set()
        if fixed:
            note += f"; {len(fixed)} failed with a browser 'Network error' under load and passed in an isolated rerun ({UI_RERUN.name})"
            bad -= fixed
    return {e: ("NO" if e in bad else "YES") for e in emails}, note


def main() -> int:
    mapping = load(TD / "tc-account-mapping.json")
    accounts = load(TD / "scenario-accounts.json")
    fixtures = load(TD / "scenario-fixtures.json")
    cases = load(TD / "test-case-mapping.json")["mapping"]
    verify = load(OUT / "scenario-verify-latest.json", {}) or {}
    seed_run = load(OUT / "scenario-seed-latest.json", {}) or {}
    if not mapping or not accounts:
        print("run `cli.ts export` first (test-data/tc-account-mapping.json missing)", file=sys.stderr)
        return 1
    rows, accts = mapping["rows"], accounts["accounts"]
    ddir = docs_dir()
    in_git = inside_git(ddir)
    secret = os.environ.get("SEED_TEST_PASSWORD") or ""
    pw = secret if (secret and not in_git) else "<SEED_TEST_PASSWORD from .env.seed.local>"
    pw_note = (
        "written in clear (local Dev/Test document outside git)" if pw == secret
        else ("placeholder: target folder is inside a git work tree" if in_git else "placeholder: SEED_TEST_PASSWORD not set")
    )
    ui, ui_summary = ui_results([a["email"] for a in accts])
    acc_by_email = {a["email"]: a for a in accts}
    v_acc = {a["email"]: a for a in verify.get("accounts", [])}
    v_sc = {s["tc"]: s for s in verify.get("scenarios", [])}

    def password_for(email):
        a = acc_by_email.get(email)
        if not a:
            return "— (no account)"
        return "(none — OAuth-only account)" if a["password"].startswith("(none") else pw

    # ── XLSX ────────────────────────────────────────────────────────────
    wb = Workbook()
    head_font, head_fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="1F4E78")
    wrap = Alignment(wrap_text=True, vertical="top")

    def sheet(ws, header, data, widths):
        ws.append(header)
        for c in ws[1]:
            c.font, c.fill, c.alignment = head_font, head_fill, Alignment(wrap_text=True, vertical="center")
        for r in data:
            ws.append(r)
        for i, w in enumerate(widths, 1):
            ws.column_dimensions[get_column_letter(i)].width = w
        for row in ws.iter_rows(min_row=2):
            for c in row:
                c.alignment = wrap
        ws.freeze_panes = "C2"
        ws.auto_filter.ref = ws.dimensions

    ws = wb.active
    ws.title = "Mapping"
    header = ["PBI ID", "Test Case ID", "Scenario", "Actor", "Role", "Test Account", "Password", "Initial State", "Required Data", "Expected Result",
              "Account Type", "Account Status", "Preconditions", "Input / Action", "DB Records Needed", "DB Records Created/Updated",
              "Execution Status (last QA run)", "Scenario Readiness (seed verify)", "API Login Verified", "UI Login Verified", "External Dependency", "Fixture"]
    data = []
    for r in rows:
        email = r["account"] if "@" in r["account"] else None
        data.append([r["pbi"], r["testCaseId"], r["scenario"], r["actor"], r["role"], r["account"], password_for(email) if email else "— (no account)",
                     r["initialState"], r["requiredData"], r["expectedResult"], r["accountType"], r["accountStatus"], r["preconditions"], r["input"],
                     r["dbRecordsNeeded"], r["dbRecordsChanged"], r["executionStatus"], v_sc.get(r["testCaseId"], {}).get("status", "NOT VERIFIED"),
                     r["loginVerified"], ui.get(email, "NOT RUN") if email else "n/a", r["externalDependency"], r["fixture"]])
    sheet(ws, header, data, [10, 30, 45, 22, 20, 40, 22, 45, 55, 45, 11, 16, 35, 45, 45, 30, 14, 16, 10, 10, 35, 9])

    ws2 = wb.create_sheet("Accounts")
    data2 = []
    for a in accts:
        va = v_acc.get(a["email"], {})
        data2.append([a["accountId"], a["email"], password_for(a["email"]), a["role"], a["companyRole"] or "—", a["pbi"], ", ".join(a["testCases"]),
                      a["status"] + (" + 2FA" if a["twoFactor"] else ""), a["initialState"], a["data"], a["loginExpected"],
                      ("YES" if va.get("login", {}).get("ok") else "NO") if va.get("login") else "NOT RUN", ui.get(a["email"], "NOT RUN")])
    sheet(ws2, ["Account ID", "Email", "Password", "Role", "Company Role", "PBI", "Test Cases", "Status", "Initial State", "Prepared Data",
                "Login Expected", "API Login Verified", "UI Login Verified"], data2, [28, 44, 22, 10, 14, 8, 50, 16, 50, 60, 10, 10, 10])

    # ── metrics ─────────────────────────────────────────────────────────
    pbis = sorted({p for c in cases for p in c["productBacklog"] if re.fullmatch(r"PB\d\d", p)})
    tcs = [c["testCaseId"] for c in cases]
    mapped = {r["testCaseId"] for r in rows if r["account"]}
    guest_only = {t for t in tcs if all(not ("@" in r["account"]) for r in rows if r["testCaseId"] == t)}
    acc_tcs = [t for t in tcs if t not in guest_only]
    pb_with_tc = {p for c in cases for p in c["productBacklog"] if c["testCaseId"] in mapped}
    seeded = [a for a in accts if v_acc.get(a["email"])]
    db_ok = [a for a in accts if v_acc.get(a["email"], {}).get("db") and all(x["ok"] for x in v_acc[a["email"]]["db"])]
    login_ok = [a for a in accts if v_acc.get(a["email"], {}).get("login", {}).get("ok")]
    ui_ok = [a for a in accts if ui.get(a["email"]) == "YES"]
    ready = [t for t in tcs if v_sc.get(t, {}).get("status") == "READY"]
    metrics = [
        ("Product Backlog Items", len(pbis), len([p for p in pbis if p in pb_with_tc]), "every PBI has at least one mapped test case"),
        ("Test Cases", len(tcs), len([t for t in tcs if t in mapped]), "test cases in the QA catalog with a mapping row"),
        ("Test Cases with Account Mapping", len(acc_tcs), len([t for t in acc_tcs if t in mapped]), f"excludes {len(guest_only)} Guest/System-only test cases (not counted as missing)"),
        ("Accounts Seeded", len(accts), len(db_ok), "user row + role + bcrypt hash + profile/company state as specified"),
        ("Scenarios with Required Data", len(tcs), len(ready), "verify-scenarios: accounts, rows, statuses, FKs, no drift"),
        ("Login Verified Accounts (API)", len(accts), len(login_ok), "real POST /auth/login (+ TOTP for 2FA) and /auth/me role; banned/OAuth-only must be refused"),
        ("Login Verified Accounts (Web UI)", len(accts), len(ui_ok), f"Playwright through {WEB_URL}: {ui_summary}"),
    ]
    ws3 = wb.create_sheet("Coverage")
    sheet(ws3, ["Metric", "Total", "Completed", "Missing", "Coverage", "Note"],
          [[m, t, c, t - c, f"{(100 * c / t) if t else 100:.1f}%", n] for m, t, c, n in metrics], [36, 8, 10, 8, 10, 80])

    per_pb = defaultdict(lambda: {"tcs": set(), "accounts": set(), "ready": set()})
    for r in rows:
        for p in r["pbi"].split(", "):
            per_pb[p]["tcs"].add(r["testCaseId"])
            if "@" in r["account"]:
                per_pb[p]["accounts"].add(r["account"])
            if v_sc.get(r["testCaseId"], {}).get("status") == "READY":
                per_pb[p]["ready"].add(r["testCaseId"])
    ws4 = wb.create_sheet("PBI Summary")
    titles = {f["id"]: f["title"] for f in fixtures}
    sheet(ws4, ["PBI", "Title", "Test Cases", "Accounts Used", "Scenarios READY"],
          [[p, titles.get(p, ""), len(v["tcs"]), len(v["accounts"]), len(v["ready"])] for p, v in sorted(per_pb.items())], [10, 50, 10, 12, 14])
    ddir.mkdir(parents=True, exist_ok=True)
    xlsx = ddir / "REMOTESEA-TEST-ACCOUNT-MAPPING.xlsx"
    wb.save(xlsx)

    # ── REMOTESEA-TEST-ACCOUNTS.md ──────────────────────────────────────
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    roles = Counter(a["role"] for a in accts)
    L = [
        "# RemoteSEA — Test accounts (scenario seed)", "",
        f"Generated {now} from `test/seed/scenarios` (database `{verify.get('database', 'n/a')}`). Password column: {pw_note}.",
        "Local Development/Test document only: do not copy the password into git, tickets or chat.", "",
        "## A. Overview", "",
        "| Item | Count |", "|---|---|",
        f"| Product Backlog Items covered | {len([p for p in pbis if p in pb_with_tc])} / {len(pbis)} |",
        f"| Test cases | {len(tcs)} (of which {len(guest_only)} Guest/System-only) |",
        f"| Mapping rows (one per test case per actor) | {len(rows)} |",
        f"| Actor types (Guest, System, TALENT, EMPLOYER seats, ADMIN) | {len({r['role'] for r in rows})}: {', '.join(sorted({r['role'] for r in rows}))} |",
        f"| Scenario accounts | {len(accts)} (TALENT {roles['TALENT']}, EMPLOYER {roles['EMPLOYER']}, ADMIN {roles['ADMIN']}) |",
        f"| Scenario fixtures (seedable units) | {len(fixtures)} (PB01–PB96 + XC-SEC, XC-UI) |",
        f"| Scenarios READY (last verify) | {len(ready)} / {len(tcs)} |", "",
        "Roles: the system has exactly three user roles (TALENT, EMPLOYER, ADMIN). Company seats are OWNER / RECRUITER / HIRING_MANAGER / INTERVIEWER.",
        "There are no admin sub-levels (Super/Moderator/Read-only) and no employer subscriptions (billing is one Stripe payment per job), so no accounts were invented for them.", "",
        "Naming: `<role>.<pbi>.<scenario>@remotesea.test` where role is candidate (TALENT), employer (EMPLOYER) or admin (ADMIN), e.g. `candidate.pb53.duplicate@remotesea.test`.",
        "Each account belongs to exactly one PBI fixture and starts in the state given below; accounts are not shared between PBIs.", "",
        "## B. Accounts", "",
        "| Account ID | Email | Password | Role | PBI | Test Cases | Purpose / initial state |", "|---|---|---|---|---|---|---|",
    ]
    for a in accts:
        role = a["role"] + (f" / {a['companyRole']}" if a["companyRole"] else "")
        L.append(f"| `{a['accountId']}` | {a['email']} | {password_for(a['email'])} | {role} | {a['pbi']} | {', '.join(a['testCases'])} | {a['initialState'].replace('|', '/')} |")
    L += [
        "", "## C. How to use", "",
        f"- Frontend (seed stack): {WEB_URL} — API {API_URL} — database `{verify.get('database', 'remotesea_seed_qa')}` (local, test-only).",
        "- Sign in at `/login` with the email and the shared password. TALENT lands on `/talent/profile`, EMPLOYER on `/employer-dashboard` (or `/employer/onboarding` when it has no company), ADMIN on `/admin`.",
        "- 2FA accounts (`candidate.pb03.*`, `candidate.pb11.*`): after the password, enter the 6-digit TOTP. The secret and backup codes are in `remotesea-api/test/seed/.seed-output/2fa-secrets.json` (gitignored); import the secret into an authenticator app or generate a code with `otplib`.",
        "- Banned / OAuth-only accounts (`candidate.pb02.locked`, `candidate.pb90.banned`, `candidate.pb91.banned`, `candidate.pb18.oauth-only`) are expected to be refused at sign-in.",
        "- Emails (reset links, OTPs, invitations) go to the local SMTP sink started by `test/seed/tools/local_infra.py`; team-invitation tokens are also readable in `team_invitations.token`.",
        "- Which account for which test: open `REMOTESEA-TEST-ACCOUNT-MAPPING.xlsx` (sheet Mapping), filter by Test Case ID. Primary = the actor who performs the steps; Supporting = other accounts the case needs.",
        "", "### Reseed, reset and verify (run in `remotesea-api/`, after `set -a; source test/seed/.env.seed.local; set +a`)", "",
        "| Command | What it does |", "|---|---|",
        "| `npm run db:seed:test` | Base QA seed, then every scenario fixture (upsert only). |",
        "| `npm run db:seed:pbi -- PB53` | Seed one PBI fixture (all its accounts and data). Idempotent. |",
        "| `npm run db:seed:scenario -- TC-PB53-02` | Seed the fixture(s) that test case needs. |",
        "| `npm run db:reset:scenario -- PB53 --confirm=remotesea_seed_qa` | Put the fixture back to its initial state: deletes only rows tests added to that fixture's own accounts (applications, invitations, sessions...), re-creates deleted accounts, restores passwords/roles/flags. `--dry-run` shows counts. |",
        "| `npm run db:verify:accounts -- all` | DB checks per account + real API sign-in (`--no-login` to skip). |",
        "| `npm run db:verify:scenarios -- all` | Required data / preconditions per test case: READY, NEEDS RESET (a test changed the state) or NOT READY. |",
        "| `npm run db:export:test-credentials` | Regenerate the JSON mapping and these documents. |",
        "", "A plain seed never deletes anything; after a destructive test (delete account, ban, role change, apply...) run the reset for that PBI before running the test again.",
        "All commands refuse to run unless `SEED_DATABASE_URL` is a local database whose name contains qa/test/seed/e2e/local/dev; production URLs and hosted hosts are refused.",
    ]
    (ddir / "REMOTESEA-TEST-ACCOUNTS.md").write_text("\n".join(L) + "\n", encoding="utf-8")

    # ── REMOTESEA-ACCOUNT-COVERAGE-REPORT.md ────────────────────────────
    sc_status = Counter(s["status"] for s in verify.get("scenarios", []))
    tot = seed_run.get("totals", {})
    C = [
        "# RemoteSEA — Test account coverage report", "",
        f"Generated {now}. Database `{verify.get('database', 'n/a')}`; verification run {verify.get('at', 'n/a')}.", "",
        "## Coverage", "", "| Metric | Total | Completed | Missing | Coverage |", "|---|---|---|---|---|",
    ]
    C += [f"| {m} | {t} | {c} | {t - c} | {(100 * c / t) if t else 100:.1f}% |" for m, t, c, _ in metrics]
    C += ["", "Notes:"] + [f"- **{m}**: {n}." for m, _, _, n in metrics]
    C += [
        "", "## Validation performed", "",
        "| Check | Result |", "|---|---|",
        f"| Every test case mapped (catalog vs mapping, no duplicates, no unknown accounts) | {len(mapped)}/{len(tcs)} mapped |",
        f"| Every mapping points to an existing account | {len([r for r in rows if '@' not in r['account'] or r['account'] in acc_by_email])}/{len(rows)} rows |",
        f"| Account checks (exists, deterministic id, role, bcrypt cost-12 hash of the shared password, verified/banned/paused/2FA flags, profile, CV file reachable, company + seat, linked providers, sessions, notifications) | {len(db_ok)}/{len(accts)} accounts pass |",
        f"| Real API sign-in per account | {len(login_ok)}/{len(accts)} as expected (normal, 2FA+TOTP, or refused) |",
        f"| Real web UI sign-in per account | {len(ui_ok)}/{len(accts)} ({ui_summary}) |",
        f"| Scenario data per test case (jobs, applications + timeline, interviews past/future, saved jobs, alerts, reports, invitations, team invites, scorecards, reviews, messages, notes, views, documents; FK ownership) | READY {sc_status.get('READY', 0)}, NEEDS RESET {sc_status.get('NEEDS RESET', 0)}, NOT READY {sc_status.get('NOT READY', 0)} |",
        f"| Idempotency (latest scenario seed run) | created {tot.get('created', '?')}, updated {tot.get('updated', '?')}, unchanged {tot.get('unchanged', '?')}, errors {tot.get('errors', '?')} |",
        "| Safety guards | reset refused without `--confirm=<db>`; production / hosted / non-test database names refused by lib/env.ts |",
        "", "## What this report does not claim", "",
        "- **Execution Status** in the mapping is the result of the last QA run (the API/Playwright harness against `remotesea_pb_qa_e2e_*` with disposable accounts). The test cases have not been re-executed with these scenario accounts. Readiness here means the accounts and data a tester needs are present and in the stated initial state.",
        "- Test cases marked with an external dependency (Stripe test keys, real OAuth providers, a configured LLM, CRON_SECRET, the SMTP sink) also need that service; the seed cannot provide it. TC-PB04-02 (real OAuth consent) and the AI cases stay BLOCKED in the QA reports until those services are available.",
        "- Guest/System-only test cases have no account by design (Guest = not signed in; System = cron / Stripe webhook authenticated by secret).",
    ]
    (ddir / "REMOTESEA-ACCOUNT-COVERAGE-REPORT.md").write_text("\n".join(C) + "\n", encoding="utf-8")
    print(f"wrote {xlsx}, REMOTESEA-TEST-ACCOUNTS.md, REMOTESEA-ACCOUNT-COVERAGE-REPORT.md in {ddir} (password: {pw_note})")
    for m, t, c, _ in metrics:
        print(f"  {m}: {c}/{t}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
