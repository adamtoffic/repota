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
  STAGE_REMARKS,
  type ConductEntry,
  type InterestEntry,
  type RemarkTier,
  type SchoolType,
} from "../constants/remarks";
import { parseClassLevelHint } from "./classLevelNormalizer";
import {
  analyzeSbaExamDivergence,
  composeHeadmasterRemark,
  composeTeacherRemark,
  extractSbaExamSignal,
  resolveRemarkStage,
  tryComposeTeacherRemark,
  type HeadmasterComposeCategory,
} from "./remarkComposer";

export { resolveRemarkStage, extractSbaExamSignal, analyzeSbaExamDivergence };

export interface TeacherRemarkOptions {
  className?: string;
  examType?: ExamType;
  schoolType?: SchoolType;
  classScoreMax?: number;
  examScoreMax?: number;
  includeSubjectInsights?: boolean;
  seed?: string;
  /** Soft exclusions (e.g. sibling streams) relaxed before class-local `excludeList` if a pool fills up. */
  secondaryExclude?: readonly string[];
}

export interface HeadmasterRemarkOptions {
  level?: SchoolLevel;
  examType?: ExamType;
  promotionStatus?: string;
  className?: string;
  academicYear?: string;
}

export interface ConductFilterContext {
  level?: SchoolLevel;
  schoolType?: SchoolType;
  averageScore?: number;
  attendancePct?: number;
  allowNeedsAttention?: boolean;
  /** When `true` (e.g., manual Browse picker), keeps attendance-gated traits visible before Days Present is entered. */
  ignoreAttendanceFilter?: boolean;
  /** Soft exclusions (e.g. sibling streams) relaxed before class-local/prior-term exclusions if a pool fills up. */
  secondaryExclude?: readonly string[];
}

export interface InterestFilterContext {
  level?: SchoolLevel;
  schoolType?: SchoolType;
  region?: GhanaRegion;
  /** Soft exclusions (e.g. sibling streams) relaxed before class-local exclusions so classmates never collide. */
  secondaryExclude?: readonly string[];
}

export interface SubjectInsightOptions {
  /** Abbreviates verbose GES subject names (e.g., `Religious and Moral Education` -> `R.M.E.`). */
  compact?: boolean;
  /** Returns only the single strongest or weakest subject sentence when combined length is tight. */
  singleFocusOnly?: boolean;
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

function getAvailableFromPool(
  pool: readonly string[],
  excludeList: readonly string[],
): readonly string[] {
  return pool.filter(
    (candidate) => !excludeList.some((used) => used === candidate || used.startsWith(candidate)),
  );
}

/**
 * Picks from `pool` avoiding `primaryExclude + secondaryExclude` first, then relaxing ONLY
 * `secondaryExclude` so class-local and prior-term uniqueness are never broken across 3+ streams.
 */
function pickWithTwoTierExclude(
  pool: readonly string[],
  primaryExclude: readonly string[],
  secondaryExclude: readonly string[] = [],
  seed?: string,
): string {
  if (!pool || pool.length === 0) return "Good effort.";
  const combined =
    secondaryExclude.length > 0 ? [...primaryExclude, ...secondaryExclude] : primaryExclude;
  const bothAvailable = getAvailableFromPool(pool, combined);
  if (bothAvailable.length > 0) {
    return getSmartRandom(bothAvailable, [], seed);
  }
  if (secondaryExclude.length > 0) {
    const primaryAvailable = getAvailableFromPool(pool, primaryExclude);
    if (primaryAvailable.length > 0) {
      return getSmartRandom(primaryAvailable, [], seed);
    }
  }
  return getSmartRandom(pool, [], seed);
}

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
 * Generates a 7-stage, attendance-, exam-type-, SBA-vs-Exam-, and subject-insight-aware Teacher's Remark.
 * Draws from deep curated banks (50+/tier + stage pools) first and seamlessly falls back to
 * compositional phrasing when large multi-stream pools are exhausted.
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
  const stage = resolveRemarkStage(safeLevel, effectiveClassName);

  let pool: readonly string[];
  if (options?.examType === "MOCK") {
    const mockScope = safeLevel === "JHS" || safeLevel === "SHS" ? safeLevel : "GENERAL";
    pool = MOCK_REMARK_BANK[mockScope][tier];
  } else {
    const basePool = REMARK_BANK[safeLevel][tier];
    if (stage === "LOWER_PRIMARY") {
      pool = [...STAGE_REMARKS.LOWER_PRIMARY[tier], ...basePool];
    } else if (stage === "UPPER_PRIMARY") {
      pool = [...STAGE_REMARKS.UPPER_PRIMARY[tier], ...basePool];
    } else if (stage === "JHS_FINAL") {
      pool = [...basePool, ...FINAL_EXAM_REMARKS.JHS[tier]];
    } else if (stage === "SHS_FINAL") {
      pool = [...basePool, ...FINAL_EXAM_REMARKS.SHS[tier]];
    } else {
      pool = basePool;
    }
  }

  const primaryExclude = excludeList;
  const secondaryExclude = options?.secondaryExclude ?? [];
  const combinedExclude =
    secondaryExclude.length > 0 ? [...primaryExclude, ...secondaryExclude] : primaryExclude;

  let baseRemark: string;
  const unusedStaticCombined = getAvailableFromPool(pool, combinedExclude);
  if (unusedStaticCombined.length > 0) {
    baseRemark = getSmartRandom(unusedStaticCombined, [], options?.seed);
  } else {
    const composedCombined = tryComposeTeacherRemark(
      tier,
      stage,
      options?.examType,
      combinedExclude,
      options?.seed,
    );
    if (composedCombined) {
      baseRemark = composedCombined;
    } else if (secondaryExclude.length > 0) {
      const unusedStaticPrimary = getAvailableFromPool(pool, primaryExclude);
      baseRemark =
        unusedStaticPrimary.length > 0
          ? getSmartRandom(unusedStaticPrimary, [], options?.seed)
          : (tryComposeTeacherRemark(
              tier,
              stage,
              options?.examType,
              primaryExclude,
              options?.seed,
            ) ?? composeTeacherRemark(tier, stage, options?.examType, primaryExclude, options?.seed));
    } else {
      baseRemark = composeTeacherRemark(
        tier,
        stage,
        options?.examType,
        primaryExclude,
        options?.seed,
      );
    }
  }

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
    const sbaAnalysis = analyzeSbaExamDivergence(
      student,
      options?.classScoreMax,
      options?.examScoreMax,
      options?.examType,
    );
    if (
      sbaAnalysis &&
      sbaAnalysis.gapPct >= 20 &&
      baseRemark.length + sbaAnalysis.signal.length + 1 <= maxLen
    ) {
      return `${baseRemark} ${sbaAnalysis.signal}`;
    }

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

    if (sbaAnalysis && baseRemark.length + sbaAnalysis.signal.length + 1 <= maxLen) {
      return `${baseRemark} ${sbaAnalysis.signal}`;
    }
  }

  return baseRemark;
};

/**
 * Selects a Headteacher's remark aware of term/semester progression, Mock mode, school level,
 * and `promotionStatus` (`Repeated`, `Probation`, `Withdrawn`, `Promoted`).
 * Draws from deep static pools (50+/tier) first and seamlessly composes fresh lines when
 * `excludeList` exhausts a pool across large classes or multi-stream schools.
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

  let pool: readonly string[];
  let composeCategory: HeadmasterComposeCategory;

  if (options?.examType === "MOCK") {
    if (avg >= 80) {
      pool = HEADMASTER_BANK.MOCK.EXCELLENT;
      composeCategory = "MOCK_EXCELLENT";
    } else if (avg >= 60) {
      pool = HEADMASTER_BANK.MOCK.GOOD;
      composeCategory = "MOCK_GOOD";
    } else if (avg >= 45) {
      pool = HEADMASTER_BANK.MOCK.AVERAGE;
      composeCategory = "MOCK_AVERAGE";
    } else {
      pool = HEADMASTER_BANK.MOCK.NEEDS_SUPPORT;
      composeCategory = "MOCK_NEEDS_SUPPORT";
    }
  } else {
    const normalizedTerm = term.toLowerCase();
    const isPromotionalTerm =
      normalizedTerm.includes("third") ||
      normalizedTerm.includes("3rd") ||
      normalizedTerm.includes("second semester") ||
      normalizedTerm.includes("2nd semester");

    if (isPromotionalTerm) {
      if (promo.includes("promoted") || avg >= 50) {
        if (avg >= 80) {
          pool = HEADMASTER_BANK.PROMOTIONAL.EXCELLENT;
          composeCategory = "PROMO_EXCELLENT";
        } else if (avg >= 60) {
          pool = HEADMASTER_BANK.PROMOTIONAL.GOOD;
          composeCategory = "PROMO_GOOD";
        } else {
          pool = HEADMASTER_BANK.PROMOTIONAL.SATISFACTORY;
          composeCategory = "PROMO_SATISFACTORY";
        }
      } else {
        pool = HEADMASTER_BANK.PROMOTIONAL.ENCOURAGING;
        composeCategory = "PROMO_ENCOURAGING";
      }
    } else if (options?.level === "KG") {
      if (avg >= 75) {
        pool = HEADMASTER_BANK.KG_GENERAL.EXCELLENT;
        composeCategory = "KG_EXCELLENT";
      } else if (avg >= 50) {
        pool = HEADMASTER_BANK.KG_GENERAL.GOOD;
        composeCategory = "KG_GOOD";
      } else {
        pool = HEADMASTER_BANK.KG_GENERAL.NEEDS_SUPPORT;
        composeCategory = "KG_NEEDS_SUPPORT";
      }
    } else if (avg >= 80) {
      pool = HEADMASTER_BANK.GENERAL.EXCELLENT;
      composeCategory = "GENERAL_EXCELLENT";
    } else if (avg >= 70) {
      pool = HEADMASTER_BANK.GENERAL.VERY_GOOD;
      composeCategory = "GENERAL_VERY_GOOD";
    } else if (avg >= 60) {
      pool = HEADMASTER_BANK.GENERAL.GOOD;
      composeCategory = "GENERAL_GOOD";
    } else if (avg >= 50) {
      pool = HEADMASTER_BANK.GENERAL.AVERAGE;
      composeCategory = "GENERAL_AVERAGE";
    } else {
      pool = HEADMASTER_BANK.GENERAL.NEEDS_SUPPORT;
      composeCategory = "GENERAL_NEEDS_SUPPORT";
    }
  }

  const unusedStatic = getAvailableFromPool(pool, excludeList);
  if (unusedStatic.length > 0) {
    return getSmartRandom(unusedStatic, [], seed);
  }
  return composeHeadmasterRemark(composeCategory, excludeList, seed);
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

  const seed = `${student.id}|${student.className || settings.className || ""}|${settings.academicYear}|${settings.term}|${settings.examType ?? "TERMLY"}|${student.promotionStatus ?? ""}|${student.averageScore}`;
  return generateHeadmasterRemark(student.averageScore, settings.term, [], seed, {
    level: settings.level,
    examType: settings.examType,
    promotionStatus: student.promotionStatus,
    className: student.className,
    academicYear: settings.academicYear,
  });
}

/**
 * Pre-assigns deterministic, collision-free Headteacher remarks across all students in a class
 * for `/print`, preserving explicit `student.headmasterRemark` overrides without mutating inputs.
 */
export function assignClassHeadmasterRemarks(
  students: ProcessedStudent[],
  settings: SchoolSettings,
): ProcessedStudent[] {
  const usedRemarks: string[] = [];

  for (const stu of students) {
    const custom = stu.headmasterRemark?.trim();
    if (custom) usedRemarks.push(custom);
  }

  return students.map((student) => {
    const custom = student.headmasterRemark?.trim();
    if (custom) return student;

    const seed = `${student.id}|${student.className || settings.className || ""}|${settings.academicYear}|${settings.term}|${settings.examType ?? "TERMLY"}|${student.promotionStatus ?? ""}|${student.averageScore}`;
    const generated = generateHeadmasterRemark(
      student.averageScore,
      settings.term,
      usedRemarks,
      seed,
      {
        level: settings.level,
        examType: settings.examType,
        promotionStatus: student.promotionStatus,
        className: student.className,
        academicYear: settings.academicYear,
      },
    );
    usedRemarks.push(generated);
    return {
      ...student,
      headmasterRemark: generated,
    };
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

  return pickWithTwoTierExclude(pool, excludeList, context.secondaryExclude);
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
  const secondaryExclude = context.secondaryExclude ?? [];
  const filtered = getFilteredInterests(context);

  if (context.region) {
    const regionalPool = filtered
      .filter((entry) => entry.regions !== "ALL")
      .map((entry) => entry.text);
    const combined =
      secondaryExclude.length > 0 ? [...excludeList, ...secondaryExclude] : excludeList;
    const unusedRegionalBoth = regionalPool.filter((text) => !combined.includes(text));
    const unusedRegionalChoices =
      unusedRegionalBoth.length > 0
        ? unusedRegionalBoth
        : secondaryExclude.length > 0
          ? regionalPool.filter((text) => !excludeList.includes(text))
          : [];
    if (unusedRegionalChoices.length > 0 && Math.random() < 0.35) {
      return getSmartRandom(unusedRegionalChoices, []);
    }
  }

  const pool =
    filtered.length > 0
      ? filtered.map((entry) => entry.text)
      : INTEREST_ENTRIES.filter((entry) => entry.regions === "ALL").map((entry) => entry.text);

  return pickWithTwoTierExclude(pool, excludeList, secondaryExclude);
};
