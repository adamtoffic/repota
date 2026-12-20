import type { SchoolSettings, StudentRecord } from "../types";
import { processStudent } from "./gradeCalculator";
import { hasNoScoresEntered } from "./studentValidation";
import {
  generateTeacherRemark,
  getRandomConductTrait,
  getRandomInterest,
} from "./remarkGenerator";

export interface ExternalRemarksExclude {
  teacherRemarks?: readonly string[];
  conducts?: readonly string[];
  interests?: readonly string[];
}

export interface AutoRemarksBatchOptions {
  /** `"fill_empty"` preserves existing remarks/traits; `"overwrite_all"` regenerates all scored students. */
  mode?: "fill_empty" | "overwrite_all";
  /** Include concise subject-strength / focus-area / SBA-vs-Exam insights inside teacher remarks (default: `true`). */
  includeSubjectInsights?: boolean;
  /** Populate empty (or all, in `"overwrite_all"` mode) Conduct & Interest fields (default: `true`). */
  includeConductAndInterest?: boolean;
  /** Skip students with zero entered scores instead of writing low-performance remarks (default: `true`). */
  skipUnscored?: boolean;
  /** Optional sibling-class remarks/conduct/interests to avoid repeating across streams in the same school. */
  externalExclude?: ExternalRemarksExclude;
  /** Optional map of `studentId -> prior-term remarks` so a student never repeats their Term 1 remark in Term 2. */
  priorRemarksByStudentId?: Record<string, readonly string[]>;
  /** Optional map of `studentId -> prior-term conducts` so a student never repeats their Term 1 conduct in Term 2. */
  priorConductsByStudentId?: Record<string, readonly string[]>;
}

export interface AutoRemarksPreviousSnapshotItem {
  id: string;
  teacherRemark?: string;
  conduct?: string;
  interest?: string;
}

export interface AutoRemarksBatchResult {
  students: StudentRecord[];
  updatedCount: number;
  skippedUnscoredCount: number;
  preservedCount: number;
  previousSnapshot: AutoRemarksPreviousSnapshotItem[];
}

function mergeUniqueStrings(
  primary: readonly string[],
  secondary: readonly string[] = [],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of primary) {
    const val = raw?.trim();
    if (val && !seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  for (const raw of secondary) {
    const val = raw?.trim();
    if (val && !seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}

/**
 * Generates context-aware, class- and cross-stream-deduplicated `teacherRemark`, `conduct`,
 * and `interest` values across `students` without mutating inputs, returning an undo summary.
 * Class-local exclusions always stay intact; sibling-class and prior-term exclusions prevent repeats
 * across parallel streams (e.g., `JHS 1A/1B/1C`) and consecutive terms (`Term 1 -> Term 2 -> Term 3`).
 */
export function applyAutoRemarksWithSummary(
  students: StudentRecord[],
  settings: SchoolSettings,
  onProgress?: (current: number, total: number) => void,
  options: AutoRemarksBatchOptions = {},
): AutoRemarksBatchResult {
  const mode = options.mode ?? "fill_empty";
  const includeSubjectInsights = options.includeSubjectInsights ?? true;
  const includeConductAndInterest = options.includeConductAndInterest ?? true;
  const skipUnscored = options.skipUnscored ?? true;

  const total = students.length;
  const totalAttendanceDays = settings.totalAttendanceDays ?? 0;

  const classUsedTeacherRemarks: string[] = [];
  const classUsedConducts: string[] = [];
  const classUsedInterests: string[] = [];

  if (mode === "fill_empty") {
    for (const stu of students) {
      if (stu.teacherRemark?.trim()) classUsedTeacherRemarks.push(stu.teacherRemark.trim());
      if (stu.conduct?.trim()) classUsedConducts.push(stu.conduct.trim());
      if (stu.interest?.trim()) classUsedInterests.push(stu.interest.trim());
    }
  }

  const externalRemarks = options.externalExclude?.teacherRemarks ?? [];
  const externalConducts = options.externalExclude?.conducts ?? [];
  const externalInterests = options.externalExclude?.interests ?? [];
  const priorByStudent = options.priorRemarksByStudentId ?? {};
  const priorConductsByStudent = options.priorConductsByStudentId ?? {};

  let updatedCount = 0;
  let skippedUnscoredCount = 0;
  let preservedCount = 0;
  const previousSnapshot: AutoRemarksPreviousSnapshotItem[] = [];

  const updatedStudents = students.map((student, index) => {
    const isUnscored = hasNoScoresEntered(student);
    if (skipUnscored && isUnscored) {
      skippedUnscoredCount += 1;
      if (onProgress) {
        queueMicrotask(() => onProgress(index + 1, total));
      }
      return student;
    }

    const processed = processStudent(student, settings.level);
    const attendancePct =
      student.attendancePresent !== undefined && totalAttendanceDays > 0
        ? (student.attendancePresent / totalAttendanceDays) * 100
        : undefined;

    let teacherRemark = student.teacherRemark;
    if (mode === "overwrite_all" || !student.teacherRemark?.trim()) {
      const priorRemarks = priorByStudent[student.id] ?? [];
      const primaryTeacherExclude = mergeUniqueStrings(classUsedTeacherRemarks, priorRemarks);

      teacherRemark = generateTeacherRemark(
        processed,
        student.attendancePresent,
        totalAttendanceDays,
        settings.level,
        primaryTeacherExclude,
        {
          className: student.className || settings.className,
          examType: settings.examType,
          schoolType: settings.schoolType,
          classScoreMax: settings.classScoreMax,
          examScoreMax: settings.examScoreMax,
          includeSubjectInsights,
          secondaryExclude: externalRemarks,
        },
      );
      classUsedTeacherRemarks.push(teacherRemark);
    } else {
      preservedCount += 1;
    }

    let conduct = student.conduct;
    let interest = student.interest;
    if (includeConductAndInterest) {
      if (mode === "overwrite_all" || !student.conduct?.trim()) {
        const priorConducts = priorConductsByStudent[student.id] ?? [];
        const primaryConductExclude = mergeUniqueStrings(classUsedConducts, priorConducts);
        conduct = getRandomConductTrait(primaryConductExclude, {
          level: settings.level,
          schoolType: settings.schoolType,
          averageScore: processed.averageScore,
          attendancePct,
          secondaryExclude: externalConducts,
        });
        classUsedConducts.push(conduct);
      }
      if (mode === "overwrite_all" || !student.interest?.trim()) {
        interest = getRandomInterest(classUsedInterests, {
          level: settings.level,
          schoolType: settings.schoolType,
          region: settings.region,
          secondaryExclude: externalInterests,
        });
        classUsedInterests.push(interest);
      }
    }

    if (
      teacherRemark !== student.teacherRemark ||
      conduct !== student.conduct ||
      interest !== student.interest
    ) {
      updatedCount += 1;
      previousSnapshot.push({
        id: student.id,
        teacherRemark: student.teacherRemark,
        conduct: student.conduct,
        interest: student.interest,
      });
    }

    if (onProgress) {
      queueMicrotask(() => onProgress(index + 1, total));
    }

    return {
      ...student,
      teacherRemark,
      conduct,
      interest,
    };
  });

  return {
    students: updatedStudents,
    updatedCount,
    skippedUnscoredCount,
    preservedCount,
    previousSnapshot,
  };
}

/**
 * Populates unique varied `teacherRemark` strings and context-filtered `conduct` / `interest`
 * values across `students` without mutating inputs, optionally reporting incremental progress.
 */
export function applyAutoRemarksToStudents(
  students: StudentRecord[],
  settings: SchoolSettings,
  onProgress?: (current: number, total: number) => void,
  options?: AutoRemarksBatchOptions,
): StudentRecord[] {
  return applyAutoRemarksWithSummary(students, settings, onProgress, options).students;
}
