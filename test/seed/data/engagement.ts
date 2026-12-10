import type {
  AlertFrequency,
  ExperienceLevel,
  JobReportReason,
  JobType,
  NotificationType,
} from "@prisma/client";

// ─── Messages (1 thread per application) ─────────────────────────────────
export const MESSAGES: { app: string; thread: [string, string, number][] }[] = [
  // [sender account, body, hours after the application]
  {
    app: "A1:T_ACTIVE_01",
    thread: [
      [
        "E_RECRUITER_01",
        "Chào Minh Anh, cảm ơn bạn đã ứng tuyển. Bạn có thể phỏng vấn tuần này không?",
        20,
      ],
      ["T_ACTIVE_01", "Dạ được ạ, em rảnh thứ Ba hoặc thứ Tư buổi sáng.", 22],
      [
        "E_RECRUITER_01",
        "Tuyệt, mình đã gửi lời mời phỏng vấn. Hẹn gặp bạn!",
        26,
      ],
      ["T_ACTIVE_01", "Cảm ơn anh/chị, em đã xác nhận lịch.", 30],
    ],
  },
  {
    app: "A3:T_ACTIVE_03",
    thread: [
      [
        "E_VER_01",
        "Congratulations Huy, the contract offer is in your dashboard.",
        300,
      ],
      ["T_ACTIVE_03", "Thank you! I have accepted it.", 310],
      ["E_VER_01", "Welcome aboard. Onboarding details will follow.", 312],
    ],
  },
  {
    app: "B1:T_AI_01",
    thread: [
      ["E_VER_02", "Hi Siti, we proposed two slots for the ML deep dive.", 30],
      ["T_AI_01", "Thanks, I will confirm one shortly.", 33],
    ],
  },
  {
    app: "A2:T_ACTIVE_02",
    thread: [
      [
        "E_RECRUITER_01",
        "See you tomorrow on Teams. The link is in the invite.",
        100,
      ],
      ["T_ACTIVE_02", "Great, thank you!", 101],
    ],
  },
];

// ─── Internal comments (company-only) ────────────────────────────────────
export const COMMENTS: {
  app: string;
  author: string;
  body: string;
  hoursAfter: number;
}[] = [
  {
    app: "A1:T_ACTIVE_01",
    author: "E_RECRUITER_01",
    body: "Strong CV, moving to technical round.",
    hoursAfter: 18,
  },
  {
    app: "A1:T_ACTIVE_01",
    author: "E_INTERVIEWER_01",
    body: "Round 1 done, scorecard submitted. Recommend.",
    hoursAfter: 120,
  },
  {
    app: "A1:T_ACTIVE_01",
    author: "E_VER_01",
    body: "Agree. Let's schedule system design with Phong.",
    hoursAfter: 122,
  },
  {
    app: "A1:T_ACTIVE_03",
    author: "E_HM_01",
    body: "Over budget but worth an offer at the top of the band.",
    hoursAfter: 140,
  },
  {
    app: "B2:T_AI_01",
    author: "E_RECRUITER_02",
    body: "Offer approved by finance.",
    hoursAfter: 150,
  },
];

// ─── In-app notifications ───────────────────────────────────────────────
export interface NotificationDef {
  key: string;
  user: string;
  type: NotificationType;
  title: string;
  body?: string;
  link?: string; // {app:KEY} / {job:KEY} placeholders resolved in the module
  daysAgo: number;
  read: boolean;
}

export const NOTIFICATIONS: NotificationDef[] = [
  {
    key: "n1",
    user: "T_ACTIVE_01",
    type: "INTERVIEW_PROPOSED",
    title: "QA Mekong Cloud proposed an interview",
    body: "Senior Backend Engineer (Node.js)",
    link: "/applications/{app:A1:T_ACTIVE_01}/interview",
    daysAgo: 6,
    read: true,
  },
  {
    key: "n2",
    user: "T_ACTIVE_01",
    type: "APPLICATION_STATUS_CHANGED",
    title: "Application status: Interview",
    body: "Senior Backend Engineer (Node.js)",
    link: "/applications/{app:A1:T_ACTIVE_01}",
    daysAgo: 5,
    read: false,
  },
  {
    key: "n3",
    user: "T_ACTIVE_01",
    type: "MESSAGE_RECEIVED",
    title: "New message from QA Mekong Cloud",
    link: "/applications/{app:A1:T_ACTIVE_01}/messages",
    daysAgo: 4,
    read: false,
  },
  {
    key: "n4",
    user: "T_ACTIVE_01",
    type: "INVITATION_RECEIVED",
    title: "QA Lotus Data Labs invited you to apply",
    body: "Data Engineer",
    link: "/jobs/{jobid:B3}",
    daysAgo: 9,
    read: true,
  },
  {
    key: "n5",
    user: "T_ACTIVE_03",
    type: "APPLICATION_STATUS_CHANGED",
    title: "Application status: Offer extended",
    body: "Senior Backend Engineer (Node.js)",
    link: "/applications/{app:A1:T_ACTIVE_03}",
    daysAgo: 2,
    read: false,
  },
  {
    key: "n6",
    user: "T_ACTIVE_02",
    type: "INTERVIEW_CONFIRMED",
    title: "Interview confirmed for tomorrow",
    link: "/applications/{app:A2:T_ACTIVE_02}/interview",
    daysAgo: 1,
    read: false,
  },
  {
    key: "n7",
    user: "T_ACTIVE_02",
    type: "JOB_REPORT_RESOLVED",
    title: "Your report was reviewed",
    body: "Investment Advisor (commission only)",
    link: "/jobs/{job:S1}",
    daysAgo: 3,
    read: true,
  },
  {
    key: "n8",
    user: "T_POOL_02",
    type: "INTERVIEW_PROPOSED",
    title: "QA Mekong Cloud proposed an interview",
    link: "/applications/{app:A1:T_POOL_02}/interview",
    daysAgo: 1,
    read: false,
  },
  {
    key: "n9",
    user: "T_POOL_06",
    type: "INTERVIEW_CANCELLED",
    title: "Interview cancelled",
    body: "The hiring manager is travelling that week.",
    link: "/applications/{app:A4:T_POOL_06}/interview",
    daysAgo: 1,
    read: false,
  },
  {
    key: "n10",
    user: "T_NOEXP_01",
    type: "APPLICATION_STATUS_CHANGED",
    title: "Application status: Rejected",
    body: "Senior Backend Engineer (Node.js)",
    link: "/applications/{app:A1:T_NOEXP_01}",
    daysAgo: 4,
    read: false,
  },
  {
    key: "n11",
    user: "T_AI_01",
    type: "APPLICATION_STATUS_CHANGED",
    title: "Application status: Offer extended",
    body: "Data Analyst (SGD)",
    link: "/applications/{app:B2:T_AI_01}",
    daysAgo: 2,
    read: false,
  },
  {
    key: "n12",
    user: "E_VER_01",
    type: "APPLICATION_RECEIVED",
    title: "New application: Senior Backend Engineer (Node.js)",
    body: "Hồ Văn Tuấn applied",
    link: "/employer-dashboard/applications/{app:A1:T_POOL_01}",
    daysAgo: 5,
    read: false,
  },
  {
    key: "n13",
    user: "E_VER_01",
    type: "APPLICATION_RECEIVED",
    title: "New application: Senior Backend Engineer (Node.js)",
    body: "Đặng Hoài Nam applied",
    link: "/employer-dashboard/applications/{app:A1:T_INCOMPLETE_01}",
    daysAgo: 6,
    read: false,
  },
  {
    key: "n14",
    user: "E_VER_01",
    type: "OFFER_ACCEPTED",
    title: "Lê Quang Huy accepted your offer",
    body: "DevOps Engineer",
    link: "/employer-dashboard/applications/{app:A3:T_ACTIVE_03}",
    daysAgo: 7,
    read: true,
  },
  {
    key: "n15",
    user: "E_VER_01",
    type: "OFFER_DECLINED",
    title: "Nguyễn Minh Anh declined your offer",
    body: "I accepted another offer with a longer contract term.",
    link: "/employer-dashboard/applications/{app:A3:T_ACTIVE_01}",
    daysAgo: 6,
    read: true,
  },
  {
    key: "n16",
    user: "E_VER_01",
    type: "APPLICATION_WITHDRAWN",
    title: "An application was withdrawn",
    body: "Senior Backend Engineer (Node.js)",
    link: "/employer-dashboard/applications/{app:A1:T_EDGE_01}",
    daysAgo: 3,
    read: false,
  },
  {
    key: "n17",
    user: "E_RECRUITER_01",
    type: "MESSAGE_RECEIVED",
    title: "New message from Nguyễn Minh Anh",
    link: "/employer-dashboard/applications/{app:A1:T_ACTIVE_01}",
    daysAgo: 4,
    read: false,
  },
  {
    key: "n18",
    user: "E_VER_02",
    type: "APPLICATION_RECEIVED",
    title: "New application: Machine Learning Engineer",
    body: "Siti Rahman applied",
    link: "/employer-dashboard/applications/{app:B1:T_AI_01}",
    daysAgo: 6,
    read: true,
  },
  {
    key: "n19",
    user: "E_VER_02",
    type: "INTERVIEW_CONFIRMED",
    title: "Interview confirmed",
    body: "Data Analyst (SGD) — Siti Rahman",
    link: "/employer-dashboard/applications/{app:B2:T_AI_01}",
    daysAgo: 5,
    read: true,
  },
];

export const SAVED_JOBS: [string, string, number][] = [
  // [talent account, job, days ago]
  ["T_ACTIVE_01", "A3", 20],
  ["T_ACTIVE_01", "A7", 10],
  ["T_ACTIVE_01", "B3", 9],
  ["T_ACTIVE_02", "A1", 8],
  ["T_ACTIVE_02", "B4", 5],
  ["T_ACTIVE_02", "A12", 55],
  ["T_NOEXP_01", "A6", 3],
  ["T_NOEXP_01", "B7", 2],
  ["T_AI_01", "B1", 7],
  ["T_AI_01", "B3", 11],
  ["T_NEW_01", "A2", 0],
];

export interface AlertDef {
  key: string;
  user: string;
  name: string;
  keywords?: string;
  jobType?: JobType;
  level?: ExperienceLevel;
  salaryMin?: number;
  country?: string;
  timezone?: string;
  frequency: AlertFrequency;
  isActive: boolean;
  categories?: string[];
  lastSentDaysAgo?: number;
}

export const ALERTS: AlertDef[] = [
  {
    key: "al1",
    user: "T_ACTIVE_01",
    name: "Remote Node.js senior",
    keywords: "node",
    jobType: "FULL_TIME",
    level: "SENIOR",
    salaryMin: 3000,
    frequency: "IMMEDIATE",
    isActive: true,
    categories: ["Engineering"],
    lastSentDaysAgo: 1,
  },
  {
    key: "al2",
    user: "T_ACTIVE_02",
    name: "React jobs",
    keywords: "react",
    frequency: "DAILY",
    isActive: true,
    categories: ["Engineering"],
  },
  {
    key: "al3",
    user: "T_AI_01",
    name: "ML in Singapore",
    keywords: "machine learning",
    country: "Singapore",
    frequency: "WEEKLY",
    isActive: true,
    categories: ["Data"],
    lastSentDaysAgo: 7,
  },
  {
    key: "al4",
    user: "T_NOEXP_01",
    name: "Entry-level backend",
    level: "ENTRY",
    frequency: "DAILY",
    isActive: false,
  },
  {
    key: "al5",
    user: "T_PAUSED_01",
    name: "Part-time data",
    jobType: "PART_TIME",
    frequency: "DAILY",
    isActive: true,
    categories: ["Data"],
  },
  {
    key: "al6",
    user: "T_EDGE_01",
    name: "A".repeat(100),
    keywords: "k".repeat(200),
    salaryMin: 10_000_000,
    timezone: "UTC+7",
    frequency: "WEEKLY",
    isActive: true,
    categories: ["Engineering", "Data", "Product"],
  },
];

export interface ReportDef {
  key: string;
  job: string;
  reporter: string;
  reason: JobReportReason;
  details?: string;
  status: "OPEN" | "RESOLVED" | "DISMISSED";
  daysAgo: number;
  createOnly?: boolean;
}

export const REPORTS: ReportDef[] = [
  {
    key: "r1",
    job: "S1",
    reporter: "T_ACTIVE_02",
    reason: "SCAM",
    details: "Asks candidates to transfer money to open a trading account.",
    status: "RESOLVED",
    daysAgo: 6,
  },
  {
    key: "r2",
    job: "A5",
    reporter: "T_NOEXP_01",
    reason: "MISLEADING",
    details: "Says part-time but the description mentions full-time hours.",
    status: "DISMISSED",
    daysAgo: 3,
  },
  {
    key: "r3",
    job: "E2",
    reporter: "T_POOL_01",
    reason: "OTHER",
    details: "Description is just repeated letters.",
    status: "OPEN",
    daysAgo: 1,
  },
  {
    key: "r4",
    job: "B6",
    reporter: "T_ACTIVE_01",
    reason: "ILLEGAL_FEE",
    details: "Recruiter asked for a placement fee over chat.",
    status: "OPEN",
    daysAgo: 2,
  },
  {
    key: "r5",
    job: "A17",
    reporter: "T_POOL_03",
    reason: "DUPLICATE",
    details: "Same role as Backend Engineer (Java).",
    status: "OPEN",
    daysAgo: 1,
    createOnly: true,
  },
];

export const JOB_INVITATIONS: {
  key: string;
  job: string;
  talent: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED";
  message: string;
  daysAgo: number;
}[] = [
  {
    key: "ji1",
    job: "A7",
    talent: "T_ACTIVE_02",
    status: "PENDING",
    message: "Your full-stack background fits our engineering manager track.",
    daysAgo: 2,
  },
  {
    key: "ji2",
    job: "A1",
    talent: "T_PRIVATE_01",
    status: "DECLINED",
    message: "We think your data skills would help our backend team.",
    daysAgo: 10,
  },
  {
    key: "ji3",
    job: "B3",
    talent: "T_ACTIVE_01",
    status: "ACCEPTED",
    message: "We'd love you to apply for our Data Engineer contract.",
    daysAgo: 9,
  },
  {
    key: "ji4",
    job: "B1",
    talent: "T_POOL_06",
    status: "PENDING",
    message: "Interested in moving into ML?",
    daysAgo: 1,
  },
];

export const TEAM_INVITATIONS: {
  key: string;
  company: string;
  email: string;
  role: "RECRUITER" | "HIRING_MANAGER" | "INTERVIEWER";
  status: "PENDING" | "REVOKED";
  expiresInDays: number;
  invitedBy: string;
}[] = [
  {
    key: "ti1",
    company: "CO_MEKONG",
    email: "invitee.pending.01",
    role: "RECRUITER",
    status: "PENDING",
    expiresInDays: 7,
    invitedBy: "E_VER_01",
  },
  {
    key: "ti2",
    company: "CO_MEKONG",
    email: "invitee.revoked.01",
    role: "INTERVIEWER",
    status: "REVOKED",
    expiresInDays: 5,
    invitedBy: "E_VER_01",
  },
  {
    key: "ti3",
    company: "CO_LOTUS",
    email: "invitee.expired.01",
    role: "HIRING_MANAGER",
    status: "PENDING",
    expiresInDays: -2,
    invitedBy: "E_VER_02",
  },
];

// [viewer account, talent account, day offset]
export const PROFILE_VIEWS: [string, string, number][] = [
  ["E_VER_01", "T_ACTIVE_01", -1],
  ["E_VER_01", "T_ACTIVE_01", -3],
  ["E_VER_01", "T_ACTIVE_01", -5],
  ["E_RECRUITER_01", "T_ACTIVE_01", -2],
  ["E_VER_02", "T_ACTIVE_01", -8],
  ["E_VER_02", "T_AI_01", -1],
  ["E_VER_02", "T_AI_01", -6],
  ["E_RECRUITER_02", "T_AI_01", -2],
  ["E_VER_01", "T_ACTIVE_02", -4],
  ["E_HM_01", "T_ACTIVE_03", -3],
];

export const NOTIFICATION_PREFS: Record<string, Record<string, boolean>> = {
  T_ACTIVE_01: {
    applicationUpdates: true,
    employerMessages: true,
    weeklyDigest: false,
    instantMatchAlerts: true,
    productNews: true,
    tipsAndResources: false,
    browserPush: false,
  },
  T_NOEXP_01: {
    applicationUpdates: true,
    employerMessages: false,
    weeklyDigest: false,
    instantMatchAlerts: false,
    productNews: false,
    tipsAndResources: false,
    browserPush: false,
  },
};

/** Linked social sign-in rows (PB05/PB18 listing + unlink). Not usable for real OAuth sign-in. */
export const LINKED_ACCOUNTS: [string, "github" | "google" | "linkedin"][] = [
  ["T_ACTIVE_02", "github"],
  ["T_ACTIVE_02", "google"],
  ["E_VER_02", "linkedin"],
];
