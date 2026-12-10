import type {
  ExamType,
  ProcessedStudent,
  SchoolLevel,
  SchoolSettings,
} from "../types";
import { assignPositions, calculateAggregateDetails } from "./gradeCalculator";
import {
  assignLevelPositions,
  type CombinedLevelResult,
  type CombinedRankCriterion,
} from "./levelRanking";
import { getSubjectScoreStatus, isStudentPending } from "./studentValidation";

export type BroadsheetScope = "class" | "combined";
export type BroadsheetDensity = "comfortable" | "compact" | "dense";

export interface BroadsheetSubjectColumn {
  name: string;
  shortLabel: string;
  isAbbreviated: boolean;
}

export interface BroadsheetStudentRow {
  rowKey: string;
  rankLabel: string;
  rankNumber: number | null;
  streamName?: string;
  classPosition?: string;
  name: string;
  gender?: "Male" | "Female";
  /**
   * Weighted subject total on `0..100`, or `null` when the student is not enrolled
   * in the subject or has zero scores entered (`classScore === 0 && examScore === 0`).
   */
  subjectTotals: Record<string, number | null>;
  /**
   * Marks subjects with partial/incomplete scores (e.g., `TERMLY` class score entered without exam score)
   * so `Subject Mean` and `Pass Rate` exclude unfinished entries.
   */
  incompleteSubjects?: Record<string, boolean>;
  totalScore: number;
  averageScore: number;
  aggregate: number | null;
  isPending: boolean;
}

export interface BroadsheetSubjectStats {
  subjectName: string;
  meanScore: number | null;
  passRate: number | null;
  scoredCount: number;
}

export interface BroadsheetSummaryStats {
  totalStudents: number;
  gradedStudents: number;
  pendingStudents: number;
  averageScore: number;
  highestScore: number;
  lowestScore: number;
  passRate: number;
  excellenceRate: number;
  meanAggregate: number | null;
  meanTotalScore: number;
  subjectStats: Record<string, BroadsheetSubjectStats>;
}

export interface BroadsheetPageChunk {
  pageNumber: number;
  totalPages: number;
  rows: BroadsheetStudentRow[];
  isFirstPage: boolean;
  isLastPage: boolean;
}

export interface BroadsheetModel {
  scope: BroadsheetScope;
  title: string;
  streamNames: string[];
  schoolLevel: SchoolLevel;
  examType: ExamType;
  supportsAggregateRanking: boolean;
  effectiveRankBy: CombinedRankCriterion;
  showAggregateColumn: boolean;
  density: BroadsheetDensity;
  subjectColumns: BroadsheetSubjectColumn[];
  hasAbbreviatedHeaders: boolean;
  rows: BroadsheetStudentRow[];
  pages: BroadsheetPageChunk[];
  summary: BroadsheetSummaryStats;
}

const KNOWN_SUBJECT_ABBREVIATIONS: Record<string, string> = {
  "english language": "ENG",
  english: "ENG",
  "eng lang": "ENG",
  mathematics: "MATH",
  maths: "MATH",
  "core mathematics": "C.MATH",
  "core maths": "C.MATH",
  "elective mathematics": "E.MATH",
  "elective maths": "E.MATH",
  "integrated science": "SCI",
  science: "SCI",
  "social studies": "SOC",
  social: "SOC",
  "religious and moral education": "RME",
  "religious moral education": "RME",
  rme: "RME",
  computing: "COMP",
  ict: "ICT",
  "information and communication technology": "ICT",
  "information communication technology": "ICT",
  "career technology": "C.TECH",
  "creative arts and design": "CAD",
  "creative arts": "C.ARTS",
  "ghanaian language": "GH.LANG",
  "ghanaian language and culture": "GH.LANG",
  french: "FRE",
  arabic: "ARB",
  "our world our people": "OWOP",
  "our world our people owop": "OWOP",
  owop: "OWOP",
  history: "HIST",
  "physical education": "PE",
  pe: "PE",
  "literature in english": "LIT",
  "agricultural science": "AGRIC",
  physics: "PHY",
  chemistry: "CHEM",
  biology: "BIO",
  economics: "ECON",
  geography: "GEOG",
  government: "GOVT",
  "financial accounting": "ACCT",
  accounting: "ACCT",
  "business management": "B.MGT",
  "cost accounting": "COST",
  literacy: "LIT",
  numeracy: "NUM",
  "language and literacy": "LANG",
};

const STOP_WORDS = new Set(["and", "of", "in", "the", "for", "to"]);

function normalizeAbbrevLookupKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getOrdinalSuffix(i: number): string {
  const j = i % 10;
  const k = i % 100;
  if (j === 1 && k !== 11) return `${i}st`;
  if (j === 2 && k !== 12) return `${i}nd`;
  if (j === 3 && k !== 13) return `${i}rd`;
  return `${i}th`;
}

function parseOrdinalRank(position: string | undefined): number | null {
  if (!position) return null;
  const match = /^\s*(\d+)/.exec(position);
  return match ? Number(match[1]) : null;
}

/**
 * Produces a compact uppercase header label for a subject column when horizontal
 * space is tight, preserving short names when `useCompact` is `false`.
 */
export function abbreviateSubjectName(
  name: string,
  useCompact: boolean,
): { shortLabel: string; isAbbreviated: boolean } {
  const trimmed = name.trim();
  if (!trimmed) {
    return { shortLabel: "SUBJ", isAbbreviated: true };
  }

  if (!useCompact && trimmed.length <= 12) {
    return { shortLabel: trimmed, isAbbreviated: false };
  }

  const normalizedKey = normalizeAbbrevLookupKey(trimmed);
  const known = KNOWN_SUBJECT_ABBREVIATIONS[normalizedKey];
  if (known) {
    return {
      shortLabel: known,
      isAbbreviated: known.toLowerCase() !== trimmed.toLowerCase(),
    };
  }

  if (trimmed.length <= 6) {
    return {
      shortLabel: trimmed.toUpperCase(),
      isAbbreviated: false,
    };
  }

  const words = normalizedKey
    .split(" ")
    .filter((word) => word.length > 0 && !STOP_WORDS.has(word));

  if (words.length >= 2) {
    const initials = words
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("")
      .slice(0, 5);
    if (initials.length >= 2) {
      return { shortLabel: initials, isAbbreviated: true };
    }
  }

  const singleWord = (words[0] ?? normalizedKey.replace(/\s+/g, "")).toUpperCase();
  const short = singleWord.slice(0, 5) || trimmed.slice(0, 5).toUpperCase();
  return {
    shortLabel: short,
    isAbbreviated: short.toLowerCase() !== trimmed.toLowerCase(),
  };
}

function buildSubjectColumns(
  subjectNames: string[],
  useCompact: boolean,
): BroadsheetSubjectColumn[] {
  const usedLabels = new Set<string>();
  return subjectNames.map((name) => {
    const base = abbreviateSubjectName(name, useCompact);
    let candidate = base.shortLabel;
    if (usedLabels.has(candidate.toLowerCase())) {
      let suffix = 2;
      while (usedLabels.has(`${candidate}${suffix}`.toLowerCase())) {
        suffix += 1;
      }
      candidate = `${candidate}${suffix}`;
    }
    usedLabels.add(candidate.toLowerCase());
    return {
      name,
      shortLabel: candidate,
      isAbbreviated: base.isAbbreviated || candidate.toLowerCase() !== name.trim().toLowerCase(),
    };
  });
}

/**
 * Selects typography and cell padding density based on subject count and whether
 * combined stream columns (`Class`, `Class Pos`) occupy extra horizontal space.
 */
export function resolveBroadsheetDensity(
  subjectCount: number,
  isCombined: boolean,
): BroadsheetDensity {
  if (isCombined) {
    if (subjectCount <= 6) return "comfortable";
    if (subjectCount <= 10) return "compact";
    return "dense";
  }
  if (subjectCount <= 8) return "comfortable";
  if (subjectCount <= 12) return "compact";
  return "dense";
}

interface PaginationBudgets {
  firstPageOnlyMax: number;
  firstPageMultiMax: number;
  middlePageMax: number;
  lastPageMax: number;
}

const PAGINATION_BUDGETS: Record<BroadsheetDensity, PaginationBudgets> = {
  comfortable: {
    firstPageOnlyMax: 17,
    firstPageMultiMax: 23,
    middlePageMax: 26,
    lastPageMax: 20,
  },
  compact: {
    firstPageOnlyMax: 19,
    firstPageMultiMax: 25,
    middlePageMax: 28,
    lastPageMax: 22,
  },
  dense: {
    firstPageOnlyMax: 21,
    firstPageMultiMax: 27,
    middlePageMax: 30,
    lastPageMax: 24,
  },
};

/**
 * Splits ordered broadsheet rows into A4 Landscape page chunks sized for:
 * - Page 1 full school header
 * - Middle continuation pages (compact header + repeating table header)
 * - Final page summary rows, abbreviation key, and signature block
 */
export function paginateBroadsheetRows(
  rows: BroadsheetStudentRow[],
  density: BroadsheetDensity,
): BroadsheetPageChunk[] {
  if (rows.length === 0) return [];

  const budget = PAGINATION_BUDGETS[density];
  if (rows.length <= budget.firstPageOnlyMax) {
    return [
      {
        pageNumber: 1,
        totalPages: 1,
        rows,
        isFirstPage: true,
        isLastPage: true,
      },
    ];
  }

  const slices: BroadsheetStudentRow[][] = [];
  if (rows.length <= budget.firstPageMultiMax + 3) {
    const firstPageTake = Math.min(budget.firstPageMultiMax, Math.max(1, rows.length - 4));
    slices.push(rows.slice(0, firstPageTake));
    slices.push(rows.slice(firstPageTake));
  } else {
    slices.push(rows.slice(0, budget.firstPageMultiMax));

    let offset = budget.firstPageMultiMax;
    while (offset < rows.length) {
      const remaining = rows.length - offset;
      if (remaining <= budget.lastPageMax) {
        slices.push(rows.slice(offset));
        break;
      }

      if (remaining <= budget.middlePageMax + 3) {
        // Reserve 4 rows for the final page so summary + signatures never sit alone or with a 1-row tail
        const take = Math.min(budget.middlePageMax, Math.max(1, remaining - 4));
        slices.push(rows.slice(offset, offset + take));
        offset += take;
        slices.push(rows.slice(offset));
        break;
      }

      slices.push(rows.slice(offset, offset + budget.middlePageMax));
      offset += budget.middlePageMax;
    }
  }

  const totalPages = slices.length;
  return slices.map((pageRows, idx) => ({
    pageNumber: idx + 1,
    totalPages,
    rows: pageRows,
    isFirstPage: idx === 0,
    isLastPage: idx === totalPages - 1,
  }));
}

function buildBroadsheetSummary(
  rows: BroadsheetStudentRow[],
  subjectColumns: BroadsheetSubjectColumn[],
): BroadsheetSummaryStats {
  const totalStudents = rows.length;
  const graded = rows.filter((row) => !row.isPending && row.totalScore > 0);
  const gradedStudents = graded.length;
  const pendingStudents = totalStudents - gradedStudents;

  const subjectStats: Record<string, BroadsheetSubjectStats> = {};
  for (const col of subjectColumns) {
    const scores = rows
      .filter((r) => !r.incompleteSubjects?.[col.name])
      .map((r) => r.subjectTotals[col.name])
      .filter((score): score is number => score !== null && score !== undefined);
    const scoredCount = scores.length;
    if (scoredCount === 0) {
      subjectStats[col.name] = {
        subjectName: col.name,
        meanScore: null,
        passRate: null,
        scoredCount: 0,
      };
    } else {
      const sum = scores.reduce((acc, s) => acc + s, 0);
      const passed = scores.filter((s) => s >= 50).length;
      subjectStats[col.name] = {
        subjectName: col.name,
        meanScore: Math.round((sum / scoredCount) * 10) / 10,
        passRate: Math.round((passed / scoredCount) * 100),
        scoredCount,
      };
    }
  }

  if (gradedStudents === 0) {
    return {
      totalStudents,
      gradedStudents: 0,
      pendingStudents,
      averageScore: 0,
      highestScore: 0,
      lowestScore: 0,
      passRate: 0,
      excellenceRate: 0,
      meanAggregate: null,
      meanTotalScore: 0,
      subjectStats,
    };
  }

  const averages = graded.map((r) => r.averageScore);
  const avgSum = averages.reduce((acc, v) => acc + v, 0);
  const totalScoreSum = graded.reduce((acc, r) => acc + r.totalScore, 0);
  const passCount = averages.filter((v) => v >= 50).length;
  const excellenceCount = averages.filter((v) => v >= 80).length;
  const aggregates = graded
    .map((r) => r.aggregate)
    .filter((agg): agg is number => agg !== null);

  return {
    totalStudents,
    gradedStudents,
    pendingStudents,
    averageScore: Math.round((avgSum / gradedStudents) * 10) / 10,
    highestScore: Math.max(...averages),
    lowestScore: Math.min(...averages),
    passRate: Math.round((passCount / gradedStudents) * 100),
    excellenceRate: Math.round((excellenceCount / gradedStudents) * 100),
    meanAggregate:
      aggregates.length > 0
        ? Math.round((aggregates.reduce((acc, a) => acc + a, 0) / aggregates.length) * 10) / 10
        : null,
    meanTotalScore: Math.round((totalScoreSum / gradedStudents) * 10) / 10,
    subjectStats,
  };
}

function buildSubjectTotalsMap(
  subjects: ProcessedStudent["subjects"],
  subjectNames: string[],
  isMockExam: boolean,
): {
  subjectTotals: Record<string, number | null>;
  incompleteSubjects: Record<string, boolean>;
} {
  const byName = new Map<string, ProcessedStudent["subjects"][number]>();
  for (const sub of subjects) {
    byName.set(sub.name.trim(), sub);
  }

  const subjectTotals: Record<string, number | null> = {};
  const incompleteSubjects: Record<string, boolean> = {};
  for (const subjectName of subjectNames) {
    const sub = byName.get(subjectName.trim());
    if (!sub || (sub.classScore <= 0 && sub.examScore <= 0)) {
      subjectTotals[subjectName] = null;
    } else {
      subjectTotals[subjectName] = sub.totalScore;
      if (getSubjectScoreStatus(sub, isMockExam) === "partial") {
        incompleteSubjects[subjectName] = true;
      }
    }
  }
  return { subjectTotals, incompleteSubjects };
}

function sortBroadsheetRows(rows: BroadsheetStudentRow[]): BroadsheetStudentRow[] {
  return [...rows].sort((a, b) => {
    if (a.rankNumber !== null && b.rankNumber !== null) {
      if (a.rankNumber !== b.rankNumber) {
        return a.rankNumber - b.rankNumber;
      }
      const avgDiff = b.averageScore - a.averageScore;
      return avgDiff !== 0 ? avgDiff : a.name.localeCompare(b.name);
    }
    if (a.rankNumber !== null) return -1;
    if (b.rankNumber !== null) return 1;
    const avgDiff = b.averageScore - a.averageScore;
    return avgDiff !== 0 ? avgDiff : a.name.localeCompare(b.name);
  });
}

/**
 * Builds the print-ready A4 Landscape broadsheet model for the active single class.
 * Supports `"average"` (default) and `"aggregate"` (JHS/SHS CSSPS tie-breaking) ranking
 * plus `"all"` vs `"ready"` filtering without mutating `students`.
 */
export function buildSingleClassBroadsheetModel(
  students: ProcessedStudent[],
  settings: SchoolSettings,
  options: { rankBy?: CombinedRankCriterion; filter?: "all" | "ready" } = {},
): BroadsheetModel {
  const schoolLevel = settings.level;
  const examType: ExamType = settings.examType ?? "TERMLY";
  const supportsAggregateRanking = schoolLevel === "JHS" || schoolLevel === "SHS";
  const effectiveRankBy: CombinedRankCriterion =
    supportsAggregateRanking && options.rankBy === "aggregate" ? "aggregate" : "average";

  const withClassPositions = assignPositions(students, settings);
  const filteredPool =
    options.filter === "ready"
      ? withClassPositions.filter((s) => !isStudentPending(s, settings))
      : withClassPositions;

  const subjectNamesSet = new Set<string>(
    (settings.defaultSubjects || []).map((s) => s.trim()).filter(Boolean),
  );
  for (const student of filteredPool) {
    for (const sub of student.subjects) {
      const trimmed = sub.name.trim();
      if (trimmed) subjectNamesSet.add(trimmed);
    }
  }
  const subjectNames = Array.from(subjectNamesSet);

  const density = resolveBroadsheetDensity(subjectNames.length, false);
  const useCompactHeaders = subjectNames.length >= 7;
  const subjectColumns = buildSubjectColumns(subjectNames, useCompactHeaders);

  const aggregateRankById = new Map<
    string,
    { rankNumber: number; rankLabel: string }
  >();

  if (effectiveRankBy === "aggregate") {
    const eligible = filteredPool
      .filter((s) => !isStudentPending(s, settings) && s.subjects.length > 0 && s.totalScore > 0)
      .map((student) => {
        const details = calculateAggregateDetails(student.subjects, schoolLevel);
        return {
          student,
          aggregate: details.aggregate,
          rawTotal: details.rawTotal,
        };
      });

    const compareAggregateEntries = (
      a: (typeof eligible)[number],
      b: (typeof eligible)[number],
    ): number => {
      const aHasAgg = a.aggregate !== null;
      const bHasAgg = b.aggregate !== null;
      if (aHasAgg !== bHasAgg) return aHasAgg ? -1 : 1;
      if (a.aggregate !== null && b.aggregate !== null) {
        if (a.aggregate !== b.aggregate) return a.aggregate - b.aggregate;
        if (a.rawTotal !== null && b.rawTotal !== null && a.rawTotal !== b.rawTotal) {
          return b.rawTotal - a.rawTotal;
        }
      }
      return b.student.averageScore - a.student.averageScore;
    };

    eligible.sort(compareAggregateEntries);

    let currentRank = 1;
    for (let idx = 0; idx < eligible.length; idx++) {
      if (idx > 0 && compareAggregateEntries(eligible[idx - 1], eligible[idx]) !== 0) {
        currentRank = idx + 1;
      }
      aggregateRankById.set(eligible[idx].student.id, {
        rankNumber: currentRank,
        rankLabel: getOrdinalSuffix(currentRank),
      });
    }
  }

  const rawRows: BroadsheetStudentRow[] = filteredPool.map((student) => {
    const pending = isStudentPending(student, settings);
    let rankNumber: number | null = null;
    let rankLabel = "Pending";

    if (!pending && student.totalScore > 0) {
      if (effectiveRankBy === "aggregate") {
        const assigned = aggregateRankById.get(student.id);
        rankNumber = assigned?.rankNumber ?? null;
        rankLabel = assigned?.rankLabel ?? "Pending";
      } else {
        const parsedRank = parseOrdinalRank(student.classPosition);
        rankNumber = parsedRank;
        rankLabel = parsedRank !== null ? student.classPosition : "Pending";
      }
    }

    const { subjectTotals, incompleteSubjects } = buildSubjectTotalsMap(
      student.subjects,
      subjectNames,
      examType === "MOCK",
    );

    return {
      rowKey: student.id,
      rankLabel,
      rankNumber,
      name: student.name,
      gender: student.gender,
      subjectTotals,
      incompleteSubjects,
      totalScore: student.totalScore,
      averageScore: student.averageScore,
      aggregate: student.aggregate,
      isPending: pending,
    };
  });

  const rows = sortBroadsheetRows(rawRows);
  const pages = paginateBroadsheetRows(rows, density);
  const summary = buildBroadsheetSummary(rows, subjectColumns);

  return {
    scope: "class",
    title: settings.className?.trim() || "Class Broadsheet",
    streamNames: [],
    schoolLevel,
    examType,
    supportsAggregateRanking,
    effectiveRankBy,
    showAggregateColumn: schoolLevel !== "KG",
    density,
    subjectColumns,
    hasAbbreviatedHeaders: subjectColumns.some((col) => col.isAbbreviated),
    rows,
    pages,
    summary,
  };
}

/**
 * Builds the print-ready A4 Landscape broadsheet model for a combined Level pool from `/combine`.
 * Re-applies `assignLevelPositions` on demand so switching `rankBy` inside the preview updates
 * ranks immediately without re-parsing uploaded `.repota` files.
 */
export function buildCombinedBroadsheetModel(
  result: CombinedLevelResult,
  options: {
    groupLabel: string;
    rankBy?: CombinedRankCriterion;
    filter?: "all" | "ready";
  },
): BroadsheetModel {
  const schoolLevel: SchoolLevel = result.schoolLevel ?? "JHS";
  const examType: ExamType = result.examType ?? "TERMLY";
  const supportsAggregateRanking = schoolLevel === "JHS" || schoolLevel === "SHS";
  const effectiveRankBy: CombinedRankCriterion =
    supportsAggregateRanking && options.rankBy === "aggregate" ? "aggregate" : "average";

  const reranked = assignLevelPositions(result.rankedStudents, {
    rankBy: effectiveRankBy,
    schoolLevel,
  });

  const filteredPool =
    options.filter === "ready" ? reranked.filter((student) => !student.isPending) : reranked;

  const subjectNames = result.subjectColumns;
  const density = resolveBroadsheetDensity(subjectNames.length, true);
  const useCompactHeaders = subjectNames.length >= 6;
  const subjectColumns = buildSubjectColumns(subjectNames, useCompactHeaders);

  const rawRows: BroadsheetStudentRow[] = filteredPool.map((student) => {
    const { subjectTotals, incompleteSubjects } = buildSubjectTotalsMap(
      student.subjects,
      subjectNames,
      examType === "MOCK",
    );
    return {
      rowKey: student.entryKey,
      rankLabel: student.levelRankNumber !== null ? student.levelPosition : "Pending",
      rankNumber: student.levelRankNumber,
      streamName: student.sourceStreamName,
      classPosition: student.isPending ? "Pending" : student.classPosition,
      name: student.name,
      gender: student.gender,
      subjectTotals,
      incompleteSubjects,
      totalScore: student.totalScore,
      averageScore: student.averageScore,
      aggregate: student.aggregate,
      isPending: student.isPending,
    };
  });

  const rows = sortBroadsheetRows(rawRows);
  const pages = paginateBroadsheetRows(rows, density);
  const summary = buildBroadsheetSummary(rows, subjectColumns);

  return {
    scope: "combined",
    title: options.groupLabel.trim() || result.suggestedGroupLabel || "Combined Level",
    streamNames: result.streamSummaries.map((s) => s.streamName),
    schoolLevel,
    examType,
    supportsAggregateRanking,
    effectiveRankBy,
    showAggregateColumn: schoolLevel !== "KG",
    density,
    subjectColumns,
    hasAbbreviatedHeaders: subjectColumns.some((col) => col.isAbbreviated),
    rows,
    pages,
    summary,
  };
}
