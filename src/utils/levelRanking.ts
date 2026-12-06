import type {
  ClassWorkspaceMeta,
  ExamType,
  LevelGroup,
  ProcessedSubject,
  SchoolLevel,
  SchoolSettings,
  StudentRecord,
  ProcessedStudent,
} from "../types";
import { assignPositions, calculateAggregateDetails, processStudent } from "./gradeCalculator";
import { isDemoStudent } from "./reportAnalytics";
import { getScoredSubjectCounts, getSubjectScoreStatus, isStudentPending } from "./studentValidation";
import {
  buildSubjectAlignmentPreview,
  parseClassLevelHint,
  suggestCombinedGroupLabel,
  type SubjectAlignmentResult,
} from "./classLevelNormalizer";

export interface CombineStreamInput {
  streamId: string;
  streamName: string;
  students: StudentRecord[];
  settings: SchoolSettings;
  source: "workspace" | "file";
  fileName?: string;
  /** Optional content hash used by Tier-1 duplicate detection to spot identical files dropped twice. */
  fileFingerprint?: string;
  included?: boolean;
}

export type CombinedRankCriterion = "average" | "aggregate";

export interface CombineOptions {
  rankBy?: CombinedRankCriterion;
  /** Must be `true` to unlock ranking when soft mismatches (term, year, grading weights) exist. */
  proceedWithWarnings?: boolean;
  subjectOverrides?: Record<string, string>;
  /** Explicit user exclusions keyed by `CombinedStudentRecord.entryKey`. */
  excludedEntryKeys?: Record<string, boolean>;
  excludeDemoStudents?: boolean;
  /** Automatically excludes `demo-` students when real and demo students are mixed in the same pool. */
  autoExcludeDemoWhenMixed?: boolean;
}

export interface CombineIssue {
  code:
    | "MIXED_SCHOOL_LEVEL"
    | "MIXED_EXAM_TYPE"
    | "MIXED_ACADEMIC_YEAR"
    | "MIXED_TERM"
    | "MIXED_WEIGHTS";
  severity: "block" | "warning";
  message: string;
  affectedStreams: string[];
}

export interface DuplicateEntryCandidate {
  entryKey: string;
  studentId: string;
  name: string;
  gender?: "Male" | "Female";
  streamId: string;
  streamName: string;
  averageScore: number;
  totalScore: number;
  scoredSubjectsCount: number;
  totalSubjectsCount: number;
  isPending: boolean;
  defaultExcluded: boolean;
  isExcluded: boolean;
}

export interface DuplicateGroup {
  groupId: string;
  tier: "exact" | "possible";
  reason: string;
  entries: DuplicateEntryCandidate[];
}

export interface CombinedStudentRecord extends ProcessedStudent {
  entryKey: string;
  sourceStreamId: string;
  sourceStreamName: string;
  isPending: boolean;
  isDemo: boolean;
  /** Sum of `totalScore` across the 6 subjects used for `aggregate` (CSSPS tie-breaker). */
  aggregateRawTotal: number | null;
  levelPosition: string;
  levelRankNumber: number | null;
}

export interface CombinedStreamSummary {
  streamId: string;
  streamName: string;
  totalStudents: number;
  gradedStudents: number;
  pendingStudents: number;
  averageScore: number;
  highestScore: number;
  lowestScore: number;
  passRate: number;
  excellenceRate: number;
  meanAggregate: number | null;
  maleCount: number;
  femaleCount: number;
  academicYear: string;
  term: string;
  weightsLabel: string;
}

export interface CombinedPoolStats {
  totalStudents: number;
  gradedStudents: number;
  pendingStudents: number;
  averageScore: number;
  medianScore: number;
  highestScore: number;
  lowestScore: number;
  passRate: number;
  excellenceRate: number;
  meanAggregate: number | null;
}

export interface CombinedLevelResult {
  includedStreamCount: number;
  schoolLevel: SchoolLevel | null;
  examType: ExamType | null;
  effectiveRankBy: CombinedRankCriterion;
  supportsAggregateRanking: boolean;
  suggestedGroupLabel: string;
  hardBlocks: CombineIssue[];
  warnings: CombineIssue[];
  requiresConfirmation: boolean;
  isBlocked: boolean;
  subjectAlignment: SubjectAlignmentResult;
  subjectColumns: string[];
  duplicates: DuplicateGroup[];
  demoCount: number;
  realCount: number;
  hasMixedDemoAndReal: boolean;
  autoExcludedDemoCount: number;
  excludedCount: number;
  rankedStudents: CombinedStudentRecord[];
  topPerformers: CombinedStudentRecord[];
  streamSummaries: CombinedStreamSummary[];
  overallStats: CombinedPoolStats;
}

interface InternalEntry {
  student: CombinedStudentRecord;
  fileFingerprint?: string;
  scoredSubjectsCount: number;
  totalSubjectsCount: number;
  extrasScore: number;
  orderIndex: number;
}

function getOrdinalSuffix(i: number): string {
  const j = i % 10;
  const k = i % 100;
  if (j === 1 && k !== 11) return `${i}st`;
  if (j === 2 && k !== 12) return `${i}nd`;
  if (j === 3 && k !== 13) return `${i}rd`;
  return `${i}th`;
}

function normalizeTextSegment(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeDuplicateName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isEligibleForCombinedRank(student: CombinedStudentRecord): boolean {
  return !student.isPending && student.subjects.length > 0 && student.totalScore > 0;
}

function compareRankKeys(
  a: CombinedStudentRecord,
  b: CombinedStudentRecord,
  rankBy: CombinedRankCriterion,
): number {
  if (rankBy === "aggregate") {
    const aHasAgg = a.aggregate !== null;
    const bHasAgg = b.aggregate !== null;
    if (aHasAgg !== bHasAgg) return aHasAgg ? -1 : 1;
    if (a.aggregate !== null && b.aggregate !== null) {
      if (a.aggregate !== b.aggregate) {
        return a.aggregate - b.aggregate;
      }
      if (a.aggregateRawTotal !== null && b.aggregateRawTotal !== null) {
        if (a.aggregateRawTotal !== b.aggregateRawTotal) {
          return b.aggregateRawTotal - a.aggregateRawTotal;
        }
      }
    }
  }
  return b.averageScore - a.averageScore;
}

/**
 * Assigns combined `levelPosition` and numeric `levelRankNumber` across pooled students using
 * standard competition tie-breaking (`1st`, `1st`, `3rd`) without mutating input.
 *
 * Aggregate-first ranking is only honored for `JHS` and `SHS`; `KG` and `PRIMARY` always rank by `averageScore`.
 * Pending students receive `"Pending..."` and `null` without breaking ordinal numbering.
 */
export function assignLevelPositions(
  students: CombinedStudentRecord[],
  options?: { rankBy?: CombinedRankCriterion; schoolLevel?: SchoolLevel },
): CombinedStudentRecord[] {
  const supportsAggregate =
    options?.schoolLevel === "JHS" || options?.schoolLevel === "SHS";
  const effectiveRankBy: CombinedRankCriterion =
    supportsAggregate && options?.rankBy === "aggregate" ? "aggregate" : "average";

  const eligible = students.filter(isEligibleForCombinedRank);
  const sorted = [...eligible].sort((a, b) => compareRankKeys(a, b, effectiveRankBy));

  const rankByEntryKey = new Map<string, { rankNumber: number; position: string }>();

  let currentRank = 1;
  for (let index = 0; index < sorted.length; index++) {
    const current = sorted[index];
    if (index > 0 && compareRankKeys(sorted[index - 1], current, effectiveRankBy) !== 0) {
      currentRank = index + 1;
    }
    rankByEntryKey.set(current.entryKey, {
      rankNumber: currentRank,
      position: getOrdinalSuffix(currentRank),
    });
  }

  return students.map((student) => {
    const assigned = rankByEntryKey.get(student.entryKey);
    if (!assigned) {
      return {
        ...student,
        levelPosition: "Pending...",
        levelRankNumber: null,
      };
    }
    return {
      ...student,
      levelPosition: assigned.position,
      levelRankNumber: assigned.rankNumber,
    };
  });
}

function mapStudentSubjectsNonDestructively(
  student: StudentRecord,
  rawToCanonical: Record<string, string>,
): StudentRecord {
  const byTarget = new Map<string, StudentRecord["subjects"][number]>();
  const targetOrder: string[] = [];

  for (const sub of student.subjects || []) {
    const mappedName = rawToCanonical[sub.name.trim()] ?? sub.name.trim();
    const clonedSub = {
      ...sub,
      name: mappedName,
      ...(sub.classScoreComponents
        ? { classScoreComponents: sub.classScoreComponents.map((comp) => ({ ...comp })) }
        : {}),
    };

    const existing = byTarget.get(mappedName);
    if (!existing) {
      targetOrder.push(mappedName);
      byTarget.set(mappedName, clonedSub);
    } else {
      const existingTotal = (existing.classScore || 0) + (existing.examScore || 0);
      const nextTotal = (clonedSub.classScore || 0) + (clonedSub.examScore || 0);
      if (nextTotal > existingTotal) {
        byTarget.set(mappedName, clonedSub);
      }
    }
  }

  return {
    ...student,
    subjects: targetOrder.map((name) => byTarget.get(name)!),
  };
}

function compareCompleteness(a: InternalEntry, b: InternalEntry): number {
  if (a.student.isPending !== b.student.isPending) {
    return a.student.isPending ? 1 : -1;
  }
  if (a.scoredSubjectsCount !== b.scoredSubjectsCount) {
    return b.scoredSubjectsCount - a.scoredSubjectsCount;
  }
  if (a.totalSubjectsCount !== b.totalSubjectsCount) {
    return b.totalSubjectsCount - a.totalSubjectsCount;
  }
  if (a.student.totalScore !== b.student.totalScore) {
    return b.student.totalScore - a.student.totalScore;
  }
  if (a.extrasScore !== b.extrasScore) {
    return b.extrasScore - a.extrasScore;
  }
  return a.orderIndex - b.orderIndex;
}

function computePoolStats(students: CombinedStudentRecord[]): CombinedPoolStats {
  const graded = students.filter(isEligibleForCombinedRank);
  const totalStudents = students.length;
  const gradedStudents = graded.length;
  const pendingStudents = totalStudents - gradedStudents;

  if (gradedStudents === 0) {
    return {
      totalStudents,
      gradedStudents: 0,
      pendingStudents,
      averageScore: 0,
      medianScore: 0,
      highestScore: 0,
      lowestScore: 0,
      passRate: 0,
      excellenceRate: 0,
      meanAggregate: null,
    };
  }

  const scores = graded.map((s) => s.averageScore).sort((a, b) => a - b);
  const scoreSum = scores.reduce((sum, score) => sum + score, 0);
  const averageScore = Math.round((scoreSum / gradedStudents) * 10) / 10;
  const medianRaw =
    scores.length % 2 === 0
      ? (scores[scores.length / 2 - 1] + scores[scores.length / 2]) / 2
      : scores[Math.floor(scores.length / 2)];
  const medianScore = Math.round(medianRaw * 10) / 10;

  const passCount = scores.filter((score) => score >= 50).length;
  const excellenceCount = scores.filter((score) => score >= 80).length;

  const aggregates = graded
    .map((s) => s.aggregate)
    .filter((agg): agg is number => agg !== null);
  const meanAggregate =
    aggregates.length > 0
      ? Math.round((aggregates.reduce((sum, agg) => sum + agg, 0) / aggregates.length) * 10) / 10
      : null;

  return {
    totalStudents,
    gradedStudents,
    pendingStudents,
    averageScore,
    medianScore,
    highestScore: scores[scores.length - 1],
    lowestScore: scores[0],
    passRate: Math.round((passCount / gradedStudents) * 100),
    excellenceRate: Math.round((excellenceCount / gradedStudents) * 100),
    meanAggregate,
  };
}

function collectGuardrailIssues(streams: CombineStreamInput[]): {
  hardBlocks: CombineIssue[];
  warnings: CombineIssue[];
  schoolLevel: SchoolLevel | null;
  examType: ExamType | null;
} {
  const hardBlocks: CombineIssue[] = [];
  const warnings: CombineIssue[] = [];

  if (streams.length === 0) {
    return { hardBlocks, warnings, schoolLevel: null, examType: null };
  }

  const levels = new Set(streams.map((s) => s.settings.level));
  const schoolLevel = levels.size === 1 ? streams[0].settings.level : null;
  if (levels.size > 1) {
    hardBlocks.push({
      code: "MIXED_SCHOOL_LEVEL",
      severity: "block",
      message:
        "Cannot combine streams from different school levels because GES grading scales and aggregate rules are incompatible.",
      affectedStreams: streams.map((s) => `${s.streamName} (${s.settings.level})`),
    });
  }

  const examTypes = new Set(streams.map((s) => s.settings.examType ?? "TERMLY"));
  const examType: ExamType | null =
    examTypes.size === 1 ? (streams[0].settings.examType ?? "TERMLY") : null;
  if (examTypes.size > 1) {
    hardBlocks.push({
      code: "MIXED_EXAM_TYPE",
      severity: "block",
      message:
        "Cannot combine Termly and Mock exam streams together because Mock uses 0/100 exam-only weighting and separate readiness rules.",
      affectedStreams: streams.map(
        (s) => `${s.streamName} (${s.settings.examType ?? "TERMLY"})`,
      ),
    });
  }

  const years = new Set(streams.map((s) => normalizeTextSegment(s.settings.academicYear)));
  if (years.size > 1) {
    warnings.push({
      code: "MIXED_ACADEMIC_YEAR",
      severity: "warning",
      message:
        "Selected streams have different academic years. Confirm you intentionally want to combine them.",
      affectedStreams: streams.map(
        (s) => `${s.streamName} (${s.settings.academicYear || "Unspecified"})`,
      ),
    });
  }

  const terms = new Set(streams.map((s) => normalizeTextSegment(s.settings.term)));
  if (terms.size > 1) {
    warnings.push({
      code: "MIXED_TERM",
      severity: "warning",
      message:
        "Selected streams are from different academic terms/semesters. Confirm before combining.",
      affectedStreams: streams.map((s) => `${s.streamName} (${s.settings.term || "Unspecified"})`),
    });
  }

  const weights = new Set(
    streams.map((s) => `${s.settings.classScoreMax}/${s.settings.examScoreMax}`),
  );
  if (weights.size > 1 && examType !== "MOCK") {
    warnings.push({
      code: "MIXED_WEIGHTS",
      severity: "warning",
      message:
        "Selected streams use different SBA/Exam weight splits. Final subject totals are still on 0–100, so combined ranking remains valid once confirmed.",
      affectedStreams: streams.map(
        (s) => `${s.streamName} (${s.settings.classScoreMax}/${s.settings.examScoreMax})`,
      ),
    });
  }

  return { hardBlocks, warnings, schoolLevel, examType };
}

/**
 * Combines parallel class streams in-memory while enforcing Ghana compatibility guardrails,
 * non-destructive GES subject alignment, per-source-class pending evaluation, two-tier
 * duplicate detection, demo student exclusion, and combined level ranking.
 *
 * Operates strictly on weighted `classScore`/`examScore` totals without mutating inputs.
 */
export function combineClassDatasets(
  streams: CombineStreamInput[],
  options: CombineOptions = {},
): CombinedLevelResult {
  const includedStreams = streams.filter((stream) => stream.included !== false);
  const { hardBlocks, warnings, schoolLevel, examType } =
    collectGuardrailIssues(includedStreams);
  const requiresConfirmation = warnings.length > 0;
  const isBlocked =
    hardBlocks.length > 0 || (requiresConfirmation && !options.proceedWithWarnings);

  const supportsAggregateRanking =
    schoolLevel === "JHS" || schoolLevel === "SHS";
  const effectiveRankBy: CombinedRankCriterion =
    supportsAggregateRanking && options.rankBy === "aggregate" ? "aggregate" : "average";

  const suggestedGroupLabel = suggestCombinedGroupLabel(
    includedStreams.map((s) => s.streamName || s.settings.className || ""),
    schoolLevel ?? undefined,
  );

  const alignmentInputs = includedStreams.map((stream) => {
    const names = new Set<string>(stream.settings.defaultSubjects || []);
    for (const student of stream.students) {
      for (const sub of student.subjects || []) {
        names.add(sub.name);
      }
    }
    return {
      streamId: stream.streamId,
      streamName: stream.streamName,
      subjects: Array.from(names),
    };
  });

  const subjectAlignment = buildSubjectAlignmentPreview(
    alignmentInputs,
    schoolLevel ?? undefined,
    options.subjectOverrides,
  );

  if (includedStreams.length === 0) {
    return {
      includedStreamCount: 0,
      schoolLevel: null,
      examType: null,
      effectiveRankBy,
      supportsAggregateRanking: false,
      suggestedGroupLabel,
      hardBlocks,
      warnings,
      requiresConfirmation: false,
      isBlocked: false,
      subjectAlignment,
      subjectColumns: [],
      duplicates: [],
      demoCount: 0,
      realCount: 0,
      hasMixedDemoAndReal: false,
      autoExcludedDemoCount: 0,
      excludedCount: 0,
      rankedStudents: [],
      topPerformers: [],
      streamSummaries: [],
      overallStats: computePoolStats([]),
    };
  }

  const allEntries: InternalEntry[] = [];
  let orderCounter = 0;

  for (const stream of includedStreams) {
    const isMock = (stream.settings.examType ?? "TERMLY") === "MOCK";
    const sourceProcessed = assignPositions(
      stream.students.map((rawStudent) =>
        processStudent(rawStudent, stream.settings.level),
      ),
      stream.settings,
    );

    stream.students.forEach((rawStudent, studentIdx) => {
      const entryKey = `${stream.streamId}::${rawStudent.id}::${studentIdx}`;
      const isPending = isStudentPending(rawStudent, stream.settings);
      const sourceClassPosition = sourceProcessed[studentIdx]?.classPosition ?? "Pending...";
      const mappedRaw = mapStudentSubjectsNonDestructively(
        rawStudent,
        subjectAlignment.rawToCanonical,
      );
      const processed = processStudent(mappedRaw, stream.settings.level);
      const { rawTotal: aggregateRawTotal } = calculateAggregateDetails(
        processed.subjects,
        stream.settings.level,
      );
      const { scored, total } = getScoredSubjectCounts(rawStudent, isMock);
      const extrasScore =
        Number(Boolean(rawStudent.pictureUrl)) +
        Number(Boolean(rawStudent.teacherRemark?.trim())) +
        Number(rawStudent.attendancePresent !== undefined && rawStudent.attendancePresent > 0);

      allEntries.push({
        student: {
          ...processed,
          classPosition: sourceClassPosition,
          entryKey,
          sourceStreamId: stream.streamId,
          sourceStreamName: stream.streamName,
          isPending,
          isDemo: isDemoStudent(rawStudent),
          aggregateRawTotal,
          levelPosition: "Pending...",
          levelRankNumber: null,
        },
        fileFingerprint: stream.fileFingerprint,
        scoredSubjectsCount: scored,
        totalSubjectsCount: total,
        extrasScore,
        orderIndex: orderCounter++,
      });
    });
  }

  // Two-tier duplicate detection (D4)
  const duplicates: DuplicateGroup[] = [];
  const defaultExcludedKeys = new Set<string>();
  const tier1GroupedKeys = new Set<string>();

  const byStudentId = new Map<string, InternalEntry[]>();
  for (const entry of allEntries) {
    const idKey = entry.student.id.trim();
    const list = byStudentId.get(idKey) ?? [];
    list.push(entry);
    byStudentId.set(idKey, list);
  }

  let groupCounter = 1;
  for (const [studentId, groupEntries] of byStudentId) {
    if (groupEntries.length < 2) continue;
    const sortedCopies = [...groupEntries].sort(compareCompleteness);
    const keepKey = sortedCopies[0].student.entryKey;
    const fingerprints = new Set(
      groupEntries.map((e) => e.fileFingerprint).filter((fp): fp is string => Boolean(fp)),
    );
    const hasRepeatedFingerprint =
      fingerprints.size > 0 && fingerprints.size < groupEntries.length;

    const candidates: DuplicateEntryCandidate[] = groupEntries.map((entry) => {
      const defaultExcluded = entry.student.entryKey !== keepKey;
      if (defaultExcluded) {
        defaultExcludedKeys.add(entry.student.entryKey);
      }
      tier1GroupedKeys.add(entry.student.entryKey);
      const isExcluded =
        options.excludedEntryKeys?.[entry.student.entryKey] ?? defaultExcluded;
      return {
        entryKey: entry.student.entryKey,
        studentId: entry.student.id,
        name: entry.student.name,
        gender: entry.student.gender,
        streamId: entry.student.sourceStreamId,
        streamName: entry.student.sourceStreamName,
        averageScore: entry.student.averageScore,
        totalScore: entry.student.totalScore,
        scoredSubjectsCount: entry.scoredSubjectsCount,
        totalSubjectsCount: entry.totalSubjectsCount,
        isPending: entry.student.isPending,
        defaultExcluded,
        isExcluded,
      };
    });

    duplicates.push({
      groupId: `exact-${groupCounter++}-${studentId}`,
      tier: "exact",
      reason: hasRepeatedFingerprint
        ? "Identical backup file or duplicate student record detected; less-complete copy pre-excluded."
        : "Same student ID appears in multiple streams; less-complete copy pre-excluded.",
      entries: candidates,
    });
  }

  // Tier 2: Name + Gender matches across DIFFERENT streams (default keep both)
  const byNameGender = new Map<string, InternalEntry[]>();
  for (const entry of allEntries) {
    if (defaultExcludedKeys.has(entry.student.entryKey)) continue;
    const normName = normalizeDuplicateName(entry.student.name);
    if (!normName) continue;
    const key = `${normName}::${entry.student.gender ?? ""}`;
    const list = byNameGender.get(key) ?? [];
    list.push(entry);
    byNameGender.set(key, list);
  }

  for (const [key, groupEntries] of byNameGender) {
    if (groupEntries.length < 2) continue;
    const distinctStreams = new Set(groupEntries.map((e) => e.student.sourceStreamId));
    if (distinctStreams.size < 2) continue;
    // Skip if every entry was already covered together in a Tier-1 group
    if (groupEntries.every((e) => tier1GroupedKeys.has(e.student.entryKey))) continue;

    const candidates: DuplicateEntryCandidate[] = groupEntries.map((entry) => ({
      entryKey: entry.student.entryKey,
      studentId: entry.student.id,
      name: entry.student.name,
      gender: entry.student.gender,
      streamId: entry.student.sourceStreamId,
      streamName: entry.student.sourceStreamName,
      averageScore: entry.student.averageScore,
      totalScore: entry.student.totalScore,
      scoredSubjectsCount: entry.scoredSubjectsCount,
      totalSubjectsCount: entry.totalSubjectsCount,
      isPending: entry.student.isPending,
      defaultExcluded: false,
      isExcluded: options.excludedEntryKeys?.[entry.student.entryKey] ?? false,
    }));

    duplicates.push({
      groupId: `possible-${groupCounter++}-${key}`,
      tier: "possible",
      reason:
        "Possible duplicate (matching Name + Gender across streams). Both are kept by default so Ghanaian homonyms are never dropped.",
      entries: candidates,
    });
  }

  // Demo counts prior to demo filtering (only among non-duplicate-excluded records)
  const nonDuplicateEntries = allEntries.filter((entry) => {
    const isDupExcluded =
      options.excludedEntryKeys?.[entry.student.entryKey] ??
      defaultExcludedKeys.has(entry.student.entryKey);
    return !isDupExcluded;
  });

  const demoCount = nonDuplicateEntries.filter((e) => e.student.isDemo).length;
  const realCount = nonDuplicateEntries.length - demoCount;
  const hasMixedDemoAndReal = demoCount > 0 && realCount > 0;
  const autoExcludeDemo = Boolean(
    options.autoExcludeDemoWhenMixed && hasMixedDemoAndReal && !options.excludeDemoStudents,
  );
  const effectiveExcludeDemo = Boolean(options.excludeDemoStudents || autoExcludeDemo);
  const autoExcludedDemoCount = autoExcludeDemo ? demoCount : 0;

  const activeStudents: CombinedStudentRecord[] = [];
  let excludedCount = 0;

  for (const entry of allEntries) {
    const isDupExcluded =
      options.excludedEntryKeys?.[entry.student.entryKey] ??
      defaultExcludedKeys.has(entry.student.entryKey);
    const isDemoExcluded = Boolean(effectiveExcludeDemo && entry.student.isDemo);
    if (isDupExcluded || isDemoExcluded) {
      excludedCount += 1;
      continue;
    }
    activeStudents.push(entry.student);
  }

  const subjectColumnsSet = new Set<string>(subjectAlignment.canonicalOrder);
  for (const student of activeStudents) {
    for (const sub of student.subjects) {
      subjectColumnsSet.add(sub.name);
    }
  }
  const subjectColumns = Array.from(subjectColumnsSet);

  if (isBlocked) {
    return {
      includedStreamCount: includedStreams.length,
      schoolLevel,
      examType,
      effectiveRankBy,
      supportsAggregateRanking,
      suggestedGroupLabel,
      hardBlocks,
      warnings,
      requiresConfirmation,
      isBlocked: true,
      subjectAlignment,
      subjectColumns,
      duplicates,
      demoCount,
      realCount,
      hasMixedDemoAndReal,
      autoExcludedDemoCount,
      excludedCount,
      rankedStudents: [],
      topPerformers: [],
      streamSummaries: [],
      overallStats: computePoolStats([]),
    };
  }

  const withPositions = assignLevelPositions(activeStudents, {
    rankBy: effectiveRankBy,
    schoolLevel: schoolLevel ?? undefined,
  });

  const rankedStudents = [...withPositions].sort((a, b) => {
    if (a.levelRankNumber !== null && b.levelRankNumber !== null) {
      if (a.levelRankNumber !== b.levelRankNumber) {
        return a.levelRankNumber - b.levelRankNumber;
      }
      const avgDiff = b.averageScore - a.averageScore;
      return avgDiff !== 0 ? avgDiff : a.name.localeCompare(b.name);
    }
    if (a.levelRankNumber !== null) return -1;
    if (b.levelRankNumber !== null) return 1;
    const avgDiff = b.averageScore - a.averageScore;
    return avgDiff !== 0 ? avgDiff : a.name.localeCompare(b.name);
  });

  const topPerformers = rankedStudents
    .filter((student) => student.levelRankNumber !== null)
    .slice(0, 10);

  const streamSummaries: CombinedStreamSummary[] = includedStreams.map((stream) => {
    const streamStudents = rankedStudents.filter(
      (student) => student.sourceStreamId === stream.streamId,
    );
    const stats = computePoolStats(streamStudents);
    const maleCount = streamStudents.filter((s) => s.gender === "Male").length;
    const femaleCount = streamStudents.filter((s) => s.gender === "Female").length;

    return {
      streamId: stream.streamId,
      streamName: stream.streamName,
      totalStudents: stats.totalStudents,
      gradedStudents: stats.gradedStudents,
      pendingStudents: stats.pendingStudents,
      averageScore: stats.averageScore,
      highestScore: stats.highestScore,
      lowestScore: stats.lowestScore,
      passRate: stats.passRate,
      excellenceRate: stats.excellenceRate,
      meanAggregate: stats.meanAggregate,
      maleCount,
      femaleCount,
      academicYear: stream.settings.academicYear,
      term: stream.settings.term,
      weightsLabel:
        (stream.settings.examType ?? "TERMLY") === "MOCK"
          ? "Mock (0/100)"
          : `${stream.settings.classScoreMax}/${stream.settings.examScoreMax}`,
    };
  });

  return {
    includedStreamCount: includedStreams.length,
    schoolLevel,
    examType,
    effectiveRankBy,
    supportsAggregateRanking,
    suggestedGroupLabel,
    hardBlocks,
    warnings,
    requiresConfirmation,
    isBlocked: false,
    subjectAlignment,
    subjectColumns,
    duplicates,
    demoCount,
    realCount,
    hasMixedDemoAndReal,
    autoExcludedDemoCount,
    excludedCount,
    rankedStudents,
    topPerformers,
    streamSummaries,
    overallStats: computePoolStats(rankedStudents),
  };
}

export interface LevelGroupSuggestion {
  suggestionKey: string;
  suggestedName: string;
  level: SchoolLevel;
  classIds: string[];
  classNames: string[];
}

/**
 * Advisory helper that inspects ungrouped workspace classes and suggests parallel-stream
 * `LevelGroup` candidates sharing the same `SchoolLevel`, `ExamType`, and `parseClassLevelHint`.
 * Never auto-creates or auto-locks groups without explicit user confirmation.
 */
export function suggestLevelGroupsFromWorkspace(
  classes: ClassWorkspaceMeta[],
  existingGroups: LevelGroup[],
): LevelGroupSuggestion[] {
  const assignedClassIds = new Set<string>();
  for (const group of existingGroups) {
    for (const classId of group.classIds) {
      assignedClassIds.add(classId);
    }
  }

  const buckets = new Map<
    string,
    { level: SchoolLevel; members: ClassWorkspaceMeta[] }
  >();

  for (const cls of classes) {
    if (assignedClassIds.has(cls.id)) continue;
    const hint = parseClassLevelHint(cls.name, cls.level);
    if (!hint || hint.level !== cls.level) continue;
    const examType = cls.examType ?? "TERMLY";
    const key = `${cls.level}::${examType}::${hint.hintKey}`;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.members.push(cls);
    } else {
      buckets.set(key, { level: cls.level, members: [cls] });
    }
  }

  const suggestions: LevelGroupSuggestion[] = [];
  for (const [suggestionKey, bucket] of buckets) {
    if (bucket.members.length < 2) continue;
    const classNames = bucket.members.map((m) => m.name);
    suggestions.push({
      suggestionKey,
      suggestedName: suggestCombinedGroupLabel(classNames, bucket.level),
      level: bucket.level,
      classIds: bucket.members.map((m) => m.id),
      classNames,
    });
  }

  return suggestions;
}

export interface LevelGroupValidationIssue {
  code:
    | "EMPTY_NAME"
    | "INSUFFICIENT_CLASSES"
    | "UNKNOWN_CLASS"
    | "CLASS_ALREADY_IN_GROUP"
    | "MIXED_SCHOOL_LEVEL"
    | "MIXED_EXAM_TYPE"
    | "MIXED_ACADEMIC_YEAR"
    | "MIXED_TERM"
    | "MIXED_WEIGHTS"
    | "MIXED_DEMO_CLASSES";
  severity: "block" | "warning" | "info";
  message: string;
  affectedClasses?: string[];
}

export interface LevelGroupValidationResult {
  isValid: boolean;
  hardBlocks: LevelGroupValidationIssue[];
  warnings: LevelGroupValidationIssue[];
  infoNotices: LevelGroupValidationIssue[];
  requiresConfirmation: boolean;
  resolvedLevel: SchoolLevel | null;
  hasMixedDemoClasses: boolean;
}

/**
 * Validates a candidate `LevelGroup` against the Section 3 Edge-Case Matrix and WorkspaceIndex
 * invariants (disjoint membership, uniform `SchoolLevel` & `ExamType`, soft warnings for
 * term/year/weight differences, and info notice for mixed demo/real classes).
 */
export function validateLevelGroupCandidate(input: {
  id?: string;
  name: string;
  classIds: string[];
  classes: ClassWorkspaceMeta[];
  existingGroups: LevelGroup[];
  classSettingsById?: Record<string, SchoolSettings>;
  hasMixedDemoStudents?: boolean;
}): LevelGroupValidationResult {
  const hardBlocks: LevelGroupValidationIssue[] = [];
  const warnings: LevelGroupValidationIssue[] = [];
  const infoNotices: LevelGroupValidationIssue[] = [];

  const trimmedName = input.name.trim();
  if (!trimmedName) {
    hardBlocks.push({
      code: "EMPTY_NAME",
      severity: "block",
      message: "Enter a name for this level group (e.g., JHS 1 or Basic 7).",
    });
  }

  const uniqueIds = Array.from(new Set(input.classIds));
  if (uniqueIds.length < 2) {
    hardBlocks.push({
      code: "INSUFFICIENT_CLASSES",
      severity: "block",
      message: "Select at least 2 classes to form a level group.",
    });
  }

  const classById = new Map(input.classes.map((cls) => [cls.id, cls]));
  const missingIds = uniqueIds.filter((id) => !classById.has(id));
  if (missingIds.length > 0) {
    hardBlocks.push({
      code: "UNKNOWN_CLASS",
      severity: "block",
      message: "One or more selected classes no longer exist in this workspace.",
      affectedClasses: missingIds,
    });
  }

  const selectedClasses = uniqueIds
    .map((id) => classById.get(id))
    .filter((cls): cls is ClassWorkspaceMeta => Boolean(cls));

  const conflictingAssignments: string[] = [];
  for (const group of input.existingGroups) {
    if (input.id && group.id === input.id) continue;
    for (const cls of selectedClasses) {
      if (group.classIds.includes(cls.id)) {
        conflictingAssignments.push(`${cls.name} (in ${group.name})`);
      }
    }
  }
  if (conflictingAssignments.length > 0) {
    hardBlocks.push({
      code: "CLASS_ALREADY_IN_GROUP",
      severity: "block",
      message:
        "Each class can belong to only one level group so report-card rank labels stay unambiguous.",
      affectedClasses: conflictingAssignments,
    });
  }

  const levels = new Set(selectedClasses.map((cls) => cls.level));
  const resolvedLevel: SchoolLevel | null =
    levels.size === 1 ? selectedClasses[0].level : null;
  if (levels.size > 1) {
    hardBlocks.push({
      code: "MIXED_SCHOOL_LEVEL",
      severity: "block",
      message:
        "Cannot group classes from different school levels because GES grading scales and aggregate rules are incompatible.",
      affectedClasses: selectedClasses.map((cls) => `${cls.name} (${cls.level})`),
    });
  }

  const examTypes = new Set(selectedClasses.map((cls) => cls.examType ?? "TERMLY"));
  const resolvedExamType: ExamType | null =
    examTypes.size === 1 ? (selectedClasses[0]?.examType ?? "TERMLY") : null;
  if (examTypes.size > 1) {
    hardBlocks.push({
      code: "MIXED_EXAM_TYPE",
      severity: "block",
      message:
        "Cannot group Termly and Mock exam classes together because Mock uses 0/100 exam-only weighting.",
      affectedClasses: selectedClasses.map(
        (cls) => `${cls.name} (${cls.examType ?? "TERMLY"})`,
      ),
    });
  }

  if (selectedClasses.length >= 2) {
    const years = new Set(selectedClasses.map((cls) => normalizeTextSegment(cls.academicYear)));
    if (years.size > 1) {
      warnings.push({
        code: "MIXED_ACADEMIC_YEAR",
        severity: "warning",
        message: "Selected classes have different academic years.",
        affectedClasses: selectedClasses.map(
          (cls) => `${cls.name} (${cls.academicYear || "Unspecified"})`,
        ),
      });
    }

    const terms = new Set(selectedClasses.map((cls) => normalizeTextSegment(cls.term)));
    if (terms.size > 1) {
      warnings.push({
        code: "MIXED_TERM",
        severity: "warning",
        message: "Selected classes are on different academic terms/semesters.",
        affectedClasses: selectedClasses.map((cls) => `${cls.name} (${cls.term || "Unspecified"})`),
      });
    }

    if (input.classSettingsById && resolvedExamType !== "MOCK") {
      const classesWithSettings = selectedClasses.filter((cls) =>
        Boolean(input.classSettingsById?.[cls.id]),
      );
      if (classesWithSettings.length >= 2) {
        const weights = new Set(
          classesWithSettings.map((cls) => {
            const cfg = input.classSettingsById![cls.id];
            return `${cfg.classScoreMax}/${cfg.examScoreMax}`;
          }),
        );
        if (weights.size > 1) {
          warnings.push({
            code: "MIXED_WEIGHTS",
            severity: "warning",
            message:
              "Selected classes use different SBA/Exam weight splits. Final subject totals stay on 0–100 once confirmed.",
            affectedClasses: classesWithSettings.map((cls) => {
              const cfg = input.classSettingsById![cls.id];
              return `${cls.name} (${cfg.classScoreMax}/${cfg.examScoreMax})`;
            }),
          });
        }
      }
    }
  }

  const hasDemoClass = selectedClasses.some((cls) => Boolean(cls.isDemo));
  const hasRealClass = selectedClasses.some((cls) => !cls.isDemo);
  const hasMixedDemoClasses =
    (hasDemoClass && hasRealClass) || Boolean(input.hasMixedDemoStudents);

  if (hasMixedDemoClasses) {
    infoNotices.push({
      code: "MIXED_DEMO_CLASSES",
      severity: "info",
      message:
        "Demo and real classes/students are mixed. Sample demo students (demo-*) are automatically excluded from combined level rankings so real results stay accurate.",
    });
  }

  return {
    isValid: hardBlocks.length === 0,
    hardBlocks,
    warnings,
    infoNotices,
    requiresConfirmation: warnings.length > 0,
    resolvedLevel,
    hasMixedDemoClasses,
  };
}

export interface StreamSubjectComparisonRow {
  subjectName: string;
  overallAverage: number;
  overallPassRate: number;
  totalScoredCount: number;
  byStream: Record<string, { average: number | null; passRate: number | null; scoredCount: number }>;
  highestStreamId: string | null;
  lowestStreamId: string | null;
  spread: number;
}

/**
 * Computes per-stream and overall average/pass-rate breakdowns for every aligned subject
 * in a `CombinedLevelResult`, including every complete subject score (matching
 * `BroadsheetPrintView`'s Subject Mean denominator) while excluding partial/unscored entries.
 */
export function buildStreamSubjectComparison(
  result: CombinedLevelResult,
): StreamSubjectComparisonRow[] {
  if (result.subjectColumns.length === 0 || result.streamSummaries.length === 0) {
    return [];
  }

  const isMockExam = result.examType === "MOCK";
  const streamIds = result.streamSummaries.map((s) => s.streamId);

  const buckets = new Map<string, Map<string, number[]>>();
  for (const subjectName of result.subjectColumns) {
    const streamMap = new Map<string, number[]>();
    for (const streamId of streamIds) {
      streamMap.set(streamId, []);
    }
    buckets.set(subjectName, streamMap);
  }

  for (const student of result.rankedStudents) {
    for (const sub of student.subjects) {
      if (getSubjectScoreStatus(sub, isMockExam) !== "complete") continue;
      const streamMap = buckets.get(sub.name);
      if (!streamMap) continue;
      const list = streamMap.get(student.sourceStreamId);
      if (!list) continue;
      list.push(sub.totalScore);
    }
  }

  const rows: StreamSubjectComparisonRow[] = [];

  for (const subjectName of result.subjectColumns) {
    const streamMap = buckets.get(subjectName)!;
    const byStream: Record<
      string,
      { average: number | null; passRate: number | null; scoredCount: number }
    > = {};
    const allScores: number[] = [];
    const streamAverages: Array<{ streamId: string; average: number }> = [];

    for (const streamId of streamIds) {
      const scores = streamMap.get(streamId) ?? [];
      if (scores.length === 0) {
        byStream[streamId] = { average: null, passRate: null, scoredCount: 0 };
        continue;
      }
      const sum = scores.reduce((acc, val) => acc + val, 0);
      const avg = Math.round((sum / scores.length) * 10) / 10;
      const passed = scores.filter((val) => val >= 50).length;
      const passRate = Math.round((passed / scores.length) * 100);
      byStream[streamId] = { average: avg, passRate, scoredCount: scores.length };
      streamAverages.push({ streamId, average: avg });
      allScores.push(...scores);
    }

    if (allScores.length === 0) {
      continue;
    }

    const overallSum = allScores.reduce((acc, val) => acc + val, 0);
    const overallAverage = Math.round((overallSum / allScores.length) * 10) / 10;
    const overallPassed = allScores.filter((val) => val >= 50).length;
    const overallPassRate = Math.round((overallPassed / allScores.length) * 100);

    let highestStreamId: string | null = null;
    let lowestStreamId: string | null = null;
    let spread = 0;

    if (streamAverages.length >= 2) {
      const sorted = [...streamAverages].sort((a, b) => b.average - a.average);
      highestStreamId = sorted[0].streamId;
      lowestStreamId = sorted[sorted.length - 1].streamId;
      spread = Math.round((sorted[0].average - sorted[sorted.length - 1].average) * 10) / 10;
    }

    rows.push({
      subjectName,
      overallAverage,
      overallPassRate,
      totalScoredCount: allScores.length,
      byStream,
      highestStreamId,
      lowestStreamId,
      spread,
    });
  }

  return rows;
}

export interface EnrichedLevelRankingResult {
  students: ProcessedStudent[];
  levelGroupName: string;
  levelSize: number;
  isBlocked: boolean;
  requiresConfirmation: boolean;
  hardBlocks: CombineIssue[];
  warnings: CombineIssue[];
  autoExcludedDemoCount: number;
}

/**
 * Computes combined `LevelGroup` overall and per-subject ranks from photo-free `CombineStreamInput[]`
 * and attaches `levelPosition`, `levelSize`, `levelGroupName`, and `levelSubjectPosition` onto
 * `classStudents` without mutating original subject names, within-class positions, or photos.
 */
export function enrichStudentsWithLevelRanking(params: {
  classId: string;
  classStudents: ProcessedStudent[];
  streams: CombineStreamInput[];
  levelGroup: LevelGroup;
  rankBy?: CombinedRankCriterion;
  /** Must be `true` to compute combined ranks when soft stream mismatches (year/term/weights) exist. */
  proceedWithWarnings?: boolean;
}): EnrichedLevelRankingResult {
  const { classId, classStudents, streams, levelGroup, rankBy, proceedWithWarnings } = params;
  const levelGroupName = levelGroup.name.trim();

  const combined = combineClassDatasets(streams, {
    rankBy,
    proceedWithWarnings: Boolean(proceedWithWarnings),
    subjectOverrides: levelGroup.subjectOverrides,
    autoExcludeDemoWhenMixed: true,
  });

  if (combined.isBlocked || combined.includedStreamCount < 2) {
    return {
      students: classStudents,
      levelGroupName,
      levelSize: 0,
      isBlocked: true,
      requiresConfirmation: combined.requiresConfirmation,
      hardBlocks: combined.hardBlocks,
      warnings: combined.warnings,
      autoExcludedDemoCount: combined.autoExcludedDemoCount,
    };
  }

  const subjectKey = (name: string) => name.trim().toLowerCase();
  const scoresBySubject = new Map<string, number[]>();

  for (const student of combined.rankedStudents) {
    for (const sub of student.subjects) {
      if (sub.totalScore <= 0) continue;
      const key = subjectKey(sub.name);
      let scores = scoresBySubject.get(key);
      if (!scores) {
        scores = [];
        scoresBySubject.set(key, scores);
      }
      scores.push(sub.totalScore);
    }
  }

  const ordinalsBySubject = new Map<string, Map<number, string>>();
  for (const [key, scores] of scoresBySubject) {
    scores.sort((a, b) => b - a);
    const rankMap = new Map<number, string>();
    for (let index = 0; index < scores.length; index++) {
      const score = scores[index];
      if (!rankMap.has(score)) {
        rankMap.set(score, getOrdinalSuffix(index + 1));
      }
    }
    ordinalsBySubject.set(key, rankMap);
  }

  const byEntryKey = new Map<string, CombinedStudentRecord>();
  const byId = new Map<string, CombinedStudentRecord>();
  for (const ranked of combined.rankedStudents) {
    if (ranked.sourceStreamId !== classId) continue;
    byEntryKey.set(ranked.entryKey, ranked);
    if (!byId.has(ranked.id)) {
      byId.set(ranked.id, ranked);
    }
  }

  const levelSize = combined.overallStats.totalStudents;
  const enrichedStudents = classStudents.map((student, idx) => {
    const matched = byEntryKey.get(`${classId}::${student.id}::${idx}`) ?? byId.get(student.id);
    if (!matched) {
      return student;
    }

    return {
      ...student,
      levelPosition: matched.levelPosition,
      levelSize,
      levelGroupName,
      subjects: student.subjects.map((sub) => {
        const canonicalName =
          combined.subjectAlignment.rawToCanonical[sub.name.trim()] ?? sub.name.trim();
        const levelSubjectPosition =
          sub.totalScore > 0
            ? ordinalsBySubject.get(subjectKey(canonicalName))?.get(sub.totalScore)
            : undefined;
        return {
          ...sub,
          ...(levelSubjectPosition ? { levelSubjectPosition } : {}),
        };
      }),
    };
  });

  return {
    students: enrichedStudents,
    levelGroupName,
    levelSize,
    isBlocked: false,
    requiresConfirmation: combined.requiresConfirmation,
    hardBlocks: combined.hardBlocks,
    warnings: combined.warnings,
    autoExcludedDemoCount: combined.autoExcludedDemoCount,
  };
}

export type { ProcessedSubject };
