// One fixture per Product Backlog item (PB01–PB96) plus cross-cutting fixtures
// for security, UI smoke and i18n test cases. Every account belongs to exactly
// one fixture; a fixture never references another fixture's rows, so seeding
// or resetting one PBI cannot disturb another.
import type { AccountSpec, CompanySpec, Fixture, TalentSpec } from "./model";

const NAMES = [
  "Nguyễn Minh Anh",
  "Trần Quốc Bảo",
  "Lê Thu Hà",
  "Phạm Gia Huy",
  "Hoàng Ngọc Lan",
  "Vũ Đức Long",
  "Đặng Mai Phương",
  "Bùi Thanh Sơn",
  "Đỗ Khánh Vy",
  "Hồ Tuấn Kiệt",
  "Ngô Bảo Châu",
  "Dương Thảo My",
  "Lý Hoàng Nam",
  "Phan Diệu Linh",
  "Trịnh Quang Vinh",
  "Mai Xuân Trường",
  "Tạ Thu Trang",
  "Cao Minh Đức",
  "Lâm Ngọc Hân",
  "Châu Gia Bảo",
];
const nameFor = (local: string): string => {
  let h = 0;
  for (const ch of local) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `${NAMES[h % NAMES.length]} (${local.split(".").slice(1).join(" ").toUpperCase()})`;
};
const title = (s: string): string =>
  s
    .split("-")
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ");

type Opts = Partial<Omit<AccountSpec, "talent" | "company">> & {
  talent?: Partial<TalentSpec> | null;
  company?: Partial<CompanySpec> | null; // null = EMPLOYER without a company
};

function maker(pb: string) {
  const p = pb.toLowerCase();
  const cl = (s: string) => `candidate.${p}.${s}`;
  const el = (s: string) => `employer.${p}.${s}`;
  const al = (s: string) => `admin.${p}.${s}`;
  const c = (s: string, state: string, o: Opts = {}): AccountSpec => {
    const { talent, company: _c, ...rest } = o;
    void _c;
    return {
      local: cl(s),
      role: "TALENT",
      name: nameFor(cl(s)),
      state,
      ...rest,
      talent:
        talent === null
          ? undefined
          : { profile: "complete", cvs: 1, ...(talent ?? {}) },
    };
  };
  const e = (s: string, state: string, o: Opts = {}): AccountSpec => {
    const { company, talent: _t, ...rest } = o;
    void _t;
    return {
      local: el(s),
      role: "EMPLOYER",
      name: nameFor(el(s)),
      state,
      ...rest,
      company:
        company === null || rest.memberOf
          ? undefined
          : {
              name: `QA ${pb} ${title(s)} Co`,
              verification: "VERIFIED",
              ...(company ?? {}),
            },
    };
  };
  const a = (s: string, state: string, o: Opts = {}): AccountSpec => ({
    local: al(s),
    role: "ADMIN",
    name: nameFor(al(s)),
    state,
    ...o,
    talent: undefined,
    company: undefined,
  });
  return { c, e, a, cl, el, al, pb };
}

type Maker = ReturnType<typeof maker>;
const fx = (
  id: string,
  t: string,
  build: (m: Maker) => Omit<Fixture, "id" | "title">,
): Fixture => ({ id, title: t, ...build(maker(id)) });

const LONG_DESC =
  "We are a remote-first team building products for customers across Southeast Asia. You will own features end to end, work closely with design and product, review code, write tests and help us keep a calm, sustainable pace.";

export const FIXTURES: Fixture[] = [
  // ─── Sprint 1: authentication & account ─────────────────────────────────
  fx("PB01", "Đăng ký tài khoản", ({ c }) => ({
    accounts: [
      c(
        "existing",
        "ACTIVE talent whose email is already registered (duplicate / case-insensitive checks)",
        { talent: { profile: "minimal", cvs: 0 } },
      ),
    ],
  })),
  fx("PB02", "Đăng nhập email + mật khẩu", ({ c, e, a }) => ({
    accounts: [
      c("success", "ACTIVE, email verified, no 2FA"),
      c(
        "wrong-password",
        "ACTIVE account; tester types a wrong password (generic error expected)",
      ),
      c("locked", "BANNED by admin (bannedAt set): login refused", {
        banned: true,
        loginExpected: "refused",
      }),
      c(
        "lockout",
        "ACTIVE; used only for repeated failed logins (rate-limit lockout) so other accounts stay usable",
      ),
      e("success", "ACTIVE EMPLOYER, OWNER of a verified company"),
      a("success", "ACTIVE ADMIN"),
    ],
  })),
  fx("PB03", "2FA challenge", ({ c }) => ({
    accounts: [
      c(
        "totp",
        "2FA ENABLED via the real API; TOTP secret in .seed-output/2fa-secrets.json",
        { twoFactor: true, loginExpected: "2fa" },
      ),
      c(
        "backup",
        "2FA ENABLED; backup codes in .seed-output/2fa-secrets.json (each works once)",
        { twoFactor: true, loginExpected: "2fa" },
      ),
      c(
        "wrong-code",
        "2FA ENABLED; used for wrong-code / challenge-token misuse tests",
        { twoFactor: true, loginExpected: "2fa" },
      ),
    ],
  })),
  fx("PB04", "OAuth login", ({ c }) => ({
    accounts: [
      c(
        "google-linked",
        "Password account with a linked Google identity (seeded Account row)",
        { oauth: ["google"] },
      ),
    ],
  })),
  fx("PB05", "Liên kết tài khoản mạng xã hội", ({ c }) => ({
    accounts: [
      c("no-links", "Password account, no linked providers (Connect flow)"),
      c(
        "password-linked",
        "Password account with Google + GitHub linked (Disconnect allowed)",
        { oauth: ["google", "github"] },
      ),
    ],
  })),
  fx("PB06", "Quên mật khẩu", ({ c }) => ({
    accounts: [
      c("forgot", "ACTIVE account; reset email goes to the local SMTP sink"),
    ],
  })),
  fx("PB07", "Đặt lại mật khẩu", ({ c }) => ({
    accounts: [
      c(
        "reset",
        "ACTIVE; tester requests a reset link (PB06 flow) then sets a new password — reset restores the seed password",
      ),
      c(
        "short",
        "ACTIVE; used for the <8 chars refusal and invalid-token checks",
      ),
    ],
  })),
  fx("PB08", "Phiên đăng nhập /auth/me", ({ c, e, a }) => ({
    accounts: [
      c("me", "ACTIVE TALENT"),
      e("me", "ACTIVE EMPLOYER with verified company"),
      a("me", "ACTIVE ADMIN"),
    ],
  })),
  fx("PB09", "Đăng xuất", ({ c }) => ({
    accounts: [
      c("logout", "ACTIVE; signs in then out (session revoked server-side)"),
    ],
  })),
  fx("PB10", "Bật 2FA", ({ c }) => ({
    accounts: [
      c(
        "setup",
        "2FA DISABLED; enabling it is the test (reset disables it again)",
      ),
      c("wrong-code", "2FA DISABLED; wrong 6-digit code must not enable it"),
    ],
  })),
  fx("PB11", "Tắt 2FA", ({ c }) => ({
    accounts: [
      c(
        "enabled",
        "2FA ENABLED (secret in 2fa-secrets.json); disabling with the right password is the test",
        { twoFactor: true, loginExpected: "2fa" },
      ),
      c("wrong-password", "2FA ENABLED; wrong password must not disable it", {
        twoFactor: true,
        loginExpected: "2fa",
      }),
    ],
  })),
  fx("PB12", "Đổi mật khẩu", ({ c }) => ({
    accounts: [
      c(
        "change",
        "ACTIVE; valid change is the test (reset restores the seed password)",
        { sessions: 1 },
      ),
      c("wrong-current", "ACTIVE; wrong current password refused"),
      c("same", "ACTIVE; new password equal to old refused"),
      c("short", "ACTIVE; new password < 8 chars refused"),
      c("ui", "ACTIVE; Playwright change-password UI flow", { sessions: 1 }),
    ],
  })),
  fx("PB13", "Cập nhật tên hiển thị", ({ c, e }) => ({
    accounts: [
      c("rename", "ACTIVE TALENT with a known display name"),
      e("rename", "ACTIVE EMPLOYER with a known display name"),
      c("invalid", "ACTIVE TALENT; too-short / markup names refused"),
    ],
  })),
  fx("PB14", "Thông tin tài khoản", ({ c }) => ({
    accounts: [
      c("settings", "ACTIVE; phone empty, region Vietnam, language English"),
      c("invalid-phone", "ACTIVE; invalid phone formats refused", {
        phone: "+84901234567",
      }),
      c("avatar", "ACTIVE; no avatar yet (presign upload)"),
    ],
  })),
  fx("PB15", "Tùy chọn thông báo", ({ c, e }) => ({
    accounts: [
      c("prefs", "ACTIVE; notification preferences at defaults"),
      e("prefs", "ACTIVE EMPLOYER; notification preferences at defaults"),
    ],
  })),
  fx("PB16", "Tạm dừng / kích hoạt lại", ({ c }) => ({
    accounts: [
      c("active", "ACTIVE, not paused (pause is the test)"),
      c("paused", "PAUSED (isPaused=true): login offers [Reactivate account]", {
        paused: true,
      }),
      c("token", "ACTIVE; pause then reuse the old token (401 expected)"),
    ],
  })),
  fx("PB17", "Xuất dữ liệu cá nhân", ({ c, e }) => ({
    accounts: [
      c(
        "export",
        "ACTIVE TALENT with full profile, one application and saved job (data to export)",
      ),
      e("owner", "OWNER of verified company with one ACTIVE job"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb17.owner",
        title: "PB17 Backend Engineer",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "app",
        talent: "candidate.pb17.export",
        job: "job",
        status: "REVIEWING",
      },
    ],
    savedJobs: [["candidate.pb17.export", "job"]],
  })),
  fx("PB18", "Quản lý tài khoản xã hội đã liên kết", ({ c }) => ({
    accounts: [
      c("linked", "Password + Google + GitHub linked", {
        oauth: ["google", "github"],
      }),
      c(
        "oauth-only",
        "No password; Google is the only sign-in method (unlink refused). Cannot sign in with a password.",
        { oauth: ["google"], oauthOnly: true, loginExpected: "refused" },
      ),
    ],
  })),
  fx("PB19", "Phiên đăng nhập đang hoạt động", ({ c }) => ({
    accounts: [
      c(
        "sessions",
        "ACTIVE with 2 seeded sessions on other devices (Chrome/macOS, Safari/iOS)",
        { sessions: 2 },
      ),
      c("other", "ACTIVE with 1 seeded session — its id is the IDOR target", {
        sessions: 1,
      }),
    ],
  })),
  fx("PB20", "Xóa vĩnh viễn tài khoản", ({ c, e, a }) => ({
    accounts: [
      c(
        "delete",
        "ACTIVE TALENT with profile; deletion is the test (reset re-creates it)",
      ),
      c(
        "wrong-confirm",
        "ACTIVE; delete without DELETE / wrong password refused",
      ),
      c("token", "ACTIVE; delete then reuse the old token (401 expected)"),
      c("ui", "ACTIVE; Playwright delete-account flow (reset re-creates it)"),
      e("active-job", "OWNER with an ACTIVE job: self-delete refused"),
      a("self", "ADMIN: self-delete via /users/me refused"),
    ],
    jobs: [
      {
        key: "live",
        owner: "employer.pb20.active-job",
        title: "PB20 Live Job Blocking Deletion",
        status: "ACTIVE",
      },
    ],
  })),

  // ─── talent profile ──────────────────────────────────────────────────────
  fx("PB21", "Hồ sơ ứng viên", ({ c, e }) => ({
    accounts: [
      c(
        "new",
        "TALENT with minimal profile (slug only) — creating the profile is the test",
        { talent: { profile: "minimal", cvs: 0 } },
      ),
      c("invalid", "TALENT with complete profile; invalid values refused"),
      e("blocked", "EMPLOYER: must not open / PUT the talent editor"),
    ],
  })),
  fx("PB22", "Xác minh email ứng viên", ({ c }) => ({
    accounts: [
      c(
        "unverified",
        "TALENT, verificationStatus NOT_SUBMITTED, emailVerified=false (send + follow link)",
        { emailVerified: false, talent: { verification: "NOT_SUBMITTED" } },
      ),
      c("pending", "TALENT, verification PENDING (resend banner)", {
        talent: { verification: "PENDING" },
      }),
    ],
  })),
  fx("PB23", "Chế độ hiển thị hồ sơ", ({ c, e }) => ({
    accounts: [
      c("public", "TALENT, visibility PUBLIC", {
        talent: { visibility: "PUBLIC" },
      }),
      c("restricted", "TALENT, visibility VERIFIED_EMPLOYERS", {
        talent: { visibility: "VERIFIED_EMPLOYERS" },
      }),
      e("verified", "EMPLOYER of a VERIFIED company (full view)"),
      e("unverified", "EMPLOYER of a PENDING company (restricted view)", {
        company: { verification: "PENDING" },
      }),
    ],
  })),
  fx("PB24", "Kinh nghiệm làm việc", ({ c }) => ({
    accounts: [
      c("experience", "TALENT with 1 work-experience row"),
      c("other", "Another TALENT whose experience row is the IDOR target"),
    ],
  })),
  fx("PB25", "Điểm nhấn hồ sơ", ({ c }) => ({
    accounts: [
      c(
        "highlights",
        "TALENT without education/portfolio/language highlights",
        { talent: { highlights: false } },
      ),
      c(
        "invalid",
        "TALENT; invalid URL / javascript: / endYear<startYear refused",
        { talent: { highlights: false } },
      ),
    ],
  })),
  fx("PB26", "Talent dashboard", ({ c, e }) => ({
    accounts: [
      c(
        "dashboard",
        "TALENT with applications (APPLIED, INTERVIEW, REJECTED), 2 saved jobs, 1 alert, 3 profile views in 30 days",
      ),
      e(
        "owner",
        "OWNER of verified company with 3 ACTIVE jobs; viewed the talent",
      ),
    ],
    jobs: [
      {
        key: "a",
        owner: "employer.pb26.owner",
        title: "PB26 Frontend Engineer",
        status: "ACTIVE",
      },
      {
        key: "b",
        owner: "employer.pb26.owner",
        title: "PB26 Backend Engineer",
        status: "ACTIVE",
      },
      {
        key: "c",
        owner: "employer.pb26.owner",
        title: "PB26 QA Engineer",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "applied",
        talent: "candidate.pb26.dashboard",
        job: "a",
        status: "APPLIED",
      },
      {
        key: "interview",
        talent: "candidate.pb26.dashboard",
        job: "b",
        status: "INTERVIEW",
      },
      {
        key: "rejected",
        talent: "candidate.pb26.dashboard",
        job: "c",
        status: "REJECTED",
        rejectionReason: "Position filled internally.",
      },
    ],
    savedJobs: [
      ["candidate.pb26.dashboard", "a"],
      ["candidate.pb26.dashboard", "c"],
    ],
    alerts: [
      {
        user: "candidate.pb26.dashboard",
        name: "PB26 React jobs",
        keywords: "react",
        active: true,
      },
    ],
    profileViews: [
      {
        viewer: "employer.pb26.owner",
        talent: "candidate.pb26.dashboard",
        daysAgo: 2,
      },
      {
        viewer: "employer.pb26.owner",
        talent: "candidate.pb26.dashboard",
        daysAgo: 9,
      },
      {
        viewer: "employer.pb26.owner",
        talent: "candidate.pb26.dashboard",
        daysAgo: 20,
      },
    ],
  })),
  fx("PB27", "Thống kê lượt xem hồ sơ", ({ c, e }) => ({
    accounts: [
      c("viewed", "TALENT viewed by 2 employers in the last 30 days"),
      e("viewer", "EMPLOYER (verified) who views the profile during the test"),
      e("viewer-2", "EMPLOYER (verified) with a seeded view"),
    ],
    profileViews: [
      {
        viewer: "employer.pb27.viewer-2",
        talent: "candidate.pb27.viewed",
        daysAgo: 3,
      },
      {
        viewer: "employer.pb27.viewer",
        talent: "candidate.pb27.viewed",
        daysAgo: 12,
      },
    ],
  })),
  fx("PB28", "Hồ sơ công khai ứng viên", ({ c, e }) => ({
    accounts: [
      c("public", "TALENT, PUBLIC, phone set (must not be exposed)", {
        phone: "+84901110028",
      }),
      e("viewer", "EMPLOYER (verified) viewing the profile"),
    ],
  })),
  fx("PB29", "Tìm kiếm ứng viên", ({ c, e }) => ({
    accounts: [
      e("search", "EMPLOYER of a VERIFIED company (talent search allowed)"),
      c(
        "match-senior",
        "TALENT SENIOR, Vietnam, React, salary 3000–4000 — headline contains 'PB29Search'",
        {
          talent: {
            level: "SENIOR",
            country: "Vietnam",
            salary: [3000, 4000],
            skills: ["React", "TypeScript"],
            headline: "PB29Search Senior React Engineer",
          },
        },
      ),
      c(
        "match-mid",
        "TALENT MID, Vietnam, salary 6000–8000 (above a 5000 budget) — 'PB29Search'",
        {
          talent: {
            level: "MID",
            country: "Vietnam",
            salary: [6000, 8000],
            skills: ["React"],
            headline: "PB29Search Mid React Engineer",
          },
        },
      ),
      c(
        "paused",
        "PAUSED TALENT with 'PB29Search' headline — must not appear",
        { paused: true, talent: { headline: "PB29Search Paused Engineer" } },
      ),
      c("searcher", "TALENT: talent search refused (403)"),
    ],
  })),

  // ─── company & team ──────────────────────────────────────────────────────
  fx("PB30", "Onboarding employer", ({ c, e }) => ({
    accounts: [
      e(
        "no-company",
        "EMPLOYER without company → redirected to /employer/onboarding",
        { company: null },
      ),
      e(
        "has-company",
        "EMPLOYER already OWNER of a company (second onboarding refused)",
      ),
      c(
        "become-employer",
        "TALENT calling onboarding (promoted to EMPLOYER by design)",
        { talent: { profile: "minimal", cvs: 0 } },
      ),
      e("logo", "EMPLOYER without company; logo presign upload", {
        company: null,
      }),
    ],
  })),
  fx("PB31", "Cập nhật hồ sơ công ty", ({ e }) => ({
    accounts: [
      e("owner", "OWNER of verified company with empty about/benefits"),
      e("invalid", "OWNER; invalid LinkedIn URL / >15 benefits refused"),
    ],
  })),
  fx("PB32", "Xác minh công ty qua email tên miền", ({ e }) => ({
    accounts: [
      e(
        "unverified",
        "OWNER, company NOT_SUBMITTED, website https://pb32-verify.remotesea.test (OTP to hr@pb32-verify.remotesea.test)",
        {
          company: {
            verification: "NOT_SUBMITTED",
            website: "https://pb32-verify.remotesea.test",
          },
        },
      ),
      e(
        "mismatch",
        "OWNER, company NOT_SUBMITTED, website https://pb32-mismatch.remotesea.test (other domain refused)",
        {
          company: {
            verification: "NOT_SUBMITTED",
            website: "https://pb32-mismatch.remotesea.test",
          },
        },
      ),
      e(
        "otp-limit",
        "OWNER, company NOT_SUBMITTED, website https://pb32-otp.remotesea.test (wrong OTP attempts)",
        {
          company: {
            verification: "NOT_SUBMITTED",
            website: "https://pb32-otp.remotesea.test",
          },
        },
      ),
    ],
  })),
  fx("PB33", "Trang công ty công khai", ({ c, e }) => ({
    accounts: [
      e(
        "company",
        "OWNER of VERIFIED company with ACTIVE + DRAFT + CLOSED jobs and one published review",
      ),
      c(
        "reviewer",
        "TALENT who interviewed (CONFIRMED, past) and reviewed the company",
      ),
    ],
    jobs: [
      {
        key: "active",
        owner: "employer.pb33.company",
        title: "PB33 Visible Active Job",
        status: "ACTIVE",
      },
      {
        key: "draft",
        owner: "employer.pb33.company",
        title: "PB33 Hidden Draft Job",
        status: "DRAFT",
      },
      {
        key: "closed",
        owner: "employer.pb33.company",
        title: "PB33 Hidden Closed Job",
        status: "CLOSED",
      },
    ],
    applications: [
      {
        key: "app",
        talent: "candidate.pb33.reviewer",
        job: "active",
        status: "INTERVIEW",
        interview: { status: "CONFIRMED", when: "past" },
      },
    ],
    reviews: [{ app: "app", direction: "TALENT_TO_EMPLOYER", rating: 4 }],
  })),
  fx("PB34", "Employer dashboard", ({ c, e }) => ({
    accounts: [
      e(
        "owner",
        "OWNER: jobs ACTIVE×2, DRAFT (with stored Stripe session id), CLOSED; 2 unread applications; 1 interview in the next 7 days",
      ),
      e("recruiter", "RECRUITER member of the same company", {
        memberOf: { owner: "employer.pb34.owner", role: "RECRUITER" },
      }),
      c("applicant-1", "TALENT with an unread APPLIED application"),
      c(
        "applicant-2",
        "TALENT with an INTERVIEW application and a CONFIRMED interview in 3 days",
      ),
    ],
    jobs: [
      {
        key: "active-1",
        owner: "employer.pb34.owner",
        title: "PB34 Platform Engineer",
        status: "ACTIVE",
      },
      {
        key: "active-2",
        owner: "employer.pb34.owner",
        title: "PB34 Data Analyst",
        status: "ACTIVE",
        category: "Data",
      },
      {
        key: "draft",
        owner: "employer.pb34.owner",
        title: "PB34 Draft With Stripe Session",
        status: "DRAFT",
        stripeSessionId: "cs_test_qa_pb34_draft_unpaid",
      },
      {
        key: "closed",
        owner: "employer.pb34.owner",
        title: "PB34 Closed Role",
        status: "CLOSED",
      },
    ],
    applications: [
      {
        key: "unread",
        talent: "candidate.pb34.applicant-1",
        job: "active-1",
        status: "APPLIED",
        viewed: false,
      },
      {
        key: "interview",
        talent: "candidate.pb34.applicant-2",
        job: "active-2",
        status: "INTERVIEW",
        interview: { status: "CONFIRMED", when: "future" },
      },
    ],
  })),
  fx("PB35", "Mời thành viên", ({ e }) => ({
    accounts: [
      e(
        "owner",
        "OWNER of verified company; one PENDING invite already sent to employer.pb35.pending",
      ),
      e("recruiter", "RECRUITER member (non-owner cannot invite)", {
        memberOf: { owner: "employer.pb35.owner", role: "RECRUITER" },
      }),
      e("invitee", "EMPLOYER without company — target of the new invite", {
        company: null,
      }),
      e(
        "pending",
        "EMPLOYER without company with a PENDING invite (duplicate check)",
        { company: null },
      ),
    ],
    teamInvites: [
      {
        key: "pending",
        owner: "employer.pb35.owner",
        email: "employer.pb35.pending",
        role: "RECRUITER",
        status: "PENDING",
      },
    ],
  })),
  fx("PB36", "Chấp nhận lời mời", ({ e }) => ({
    accounts: [
      e("owner", "OWNER who invited employer.pb36.invitee as RECRUITER"),
      e(
        "invitee",
        "EMPLOYER without company holding a PENDING invite (token in team_invitations)",
        { company: null },
      ),
      e(
        "other",
        "Different EMPLOYER account: accepting someone else's invite refused",
        { company: null },
      ),
    ],
    teamInvites: [
      {
        key: "invite",
        owner: "employer.pb36.owner",
        email: "employer.pb36.invitee",
        role: "RECRUITER",
        status: "PENDING",
      },
    ],
  })),
  fx("PB37", "Danh sách thành viên", ({ e }) => ({
    accounts: [
      e(
        "owner",
        "OWNER; company has RECRUITER, HIRING_MANAGER, INTERVIEWER and one pending invite",
      ),
      e("recruiter", "RECRUITER member", {
        memberOf: { owner: "employer.pb37.owner", role: "RECRUITER" },
      }),
      e("hiring-manager", "HIRING_MANAGER member", {
        memberOf: { owner: "employer.pb37.owner", role: "HIRING_MANAGER" },
      }),
      e("interviewer", "INTERVIEWER member", {
        memberOf: { owner: "employer.pb37.owner", role: "INTERVIEWER" },
      }),
      e("invitee", "EMPLOYER without company with a pending invite", {
        company: null,
      }),
    ],
    teamInvites: [
      {
        key: "pending",
        owner: "employer.pb37.owner",
        email: "employer.pb37.invitee",
        role: "INTERVIEWER",
        status: "PENDING",
      },
    ],
  })),
  fx("PB38", "Thu hồi lời mời", ({ e }) => ({
    accounts: [
      e("owner", "OWNER with 2 PENDING invites (API revoke + UI revoke)"),
      e("recruiter", "RECRUITER member (cannot revoke)", {
        memberOf: { owner: "employer.pb38.owner", role: "RECRUITER" },
      }),
      e("invitee-1", "EMPLOYER without company, pending invite #1", {
        company: null,
      }),
      e("invitee-2", "EMPLOYER without company, pending invite #2", {
        company: null,
      }),
    ],
    teamInvites: [
      {
        key: "one",
        owner: "employer.pb38.owner",
        email: "employer.pb38.invitee-1",
        role: "RECRUITER",
        status: "PENDING",
      },
      {
        key: "two",
        owner: "employer.pb38.owner",
        email: "employer.pb38.invitee-2",
        role: "HIRING_MANAGER",
        status: "PENDING",
      },
    ],
  })),
  fx("PB39", "Đổi vai trò / chuyển OWNER", ({ e }) => ({
    accounts: [
      e("owner", "OWNER of company A"),
      e("recruiter", "RECRUITER in company A (role change target)", {
        memberOf: { owner: "employer.pb39.owner", role: "RECRUITER" },
      }),
      e(
        "hiring-manager",
        "HIRING_MANAGER in company A (non-owner, escalation refused)",
        { memberOf: { owner: "employer.pb39.owner", role: "HIRING_MANAGER" } },
      ),
      e(
        "transfer-owner",
        "OWNER of company B (ownership transfer is the test)",
      ),
      e("transfer-target", "RECRUITER in company B (becomes OWNER)", {
        memberOf: { owner: "employer.pb39.transfer-owner", role: "RECRUITER" },
      }),
    ],
  })),
  fx("PB40", "Xóa thành viên", ({ e }) => ({
    accounts: [
      e("owner", "OWNER (cannot remove self)"),
      e("member", "RECRUITER member to be removed", {
        memberOf: { owner: "employer.pb40.owner", role: "RECRUITER" },
      }),
      e("member-ui", "HIRING_MANAGER member removed through the UI", {
        memberOf: { owner: "employer.pb40.owner", role: "HIRING_MANAGER" },
      }),
    ],
  })),

  // ─── jobs ────────────────────────────────────────────────────────────────
  fx("PB41", "Tạo tin nháp", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER of verified company with no jobs"),
      e("no-company", "EMPLOYER without company (cannot create jobs)", {
        company: null,
      }),
      c("talent", "TALENT (cannot create jobs)"),
    ],
  })),
  fx("PB42", "Chỉnh sửa tin", ({ e }) => ({
    accounts: [
      e("owner", "OWNER with a DRAFT job and a REJECTED job (review note)"),
      e("other", "OWNER of another company (edit refused 403)"),
    ],
    jobs: [
      {
        key: "draft",
        owner: "employer.pb42.owner",
        title: "PB42 Draft Editable Job",
        status: "DRAFT",
      },
      {
        key: "rejected",
        owner: "employer.pb42.owner",
        title: "PB42 Rejected Job",
        status: "REJECTED",
        reviewNote: "Salary range missing from the description.",
      },
    ],
  })),
  fx("PB43", "Thanh toán Stripe", ({ c, e, a }) => ({
    accounts: [
      e(
        "owner",
        "OWNER (verified company) with a DRAFT job ready for checkout and an ACTIVE job",
      ),
      e("recruiter", "RECRUITER of the same company (checkout refused)", {
        memberOf: { owner: "employer.pb43.owner", role: "RECRUITER" },
      }),
      e(
        "unverified",
        "OWNER of a PENDING company with a DRAFT job (paid → PENDING_REVIEW)",
        { company: { verification: "PENDING" } },
      ),
      a("moderator", "ADMIN who approves the queued job (checkout → job-live)"),
      c("hire", "TALENT with CV who applies and is hired (apply → hire flow)"),
    ],
    jobs: [
      {
        key: "draft",
        owner: "employer.pb43.owner",
        title: "PB43 Draft Ready For Checkout",
        status: "DRAFT",
      },
      {
        key: "active",
        owner: "employer.pb43.owner",
        title: "PB43 Already Active Job",
        status: "ACTIVE",
      },
      {
        key: "unverified-draft",
        owner: "employer.pb43.unverified",
        title: "PB43 Unverified Company Draft",
        status: "DRAFT",
      },
    ],
  })),
  fx("PB44", "Tự động duyệt tin", ({ e }) => ({
    accounts: [
      e(
        "verified",
        "OWNER of VERIFIED company with a DRAFT job (paid → ACTIVE)",
      ),
      e(
        "unverified",
        "OWNER of PENDING company with a DRAFT job (paid → PENDING_REVIEW)",
        { company: { verification: "PENDING" } },
      ),
      e(
        "keyword",
        "OWNER of VERIFIED company; DRAFT job text contains a banned keyword (→ PENDING_REVIEW)",
      ),
    ],
    jobs: [
      {
        key: "verified",
        owner: "employer.pb44.verified",
        title: "PB44 Verified Company Job",
        status: "DRAFT",
        stripeSessionId: "cs_test_qa_pb44_verified",
      },
      {
        key: "unverified",
        owner: "employer.pb44.unverified",
        title: "PB44 Unverified Company Job",
        status: "DRAFT",
        stripeSessionId: "cs_test_qa_pb44_unverified",
      },
      {
        key: "keyword",
        owner: "employer.pb44.keyword",
        title: "PB44 Sales Associate",
        status: "DRAFT",
        stripeSessionId: "cs_test_qa_pb44_keyword",
        description: `${LONG_DESC} A registration fee is required before onboarding.`,
      },
    ],
  })),
  fx("PB45", "Đóng tin", ({ c, e }) => ({
    accounts: [
      e(
        "owner",
        "OWNER with ACTIVE (1 application), DRAFT and PENDING_REVIEW jobs",
      ),
      e("other", "OWNER of another company (close refused)"),
      c(
        "applicant",
        "TALENT with an application on the ACTIVE job (kept after close)",
      ),
      c("late", "TALENT who tries to apply after close (refused)"),
    ],
    jobs: [
      {
        key: "active",
        owner: "employer.pb45.owner",
        title: "PB45 Job To Close",
        status: "ACTIVE",
      },
      {
        key: "draft",
        owner: "employer.pb45.owner",
        title: "PB45 Draft Not Closable",
        status: "DRAFT",
      },
      {
        key: "pending",
        owner: "employer.pb45.owner",
        title: "PB45 Pending Not Closable",
        status: "PENDING_REVIEW",
      },
    ],
    applications: [
      {
        key: "app",
        talent: "candidate.pb45.applicant",
        job: "active",
        status: "REVIEWING",
      },
    ],
  })),
  fx("PB46", "Hết hạn tin (cron)", ({ e }) => ({
    accounts: [
      e(
        "owner",
        "OWNER with an ACTIVE job already past expiresAt (−1 day) and one expiring in +2 hours",
      ),
    ],
    jobs: [
      {
        key: "expired",
        owner: "employer.pb46.owner",
        title: "PB46 Past Expiry Job",
        status: "ACTIVE",
        expiresInHours: -24,
      },
      {
        key: "soon",
        owner: "employer.pb46.owner",
        title: "PB46 Expiring Soon Job",
        status: "ACTIVE",
        expiresInHours: 2,
      },
    ],
  })),
  fx("PB47", "Tìm kiếm & lọc việc làm", ({ c, e }) => ({
    accounts: [
      e(
        "owner",
        "OWNER with 4 ACTIVE jobs titled 'Pb47Search …' (varied type/level/country/salary) and 1 CLOSED",
      ),
      c("searcher", "TALENT searching while signed in"),
    ],
    jobs: [
      {
        key: "ft-senior",
        owner: "employer.pb47.owner",
        title: "Pb47Search Senior Backend Engineer",
        status: "ACTIVE",
        jobType: "FULL_TIME",
        level: "SENIOR",
        country: "Vietnam",
        salary: [4000, 6000],
      },
      {
        key: "contract-mid",
        owner: "employer.pb47.owner",
        title: "Pb47Search Contract Frontend Developer",
        status: "ACTIVE",
        jobType: "CONTRACT",
        level: "MID",
        country: "Singapore",
        salary: [2500, 3500],
      },
      {
        key: "pt-entry",
        owner: "employer.pb47.owner",
        title: "Pb47Search Part-time Data Intern",
        status: "ACTIVE",
        jobType: "PART_TIME",
        level: "ENTRY",
        country: "Vietnam",
        salary: [600, 900],
        category: "Data",
      },
      {
        key: "ft-lead",
        owner: "employer.pb47.owner",
        title: "Pb47Search Lead Product Designer",
        status: "ACTIVE",
        jobType: "FULL_TIME",
        level: "LEAD",
        country: "Thailand",
        salary: [5000, 7000],
        category: "Design",
      },
      {
        key: "closed",
        owner: "employer.pb47.owner",
        title: "Pb47Search Closed Job Hidden",
        status: "CLOSED",
      },
    ],
  })),
  fx("PB48", "Chi tiết tin tuyển dụng", ({ c, e }) => ({
    accounts: [
      e(
        "owner",
        "OWNER of VERIFIED company; ACTIVE job with skills, benefits and salary",
      ),
      c("viewer", "TALENT viewing the job (Apply + Save visible)"),
    ],
    jobs: [
      {
        key: "detail",
        owner: "employer.pb48.owner",
        title: "PB48 Detailed Fullstack Role",
        status: "ACTIVE",
        required: ["React", "Node.js"],
        optional: ["Docker"],
        benefits: ["Remote stipend", "13th month salary"],
        salary: [3000, 4500],
      },
    ],
  })),
  fx("PB49", "Lưu / bỏ lưu việc làm", ({ c, e }) => ({
    accounts: [
      c("saver", "TALENT with no saved jobs"),
      c("saved", "TALENT with 1 saved job (unsave / idempotency)"),
      e("owner", "OWNER with 2 ACTIVE jobs"),
    ],
    jobs: [
      {
        key: "one",
        owner: "employer.pb49.owner",
        title: "PB49 Saveable Job One",
        status: "ACTIVE",
      },
      {
        key: "two",
        owner: "employer.pb49.owner",
        title: "PB49 Saveable Job Two",
        status: "ACTIVE",
      },
    ],
    savedJobs: [["candidate.pb49.saved", "one"]],
  })),
  fx("PB50", "Điểm phù hợp (match score)", ({ c, e }) => ({
    accounts: [
      c("skills", "TALENT with React + TypeScript (2 of 3 required skills)", {
        talent: { skills: ["React", "TypeScript"] },
      }),
      c("no-skills", "TALENT with no skills (prompt to add skills)", {
        talent: { skills: [] },
      }),
      e("owner", "OWNER with ACTIVE job requiring React, TypeScript, Docker"),
    ],
    jobs: [
      {
        key: "match",
        owner: "employer.pb50.owner",
        title: "PB50 Match Score Role",
        status: "ACTIVE",
        required: ["React", "TypeScript", "Docker"],
      },
    ],
  })),
  fx("PB51", "Danh mục ngành nghề", ({ e }) => ({
    accounts: [
      e(
        "owner",
        "OWNER with ACTIVE jobs in Engineering and Data (category counts)",
      ),
    ],
    jobs: [
      {
        key: "eng",
        owner: "employer.pb51.owner",
        title: "PB51 Engineering Job",
        status: "ACTIVE",
        category: "Engineering",
      },
      {
        key: "data",
        owner: "employer.pb51.owner",
        title: "PB51 Data Job",
        status: "ACTIVE",
        category: "Data",
      },
    ],
  })),
  fx("PB52", "Gợi ý kỹ năng", ({ c }) => ({
    accounts: [
      c("tagger", "TALENT tagging skills from autocomplete", {
        talent: { skills: [] },
      }),
    ],
  })),

  // ─── applications ────────────────────────────────────────────────────────
  fx("PB53", "Ứng tuyển", ({ c, e }) => ({
    accounts: [
      c(
        "success",
        "TALENT, complete profile, CV uploaded, has NOT applied to the target job",
      ),
      c("duplicate", "TALENT who already APPLIED to the target job"),
      c("no-cv", "TALENT, complete profile, NO CV (must upload one to apply)", {
        talent: { cvs: 0 },
      }),
      c(
        "invalid",
        "TALENT with CV; invalid phone / cover letter > 5000 / bad CV file refused",
      ),
      c("profile-cv", "TALENT whose profile CV is used as the default resume"),
      c("multi-cv", "TALENT with 2 CV files (choose which to send)", {
        talent: { cvs: 2 },
      }),
      c("ui", "TALENT with CV; Playwright [Send application]"),
      e(
        "review",
        "OWNER of VERIFIED company: ACTIVE target job + CLOSED job (closed job refuses applications)",
      ),
    ],
    jobs: [
      {
        key: "open",
        owner: "employer.pb53.review",
        title: "PB53 Open Backend Role",
        status: "ACTIVE",
      },
      {
        key: "closed",
        owner: "employer.pb53.review",
        title: "PB53 Closed Role",
        status: "CLOSED",
      },
    ],
    applications: [
      {
        key: "duplicate",
        talent: "candidate.pb53.duplicate",
        job: "open",
        status: "APPLIED",
      },
    ],
  })),
  fx("PB54", "Chi tiết đơn ứng tuyển", ({ c, e }) => ({
    accounts: [
      c(
        "owner",
        "TALENT with a REVIEWING application (CV, cover letter, timeline APPLIED→REVIEWING)",
      ),
      c("other", "Another TALENT (IDOR target denied)"),
      e("company", "OWNER of the company"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb54.company",
        title: "PB54 Application Detail Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "app",
        talent: "candidate.pb54.owner",
        job: "job",
        status: "REVIEWING",
      },
    ],
  })),
  fx("PB55", "Rút đơn", ({ c, e }) => ({
    accounts: [
      c("applied", "TALENT with an APPLIED application (withdraw via API)"),
      c("ui", "TALENT with a REVIEWING application (withdraw via UI)"),
      c("final", "TALENT with an ACCEPTED application (withdraw refused)"),
      e("owner", "OWNER notified on withdrawal"),
    ],
    jobs: [
      {
        key: "a",
        owner: "employer.pb55.owner",
        title: "PB55 Withdraw Job A",
        status: "ACTIVE",
      },
      {
        key: "b",
        owner: "employer.pb55.owner",
        title: "PB55 Withdraw Job B",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "applied",
        talent: "candidate.pb55.applied",
        job: "a",
        status: "APPLIED",
      },
      { key: "ui", talent: "candidate.pb55.ui", job: "b", status: "REVIEWING" },
      {
        key: "final",
        talent: "candidate.pb55.final",
        job: "a",
        status: "ACCEPTED",
        offer: true,
        interview: { status: "CONFIRMED", when: "past" },
      },
    ],
  })),
  fx("PB56", "Phản hồi offer", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER who sends offers"),
      c(
        "interview",
        "TALENT in INTERVIEW (employer sends OFFER during the test)",
      ),
      c("offered-accept", "TALENT with OFFERED application (accept)"),
      c(
        "offered-decline",
        "TALENT with OFFERED application (decline with reason)",
      ),
      c("outsider", "TALENT not on the application (respond refused)"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb56.owner",
        title: "PB56 Offer Role",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "interview",
        talent: "candidate.pb56.interview",
        job: "job",
        status: "INTERVIEW",
        interview: { status: "CONFIRMED", when: "past" },
      },
      {
        key: "accept",
        talent: "candidate.pb56.offered-accept",
        job: "job",
        status: "OFFERED",
        offer: true,
        interview: { status: "CONFIRMED", when: "past" },
      },
      {
        key: "decline",
        talent: "candidate.pb56.offered-decline",
        job: "job",
        status: "OFFERED",
        offer: true,
        interview: { status: "CONFIRMED", when: "past" },
      },
    ],
  })),
  fx("PB57", "Danh sách ứng viên (applicants)", ({ c, e }) => ({
    accounts: [
      e(
        "owner",
        "OWNER; job has 3 applicants (APPLIED, REVIEWING, SHORTLISTED)",
      ),
      e("other", "OWNER of another company (listing refused)"),
      c("applicant-1", "TALENT APPLIED"),
      c("applicant-2", "TALENT REVIEWING"),
      c(
        "formula",
        "TALENT SHORTLISTED whose name starts with '=' (CSV formula-injection check)",
        { name: '=HYPERLINK("x") Formula QA (PB57)' },
      ),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb57.owner",
        title: "PB57 Applicants Panel Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "a1",
        talent: "candidate.pb57.applicant-1",
        job: "job",
        status: "APPLIED",
      },
      {
        key: "a2",
        talent: "candidate.pb57.applicant-2",
        job: "job",
        status: "REVIEWING",
      },
      {
        key: "a3",
        talent: "candidate.pb57.formula",
        job: "job",
        status: "SHORTLISTED",
      },
    ],
  })),
  fx("PB58", "Cập nhật trạng thái pipeline", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER moving applications"),
      e("interviewer", "INTERVIEWER member (status change refused)", {
        memberOf: { owner: "employer.pb58.owner", role: "INTERVIEWER" },
      }),
      c("applied", "TALENT APPLIED (APPLIED→OFFERED refused)"),
      c("reviewing", "TALENT REVIEWING (→SHORTLISTED→INTERVIEW)"),
      c("reject", "TALENT REVIEWING (reject requires reason)"),
      c("ui", "TALENT APPLIED (UI status move)"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb58.owner",
        title: "PB58 Pipeline Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "applied",
        talent: "candidate.pb58.applied",
        job: "job",
        status: "APPLIED",
      },
      {
        key: "reviewing",
        talent: "candidate.pb58.reviewing",
        job: "job",
        status: "REVIEWING",
      },
      {
        key: "reject",
        talent: "candidate.pb58.reject",
        job: "job",
        status: "REVIEWING",
      },
      { key: "ui", talent: "candidate.pb58.ui", job: "job", status: "APPLIED" },
    ],
  })),
  fx("PB59", "Cập nhật hàng loạt", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER; job with applications APPLIED×2, OFFERED, ACCEPTED"),
      e(
        "other",
        "OWNER of another company with one APPLIED application (must not be touched)",
      ),
      c("applied-1", "TALENT APPLIED"),
      c("applied-2", "TALENT APPLIED"),
      c("offered", "TALENT OFFERED"),
      c("accepted", "TALENT ACCEPTED (not eligible for bulk move)"),
      c("foreign", "TALENT applied to the other company"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb59.owner",
        title: "PB59 Bulk Action Job",
        status: "ACTIVE",
      },
      {
        key: "foreign",
        owner: "employer.pb59.other",
        title: "PB59 Other Company Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "a1",
        talent: "candidate.pb59.applied-1",
        job: "job",
        status: "APPLIED",
      },
      {
        key: "a2",
        talent: "candidate.pb59.applied-2",
        job: "job",
        status: "APPLIED",
      },
      {
        key: "off",
        talent: "candidate.pb59.offered",
        job: "job",
        status: "OFFERED",
        offer: true,
        interview: { status: "CONFIRMED", when: "past" },
      },
      {
        key: "acc",
        talent: "candidate.pb59.accepted",
        job: "job",
        status: "ACCEPTED",
        offer: true,
        interview: { status: "CONFIRMED", when: "past" },
      },
      {
        key: "foreign",
        talent: "candidate.pb59.foreign",
        job: "foreign",
        status: "APPLIED",
      },
    ],
  })),

  // ─── interviews & evaluation ─────────────────────────────────────────────
  fx("PB60", "Đề xuất lịch phỏng vấn", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER proposing interviews"),
      e("interviewer", "INTERVIEWER member assigned to run the interview", {
        memberOf: { owner: "employer.pb60.owner", role: "INTERVIEWER" },
      }),
      c(
        "interview",
        "TALENT in INTERVIEW status, no interview yet (propose via API)",
      ),
      c("ui", "TALENT in INTERVIEW status, no interview yet (propose via UI)"),
      c("applied", "TALENT in APPLIED status (propose refused)"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb60.owner",
        title: "PB60 Interview Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "interview",
        talent: "candidate.pb60.interview",
        job: "job",
        status: "INTERVIEW",
      },
      {
        key: "ui",
        talent: "candidate.pb60.ui",
        job: "job",
        status: "INTERVIEW",
      },
      {
        key: "applied",
        talent: "candidate.pb60.applied",
        job: "job",
        status: "APPLIED",
      },
    ],
  })),
  fx("PB61", "Xác nhận lịch phỏng vấn", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER who proposed the interviews"),
      c("proposed", "TALENT with a PROPOSED interview (2 future slots)"),
      c("ui", "TALENT with a PROPOSED interview (UI confirm)"),
      c("other", "TALENT not on the interview (confirm refused)"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb61.owner",
        title: "PB61 Confirm Interview Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "proposed",
        talent: "candidate.pb61.proposed",
        job: "job",
        status: "INTERVIEW",
        interview: { status: "PROPOSED", when: "future" },
      },
      {
        key: "ui",
        talent: "candidate.pb61.ui",
        job: "job",
        status: "INTERVIEW",
        interview: { status: "PROPOSED", when: "future" },
      },
    ],
  })),
  fx("PB62", "Hủy lịch phỏng vấn", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER cancelling interviews"),
      c("confirmed", "TALENT with a CONFIRMED future interview (API cancel)"),
      c("ui", "TALENT with a CONFIRMED future interview (UI cancel)"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb62.owner",
        title: "PB62 Cancel Interview Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "confirmed",
        talent: "candidate.pb62.confirmed",
        job: "job",
        status: "INTERVIEW",
        interview: { status: "CONFIRMED", when: "future" },
      },
      {
        key: "ui",
        talent: "candidate.pb62.ui",
        job: "job",
        status: "INTERVIEW",
        interview: { status: "CONFIRMED", when: "future" },
      },
    ],
  })),
  fx("PB63", "Tải .ics", ({ c, e }) => ({
    accounts: [
      c(
        "confirmed",
        "TALENT with a CONFIRMED future interview with meeting URL",
      ),
      e("owner", "OWNER of the job"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb63.owner",
        title: "PB63 Calendar Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "app",
        talent: "candidate.pb63.confirmed",
        job: "job",
        status: "INTERVIEW",
        interview: {
          status: "CONFIRMED",
          when: "future",
          meetingUrl: "https://meet.google.com/qa-pb63-ics",
        },
      },
    ],
  })),
  fx("PB64", "Scorecard", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER of the company"),
      e("interviewer", "INTERVIEWER member assigned to both interviews", {
        memberOf: { owner: "employer.pb64.owner", role: "INTERVIEWER" },
      }),
      c(
        "interviewed",
        "TALENT, INTERVIEW with CONFIRMED past interview, no scorecard yet",
      ),
      c(
        "scored",
        "TALENT already scored by the interviewer for round 1 (duplicate refused)",
      ),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb64.owner",
        title: "PB64 Scorecard Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "interviewed",
        talent: "candidate.pb64.interviewed",
        job: "job",
        status: "INTERVIEW",
        interview: {
          status: "CONFIRMED",
          when: "past",
          interviewer: "employer.pb64.interviewer",
        },
      },
      {
        key: "scored",
        talent: "candidate.pb64.scored",
        job: "job",
        status: "INTERVIEW",
        interview: {
          status: "CONFIRMED",
          when: "past",
          interviewer: "employer.pb64.interviewer",
        },
      },
    ],
    scorecards: [{ app: "scored", author: "employer.pb64.interviewer" }],
  })),
  fx("PB65", "Tổng hợp scorecard", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER reading the scorecard summary"),
      e("interviewer-1", "INTERVIEWER #1 (scorecard submitted)", {
        memberOf: { owner: "employer.pb65.owner", role: "INTERVIEWER" },
      }),
      e("interviewer-2", "HIRING_MANAGER #2 (scorecard submitted)", {
        memberOf: { owner: "employer.pb65.owner", role: "HIRING_MANAGER" },
      }),
      c("scored", "TALENT with 2 scorecards from 2 interviewers"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb65.owner",
        title: "PB65 Scorecard Summary Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "app",
        talent: "candidate.pb65.scored",
        job: "job",
        status: "INTERVIEW",
        interview: {
          status: "CONFIRMED",
          when: "past",
          interviewer: "employer.pb65.interviewer-1",
        },
      },
    ],
    scorecards: [
      { app: "app", author: "employer.pb65.interviewer-1" },
      { app: "app", author: "employer.pb65.interviewer-2" },
    ],
  })),
  fx("PB66", "Phân tích CV bằng AI", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER who triggers AI analysis (needs real LLM)"),
      e(
        "interviewer",
        "INTERVIEWER member: may read cached analysis, cannot trigger",
        { memberOf: { owner: "employer.pb66.owner", role: "INTERVIEWER" } },
      ),
      c("cv", "TALENT applied WITH a real PDF CV"),
      c("no-cv", "TALENT applied WITHOUT CV (CV_ANALYSIS_NO_RESUME)", {
        talent: { cvs: 0 },
      }),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb66.owner",
        title: "PB66 Senior Node.js Engineer",
        status: "ACTIVE",
        required: ["Node.js", "TypeScript", "PostgreSQL"],
      },
    ],
    applications: [
      {
        key: "cv",
        talent: "candidate.pb66.cv",
        job: "job",
        status: "REVIEWING",
        interview: {
          status: "PROPOSED",
          when: "future",
          interviewer: "employer.pb66.interviewer",
        },
      },
      {
        key: "no-cv",
        talent: "candidate.pb66.no-cv",
        job: "job",
        status: "REVIEWING",
        withCv: false,
      },
    ],
  })),
  fx("PB67", "Chạy lại phân tích CV", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER who regenerates the analysis"),
      c("cv", "TALENT applied with a real PDF CV"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb67.owner",
        title: "PB67 Data Engineer",
        status: "ACTIVE",
        required: ["Python", "SQL"],
      },
    ],
    applications: [
      {
        key: "cv",
        talent: "candidate.pb67.cv",
        job: "job",
        status: "REVIEWING",
      },
    ],
  })),
  fx("PB68", "Nhắn tin theo đơn", ({ c, e }) => ({
    accounts: [
      c(
        "applicant",
        "TALENT with a REVIEWING application and 2 messages exchanged",
      ),
      e("owner", "OWNER of the job (other side of the thread)"),
      c("outsider", "TALENT not on the application (read/post refused)"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb68.owner",
        title: "PB68 Messaging Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "app",
        talent: "candidate.pb68.applicant",
        job: "job",
        status: "REVIEWING",
      },
    ],
    messages: [
      {
        app: "app",
        from: "employer.pb68.owner",
        body: "Hi! Thanks for applying — are you available for a short call this week?",
      },
      {
        app: "app",
        from: "candidate.pb68.applicant",
        body: "Yes, Thursday afternoon works for me.",
      },
    ],
  })),
  fx("PB69", "Ghi chú nội bộ", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER who adds internal notes"),
      e("recruiter", "RECRUITER colleague (sees notes)", {
        memberOf: { owner: "employer.pb69.owner", role: "RECRUITER" },
      }),
      c("applicant", "TALENT (must not see notes); one note already seeded"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb69.owner",
        title: "PB69 Internal Notes Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "app",
        talent: "candidate.pb69.applicant",
        job: "job",
        status: "SHORTLISTED",
      },
    ],
    comments: [
      {
        app: "app",
        author: "employer.pb69.recruiter",
        body: "Strong portfolio; check availability for March.",
      },
    ],
  })),
  fx("PB70", "Điều kiện đánh giá", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER (both review directions)"),
      c(
        "future",
        "TALENT with a CONFIRMED interview in the FUTURE (not eligible)",
      ),
      c("past", "TALENT with a CONFIRMED interview in the PAST (eligible)"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb70.owner",
        title: "PB70 Review Eligibility Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "future",
        talent: "candidate.pb70.future",
        job: "job",
        status: "INTERVIEW",
        interview: { status: "CONFIRMED", when: "future" },
      },
      {
        key: "past",
        talent: "candidate.pb70.past",
        job: "job",
        status: "INTERVIEW",
        interview: { status: "CONFIRMED", when: "past" },
      },
    ],
  })),
  fx("PB71", "Viết đánh giá", ({ c, e }) => ({
    accounts: [
      c("eligible", "TALENT, CONFIRMED past interview, no review yet"),
      c(
        "reviewed",
        "TALENT who already reviewed the company (second review refused)",
      ),
      e("owner", "OWNER, eligible to review the talent (EMPLOYER_TO_TALENT)"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb71.owner",
        title: "PB71 Review Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "eligible",
        talent: "candidate.pb71.eligible",
        job: "job",
        status: "INTERVIEW",
        interview: { status: "CONFIRMED", when: "past" },
      },
      {
        key: "reviewed",
        talent: "candidate.pb71.reviewed",
        job: "job",
        status: "INTERVIEW",
        interview: { status: "CONFIRMED", when: "past" },
      },
    ],
    reviews: [{ app: "reviewed", direction: "TALENT_TO_EMPLOYER", rating: 5 }],
  })),
  fx("PB72", "Đánh giá công khai", ({ c, e }) => ({
    accounts: [
      c("reviewed", "PUBLIC TALENT with 3 published reviews (5, 4, 2 stars)"),
      e("owner", "OWNER who wrote the 3 reviews (3 jobs)"),
    ],
    jobs: [
      {
        key: "a",
        owner: "employer.pb72.owner",
        title: "PB72 Review Job A",
        status: "ACTIVE",
      },
      {
        key: "b",
        owner: "employer.pb72.owner",
        title: "PB72 Review Job B",
        status: "ACTIVE",
      },
      {
        key: "c",
        owner: "employer.pb72.owner",
        title: "PB72 Review Job C",
        status: "CLOSED",
      },
    ],
    applications: [
      {
        key: "a",
        talent: "candidate.pb72.reviewed",
        job: "a",
        status: "INTERVIEW",
        interview: { status: "CONFIRMED", when: "past" },
      },
      {
        key: "b",
        talent: "candidate.pb72.reviewed",
        job: "b",
        status: "INTERVIEW",
        interview: { status: "CONFIRMED", when: "past" },
      },
      {
        key: "c",
        talent: "candidate.pb72.reviewed",
        job: "c",
        status: "REJECTED",
        rejectionReason: "Role closed.",
        interview: { status: "CONFIRMED", when: "past" },
      },
    ],
    reviews: [
      { app: "a", direction: "EMPLOYER_TO_TALENT", rating: 5 },
      { app: "b", direction: "EMPLOYER_TO_TALENT", rating: 4 },
      { app: "c", direction: "EMPLOYER_TO_TALENT", rating: 2 },
    ],
  })),

  // ─── notifications & alerts ──────────────────────────────────────────────
  fx("PB73", "Thông báo trong ứng dụng", ({ c, e }) => ({
    accounts: [
      c(
        "inbox",
        "TALENT with 5 notifications (3 unread, 2 read), newest first",
        { notifications: { unread: 3, read: 2 } },
      ),
      e("inbox", "EMPLOYER with 2 unread notifications", {
        notifications: { unread: 2, read: 0 },
      }),
    ],
  })),
  fx("PB74", "Số thông báo chưa đọc", ({ c }) => ({
    accounts: [
      c("unread", "TALENT with exactly 3 unread notifications", {
        notifications: { unread: 3, read: 1 },
      }),
      c("zero", "TALENT with only read notifications (badge hidden)", {
        notifications: { unread: 0, read: 2 },
      }),
    ],
  })),
  fx("PB75", "Đánh dấu đã đọc", ({ c }) => ({
    accounts: [
      c("reader", "TALENT with 4 unread notifications", {
        notifications: { unread: 4, read: 0 },
      }),
      c("other", "TALENT whose notification id is the IDOR target", {
        notifications: { unread: 1, read: 0 },
      }),
    ],
  })),
  fx("PB76", "Tạo cảnh báo việc làm", ({ c, e }) => ({
    accounts: [
      c("alerts", "TALENT with no job alerts"),
      c("ui", "TALENT with no job alerts (UI create)"),
      e("forbidden", "EMPLOYER: alert creation forbidden"),
    ],
  })),
  fx("PB77", "Quản lý cảnh báo", ({ c }) => ({
    accounts: [
      c("alerts", "TALENT with 2 alerts (one active, one paused)"),
      c("other", "TALENT who must not modify the alerts above"),
    ],
    alerts: [
      {
        user: "candidate.pb77.alerts",
        name: "PB77 Active React alert",
        keywords: "react",
        active: true,
        frequency: "DAILY",
      },
      {
        user: "candidate.pb77.alerts",
        name: "PB77 Paused Data alert",
        keywords: "data",
        active: false,
        frequency: "WEEKLY",
      },
    ],
  })),
  fx("PB78", "Gửi email cảnh báo (cron)", ({ c, e }) => ({
    accounts: [
      c(
        "immediate",
        "TALENT with an ACTIVE IMMEDIATE alert for keyword 'pb78match'",
      ),
      c("paused", "TALENT with a PAUSED alert for the same keyword (no email)"),
      e(
        "owner",
        "OWNER with a matching ACTIVE job ('Pb78match …') and a non-matching one",
      ),
    ],
    jobs: [
      {
        key: "match",
        owner: "employer.pb78.owner",
        title: "Pb78match Remote Support Engineer",
        status: "ACTIVE",
        age: 0,
      },
      {
        key: "nomatch",
        owner: "employer.pb78.owner",
        title: "PB78 Unrelated Marketing Role",
        status: "ACTIVE",
        age: 0,
        category: "Marketing",
      },
    ],
    alerts: [
      {
        user: "candidate.pb78.immediate",
        name: "PB78 match alert",
        keywords: "pb78match",
        active: true,
        frequency: "IMMEDIATE",
      },
      {
        user: "candidate.pb78.paused",
        name: "PB78 paused alert",
        keywords: "pb78match",
        active: false,
        frequency: "IMMEDIATE",
      },
    ],
  })),
  fx("PB79", "Mời ứng viên ứng tuyển", ({ c, e }) => ({
    accounts: [
      e("owner", "OWNER with ACTIVE and DRAFT jobs"),
      c("target", "PUBLIC TALENT not yet invited"),
      c("invited", "TALENT with a PENDING invitation (accept/decline)"),
      c("other", "TALENT who cannot respond to someone else's invitation"),
    ],
    jobs: [
      {
        key: "active",
        owner: "employer.pb79.owner",
        title: "PB79 Invite Active Job",
        status: "ACTIVE",
      },
      {
        key: "draft",
        owner: "employer.pb79.owner",
        title: "PB79 Invite Draft Job",
        status: "DRAFT",
      },
    ],
    jobInvitations: [
      { job: "active", talent: "candidate.pb79.invited", status: "PENDING" },
    ],
  })),
  fx("PB80", "Khởi tạo thanh toán", ({ e }) => ({
    accounts: [
      e("owner", "OWNER with a DRAFT job (plan selection + checkout)"),
    ],
    jobs: [
      {
        key: "draft",
        owner: "employer.pb80.owner",
        title: "PB80 Draft Plan Job",
        status: "DRAFT",
      },
    ],
  })),
  fx("PB81", "Webhook Stripe", ({ e }) => ({
    accounts: [
      e("owner", "OWNER with a DRAFT job carrying a Stripe test session id"),
    ],
    jobs: [
      {
        key: "draft",
        owner: "employer.pb81.owner",
        title: "PB81 Webhook Job",
        status: "DRAFT",
        stripeSessionId: "cs_test_qa_pb81_webhook",
      },
    ],
  })),
  fx("PB82", "Salary insights", ({ e }) => ({
    accounts: [
      e(
        "owner",
        "OWNER with 3 ACTIVE Data/MID jobs (1500–2500, 2000–3000, 2500–3500 USD)",
      ),
    ],
    jobs: [
      {
        key: "a",
        owner: "employer.pb82.owner",
        title: "PB82 Data Analyst A",
        status: "ACTIVE",
        category: "Data",
        level: "MID",
        salary: [1500, 2500],
      },
      {
        key: "b",
        owner: "employer.pb82.owner",
        title: "PB82 Data Analyst B",
        status: "ACTIVE",
        category: "Data",
        level: "MID",
        salary: [2000, 3000],
      },
      {
        key: "c",
        owner: "employer.pb82.owner",
        title: "PB82 Data Analyst C",
        status: "ACTIVE",
        category: "Data",
        level: "MID",
        salary: [2500, 3500],
      },
    ],
  })),

  // ─── admin ───────────────────────────────────────────────────────────────
  fx("PB83", "Admin xác minh nhà tuyển dụng", ({ c, e, a }) => ({
    accounts: [
      a("verifier", "ADMIN verifying companies"),
      e(
        "pending",
        "OWNER of a PENDING company with an uploaded verification document",
        { company: { verification: "PENDING", document: true } },
      ),
      e("pending-ui", "OWNER of a PENDING company (UI [Verify])", {
        company: { verification: "PENDING", document: true },
      }),
      c("talent", "TALENT: /admin routes → 403"),
      e("employer", "EMPLOYER: /admin routes → 403"),
    ],
  })),
  fx("PB84", "Đình chỉ nhà tuyển dụng", ({ e, a }) => ({
    accounts: [
      a("moderator", "ADMIN suspending companies"),
      e(
        "target",
        "OWNER of VERIFIED company with an ACTIVE job (suspended in the test)",
      ),
      e(
        "target-ui",
        "OWNER of VERIFIED company with an ACTIVE job (UI suspend)",
      ),
    ],
    jobs: [
      {
        key: "live",
        owner: "employer.pb84.target",
        title: "PB84 Job Hidden On Suspend",
        status: "ACTIVE",
      },
      {
        key: "live-ui",
        owner: "employer.pb84.target-ui",
        title: "PB84 UI Suspend Job",
        status: "ACTIVE",
      },
    ],
  })),
  fx("PB85", "Hàng đợi kiểm duyệt", ({ c, e, a }) => ({
    accounts: [
      a("reviewer", "ADMIN reading the moderation queue"),
      e(
        "pending-job",
        "OWNER of PENDING company with a paid PENDING_REVIEW job",
        { company: { verification: "PENDING" } },
      ),
      c("talent", "TALENT: queue access refused"),
    ],
    jobs: [
      {
        key: "queued",
        owner: "employer.pb85.pending-job",
        title: "PB85 Queued Job",
        status: "PENDING_REVIEW",
        plan: "FEATURED",
      },
    ],
  })),
  fx("PB86", "Duyệt / từ chối tin", ({ e, a }) => ({
    accounts: [
      a("moderator", "ADMIN approving/rejecting"),
      e("owner", "OWNER with 3 PENDING_REVIEW jobs (approve, reject, UI)", {
        company: { verification: "PENDING" },
      }),
    ],
    jobs: [
      {
        key: "approve",
        owner: "employer.pb86.owner",
        title: "PB86 Job To Approve",
        status: "PENDING_REVIEW",
      },
      {
        key: "reject",
        owner: "employer.pb86.owner",
        title: "PB86 Job To Reject",
        status: "PENDING_REVIEW",
      },
      {
        key: "ui",
        owner: "employer.pb86.owner",
        title: "PB86 Job For UI Queue",
        status: "PENDING_REVIEW",
      },
    ],
  })),
  fx("PB87", "AI risk advisory", ({ e, a }) => ({
    accounts: [
      a("moderator", "ADMIN viewing AI risk (needs real LLM)"),
      e(
        "owner",
        "OWNER of PENDING company with a suspicious PENDING_REVIEW job",
        { company: { verification: "PENDING" } },
      ),
    ],
    jobs: [
      {
        key: "risky",
        owner: "employer.pb87.owner",
        title: "PB87 Easy Money Online Assistant",
        status: "PENDING_REVIEW",
        description: `${LONG_DESC} Earn 5000 USD per week with no experience. Contact us on Telegram only and send a deposit to reserve your seat.`,
      },
    ],
  })),
  fx("PB88", "Báo cáo tin vi phạm", ({ c, e }) => ({
    accounts: [
      c("reporter", "TALENT who has not reported the job"),
      c(
        "duplicate",
        "TALENT with an OPEN report on the job (duplicate refused)",
      ),
      e("owner", "OWNER of the reported ACTIVE job"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb88.owner",
        title: "PB88 Reportable Job",
        status: "ACTIVE",
      },
    ],
    reports: [
      {
        job: "job",
        reporter: "candidate.pb88.duplicate",
        status: "OPEN",
        reason: "MISLEADING",
      },
    ],
  })),
  fx("PB89", "Xử lý báo cáo", ({ c, e, a }) => ({
    accounts: [
      a("moderator", "ADMIN resolving / dismissing reports"),
      e("owner", "OWNER with 3 ACTIVE jobs, each with an OPEN report"),
      c("reporter", "TALENT who filed the reports"),
    ],
    jobs: [
      {
        key: "resolve",
        owner: "employer.pb89.owner",
        title: "PB89 Job Report To Resolve",
        status: "ACTIVE",
      },
      {
        key: "dismiss",
        owner: "employer.pb89.owner",
        title: "PB89 Job Report To Dismiss",
        status: "ACTIVE",
      },
      {
        key: "ui",
        owner: "employer.pb89.owner",
        title: "PB89 Job Report For UI",
        status: "ACTIVE",
      },
    ],
    reports: [
      {
        job: "resolve",
        reporter: "candidate.pb89.reporter",
        status: "OPEN",
        reason: "SCAM",
      },
      {
        job: "dismiss",
        reporter: "candidate.pb89.reporter",
        status: "OPEN",
        reason: "OTHER",
      },
      {
        job: "ui",
        reporter: "candidate.pb89.reporter",
        status: "OPEN",
        reason: "ILLEGAL_FEE",
      },
    ],
  })),
  fx("PB90", "Danh sách người dùng", ({ c, e, a }) => ({
    accounts: [
      a("viewer", "ADMIN listing/searching users"),
      c("searchable", "TALENT named for search ('PB90 Searchable')", {
        name: "PB90 Searchable Talent",
      }),
      e("searchable", "EMPLOYER named for search ('PB90 Searchable')", {
        name: "PB90 Searchable Employer",
      }),
      c("banned", "BANNED TALENT (status filter)", {
        banned: true,
        loginExpected: "refused",
      }),
    ],
  })),
  fx("PB91", "Khóa / mở khóa", ({ c, a }) => ({
    accounts: [
      a("moderator", "ADMIN banning/unbanning"),
      c("target", "ACTIVE TALENT (ban is the test)"),
      c("banned", "BANNED TALENT (unban restores login)", {
        banned: true,
        loginExpected: "refused",
      }),
      c("token", "ACTIVE TALENT; ban then reuse the old token (401)"),
      c("ui", "ACTIVE TALENT (UI ban)"),
    ],
  })),
  fx("PB92", "Đổi vai trò người dùng", ({ c, e, a }) => ({
    accounts: [
      a("moderator", "ADMIN changing roles"),
      c("target", "TALENT to become EMPLOYER (reset restores TALENT)"),
      c("token", "TALENT; role change then reuse the old token (401)"),
      c("ui", "TALENT (UI role change)"),
      e("non-admin", "EMPLOYER: role change refused (privilege escalation)"),
    ],
  })),
  fx("PB93", "Nhật ký quản trị", ({ a }) => ({
    accounts: [
      a(
        "auditor",
        "ADMIN reading the audit log (rows are written by PB83–PB92 actions; append-only)",
      ),
    ],
  })),

  // ─── AI assistant ────────────────────────────────────────────────────────
  fx("PB94", "Trợ lý AI", ({ c, e }) => ({
    accounts: [
      c("chat", "TALENT asking the AI assistant (needs AI service + LLM)"),
      e("recruiter", "OWNER asking about its own application (tool use)"),
      e("other", "OWNER of another company (gets no data about it)"),
      c("applicant", "TALENT who applied to employer.pb94.recruiter's job"),
    ],
    jobs: [
      {
        key: "job",
        owner: "employer.pb94.recruiter",
        title: "PB94 AI Tool-use Job",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "app",
        talent: "candidate.pb94.applicant",
        job: "job",
        status: "SHORTLISTED",
      },
    ],
  })),
  fx("PB95", "Hội thoại nhiều lượt", ({ c }) => ({
    accounts: [c("chat", "TALENT continuing one AI conversation")],
  })),
  fx("PB96", "Lịch sử hội thoại AI", ({ c }) => ({
    accounts: [
      c("chat", "TALENT with AI conversations (history list)"),
      c("other", "TALENT who must not read the conversation"),
    ],
  })),

  // ─── cross-cutting ───────────────────────────────────────────────────────
  fx(
    "XC-SEC",
    "Security sweeps (RBAC, IDOR, XSS, SQLi, JWT, exposure)",
    ({ c, e, a }) => ({
      accounts: [
        c("talent", "TALENT used by RBAC/mass-assignment/XSS sweeps"),
        e("owner", "OWNER of VERIFIED company used by RBAC sweeps"),
        a("admin", "ADMIN used by RBAC sweeps"),
      ],
      jobs: [
        {
          key: "job",
          owner: "employer.xc-sec.owner",
          title: "XC-SEC Search Target Job",
          status: "ACTIVE",
        },
      ],
    }),
  ),
  fx("XC-UI", "UI smoke routes", ({ c, e, a }) => ({
    accounts: [
      c(
        "talent",
        "TALENT with applications, saved jobs, alerts, notifications, profile views",
      ),
      e(
        "owner",
        "OWNER of VERIFIED company with jobs, applicants and interviews",
      ),
      a("admin", "ADMIN for /admin pages"),
    ],
    jobs: [
      {
        key: "a",
        owner: "employer.xc-ui.owner",
        title: "XC-UI Smoke Job A",
        status: "ACTIVE",
      },
      {
        key: "b",
        owner: "employer.xc-ui.owner",
        title: "XC-UI Smoke Job B",
        status: "ACTIVE",
      },
    ],
    applications: [
      {
        key: "a",
        talent: "candidate.xc-ui.talent",
        job: "a",
        status: "INTERVIEW",
        interview: { status: "CONFIRMED", when: "future" },
      },
      {
        key: "b",
        talent: "candidate.xc-ui.talent",
        job: "b",
        status: "APPLIED",
      },
    ],
    savedJobs: [["candidate.xc-ui.talent", "b"]],
    alerts: [
      {
        user: "candidate.xc-ui.talent",
        name: "XC-UI alert",
        keywords: "engineer",
        active: true,
      },
    ],
    profileViews: [
      {
        viewer: "employer.xc-ui.owner",
        talent: "candidate.xc-ui.talent",
        daysAgo: 1,
      },
    ],
  })),
];

for (const f of FIXTURES)
  for (const a of f.accounts)
    if (a.notifications === undefined && a.local.startsWith("candidate.xc-ui"))
      a.notifications = { unread: 2, read: 1 };

export const fixtureById = new Map(FIXTURES.map((f) => [f.id, f]));
export const accountIndex = new Map(
  FIXTURES.flatMap((f) =>
    f.accounts.map((a) => [a.local, { fixture: f, account: a }] as const),
  ),
);
