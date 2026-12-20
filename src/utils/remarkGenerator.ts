// src/utils/remarkGenerator.ts
import type {
  AcademicPeriod,
  ExamType,
  GhanaRegion,
  ProcessedStudent,
  SchoolLevel,
  SchoolSettings,
} from "../types";
import {
  CONDUCT_ENTRIES,
  FINAL_EXAM_REMARKS,
  HEADMASTER_BANK,
  INTEREST_ENTRIES,
  MOCK_REMARK_BANK,
  REMARK_BANK,
  type ConductEntry,
  type InterestEntry,
  type RemarkTier,
  type SchoolType,
} from "../constants/remarks";
import { parseClassLevelHint } from "./classLevelNormalizer";

export interface TeacherRemarkOptions {
  className?: string;
  examType?: ExamType;
  schoolType?: SchoolType;
  includeSubjectInsights?: boolean;
  seed?: string;
}

export interface HeadmasterRemarkOptions {
  level?: SchoolLevel;
  examType?: ExamType;
  promotionStatus?: string;
  className?: string;
}

export interface ConductFilterContext {
  level?: SchoolLevel;
  schoolType?: SchoolType;
  averageScore?: number;
  attendancePct?: number;
  allowNeedsAttention?: boolean;
  /** When `true` (e.g., manual Browse picker), keeps attendance-gated traits visible before Days Present is entered. */
  ignoreAttendanceFilter?: boolean;
}

export interface SubjectInsightOptions {
  /** Abbreviates verbose GES subject names (e.g., `Religious and Moral Education` -> `R.M.E.`). */
  compact?: boolean;
  /** Returns only the single strongest or weakest subject sentence when combined length is tight. */
  singleFocusOnly?: boolean;
}

export interface InterestFilterContext {
  level?: SchoolLevel;
  schoolType?: SchoolType;
  region?: GhanaRegion;
}

const CORE_SUBJECT_PRIORITY = [
  "english language",
  "english",
  "mathematics",
  "core mathematics",
  "integrated science",
  "science",
  "social studies",
  "literacy",
  "numeracy",
];

function hashSeedToIndex(seed: string, length: number): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % length;
}

function normalizeExclude(exclude?: string | readonly string[]): string[] {
  if (!exclude) return [];
  if (typeof exclude === "string") return exclude ? [exclude] : [];
  return exclude.filter(Boolean);
}

/**
 * Picks an unused entry from `pool`, matching exclusions by exact value or prefix
 * (so base remarks combined with subject insights still deduplicate cleanly).
 */
const getSmartRandom = (
  pool: readonly string[],
  excludeList: readonly string[] = [],
  seed?: string,
): string => {
  if (!pool || pool.length === 0) return "Good effort.";

  const available = pool.filter(
    (candidate) => !excludeList.some((used) => used === candidate || used.startsWith(candidate)),
  );
  const choices = available.length > 0 ? available : pool;

  if (seed) {
    return choices[hashSeedToIndex(seed, choices.length)];
  }

  return choices[Math.floor(Math.random() * choices.length)];
};

function getRemarkTier(average: number): RemarkTier {
  if (average >= 80) return "OUTSTANDING";
  if (average >= 70) return "VERY_GOOD";
  if (average >= 60) return "GOOD";
  if (average >= 50) return "AVERAGE";
  return "NEEDS_SUPPORT";
}

/**
 * Returns `true` only when the class belongs to a national exam year (`JHS 3` / `Basic 9` / `Form 3`
 * for JHS, or `SHS 3` / `Form 3` for SHS), preventing BECE/WASSCE wording on JHS 1–2 / SHS 1–2 reports.
 */
export function isFinalExamClass(className: string | undefined, level: SchoolLevel): boolean {
  if (level !== "JHS" && level !== "SHS") return false;
  const trimmed = className?.trim();
  if (!trimmed) return false;
  const hint = parseClassLevelHint(trimmed, level);
  return Boolean(hint && hint.level === level && hint.year === 3);
}

function getCorePriorityIndex(subjectName: string): number {
  const lower = subjectName.trim().toLowerCase();
  const idx = CORE_SUBJECT_PRIORITY.findIndex((core) => lower === core || lower.includes(core));
  return idx === -1 ? CORE_SUBJECT_PRIORITY.length : idx;
}

const COMPACT_SUBJECT_NAMES: ReadonlyArray<readonly [RegExp, string]> = [
  [/religious\s*(?:and|&)\s*moral\s*education/i, "R.M.E."],
  [/our\s*world\s*(?:and|&)?\s*our\s*people/i, "OWOP"],
  [/information\s*(?:and|&)\s*communication\s*technology/i, "ICT"],
  [/creative\s*arts\s*(?:and|&)\s*design/i, "Creative Arts"],
  [/career\s*technology/i, "Career Tech"],
  [/integrated\s*science/i, "Science"],
  [/english\s*language/i, "English"],
  [/ghanaian\s*language(?:\s*(?:and|&)\s*culture)?/i, "Ghanaian Lang"],
  [/physical\s*education(?:\s*(?:and|&)\s*health)?/i, "P.E."],
  [/computing/i, "Computing"],
];

/** Compacts verbose Ghanaian GES subject names so subject-aware remarks stay within single-A4 fit. */
export function compactSubjectName(name: string): string {
  const trimmed = name.trim();
  for (const [pattern, shortLabel] of COMPACT_SUBJECT_NAMES) {
    if (pattern.test(trimmed)) return shortLabel;
  }
  return trimmed;
}

/**
 * Extracts a concise, single-A4-safe subject insight highlighting the student's strongest
 * subject (`>= 75%`) and/or lowest-scoring area needing focus (`< 65%`, prioritizing core subjects).
 */
export function extractSubjectInsights(
  student: ProcessedStudent,
  options: SubjectInsightOptions = {},
): string | null {
  const scored = (student.subjects || [])
    .map((sub) => {
      const score =
        typeof sub.totalScore === "number" && Number.isFinite(sub.totalScore)
          ? sub.totalScore
          : (sub.classScore ?? 0) + (sub.examScore ?? 0);
      return { name: sub.name?.trim() || "", score };
    })
    .filter((item) => item.name.length > 0 && item.score > 0);

  if (scored.length < 2) return null;

  const sortedHigh = [...scored].sort((a, b) => b.score - a.score);
  const highest = sortedHigh[0];
  const lowestRaw = sortedHigh[sortedHigh.length - 1];
  const spread = highest.score - lowestRaw.score;

  // When all subjects are uniformly strong, skip redundant subject commentary.
  if (spread < 8 && lowestRaw.score >= 75) return null;

  const weakCandidates = scored.filter((item) => item.score < 65);
  let weakest: { name: string; score: number } | null = null;
  if (weakCandidates.length > 0) {
    weakest = [...weakCandidates].sort((a, b) => {
      if (Math.abs(a.score - b.score) <= 2) {
        const prioDiff = getCorePriorityIndex(a.name) - getCorePriorityIndex(b.name);
        if (prioDiff !== 0) return prioDiff;
      }
      return a.score - b.score;
    })[0];
  }

  const formatName = (raw: string) => (options.compact ? compactSubjectName(raw) : raw);
  const hasStrong = highest.score >= 75;

  if (options.singleFocusOnly) {
    if (weakest) return `Focus on ${formatName(weakest.name)}.`;
    if (hasStrong && (student.averageScore < 85 || spread >= 10)) {
      return `Strong in ${formatName(highest.name)}.`;
    }
    return null;
  }

  if (hasStrong && weakest && weakest.name !== highest.name) {
    return `Strong in ${formatName(highest.name)}; focus on ${formatName(weakest.name)}.`;
  }
  if (weakest) {
    return `Extra practice in ${formatName(weakest.name)} will boost overall standing.`;
  }
  if (hasStrong && (student.averageScore < 85 || spread >= 10)) {
    return `Excels notably in ${formatName(highest.name)}.`;
  }

  return null;
}

/**
 * Generates a level-, attendance-, exam-type-, and optionally subject-insight-aware Teacher's Remark.
 * Unrecorded attendance (`attendancePresent === undefined` or `attendanceTotal <= 0`) never penalizes
 * top performers, and BECE/WASSCE wording is strictly gated to JHS 3 / SHS 3 or `MOCK` classes.
 */
export const generateTeacherRemark = (
  student: ProcessedStudent,
  attendancePresent: number | undefined,
  attendanceTotal: number,
  level: SchoolLevel,
  excludeList: readonly string[] = [],
  options?: TeacherRemarkOptions,
): string => {
  const average = Number.isFinite(student.averageScore) ? student.averageScore : 0;
  const hasAttendance = attendancePresent !== undefined && attendanceTotal > 0;
  const attendancePercentage = hasAttendance
    ? (attendancePresent / attendanceTotal) * 100
    : 100;

  const safeLevel: SchoolLevel = REMARK_BANK[level] ? level : "PRIMARY";
  const tier = getRemarkTier(average);
  const effectiveClassName = options?.className ?? student.className;

  let pool: readonly string[];
  if (options?.examType === "MOCK") {
    const mockScope = safeLevel === "JHS" || safeLevel === "SHS" ? safeLevel : "GENERAL";
    pool = MOCK_REMARK_BANK[mockScope][tier];
  } else {
    const basePool = REMARK_BANK[safeLevel][tier];
    if (
      (safeLevel === "JHS" || safeLevel === "SHS") &&
      isFinalExamClass(effectiveClassName, safeLevel)
    ) {
      pool = [...basePool, ...FINAL_EXAM_REMARKS[safeLevel][tier]];
    } else {
      pool = basePool;
    }
  }

  const baseRemark = getSmartRandom(pool, excludeList, options?.seed);

  let attendanceNudge = "";
  if (hasAttendance) {
    if (average >= 75 && attendancePercentage < 80) {
      attendanceNudge = "More regular attendance will help sustain this standard.";
    } else if (average < 55 && attendancePercentage >= 90) {
      attendanceNudge = "Commendable attendance; targeted revision will improve marks.";
    }
  }

  if (attendanceNudge) {
    return `${baseRemark} ${attendanceNudge}`;
  }

  const includeInsights = options?.includeSubjectInsights ?? true;
  if (includeInsights) {
    const maxLen = 175;
    const candidates = [
      extractSubjectInsights(student),
      extractSubjectInsights(student, { compact: true }),
      extractSubjectInsights(student, { compact: true, singleFocusOnly: true }),
    ];
    for (const insight of candidates) {
      if (insight && baseRemark.length + insight.length + 1 <= maxLen) {
        return `${baseRemark} ${insight}`;
      }
    }
  }

  return baseRemark;
};

/**
 * Selects a Headteacher's remark aware of term/semester progression, Mock mode, school level,
 * and `promotionStatus` (`Repeated`, `Probation`, `Withdrawn`, `Promoted`).
 * Normal terms never leak promotional wording, and passing vs. repeating students stay aligned.
 */
export const generateHeadmasterRemark = (
  averageScore: number,
  term: AcademicPeriod,
  excludeList: readonly string[] = [],
  seed?: string,
  options?: HeadmasterRemarkOptions,
): string => {
  const avg = Number.isFinite(averageScore) ? averageScore : 0;
  const promo = (options?.promotionStatus || "").trim().toLowerCase();

  if (promo.includes("withdrawn")) {
    return getSmartRandom(HEADMASTER_BANK.PROMOTIONAL.WITHDRAWN, excludeList, seed);
  }
  if (promo.includes("repeat")) {
    return getSmartRandom(HEADMASTER_BANK.PROMOTIONAL.REPEATED, excludeList, seed);
  }
  if (promo.includes("probation")) {
    return getSmartRandom(HEADMASTER_BANK.PROMOTIONAL.PROBATION, excludeList, seed);
  }

  if (options?.examType === "MOCK") {
    let mockPool: readonly string[];
    if (avg >= 80) mockPool = HEADMASTER_BANK.MOCK.EXCELLENT;
    else if (avg >= 60) mockPool = HEADMASTER_BANK.MOCK.GOOD;
    else if (avg >= 45) mockPool = HEADMASTER_BANK.MOCK.AVERAGE;
    else mockPool = HEADMASTER_BANK.MOCK.NEEDS_SUPPORT;
    return getSmartRandom(mockPool, excludeList, seed);
  }

  const normalizedTerm = term.toLowerCase();
  const isPromotionalTerm =
    normalizedTerm.includes("third") ||
    normalizedTerm.includes("3rd") ||
    normalizedTerm.includes("second semester") ||
    normalizedTerm.includes("2nd semester");

  if (isPromotionalTerm) {
    let promoPool: readonly string[];
    if (promo.includes("promoted") || avg >= 50) {
      if (avg >= 80) promoPool = HEADMASTER_BANK.PROMOTIONAL.EXCELLENT;
      else if (avg >= 60) promoPool = HEADMASTER_BANK.PROMOTIONAL.GOOD;
      else promoPool = HEADMASTER_BANK.PROMOTIONAL.SATISFACTORY;
    } else {
      promoPool = HEADMASTER_BANK.PROMOTIONAL.ENCOURAGING;
    }
    return getSmartRandom(promoPool, excludeList, seed);
  }

  if (options?.level === "KG") {
    let kgPool: readonly string[];
    if (avg >= 75) kgPool = HEADMASTER_BANK.KG_GENERAL.EXCELLENT;
    else if (avg >= 50) kgPool = HEADMASTER_BANK.KG_GENERAL.GOOD;
    else kgPool = HEADMASTER_BANK.KG_GENERAL.NEEDS_SUPPORT;
    return getSmartRandom(kgPool, excludeList, seed);
  }

  let generalPool: readonly string[];
  if (avg >= 80) generalPool = HEADMASTER_BANK.GENERAL.EXCELLENT;
  else if (avg >= 70) generalPool = HEADMASTER_BANK.GENERAL.VERY_GOOD;
  else if (avg >= 60) generalPool = HEADMASTER_BANK.GENERAL.GOOD;
  else if (avg >= 50) generalPool = HEADMASTER_BANK.GENERAL.AVERAGE;
  else generalPool = HEADMASTER_BANK.GENERAL.NEEDS_SUPPORT;

  return getSmartRandom(generalPool, excludeList, seed);
};

/**
 * Resolves the Headteacher's remark shown on report templates, preferring any explicit
 * per-student `headmasterRemark` override before falling back to deterministic generation.
 */
export function resolveReportHeadmasterRemark(
  student: ProcessedStudent,
  settings: SchoolSettings,
): string {
  const custom = student.headmasterRemark?.trim();
  if (custom) return custom;

  const seed = `${student.id}|${settings.term}|${settings.examType ?? "TERMLY"}|${student.promotionStatus ?? ""}|${student.averageScore}`;
  return generateHeadmasterRemark(student.averageScore, settings.term, [], seed, {
    level: settings.level,
    examType: settings.examType,
    promotionStatus: student.promotionStatus,
    className: student.className,
  });
}

/**
 * Maps attendance percentage to report labels:
 * `>= 95` `"Exemplary"`, `>= 80` `"Satisfactory"`, `>= 70` `"Fair"`, `< 70` `"Irregular"`.
 */
export const generateAttendanceRating = (attendancePercentage: number): string => {
  if (attendancePercentage >= 95) return "Exemplary";
  if (attendancePercentage >= 80) return "Satisfactory";
  if (attendancePercentage >= 70) return "Fair";
  return "Irregular";
};

/**
 * Filters `CONDUCT_ENTRIES` by school level, school type, attendance floor, and tone.
 */
export function getFilteredConductTraits(context: ConductFilterContext = {}): ConductEntry[] {
  return CONDUCT_ENTRIES.filter((entry) => {
    if (context.level && !entry.levels.includes(context.level)) return false;
    if (context.schoolType && entry.schoolTypes && !entry.schoolTypes.includes(context.schoolType)) {
      return false;
    }
    if (!context.allowNeedsAttention && entry.tone === "NEEDS_ATTENTION") {
      return false;
    }
    if (!context.ignoreAttendanceFilter && entry.minAttendancePct !== undefined) {
      if (context.attendancePct === undefined || context.attendancePct < entry.minAttendancePct) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Picks a context-filtered Conduct trait, never auto-picking `NEEDS_ATTENTION` traits
 * unless `context.allowNeedsAttention` is explicitly enabled.
 */
export const getRandomConductTrait = (
  exclude?: string | readonly string[],
  context: ConductFilterContext = {},
): string => {
  const excludeList = normalizeExclude(exclude);
  let filtered = getFilteredConductTraits(context);

  if (context.averageScore !== undefined && context.averageScore >= 70) {
    const positiveOnly = filtered.filter((entry) => entry.tone === "POSITIVE");
    if (positiveOnly.length > 0) filtered = positiveOnly;
  }

  const pool =
    filtered.length > 0
      ? filtered.map((entry) => entry.text)
      : CONDUCT_ENTRIES.filter((entry) => entry.tone !== "NEEDS_ATTENTION").map(
          (entry) => entry.text,
        );

  return getSmartRandom(pool, excludeList);
};

/**
 * Filters `INTEREST_ENTRIES` by school level, school type, and Ghana region.
 * When `context.region` is unset, only nationwide (`regions: "ALL"`) interests are returned.
 */
export function getFilteredInterests(context: InterestFilterContext = {}): InterestEntry[] {
  return INTEREST_ENTRIES.filter((entry) => {
    if (context.level && !entry.levels.includes(context.level)) return false;
    if (context.schoolType && entry.schoolTypes && !entry.schoolTypes.includes(context.schoolType)) {
      return false;
    }
    if (entry.regions !== "ALL") {
      if (!context.region || !entry.regions.includes(context.region)) return false;
    }
    return true;
  });
}

/**
 * Picks a context-filtered Interest / Talent, blending authentic regional interests when
 * `context.region` is configured while avoiding classmates' already-assigned entries.
 */
export const getRandomInterest = (
  exclude?: string | readonly string[],
  context: InterestFilterContext = {},
): string => {
  const excludeList = normalizeExclude(exclude);
  const filtered = getFilteredInterests(context);

  if (context.region) {
    const regionalPool = filtered
      .filter((entry) => entry.regions !== "ALL")
      .map((entry) => entry.text);
    const unusedRegional = regionalPool.filter((text) => !excludeList.includes(text));
    if (unusedRegional.length > 0 && Math.random() < 0.35) {
      return getSmartRandom(unusedRegional, excludeList);
    }
  }

  const pool =
    filtered.length > 0
      ? filtered.map((entry) => entry.text)
      : INTEREST_ENTRIES.filter((entry) => entry.regions === "ALL").map((entry) => entry.text);

  return getSmartRandom(pool, excludeList);
};
