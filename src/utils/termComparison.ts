import type {
  ExamType,
  Grade,
  ProcessedStudent,
  SchoolLevel,
  SchoolSettings,
  StudentRecord,
} from "../types";
import {
  calculateClassMetrics,
  calculateGenderAnalysis,
  calculateGradeDistribution,
  partitionGradedStudents,
} from "./analyticsCalculator";
import {
  buildSubjectAlignmentPreview,
  type SubjectAlignmentResult,
} from "./classLevelNormalizer";
import { downloadCsvFile, escapeCsvCell } from "./csv/tabularParser";
import { assignPositions, processStudent } from "./gradeCalculator";
import { isDemoStudent } from "./reportAnalytics";
import { stripDerivedStudentFields } from "./studentSanitizer";
import { isStudentPending } from "./studentValidation";

export interface TermDatasetInput {
  label?: string;
  students: StudentRecord[];
  settings: SchoolSettings;
}

export type ComparisonMode = "auto" | "aggregate" | "longitudinal";
export type ResolvedComparisonMode = "aggregate" | "longitudinal";

export type StudentMatchMethod =
  | "manual"
  | "id"
  | "admission_number"
  | "name_gender"
  | "name_gender_dob"
  | "name_tokens_gender"
  | "name_tokens_gender_dob";

export interface ManualStudentPair {
  baselineStudentId: string;
  currentStudentId: string;
}

export interface CompareTermOptions {
  mode?: ComparisonMode;
  manualPairs?: ManualStudentPair[];
  /** Optional subject alignment overrides keyed by raw subject name (passed to `buildSubjectAlignmentPreview`). */
  subjectOverrides?: Record<string, string>;
  excludeDemoStudents?: boolean;
  /**
   * When `true`, matched pending students with scores in both periods are compared on their
   * shared scored canonical subjects instead of being excluded (`deltaAggregate` remains `null`).
   */
  includePendingStudents?: boolean;
}

export type TermComparisonWarningCode =
  | "DIFFERENT_SCHOOL_LEVEL"
  | "DIFFERENT_EXAM_TYPE"
  | "DIFFERENT_WEIGHTS"
  | "IDENTICAL_PERIOD_METADATA";

export interface TermComparisonWarning {
  code: TermComparisonWarningCode;
  message: string;
}

export interface PeriodMetrics {
  label: string;
  className: string;
  academicYear: string;
  term: string;
  level: SchoolLevel;
  examType: ExamType;
  weightsLabel: string;
  totalStudents: number;
  gradedStudents: number;
  completeStudents: number;
  pendingStudents: number;
  ungradedStudents: number;
  demoCount: number;
  averageScore: number;
  medianScore: number;
  highestScore: number;
  lowestScore: number;
  passRate: number;
  excellenceRate: number;
  /** Mean 6-subject GES aggregate across graded students; `null` for `KG` or when unavailable. */
  meanAggregate: number | null;
  maleCount: number;
  femaleCount: number;
  maleAverage: number;
  femaleAverage: number;
  gradeDistribution: Array<{ grade: string; count: number; percentage: number }>;
}

export interface KpiDeltas {
  hasComparableMetrics: boolean;
  averageScore: number | null;
  medianScore: number | null;
  /** Change in pass rate in integer percentage points (`current - baseline`). */
  passRate: number | null;
  /** Change in excellence rate in integer percentage points (`current - baseline`). */
  excellenceRate: number | null;
  /**
   * Change in mean GES aggregate (`current - baseline`); negative values indicate improvement
   * because lower GES aggregates are stronger. `null` for `KG` or mismatched school levels.
   */
  meanAggregate: number | null;
  maleAverage: number | null;
  femaleAverage: number | null;
}

export interface SubjectComparisonRow {
  subjectName: string;
  presence: "both" | "current_only" | "baseline_only";
  baselineAverage: number | null;
  currentAverage: number | null;
  deltaAverage: number | null;
  baselinePassRate: number | null;
  currentPassRate: number | null;
  deltaPassRate: number | null;
  baselineStudentCount: number;
  currentStudentCount: number;
}

export interface MatchedStudentComparison {
  pairKey: string;
  baselineStudentId: string;
  currentStudentId: string;
  name: string;
  baselineName: string;
  gender: "Male" | "Female";
  admissionNumber?: string;
  matchMethod: StudentMatchMethod;
  /** Only `"comparable"` pairs receive numeric deltas. */
  comparisonStatus: "comparable" | "pending" | "ungraded";
  /** `true` when either baseline or current record is `isStudentPending`. */
  isPendingPair: boolean;
  /** `true` when `includePendingStudents` enabled averaging over shared scored subjects for a pending pair. */
  comparedOnSharedSubjects: boolean;
  baselineAverage: number | null;
  currentAverage: number | null;
  deltaAverage: number | null;
  baselineAggregate: number | null;
  currentAggregate: number | null;
  /** `currentAggregate - baselineAggregate`; negative values indicate improvement. */
  deltaAggregate: number | null;
  baselinePosition: string;
  currentPosition: string;
  biggestSubjectGain: { subjectName: string; delta: number } | null;
  biggestSubjectDrop: { subjectName: string; delta: number } | null;
  riskReasons: string[];
}

export interface UnmatchedStudentItem {
  id: string;
  name: string;
  gender: "Male" | "Female";
  admissionNumber?: string;
  dateOfBirth?: string;
  averageScore: number | null;
  isPending: boolean;
  hasScores: boolean;
}

export interface CohortSummary {
  matchedTotal: number;
  comparableCount: number;
  /** Total matched pairs where both periods have recorded scores and at least one side is `isStudentPending`. */
  pendingMatchedCount: number;
  excludedPendingCount: number;
  excludedUngradedCount: number;
  improvedCount: number;
  declinedCount: number;
  unchangedCount: number;
  cohortBaselineAverage: number | null;
  cohortCurrentAverage: number | null;
  cohortDeltaAverage: number | null;
  matchBreakdown: {
    manual: number;
    id: number;
    admission_number: number;
    name_gender: number;
    name_tokens: number;
  };
}

export interface GradeDistributionComparisonRow {
  grade: string;
  baselineCount: number;
  baselinePercentage: number;
  currentCount: number;
  currentPercentage: number;
  deltaPercentage: number;
}

export interface TermComparisonResult {
  effectiveMode: ResolvedComparisonMode;
  suggestedMode: ResolvedComparisonMode;
  supportsAggregateDelta: boolean;
  warnings: TermComparisonWarning[];
  hasMixedDemoAndReal: boolean;
  excludedDemoCount: number;
  baseline: PeriodMetrics;
  current: PeriodMetrics;
  kpiDeltas: KpiDeltas;
  subjectAlignment: SubjectAlignmentResult;
  subjectComparisons: SubjectComparisonRow[];
  gradeDistributionComparison: GradeDistributionComparisonRow[];
  matchedStudents: MatchedStudentComparison[];
  mostImproved: MatchedStudentComparison[];
  decliningStudents: MatchedStudentComparison[];
  /** Students present in the current dataset that did not match a baseline record. */
  unmatchedCurrent: UnmatchedStudentItem[];
  /** Students present in the baseline dataset that did not match a current record. */
  unmatchedBaseline: UnmatchedStudentItem[];
  cohortSummary: CohortSummary | null;
}

interface PreparedStudentEntry {
  raw: StudentRecord;
  processed: ProcessedStudent;
  hasScores: boolean;
  isPending: boolean;
}

interface PreparedPeriod {
  label: string;
  settings: SchoolSettings;
  examType: ExamType;
  entries: PreparedStudentEntry[];
  metrics: PeriodMetrics;
  demoCount: number;
  realCount: number;
  excludedDemoCount: number;
  subjectNames: string[];
}

const GRADE_ORDER: Record<SchoolLevel, Grade[]> = {
  KG: ["GOLD", "SILVER", "BRONZE"],
  PRIMARY: [1, 2, 3, 4, 5],
  JHS: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  SHS: ["A1", "B2", "B3", "C4", "C5", "C6", "D7", "E8", "F9"],
};

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

function roundDelta(current: number, baseline: number): number {
  return Math.round((current - baseline) * 10) / 10;
}

function formatWeightsLabel(settings: SchoolSettings): string {
  const examType: ExamType = settings.examType ?? "TERMLY";
  if (examType === "MOCK") {
    return "Mock (0/100)";
  }
  return `${settings.classScoreMax}/${settings.examScoreMax}`;
}

function buildPeriodLabel(input: TermDatasetInput, fallback: string): string {
  if (input.label && input.label.trim()) {
    return input.label.trim();
  }
  const className = input.settings.className?.trim();
  const term = input.settings.term?.trim();
  const year = input.settings.academicYear?.trim();
  const parts = [className, term, year].filter(Boolean);
  return parts.length > 0 ? parts.join(" • ") : fallback;
}

function isSubjectScored(
  sub: { classScore: number; examScore: number },
  examType: ExamType,
): boolean {
  if (examType === "MOCK") {
    return sub.examScore > 0;
  }
  return sub.classScore > 0 || sub.examScore > 0;
}

function preparePeriod(
  input: TermDatasetInput,
  fallbackLabel: string,
  excludeDemoStudents: boolean,
): PreparedPeriod {
  const settings = input.settings;
  const examType: ExamType = settings.examType ?? "TERMLY";
  const cleanedStudents = input.students.map((student) => stripDerivedStudentFields(student));

  const demoCount = cleanedStudents.filter((s) => isDemoStudent(s)).length;
  const realCount = cleanedStudents.length - demoCount;
  const activeStudents = excludeDemoStudents
    ? cleanedStudents.filter((s) => !isDemoStudent(s))
    : cleanedStudents;
  const excludedDemoCount = cleanedStudents.length - activeStudents.length;

  const processedList = assignPositions(
    activeStudents.map((s) => processStudent(s, settings.level)),
    settings,
  );

  const { graded } = partitionGradedStudents(processedList);
  const gradedSet = new Set(graded);

  const entries: PreparedStudentEntry[] = activeStudents.map((raw, index) => {
    const processed = processedList[index];
    const hasScores = gradedSet.has(processed);
    const isPending = isStudentPending(raw, settings);
    return {
      raw,
      processed,
      hasScores,
      isPending,
    };
  });

  const completeStudents = entries.filter((e) => e.hasScores && !e.isPending).length;
  const pendingStudents = entries.filter((e) => e.hasScores && e.isPending).length;
  const ungradedStudents = entries.length - graded.length;

  const classMetrics = calculateClassMetrics(graded, settings);
  const genderAnalysis = calculateGenderAnalysis(graded, settings);
  const gradeDistribution = calculateGradeDistribution(graded, settings);

  const aggregates = graded
    .map((s) => s.aggregate)
    .filter((agg): agg is number => agg !== null);
  const meanAggregate =
    settings.level !== "KG" && aggregates.length > 0
      ? roundOne(aggregates.reduce((sum, agg) => sum + agg, 0) / aggregates.length)
      : null;

  const subjectNameSet = new Set<string>();
  for (const student of activeStudents) {
    for (const sub of student.subjects) {
      const trimmed = sub.name.trim();
      if (trimmed) subjectNameSet.add(trimmed);
    }
  }

  return {
    label: buildPeriodLabel(input, fallbackLabel),
    settings,
    examType,
    entries,
    demoCount,
    realCount,
    excludedDemoCount,
    subjectNames: Array.from(subjectNameSet),
    metrics: {
      label: buildPeriodLabel(input, fallbackLabel),
      className: settings.className?.trim() || "Class",
      academicYear: settings.academicYear,
      term: settings.term,
      level: settings.level,
      examType,
      weightsLabel: formatWeightsLabel(settings),
      totalStudents: activeStudents.length,
      gradedStudents: graded.length,
      completeStudents,
      pendingStudents,
      ungradedStudents,
      demoCount: excludeDemoStudents ? 0 : demoCount,
      averageScore: classMetrics.averageScore,
      medianScore: classMetrics.medianScore,
      highestScore: classMetrics.highestScore,
      lowestScore: classMetrics.lowestScore,
      passRate: classMetrics.passRate,
      excellenceRate: classMetrics.excellenceRate,
      meanAggregate,
      maleCount: genderAnalysis.maleCount,
      femaleCount: genderAnalysis.femaleCount,
      maleAverage: genderAnalysis.maleAverage,
      femaleAverage: genderAnalysis.femaleAverage,
      gradeDistribution,
    },
  };
}

function normalizeAdmissionNumber(value?: string): string {
  return (value ?? "").trim().toUpperCase();
}

function normalizePersonName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeDob(dob?: string): string {
  return (dob ?? "").trim();
}

function hasConflictingDob(a?: string, b?: string): boolean {
  const dobA = normalizeDob(a);
  const dobB = normalizeDob(b);
  return Boolean(dobA && dobB && dobA !== dobB);
}

function buildSortedTokensKey(normalizedName: string): string | null {
  if (!normalizedName) return null;
  const tokens = normalizedName.split(" ").filter(Boolean);
  if (tokens.length < 2) return null;
  return [...tokens].sort().join(" ");
}

function groupByKey<T>(items: T[], getKey: (item: T) => string | null): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = getKey(item);
    if (!key) continue;
    const list = map.get(key);
    if (list) {
      list.push(item);
    } else {
      map.set(key, [item]);
    }
  }
  return map;
}

function buildSubjectTotalsMap(
  entry: PreparedStudentEntry,
  examType: ExamType,
  rawToCanonical: Record<string, string>,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const sub of entry.raw.subjects) {
    if (!isSubjectScored(sub, examType)) continue;
    const trimmed = sub.name.trim();
    if (!trimmed) continue;
    const canonical = rawToCanonical[trimmed] ?? trimmed;
    const total = (sub.classScore || 0) + (sub.examScore || 0);
    const existing = totals.get(canonical);
    if (existing === undefined || total > existing) {
      totals.set(canonical, total);
    }
  }
  return totals;
}

function computeSubjectStatsByCanonical(
  period: PreparedPeriod,
  rawToCanonical: Record<string, string>,
): Map<string, { average: number; passRate: number; count: number }> {
  const scoresBySubject = new Map<string, number[]>();

  for (const entry of period.entries) {
    if (!entry.hasScores) continue;
    const perStudent = buildSubjectTotalsMap(entry, period.examType, rawToCanonical);
    for (const [canonical, total] of perStudent) {
      const list = scoresBySubject.get(canonical);
      if (list) {
        list.push(total);
      } else {
        scoresBySubject.set(canonical, [total]);
      }
    }
  }

  const stats = new Map<string, { average: number; passRate: number; count: number }>();
  for (const [subjectName, scores] of scoresBySubject) {
    const avg = scores.reduce((sum, score) => sum + score, 0) / scores.length;
    const passCount = scores.filter((score) => score >= 50).length;
    stats.set(subjectName, {
      average: roundOne(avg),
      passRate: Math.round((passCount / scores.length) * 100),
      count: scores.length,
    });
  }
  return stats;
}

function computeGradeDistributionComparison(
  baseline: PeriodMetrics,
  current: PeriodMetrics,
): GradeDistributionComparisonRow[] {
  if (baseline.level !== current.level) {
    return [];
  }

  const baseMap = new Map(baseline.gradeDistribution.map((item) => [item.grade, item]));
  const currMap = new Map(current.gradeDistribution.map((item) => [item.grade, item]));

  return GRADE_ORDER[current.level]
    .map((grade) => String(grade))
    .filter((grade) => baseMap.has(grade) || currMap.has(grade))
    .map((grade) => {
      const base = baseMap.get(grade);
      const curr = currMap.get(grade);
      const baselinePercentage = base?.percentage ?? 0;
      const currentPercentage = curr?.percentage ?? 0;
      return {
        grade,
        baselineCount: base?.count ?? 0,
        baselinePercentage,
        currentCount: curr?.count ?? 0,
        currentPercentage,
        deltaPercentage: currentPercentage - baselinePercentage,
      };
    });
}

function buildCompatibilityWarnings(
  baseline: PreparedPeriod,
  current: PreparedPeriod,
): TermComparisonWarning[] {
  const warnings: TermComparisonWarning[] = [];

  if (baseline.settings.level !== current.settings.level) {
    warnings.push({
      code: "DIFFERENT_SCHOOL_LEVEL",
      message: `School levels differ (${baseline.settings.level} vs ${current.settings.level}). Aggregate and grade-band deltas are disabled because GES scales differ.`,
    });
  }

  if (baseline.examType !== current.examType) {
    warnings.push({
      code: "DIFFERENT_EXAM_TYPE",
      message: `Exam types differ (${baseline.examType} vs ${current.examType}). Interpret score shifts alongside the 0/100 mock weighting difference.`,
    });
  } else if (
    baseline.examType === "TERMLY" &&
    (baseline.settings.classScoreMax !== current.settings.classScoreMax ||
      baseline.settings.examScoreMax !== current.settings.examScoreMax)
  ) {
    warnings.push({
      code: "DIFFERENT_WEIGHTS",
      message: `Class/Exam weight splits differ (${baseline.metrics.weightsLabel} vs ${current.metrics.weightsLabel}). Totals remain on a 0–100 scale.`,
    });
  }

  if (
    baseline.metrics.className.toLowerCase() === current.metrics.className.toLowerCase() &&
    baseline.settings.academicYear.trim() === current.settings.academicYear.trim() &&
    baseline.settings.term === current.settings.term &&
    baseline.settings.level === current.settings.level &&
    baseline.examType === current.examType &&
    baseline.metrics.totalStudents === current.metrics.totalStudents &&
    baseline.metrics.averageScore === current.metrics.averageScore
  ) {
    warnings.push({
      code: "IDENTICAL_PERIOD_METADATA",
      message:
        "Baseline and current datasets have identical class, term, year, headcount, and class average. Check that you selected an earlier backup.",
    });
  }

  return warnings;
}

function toUnmatchedItem(entry: PreparedStudentEntry): UnmatchedStudentItem {
  return {
    id: entry.raw.id,
    name: entry.raw.name,
    gender: entry.raw.gender,
    admissionNumber: entry.raw.admissionNumber,
    dateOfBirth: entry.raw.dateOfBirth,
    averageScore: entry.hasScores ? entry.processed.averageScore : null,
    isPending: entry.isPending,
    hasScores: entry.hasScores,
  };
}

/**
 * Compares a baseline `.repota`/JSON class dataset against the active class dataset strictly
 * in-memory without mutating either input.
 *
 * Supports both aggregate (year-over-year) comparison and deterministic longitudinal cohort
 * matching (`manual` -> `id` -> `admissionNumber` -> normalized `name + gender` -> unique
 * token-sorted reversed names, with `dateOfBirth` homonym disambiguation).
 */
export function compareTermDatasets(
  baselineInput: TermDatasetInput,
  currentInput: TermDatasetInput,
  options: CompareTermOptions = {},
): TermComparisonResult {
  const excludeDemoStudents = options.excludeDemoStudents ?? false;
  const includePendingStudents = options.includePendingStudents ?? false;
  const baseline = preparePeriod(baselineInput, "Baseline Period", excludeDemoStudents);
  const current = preparePeriod(currentInput, "Current Period", excludeDemoStudents);

  const totalDemo = baseline.demoCount + current.demoCount;
  const totalReal = baseline.realCount + current.realCount;
  const hasMixedDemoAndReal = totalDemo > 0 && totalReal > 0;
  const excludedDemoCount = baseline.excludedDemoCount + current.excludedDemoCount;

  const supportsAggregateDelta =
    baseline.settings.level === current.settings.level && current.settings.level !== "KG";

  const warnings = buildCompatibilityWarnings(baseline, current);

  const hasComparableMetrics =
    baseline.metrics.gradedStudents > 0 && current.metrics.gradedStudents > 0;

  const hasBaselineGender = (count: number) => count > 0;
  const kpiDeltas: KpiDeltas = {
    hasComparableMetrics,
    averageScore: hasComparableMetrics
      ? roundDelta(current.metrics.averageScore, baseline.metrics.averageScore)
      : null,
    medianScore: hasComparableMetrics
      ? roundDelta(current.metrics.medianScore, baseline.metrics.medianScore)
      : null,
    passRate: hasComparableMetrics
      ? current.metrics.passRate - baseline.metrics.passRate
      : null,
    excellenceRate: hasComparableMetrics
      ? current.metrics.excellenceRate - baseline.metrics.excellenceRate
      : null,
    meanAggregate:
      hasComparableMetrics &&
      supportsAggregateDelta &&
      baseline.metrics.meanAggregate !== null &&
      current.metrics.meanAggregate !== null
        ? roundDelta(current.metrics.meanAggregate, baseline.metrics.meanAggregate)
        : null,
    maleAverage:
      hasComparableMetrics &&
      hasBaselineGender(baseline.metrics.maleCount) &&
      hasBaselineGender(current.metrics.maleCount)
        ? roundDelta(current.metrics.maleAverage, baseline.metrics.maleAverage)
        : null,
    femaleAverage:
      hasComparableMetrics &&
      hasBaselineGender(baseline.metrics.femaleCount) &&
      hasBaselineGender(current.metrics.femaleCount)
        ? roundDelta(current.metrics.femaleAverage, baseline.metrics.femaleAverage)
        : null,
  };

  const subjectAlignment = buildSubjectAlignmentPreview(
    [
      {
        streamId: "baseline",
        streamName: baseline.label,
        subjects: baseline.subjectNames,
      },
      {
        streamId: "current",
        streamName: current.label,
        subjects: current.subjectNames,
      },
    ],
    current.settings.level,
    options.subjectOverrides ?? {},
  );

  const baselineSubjectStats = computeSubjectStatsByCanonical(
    baseline,
    subjectAlignment.rawToCanonical,
  );
  const currentSubjectStats = computeSubjectStatsByCanonical(
    current,
    subjectAlignment.rawToCanonical,
  );

  const canonicalSubjects = new Set<string>(subjectAlignment.canonicalOrder);
  for (const key of baselineSubjectStats.keys()) canonicalSubjects.add(key);
  for (const key of currentSubjectStats.keys()) canonicalSubjects.add(key);

  const subjectComparisons: SubjectComparisonRow[] = Array.from(canonicalSubjects)
    .map((subjectName): SubjectComparisonRow | null => {
      const baseStat = baselineSubjectStats.get(subjectName);
      const currStat = currentSubjectStats.get(subjectName);
      if (!baseStat && !currStat) return null;

      if (baseStat && currStat) {
        return {
          subjectName,
          presence: "both",
          baselineAverage: baseStat.average,
          currentAverage: currStat.average,
          deltaAverage: roundDelta(currStat.average, baseStat.average),
          baselinePassRate: baseStat.passRate,
          currentPassRate: currStat.passRate,
          deltaPassRate: currStat.passRate - baseStat.passRate,
          baselineStudentCount: baseStat.count,
          currentStudentCount: currStat.count,
        };
      }

      if (currStat) {
        return {
          subjectName,
          presence: "current_only",
          baselineAverage: null,
          currentAverage: currStat.average,
          deltaAverage: null,
          baselinePassRate: null,
          currentPassRate: currStat.passRate,
          deltaPassRate: null,
          baselineStudentCount: 0,
          currentStudentCount: currStat.count,
        };
      }

      return {
        subjectName,
        presence: "baseline_only",
        baselineAverage: baseStat!.average,
        currentAverage: null,
        deltaAverage: null,
        baselinePassRate: baseStat!.passRate,
        currentPassRate: null,
        deltaPassRate: null,
        baselineStudentCount: baseStat!.count,
        currentStudentCount: 0,
      };
    })
    .filter((row): row is SubjectComparisonRow => row !== null)
    .sort((a, b) => {
      const presenceRank = { both: 0, current_only: 1, baseline_only: 2 };
      if (presenceRank[a.presence] !== presenceRank[b.presence]) {
        return presenceRank[a.presence] - presenceRank[b.presence];
      }
      if (a.deltaAverage !== null && b.deltaAverage !== null && a.deltaAverage !== b.deltaAverage) {
        return b.deltaAverage - a.deltaAverage;
      }
      return a.subjectName.localeCompare(b.subjectName);
    });

  const gradeDistributionComparison = computeGradeDistributionComparison(
    baseline.metrics,
    current.metrics,
  );

  if (options.mode === "aggregate") {
    return {
      effectiveMode: "aggregate",
      suggestedMode: "aggregate",
      supportsAggregateDelta,
      warnings,
      hasMixedDemoAndReal,
      excludedDemoCount,
      baseline: baseline.metrics,
      current: current.metrics,
      kpiDeltas,
      subjectAlignment,
      subjectComparisons,
      gradeDistributionComparison,
      matchedStudents: [],
      mostImproved: [],
      decliningStudents: [],
      unmatchedCurrent: [],
      unmatchedBaseline: [],
      cohortSummary: null,
    };
  }

  // Deterministic 1-to-1 longitudinal student matching
  const matchedBaselineIds = new Set<string>();
  const matchedCurrentIds = new Set<string>();
  const pairs: Array<{
    baseline: PreparedStudentEntry;
    current: PreparedStudentEntry;
    method: StudentMatchMethod;
  }> = [];

  const remainingBaseline = () =>
    baseline.entries.filter((entry) => !matchedBaselineIds.has(entry.raw.id));
  const remainingCurrent = () =>
    current.entries.filter((entry) => !matchedCurrentIds.has(entry.raw.id));

  const recordPair = (
    baseEntry: PreparedStudentEntry,
    currEntry: PreparedStudentEntry,
    method: StudentMatchMethod,
  ) => {
    if (matchedBaselineIds.has(baseEntry.raw.id) || matchedCurrentIds.has(currEntry.raw.id)) {
      return;
    }
    matchedBaselineIds.add(baseEntry.raw.id);
    matchedCurrentIds.add(currEntry.raw.id);
    pairs.push({ baseline: baseEntry, current: currEntry, method });
  };

  // Pass 0: Manual pairs
  const baseById = new Map(baseline.entries.map((entry) => [entry.raw.id, entry]));
  const currById = new Map(current.entries.map((entry) => [entry.raw.id, entry]));
  let manualMatchedCount = 0;
  for (const pair of options.manualPairs ?? []) {
    const baseEntry = baseById.get(pair.baselineStudentId);
    const currEntry = currById.get(pair.currentStudentId);
    if (
      baseEntry &&
      currEntry &&
      !matchedBaselineIds.has(baseEntry.raw.id) &&
      !matchedCurrentIds.has(currEntry.raw.id)
    ) {
      recordPair(baseEntry, currEntry, "manual");
      manualMatchedCount += 1;
    }
  }

  // Pass 1: Exact student.id (unique on both sides)
  {
    const baseGroups = groupByKey(remainingBaseline(), (e) => e.raw.id.trim() || null);
    const currGroups = groupByKey(remainingCurrent(), (e) => e.raw.id.trim() || null);
    for (const [idKey, baseList] of baseGroups) {
      const currList = currGroups.get(idKey);
      if (baseList.length === 1 && currList?.length === 1) {
        recordPair(baseList[0], currList[0], "id");
      }
    }
  }

  // Pass 2: Normalized admissionNumber (unique on both sides)
  {
    const baseGroups = groupByKey(
      remainingBaseline(),
      (e) => normalizeAdmissionNumber(e.raw.admissionNumber) || null,
    );
    const currGroups = groupByKey(
      remainingCurrent(),
      (e) => normalizeAdmissionNumber(e.raw.admissionNumber) || null,
    );
    for (const [admKey, baseList] of baseGroups) {
      const currList = currGroups.get(admKey);
      if (baseList.length === 1 && currList?.length === 1) {
        recordPair(baseList[0], currList[0], "admission_number");
      }
    }
  }

  // Pass 3: Normalized name + gender (with DOB homonym disambiguation & conflict guard)
  {
    const keyFn = (e: PreparedStudentEntry) => {
      const norm = normalizePersonName(e.raw.name);
      return norm ? `${norm}|${e.raw.gender}` : null;
    };
    const baseGroups = groupByKey(remainingBaseline(), keyFn);
    const currGroups = groupByKey(remainingCurrent(), keyFn);

    for (const [nameKey, baseList] of baseGroups) {
      const currList = currGroups.get(nameKey);
      if (!currList) continue;

      if (baseList.length === 1 && currList.length === 1) {
        if (!hasConflictingDob(baseList[0].raw.dateOfBirth, currList[0].raw.dateOfBirth)) {
          recordPair(baseList[0], currList[0], "name_gender");
        }
        continue;
      }

      // Homonyms present: disambiguate strictly by unique non-empty dateOfBirth
      const baseDobGroups = groupByKey(baseList, (e) => normalizeDob(e.raw.dateOfBirth) || null);
      const currDobGroups = groupByKey(currList, (e) => normalizeDob(e.raw.dateOfBirth) || null);
      for (const [dobKey, baseDobList] of baseDobGroups) {
        const currDobList = currDobGroups.get(dobKey);
        if (baseDobList.length === 1 && currDobList?.length === 1) {
          recordPair(baseDobList[0], currDobList[0], "name_gender_dob");
        }
      }
    }
  }

  // Pass 4: Unique token-sorted reversed names + gender (e.g. "Kwame Mensah" <-> "Mensah Kwame")
  {
    const keyFn = (e: PreparedStudentEntry) => {
      const tokenKey = buildSortedTokensKey(normalizePersonName(e.raw.name));
      return tokenKey ? `${tokenKey}|${e.raw.gender}` : null;
    };
    const baseGroups = groupByKey(remainingBaseline(), keyFn);
    const currGroups = groupByKey(remainingCurrent(), keyFn);

    for (const [tokenGenderKey, baseList] of baseGroups) {
      const currList = currGroups.get(tokenGenderKey);
      if (!currList) continue;

      if (baseList.length === 1 && currList.length === 1) {
        if (!hasConflictingDob(baseList[0].raw.dateOfBirth, currList[0].raw.dateOfBirth)) {
          recordPair(baseList[0], currList[0], "name_tokens_gender");
        }
        continue;
      }

      const baseDobGroups = groupByKey(baseList, (e) => normalizeDob(e.raw.dateOfBirth) || null);
      const currDobGroups = groupByKey(currList, (e) => normalizeDob(e.raw.dateOfBirth) || null);
      for (const [dobKey, baseDobList] of baseDobGroups) {
        const currDobList = currDobGroups.get(dobKey);
        if (baseDobList.length === 1 && currDobList?.length === 1) {
          recordPair(baseDobList[0], currDobList[0], "name_tokens_gender_dob");
        }
      }
    }
  }

  const matchedStudents: MatchedStudentComparison[] = pairs.map(
    ({ baseline: baseEntry, current: currEntry, method }) => {
      const bothHaveScores = baseEntry.hasScores && currEntry.hasScores;
      const isPendingPair = bothHaveScores && (baseEntry.isPending || currEntry.isPending);

      let sharedSubjects: string[] = [];
      let baseSubs = new Map<string, number>();
      let currSubs = new Map<string, number>();

      if (bothHaveScores) {
        baseSubs = buildSubjectTotalsMap(
          baseEntry,
          baseline.examType,
          subjectAlignment.rawToCanonical,
        );
        currSubs = buildSubjectTotalsMap(
          currEntry,
          current.examType,
          subjectAlignment.rawToCanonical,
        );
        sharedSubjects = Array.from(currSubs.keys())
          .filter((subName) => baseSubs.has(subName))
          .sort((a, b) => a.localeCompare(b));
      }

      const comparedOnSharedSubjects = Boolean(
        isPendingPair && includePendingStudents && sharedSubjects.length > 0,
      );

      const comparisonStatus: MatchedStudentComparison["comparisonStatus"] = !bothHaveScores
        ? "ungraded"
        : !isPendingPair || comparedOnSharedSubjects
          ? "comparable"
          : "pending";

      const averageOverSubjects = (map: Map<string, number>, subjects: string[]) =>
        roundOne(subjects.reduce((sum, name) => sum + map.get(name)!, 0) / subjects.length);

      const baselineAverage = comparedOnSharedSubjects
        ? averageOverSubjects(baseSubs, sharedSubjects)
        : baseEntry.hasScores
          ? baseEntry.processed.averageScore
          : null;
      const currentAverage = comparedOnSharedSubjects
        ? averageOverSubjects(currSubs, sharedSubjects)
        : currEntry.hasScores
          ? currEntry.processed.averageScore
          : null;
      const deltaAverage =
        comparisonStatus === "comparable" &&
        baselineAverage !== null &&
        currentAverage !== null
          ? roundDelta(currentAverage, baselineAverage)
          : null;

      const baselineAggregate =
        supportsAggregateDelta && baseEntry.hasScores ? baseEntry.processed.aggregate : null;
      const currentAggregate =
        supportsAggregateDelta && currEntry.hasScores ? currEntry.processed.aggregate : null;
      const deltaAggregate =
        comparisonStatus === "comparable" &&
        !isPendingPair &&
        supportsAggregateDelta &&
        baselineAggregate !== null &&
        currentAggregate !== null
          ? currentAggregate - baselineAggregate
          : null;

      let biggestSubjectGain: { subjectName: string; delta: number } | null = null;
      let biggestSubjectDrop: { subjectName: string; delta: number } | null = null;

      if (comparisonStatus === "comparable") {
        for (const subjectName of sharedSubjects) {
          const delta = roundDelta(currSubs.get(subjectName)!, baseSubs.get(subjectName)!);
          if (delta > 0 && (!biggestSubjectGain || delta > biggestSubjectGain.delta)) {
            biggestSubjectGain = { subjectName, delta };
          }
          if (delta < 0 && (!biggestSubjectDrop || delta < biggestSubjectDrop.delta)) {
            biggestSubjectDrop = { subjectName, delta };
          }
        }
      }

      const riskReasons: string[] = [];
      if (comparisonStatus === "comparable" && currentAverage !== null && deltaAverage !== null) {
        if (currentAverage < 50 && baselineAverage !== null && baselineAverage >= 50) {
          riskReasons.push("Fell below pass (<50%)");
        } else if (currentAverage < 50) {
          riskReasons.push("Below pass (<50%)");
        }

        if (deltaAverage <= -10) {
          riskReasons.push("Sharp drop (≤ -10%)");
        } else if (deltaAverage <= -5) {
          riskReasons.push("Notable drop (≤ -5%)");
        } else if (deltaAverage < 0) {
          riskReasons.push("Declined");
        }
      }

      return {
        pairKey: `${baseEntry.raw.id}::${currEntry.raw.id}`,
        baselineStudentId: baseEntry.raw.id,
        currentStudentId: currEntry.raw.id,
        name: currEntry.raw.name,
        baselineName: baseEntry.raw.name,
        gender: currEntry.raw.gender,
        admissionNumber: currEntry.raw.admissionNumber || baseEntry.raw.admissionNumber,
        matchMethod: method,
        comparisonStatus,
        isPendingPair,
        comparedOnSharedSubjects,
        baselineAverage,
        currentAverage,
        deltaAverage,
        baselineAggregate,
        currentAggregate,
        deltaAggregate,
        baselinePosition: baseEntry.processed.classPosition,
        currentPosition: currEntry.processed.classPosition,
        biggestSubjectGain,
        biggestSubjectDrop,
        riskReasons,
      };
    },
  );

  const comparableStudents = matchedStudents.filter(
    (item) => item.comparisonStatus === "comparable" && item.deltaAverage !== null,
  );

  const mostImproved = comparableStudents
    .filter((item) => item.deltaAverage! > 0)
    .sort(
      (a, b) =>
        b.deltaAverage! - a.deltaAverage! ||
        (b.currentAverage ?? 0) - (a.currentAverage ?? 0) ||
        a.name.localeCompare(b.name),
    );

  const decliningStudents = comparableStudents
    .filter((item) => item.deltaAverage! < 0 || (item.currentAverage !== null && item.currentAverage < 50))
    .sort(
      (a, b) =>
        a.deltaAverage! - b.deltaAverage! ||
        (a.currentAverage ?? 0) - (b.currentAverage ?? 0) ||
        a.name.localeCompare(b.name),
    );

  const unmatchedCurrent = remainingCurrent().map(toUnmatchedItem);
  const unmatchedBaseline = remainingBaseline().map(toUnmatchedItem);

  const minCount = Math.min(baseline.entries.length, current.entries.length);
  const overlapRatio = minCount > 0 ? matchedStudents.length / minCount : 0;
  const hasStrongIdOverlap = matchedStudents.some(
    (item) => item.matchMethod === "id" || item.matchMethod === "admission_number",
  );
  const suggestedMode: ResolvedComparisonMode =
    manualMatchedCount > 0 ||
    (matchedStudents.length > 0 && (overlapRatio >= 0.25 || hasStrongIdOverlap))
      ? "longitudinal"
      : "aggregate";

  const effectiveMode: ResolvedComparisonMode =
    options.mode === "longitudinal" ? "longitudinal" : suggestedMode;

  const comparableCount = comparableStudents.length;
  const pendingMatchedCount = matchedStudents.filter((item) => item.isPendingPair).length;
  const excludedPendingCount = matchedStudents.filter(
    (item) => item.comparisonStatus === "pending",
  ).length;
  const excludedUngradedCount = matchedStudents.filter(
    (item) => item.comparisonStatus === "ungraded",
  ).length;

  const improvedCount = comparableStudents.filter((item) => item.deltaAverage! > 0).length;
  const declinedCount = comparableStudents.filter((item) => item.deltaAverage! < 0).length;
  const unchangedCount = comparableStudents.filter((item) => item.deltaAverage === 0).length;

  const cohortBaselineAverage =
    comparableCount > 0
      ? roundOne(
          comparableStudents.reduce((sum, item) => sum + (item.baselineAverage ?? 0), 0) /
            comparableCount,
        )
      : null;
  const cohortCurrentAverage =
    comparableCount > 0
      ? roundOne(
          comparableStudents.reduce((sum, item) => sum + (item.currentAverage ?? 0), 0) /
            comparableCount,
        )
      : null;
  const cohortDeltaAverage =
    cohortBaselineAverage !== null && cohortCurrentAverage !== null
      ? roundDelta(cohortCurrentAverage, cohortBaselineAverage)
      : null;

  const matchBreakdown = {
    manual: matchedStudents.filter((m) => m.matchMethod === "manual").length,
    id: matchedStudents.filter((m) => m.matchMethod === "id").length,
    admission_number: matchedStudents.filter((m) => m.matchMethod === "admission_number").length,
    name_gender: matchedStudents.filter(
      (m) => m.matchMethod === "name_gender" || m.matchMethod === "name_gender_dob",
    ).length,
    name_tokens: matchedStudents.filter(
      (m) => m.matchMethod === "name_tokens_gender" || m.matchMethod === "name_tokens_gender_dob",
    ).length,
  };

  const cohortSummary: CohortSummary = {
    matchedTotal: matchedStudents.length,
    comparableCount,
    pendingMatchedCount,
    excludedPendingCount,
    excludedUngradedCount,
    improvedCount,
    declinedCount,
    unchangedCount,
    cohortBaselineAverage,
    cohortCurrentAverage,
    cohortDeltaAverage,
    matchBreakdown,
  };

  return {
    effectiveMode,
    suggestedMode,
    supportsAggregateDelta,
    warnings,
    hasMixedDemoAndReal,
    excludedDemoCount,
    baseline: baseline.metrics,
    current: current.metrics,
    kpiDeltas,
    subjectAlignment,
    subjectComparisons,
    gradeDistributionComparison,
    matchedStudents,
    mostImproved,
    decliningStudents,
    unmatchedCurrent,
    unmatchedBaseline,
    cohortSummary,
  };
}

export function formatMatchMethodLabel(method: StudentMatchMethod): string {
  switch (method) {
    case "manual":
      return "Manual";
    case "id":
      return "Student ID";
    case "admission_number":
      return "Admission No";
    case "name_gender":
      return "Name + Gender";
    case "name_gender_dob":
      return "Name + Gender + DOB";
    case "name_tokens_gender":
      return "Reversed Name + Gender";
    case "name_tokens_gender_dob":
      return "Reversed Name + Gender + DOB";
  }
}

/**
 * Builds a sectioned CSV report summarizing period KPIs, aligned subject deltas, and
 * (in longitudinal mode) matched/unmatched student trajectories. All headers and cells are
 * escaped via `escapeCsvCell` so spreadsheet formula prefixes on text cells are neutralized
 * while numeric negative deltas remain unescaped numbers.
 */
export function buildTermComparisonCSVContent(
  result: TermComparisonResult,
  options: { mode?: ResolvedComparisonMode } = {},
): string {
  const mode = options.mode ?? result.effectiveMode;
  const lines: string[] = [];

  const pushRow = (cells: Array<string | number | null | undefined>) => {
    lines.push(cells.map((cell) => escapeCsvCell(cell)).join(","));
  };

  // Section 1: Summary Metrics
  pushRow(["Summary Metrics", result.baseline.label, result.current.label, "Change"]);
  pushRow([
    "Total Students",
    result.baseline.totalStudents,
    result.current.totalStudents,
    result.current.totalStudents - result.baseline.totalStudents,
  ]);
  pushRow([
    "Graded Students",
    result.baseline.gradedStudents,
    result.current.gradedStudents,
    result.current.gradedStudents - result.baseline.gradedStudents,
  ]);
  pushRow([
    "Class Average (%)",
    result.baseline.gradedStudents > 0 ? result.baseline.averageScore : "",
    result.current.gradedStudents > 0 ? result.current.averageScore : "",
    result.kpiDeltas.averageScore ?? "",
  ]);
  pushRow([
    "Median Score (%)",
    result.baseline.gradedStudents > 0 ? result.baseline.medianScore : "",
    result.current.gradedStudents > 0 ? result.current.medianScore : "",
    result.kpiDeltas.medianScore ?? "",
  ]);
  pushRow([
    "Pass Rate (%)",
    result.baseline.gradedStudents > 0 ? result.baseline.passRate : "",
    result.current.gradedStudents > 0 ? result.current.passRate : "",
    result.kpiDeltas.passRate ?? "",
  ]);
  pushRow([
    "Excellence Rate (%)",
    result.baseline.gradedStudents > 0 ? result.baseline.excellenceRate : "",
    result.current.gradedStudents > 0 ? result.current.excellenceRate : "",
    result.kpiDeltas.excellenceRate ?? "",
  ]);
  if (result.supportsAggregateDelta) {
    pushRow([
      "Mean Aggregate (lower is better)",
      result.baseline.meanAggregate ?? "",
      result.current.meanAggregate ?? "",
      result.kpiDeltas.meanAggregate ?? "",
    ]);
  }

  // Section 2: Subject Performance Comparison
  if (result.subjectComparisons.length > 0) {
    lines.push("");
    pushRow([
      "Subject Performance",
      "Presence",
      "Baseline Avg (%)",
      "Current Avg (%)",
      "Delta Avg (%)",
      "Baseline Pass (%)",
      "Current Pass (%)",
      "Delta Pass (pts)",
      "Baseline Count",
      "Current Count",
    ]);

    for (const row of result.subjectComparisons) {
      const presenceLabel =
        row.presence === "both"
          ? "Both"
          : row.presence === "current_only"
            ? "New (Current only)"
            : "Baseline only";
      pushRow([
        row.subjectName,
        presenceLabel,
        row.baselineAverage ?? "",
        row.currentAverage ?? "",
        row.deltaAverage ?? "",
        row.baselinePassRate ?? "",
        row.currentPassRate ?? "",
        row.deltaPassRate ?? "",
        row.baselineStudentCount,
        row.currentStudentCount,
      ]);
    }
  }

  // Section 3: Student Longitudinal Comparison
  const hasLongitudinalRows =
    result.matchedStudents.length > 0 ||
    result.unmatchedCurrent.length > 0 ||
    result.unmatchedBaseline.length > 0;

  if (mode === "longitudinal" && hasLongitudinalRows) {
    lines.push("");
    pushRow([
      "Student Longitudinal Comparison",
      "Gender",
      "Status",
      "Match Method",
      "Baseline Avg (%)",
      "Current Avg (%)",
      "Delta Avg (%)",
      "Baseline Aggregate",
      "Current Aggregate",
      "Delta Aggregate",
      "Baseline Pos",
      "Current Pos",
      "Risk Flags",
    ]);

    for (const student of result.matchedStudents) {
      const statusLabel =
        student.comparisonStatus === "comparable"
          ? student.comparedOnSharedSubjects
            ? "Matched (Pending - Shared Subjects)"
            : "Matched"
          : student.comparisonStatus === "pending"
            ? "Matched (Pending)"
            : "Matched (Ungraded)";
      pushRow([
        student.name,
        student.gender,
        statusLabel,
        formatMatchMethodLabel(student.matchMethod),
        student.baselineAverage ?? "",
        student.currentAverage ?? "",
        student.deltaAverage ?? "",
        student.baselineAggregate ?? "",
        student.currentAggregate ?? "",
        student.deltaAggregate ?? "",
        student.baselinePosition,
        student.currentPosition,
        student.riskReasons.join("; "),
      ]);
    }

    for (const student of result.unmatchedCurrent) {
      pushRow([
        student.name,
        student.gender,
        "New (Current only)",
        "",
        "",
        student.averageScore ?? "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ]);
    }

    for (const student of result.unmatchedBaseline) {
      pushRow([
        student.name,
        student.gender,
        "Left (Baseline only)",
        "",
        student.averageScore ?? "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ]);
    }
  }

  return lines.join("\n");
}

/**
 * Exports a cross-term comparison CSV report and triggers a browser download.
 *
 * @throws {Error} When `fileName` is blank.
 */
export function exportTermComparisonCSV(
  result: TermComparisonResult,
  fileName: string,
  options: { mode?: ResolvedComparisonMode } = {},
): boolean {
  if (!fileName || fileName.trim() === "") {
    throw new Error("Invalid filename");
  }
  const csvContent = buildTermComparisonCSVContent(result, options);
  downloadCsvFile(csvContent, fileName);
  return true;
}
