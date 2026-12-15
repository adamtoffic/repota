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

export interface PreparedStudentEntry {
  raw: StudentRecord;
  processed: ProcessedStudent;
  hasScores: boolean;
  isPending: boolean;
}

export interface PreparedPeriod {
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

export const GRADE_ORDER: Record<SchoolLevel, Grade[]> = {
  KG: ["GOLD", "SILVER", "BRONZE"],
  PRIMARY: [1, 2, 3, 4, 5],
  JHS: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  SHS: ["A1", "B2", "B3", "C4", "C5", "C6", "D7", "E8", "F9"],
};

export function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

export function roundDelta(current: number, baseline: number): number {
  return Math.round((current - baseline) * 10) / 10;
}

export function formatWeightsLabel(settings: SchoolSettings): string {
  const examType: ExamType = settings.examType ?? "TERMLY";
  if (examType === "MOCK") {
    return "Mock (0/100)";
  }
  return `${settings.classScoreMax}/${settings.examScoreMax}`;
}

export function buildPeriodLabel(input: TermDatasetInput, fallback: string): string {
  if (input.label && input.label.trim()) {
    return input.label.trim();
  }
  const className = input.settings.className?.trim();
  const term = input.settings.term?.trim();
  const year = input.settings.academicYear?.trim();
  const parts = [className, term, year].filter(Boolean);
  return parts.length > 0 ? parts.join(" • ") : fallback;
}

export function isSubjectScored(
  sub: { classScore: number; examScore: number },
  examType: ExamType,
): boolean {
  if (examType === "MOCK") {
    return sub.examScore > 0;
  }
  return sub.classScore > 0 || sub.examScore > 0;
}

/**
 * Normalizes and grades a single period's `StudentRecord[]` strictly in-memory,
 * stripping derived runtime fields and separating graded, pending, and ungraded records.
 */
export function preparePeriod(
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

export function normalizeAdmissionNumber(value?: string): string {
  return (value ?? "").trim().toUpperCase();
}

export function normalizePersonName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeDob(dob?: string): string {
  return (dob ?? "").trim();
}

export function hasConflictingDob(a?: string, b?: string): boolean {
  const dobA = normalizeDob(a);
  const dobB = normalizeDob(b);
  return Boolean(dobA && dobB && dobA !== dobB);
}

export function buildSortedTokensKey(normalizedName: string): string | null {
  if (!normalizedName) return null;
  const tokens = normalizedName.split(" ").filter(Boolean);
  if (tokens.length < 2) return null;
  return [...tokens].sort().join(" ");
}

export function groupByKey<T>(items: T[], getKey: (item: T) => string | null): Map<string, T[]> {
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

/**
 * Maps each scored subject to its canonical total (`classScore + examScore`).
 * Expects `examScore` to already be stored weighted on `0..SchoolSettings.examScoreMax`.
 */
export function buildSubjectTotalsMap(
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

export function computeSubjectStatsByCanonical(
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

export function toUnmatchedItem(entry: PreparedStudentEntry): UnmatchedStudentItem {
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
