import type {
  ClassScoreComponent,
  ClassScoreComponentConfig,
  SavedSubject,
  SchoolLevel,
  SchoolSettings,
  StudentRecord,
} from "../../types";
import { normalizeSubjectAlias } from "../classLevelNormalizer";
import {
  clampDirectClassScore,
  convertExamRawToWeighted,
  resolveExamRawScore,
  updateComponentAndRecalculateClassScore,
} from "../scoreConversion";
import { resolveSubjectSbaTasks } from "./sbaCsvTemplates";
import {
  ADMISSION_NO_HEADERS,
  DERIVED_EXPORT_HEADERS,
  IGNORED_SCORE_METADATA_HEADERS,
  NAME_COLUMN_HEADERS,
  STUDENT_REF_HEADERS,
  buildDetailedStudentLookup,
  cleanTaskNameFromHeader,
  extractHeaderMaxScore,
  normalizeComponentNameKey,
  normalizeHeader,
  normalizeStudentNameKey,
  parseOptionalNumber,
  parseTabularText,
  resolveScoreIdentityColumns,
  resolveStudentIdentity,
  stripNameListPrefix,
  type StudentMatchMethod,
} from "./tabularParser";
import type { ParsedSbaComponentPatch, SbaConflictPolicy } from "./sbaCsvParser";

export const MAX_MULTI_SUBJECT_FILES = 15;

const EXAM_COLUMN_HEADERS = new Set([
  "exam",
  "examscore",
  "exams",
  "terminalexam",
  "finalexam",
]);
const DIRECT_CLASS_COLUMN_HEADERS = new Set([
  "classscore",
  "class",
  "sba",
  "sbatotal",
  "continuousassessment",
]);

export type SubjectDetectionSource =
  | "filename_exact"
  | "filename_alias"
  | "sba_headers"
  | "unresolved";

export interface MultiSubjectDetectionResult {
  detectedSubject?: string;
  source: SubjectDetectionSource;
}

export interface UnmatchedScoreColumn {
  colIndex: number;
  rawHeader: string;
  cleanedName: string;
  headerMaxScore?: number;
  hasNumericData: boolean;
}

export interface SbaFlattenWarningInfo {
  rawHeader: string;
  activeTaskNames: string[];
  affectedStudentCount: number;
  isConfirmed: boolean;
}

export interface AmbiguousHomonymCandidate {
  id: string;
  name: string;
  admissionNumber?: string;
}

export interface MultiSubjectParsedRow {
  rowIndex: number;
  rawName: string;
  studentName: string;
  studentRef?: string;
  admissionNo?: string;
  matchStatus: "matched" | "unmatched" | "ambiguous_homonym";
  matchMethod?: StudentMatchMethod | "manual";
  unmatchedReason?: "unknown_student_ref" | "not_found";
  matchedStudentId?: string;
  ambiguousCandidates?: AmbiguousHomonymCandidate[];
  homonymReason?: "duplicate_name" | "duplicate_admission_no";
  isDuplicateInFile: boolean;
  componentScores: ParsedSbaComponentPatch[];
  directClassScore?: {
    rawScore: number;
    score: number;
    existingScore?: number;
    clamped: boolean;
    isConflict: boolean;
  };
  willFlattenSba: boolean;
  examRawScore?: {
    enteredRaw: number;
    raw: number;
    existingRaw?: number;
    weighted: number;
    clamped: boolean;
    isConflict: boolean;
  };
  computedClassScore: number;
  sbaRawSum: number;
  sbaMaxSum: number;
  sbaTaskCount: number;
  existingExamWeighted: number;
  effectiveExamWeighted: number;
  hasApplicableChanges: boolean;
  hasWarnings: boolean;
  hasOverMaxError: boolean;
  hasConflicts: boolean;
}

export interface MultiSubjectFileParseResult {
  fileId: string;
  filename: string;
  rawText: string;
  targetSubject: string;
  included: boolean;
  detectionSource: SubjectDetectionSource;
  hasValidTable: boolean;
  matchedColumns: string[];
  unmatchedColumns: UnmatchedScoreColumn[];
  unmappedExistingTasks: ClassScoreComponentConfig[];
  tasks: ClassScoreComponentConfig[];
  rows: MultiSubjectParsedRow[];
  matchedStudentCount: number;
  unmatchedStudentCount: number;
  unknownStudentRefCount: number;
  ambiguousHomonymCount: number;
  duplicateRowCount: number;
  conflictCount: number;
  overMaxCount: number;
  applicableRowCount: number;
  sbaFlattenWarning?: SbaFlattenWarningInfo;
}

export interface DuplicateSubjectConflict {
  subjectName: string;
  fileIds: string[];
  filenames: string[];
}

export interface MultiSubjectBatchEvaluation {
  files: MultiSubjectFileParseResult[];
  includedFileCount: number;
  readySubjectCount: number;
  unresolvedSubjectFileIds: string[];
  duplicateSubjectConflicts: DuplicateSubjectConflict[];
  uniqueMatchedStudentCount: number;
  totalConflictCount: number;
  totalOverMaxCount: number;
  totalAmbiguousHomonymCount: number;
  totalUnmatchedColumnCount: number;
  unconfirmedSbaFlattenCount: number;
  blockingReasons: string[];
  canApply: boolean;
}

export interface MultiSubjectMergePlan {
  updatedRecords: Map<string, StudentRecord>;
  updatedStudentCount: number;
  mergedSubjects: string[];
  appliedFileCount: number;
  flattenedSubjects: string[];
}

function normalizeFilenameBase(filename: string): string {
  return filename
    .replace(/\.[^/.]+$/, "")
    .replace(/^copy\s+of\s+/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Detects the target subject for an uploaded CSV using filename exact matching,
 * non-ambiguous GES subject alias matching, and SBA header fingerprinting for opaque
 * mobile filenames (e.g. `DOC-20260315-WA0012.csv`).
 */
export function detectSubjectForScoreCsv({
  filename,
  rawText,
  availableSubjects,
  existingTasksBySubject,
  schoolLevel,
}: {
  filename: string;
  rawText: string;
  availableSubjects: string[];
  existingTasksBySubject: Record<string, ClassScoreComponentConfig[]>;
  schoolLevel?: SchoolLevel;
}): MultiSubjectDetectionResult {
  if (availableSubjects.length === 0) {
    return { source: "unresolved" };
  }

  const fileBase = normalizeFilenameBase(filename);
  const sortedSubjects = [...availableSubjects].sort((a, b) => b.length - a.length);

  if (fileBase) {
    // 1. Exact subject prefix match (longest subject name first)
    for (const sub of sortedSubjects) {
      const subNorm = sub.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
      if (!subNorm) continue;
      if (fileBase === subNorm || fileBase.startsWith(`${subNorm} `)) {
        return { detectedSubject: sub, source: "filename_exact" };
      }
    }

    // 2. Longest-phrase matching across filename tokens (exact subject phrases and GES aliases)
    // Consumes longest phrases first so "Agric Science" / "Elective Maths" never collapse into "Science" / "Maths".
    const exactByNorm = new Map<string, string>();
    const availableByAliasKey = new Map<string, string[]>();
    for (const sub of sortedSubjects) {
      const subNorm = sub.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
      if (subNorm && !exactByNorm.has(subNorm)) {
        exactByNorm.set(subNorm, sub);
      }
      const alias = normalizeSubjectAlias(sub, schoolLevel);
      const list = availableByAliasKey.get(alias.key) ?? [];
      list.push(sub);
      availableByAliasKey.set(alias.key, list);
    }

    const tokens = fileBase.split(" ").filter(Boolean);
    const consumed = new Array<boolean>(tokens.length).fill(false);
    const matchedExactSubjects = new Set<string>();
    const matchedAliasSubjects = new Set<string>();

    for (let len = Math.min(5, tokens.length); len >= 1; len--) {
      for (let i = 0; i <= tokens.length - len; i++) {
        let overlaps = false;
        for (let k = i; k < i + len; k++) {
          if (consumed[k]) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;

        const phrase = tokens.slice(i, i + len).join(" ");
        const exactSub = exactByNorm.get(phrase);
        if (exactSub) {
          for (let k = i; k < i + len; k++) consumed[k] = true;
          matchedExactSubjects.add(exactSub);
          continue;
        }

        // Guard lookalike "Literature in English" when "Literature" isn't in GES_SUBJECT_ALIASES
        if (
          phrase === "english" &&
          tokens.some((tok, idx) => idx < i && (tok === "lit" || tok === "literature"))
        ) {
          continue;
        }

        const alias = normalizeSubjectAlias(phrase, schoolLevel);
        if (!alias.isKnownAlias) continue;

        const candidates = availableByAliasKey.get(alias.key) ?? [];
        if (candidates.length > 0) {
          for (let k = i; k < i + len; k++) consumed[k] = true;
          candidates.forEach((c) => matchedAliasSubjects.add(c));
        }
      }
    }

    if (matchedExactSubjects.size === 1 && matchedAliasSubjects.size === 0) {
      return {
        detectedSubject: Array.from(matchedExactSubjects)[0],
        source: "filename_exact",
      };
    }

    const allMatched = new Set([...matchedExactSubjects, ...matchedAliasSubjects]);
    if (allMatched.size === 1) {
      return {
        detectedSubject: Array.from(allMatched)[0],
        source: matchedExactSubjects.size === 1 ? "filename_exact" : "filename_alias",
      };
    }
  }

  // 3. Unique SBA header fingerprint match (e.g. WhatsApp DOC-... filenames)
  const table = parseTabularText(rawText);
  if (table.length > 0) {
    const scoreHeaderNorms = new Set(
      table[0]
        .map(normalizeHeader)
        .filter(
          (norm) =>
            norm.length > 0 &&
            !NAME_COLUMN_HEADERS.has(norm) &&
            !STUDENT_REF_HEADERS.has(norm) &&
            !ADMISSION_NO_HEADERS.has(norm) &&
            !IGNORED_SCORE_METADATA_HEADERS.has(norm) &&
            !DERIVED_EXPORT_HEADERS.has(norm) &&
            !EXAM_COLUMN_HEADERS.has(norm) &&
            !DIRECT_CLASS_COLUMN_HEADERS.has(norm),
        ),
    );

    if (scoreHeaderNorms.size > 0) {
      let bestSubject: string | undefined;
      let bestCount = 0;
      let isTie = false;

      for (const sub of availableSubjects) {
        const tasks = existingTasksBySubject[sub] ?? [];
        let matches = 0;
        for (const task of tasks) {
          if (scoreHeaderNorms.has(normalizeHeader(task.name))) {
            matches++;
          }
        }
        if (matches > bestCount) {
          bestCount = matches;
          bestSubject = sub;
          isTie = false;
        } else if (matches > 0 && matches === bestCount) {
          isTie = true;
        }
      }

      if (bestSubject && bestCount >= 1 && !isTie) {
        return { detectedSubject: bestSubject, source: "sba_headers" };
      }
    }
  }

  return { source: "unresolved" };
}

/**
 * Parses one uploaded teacher CSV against a target subject while enforcing D20 safety guards:
 * never silently auto-creating SBA tasks from renamed columns, never silently flattening SBA
 * component breakdowns with a direct `Class Score`, and never guessing ambiguous homonyms.
 */
export function parseMultiSubjectFile({
  fileId,
  filename,
  rawText,
  targetSubject,
  existingStudents,
  settings,
  conflictPolicy = "OVERWRITE",
  columnTaskMappings,
  allowFlattenSbaBreakdown = false,
  manualHomonymOverrides,
  included = true,
  detectionSource = "unresolved",
}: {
  fileId: string;
  filename: string;
  rawText: string;
  targetSubject: string;
  existingStudents: StudentRecord[];
  settings: SchoolSettings;
  conflictPolicy?: SbaConflictPolicy;
  columnTaskMappings?: Record<number, string>;
  allowFlattenSbaBreakdown?: boolean;
  manualHomonymOverrides?: Record<number, string>;
  included?: boolean;
  detectionSource?: SubjectDetectionSource;
}): MultiSubjectFileParseResult {
  const table = parseTabularText(rawText);
  const existingTasks = targetSubject
    ? resolveSubjectSbaTasks(targetSubject, existingStudents, settings)
    : [];

  if (table.length < 2) {
    return {
      fileId,
      filename,
      rawText,
      targetSubject,
      included,
      detectionSource,
      hasValidTable: false,
      matchedColumns: [],
      unmatchedColumns: [],
      unmappedExistingTasks: existingTasks,
      tasks: existingTasks,
      rows: [],
      matchedStudentCount: 0,
      unmatchedStudentCount: 0,
      unknownStudentRefCount: 0,
      ambiguousHomonymCount: 0,
      duplicateRowCount: 0,
      conflictCount: 0,
      overMaxCount: 0,
      applicableRowCount: 0,
    };
  }

  const isMock = settings.examType === "MOCK";
  const rawHeaders = table[0];
  const normalizedHeaders = rawHeaders.map(normalizeHeader);
  const dataRows = table.slice(1);
  const lookup = buildDetailedStudentLookup(existingStudents);

  const { nameCol: effectiveNameCol, studentRefCol, admissionNoCol } =
    resolveScoreIdentityColumns(normalizedHeaders);

  const isIdentityOrMetadataCol = (idx: number): boolean => {
    if (idx === effectiveNameCol || idx === studentRefCol || idx === admissionNoCol) return true;
    const norm = normalizedHeaders[idx];
    return Boolean(norm && IGNORED_SCORE_METADATA_HEADERS.has(norm));
  };

  const normalizedTargetSubject = targetSubject.trim().toLowerCase();
  const hasActiveSbaBreakdown =
    !isMock &&
    Boolean(targetSubject) &&
    (existingTasks.length > 0 ||
      existingStudents.some((s) =>
        s.subjects.some(
          (sub) =>
            sub.name.trim().toLowerCase() === normalizedTargetSubject &&
            (sub.classScoreComponents?.length ?? 0) > 0,
        ),
      ));

  const taskColMap = new Map<number, ClassScoreComponentConfig>();
  const usedTaskKeys = new Set<string>();
  const matchedColumns: string[] = [];
  const unmatchedColumns: UnmatchedScoreColumn[] = [];
  let directClassCol = -1;
  let directClassHeader = "";
  let examCol = -1;
  let examHeader = "";

  // Apply explicit user column-to-task mappings first so renamed columns claim their target tasks cleanly.
  if (!isMock && columnTaskMappings) {
    rawHeaders.forEach((rawHeader, idx) => {
      if (isIdentityOrMetadataCol(idx)) return;
      const mappedTaskName = columnTaskMappings[idx];
      if (!mappedTaskName) return;
      const mappedTask = existingTasks.find(
        (t) => normalizeComponentNameKey(t.name) === normalizeComponentNameKey(mappedTaskName),
      );
      if (!mappedTask) return;
      const taskKey = normalizeComponentNameKey(mappedTask.name);
      if (usedTaskKeys.has(taskKey)) return;
      usedTaskKeys.add(taskKey);
      taskColMap.set(idx, mappedTask);
      matchedColumns.push(`${rawHeader} -> SBA: ${mappedTask.name}`);
    });
  }

  rawHeaders.forEach((rawHeader, idx) => {
    if (isIdentityOrMetadataCol(idx)) return;
    if (taskColMap.has(idx)) return;

    const norm = normalizedHeaders[idx];
    if (!norm) return;

    if (!isMock) {
      const matchingTask = existingTasks.find(
        (t) =>
          normalizeHeader(t.name) === norm &&
          !usedTaskKeys.has(normalizeComponentNameKey(t.name)),
      );
      if (matchingTask) {
        usedTaskKeys.add(normalizeComponentNameKey(matchingTask.name));
        taskColMap.set(idx, matchingTask);
        matchedColumns.push(`${rawHeader} -> SBA: ${matchingTask.name}`);
        return;
      }
    }

    if (DERIVED_EXPORT_HEADERS.has(norm)) {
      return;
    }

    if (!isMock && DIRECT_CLASS_COLUMN_HEADERS.has(norm)) {
      if (directClassCol === -1) {
        directClassCol = idx;
        directClassHeader = rawHeader;
      }
      return;
    }

    const examHeaders = isMock
      ? [...EXAM_COLUMN_HEADERS, "score", "marks"]
      : [...EXAM_COLUMN_HEADERS, "score"];
    if (examCol === -1 && examHeaders.includes(norm)) {
      examCol = idx;
      examHeader = rawHeader;
      return;
    }

    const hasNumericData = dataRows.some((r) => parseOptionalNumber(r[idx]) !== undefined);
    unmatchedColumns.push({
      colIndex: idx,
      rawHeader,
      cleanedName: cleanTaskNameFromHeader(rawHeader) || rawHeader.trim(),
      headerMaxScore: extractHeaderMaxScore(rawHeader),
      hasNumericData,
    });
  });

  if (examCol >= 0) {
    matchedColumns.push(`${examHeader} -> Exam (/100)`);
  }

  const usingComponentColumns = taskColMap.size > 0;
  const shouldEvaluateDirectClass =
    !isMock && directClassCol >= 0 && !usingComponentColumns;
  const willBlockDirectClassForSbaWarning =
    shouldEvaluateDirectClass && hasActiveSbaBreakdown && !allowFlattenSbaBreakdown;

  if (shouldEvaluateDirectClass && !willBlockDirectClassForSbaWarning) {
    matchedColumns.push(`${directClassHeader} -> Class Score`);
  }

  const unmappedExistingTasks = isMock
    ? []
    : existingTasks.filter((t) => !usedTaskKeys.has(normalizeComponentNameKey(t.name)));

  const rows: MultiSubjectParsedRow[] = [];
  const seenRowKeys = new Set<string>();
  let matchedStudentCount = 0;
  let unmatchedStudentCount = 0;
  let unknownStudentRefCount = 0;
  let ambiguousHomonymCount = 0;
  let duplicateRowCount = 0;
  let conflictCount = 0;
  let overMaxCount = 0;
  let applicableRowCount = 0;
  let directClassAffectedCount = 0;

  for (let rowIndex = 0; rowIndex < dataRows.length; rowIndex++) {
    const cells = dataRows[rowIndex];
    const rawName =
      effectiveNameCol >= 0 ? (cells[effectiveNameCol] ?? "").replace(/\s+/g, " ").trim() : "";
    const studentRef = studentRefCol >= 0 ? (cells[studentRefCol] ?? "").trim() : undefined;
    const admissionNo = admissionNoCol >= 0 ? (cells[admissionNoCol] ?? "").trim() : undefined;
    if (!rawName && !studentRef && !admissionNo) continue;

    let matchStatus: MultiSubjectParsedRow["matchStatus"] = "unmatched";
    let matchMethod: MultiSubjectParsedRow["matchMethod"];
    let unmatchedReason: MultiSubjectParsedRow["unmatchedReason"];
    let matchedStudent: StudentRecord | undefined;
    let ambiguousCandidates: AmbiguousHomonymCandidate[] | undefined;
    let homonymReason: MultiSubjectParsedRow["homonymReason"];

    const manualId = manualHomonymOverrides?.[rowIndex]?.trim().toLowerCase();
    if (manualId && lookup.byId.has(manualId)) {
      matchedStudent = lookup.byId.get(manualId);
      matchStatus = "matched";
      matchMethod = "manual";
    } else {
      const identity = resolveStudentIdentity({
        studentRef,
        admissionNo,
        rawName,
        lookup,
      });
      if (identity.status === "matched") {
        matchedStudent = identity.student;
        matchStatus = "matched";
        matchMethod = identity.method;
      } else if (identity.status === "ambiguous_homonym") {
        matchStatus = "ambiguous_homonym";
        homonymReason = identity.reason;
        ambiguousCandidates = identity.candidates.map((c) => ({
          id: c.id,
          name: c.name,
          admissionNumber: c.admissionNumber,
        }));
      } else {
        unmatchedReason = identity.reason;
      }
    }

    let isDuplicateInFile = false;
    if (matchedStudent) {
      matchedStudentCount++;
      if (seenRowKeys.has(matchedStudent.id)) {
        isDuplicateInFile = true;
        duplicateRowCount++;
      }
      seenRowKeys.add(matchedStudent.id);
    } else if (matchStatus === "ambiguous_homonym") {
      ambiguousHomonymCount++;
    } else if (unmatchedReason === "unknown_student_ref") {
      unknownStudentRefCount++;
    } else {
      unmatchedStudentCount++;
      const unmatchedKey = `unmatched:${normalizeStudentNameKey(rawName || admissionNo || studentRef || "")}`;
      if (seenRowKeys.has(unmatchedKey)) {
        isDuplicateInFile = true;
        duplicateRowCount++;
      }
      seenRowKeys.add(unmatchedKey);
    }

    const isMatchedRow = matchStatus === "matched" && Boolean(matchedStudent);
    const existingSubject = matchedStudent?.subjects.find(
      (s) => s.name === targetSubject || s.name.trim().toLowerCase() === normalizedTargetSubject,
    );

    if (isMatchedRow && shouldEvaluateDirectClass && hasActiveSbaBreakdown) {
      const directVal = parseOptionalNumber(cells[directClassCol]);
      if (
        directVal !== undefined &&
        (existingTasks.length > 0 || (existingSubject?.classScoreComponents?.length ?? 0) > 0)
      ) {
        directClassAffectedCount++;
      }
    }

    let hasWarnings = false;
    let hasOverMaxError = false;
    let hasConflicts = false;
    const componentScores: ParsedSbaComponentPatch[] = [];

    let workingComponents: ClassScoreComponent[] = existingTasks.map((t) => {
      const existingComp = existingSubject?.classScoreComponents?.find(
        (c) => normalizeHeader(c.name) === normalizeHeader(t.name),
      );
      return {
        id: existingComp?.id || t.name,
        name: t.name,
        maxScore: t.maxScore,
        score: Math.min(existingComp?.score ?? 0, t.maxScore),
        category: t.category ?? existingComp?.category,
      };
    });

    const hasExistingComponents = Boolean(
      existingSubject?.classScoreComponents && existingSubject.classScoreComponents.length > 0,
    );
    let computedClassScore =
      !isMock &&
      taskColMap.size > 0 &&
      workingComponents.length > 0 &&
      (hasExistingComponents || (existingSubject?.classScore ?? 0) === 0)
        ? (() => {
            const totalActual = workingComponents.reduce((sum, c) => sum + c.score, 0);
            const totalMax = workingComponents.reduce((sum, c) => sum + c.maxScore, 0);
            return totalMax > 0 ? Math.round((totalActual * settings.classScoreMax) / totalMax) : 0;
          })()
        : (existingSubject?.classScore ?? 0);

    if (!isMock && taskColMap.size > 0) {
      taskColMap.forEach((task, colIdx) => {
        const val = parseOptionalNumber(cells[colIdx]);
        if (val === undefined) return;
        const clamped = val > task.maxScore;
        if (clamped && isMatchedRow) {
          hasWarnings = true;
          hasOverMaxError = true;
          overMaxCount++;
        }
        const clampedVal = Math.min(Math.max(val, 0), task.maxScore);

        const existingComp = existingSubject?.classScoreComponents?.find(
          (c) => normalizeHeader(c.name) === normalizeHeader(task.name),
        );
        const existingScore =
          existingComp && existingComp.score > 0 ? existingComp.score : undefined;
        const isConflict = existingScore !== undefined && existingScore !== clampedVal;
        if (isConflict && isMatchedRow) {
          hasConflicts = true;
          conflictCount++;
        }

        const effectiveVal =
          isConflict && conflictPolicy === "KEEP_EXISTING" && existingScore !== undefined
            ? existingScore
            : clampedVal;

        componentScores.push({
          name: task.name,
          rawScore: val,
          score: clampedVal,
          existingScore,
          maxScore: task.maxScore,
          clamped,
          isConflict,
          isNewTask: false,
          category: task.category,
        });

        const targetComp = workingComponents.find(
          (c) => normalizeHeader(c.name) === normalizeHeader(task.name),
        );
        if (targetComp) {
          const res = updateComponentAndRecalculateClassScore(
            workingComponents,
            targetComp.id,
            effectiveVal,
            settings.classScoreMax,
          );
          workingComponents = res.updatedComponents;
          computedClassScore = res.classScore;
        }
      });
    }

    let directClassScore: MultiSubjectParsedRow["directClassScore"];
    let willFlattenSba = false;
    if (shouldEvaluateDirectClass && !willBlockDirectClassForSbaWarning) {
      const val = parseOptionalNumber(cells[directClassCol]);
      if (val !== undefined) {
        const res = clampDirectClassScore(val, settings.classScoreMax);
        if (res.wasClamped && isMatchedRow) {
          hasWarnings = true;
          hasOverMaxError = true;
          overMaxCount++;
        }
        const existingCls =
          existingSubject && existingSubject.classScore > 0
            ? existingSubject.classScore
            : undefined;
        const isConflict = existingCls !== undefined && existingCls !== res.score;
        if (isConflict && isMatchedRow) {
          hasConflicts = true;
          conflictCount++;
        }
        const keepExisting =
          isConflict && conflictPolicy === "KEEP_EXISTING" && existingCls !== undefined;
        const effectiveCls = keepExisting ? existingCls! : res.score;

        directClassScore = {
          rawScore: val,
          score: res.score,
          existingScore: existingCls,
          clamped: res.wasClamped,
          isConflict,
        };
        computedClassScore = effectiveCls;
        willFlattenSba = hasActiveSbaBreakdown && allowFlattenSbaBreakdown && !keepExisting;
      }
    }

    let examRawScore: MultiSubjectParsedRow["examRawScore"];
    if (examCol >= 0) {
      const val = parseOptionalNumber(cells[examCol]);
      if (val !== undefined) {
        const res = convertExamRawToWeighted(val, settings.examScoreMax);
        if (res.wasClamped && isMatchedRow) {
          hasWarnings = true;
          hasOverMaxError = true;
          overMaxCount++;
        }
        const existingRaw = existingSubject
          ? resolveExamRawScore(existingSubject, settings.examScoreMax)
          : undefined;
        const isConflict =
          existingSubject !== undefined &&
          existingSubject.examScore > 0 &&
          existingSubject.examScore !== res.weightedScore;
        if (isConflict && isMatchedRow) {
          hasConflicts = true;
          conflictCount++;
        }
        const effectiveWeighted =
          isConflict && conflictPolicy === "KEEP_EXISTING" && existingSubject
            ? existingSubject.examScore
            : res.weightedScore;
        const effectiveRaw =
          isConflict && conflictPolicy === "KEEP_EXISTING" && existingRaw !== undefined
            ? existingRaw
            : res.clampedRaw;

        examRawScore = {
          enteredRaw: val,
          raw: effectiveRaw,
          existingRaw,
          weighted: effectiveWeighted,
          clamped: res.wasClamped,
          isConflict,
        };
      }
    }

    const sbaRawSum =
      Math.round(workingComponents.reduce((sum, c) => sum + c.score, 0) * 100) / 100;
    const sbaMaxSum = workingComponents.reduce((sum, c) => sum + c.maxScore, 0);
    const existingExamWeighted = existingSubject?.examScore ?? 0;
    const effectiveExamWeighted =
      examRawScore !== undefined ? examRawScore.weighted : existingExamWeighted;

    const hasApplicableChanges =
      matchStatus === "matched" &&
      (componentScores.length > 0 || directClassScore !== undefined || examRawScore !== undefined);
    if (hasApplicableChanges) {
      applicableRowCount++;
    }

    rows.push({
      rowIndex,
      rawName,
      studentName: matchedStudent
        ? matchedStudent.name
        : stripNameListPrefix(rawName || admissionNo || studentRef || ""),
      studentRef: studentRef || undefined,
      admissionNo: admissionNo || undefined,
      matchStatus,
      matchMethod,
      ...(unmatchedReason ? { unmatchedReason } : {}),
      matchedStudentId: matchedStudent?.id,
      ...(ambiguousCandidates ? { ambiguousCandidates } : {}),
      ...(homonymReason ? { homonymReason } : {}),
      isDuplicateInFile,
      componentScores,
      directClassScore,
      willFlattenSba,
      examRawScore,
      computedClassScore,
      sbaRawSum,
      sbaMaxSum,
      sbaTaskCount: workingComponents.length,
      existingExamWeighted,
      effectiveExamWeighted,
      hasApplicableChanges,
      hasWarnings,
      hasOverMaxError,
      hasConflicts,
    });
  }

  const sbaFlattenWarning: SbaFlattenWarningInfo | undefined =
    shouldEvaluateDirectClass && hasActiveSbaBreakdown && directClassAffectedCount > 0
      ? {
          rawHeader: directClassHeader,
          activeTaskNames: existingTasks.map((t) => t.name),
          affectedStudentCount: directClassAffectedCount,
          isConfirmed: allowFlattenSbaBreakdown,
        }
      : undefined;

  return {
    fileId,
    filename,
    rawText,
    targetSubject,
    included,
    detectionSource,
    hasValidTable: true,
    matchedColumns,
    unmatchedColumns,
    unmappedExistingTasks,
    tasks: existingTasks,
    rows,
    matchedStudentCount,
    unmatchedStudentCount,
    unknownStudentRefCount,
    ambiguousHomonymCount,
    duplicateRowCount,
    conflictCount,
    overMaxCount,
    applicableRowCount,
    ...(sbaFlattenWarning ? { sbaFlattenWarning } : {}),
  };
}

/**
 * Evaluates batch-wide readiness, duplicate-subject conflicts, unresolved subjects, and
 * review counts across all uploaded teacher sheets.
 */
export function evaluateMultiSubjectBatch(
  files: MultiSubjectFileParseResult[],
  allowClampExceeding = false,
): MultiSubjectBatchEvaluation {
  const includedFiles = files.filter((file) => file.included);
  const unresolvedSubjectFileIds: string[] = [];
  const filesBySubject = new Map<string, { displayName: string; items: MultiSubjectFileParseResult[] }>();
  const uniqueMatchedStudentIds = new Set<string>();

  let totalConflictCount = 0;
  let totalOverMaxCount = 0;
  let totalAmbiguousHomonymCount = 0;
  let totalUnmatchedColumnCount = 0;
  let unconfirmedSbaFlattenCount = 0;
  let readySubjectCount = 0;

  for (const file of includedFiles) {
    const trimmedSubject = file.targetSubject.trim();
    if (!trimmedSubject) {
      unresolvedSubjectFileIds.push(file.fileId);
    } else {
      const key = trimmedSubject.toLowerCase();
      const bucket = filesBySubject.get(key) ?? { displayName: trimmedSubject, items: [] };
      bucket.items.push(file);
      filesBySubject.set(key, bucket);
    }

    totalConflictCount += file.conflictCount;
    totalOverMaxCount += file.overMaxCount;
    totalAmbiguousHomonymCount += file.ambiguousHomonymCount;
    totalUnmatchedColumnCount += file.unmatchedColumns.length;
    if (file.sbaFlattenWarning && !file.sbaFlattenWarning.isConfirmed) {
      unconfirmedSbaFlattenCount++;
    }
    if (file.applicableRowCount > 0 && trimmedSubject) {
      readySubjectCount++;
    }

    for (const row of file.rows) {
      if (row.hasApplicableChanges && row.matchedStudentId) {
        uniqueMatchedStudentIds.add(row.matchedStudentId);
      }
    }
  }

  const duplicateSubjectConflicts: DuplicateSubjectConflict[] = [];
  filesBySubject.forEach((bucket) => {
    if (bucket.items.length > 1) {
      duplicateSubjectConflicts.push({
        subjectName: bucket.displayName,
        fileIds: bucket.items.map((item) => item.fileId),
        filenames: bucket.items.map((item) => item.filename),
      });
    }
  });

  const blockingReasons: string[] = [];
  if (includedFiles.length === 0) {
    blockingReasons.push("Select at least one uploaded CSV file to merge.");
  }
  if (unresolvedSubjectFileIds.length > 0) {
    blockingReasons.push(
      `Assign a target subject to ${unresolvedSubjectFileIds.length} unresolved file${
        unresolvedSubjectFileIds.length === 1 ? "" : "s"
      } before applying.`,
    );
  }
  if (duplicateSubjectConflicts.length > 0) {
    blockingReasons.push(
      `Multiple included files target the same subject (${duplicateSubjectConflicts
        .map((c) => c.subjectName)
        .join(", ")}). Uncheck or reassign duplicate files.`,
    );
  }
  if (totalOverMaxCount > 0 && !allowClampExceeding) {
    blockingReasons.push(
      `${totalOverMaxCount} score${
        totalOverMaxCount === 1 ? " exceeds" : "s exceed"
      } the allowed maximum. Enable clamping or fix the CSV before applying.`,
    );
  }
  if (
    includedFiles.length > 0 &&
    unresolvedSubjectFileIds.length === 0 &&
    duplicateSubjectConflicts.length === 0 &&
    uniqueMatchedStudentIds.size === 0
  ) {
    blockingReasons.push("No matched student scores are ready to apply.");
  }

  return {
    files,
    includedFileCount: includedFiles.length,
    readySubjectCount,
    unresolvedSubjectFileIds,
    duplicateSubjectConflicts,
    uniqueMatchedStudentCount: uniqueMatchedStudentIds.size,
    totalConflictCount,
    totalOverMaxCount,
    totalAmbiguousHomonymCount,
    totalUnmatchedColumnCount,
    unconfirmedSbaFlattenCount,
    blockingReasons,
    canApply: blockingReasons.length === 0,
  };
}

function mergeRowIntoSubject({
  existingSubject,
  row,
  tasks,
  subjectName,
  conflictPolicy,
  classScoreMax,
}: {
  existingSubject: SavedSubject | undefined;
  row: MultiSubjectParsedRow;
  tasks: ClassScoreComponentConfig[];
  subjectName: string;
  conflictPolicy: SbaConflictPolicy;
  classScoreMax: number;
}): { updatedSubject: SavedSubject; didFlattenSba: boolean } {
  const baseSubject: SavedSubject = existingSubject
    ? { ...existingSubject }
    : {
        id: crypto.randomUUID(),
        name: subjectName,
        classScore: 0,
        examScore: 0,
      };

  const keepExistingExam = conflictPolicy === "KEEP_EXISTING" && baseSubject.examScore > 0;
  const nextExamScore =
    row.examRawScore !== undefined && !keepExistingExam
      ? row.examRawScore.weighted
      : baseSubject.examScore;
  const nextExamRawScore =
    row.examRawScore !== undefined && !keepExistingExam
      ? nextExamScore > 0
        ? row.examRawScore.raw
        : undefined
      : baseSubject.examRawScore;

  const finalizeSubject = (target: SavedSubject): SavedSubject => {
    const result = { ...target };
    if (nextExamRawScore !== undefined) {
      result.examRawScore = nextExamRawScore;
    } else {
      delete result.examRawScore;
    }
    return result;
  };

  // Exam-only (or held-back direct class) preserves existing SBA components / classScore untouched.
  if (row.componentScores.length === 0 && !row.directClassScore) {
    return {
      updatedSubject: finalizeSubject({
        ...baseSubject,
        examScore: nextExamScore,
      }),
      didFlattenSba: false,
    };
  }

  // Confirmed direct Class Score replaces SBA components cleanly when non-blank and not kept.
  if (row.directClassScore) {
    const liveExistingCls =
      baseSubject.classScore > 0 ? baseSubject.classScore : row.directClassScore.existingScore;
    const keepExistingCls =
      conflictPolicy === "KEEP_EXISTING" &&
      liveExistingCls !== undefined &&
      liveExistingCls > 0;
    const nextClassScore = keepExistingCls ? liveExistingCls! : row.directClassScore.score;

    if (!keepExistingCls && row.willFlattenSba) {
      const flattened = finalizeSubject({
        ...baseSubject,
        classScore: nextClassScore,
        examScore: nextExamScore,
      });
      delete flattened.classScoreComponents;
      return { updatedSubject: flattened, didFlattenSba: true };
    }

    return {
      updatedSubject: finalizeSubject({
        ...baseSubject,
        classScore: nextClassScore,
        examScore: nextExamScore,
      }),
      didFlattenSba: false,
    };
  }

  // Component-level SBA merge
  let nextComponents: ClassScoreComponent[] = baseSubject.classScoreComponents
    ? baseSubject.classScoreComponents.map((c) => {
        const matchingConfig = tasks.find(
          (t) => normalizeComponentNameKey(t.name) === normalizeComponentNameKey(c.name),
        );
        return matchingConfig
          ? {
              ...c,
              maxScore: matchingConfig.maxScore,
              score: Math.min(c.score, matchingConfig.maxScore),
              category: matchingConfig.category ?? c.category,
            }
          : { ...c };
      })
    : tasks.map((t) => ({
        id: crypto.randomUUID(),
        name: t.name,
        score: 0,
        maxScore: t.maxScore,
        category: t.category,
      }));

  for (const task of tasks) {
    const taskKey = normalizeComponentNameKey(task.name);
    if (!nextComponents.some((c) => normalizeComponentNameKey(c.name) === taskKey)) {
      nextComponents.push({
        id: crypto.randomUUID(),
        name: task.name,
        score: 0,
        maxScore: task.maxScore,
        category: task.category,
      });
    }
  }

  let nextClassScore = baseSubject.classScore;
  for (const compPatch of row.componentScores) {
    const patchKey = normalizeComponentNameKey(compPatch.name);
    let target = nextComponents.find((c) => normalizeComponentNameKey(c.name) === patchKey);
    if (!target) {
      target = {
        id: crypto.randomUUID(),
        name: compPatch.name,
        score: 0,
        maxScore: compPatch.maxScore,
        category: compPatch.category,
      };
      nextComponents.push(target);
    }

    const liveExisting = target.score > 0 ? target.score : compPatch.existingScore;
    const shouldKeepExisting =
      conflictPolicy === "KEEP_EXISTING" && liveExisting !== undefined && liveExisting > 0;
    const scoreToApply = shouldKeepExisting ? liveExisting! : compPatch.score;

    const res = updateComponentAndRecalculateClassScore(
      nextComponents,
      target.id,
      scoreToApply,
      classScoreMax,
    );
    nextComponents = res.updatedComponents;
    nextClassScore = res.classScore;
  }

  return {
    updatedSubject: finalizeSubject({
      ...baseSubject,
      classScore: nextClassScore,
      examScore: nextExamScore,
      classScoreComponents: nextComponents,
    }),
    didFlattenSba: false,
  };
}

/**
 * Produces a single atomic merge plan combining all included subject files so the caller can
 * apply every subject update in one `batchUpdateStudents` transaction without mutating inputs.
 */
export function buildMultiSubjectMergePlan({
  batch,
  existingStudents,
  settings,
  conflictPolicy = "OVERWRITE",
}: {
  batch: MultiSubjectBatchEvaluation;
  existingStudents: StudentRecord[];
  settings: SchoolSettings;
  conflictPolicy?: SbaConflictPolicy;
}): MultiSubjectMergePlan {
  const baseById = new Map<string, StudentRecord>(existingStudents.map((s) => [s.id, s]));
  const updatedRecords = new Map<string, StudentRecord>();
  const mergedSubjectsSet = new Set<string>();
  const flattenedSubjectsSet = new Set<string>();
  let appliedFileCount = 0;

  for (const file of batch.files) {
    if (!file.included || !file.targetSubject.trim()) continue;
    const subjectName = file.targetSubject.trim();
    const normalizedSubject = subjectName.toLowerCase();
    let fileAppliedAny = false;

    for (const row of file.rows) {
      if (!row.hasApplicableChanges || !row.matchedStudentId) continue;
      const currentStudent = updatedRecords.get(row.matchedStudentId) ?? baseById.get(row.matchedStudentId);
      if (!currentStudent) continue;

      const existingSub = currentStudent.subjects.find(
        (s) => s.name === subjectName || s.name.trim().toLowerCase() === normalizedSubject,
      );
      const { updatedSubject, didFlattenSba } = mergeRowIntoSubject({
        existingSubject: existingSub,
        row,
        tasks: file.tasks,
        subjectName,
        conflictPolicy,
        classScoreMax: settings.classScoreMax,
      });

      const nextSubjects = existingSub
        ? currentStudent.subjects.map((s) =>
            s === existingSub || (existingSub.id && s.id === existingSub.id) ? updatedSubject : s,
          )
        : [...currentStudent.subjects, updatedSubject];

      updatedRecords.set(currentStudent.id, {
        ...currentStudent,
        subjects: nextSubjects,
      });
      fileAppliedAny = true;
      if (didFlattenSba) {
        flattenedSubjectsSet.add(subjectName);
      }
    }

    if (fileAppliedAny) {
      appliedFileCount++;
      mergedSubjectsSet.add(subjectName);
    }
  }

  return {
    updatedRecords,
    updatedStudentCount: updatedRecords.size,
    mergedSubjects: Array.from(mergedSubjectsSet),
    appliedFileCount,
    flattenedSubjects: Array.from(flattenedSubjectsSet),
  };
}
