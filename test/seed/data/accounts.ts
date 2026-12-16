// Every account the QA seed owns. Emails are on remotesea.test (RFC 2606
// reserved, never deliverable). The `key` is the stable handle used across
// the catalog and in docs/qa/TEST_ACCOUNTS.md.
import type {
  CompanyMemberRole,
  ExperienceLevel,
  TalentVerificationStatus,
  TalentVisibility,
  UserRole,
} from "@prisma/client";
import { qaId, qaSlug, testEmail } from "../lib/ids";

export interface AccountDef {
  key: string;
  local: string; // email local part
  role: UserRole;
  name: string;
  emailVerified: boolean;
  isPaused?: boolean;
  banned?: boolean;
  phone?: string;
  language?: string;
  region?: string;
  purpose: string;
}

export interface TalentDef {
  account: string;
  /** "minimal" = slug only, what registration itself creates (PB01 AC4.3). */
  minimal?: boolean;
  headline?: string;
  bio?: string;
  location?: string;
  country?: string;
  timezone?: string;
  yearsExperience?: number;
  level: ExperienceLevel;
  cv?: string; // fixture file name under uploads/resume/<userId>/
  portfolioUrl?: string;
  githubUrl?: string;
  linkedinUrl?: string;
  isOpenToWork?: boolean;
  visibility?: TalentVisibility;
  primaryRole?: string;
  rightToWork?: string;
  employmentTypes?: string[];
  timezoneOverlap?: string[];
  noticePeriod?: string;
  desiredSalaryMin?: number;
  desiredSalaryMax?: number;
  currency?: string;
  verification?: TalentVerificationStatus;
  skills: [string, number?][]; // [skill name, years]
  experience?: {
    company: string;
    title: string;
    location?: string;
    from: [number, number];
    to?: [number, number];
    description?: string;
  }[];
  education?: {
    school: string;
    degree?: string;
    startYear: number;
    endYear?: number;
  }[];
  languages?: [string, string][];
  portfolio?: {
    title: string;
    subtitle?: string;
    description?: string;
    tag?: string;
    url?: string;
  }[];
}

const EDGE_NAME =
  "Tôn Nữ Hoàng Bảo Ngọc Phương Thảo Khánh Linh Diệu Huyền Minh Châu Thanh Trúc Ngọc Ánh Kim Ngân Bích Ngọc Hồng Nhung Lan";

export const ACCOUNTS: AccountDef[] = [
  // ─── Admin ──────────────────────────────────────────────────────────────
  {
    key: "ADMIN_01",
    local: "admin.01",
    role: "ADMIN",
    name: "QA Admin 01",
    emailVerified: true,
    purpose:
      "Single admin level (UserRole.ADMIN). Employer verification, job moderation, reports, users, audit log.",
  },

  // ─── Talents ────────────────────────────────────────────────────────────
  {
    key: "T_ACTIVE_01",
    local: "talent.active.01",
    role: "TALENT",
    name: "Nguyễn Minh Anh",
    emailVerified: true,
    phone: "+84 901 234 567",
    purpose:
      "Complete, verified senior backend profile. Flagship candidate: interview done, scorecards, reviews, messages.",
  },
  {
    key: "T_ACTIVE_02",
    local: "talent.active.02",
    role: "TALENT",
    name: "Trần Thu Hà",
    emailVerified: true,
    purpose:
      "Complete, verified full-stack profile with many skills (15). Linked GitHub/Google rows. Upcoming interview.",
  },
  {
    key: "T_ACTIVE_03",
    local: "talent.active.03",
    role: "TALENT",
    name: "Lê Quang Huy",
    emailVerified: true,
    purpose:
      "12 years, LEAD, 5 work experiences (max). Offer received, offer accepted, interview missing scorecards.",
  },
  {
    key: "T_NEW_01",
    local: "talent.new.01",
    role: "TALENT",
    name: "Phạm Gia Bảo",
    emailVerified: false,
    purpose:
      "Just registered: slug-only profile, no skills, no CV, unverified email. Onboarding / PB50 AC4 'add skills' prompt.",
  },
  {
    key: "T_NEW_02",
    local: "talent.new.02",
    role: "TALENT",
    name: "Võ Ngọc Lan",
    emailVerified: true,
    purpose:
      "Profile filled but no CV uploaded. Applications without a resume. Talent email verification PENDING.",
  },
  {
    key: "T_INCOMPLETE_01",
    local: "talent.incomplete.01",
    role: "TALENT",
    name: "Đặng Hoài Nam",
    emailVerified: true,
    purpose:
      "Missing optional fields (no bio/location/salary/links). Sparse CV. Low match. Target of the E2E apply/duplicate tests.",
  },
  {
    key: "T_NOEXP_01",
    local: "talent.no-experience.01",
    role: "TALENT",
    name: "Bùi Khánh Linh",
    emailVerified: true,
    purpose:
      "Fresh graduate: ENTRY, 0 years, no work experience, education only. Rejected for senior roles, shortlisted for junior.",
  },
  {
    key: "T_MULTICV_01",
    local: "talent.multiple-cv.01",
    role: "TALENT",
    name: "Hoàng Đức Trí",
    emailVerified: true,
    purpose:
      "Two CVs: profile CV (backend) and a different CV per application (frontend).",
  },
  {
    key: "T_AI_01",
    local: "talent.ai-test.01",
    role: "TALENT",
    name: "Siti Rahman",
    emailVerified: true,
    purpose:
      "ML engineer profile and well-structured CV tuned for AI CV analysis / matching against the ML Engineer job.",
  },
  {
    key: "T_EDGE_01",
    local: "talent.edge-case.01",
    role: "TALENT",
    name: EDGE_NAME.slice(0, 120).trim(),
    emailVerified: true,
    purpose:
      "Boundary-valid data: 120-char name, 120-char headline, 2000-char bio, 5 items per highlight type, 5 work experiences, max salary.",
  },
  {
    key: "T_PRIVATE_01",
    local: "talent.private.01",
    role: "TALENT",
    name: "Wei Tan",
    emailVerified: true,
    purpose:
      "visibility=VERIFIED_EMPLOYERS (PB23): hidden from guests and unverified employers.",
  },
  {
    key: "T_PAUSED_01",
    local: "talent.paused.01",
    role: "TALENT",
    name: "Olivia Nguyen",
    emailVerified: true,
    isPaused: true,
    purpose:
      "Paused account (PB16): can sign in, hidden from search, no alert emails.",
  },
  {
    key: "T_BANNED_01",
    local: "talent.banned.01",
    role: "TALENT",
    name: "James Lee",
    emailVerified: true,
    banned: true,
    purpose: "Banned by admin (PB91): sign-in must be refused.",
  },
  {
    key: "T_2FA_01",
    local: "talent.2fa.01",
    role: "TALENT",
    name: "Ava Pham",
    emailVerified: true,
    purpose:
      "2FA enabled through the real API by the `api` module (PB03/PB10/PB11). TOTP secret in .seed-output/ (gitignored).",
  },
  {
    key: "T_AUDIT_01",
    local: "talent.audit-target.01",
    role: "TALENT",
    name: "Noah Vu",
    emailVerified: true,
    purpose:
      "Target of the admin ban/unban API actions that create real audit-log rows (PB91/PB93). Ends unbanned.",
  },
  {
    key: "T_POOL_01",
    local: "talent.pool.01",
    role: "TALENT",
    name: "Hồ Văn Tuấn",
    emailVerified: true,
    purpose: "Candidate pool: competition on the flagship job, talent search.",
  },
  {
    key: "T_POOL_02",
    local: "talent.pool.02",
    role: "TALENT",
    name: "Đỗ Thị Yến",
    emailVerified: true,
    purpose: "Candidate pool: interview proposed (awaiting confirmation).",
  },
  {
    key: "T_POOL_03",
    local: "talent.pool.03",
    role: "TALENT",
    name: "Liam Wong",
    emailVerified: true,
    purpose: "Candidate pool: designer/frontend.",
  },
  {
    key: "T_POOL_04",
    local: "talent.pool.04",
    role: "TALENT",
    name: "Phan Thanh Trang",
    emailVerified: true,
    purpose: "Candidate pool: junior frontend.",
  },
  {
    key: "T_POOL_05",
    local: "talent.pool.05",
    role: "TALENT",
    name: "Emma Johnson",
    emailVerified: true,
    purpose:
      "Candidate pool: marketer applying to an unrelated DevOps role (mismatch).",
  },
  {
    key: "T_POOL_06",
    local: "talent.pool.06",
    role: "TALENT",
    name: "Rahman Hakim",
    emailVerified: true,
    purpose: "Candidate pool: QA engineer; interview cancelled by employer.",
  },

  // ─── Employers (company owners) ────────────────────────────────────────
  {
    key: "E_VER_01",
    local: "employer.verified.01",
    role: "EMPLOYER",
    name: "Trương Hải Đăng",
    emailVerified: true,
    purpose:
      "OWNER of verified company QA Mekong Cloud: 16 jobs in every status, flagship applicants pipeline.",
  },
  {
    key: "E_VER_02",
    local: "employer.verified.02",
    role: "EMPLOYER",
    name: "Grace Lim",
    emailVerified: true,
    purpose:
      "OWNER of verified company QA Lotus Data Labs with every optional profile field filled.",
  },
  {
    key: "E_PEND_01",
    local: "employer.pending.01",
    role: "EMPLOYER",
    name: "Ngô Bảo Châu",
    emailVerified: true,
    purpose:
      "OWNER of company with verification PENDING and an uploaded legal document (PB83 queue).",
  },
  {
    key: "E_NOJOBS_01",
    local: "employer.no-jobs.01",
    role: "EMPLOYER",
    name: "Đặng Thùy Trâm",
    emailVerified: true,
    purpose:
      "OWNER of a verified, complete company that has never posted a job: empty dashboard, first-job wizard (PB34/PB41).",
  },
  {
    key: "E_INCOMPLETE_01",
    local: "employer.incomplete.01",
    role: "EMPLOYER",
    name: "Lý Thường Kiệt",
    emailVerified: true,
    purpose:
      "EMPLOYER account that has not created a company profile yet (PB30 onboarding).",
  },
  {
    key: "E_EDGE_01",
    local: "employer.edge-case.01",
    role: "EMPLOYER",
    name: "Mai Anh Thư",
    emailVerified: true,
    purpose:
      "OWNER of a company with boundary-valid values (100-char name, 2000-char description, 15 benefits).",
  },
  {
    key: "E_REJECTED_01",
    local: "employer.rejected.01",
    role: "EMPLOYER",
    name: "Cao Minh Khoa",
    emailVerified: true,
    purpose: "OWNER of company whose verification FAILED (rejected).",
  },
  {
    key: "E_SUSPENDED_01",
    local: "employer.suspended.01",
    role: "EMPLOYER",
    name: "Daniel Ho",
    emailVerified: true,
    purpose: "OWNER of company suspended by admin (PB84).",
  },
  // Team members (User.role=EMPLOYER + CompanyMember seat, no EmployerProfile — same as TeamService.acceptInvitation)
  {
    key: "E_RECRUITER_01",
    local: "employer.recruiter.01",
    role: "EMPLOYER",
    name: "Vũ Thùy Dương",
    emailVerified: true,
    purpose: "RECRUITER seat at QA Mekong Cloud (company with many jobs).",
  },
  {
    key: "E_HM_01",
    local: "employer.hiring-manager.01",
    role: "EMPLOYER",
    name: "Kiều Văn Phong",
    emailVerified: true,
    purpose: "HIRING_MANAGER seat at QA Mekong Cloud.",
  },
  {
    key: "E_INTERVIEWER_01",
    local: "employer.interviewer.01",
    role: "EMPLOYER",
    name: "Lương Thế Vinh",
    emailVerified: true,
    purpose:
      "INTERVIEWER seat at QA Mekong Cloud: may only access applications whose interview is assigned to them.",
  },
  {
    key: "E_RECRUITER_02",
    local: "employer.recruiter.02",
    role: "EMPLOYER",
    name: "Aisha Karim",
    emailVerified: true,
    purpose:
      "RECRUITER seat at QA Lotus Data Labs (cross-company RBAC checks).",
  },
];

export const accountByKey = new Map(ACCOUNTS.map((a) => [a.key, a]));
export const userId = (key: string): string => qaId(`user:${key}`);
export const talentId = (key: string): string => qaId(`talent:${key}`);
export const emailOf = (key: string): string => {
  const a = accountByKey.get(key);
  if (!a) throw new Error(`Unknown account ${key}`);
  return testEmail(a.local);
};
export const talentSlug = (key: string): string =>
  qaSlug(`talent-${accountByKey.get(key)!.local}`);

const lorem = (n: number): string => {
  const base =
    "Kỹ sư phần mềm làm việc từ xa với các đội ngũ phân tán ở Đông Nam Á, tập trung vào chất lượng, khả năng mở rộng và giao tiếp rõ ràng. ";
  return base
    .repeat(Math.ceil(n / base.length))
    .slice(0, n)
    .trimEnd()
    .padEnd(n, ".");
};

export const TALENTS: TalentDef[] = [
  {
    account: "T_ACTIVE_01",
    level: "SENIOR",
    headline: "Senior Backend Engineer · Node.js, NestJS, PostgreSQL",
    bio: "Backend engineer with 7 years building payment and marketplace APIs for Southeast Asian scale-ups. I design PostgreSQL schemas, run NestJS services on AWS, and mentor juniors. Async-first, strong written English.",
    location: "Ho Chi Minh City",
    country: "Vietnam",
    timezone: "UTC+7",
    yearsExperience: 7,
    cv: "cv-active-01.pdf",
    portfolioUrl: "https://portfolio.remotesea.test/minh-anh",
    githubUrl: "https://github.com/qa-minh-anh",
    linkedinUrl: "https://www.linkedin.com/in/qa-minh-anh",
    primaryRole: "Software Engineer · Backend",
    rightToWork: "Vietnam + Singapore",
    employmentTypes: ["FULL_TIME", "CONTRACT"],
    timezoneOverlap: ["SG_HOURS"],
    noticePeriod: "2 weeks",
    desiredSalaryMin: 3500,
    desiredSalaryMax: 5000,
    verification: "VERIFIED",
    skills: [
      ["TypeScript", 6],
      ["Node.js", 7],
      ["NestJS", 4],
      ["PostgreSQL", 6],
      ["Docker", 4],
      ["AWS", 3],
      ["Redis", 3],
      ["Prisma", 2],
    ],
    experience: [
      {
        company: "Tiki Corporation",
        title: "Senior Backend Engineer",
        location: "Ho Chi Minh City",
        from: [2022, 3],
        description:
          "Order and payment services in NestJS + PostgreSQL, 2k rps peak.",
      },
      {
        company: "VNG Corporation",
        title: "Backend Engineer",
        location: "Ho Chi Minh City",
        from: [2019, 6],
        to: [2022, 2],
        description: "Wallet APIs in Node.js, Redis caching, Kafka events.",
      },
      {
        company: "FPT Software",
        title: "Junior Developer",
        location: "Da Nang",
        from: [2017, 7],
        to: [2019, 5],
      },
    ],
    education: [
      {
        school: "Ho Chi Minh City University of Technology",
        degree: "B.Eng. Software Engineering",
        startYear: 2013,
        endYear: 2017,
      },
    ],
    languages: [
      ["Vietnamese", "Native"],
      ["English", "Fluent"],
    ],
    portfolio: [
      {
        title: "Open-source NestJS rate limiter",
        subtitle: "Maintainer · 2 years",
        description:
          "Redis-backed sliding window limiter used in production by 3 companies.",
        tag: "Backend · OSS",
        url: "https://github.com/qa-minh-anh/nest-limiter",
      },
    ],
  },
  {
    account: "T_ACTIVE_02",
    level: "MID",
    headline: "Full-stack Engineer · React, Next.js, Node.js",
    bio: "Full-stack engineer comfortable across the stack: React/Next.js front ends, Node.js and Python services, CI/CD and cloud. 5 years in product teams shipping weekly.",
    location: "Hanoi",
    country: "Vietnam",
    timezone: "UTC+7",
    yearsExperience: 5,
    cv: "cv-active-02.pdf",
    githubUrl: "https://github.com/qa-thu-ha",
    linkedinUrl: "https://www.linkedin.com/in/qa-thu-ha",
    primaryRole: "Software Engineer · Full-stack",
    rightToWork: "Open to relocation / sponsorship",
    employmentTypes: ["FULL_TIME", "PART_TIME"],
    timezoneOverlap: ["SG_HOURS", "AU_HOURS"],
    noticePeriod: "1 month",
    desiredSalaryMin: 2500,
    desiredSalaryMax: 4000,
    verification: "VERIFIED",
    skills: [
      ["TypeScript", 5],
      ["JavaScript", 5],
      ["React", 5],
      ["Next.js", 3],
      ["Node.js", 4],
      ["GraphQL", 2],
      ["PostgreSQL", 3],
      ["Docker", 2],
      ["AWS", 2],
      ["Python", 2],
      ["Figma", 1],
      ["Playwright", 2],
      ["Vue.js", 1],
      ["Redis", 1],
      ["Agile/Scrum", 4],
    ],
    experience: [
      {
        company: "Shopee",
        title: "Software Engineer",
        location: "Hanoi",
        from: [2021, 1],
        description: "Seller center front end (React) and BFF (Node.js).",
      },
      {
        company: "Sendo",
        title: "Frontend Developer",
        location: "Hanoi",
        from: [2019, 7],
        to: [2020, 12],
      },
    ],
    education: [
      {
        school: "Hanoi University of Science and Technology",
        degree: "B.Sc. Computer Science",
        startYear: 2015,
        endYear: 2019,
      },
    ],
    languages: [
      ["Vietnamese", "Native"],
      ["English", "Fluent"],
      ["Japanese", "Basic"],
    ],
  },
  {
    account: "T_ACTIVE_03",
    level: "LEAD",
    headline:
      "Engineering Lead · Distributed systems, DevOps, people management",
    bio: "12 years from developer to engineering lead. Led teams of 8–15 across Vietnam, Singapore and Australia; owned SRE practices, Kubernetes platforms and hiring.",
    location: "Da Nang",
    country: "Vietnam",
    timezone: "UTC+7",
    yearsExperience: 12,
    cv: "cv-active-03.pdf",
    linkedinUrl: "https://www.linkedin.com/in/qa-quang-huy",
    primaryRole: "Software Engineer · Backend",
    rightToWork: "Vietnam + Australia",
    employmentTypes: ["FULL_TIME", "CONTRACT"],
    timezoneOverlap: ["AU_HOURS", "SG_HOURS"],
    noticePeriod: "2+ months",
    desiredSalaryMin: 6000,
    desiredSalaryMax: 9000,
    verification: "VERIFIED",
    skills: [
      ["Go", 6],
      ["Kubernetes", 6],
      ["Docker", 8],
      ["AWS", 8],
      ["Terraform", 5],
      ["Node.js", 6],
      ["Agile/Scrum", 8],
      ["PostgreSQL", 8],
    ],
    experience: [
      {
        company: "Grabtaxi Holdings",
        title: "Engineering Lead",
        location: "Singapore",
        from: [2021, 4],
        description: "Led the payments platform team (12 engineers).",
      },
      {
        company: "Traveloka",
        title: "Senior SRE",
        location: "Jakarta",
        from: [2018, 2],
        to: [2021, 3],
      },
      {
        company: "Zalo",
        title: "Senior Backend Engineer",
        location: "Ho Chi Minh City",
        from: [2016, 1],
        to: [2018, 1],
      },
      {
        company: "FPT Software",
        title: "Backend Engineer",
        location: "Hanoi",
        from: [2014, 3],
        to: [2015, 12],
      },
      {
        company: "Gojek",
        title: "Software Engineer",
        location: "Remote",
        from: [2012, 9],
        to: [2014, 2],
      },
    ],
    education: [
      {
        school: "Vietnam National University",
        degree: "B.Sc. Information Systems",
        startYear: 2008,
        endYear: 2012,
      },
    ],
    languages: [
      ["Vietnamese", "Native"],
      ["English", "Fluent"],
    ],
  },
  { account: "T_NEW_01", level: "MID", minimal: true, skills: [] },
  {
    account: "T_NEW_02",
    level: "MID",
    headline: "Frontend Developer · Vue.js, React",
    location: "Can Tho",
    country: "Vietnam",
    timezone: "UTC+7",
    yearsExperience: 3,
    primaryRole: "Software Engineer · Frontend",
    employmentTypes: ["FULL_TIME"],
    noticePeriod: "Immediate",
    verification: "PENDING",
    skills: [
      ["Vue.js", 2],
      ["React", 1],
      ["JavaScript", 3],
    ],
    experience: [
      { company: "Local agency", title: "Frontend Developer", from: [2022, 1] },
    ],
  },
  {
    account: "T_INCOMPLETE_01",
    level: "MID",
    headline: "Developer",
    cv: "cv-incomplete-01.pdf",
    skills: [["JavaScript"], ["SQL"]],
  },
  {
    account: "T_NOEXP_01",
    level: "ENTRY",
    headline: "Fresh graduate · Backend (Node.js, SQL)",
    bio: "Computer science graduate (2026) looking for a first junior backend role. Capstone: a job board API in NestJS.",
    location: "Hue",
    country: "Vietnam",
    timezone: "UTC+7",
    yearsExperience: 0,
    cv: "cv-noexp-01.pdf",
    githubUrl: "https://github.com/qa-khanh-linh",
    primaryRole: "Software Engineer · Backend",
    rightToWork: "Vietnam only",
    employmentTypes: ["FULL_TIME", "PART_TIME"],
    noticePeriod: "Immediate",
    desiredSalaryMin: 700,
    desiredSalaryMax: 1100,
    skills: [
      ["Node.js", 1],
      ["SQL", 1],
      ["TypeScript", 1],
      ["Python", 1],
    ],
    education: [
      {
        school: "Hue University of Sciences",
        degree: "B.Sc. Computer Science",
        startYear: 2022,
        endYear: 2026,
      },
    ],
    languages: [
      ["Vietnamese", "Native"],
      ["English", "Conversational"],
    ],
    portfolio: [
      {
        title: "Capstone: job board API",
        subtitle: "Student project · 4 months",
        tag: "Backend · Study",
        url: "https://github.com/qa-khanh-linh/capstone",
      },
    ],
  },
  {
    account: "T_MULTICV_01",
    level: "MID",
    headline: "Software Engineer · Backend & Frontend",
    bio: "Generalist engineer. I keep a backend CV and a frontend CV and send the one that fits the role.",
    location: "Ho Chi Minh City",
    country: "Vietnam",
    timezone: "UTC+7",
    yearsExperience: 4,
    cv: "cv-multicv-backend.pdf",
    primaryRole: "Software Engineer · Full-stack",
    employmentTypes: ["FULL_TIME"],
    timezoneOverlap: ["ASYNC_ONLY"],
    noticePeriod: "1 month",
    desiredSalaryMin: 2200,
    desiredSalaryMax: 3200,
    skills: [
      ["Node.js", 4],
      ["TypeScript", 4],
      ["React", 3],
      ["PostgreSQL", 3],
    ],
    experience: [
      {
        company: "Indochina Software",
        title: "Software Engineer",
        from: [2022, 5],
        description: "Internal tools, Node.js + React.",
      },
      {
        company: "Bamboo Labs",
        title: "Junior Engineer",
        from: [2021, 1],
        to: [2022, 4],
      },
    ],
  },
  {
    account: "T_AI_01",
    level: "SENIOR",
    headline: "Machine Learning Engineer · NLP, ranking, MLOps",
    bio: "ML engineer (6 years) building ranking and NLP models in Python/PyTorch, shipping them with Docker on AWS. Previously data engineer. Based in Kuala Lumpur, works Singapore hours.",
    location: "Kuala Lumpur",
    country: "Malaysia",
    timezone: "UTC+8",
    yearsExperience: 6,
    cv: "cv-ai-01.pdf",
    githubUrl: "https://github.com/qa-siti-rahman",
    linkedinUrl: "https://www.linkedin.com/in/qa-siti-rahman",
    primaryRole: "Data Analyst",
    rightToWork: "Open to relocation / sponsorship",
    employmentTypes: ["FULL_TIME", "CONTRACT"],
    timezoneOverlap: ["SG_HOURS"],
    noticePeriod: "2 weeks",
    desiredSalaryMin: 5000,
    desiredSalaryMax: 7000,
    verification: "VERIFIED",
    skills: [
      ["Python", 6],
      ["Machine Learning", 5],
      ["PyTorch", 4],
      ["TensorFlow", 3],
      ["SQL", 6],
      ["Docker", 3],
      ["AWS", 3],
      ["Data Visualization", 3],
    ],
    experience: [
      {
        company: "Sea Limited",
        title: "Machine Learning Engineer",
        location: "Singapore",
        from: [2022, 1],
        description: "Search ranking (LightGBM -> transformer), +6% CTR.",
      },
      {
        company: "Grabtaxi Holdings",
        title: "Data Engineer",
        location: "Kuala Lumpur",
        from: [2019, 3],
        to: [2021, 12],
        description: "Spark/Kafka pipelines, feature store.",
      },
    ],
    education: [
      {
        school: "Universiti Malaya",
        degree: "M.Sc. Data Science",
        startYear: 2017,
        endYear: 2019,
      },
    ],
    languages: [
      ["Malay", "Native"],
      ["English", "Fluent"],
      ["Mandarin", "Conversational"],
    ],
  },
  {
    account: "T_EDGE_01",
    level: "EXECUTIVE",
    headline:
      "Chief Technology Officer & Principal Engineer · Platform, Data, Security, Hiring — Đông Nam Á — 20+ năm kinh nghiệm"
        .padEnd(120, "!")
        .slice(0, 120),
    bio: lorem(2000),
    location: "Thành phố Hồ Chí Minh",
    country: "Vietnam",
    timezone: "UTC+7",
    yearsExperience: 50,
    cv: "cv-edge-01.pdf",
    portfolioUrl: "https://portfolio.remotesea.test/edge",
    githubUrl: "https://github.com/qa-edge",
    linkedinUrl: "https://www.linkedin.com/in/qa-edge",
    primaryRole: "Product Manager",
    rightToWork: "Vietnam + Singapore",
    employmentTypes: ["FULL_TIME", "CONTRACT", "PART_TIME"],
    timezoneOverlap: ["SG_HOURS", "AU_HOURS", "ASYNC_ONLY"],
    noticePeriod: "2+ months",
    desiredSalaryMin: 9_999_999,
    desiredSalaryMax: 10_000_000,
    currency: "USD",
    verification: "FAILED",
    skills: [
      ["Product Strategy", 20],
      ["Agile/Scrum", 20],
      ["Figma", 5],
      ["User Research", 10],
      ["SQL", 15],
    ],
    experience: [1, 2, 3, 4, 5].map((i) => ({
      company: `Công ty ${i} — ${"X".repeat(100)}`.slice(0, 120),
      title: `Vị trí ${i} ${"Y".repeat(110)}`.slice(0, 120),
      location: "Hà Nội",
      from: [2000 + i * 4, 1] as [number, number],
      to: i === 5 ? undefined : ([2000 + i * 4 + 3, 12] as [number, number]),
      description: lorem(1000),
    })),
    education: [1, 2, 3, 4, 5].map((i) => ({
      school: `Đại học số ${i} ${"Z".repeat(100)}`.slice(0, 120),
      degree: "Thạc sĩ · Khoa học máy tính",
      startYear: 1950 + i,
      endYear: 1954 + i,
    })),
    languages: [
      ["Vietnamese", "Native"],
      ["English", "Fluent"],
      ["French", "Conversational"],
      ["Japanese", "Basic"],
      ["Korean", "Basic"],
    ],
    portfolio: [1, 2, 3, 4, 5].map((i) => ({
      title: `Dự án ${i} ${"P".repeat(110)}`.slice(0, 120),
      subtitle: "Owner",
      description: lorem(500),
      tag: "T".repeat(60),
      url: `https://portfolio.remotesea.test/edge/${i}`,
    })),
  },
  {
    account: "T_PRIVATE_01",
    level: "SENIOR",
    headline: "Senior Data Analyst · SQL, Tableau",
    bio: "Analyst who prefers to be visible to verified employers only.",
    location: "Singapore",
    country: "Singapore",
    timezone: "UTC+8",
    yearsExperience: 6,
    cv: "cv-private-01.pdf",
    visibility: "VERIFIED_EMPLOYERS",
    primaryRole: "Data Analyst",
    employmentTypes: ["FULL_TIME"],
    timezoneOverlap: ["SG_HOURS"],
    noticePeriod: "1 month",
    desiredSalaryMin: 4000,
    desiredSalaryMax: 6000,
    currency: "USD",
    skills: [
      ["SQL", 6],
      ["Tableau", 4],
      ["Python", 3],
      ["Machine Learning", 1],
      ["Data Visualization", 5],
    ],
  },
  {
    account: "T_PAUSED_01",
    level: "MID",
    headline: "Data Analyst on a break",
    location: "Hanoi",
    country: "Vietnam",
    timezone: "UTC+7",
    yearsExperience: 3,
    cv: "cv-paused-01.pdf",
    employmentTypes: ["PART_TIME"],
    skills: [
      ["SQL", 3],
      ["Tableau", 2],
      ["Node.js", 1],
    ],
  },
  {
    account: "T_BANNED_01",
    level: "MID",
    headline: "Account banned for spam",
    country: "Vietnam",
    skills: [["JavaScript", 2]],
  },
  {
    account: "T_2FA_01",
    level: "MID",
    headline: "Security-minded backend engineer",
    country: "Vietnam",
    timezone: "UTC+7",
    yearsExperience: 4,
    skills: [
      ["Go", 3],
      ["PostgreSQL", 3],
    ],
  },
  {
    account: "T_AUDIT_01",
    level: "MID",
    headline: "Admin audit target",
    country: "Vietnam",
    skills: [["Python", 2]],
  },
  {
    account: "T_POOL_01",
    level: "SENIOR",
    headline: "Backend Engineer · Java, Node.js",
    location: "Hanoi",
    country: "Vietnam",
    timezone: "UTC+7",
    yearsExperience: 8,
    cv: "cv-pool-01.pdf",
    primaryRole: "Software Engineer · Backend",
    employmentTypes: ["FULL_TIME"],
    noticePeriod: "1 month",
    desiredSalaryMin: 3000,
    desiredSalaryMax: 4500,
    skills: [
      ["Java", 7],
      ["Spring Boot", 5],
      ["Node.js", 3],
      ["PostgreSQL", 5],
      ["Docker", 3],
      ["Machine Learning", 1],
    ],
  },
  {
    account: "T_POOL_02",
    level: "SENIOR",
    headline: "Backend Engineer · TypeScript, NestJS",
    location: "Ho Chi Minh City",
    country: "Vietnam",
    timezone: "UTC+7",
    yearsExperience: 6,
    cv: "cv-pool-02.pdf",
    primaryRole: "Software Engineer · Backend",
    employmentTypes: ["FULL_TIME", "CONTRACT"],
    timezoneOverlap: ["SG_HOURS"],
    noticePeriod: "Immediate",
    desiredSalaryMin: 3200,
    desiredSalaryMax: 4800,
    skills: [
      ["TypeScript", 6],
      ["Node.js", 6],
      ["NestJS", 3],
      ["PostgreSQL", 4],
      ["Kafka", 2],
      ["Python", 2],
      ["SQL", 4],
    ],
  },
  {
    account: "T_POOL_03",
    level: "MID",
    headline: "Product Designer · Figma, research",
    location: "Bangkok",
    country: "Thailand",
    timezone: "UTC+7",
    yearsExperience: 4,
    cv: "cv-pool-03.pdf",
    primaryRole: "Product Designer",
    employmentTypes: ["FULL_TIME", "CONTRACT"],
    timezoneOverlap: ["AU_HOURS"],
    noticePeriod: "2 weeks",
    desiredSalaryMin: 2500,
    desiredSalaryMax: 3800,
    skills: [
      ["Figma", 4],
      ["User Research", 3],
      ["React", 1],
      ["Data Visualization", 2],
      ["JavaScript", 1],
    ],
  },
  {
    account: "T_POOL_04",
    level: "ENTRY",
    headline: "Junior Frontend Developer",
    location: "Manila",
    country: "Philippines",
    timezone: "UTC+8",
    yearsExperience: 1,
    cv: "cv-pool-04.pdf",
    primaryRole: "Software Engineer · Frontend",
    employmentTypes: ["FULL_TIME"],
    noticePeriod: "Immediate",
    desiredSalaryMin: 900,
    desiredSalaryMax: 1300,
    skills: [
      ["JavaScript", 1],
      ["React", 1],
      ["Node.js", 1],
    ],
  },
  {
    account: "T_POOL_05",
    level: "MID",
    headline: "Growth Marketer · SEO, content",
    location: "Sydney",
    country: "Australia",
    timezone: "UTC+10",
    yearsExperience: 5,
    cv: "cv-pool-05.pdf",
    employmentTypes: ["FULL_TIME"],
    timezoneOverlap: ["AU_HOURS"],
    noticePeriod: "1 month",
    desiredSalaryMin: 3000,
    desiredSalaryMax: 4200,
    skills: [
      ["SEO", 5],
      ["Content Strategy", 4],
      ["Google Analytics", 4],
      ["Copywriting", 5],
    ],
  },
  {
    account: "T_POOL_06",
    level: "MID",
    headline: "QA Automation Engineer · Playwright",
    location: "Jakarta",
    country: "Indonesia",
    timezone: "UTC+7",
    yearsExperience: 4,
    cv: "cv-pool-06.pdf",
    primaryRole: "Software Engineer · Frontend",
    employmentTypes: ["FULL_TIME"],
    noticePeriod: "2 weeks",
    desiredSalaryMin: 1800,
    desiredSalaryMax: 2600,
    skills: [
      ["Playwright", 3],
      ["Selenium", 4],
      ["TypeScript", 3],
      ["Jira", 4],
      ["Java", 2],
      ["Python", 2],
      ["Machine Learning", 1],
    ],
  },
];

// ─── Companies (EmployerProfile = the company row; see CompanyMember) ─────
export interface CompanyDef {
  key: string;
  owner: string;
  companyName: string;
  websiteUrl?: string;
  description?: string;
  industry?: string;
  size?: string;
  founded?: number;
  hqCountry?: string;
  hqCity?: string;
  hqAddress?: string;
  benefits?: string[];
  linkedinUrl?: string;
  facebookUrl?: string;
  videoUrl?: string;
  coverImageUrl?: string;
  logoUrl?: string;
  verification: "VERIFIED" | "PENDING" | "FAILED" | "NOT_SUBMITTED";
  suspended?: boolean;
  verificationEmail?: string;
  members: [string, CompanyMemberRole][];
}

export const COMPANIES: CompanyDef[] = [
  {
    key: "CO_MEKONG",
    owner: "E_VER_01",
    companyName: "QA Mekong Cloud",
    websiteUrl: "https://mekong-cloud.remotesea.test",
    description:
      "QA Mekong Cloud builds cloud infrastructure and payment APIs for Southeast Asian e-commerce. 120 people, remote-first, offices in Ho Chi Minh City and Singapore.",
    industry: "Cloud Infrastructure",
    size: "51-200",
    founded: 2016,
    hqCountry: "Vietnam",
    hqCity: "Ho Chi Minh City",
    hqAddress: "12 Nguyễn Huệ, Quận 1",
    benefits: [
      "Remote stipend",
      "Health insurance",
      "13th-month salary",
      "Learning budget",
    ],
    linkedinUrl: "https://www.linkedin.com/company/qa-mekong-cloud",
    verification: "VERIFIED",
    verificationEmail: "hr@mekong-cloud.remotesea.test",
    members: [
      ["E_VER_01", "OWNER"],
      ["E_RECRUITER_01", "RECRUITER"],
      ["E_HM_01", "HIRING_MANAGER"],
      ["E_INTERVIEWER_01", "INTERVIEWER"],
    ],
  },
  {
    key: "CO_LOTUS",
    owner: "E_VER_02",
    companyName: "QA Lotus Data Labs",
    websiteUrl: "https://lotus-data.remotesea.test",
    description:
      "QA Lotus Data Labs is a Singapore data and AI consultancy. We build ML ranking systems, analytics platforms and design research for regional retailers.",
    industry: "Data & AI",
    size: "11-50",
    founded: 2019,
    hqCountry: "Singapore",
    hqCity: "Singapore",
    hqAddress: "1 Raffles Place, #20-01",
    benefits: [
      "Flexible hours",
      "Health insurance",
      "Home office budget",
      "Conference budget",
      "Stock options",
    ],
    linkedinUrl: "https://www.linkedin.com/company/qa-lotus-data",
    facebookUrl: "https://www.facebook.com/qa-lotus-data",
    videoUrl: "https://www.youtube.com/watch?v=qa-lotus",
    coverImageUrl: "https://cdn.remotesea.test/qa/lotus-cover.png",
    logoUrl: "https://cdn.remotesea.test/qa/lotus-logo.png",
    verification: "VERIFIED",
    verificationEmail: "talent@lotus-data.remotesea.test",
    members: [
      ["E_VER_02", "OWNER"],
      ["E_RECRUITER_02", "RECRUITER"],
    ],
  },
  {
    key: "CO_PENDING",
    owner: "E_PEND_01",
    companyName: "QA Saigon Robotics",
    websiteUrl: "https://saigon-robotics.remotesea.test",
    description:
      "Warehouse robotics startup. Verification documents submitted, waiting for admin review.",
    industry: "Robotics",
    size: "11-50",
    hqCountry: "Vietnam",
    hqCity: "Thu Duc",
    verification: "PENDING",
    verificationEmail: "ceo@saigon-robotics.remotesea.test",
    members: [["E_PEND_01", "OWNER"]],
  },
  {
    key: "CO_EDGE",
    owner: "E_EDGE_01",
    companyName: "QA Edge Case Company ".padEnd(100, "Đ"),
    websiteUrl: "https://edge-case.remotesea.test",
    description: lorem(2000),
    industry: "I".repeat(100),
    size: "S".repeat(50),
    founded: 1800,
    hqCountry: "C".repeat(100),
    hqCity: "H".repeat(100),
    hqAddress: "A".repeat(300),
    benefits: Array.from({ length: 15 }, (_, i) =>
      `Phúc lợi ${i + 1} `.padEnd(100, "+"),
    ),
    verification: "VERIFIED",
    members: [["E_EDGE_01", "OWNER"]],
  },
  {
    key: "CO_NOJOBS",
    owner: "E_NOJOBS_01",
    companyName: "QA Hanoi Fintech Studio",
    websiteUrl: "https://hanoi-fintech.remotesea.test",
    description:
      "QA Hanoi Fintech Studio designs mobile banking apps for Vietnamese credit unions. Verified and fully set up, but no job has been posted yet.",
    industry: "Fintech",
    size: "11-50",
    founded: 2021,
    hqCountry: "Vietnam",
    hqCity: "Hanoi",
    hqAddress: "54 Liễu Giai, Ba Đình",
    benefits: ["Remote-first", "Health insurance", "Learning budget"],
    linkedinUrl: "https://www.linkedin.com/company/qa-hanoi-fintech",
    verification: "VERIFIED",
    verificationEmail: "hr@hanoi-fintech.remotesea.test",
    members: [["E_NOJOBS_01", "OWNER"]],
  },
  {
    key: "CO_REJECTED",
    owner: "E_REJECTED_01",
    companyName: "QA Rejected Ventures",
    websiteUrl: "https://rejected.remotesea.test",
    description:
      "Company whose domain verification failed (email domain did not match website).",
    size: "1-10",
    hqCountry: "Vietnam",
    verification: "FAILED",
    verificationEmail: "owner@gmail-lookalike.remotesea.test",
    members: [["E_REJECTED_01", "OWNER"]],
  },
  {
    key: "CO_SUSPENDED",
    owner: "E_SUSPENDED_01",
    companyName: "QA Suspended Trading",
    websiteUrl: "https://suspended.remotesea.test",
    description: "Company suspended by an admin after scam reports.",
    industry: "Trading",
    size: "1-10",
    hqCountry: "Vietnam",
    verification: "NOT_SUBMITTED",
    suspended: true,
    members: [["E_SUSPENDED_01", "OWNER"]],
  },
];

export const employerId = (companyKey: string): string =>
  qaId(`employer:${companyKey}`);
export const companyByKey = new Map(COMPANIES.map((c) => [c.key, c]));
