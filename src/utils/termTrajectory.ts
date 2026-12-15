import type { AcademicPeriod, ExamType } from "../types";
import {
  buildSubjectAlignmentPreview,
  type SubjectAlignmentResult,
} from "./classLevelNormalizer";
import { downloadCsvFile, escapeCsvCell } from "./csv/tabularParser";
import {
  buildSortedTokensKey,
  buildSubjectTotalsMap,
  computeSubjectStatsByCanonical,
  formatMatchMethodLabel,
  groupByKey,
  hasConflictingDob,
  normalizeAdmissionNumber,
  normalizeDob,
  normalizePersonName,
  preparePeriod,
  roundDelta,
  roundOne,
  type ComparisonMode,
  type PeriodMetrics,
  type PreparedPeriod,
  type PreparedStudentEntry,
  type ResolvedComparisonMode,
  type StudentMatchMethod,
  type TermDatasetInput,
} from "./termComparisonPrimitives";

export const MIN_TRAJECTORY_CHECKPOINTS = 2;
export const MAX_TRAJECTORY_SNAPSHOTS = 6;
export const MAX_TRAJECTORY_CHECKPOINTS = 7;

export interface MultiTermCheckpointInput extends TermDatasetInput {
  id: string;
  shortLabel?: string;
  sourceKind: "snapshot" | "current" | "file";
  createdAt?: string;
  mockNumber?: number;
}

export interface MultiTermManualLink {
  sourceCheckpointId: string;
  sourceStudentId: string;
  targetCheckpointId: string;
  targetStudentId: string;
}

export interface ResolvedMultiTermManualLink {
  link: MultiTermManualLink;
  sourceName: string;
  sourceCheckpointShortLabel: string;
  targetName: string;
  targetCheckpointShortLabel: string;
  applied: boolean;
}

export interface BuildMultiTermOptions {
  mode?: ComparisonMode;
  manualLinks?: MultiTermManualLink[];
  /** Optional subject alignment overrides keyed by raw subject name (passed to `buildSubjectAlignmentPreview`). */
  subjectOverrides?: Record<string, string>;
  excludeDemoStudents?: boolean;
  /**
   * When `true`, pending students with scored subjects in a checkpoint contribute their
   * scored-subject mean to that checkpoint point instead of emitting a `null` gap.
   */
  includePendingStudents?: boolean;
}

export type MultiTermWarningCode =
  | "DIFFERENT_SCHOOL_LEVEL"
  | "DIFFERENT_EXAM_TYPE"
  | "DIFFERENT_WEIGHTS"
  | "DUPLICATE_PERIOD_METADATA";

export interface MultiTermWarning {
  code: MultiTermWarningCode;
  message: string;
}

export interface TrajectoryCheckpointSummary {
  id: string;
  index: number;
  label: string;
  shortLabel: string;
  sourceKind: "snapshot" | "current" | "file";
  metrics: PeriodMetrics;
  hasGradedStudents: boolean;
}

export interface ClassTrajectoryPoint {
  checkpointId: string;
  label: string;
  shortLabel: string;
  sourceKind: "snapshot" | "current" | "file";
  gradedStudents: number;
  totalStudents: number;
  averageScore: number | null;
  medianScore: number | null;
  passRate: number | null;
  excellenceRate: number | null;
  meanAggregate: number | null;
}

export interface OverallTrajectoryDeltas {
  hasComparableSpan: boolean;
  fromLabel: string | null;
  toLabel: string | null;
  averageScore: number | null;
  passRate: number | null;
  excellenceRate: number | null;
  /** Change in mean GES aggregate (`latest - earliest`); negative values indicate improvement. */
  meanAggregate: number | null;
}

export interface SubjectTrajectoryPoint {
  checkpointId: string;
  shortLabel: string;
  average: number | null;
  passRate: number | null;
  studentCount: number;
}

export interface SubjectTrajectorySeries {
  subjectName: string;
  presentCheckpoints: number;
  points: SubjectTrajectoryPoint[];
  firstAverage: number | null;
  latestAverage: number | null;
  netDelta: number | null;
}

export interface SubjectTrajectoryChartRow {
  checkpointId: string;
  shortLabel: string;
  label: string;
  [subjectName: string]: string | number | null;
}

export interface StudentCheckpointPoint {
  checkpointId: string;
  shortLabel: string;
  label: string;
  present: boolean;
  studentId: string | null;
  /** Null when absent, ungraded, or pending while `includePendingStudents` is `false`. */
  averageScore: number | null;
  /** Raw scored mean even when pending and masked from `averageScore`. */
  recordedAverage: number | null;
  aggregate: number | null;
  classPosition: string | null;
  status: "absent" | "ungraded" | "pending" | "complete";
  subjectScores: Record<string, number>;
}

export interface StudentSubjectTrajectory {
  subjectName: string;
  scores: Array<number | null>;
  firstScore: number | null;
  latestScore: number | null;
  netDelta: number | null;
}

export interface StudentTrajectory {
  trackKey: string;
  name: string;
  alternateNames: string[];
  gender: "Male" | "Female";
  admissionNumber?: string;
  matchMethods: StudentMatchMethod[];
  presentCount: number;
  scoredCount: number;
  totalCheckpoints: number;
  hasAttendanceGaps: boolean;
  points: StudentCheckpointPoint[];
  firstAverage: number | null;
  latestAverage: number | null;
  netDeltaAverage: number | null;
  latestStepDelta: number | null;
  /** Change in GES aggregate (`latest - earliest`); negative values indicate improvement. */
  netDeltaAggregate: number | null;
  trendDirection: "improving" | "declining" | "steady" | "insufficient";
  subjectTrajectories: StudentSubjectTrajectory[];
  presentInLatest: boolean;
}

export interface SingleCheckpointStudent {
  checkpointId: string;
  checkpointShortLabel: string;
  checkpointIndex: number;
  isLatestCheckpoint: boolean;
  isEarliestCheckpoint: boolean;
  id: string;
  name: string;
  gender: "Male" | "Female";
  admissionNumber?: string;
  dateOfBirth?: string;
  averageScore: number | null;
  isPending: boolean;
  hasScores: boolean;
}

export interface MultiTermCohortSummary {
  trackedStudentsCount: number;
  fullAttendanceCount: number;
  partialAttendanceCount: number;
  comparableCount: number;
  improvingCount: number;
  decliningCount: number;
  steadyCount: number;
  pendingCheckpointEntriesCount: number;
  singleCheckpointCount: number;
  manualLinksAppliedCount: number;
  /** Primary match method breakdown summing to `trackedStudentsCount`. */
  matchBreakdown: {
    manual: number;
    id: number;
    admission_number: number;
    name_gender: number;
    name_tokens: number;
  };
}

export interface MultiTermTrajectoryResult {
  effectiveMode: ResolvedComparisonMode;
  suggestedMode: ResolvedComparisonMode;
  supportsAggregateTrend: boolean;
  warnings: MultiTermWarning[];
  hasMixedDemoAndReal: boolean;
  excludedDemoCount: number;
  checkpoints: TrajectoryCheckpointSummary[];
  classOverviewSeries: ClassTrajectoryPoint[];
  overallDeltas: OverallTrajectoryDeltas;
  subjectAlignment: SubjectAlignmentResult;
  subjectTrends: SubjectTrajectorySeries[];
  subjectChartData: SubjectTrajectoryChartRow[];
  studentTrajectories: StudentTrajectory[];
  singleCheckpointStudents: SingleCheckpointStudent[];
  resolvedManualLinks: ResolvedMultiTermManualLink[];
  cohortSummary: MultiTermCohortSummary | null;
}

const ORDINAL_WORDS: Record<string, number> = {
  "1st": 1,
  first: 1,
  "2nd": 2,
  second: 2,
  "3rd": 3,
  third: 3,
  "4th": 4,
  fourth: 4,
  "5th": 5,
  fifth: 5,
  "6th": 6,
  sixth: 6,
};

function parseAcademicYearStart(academicYear?: string): number {
  const match = /(\d{4})/.exec(academicYear ?? "");
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function parsePeriodOrder(term?: string): number {
  const trimmed = (term ?? "").trim().toLowerCase();
  if (trimmed === "first term" || trimmed === "first semester") return 1;
  if (trimmed === "second term" || trimmed === "second semester") return 2;
  if (trimmed === "third term") return 3;
  if (/\bfirst\b|\b1st\b|\bterm\s*1\b|\bsem(?:ester)?\s*1\b/i.test(trimmed)) return 1;
  if (/\bsecond\b|\b2nd\b|\bterm\s*2\b|\bsem(?:ester)?\s*2\b/i.test(trimmed)) return 2;
  if (/\bthird\b|\b3rd\b|\bterm\s*3\b/i.test(trimmed)) return 3;
  return 99;
}

function parseMockNumber(input: MultiTermCheckpointInput): number | null {
  if (
    typeof input.mockNumber === "number" &&
    Number.isFinite(input.mockNumber) &&
    input.mockNumber > 0
  ) {
    return Math.round(input.mockNumber);
  }
  const haystack = `${input.label ?? ""} ${input.shortLabel ?? ""}`;
  const numberedMatch = /\bmock\s*(?:exam\s*)?#?\s*(\d+)\b/i.exec(haystack);
  if (numberedMatch) {
    return Number(numberedMatch[1]);
  }
  const ordinalMatch =
    /\b(1st|first|2nd|second|3rd|third|4th|fourth|5th|fifth|6th|sixth)\s+mock\b/i.exec(haystack);
  if (ordinalMatch) {
    return ORDINAL_WORDS[ordinalMatch[1].toLowerCase()] ?? null;
  }
  return null;
}

function formatCompactYear(academicYear: string): string {
  const full = /^(\d{4})\s*\/\s*(\d{4})$/.exec(academicYear.trim());
  if (full) {
    return `'${full[1].slice(-2)}/${full[2].slice(-2)}`;
  }
  return academicYear.trim();
}

function formatShortPeriod(term: AcademicPeriod | string, compact: boolean): string {
  switch (term) {
    case "First Term":
      return compact ? "T1" : "Term 1";
    case "Second Term":
      return compact ? "T2" : "Term 2";
    case "Third Term":
      return compact ? "T3" : "Term 3";
    case "First Semester":
      return compact ? "S1" : "Sem 1";
    case "Second Semester":
      return compact ? "S2" : "Sem 2";
    default:
      return term || "Term";
  }
}

/**
 * Sorts multi-term checkpoints chronologically across academic years, term/semester order,
 * mock exam numbers, `sourceKind` (`current` after saved snapshots), and `createdAt`.
 */
export function sortTrajectoryCheckpoints<T extends MultiTermCheckpointInput>(checkpoints: T[]): T[] {
  return checkpoints
    .map((item, originalIndex) => ({
      item,
      originalIndex,
      yearStart: parseAcademicYearStart(item.settings.academicYear),
      termOrder: parsePeriodOrder(item.settings.term),
      examType: (item.settings.examType ?? "TERMLY") as ExamType,
      mockNumber: parseMockNumber(item),
      isCurrent: item.sourceKind === "current" ? 1 : 0,
      createdMs: item.createdAt ? Date.parse(item.createdAt) : Number.NaN,
    }))
    .sort((a, b) => {
      if (a.yearStart !== b.yearStart) {
        return a.yearStart - b.yearStart;
      }

      if (a.examType === "MOCK" && b.examType === "MOCK") {
        if (a.mockNumber !== null && b.mockNumber !== null && a.mockNumber !== b.mockNumber) {
          return a.mockNumber - b.mockNumber;
        }
        if (
          (a.mockNumber !== null && b.mockNumber === null && b.isCurrent === 1) ||
          (b.mockNumber !== null && a.mockNumber === null && a.isCurrent === 1)
        ) {
          return a.isCurrent - b.isCurrent;
        }
        if (a.termOrder !== b.termOrder) {
          return a.termOrder - b.termOrder;
        }
      } else {
        if (a.termOrder !== b.termOrder) {
          return a.termOrder - b.termOrder;
        }
        if (a.mockNumber !== null && b.mockNumber !== null && a.mockNumber !== b.mockNumber) {
          return a.mockNumber - b.mockNumber;
        }
      }

      if (a.isCurrent !== b.isCurrent) {
        return a.isCurrent - b.isCurrent;
      }

      if (Number.isFinite(a.createdMs) && Number.isFinite(b.createdMs) && a.createdMs !== b.createdMs) {
        return a.createdMs - b.createdMs;
      }

      return a.originalIndex - b.originalIndex;
    })
    .map((entry) => entry.item);
}

function buildShortLabels(sorted: MultiTermCheckpointInput[]): string[] {
  const uniqueYears = new Set(
    sorted.map((c) => c.settings.academicYear.trim()).filter(Boolean),
  );
  const uniqueTerms = new Set(sorted.map((c) => c.settings.term).filter(Boolean));
  const uniqueExamTypes = new Set(sorted.map((c) => c.settings.examType ?? "TERMLY"));
  const sameYear = uniqueYears.size <= 1;
  const sameTermYoy = uniqueTerms.size === 1 && uniqueYears.size > 1;
  const hasMixedExamTypes = uniqueExamTypes.size > 1;
  const hasNumberedMock = sorted.some(
    (c) => (c.settings.examType ?? "TERMLY") === "MOCK" && parseMockNumber(c) !== null,
  );

  const baseLabels = sorted.map((item) => {
    if (item.shortLabel && item.shortLabel.trim()) {
      return item.shortLabel.trim();
    }
    const examType: ExamType = item.settings.examType ?? "TERMLY";
    const mockNum = parseMockNumber(item);
    const year = item.settings.academicYear.trim();

    if (examType === "MOCK" && mockNum === null && item.sourceKind === "current" && hasNumberedMock) {
      return sameYear ? "Current Mock" : `Current Mock ${formatCompactYear(year)}`.trim();
    }

    if (sameTermYoy) {
      if (examType === "MOCK" && mockNum !== null) {
        return `Mock ${mockNum} ${formatCompactYear(year)}`.trim();
      }
      return year || formatShortPeriod(item.settings.term, false);
    }

    if (examType === "MOCK" && mockNum !== null) {
      return sameYear ? `Mock ${mockNum}` : `Mock ${mockNum} ${formatCompactYear(year)}`.trim();
    }

    if (sameYear) {
      const base = formatShortPeriod(item.settings.term, false);
      return hasMixedExamTypes && examType === "MOCK" ? `${base} (Mock)` : base;
    }

    const compactPeriod = formatShortPeriod(item.settings.term, true);
    const compactYear = formatCompactYear(year);
    const base = compactYear ? `${compactPeriod} ${compactYear}` : compactPeriod;
    return hasMixedExamTypes && examType === "MOCK" ? `${base} (Mock)` : base;
  });

  const counts = new Map<string, number>();
  for (const label of baseLabels) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  const seen = new Map<string, number>();
  return baseLabels.map((label, idx) => {
    if ((counts.get(label) ?? 0) <= 1) {
      return label;
    }
    const item = sorted[idx];
    if (item.sourceKind === "current") {
      const withCurrent = `${label} (Current)`;
      if (!baseLabels.some((other, oIdx) => oIdx !== idx && other === withCurrent)) {
        return withCurrent;
      }
    }
    const nextOrdinal = (seen.get(label) ?? 0) + 1;
    seen.set(label, nextOrdinal);
    return `${label} (${nextOrdinal})`;
  });
}

function buildMultiTermWarnings(periods: PreparedPeriod[]): MultiTermWarning[] {
  const warnings: MultiTermWarning[] = [];
  if (periods.length < 2) return warnings;

  const levels = Array.from(new Set(periods.map((p) => p.settings.level)));
  if (levels.length > 1) {
    warnings.push({
      code: "DIFFERENT_SCHOOL_LEVEL",
      message: `Selected checkpoints span multiple school levels (${levels.join(", ")}). Aggregate trend lines are disabled because GES grading scales differ.`,
    });
  }

  const examTypes = Array.from(new Set(periods.map((p) => p.examType)));
  if (examTypes.length > 1) {
    warnings.push({
      code: "DIFFERENT_EXAM_TYPE",
      message: `Selected checkpoints mix Termly and Mock exams (${examTypes.join(", ")}). Interpret score shifts alongside the 0/100 mock weighting difference.`,
    });
  } else if (examTypes[0] === "TERMLY") {
    const weightLabels = Array.from(new Set(periods.map((p) => p.metrics.weightsLabel)));
    if (weightLabels.length > 1) {
      warnings.push({
        code: "DIFFERENT_WEIGHTS",
        message: `Class/Exam weight splits differ across checkpoints (${weightLabels.join(", ")}). Totals remain on a 0–100 scale.`,
      });
    }
  }

  const seenMeta = new Set<string>();
  let hasDuplicatePeriod = false;
  for (const p of periods) {
    const key = [
      p.metrics.className.toLowerCase(),
      p.settings.academicYear.trim(),
      p.settings.term,
      p.settings.level,
      p.examType,
      p.metrics.totalStudents,
      p.metrics.averageScore,
    ].join("|");
    if (seenMeta.has(key)) {
      hasDuplicatePeriod = true;
      break;
    }
    seenMeta.add(key);
  }
  if (hasDuplicatePeriod) {
    warnings.push({
      code: "DUPLICATE_PERIOD_METADATA",
      message:
        "Two or more selected checkpoints share identical class, term, year, headcount, and average. Verify you did not select a duplicate snapshot.",
    });
  }

  return warnings;
}

interface InternalTrack {
  trackKey: string;
  membersByIndex: Map<number, PreparedStudentEntry>;
  memberKeys: Set<string>;
  ids: Set<string>;
  admissionNumbers: Set<string>;
  latestEntry: PreparedStudentEntry;
  matchMethods: StudentMatchMethod[];
}

function makeMemberKey(checkpointId: string, studentId: string): string {
  return `${checkpointId}::${studentId}`;
}

function pickPrimaryMatchMethod(methods: StudentMatchMethod[]): StudentMatchMethod {
  if (methods.includes("manual")) return "manual";
  if (methods.includes("id")) return "id";
  if (methods.includes("admission_number")) return "admission_number";
  if (
    methods.includes("name_gender") ||
    methods.includes("name_gender_dob")
  ) {
    return methods.find((m) => m === "name_gender" || m === "name_gender_dob")!;
  }
  return methods[0] ?? "id";
}

function classifyTrackMatchCategory(
  method: StudentMatchMethod,
): keyof MultiTermCohortSummary["matchBreakdown"] {
  switch (method) {
    case "manual":
      return "manual";
    case "id":
      return "id";
    case "admission_number":
      return "admission_number";
    case "name_gender":
    case "name_gender_dob":
      return "name_gender";
    case "name_tokens_gender":
    case "name_tokens_gender_dob":
      return "name_tokens";
  }
}

/**
 * Computes multi-term trajectory analytics across 2–7 chronologically ordered checkpoints
 * (2–6 saved `TermSnapshot`s + optional current active term) strictly in-memory.
 *
 * Enforces:
 * - Zero-skew `null` gaps for absent, ungraded, or unrecorded checkpoints (never `0`s).
 * - Weighted `SavedSubject.examScore` (`0..SchoolSettings.examScoreMax`) via `preparePeriod`.
 * - Deterministic cross-term student matching (`manual` -> `id` -> `admissionNumber` ->
 *   `name + gender` -> unique token-sorted reversed names, with `dateOfBirth` homonym guard).
 *
 * @throws {Error} When fewer than 2 checkpoints are provided.
 */
export function buildMultiTermTrajectory(
  checkpointInputs: MultiTermCheckpointInput[],
  options: BuildMultiTermOptions = {},
): MultiTermTrajectoryResult {
  if (checkpointInputs.length < MIN_TRAJECTORY_CHECKPOINTS) {
    throw new Error(
      `At least ${MIN_TRAJECTORY_CHECKPOINTS} checkpoints are required for multi-term trajectory analysis.`,
    );
  }

  const excludeDemoStudents = options.excludeDemoStudents ?? false;
  const includePendingStudents = options.includePendingStudents ?? false;
  const sortedInputs = sortTrajectoryCheckpoints(checkpointInputs);
  const shortLabels = buildShortLabels(sortedInputs);

  const periods = sortedInputs.map((input, idx) =>
    preparePeriod(input, shortLabels[idx] || `Term ${idx + 1}`, excludeDemoStudents),
  );

  let totalDemo = 0;
  let totalReal = 0;
  let excludedDemoCount = 0;
  for (const period of periods) {
    totalDemo += period.demoCount;
    totalReal += period.realCount;
    excludedDemoCount += period.excludedDemoCount;
  }
  const hasMixedDemoAndReal = totalDemo > 0 && totalReal > 0;

  const uniqueLevels = new Set(periods.map((p) => p.settings.level));
  const referenceLevel = periods[periods.length - 1].settings.level;
  const supportsAggregateTrend = uniqueLevels.size === 1 && referenceLevel !== "KG";
  const warnings = buildMultiTermWarnings(periods);

  const checkpoints: TrajectoryCheckpointSummary[] = periods.map((period, index) => ({
    id: sortedInputs[index].id,
    index,
    label: period.label,
    shortLabel: shortLabels[index],
    sourceKind: sortedInputs[index].sourceKind,
    metrics: period.metrics,
    hasGradedStudents: period.metrics.gradedStudents > 0,
  }));

  const classOverviewSeries: ClassTrajectoryPoint[] = periods.map((period, index) => {
    const hasGraded = period.metrics.gradedStudents > 0;
    return {
      checkpointId: sortedInputs[index].id,
      label: period.label,
      shortLabel: shortLabels[index],
      sourceKind: sortedInputs[index].sourceKind,
      gradedStudents: period.metrics.gradedStudents,
      totalStudents: period.metrics.totalStudents,
      averageScore: hasGraded ? period.metrics.averageScore : null,
      medianScore: hasGraded ? period.metrics.medianScore : null,
      passRate: hasGraded ? period.metrics.passRate : null,
      excellenceRate: hasGraded ? period.metrics.excellenceRate : null,
      meanAggregate: hasGraded && supportsAggregateTrend ? period.metrics.meanAggregate : null,
    };
  });

  const gradedPoints = classOverviewSeries.filter((p) => p.averageScore !== null);
  const hasComparableSpan = gradedPoints.length >= 2;
  const firstGraded = gradedPoints[0] ?? null;
  const latestGraded = gradedPoints[gradedPoints.length - 1] ?? null;
  const aggPoints = classOverviewSeries.filter((p) => p.meanAggregate !== null);
  const firstAggPoint = aggPoints[0] ?? null;
  const latestAggPoint = aggPoints[aggPoints.length - 1] ?? null;

  const overallDeltas: OverallTrajectoryDeltas = {
    hasComparableSpan,
    fromLabel: hasComparableSpan ? firstGraded.shortLabel : null,
    toLabel: hasComparableSpan ? latestGraded.shortLabel : null,
    averageScore: hasComparableSpan
      ? roundDelta(latestGraded.averageScore!, firstGraded.averageScore!)
      : null,
    passRate: hasComparableSpan
      ? latestGraded.passRate! - firstGraded.passRate!
      : null,
    excellenceRate: hasComparableSpan
      ? latestGraded.excellenceRate! - firstGraded.excellenceRate!
      : null,
    meanAggregate:
      supportsAggregateTrend && aggPoints.length >= 2 && firstAggPoint && latestAggPoint
        ? roundDelta(latestAggPoint.meanAggregate!, firstAggPoint.meanAggregate!)
        : null,
  };

  // Canonical Subject Alignment across all selected checkpoints
  const subjectAlignment = buildSubjectAlignmentPreview(
    periods.map((period, idx) => ({
      streamId: sortedInputs[idx].id,
      streamName: shortLabels[idx],
      subjects: period.subjectNames,
    })),
    referenceLevel,
    options.subjectOverrides ?? {},
  );

  const periodSubjectMaps = periods.map((period) =>
    computeSubjectStatsByCanonical(period, subjectAlignment.rawToCanonical),
  );

  const canonicalSubjects = new Set<string>(subjectAlignment.canonicalOrder);
  for (const statsMap of periodSubjectMaps) {
    for (const key of statsMap.keys()) {
      canonicalSubjects.add(key);
    }
  }

  const subjectTrends: SubjectTrajectorySeries[] = Array.from(canonicalSubjects)
    .map((subjectName): SubjectTrajectorySeries | null => {
      const points: SubjectTrajectoryPoint[] = periods.map((_, idx) => {
        const stat = periodSubjectMaps[idx].get(subjectName);
        return {
          checkpointId: sortedInputs[idx].id,
          shortLabel: shortLabels[idx],
          average: stat ? stat.average : null,
          passRate: stat ? stat.passRate : null,
          studentCount: stat ? stat.count : 0,
        };
      });

      const nonNullPoints = points.filter((p) => p.average !== null);
      if (nonNullPoints.length === 0) return null;

      const firstAverage = nonNullPoints[0].average;
      const latestAverage = nonNullPoints[nonNullPoints.length - 1].average;
      const netDelta =
        nonNullPoints.length >= 2 && firstAverage !== null && latestAverage !== null
          ? roundDelta(latestAverage, firstAverage)
          : null;

      return {
        subjectName,
        presentCheckpoints: nonNullPoints.length,
        points,
        firstAverage,
        latestAverage,
        netDelta,
      };
    })
    .filter((series): series is SubjectTrajectorySeries => series !== null)
    .sort(
      (a, b) =>
        b.presentCheckpoints - a.presentCheckpoints ||
        a.subjectName.localeCompare(b.subjectName),
    );

  const subjectChartData: SubjectTrajectoryChartRow[] = sortedInputs.map((input, idx) => {
    const row: SubjectTrajectoryChartRow = {
      checkpointId: input.id,
      shortLabel: shortLabels[idx],
      label: periods[idx].label,
    };
    for (const series of subjectTrends) {
      row[series.subjectName] = series.points[idx].average;
    }
    return row;
  });

  if (options.mode === "aggregate") {
    return {
      effectiveMode: "aggregate",
      suggestedMode: "aggregate",
      supportsAggregateTrend,
      warnings,
      hasMixedDemoAndReal,
      excludedDemoCount,
      checkpoints,
      classOverviewSeries,
      overallDeltas,
      subjectAlignment,
      subjectTrends,
      subjectChartData,
      studentTrajectories: [],
      singleCheckpointStudents: [],
      resolvedManualLinks: [],
      cohortSummary: null,
    };
  }

  // Symmetric manual-link index: memberKey -> Set<targetMemberKey>
  const manualAdjacency = new Map<string, Set<string>>();
  for (const link of options.manualLinks ?? []) {
    if (
      !link.sourceCheckpointId ||
      !link.sourceStudentId ||
      !link.targetCheckpointId ||
      !link.targetStudentId ||
      link.sourceCheckpointId === link.targetCheckpointId
    ) {
      continue;
    }
    const keyA = makeMemberKey(link.sourceCheckpointId, link.sourceStudentId);
    const keyB = makeMemberKey(link.targetCheckpointId, link.targetStudentId);
    const setA = manualAdjacency.get(keyA) ?? new Set<string>();
    setA.add(keyB);
    manualAdjacency.set(keyA, setA);
    const setB = manualAdjacency.get(keyB) ?? new Set<string>();
    setB.add(keyA);
    manualAdjacency.set(keyB, setB);
  }

  // Sequential deterministic multi-term cohort tracking across ordered checkpoints 0..N-1
  const tracks: InternalTrack[] = [];
  let trackCounter = 0;
  let manualLinksAppliedCount = 0;
  const appliedManualPairs = new Set<string>();

  const makeCanonicalPairKey = (a: string, b: string) => (a < b ? `${a}<->${b}` : `${b}<->${a}`);

  const getTrackDob = (track: InternalTrack): string | undefined => {
    const members = Array.from(track.membersByIndex.values());
    for (let i = members.length - 1; i >= 0; i--) {
      if (normalizeDob(members[i].raw.dateOfBirth)) {
        return members[i].raw.dateOfBirth;
      }
    }
    return track.latestEntry.raw.dateOfBirth;
  };

  const trackHasConflictingDob = (track: InternalTrack, candidateDob?: string): boolean => {
    for (const member of track.membersByIndex.values()) {
      if (hasConflictingDob(member.raw.dateOfBirth, candidateDob)) {
        return true;
      }
    }
    return false;
  };

  const addEntryToTrack = (
    track: InternalTrack,
    checkpointIdx: number,
    entry: PreparedStudentEntry,
    method?: StudentMatchMethod,
  ) => {
    track.membersByIndex.set(checkpointIdx, entry);
    track.memberKeys.add(makeMemberKey(sortedInputs[checkpointIdx].id, entry.raw.id));
    if (entry.raw.id.trim()) track.ids.add(entry.raw.id.trim());
    const adm = normalizeAdmissionNumber(entry.raw.admissionNumber);
    if (adm) track.admissionNumbers.add(adm);
    track.latestEntry = entry;
    if (method) {
      track.matchMethods.push(method);
    }
  };

  const createTrack = (checkpointIdx: number, entry: PreparedStudentEntry) => {
    trackCounter += 1;
    const track: InternalTrack = {
      trackKey: `track-${trackCounter}`,
      membersByIndex: new Map([[checkpointIdx, entry]]),
      memberKeys: new Set([makeMemberKey(sortedInputs[checkpointIdx].id, entry.raw.id)]),
      ids: new Set(entry.raw.id.trim() ? [entry.raw.id.trim()] : []),
      admissionNumbers: new Set(
        normalizeAdmissionNumber(entry.raw.admissionNumber)
          ? [normalizeAdmissionNumber(entry.raw.admissionNumber)]
          : [],
      ),
      latestEntry: entry,
      matchMethods: [],
    };
    tracks.push(track);
  };

  // Seed tracks from checkpoint 0
  for (const entry of periods[0].entries) {
    createTrack(0, entry);
  }

  for (let cpIdx = 1; cpIdx < periods.length; cpIdx++) {
    const checkpointId = sortedInputs[cpIdx].id;
    const entries = periods[cpIdx].entries;
    const matchedTrackKeys = new Set<string>();
    const matchedEntryIndices = new Set<number>();

    const remainingTracks = () => tracks.filter((t) => !matchedTrackKeys.has(t.trackKey));
    const remainingEntries = () =>
      entries
        .map((entry, idx) => ({ entry, idx }))
        .filter((item) => !matchedEntryIndices.has(item.idx));

    const recordMatch = (track: InternalTrack, entryIdx: number, method: StudentMatchMethod) => {
      if (matchedTrackKeys.has(track.trackKey) || matchedEntryIndices.has(entryIdx)) {
        return;
      }
      matchedTrackKeys.add(track.trackKey);
      matchedEntryIndices.add(entryIdx);
      addEntryToTrack(track, cpIdx, entries[entryIdx], method);
    };

    // Pass 0: Manual links connecting any earlier member of a track to this checkpoint
    if (manualAdjacency.size > 0) {
      const entryIndexByKey = new Map<string, number>();
      entries.forEach((entry, idx) => {
        const key = makeMemberKey(checkpointId, entry.raw.id);
        if (!entryIndexByKey.has(key)) {
          entryIndexByKey.set(key, idx);
        }
      });

      for (const track of remainingTracks()) {
        for (const mKey of track.memberKeys) {
          const linkedTargets = manualAdjacency.get(mKey);
          if (!linkedTargets) continue;
          let linked = false;
          for (const targetKey of linkedTargets) {
            const targetIdx = entryIndexByKey.get(targetKey);
            if (targetIdx !== undefined && !matchedEntryIndices.has(targetIdx)) {
              recordMatch(track, targetIdx, "manual");
              manualLinksAppliedCount += 1;
              appliedManualPairs.add(makeCanonicalPairKey(mKey, targetKey));
              linked = true;
              break;
            }
          }
          if (linked) break;
        }
      }
    }

    // Pass 1: Exact student.id (unique across remaining tracks & entries)
    {
      const trackById = new Map<string, InternalTrack[]>();
      for (const track of remainingTracks()) {
        for (const id of track.ids) {
          const list = trackById.get(id) ?? [];
          list.push(track);
          trackById.set(id, list);
        }
      }
      const entryById = groupByKey(remainingEntries(), (item) => item.entry.raw.id.trim() || null);
      for (const [idKey, trackList] of trackById) {
        const entryList = entryById.get(idKey);
        if (trackList.length === 1 && entryList?.length === 1) {
          recordMatch(trackList[0], entryList[0].idx, "id");
        }
      }
    }

    // Pass 2: Normalized admissionNumber (unique on both sides)
    {
      const trackByAdm = new Map<string, InternalTrack[]>();
      for (const track of remainingTracks()) {
        for (const adm of track.admissionNumbers) {
          const list = trackByAdm.get(adm) ?? [];
          list.push(track);
          trackByAdm.set(adm, list);
        }
      }
      const entryByAdm = groupByKey(
        remainingEntries(),
        (item) => normalizeAdmissionNumber(item.entry.raw.admissionNumber) || null,
      );
      for (const [admKey, trackList] of trackByAdm) {
        const entryList = entryByAdm.get(admKey);
        if (trackList.length === 1 && entryList?.length === 1) {
          recordMatch(trackList[0], entryList[0].idx, "admission_number");
        }
      }
    }

    // Pass 3: Normalized name + gender across any member of each track (with DOB homonym disambiguation & conflict guard)
    {
      const trackGroups = new Map<string, InternalTrack[]>();
      for (const track of remainingTracks()) {
        const trackKeys = new Set<string>();
        for (const member of track.membersByIndex.values()) {
          const norm = normalizePersonName(member.raw.name);
          if (norm) trackKeys.add(`${norm}|${member.raw.gender}`);
        }
        for (const key of trackKeys) {
          const list = trackGroups.get(key) ?? [];
          list.push(track);
          trackGroups.set(key, list);
        }
      }
      const entryGroups = groupByKey(remainingEntries(), (item) => {
        const norm = normalizePersonName(item.entry.raw.name);
        return norm ? `${norm}|${item.entry.raw.gender}` : null;
      });

      for (const [nameKey, trackList] of trackGroups) {
        const entryList = entryGroups.get(nameKey);
        if (!entryList) continue;

        if (trackList.length === 1 && entryList.length === 1) {
          if (!trackHasConflictingDob(trackList[0], entryList[0].entry.raw.dateOfBirth)) {
            recordMatch(trackList[0], entryList[0].idx, "name_gender");
          }
          continue;
        }

        const trackDobGroups = groupByKey(
          trackList,
          (track) => normalizeDob(getTrackDob(track)) || null,
        );
        const entryDobGroups = groupByKey(
          entryList,
          (item) => normalizeDob(item.entry.raw.dateOfBirth) || null,
        );
        for (const [dobKey, tDobList] of trackDobGroups) {
          const eDobList = entryDobGroups.get(dobKey);
          if (tDobList.length === 1 && eDobList?.length === 1) {
            recordMatch(tDobList[0], eDobList[0].idx, "name_gender_dob");
          }
        }
      }
    }

    // Pass 4: Unique token-sorted reversed names + gender across any member of each track
    {
      const trackGroups = new Map<string, InternalTrack[]>();
      for (const track of remainingTracks()) {
        const trackKeys = new Set<string>();
        for (const member of track.membersByIndex.values()) {
          const tokenKey = buildSortedTokensKey(normalizePersonName(member.raw.name));
          if (tokenKey) trackKeys.add(`${tokenKey}|${member.raw.gender}`);
        }
        for (const key of trackKeys) {
          const list = trackGroups.get(key) ?? [];
          list.push(track);
          trackGroups.set(key, list);
        }
      }
      const entryGroups = groupByKey(remainingEntries(), (item) => {
        const tokenKey = buildSortedTokensKey(normalizePersonName(item.entry.raw.name));
        return tokenKey ? `${tokenKey}|${item.entry.raw.gender}` : null;
      });

      for (const [tokenKey, trackList] of trackGroups) {
        const entryList = entryGroups.get(tokenKey);
        if (!entryList) continue;

        if (trackList.length === 1 && entryList.length === 1) {
          if (!trackHasConflictingDob(trackList[0], entryList[0].entry.raw.dateOfBirth)) {
            recordMatch(trackList[0], entryList[0].idx, "name_tokens_gender");
          }
          continue;
        }

        const trackDobGroups = groupByKey(
          trackList,
          (track) => normalizeDob(getTrackDob(track)) || null,
        );
        const entryDobGroups = groupByKey(
          entryList,
          (item) => normalizeDob(item.entry.raw.dateOfBirth) || null,
        );
        for (const [dobKey, tDobList] of trackDobGroups) {
          const eDobList = entryDobGroups.get(dobKey);
          if (tDobList.length === 1 && eDobList?.length === 1) {
            recordMatch(tDobList[0], eDobList[0].idx, "name_tokens_gender_dob");
          }
        }
      }
    }

    // Unmatched entries in this checkpoint start new tracks
    for (const { entry } of remainingEntries()) {
      createTrack(cpIdx, entry);
    }
  }

  const studentTrajectories: StudentTrajectory[] = [];
  const singleCheckpointStudents: SingleCheckpointStudent[] = [];
  let pendingCheckpointEntriesCount = 0;

  for (const track of tracks) {
    if (track.membersByIndex.size < 2) {
      const [cpIdx, entry] = Array.from(track.membersByIndex.entries())[0];
      singleCheckpointStudents.push({
        checkpointId: sortedInputs[cpIdx].id,
        checkpointShortLabel: shortLabels[cpIdx],
        checkpointIndex: cpIdx,
        isLatestCheckpoint: cpIdx === periods.length - 1,
        isEarliestCheckpoint: cpIdx === 0,
        id: entry.raw.id,
        name: entry.raw.name,
        gender: entry.raw.gender,
        admissionNumber: entry.raw.admissionNumber,
        dateOfBirth: entry.raw.dateOfBirth,
        averageScore: entry.hasScores ? roundOne(entry.processed.averageScore) : null,
        isPending: entry.isPending,
        hasScores: entry.hasScores,
      });
      continue;
    }

    const points: StudentCheckpointPoint[] = [];
    const seenSubjects = new Set<string>();
    const alternateNameSet = new Set<string>();
    const primaryName = track.latestEntry.raw.name;

    for (let cpIdx = 0; cpIdx < periods.length; cpIdx++) {
      const entry = track.membersByIndex.get(cpIdx);
      if (!entry) {
        points.push({
          checkpointId: sortedInputs[cpIdx].id,
          shortLabel: shortLabels[cpIdx],
          label: periods[cpIdx].label,
          present: false,
          studentId: null,
          averageScore: null,
          recordedAverage: null,
          aggregate: null,
          classPosition: null,
          status: "absent",
          subjectScores: {},
        });
        continue;
      }

      if (entry.raw.name !== primaryName) {
        alternateNameSet.add(entry.raw.name);
      }

      if (!entry.hasScores) {
        points.push({
          checkpointId: sortedInputs[cpIdx].id,
          shortLabel: shortLabels[cpIdx],
          label: periods[cpIdx].label,
          present: true,
          studentId: entry.raw.id,
          averageScore: null,
          recordedAverage: null,
          aggregate: null,
          classPosition: entry.processed.classPosition,
          status: "ungraded",
          subjectScores: {},
        });
        continue;
      }

      const totalsMap = buildSubjectTotalsMap(
        entry,
        periods[cpIdx].examType,
        subjectAlignment.rawToCanonical,
      );
      const subjectScores: Record<string, number> = {};
      for (const [subName, score] of totalsMap) {
        subjectScores[subName] = score;
        seenSubjects.add(subName);
      }

      if (entry.isPending) {
        pendingCheckpointEntriesCount += 1;
        const scoredValues = Array.from(totalsMap.values());
        const scoredMean =
          scoredValues.length > 0
            ? roundOne(scoredValues.reduce((sum, v) => sum + v, 0) / scoredValues.length)
            : null;
        points.push({
          checkpointId: sortedInputs[cpIdx].id,
          shortLabel: shortLabels[cpIdx],
          label: periods[cpIdx].label,
          present: true,
          studentId: entry.raw.id,
          averageScore: includePendingStudents ? scoredMean : null,
          recordedAverage: scoredMean,
          aggregate: null,
          classPosition: entry.processed.classPosition,
          status: "pending",
          subjectScores,
        });
        continue;
      }

      points.push({
        checkpointId: sortedInputs[cpIdx].id,
        shortLabel: shortLabels[cpIdx],
        label: periods[cpIdx].label,
        present: true,
        studentId: entry.raw.id,
        averageScore: roundOne(entry.processed.averageScore),
        recordedAverage: roundOne(entry.processed.averageScore),
        aggregate: supportsAggregateTrend ? entry.processed.aggregate : null,
        classPosition: entry.processed.classPosition,
        status: "complete",
        subjectScores,
      });
    }

    const scoredPoints = points.filter((p) => p.averageScore !== null);
    const scoredCount = scoredPoints.length;
    const firstAverage = scoredCount >= 1 ? scoredPoints[0].averageScore : null;
    const latestAverage = scoredCount >= 1 ? scoredPoints[scoredCount - 1].averageScore : null;
    const netDeltaAverage =
      scoredCount >= 2 && firstAverage !== null && latestAverage !== null
        ? roundDelta(latestAverage, firstAverage)
        : null;
    const latestStepDelta =
      scoredCount >= 2
        ? roundDelta(
            scoredPoints[scoredCount - 1].averageScore!,
            scoredPoints[scoredCount - 2].averageScore!,
          )
        : null;

    const completeAggPoints = points.filter(
      (p) => p.status === "complete" && p.aggregate !== null,
    );
    const netDeltaAggregate =
      supportsAggregateTrend && completeAggPoints.length >= 2
        ? completeAggPoints[completeAggPoints.length - 1].aggregate! -
          completeAggPoints[0].aggregate!
        : null;

    let trendDirection: StudentTrajectory["trendDirection"] = "insufficient";
    if (netDeltaAverage !== null) {
      if (netDeltaAverage > 0.5) {
        trendDirection = "improving";
      } else if (netDeltaAverage < -0.5) {
        trendDirection = "declining";
      } else {
        trendDirection = "steady";
      }
    }

    const orderedSubjects = subjectAlignment.canonicalOrder.filter((s) => seenSubjects.has(s));
    for (const s of seenSubjects) {
      if (!orderedSubjects.includes(s)) orderedSubjects.push(s);
    }

    const subjectTrajectories: StudentSubjectTrajectory[] = orderedSubjects.map((subjectName) => {
      const scores = points.map((p) =>
        Object.prototype.hasOwnProperty.call(p.subjectScores, subjectName)
          ? p.subjectScores[subjectName]
          : null,
      );
      const nonNull = scores.filter((s): s is number => s !== null);
      const firstScore = nonNull.length >= 1 ? nonNull[0] : null;
      const latestScore = nonNull.length >= 1 ? nonNull[nonNull.length - 1] : null;
      const netDelta =
        nonNull.length >= 2 && firstScore !== null && latestScore !== null
          ? roundDelta(latestScore, firstScore)
          : null;
      return {
        subjectName,
        scores,
        firstScore,
        latestScore,
        netDelta,
      };
    });

    const admissionNumber =
      track.latestEntry.raw.admissionNumber ||
      Array.from(track.admissionNumbers)[0] ||
      undefined;

    studentTrajectories.push({
      trackKey: track.trackKey,
      name: primaryName,
      alternateNames: Array.from(alternateNameSet),
      gender: track.latestEntry.raw.gender,
      admissionNumber,
      matchMethods: track.matchMethods,
      presentCount: track.membersByIndex.size,
      scoredCount,
      totalCheckpoints: periods.length,
      hasAttendanceGaps: track.membersByIndex.size < periods.length,
      points,
      firstAverage,
      latestAverage,
      netDeltaAverage,
      latestStepDelta,
      netDeltaAggregate,
      trendDirection,
      subjectTrajectories,
      presentInLatest: track.membersByIndex.has(periods.length - 1),
    });
  }

  studentTrajectories.sort((a, b) => {
    const aDelta = a.netDeltaAverage ?? Number.NEGATIVE_INFINITY;
    const bDelta = b.netDeltaAverage ?? Number.NEGATIVE_INFINITY;
    if (aDelta !== bDelta) return bDelta - aDelta;
    return a.name.localeCompare(b.name);
  });

  singleCheckpointStudents.sort(
    (a, b) => a.checkpointIndex - b.checkpointIndex || a.name.localeCompare(b.name),
  );

  // Suggest longitudinal vs aggregate automatically when mode === "auto"
  const nonZeroCounts = periods.map((p) => p.entries.length).filter((n) => n > 0);
  const maxHeadcount = nonZeroCounts.length > 0 ? Math.max(...nonZeroCounts) : 0;
  const overlapRatio = maxHeadcount > 0 ? studentTrajectories.length / maxHeadcount : 0;
  const hasStrongIdOverlap = studentTrajectories.some((t) =>
    t.matchMethods.some((m) => m === "id" || m === "admission_number"),
  );
  const suggestedMode: ResolvedComparisonMode =
    manualLinksAppliedCount > 0 ||
    (studentTrajectories.length > 0 && (overlapRatio >= 0.25 || hasStrongIdOverlap))
      ? "longitudinal"
      : "aggregate";
  const effectiveMode: ResolvedComparisonMode =
    options.mode === "longitudinal" ? "longitudinal" : suggestedMode;

  const matchBreakdown = {
    manual: 0,
    id: 0,
    admission_number: 0,
    name_gender: 0,
    name_tokens: 0,
  };
  for (const track of studentTrajectories) {
    const primary = pickPrimaryMatchMethod(track.matchMethods);
    matchBreakdown[classifyTrackMatchCategory(primary)] += 1;
  }

  const cohortSummary: MultiTermCohortSummary = {
    trackedStudentsCount: studentTrajectories.length,
    fullAttendanceCount: studentTrajectories.filter((t) => !t.hasAttendanceGaps).length,
    partialAttendanceCount: studentTrajectories.filter((t) => t.hasAttendanceGaps).length,
    comparableCount: studentTrajectories.filter((t) => t.netDeltaAverage !== null).length,
    improvingCount: studentTrajectories.filter((t) => t.trendDirection === "improving").length,
    decliningCount: studentTrajectories.filter((t) => t.trendDirection === "declining").length,
    steadyCount: studentTrajectories.filter((t) => t.trendDirection === "steady").length,
    pendingCheckpointEntriesCount,
    singleCheckpointCount: singleCheckpointStudents.length,
    manualLinksAppliedCount,
    matchBreakdown,
  };

  const memberLookup = new Map<string, { name: string; shortLabel: string }>();
  periods.forEach((period, cpIdx) => {
    const cpId = sortedInputs[cpIdx].id;
    const shortLabel = shortLabels[cpIdx];
    for (const entry of period.entries) {
      const mKey = makeMemberKey(cpId, entry.raw.id);
      if (!memberLookup.has(mKey)) {
        memberLookup.set(mKey, { name: entry.raw.name, shortLabel });
      }
    }
  });

  const resolvedManualLinks: ResolvedMultiTermManualLink[] = [];
  for (const link of options.manualLinks ?? []) {
    if (
      !link.sourceCheckpointId ||
      !link.sourceStudentId ||
      !link.targetCheckpointId ||
      !link.targetStudentId ||
      link.sourceCheckpointId === link.targetCheckpointId
    ) {
      continue;
    }
    const keyA = makeMemberKey(link.sourceCheckpointId, link.sourceStudentId);
    const keyB = makeMemberKey(link.targetCheckpointId, link.targetStudentId);
    const srcInfo = memberLookup.get(keyA);
    const tgtInfo = memberLookup.get(keyB);
    if (!srcInfo || !tgtInfo) continue;
    resolvedManualLinks.push({
      link,
      sourceName: srcInfo.name,
      sourceCheckpointShortLabel: srcInfo.shortLabel,
      targetName: tgtInfo.name,
      targetCheckpointShortLabel: tgtInfo.shortLabel,
      applied: appliedManualPairs.has(makeCanonicalPairKey(keyA, keyB)),
    });
  }

  return {
    effectiveMode,
    suggestedMode,
    supportsAggregateTrend,
    warnings,
    hasMixedDemoAndReal,
    excludedDemoCount,
    checkpoints,
    classOverviewSeries,
    overallDeltas,
    subjectAlignment,
    subjectTrends,
    subjectChartData,
    studentTrajectories,
    singleCheckpointStudents,
    resolvedManualLinks,
    cohortSummary,
  };
}

/**
 * Builds a sectioned CSV export of multi-term class metrics, subject trends, and
 * (in longitudinal mode) student trajectories with formula-safe escaping via `escapeCsvCell`.
 */
export function buildMultiTermTrajectoryCSVContent(
  result: MultiTermTrajectoryResult,
  options: { mode?: ResolvedComparisonMode } = {},
): string {
  const mode = options.mode ?? result.effectiveMode;
  const lines: string[] = [];

  const pushRow = (cells: Array<string | number | null | undefined>) => {
    lines.push(cells.map((cell) => escapeCsvCell(cell)).join(","));
  };

  const checkpointHeaders = result.checkpoints.map((c) => c.shortLabel);

  // Section 1: Class Overview Trajectory
  pushRow(["Class Overview Trajectory", ...checkpointHeaders, "Net Change"]);
  pushRow([
    "Total Students",
    ...result.classOverviewSeries.map((p) => p.totalStudents),
    result.classOverviewSeries.length >= 2
      ? result.classOverviewSeries[result.classOverviewSeries.length - 1].totalStudents -
        result.classOverviewSeries[0].totalStudents
      : "",
  ]);
  pushRow([
    "Graded Students",
    ...result.classOverviewSeries.map((p) => p.gradedStudents),
    result.classOverviewSeries.length >= 2
      ? result.classOverviewSeries[result.classOverviewSeries.length - 1].gradedStudents -
        result.classOverviewSeries[0].gradedStudents
      : "",
  ]);
  pushRow([
    "Class Average (%)",
    ...result.classOverviewSeries.map((p) => p.averageScore ?? ""),
    result.overallDeltas.averageScore ?? "",
  ]);
  pushRow([
    "Pass Rate (%)",
    ...result.classOverviewSeries.map((p) => p.passRate ?? ""),
    result.overallDeltas.passRate ?? "",
  ]);
  pushRow([
    "Excellence Rate (%)",
    ...result.classOverviewSeries.map((p) => p.excellenceRate ?? ""),
    result.overallDeltas.excellenceRate ?? "",
  ]);
  if (result.supportsAggregateTrend) {
    pushRow([
      "Mean Aggregate (lower is better)",
      ...result.classOverviewSeries.map((p) => p.meanAggregate ?? ""),
      result.overallDeltas.meanAggregate ?? "",
    ]);
  }

  // Section 2: Subject Trends
  if (result.subjectTrends.length > 0) {
    lines.push("");
    pushRow([
      "Subject Trends (Avg %)",
      ...checkpointHeaders,
      "Net Change",
      "Checkpoints Present",
    ]);
    for (const subject of result.subjectTrends) {
      pushRow([
        subject.subjectName,
        ...subject.points.map((p) => p.average ?? ""),
        subject.netDelta ?? "",
        subject.presentCheckpoints,
      ]);
    }
  }

  // Section 3: Student Trajectories (Longitudinal mode)
  if (mode === "longitudinal" && result.studentTrajectories.length > 0) {
    lines.push("");
    pushRow([
      "Student Longitudinal Trajectory",
      "Gender",
      "Checkpoints Present",
      "Match Methods",
      ...checkpointHeaders.map((label) => `${label} (%)`),
      "Net Change (%)",
      "Trend",
    ]);

    for (const student of result.studentTrajectories) {
      const uniqueMethodLabels = Array.from(
        new Set(student.matchMethods.map(formatMatchMethodLabel)),
      ).join("; ");
      pushRow([
        student.name,
        student.gender,
        `${student.presentCount}/${student.totalCheckpoints}`,
        uniqueMethodLabels,
        ...student.points.map((p) => p.averageScore ?? ""),
        student.netDeltaAverage ?? "",
        student.trendDirection,
      ]);
    }
  }

  return lines.join("\n");
}

/**
 * Exports multi-term trajectory analytics as a CSV file and triggers a browser download.
 *
 * @throws {Error} When `fileName` is blank.
 */
export function exportMultiTermTrajectoryCSV(
  result: MultiTermTrajectoryResult,
  fileName: string,
  options: { mode?: ResolvedComparisonMode } = {},
): boolean {
  if (!fileName || fileName.trim() === "") {
    throw new Error("Invalid filename");
  }
  const csvContent = buildMultiTermTrajectoryCSVContent(result, options);
  downloadCsvFile(csvContent, fileName);
  return true;
}
