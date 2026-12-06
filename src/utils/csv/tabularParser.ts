import { DEFAULT_SUBJECTS } from "../../constants/defaultSubjects";
import type {
  AssessmentCategory,
  ClassScoreComponent,
  FeeStatus,
  SavedSubject,
  SchoolSettings,
  StudentRecord,
} from "../../types";
import { downloadBlob } from "../fileDownload";

/**
 * Neutralizes CSV formula prefixes on text values when generating downloadable CSV files.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const raw = String(value);
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Builds default subjects for a newly created student, attaching configured SBA tasks
 * from `settings.subjectComponentMap`.
 */
export function buildDefaultSubjectsForStudent(settings: SchoolSettings): SavedSubject[] {
  const subjectNames =
    settings.defaultSubjects && settings.defaultSubjects.length > 0
      ? settings.defaultSubjects
      : DEFAULT_SUBJECTS[settings.level] || [];

  return subjectNames.map((subName) => {
    const configuredTasks = settings.subjectComponentMap?.[subName];
    const classScoreComponents: ClassScoreComponent[] | undefined =
      settings.examType !== "MOCK" && configuredTasks && configuredTasks.length > 0
        ? configuredTasks.map((task) => ({
            id: crypto.randomUUID(),
            name: task.name,
            score: 0,
            maxScore: task.maxScore,
            category: task.category,
          }))
        : undefined;

    return {
      id: crypto.randomUUID(),
      name: subName,
      classScore: 0,
      examScore: 0,
      ...(classScoreComponents ? { classScoreComponents } : {}),
    };
  });
}

function detectDelimiter(lines: string[]): "\t" | "," | ";" {
  const sample = lines.slice(0, 5).join("\n");
  const tabCount = (sample.match(/\t/g) || []).length;
  const commaCount = (sample.match(/,/g) || []).length;
  const semiCount = (sample.match(/;/g) || []).length;
  if (tabCount >= commaCount && tabCount >= semiCount && tabCount > 0) return "\t";
  if (semiCount > commaCount) return ";";
  return ",";
}

/**
 * Parses CSV or tab-separated spreadsheet paste (RFC-4180 quoted cells supported).
 */
export function parseTabularText(rawText: string): string[][] {
  const cleaned = rawText.replace(/^\uFEFF/, "").trim();
  if (!cleaned) return [];

  const nonEmptyLines = cleaned.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (nonEmptyLines.length === 0) return [];

  const delimiter = detectDelimiter(nonEmptyLines);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const char = cleaned[i];
    const nextChar = cleaned[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentCell += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentCell += char;
      }
      continue;
    }

    if (char === '"' && currentCell.trim().length === 0) {
      currentCell = "";
      inQuotes = true;
    } else if (char === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = "";
    } else if (char === "\r" && nextChar === "\n") {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentCell = "";
      i++;
    } else if (char === "\n" || char === "\r") {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentCell = "";
    } else {
      currentCell += char;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((c) => c.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

export function normalizeStudentNameKey(name: string): string {
  return name.replace(/\s+/g, " ").trim().toLowerCase();
}

export function stripNameListPrefix(name: string): string {
  return name
    .replace(/^\s*(?:\d+\s*[.):-]\s*|[-•*]\s+)/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export type StudentMatchMethod = "student_ref" | "admission_no" | "name";

export interface DetailedStudentLookup {
  byId: Map<string, StudentRecord>;
  byAdmissionNo: Map<string, StudentRecord[]>;
  byNameKey: Map<string, StudentRecord[]>;
  byReversedNameKey: Map<string, StudentRecord[]>;
}

export type StudentIdentityMatch =
  | { status: "matched"; student: StudentRecord; method: StudentMatchMethod }
  | {
      status: "ambiguous_homonym";
      candidates: StudentRecord[];
      reason: "duplicate_name" | "duplicate_admission_no";
    }
  | { status: "unmatched"; reason?: "unknown_student_ref" | "not_found" };

function appendUniqueStudent(
  map: Map<string, StudentRecord[]>,
  key: string,
  student: StudentRecord,
): void {
  if (!key) return;
  const list = map.get(key) ?? [];
  if (!list.some((item) => item.id === student.id)) {
    list.push(student);
    map.set(key, list);
  }
}

/**
 * Indexes students by Repota `id`, normalized `admissionNumber`, normalized full name, and
 * reversed-token name so score imports can distinguish homonyms without silent collisions.
 */
export function buildDetailedStudentLookup(
  existingStudents: StudentRecord[],
): DetailedStudentLookup {
  const byId = new Map<string, StudentRecord>();
  const byAdmissionNo = new Map<string, StudentRecord[]>();
  const byNameKey = new Map<string, StudentRecord[]>();
  const byReversedNameKey = new Map<string, StudentRecord[]>();

  existingStudents.forEach((student) => {
    const idKey = student.id.trim().toLowerCase();
    if (idKey && !byId.has(idKey)) {
      byId.set(idKey, student);
    }

    const admKey = student.admissionNumber?.trim().toUpperCase();
    if (admKey) {
      appendUniqueStudent(byAdmissionNo, admKey, student);
    }

    const exactKey = normalizeStudentNameKey(student.name);
    appendUniqueStudent(byNameKey, exactKey, student);

    const stripped = normalizeStudentNameKey(stripNameListPrefix(student.name));
    if (stripped && stripped !== exactKey) {
      appendUniqueStudent(byNameKey, stripped, student);
    }

    const parts = exactKey.split(" ").filter(Boolean);
    if (parts.length >= 2) {
      const reversed = `${parts[parts.length - 1]} ${parts.slice(0, -1).join(" ")}`;
      appendUniqueStudent(byReversedNameKey, reversed, student);
    }
  });

  return { byId, byAdmissionNo, byNameKey, byReversedNameKey };
}

/**
 * Resolves a CSV row to a single student in deterministic priority order:
 * `Student Ref` (UUID) -> `Admission No` -> normalized `Name`.
 * Ambiguous homonyms return `ambiguous_homonym` instead of guessing the first match.
 */
export function resolveStudentIdentity({
  studentRef,
  admissionNo,
  rawName,
  lookup,
}: {
  studentRef?: string;
  admissionNo?: string;
  rawName: string;
  lookup: DetailedStudentLookup;
}): StudentIdentityMatch {
  const refKey = studentRef?.trim().toLowerCase();
  if (refKey) {
    if (lookup.byId.has(refKey)) {
      return { status: "matched", student: lookup.byId.get(refKey)!, method: "student_ref" };
    }
    return { status: "unmatched", reason: "unknown_student_ref" };
  }

  const admKey = admissionNo?.trim().toUpperCase();
  if (admKey) {
    const admMatches = lookup.byAdmissionNo.get(admKey);
    if (admMatches && admMatches.length === 1) {
      return { status: "matched", student: admMatches[0], method: "admission_no" };
    }
    if (admMatches && admMatches.length > 1) {
      return {
        status: "ambiguous_homonym",
        candidates: admMatches,
        reason: "duplicate_admission_no",
      };
    }
  }

  const candidateKeys: string[] = [];
  const exact = normalizeStudentNameKey(rawName);
  if (exact) candidateKeys.push(exact);

  const stripped = normalizeStudentNameKey(stripNameListPrefix(rawName));
  if (stripped && !candidateKeys.includes(stripped)) candidateKeys.push(stripped);

  if (rawName.includes(",")) {
    const commaParts = rawName
      .split(",")
      .map((p) => p.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    if (commaParts.length === 2) {
      const reordered = `${commaParts[1]} ${commaParts[0]}`.toLowerCase();
      if (reordered && !candidateKeys.includes(reordered)) {
        candidateKeys.push(reordered);
      }
    }
  }

  for (const key of candidateKeys) {
    const nameMatches = lookup.byNameKey.get(key);
    if (nameMatches && nameMatches.length === 1) {
      return { status: "matched", student: nameMatches[0], method: "name" };
    }
    if (nameMatches && nameMatches.length > 1) {
      return {
        status: "ambiguous_homonym",
        candidates: nameMatches,
        reason: "duplicate_name",
      };
    }
  }

  for (const key of candidateKeys) {
    const reversedMatches = lookup.byReversedNameKey.get(key);
    if (reversedMatches && reversedMatches.length === 1) {
      return { status: "matched", student: reversedMatches[0], method: "name" };
    }
    if (reversedMatches && reversedMatches.length > 1) {
      return {
        status: "ambiguous_homonym",
        candidates: reversedMatches,
        reason: "duplicate_name",
      };
    }
  }

  return { status: "unmatched", reason: "not_found" };
}

export function buildStudentLookup(existingStudents: StudentRecord[]): Map<string, StudentRecord> {
  const byKey = new Map<string, StudentRecord>();
  const reversedCandidates = new Map<string, StudentRecord[]>();

  existingStudents.forEach((student) => {
    const exactKey = normalizeStudentNameKey(student.name);
    if (!byKey.has(exactKey)) {
      byKey.set(exactKey, student);
    }

    const stripped = normalizeStudentNameKey(stripNameListPrefix(student.name));
    if (stripped && !byKey.has(stripped)) {
      byKey.set(stripped, student);
    }

    const parts = exactKey.split(" ").filter(Boolean);
    if (parts.length >= 2) {
      const reversed = `${parts[parts.length - 1]} ${parts.slice(0, -1).join(" ")}`;
      const list = reversedCandidates.get(reversed) ?? [];
      list.push(student);
      reversedCandidates.set(reversed, list);
    }
  });

  reversedCandidates.forEach((matches, reversedKey) => {
    if (matches.length === 1 && !byKey.has(reversedKey)) {
      byKey.set(reversedKey, matches[0]);
    }
  });

  return byKey;
}

export function findMatchingStudent(
  rawName: string,
  lookup: Map<string, StudentRecord>,
): StudentRecord | undefined {
  const exact = normalizeStudentNameKey(rawName);
  if (lookup.has(exact)) return lookup.get(exact);

  const stripped = normalizeStudentNameKey(stripNameListPrefix(rawName));
  if (stripped && lookup.has(stripped)) return lookup.get(stripped);

  if (rawName.includes(",")) {
    const commaParts = rawName
      .split(",")
      .map((p) => p.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    if (commaParts.length === 2) {
      const reordered = `${commaParts[1]} ${commaParts[0]}`.toLowerCase();
      if (lookup.has(reordered)) return lookup.get(reordered);
    }
  }

  return undefined;
}

export function extractHeaderMaxScore(header: string): number | undefined {
  const match =
    header.match(/\(\s*(?:\/\s*|max\s*)?(\d{1,3})\s*\)/i) ??
    header.match(/\[\s*(?:\/\s*)?(\d{1,3})\s*\]/i) ??
    header.match(/\/\s*(\d{1,3})\s*$/);
  if (!match) return undefined;
  const num = Number(match[1]);
  return Number.isFinite(num) && num >= 1 && num <= 100 ? num : undefined;
}

export function cleanTaskNameFromHeader(header: string): string {
  return header
    .replace(/\(\s*(?:\/\s*|max\s*)?\d{1,3}\s*\)/gi, "")
    .replace(/\[\s*(?:\/\s*)?\d{1,3}\s*\]/gi, "")
    .replace(/\/\s*\d{1,3}\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function inferAssessmentCategory(name: string): AssessmentCategory {
  const lower = name.toLowerCase();
  if (lower.includes("project")) return "PROJECT";
  if (lower.includes("group")) return "GROUP";
  if (
    lower.includes("homework") ||
    lower.includes("home work") ||
    lower.includes("assignment") ||
    /\bhw\b/.test(lower)
  ) {
    return "HOMEWORK";
  }
  return "CAT";
}

export function normalizeComponentNameKey(name: string): string {
  return cleanTaskNameFromHeader(name).toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function normalizeHeader(header: string): string {
  return normalizeComponentNameKey(header);
}

export const NAME_COLUMN_HEADERS = new Set([
  "name",
  "names",
  "studentname",
  "studentnames",
  "fullname",
  "fullnames",
  "student",
  "pupil",
  "pupilname",
  "candidate",
  "candidatename",
  "learner",
  "learnername",
]);

export const STUDENT_REF_HEADERS = new Set([
  "studentref",
  "ref",
  "repotaref",
  "studentuid",
  "uid",
]);

/**
 * Resolves `Student Ref`, `Admission No`, and `Name` column indices in priority order so an
 * unlabelled or renamed Name column never hijacks `Student Ref` / `Admission No` at index `0`.
 */
export function resolveScoreIdentityColumns(normalizedHeaders: string[]): {
  nameCol: number;
  studentRefCol: number;
  admissionNoCol: number;
} {
  const studentRefCol = normalizedHeaders.findIndex((h) => STUDENT_REF_HEADERS.has(h));
  const admissionNoCol = normalizedHeaders.findIndex(
    (h, idx) => idx !== studentRefCol && ADMISSION_NO_HEADERS.has(h),
  );
  const explicitNameCol = normalizedHeaders.findIndex(
    (h, idx) => idx !== studentRefCol && idx !== admissionNoCol && NAME_COLUMN_HEADERS.has(h),
  );
  const nameCol =
    explicitNameCol >= 0
      ? explicitNameCol
      : studentRefCol === -1 && admissionNoCol === -1 && normalizedHeaders.length > 0
        ? 0
        : -1;

  return { nameCol, studentRefCol, admissionNoCol };
}

export const ADMISSION_NO_HEADERS = new Set([
  "admissionno",
  "admissionnumber",
  "admno",
  "studentid",
  "indexno",
  "indexnumber",
]);

export const IGNORED_SCORE_METADATA_HEADERS = new Set([
  "sn",
  "no",
  "serial",
  "serialno",
  "serialnumber",
  "gender",
  "sex",
  "class",
  "classname",
  "stream",
  "dob",
  "dateofbirth",
]);

export const DERIVED_EXPORT_HEADERS = new Set([
  "taskscore",
  "rawtotal",
  "sbapace",
  "subjectclassscore",
  "weightedexam",
  "total",
  "totalscore",
  "grade",
  "position",
  "remark",
  "average",
  "aggregate",
]);

export function formatTemplateHeaderCell(header: string): string {
  return /[,"\n\r]/.test(header) || /^[=+\-@\t\r]/.test(header) ? escapeCsvCell(header) : header;
}

export function parseGenderValue(raw: string | undefined): {
  gender: "Male" | "Female";
  explicit: boolean;
} {
  if (!raw) return { gender: "Male", explicit: false };
  const normalized = raw.trim().toLowerCase();
  if (["f", "female", "girl", "woman"].includes(normalized)) {
    return { gender: "Female", explicit: true };
  }
  if (["m", "male", "boy", "man"].includes(normalized)) {
    return { gender: "Male", explicit: true };
  }
  return { gender: "Male", explicit: false };
}

export function parseFeeStatusValue(raw: string | undefined): FeeStatus | undefined {
  if (!raw) return undefined;
  const norm = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (norm === "PAID" || norm === "FULL") return "PAID";
  if (norm === "PART_PAID" || norm === "PART" || norm === "PARTIAL") return "PART_PAID";
  if (norm === "OWING" || norm === "UNPAID") return "OWING";
  if (norm === "SCHOLARSHIP" || norm === "EXEMPT") return "SCHOLARSHIP";
  return undefined;
}

export function parseOptionalNumber(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const match = trimmed.match(
    /^(?:(?:GH₵|GHS|₵)\s*)?([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[+-]?\.\d+)\s*%?$/i,
  );
  if (!match) return undefined;
  const parsed = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

/**
 * Triggers a browser CSV download cleanly.
 */
export function downloadCsvFile(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  downloadBlob(blob, filename.endsWith(".csv") ? filename : `${filename}.csv`);
}
