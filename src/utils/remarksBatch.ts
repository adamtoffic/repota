import type { SchoolSettings, StudentRecord } from "../types";
import { processStudent } from "./gradeCalculator";
import { hasNoScoresEntered } from "./studentValidation";
import {
  generateTeacherRemark,
  getRandomConductTrait,
  getRandomInterest,
} from "./remarkGenerator";

export interface AutoRemarksBatchOptions {
  /** `"fill_empty"` preserves existing remarks/traits; `"overwrite_all"` regenerates all scored students. */
  mode?: "fill_empty" | "overwrite_all";
  /** Include concise subject-strength / focus-area insights inside teacher remarks (default: `true`). */
  includeSubjectInsights?: boolean;
  /** Populate empty (or all, in `"overwrite_all"` mode) Conduct & Interest fields (default: `true`). */
  includeConductAndInterest?: boolean;
  /** Skip students with zero entered scores instead of writing low-performance remarks (default: `true`). */
  skipUnscored?: boolean;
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

/**
 * Generates context-aware, class-deduplicated `teacherRemark`, `conduct`, and `interest` values
 * across `students` without mutating inputs, returning both updated records and an undo summary.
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

  // Pre-seed class-wide exclusion lists with preserved entries so newly generated remarks don't duplicate them.
  const usedTeacherRemarks: string[] = [];
  const usedConducts: string[] = [];
  const usedInterests: string[] = [];

  if (mode === "fill_empty") {
    for (const stu of students) {
      if (stu.teacherRemark?.trim()) usedTeacherRemarks.push(stu.teacherRemark.trim());
      if (stu.conduct?.trim()) usedConducts.push(stu.conduct.trim());
      if (stu.interest?.trim()) usedInterests.push(stu.interest.trim());
    }
  }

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
      teacherRemark = generateTeacherRemark(
        processed,
        student.attendancePresent,
        totalAttendanceDays,
        settings.level,
        usedTeacherRemarks,
        {
          className: student.className || settings.className,
          examType: settings.examType,
          schoolType: settings.schoolType,
          includeSubjectInsights,
        },
      );
      usedTeacherRemarks.push(teacherRemark);
    } else {
      preservedCount += 1;
    }

    let conduct = student.conduct;
    let interest = student.interest;
    if (includeConductAndInterest) {
      if (mode === "overwrite_all" || !student.conduct?.trim()) {
        conduct = getRandomConductTrait(usedConducts, {
          level: settings.level,
          schoolType: settings.schoolType,
          averageScore: processed.averageScore,
          attendancePct,
        });
        usedConducts.push(conduct);
      }
      if (mode === "overwrite_all" || !student.interest?.trim()) {
        interest = getRandomInterest(usedInterests, {
          level: settings.level,
          schoolType: settings.schoolType,
          region: settings.region,
        });
        usedInterests.push(interest);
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
