// Applications and everything hanging off them. Status histories only use
// transitions allowed by employer/constants.ts ALLOWED_TRANSITIONS, plus the
// talent-only moves (WITHDRAWN from WITHDRAWABLE_STATUSES, ACCEPTED/DECLINED
// from OFFERED). seed.ts re-checks every path against those tables at runtime.
import type {
  ApplicationStatus,
  ScorecardRecommendation,
} from "@prisma/client";
import { qaId } from "../lib/ids";

type S = ApplicationStatus;
export const PATHS: Record<string, S[]> = {
  APPLIED: ["APPLIED"],
  REVIEWING: ["APPLIED", "REVIEWING"],
  SHORTLISTED: ["APPLIED", "REVIEWING", "SHORTLISTED"],
  INTERVIEW: ["APPLIED", "REVIEWING", "SHORTLISTED", "INTERVIEW"],
  OFFERED: ["APPLIED", "REVIEWING", "SHORTLISTED", "INTERVIEW", "OFFERED"],
  ACCEPTED: [
    "APPLIED",
    "REVIEWING",
    "SHORTLISTED",
    "INTERVIEW",
    "OFFERED",
    "ACCEPTED",
  ],
  DECLINED: [
    "APPLIED",
    "REVIEWING",
    "SHORTLISTED",
    "INTERVIEW",
    "OFFERED",
    "DECLINED",
  ],
  REJECTED: ["APPLIED", "REVIEWING", "REJECTED"],
  REJECTED_AFTER_INTERVIEW: [
    "APPLIED",
    "REVIEWING",
    "SHORTLISTED",
    "INTERVIEW",
    "REJECTED",
  ],
  REJECTED_DIRECT: ["APPLIED", "REJECTED"],
  WITHDRAWN: ["APPLIED", "WITHDRAWN"],
  WITHDRAWN_AFTER_SHORTLIST: [
    "APPLIED",
    "REVIEWING",
    "SHORTLISTED",
    "WITHDRAWN",
  ],
};

export interface ApplicationDef {
  key: string; // `${job}:${talent}`
  job: string;
  talent: string;
  path: keyof typeof PATHS;
  appliedDaysAgo: number;
  /** "profile" = talent's profile CV, a file name = another CV of theirs, "none" = no resume. */
  resume?: "profile" | "none" | string;
  coverLetter?: string;
  contactPhone?: string;
  notes?: string;
  rejectionReason?: string;
  offer?: {
    salary: string;
    benefits: string;
    startInDays: number;
    declineReason?: string;
  };
  scenario: string;
}

const A = (
  job: string,
  talent: string,
  path: keyof typeof PATHS,
  appliedDaysAgo: number,
  scenario: string,
  extra: Partial<ApplicationDef> = {},
): ApplicationDef => ({
  key: `${job}:${talent}`,
  job,
  talent,
  path,
  appliedDaysAgo,
  scenario,
  resume: "profile",
  ...extra,
});

const OFFER = {
  salary: "4,800 USD / month",
  benefits: "Remote stipend, health insurance, 13th-month salary",
  startInDays: 30,
};

export const APPLICATIONS: ApplicationDef[] = [
  // A1 — flagship: 9 competing candidates
  A(
    "A1",
    "T_ACTIVE_01",
    "INTERVIEW",
    9,
    "High match; interview completed; 3 scorecards over 2 rounds; both reviews; message thread; internal comments.",
    {
      coverLetter:
        "I have built NestJS payment services at Tiki for 3 years and would love to bring that to Mekong Cloud.",
      contactPhone: "+84 901 234 567",
    },
  ),
  A(
    "A1",
    "T_ACTIVE_03",
    "OFFERED",
    9,
    "Offer extended after completed interview (talent can accept/decline: PB56).",
    { offer: OFFER },
  ),
  A(
    "A1",
    "T_ACTIVE_02",
    "SHORTLISTED",
    8,
    "Shortlisted, no interview yet (PB60 propose target).",
  ),
  A(
    "A1",
    "T_MULTICV_01",
    "REVIEWING",
    7,
    "Applied with the backend CV (profile CV).",
  ),
  A(
    "A1",
    "T_INCOMPLETE_01",
    "APPLIED",
    6,
    "Low match, sparse CV. E2E target: employer moves it APPLIED→REVIEWING; seed resets it.",
  ),
  A(
    "A1",
    "T_NOEXP_01",
    "REJECTED",
    6,
    "Not suitable (ENTRY vs SENIOR), rejected with feedback.",
    {
      rejectionReason:
        "We are looking for 5+ years of backend experience for this role. Please apply to our Junior Backend Developer opening.",
    },
  ),
  A("A1", "T_POOL_01", "APPLIED", 5, "Unreviewed (viewedAt null)."),
  A(
    "A1",
    "T_POOL_02",
    "INTERVIEW",
    5,
    "Interview PROPOSED with 2 future slots (PB61 confirm target).",
  ),
  A("A1", "T_EDGE_01", "WITHDRAWN", 4, "Withdrawn by the talent (PB55)."),
  // A2
  A(
    "A2",
    "T_ACTIVE_02",
    "INTERVIEW",
    7,
    "Interview CONFIRMED for tomorrow (upcoming).",
  ),
  A("A2", "T_POOL_03", "REVIEWING", 6, "In review."),
  A("A2", "T_NEW_02", "APPLIED", 5, "Applied without any CV.", {
    resume: "none",
  }),
  A(
    "A2",
    "T_MULTICV_01",
    "SHORTLISTED",
    4,
    "Applied with a different CV (frontend) than the profile CV.",
    { resume: "cv-multicv-frontend.pdf" },
  ),
  A(
    "A2",
    "T_POOL_04",
    "REJECTED_DIRECT",
    4,
    "Rejected straight from APPLIED (no reason given).",
  ),
  // A3
  A(
    "A3",
    "T_ACTIVE_03",
    "ACCEPTED",
    20,
    "Offer accepted (hired). Talent reviewed employer; employer review still possible.",
    { offer: { ...OFFER, salary: "5,500 USD / month (contract)" } },
  ),
  A(
    "A3",
    "T_POOL_05",
    "APPLIED",
    10,
    "Mismatch: marketer applying to DevOps (AI matching 'not suitable').",
  ),
  A(
    "A3",
    "T_ACTIVE_01",
    "DECLINED",
    18,
    "Offer declined by the talent with a reason.",
    {
      offer: {
        ...OFFER,
        declineReason: "I accepted another offer with a longer contract term.",
      },
    },
  ),
  // A4
  A(
    "A4",
    "T_POOL_06",
    "INTERVIEW",
    5,
    "Interview CANCELLED by the employer with a reason (PB62).",
  ),
  A(
    "A4",
    "T_INCOMPLETE_01",
    "REVIEWING",
    4,
    "Second application of the incomplete profile.",
  ),
  A("A4", "T_EDGE_01", "APPLIED", 3, "Edge-case talent on an onsite job."),
  // A5
  A(
    "A5",
    "T_ACTIVE_02",
    "WITHDRAWN_AFTER_SHORTLIST",
    4,
    "Withdrawn after being shortlisted.",
  ),
  A("A5", "T_POOL_03", "APPLIED", 2, "New application."),
  // A6
  A("A6", "T_NOEXP_01", "SHORTLISTED", 3, "Good match for a junior role."),
  A("A6", "T_NEW_02", "REVIEWING", 3, "No CV, in review.", { resume: "none" }),
  A("A6", "T_POOL_04", "APPLIED", 2, "Junior candidate."),
  A(
    "A6",
    "T_PAUSED_01",
    "APPLIED",
    2,
    "Application from a paused account (still visible to the employer).",
  ),
  // A7
  A(
    "A7",
    "T_ACTIVE_03",
    "INTERVIEW",
    12,
    "Interview completed 2 days ago, NO scorecards and NO reviews yet (eligible for both).",
  ),
  A(
    "A7",
    "T_POOL_01",
    "REJECTED_AFTER_INTERVIEW",
    12,
    "Rejected after interview; NOT_RECOMMEND scorecard.",
    {
      rejectionReason:
        "Strong Java background but limited people-management experience.",
    },
  ),
  // A12 (closed)
  A("A12", "T_ACTIVE_01", "REJECTED", 50, "Rejected when the job was closed.", {
    rejectionReason: "The position has been filled.",
  }),
  A("A12", "T_POOL_02", "REJECTED", 48, "Rejected when the job was closed.", {
    rejectionReason: "The position has been filled.",
  }),
  A("A12", "T_AI_01", "WITHDRAWN", 47, "Withdrawn before closing."),
  // A13 (expired) — stale rows for the backlog-reminder cron
  A(
    "A13",
    "T_NOEXP_01",
    "APPLIED",
    40,
    "Stale APPLIED (>3 days) on an expired job.",
  ),
  A("A13", "T_POOL_05", "REVIEWING", 40, "Stale REVIEWING (>7 days)."),
  // A16 (stale ACTIVE)
  A(
    "A16",
    "T_POOL_06",
    "APPLIED",
    30,
    "Application on a job the expiry cron will expire.",
  ),
  // B1 — AI matching
  A(
    "B1",
    "T_AI_01",
    "INTERVIEW",
    6,
    "High match ML candidate; interview PROPOSED.",
    {
      coverLetter:
        "Search ranking and NLP in PyTorch is exactly what I do at Sea.",
    },
  ),
  A("B1", "T_ACTIVE_02", "APPLIED", 5, "Medium match (Python only, no ML)."),
  A("B1", "T_POOL_01", "REVIEWING", 5, "Low match (Java backend)."),
  A("B1", "T_NOEXP_01", "REJECTED", 5, "Not suitable (ENTRY vs SENIOR ML).", {
    rejectionReason: "This role needs production ML experience.",
  }),
  A(
    "B1",
    "T_PRIVATE_01",
    "SHORTLISTED",
    4,
    "Private-visibility talent who applied (visible to this employer through the application).",
  ),
  // B2
  A(
    "B2",
    "T_AI_01",
    "OFFERED",
    8,
    "Offer in SGD after a completed interview.",
    {
      offer: {
        salary: "6,500 SGD / month",
        benefits: "Health insurance, home office budget",
        startInDays: 21,
      },
    },
  ),
  A("B2", "T_POOL_02", "APPLIED", 6, "SQL-capable backend engineer."),
  A("B2", "T_INCOMPLETE_01", "WITHDRAWN", 5, "Withdrawn."),
  // B3
  A("B3", "T_AI_01", "REVIEWING", 10, "Second strong data application."),
  A(
    "B3",
    "T_ACTIVE_01",
    "APPLIED",
    8,
    "Created from an ACCEPTED job invitation.",
  ),
  // B4
  A("B4", "T_POOL_03", "SHORTLISTED", 4, "Designer, good match."),
  A(
    "B4",
    "T_EDGE_01",
    "INTERVIEW",
    4,
    "Interview CONFIRMED in 5 days on platform OTHER.",
  ),
  A(
    "B4",
    "T_PRIVATE_01",
    "APPLIED",
    3,
    "Low match (analyst on a design role).",
  ),
  // B5..B10
  A("B5", "T_ACTIVE_03", "APPLIED", 6, "Lead applying to onsite PM role."),
  A(
    "B5",
    "T_POOL_04",
    "REVIEWING",
    6,
    "Junior on senior onsite role (location mismatch).",
  ),
  A("B6", "T_POOL_06", "APPLIED", 2, "QA engineer on freelance research role."),
  A("B7", "T_NEW_02", "APPLIED", 1, "No CV.", { resume: "none" }),
  A("B7", "T_PAUSED_01", "REVIEWING", 2, "Paused talent, in review."),
  A(
    "B8",
    "T_POOL_05",
    "SHORTLISTED",
    4,
    "Marketer on marketing role (high match).",
  ),
  A(
    "B8",
    "T_MULTICV_01",
    "APPLIED",
    3,
    "Engineer on marketing role (low match).",
  ),
  A("B9", "T_AI_01", "REJECTED", 45, "Closed job.", {
    rejectionReason: "Position filled internally.",
  }),
  A("B10", "T_POOL_01", "APPLIED", 65, "Expired job."),
  // Edge company
  A(
    "E1",
    "T_EDGE_01",
    "REVIEWING",
    1,
    "Edge talent on edge job (long texts on both sides).",
  ),
  A("E1", "T_POOL_02", "APPLIED", 1, "Regular talent on the boundary job."),
  A("E2", "T_ACTIVE_02", "APPLIED", 1, "Minimal job."),
];

export const applicationId = (key: string): string =>
  qaId(`application:${key}`);

// ─── Interviews (1:1 with an application) ─────────────────────────────────
export interface InterviewDef {
  app: string;
  status: "PROPOSED" | "CONFIRMED" | "CANCELLED";
  title: string;
  platform: "GOOGLE_MEET" | "ZOOM" | "MS_TEAMS" | "OTHER";
  durationMinutes: number;
  /** Day offsets from the anchor (negative = past) with UTC hour. */
  slots: [number, number][];
  confirmedIndex?: number;
  interviewer?: string;
  cancelReason?: string;
  scenario: string;
}

export const INTERVIEWS: InterviewDef[] = [
  {
    app: "A1:T_ACTIVE_01",
    status: "CONFIRMED",
    title: "Vòng 2 - System design",
    platform: "GOOGLE_MEET",
    durationMinutes: 60,
    slots: [
      [-3, 3],
      [-2, 7],
    ],
    confirmedIndex: 0,
    interviewer: "E_INTERVIEWER_01",
    scenario: "Completed; multi-round scorecards; reviews both ways.",
  },
  {
    app: "A1:T_ACTIVE_03",
    status: "CONFIRMED",
    title: "Vòng 1 - Kỹ thuật",
    platform: "ZOOM",
    durationMinutes: 45,
    slots: [[-5, 2]],
    confirmedIndex: 0,
    interviewer: "E_INTERVIEWER_01",
    scenario: "Completed, led to an offer.",
  },
  {
    app: "A1:T_POOL_02",
    status: "PROPOSED",
    title: "Vòng 1 - Kỹ thuật",
    platform: "ZOOM",
    durationMinutes: 45,
    slots: [
      [2, 3],
      [3, 7],
    ],
    interviewer: "E_INTERVIEWER_01",
    scenario: "Awaiting talent confirmation (2 slots).",
  },
  {
    app: "A2:T_ACTIVE_02",
    status: "CONFIRMED",
    title: "Vòng 1 - Frontend",
    platform: "MS_TEAMS",
    durationMinutes: 60,
    slots: [
      [1, 2],
      [2, 2],
    ],
    confirmedIndex: 0,
    interviewer: "E_RECRUITER_01",
    scenario: "Upcoming tomorrow (agenda, .ics download).",
  },
  {
    app: "A3:T_ACTIVE_03",
    status: "CONFIRMED",
    title: "Vòng cuối - Culture fit",
    platform: "GOOGLE_MEET",
    durationMinutes: 30,
    slots: [[-12, 4]],
    confirmedIndex: 0,
    scenario: "Completed, offer accepted.",
  },
  {
    app: "A3:T_ACTIVE_01",
    status: "CONFIRMED",
    title: "Vòng 1 - Kỹ thuật",
    platform: "GOOGLE_MEET",
    durationMinutes: 60,
    slots: [[-9, 3]],
    confirmedIndex: 0,
    scenario: "Completed, offer later declined.",
  },
  {
    app: "A4:T_POOL_06",
    status: "CANCELLED",
    title: "Vòng 1 - Onsite test",
    platform: "OTHER",
    durationMinutes: 90,
    slots: [[1, 3]],
    interviewer: "E_HM_01",
    cancelReason:
      "The hiring manager is travelling that week; we will send new slots soon.",
    scenario: "Cancelled by the employer.",
  },
  {
    app: "A7:T_ACTIVE_03",
    status: "CONFIRMED",
    title: "Vòng 1 - Leadership",
    platform: "ZOOM",
    durationMinutes: 60,
    slots: [[-2, 1]],
    confirmedIndex: 0,
    interviewer: "E_HM_01",
    scenario: "Completed but nobody submitted a scorecard yet.",
  },
  {
    app: "A7:T_POOL_01",
    status: "CONFIRMED",
    title: "Vòng 1 - Leadership",
    platform: "ZOOM",
    durationMinutes: 60,
    slots: [[-6, 1]],
    confirmedIndex: 0,
    interviewer: "E_INTERVIEWER_01",
    scenario: "Completed, candidate rejected.",
  },
  {
    app: "B1:T_AI_01",
    status: "PROPOSED",
    title: "Round 1 - ML deep dive",
    platform: "GOOGLE_MEET",
    durationMinutes: 90,
    slots: [
      [4, 2],
      [5, 2],
    ],
    scenario: "Awaiting confirmation.",
  },
  {
    app: "B2:T_AI_01",
    status: "CONFIRMED",
    title: "Round 1 - Case study",
    platform: "ZOOM",
    durationMinutes: 60,
    slots: [[-4, 2]],
    confirmedIndex: 0,
    interviewer: "E_RECRUITER_02",
    scenario: "Completed, offer extended.",
  },
  {
    app: "B4:T_EDGE_01",
    status: "CONFIRMED",
    title: "Portfolio review",
    platform: "OTHER",
    durationMinutes: 180,
    slots: [
      [5, 1],
      [6, 1],
    ],
    confirmedIndex: 1,
    scenario: "Upcoming in 6 days, max duration 180.",
  },
];

// ─── Scorecards (company-internal, per author per round) ──────────────────
export interface ScorecardDef {
  app: string;
  author: string;
  round: number;
  roundName: string;
  ratings: [number, number, number]; // technical, communication, culture fit
  recommendation: ScorecardRecommendation;
  strengths: string;
  improvements: string;
  note?: string;
}

export const SCORECARDS: ScorecardDef[] = [
  {
    app: "A1:T_ACTIVE_01",
    author: "E_INTERVIEWER_01",
    round: 1,
    roundName: "Vòng 1 - Kỹ thuật",
    ratings: [5, 4, 4],
    recommendation: "RECOMMEND",
    strengths: "Solid NestJS and PostgreSQL design; clear about trade-offs.",
    improvements: "Could go deeper on observability.",
  },
  {
    app: "A1:T_ACTIVE_01",
    author: "E_VER_01",
    round: 1,
    roundName: "Vòng 1 - Kỹ thuật",
    ratings: [5, 5, 4],
    recommendation: "STRONGLY_RECOMMEND",
    strengths: "Excellent payment-domain knowledge.",
    improvements: "None significant.",
    note: "Move to system design quickly.",
  },
  {
    app: "A1:T_ACTIVE_01",
    author: "E_HM_01",
    round: 2,
    roundName: "Vòng 2 - System design",
    ratings: [4, 4, 5],
    recommendation: "RECOMMEND",
    strengths: "Good partitioning strategy for the ledger.",
    improvements: "Capacity estimates were rough.",
  },
  {
    app: "A1:T_ACTIVE_03",
    author: "E_INTERVIEWER_01",
    round: 1,
    roundName: "Vòng 1 - Kỹ thuật",
    ratings: [5, 5, 5],
    recommendation: "STRONGLY_RECOMMEND",
    strengths: "Senior beyond the role; great mentoring examples.",
    improvements: "Salary expectations above band.",
  },
  {
    app: "A1:T_ACTIVE_03",
    author: "E_VER_01",
    round: 1,
    roundName: "Vòng 1 - Kỹ thuật",
    ratings: [4, 5, 5],
    recommendation: "RECOMMEND",
    strengths: "Calm, structured communicator.",
    improvements: "Less hands-on with NestJS.",
  },
  {
    app: "A3:T_ACTIVE_03",
    author: "E_VER_01",
    round: 1,
    roundName: "Vòng cuối - Culture fit",
    ratings: [5, 5, 5],
    recommendation: "STRONGLY_RECOMMEND",
    strengths: "Deep Kubernetes and Terraform experience.",
    improvements: "None.",
  },
  {
    app: "A3:T_ACTIVE_01",
    author: "E_VER_01",
    round: 1,
    roundName: "Vòng 1 - Kỹ thuật",
    ratings: [3, 4, 4],
    recommendation: "NEUTRAL",
    strengths: "Docker basics fine.",
    improvements: "Limited Terraform and Kubernetes.",
  },
  {
    app: "A7:T_POOL_01",
    author: "E_INTERVIEWER_01",
    round: 1,
    roundName: "Vòng 1 - Leadership",
    ratings: [4, 2, 2],
    recommendation: "NOT_RECOMMEND",
    strengths: "Strong Java engineer.",
    improvements: "No people-management experience.",
  },
  {
    app: "B2:T_AI_01",
    author: "E_VER_02",
    round: 1,
    roundName: "Round 1 - Case study",
    ratings: [5, 4, 4],
    recommendation: "STRONGLY_RECOMMEND",
    strengths: "Excellent SQL and dashboard storytelling.",
    improvements: "Tableau specifics.",
  },
  {
    app: "B2:T_AI_01",
    author: "E_RECRUITER_02",
    round: 1,
    roundName: "Round 1 - Case study",
    ratings: [4, 4, 5],
    recommendation: "RECOMMEND",
    strengths: "Great culture add.",
    improvements: "Notice period negotiation.",
  },
];

// ─── Reviews (two-way, only after a completed interview) ──────────────────
export interface ReviewDef {
  app: string;
  direction: "TALENT_TO_EMPLOYER" | "EMPLOYER_TO_TALENT";
  overall: number;
  communication?: number;
  professionalism?: number;
  interviewProcess?: number;
  reliability?: number;
  title: string;
  comment: string;
}

export const REVIEWS: ReviewDef[] = [
  {
    app: "A1:T_ACTIVE_01",
    direction: "TALENT_TO_EMPLOYER",
    overall: 5,
    communication: 5,
    professionalism: 5,
    interviewProcess: 4,
    title: "Well-organised interview",
    comment:
      "Clear agenda, punctual interviewers and fast feedback after each round.",
  },
  {
    app: "A1:T_ACTIVE_01",
    direction: "EMPLOYER_TO_TALENT",
    overall: 5,
    communication: 5,
    professionalism: 5,
    reliability: 5,
    title: "Excellent candidate",
    comment:
      "Prepared, on time, and communicated trade-offs very clearly during the design round.",
  },
  {
    app: "A3:T_ACTIVE_03",
    direction: "TALENT_TO_EMPLOYER",
    overall: 4,
    communication: 4,
    professionalism: 5,
    interviewProcess: 4,
    title: "Smooth contract hiring",
    comment:
      "Short process, transparent contract terms, friendly team throughout.",
  },
  {
    app: "B2:T_AI_01",
    direction: "EMPLOYER_TO_TALENT",
    overall: 4,
    communication: 4,
    professionalism: 5,
    reliability: 4,
    title: "Strong analyst",
    comment:
      "Thoughtful case study presentation and quick follow-up on open questions.",
  },
];
