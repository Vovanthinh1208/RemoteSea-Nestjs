// Generates real, text-extractable PDF CVs from the talent catalog (pdfkit is
// already an app dependency). Content mirrors each profile, so AI CV analysis
// and humans see a consistent candidate. Invalid fixtures are harmless files
// for upload-validation tests only; they are never uploaded by the seed.
import PDFDocument from "pdfkit";
import {
  TALENTS,
  accountByKey,
  emailOf,
  type TalentDef,
} from "../data/accounts";

export interface CvFixture {
  file: string;
  account: string;
  kind: string; // what AI/validation scenario it represents
}

const FIXED_DATE = new Date("2026-01-01T00:00:00Z");

function render(
  lines: { text: string; size?: number; bold?: boolean; gap?: number }[],
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 50, bottom: 50, left: 50, right: 50 },
      info: {
        Title: "CV",
        Author: "RemoteSEA QA seed",
        CreationDate: FIXED_DATE,
      },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    for (const l of lines) {
      doc.font(l.bold ? "Helvetica-Bold" : "Helvetica").fontSize(l.size ?? 10);
      // Standard PDF fonts are WinAnsi: strip Vietnamese diacritics so the text stays extractable.
      doc.text(
        l.text
          .normalize("NFD")
          .replace(/[̀-ͯ]/g, "")
          .replace(/đ/g, "d")
          .replace(/Đ/g, "D"),
      );
      if (l.gap)
        (doc as unknown as { moveDown(lines?: number): void }).moveDown(l.gap);
    }
    doc.end();
  });
}

const fmt = (ym: [number, number]): string =>
  `${String(ym[1]).padStart(2, "0")}/${ym[0]}`;

function cvLines(
  t: TalentDef,
  overrides: { headline?: string; summary?: string; skills?: string[] } = {},
) {
  const a = accountByKey.get(t.account)!;
  const lines: { text: string; size?: number; bold?: boolean; gap?: number }[] =
    [
      { text: a.name, size: 18, bold: true },
      { text: overrides.headline ?? t.headline ?? "", size: 12 },
      {
        text: `${emailOf(t.account)} | ${t.location ?? ""} ${t.country ?? ""}`.trim(),
        gap: 1,
      },
    ];
  if (overrides.summary ?? t.bio)
    lines.push(
      { text: "SUMMARY", bold: true, size: 12 },
      { text: (overrides.summary ?? t.bio)!.slice(0, 600), gap: 1 },
    );
  if (t.experience?.length) {
    lines.push({ text: "EXPERIENCE", bold: true, size: 12 });
    for (const e of t.experience) {
      lines.push({
        text: `${e.title} - ${e.company} (${fmt(e.from)} - ${e.to ? fmt(e.to) : "Present"})`,
        bold: true,
      });
      if (e.description) lines.push({ text: e.description.slice(0, 300) });
    }
    lines.push({ text: "", gap: 1 });
  }
  const skills =
    overrides.skills ?? t.skills.map(([s, y]) => (y ? `${s} (${y}y)` : s));
  if (skills.length)
    lines.push(
      { text: "SKILLS", bold: true, size: 12 },
      { text: skills.join(", "), gap: 1 },
    );
  if (t.education?.length) {
    lines.push({ text: "EDUCATION", bold: true, size: 12 });
    for (const e of t.education)
      lines.push({
        text: `${e.degree ?? ""} - ${e.school} (${e.startYear}-${e.endYear ?? "now"})`,
      });
  }
  if (t.languages?.length)
    lines.push(
      { text: "", gap: 0.5 },
      { text: "LANGUAGES", bold: true, size: 12 },
      { text: t.languages.map(([n, l]) => `${n}: ${l}`).join(", ") },
    );
  return lines;
}

const KINDS: Record<string, string> = {
  "cv-active-01.pdf":
    "Well-structured CV, senior backend (AI: high fit for A1)",
  "cv-active-02.pdf": "Many skills (15)",
  "cv-active-03.pdf": "Long experience (12 years, 5 roles)",
  "cv-incomplete-01.pdf":
    "Sparse CV missing summary/experience/education (AI: 'missing information')",
  "cv-noexp-01.pdf": "Little experience (fresh graduate)",
  "cv-multicv-backend.pdf": "Multiple CVs #1: backend-focused (profile CV)",
  "cv-multicv-frontend.pdf":
    "Multiple CVs #2: frontend-focused (used for one application)",
  "cv-ai-01.pdf": "Well-structured ML CV (AI: high fit for B1)",
  "cv-edge-01.pdf": "Very long content (edge case)",
  "cv-private-01.pdf": "Analyst CV",
  "cv-paused-01.pdf": "Analyst CV (paused account)",
  "cv-pool-05.pdf":
    "Marketing CV, mismatched with DevOps job A3 (AI: 'not suitable')",
};

export async function buildCvFixtures(): Promise<
  { fixture: CvFixture; bytes: Buffer }[]
> {
  const out: { fixture: CvFixture; bytes: Buffer }[] = [];
  for (const t of TALENTS) {
    if (!t.cv) continue;
    let lines = cvLines(t);
    if (t.cv === "cv-incomplete-01.pdf")
      lines = lines
        .slice(0, 3)
        .concat([
          { text: "SKILLS", bold: true, size: 12 },
          { text: "JavaScript, SQL" },
        ]);
    out.push({
      fixture: {
        file: t.cv,
        account: t.account,
        kind: KINDS[t.cv] ?? "Candidate CV",
      },
      bytes: await render(lines),
    });
  }
  const multi = TALENTS.find((t) => t.account === "T_MULTICV_01")!;
  out.push({
    fixture: {
      file: "cv-multicv-frontend.pdf",
      account: multi.account,
      kind: KINDS["cv-multicv-frontend.pdf"]!,
    },
    bytes: await render(
      cvLines(multi, {
        headline: "Frontend Engineer · React, TypeScript",
        summary:
          "Frontend-focused CV: React, TypeScript, design systems and accessibility.",
        skills: [
          "React (3y)",
          "TypeScript (4y)",
          "JavaScript (4y)",
          "Playwright (1y)",
        ],
      }),
    ),
  });
  return out;
}

/** Company legal document for the PB83 verification queue (private, OWNER/ADMIN only). */
export function buildVerificationPdf(): Promise<Buffer> {
  return render([
    {
      text: "CERTIFICATE OF BUSINESS REGISTRATION (QA TEST FIXTURE)",
      size: 14,
      bold: true,
      gap: 1,
    },
    { text: "Company: QA Saigon Robotics" },
    { text: "Registration no.: QA-0000000000 (fictitious, test data only)" },
    { text: "Address: Thu Duc, Ho Chi Minh City, Vietnam", gap: 1 },
    {
      text: "This document is synthetic test data generated by the RemoteSEA QA seed.",
    },
  ]);
}

/** Invalid upload fixtures (safe, tiny). Written to disk only; never uploaded. */
export function invalidFixtures(): {
  file: string;
  bytes: Buffer;
  purpose: string;
}[] {
  return [
    {
      file: "invalid-not-a-pdf.pdf",
      bytes: Buffer.from("This is plain text with a .pdf extension.\n"),
      purpose:
        "Extension says PDF, content is text: parser must reject (PB53/PB66).",
    },
    {
      file: "invalid-empty.pdf",
      bytes: Buffer.alloc(0),
      purpose: "Zero-byte file.",
    },
    {
      file: "invalid-truncated.pdf",
      bytes: Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog"),
      purpose: "Truncated/corrupted PDF.",
    },
    {
      file: "invalid-wrong-type.txt",
      bytes: Buffer.from("Not an allowed resume content type (text/plain).\n"),
      purpose: "Disallowed content type for presign (only PDF/DOCX).",
    },
  ];
}
