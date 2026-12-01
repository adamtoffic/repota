import type {
  ClassScoreComponentConfig,
  ExamType,
  SavedSubject,
  SchoolSettings,
  StudentRecord,
} from "../../types";
import {
  deriveLibraryFromSubjectMap,
  normalizeTaskKey,
  reconcileStudentsWithSbaConfig,
} from "../../utils/sbaReconciliation";
import { hasNoScoresEntered } from "../../utils/studentValidation";

function clearStudentSubjectScores(student: StudentRecord): StudentRecord {
  return {
    ...student,
    subjects: student.subjects.map((sub) => {
      const cleared: SavedSubject = {
        ...sub,
        classScore: 0,
        examScore: 0,
        classScoreComponents: sub.classScoreComponents
          ? sub.classScoreComponents.map((comp) => ({
              ...comp,
              score: 0,
            }))
          : undefined,
      };
      delete cleared.savedDirectClassScore;
      delete cleared.savedDirectClassScoreMax;
      delete cleared.examRawScore;
      return cleared;
    }),
  };
}

export function clearAllStudentScoresData(students: StudentRecord[]): StudentRecord[] {
  return students.map(clearStudentSubjectScores);
}

export function clearSingleStudentScoresData(
  students: StudentRecord[],
  id: string,
): StudentRecord[] {
  return students.map((student) =>
    student.id === id ? clearStudentSubjectScores(student) : student,
  );
}

export function filterActiveNonPendingStudents(students: StudentRecord[]): {
  activeStudents: StudentRecord[];
  removedCount: number;
} {
  const activeStudents = students.filter((s) => !hasNoScoresEntered(s));
  return {
    activeStudents,
    removedCount: students.length - activeStudents.length,
  };
}

export function removeAllPhotosFromStudents(students: StudentRecord[]): {
  nextStudents: StudentRecord[];
  removedCount: number;
} {
  let removedCount = 0;
  const nextStudents = students.map((student) => {
    if (!student.pictureUrl) return student;
    removedCount += 1;
    return { ...student, pictureUrl: undefined };
  });
  return { nextStudents, removedCount };
}

export function updateStudentsClassName(
  students: StudentRecord[],
  newClassName: string,
): StudentRecord[] {
  return students.map((s) => ({ ...s, className: newClassName }));
}

export function detectStudentComponentMismatches(
  students: StudentRecord[],
  settings: SchoolSettings,
): { hasOutdated: boolean; hasMissing: boolean } {
  const { subjectComponentMap, examType } = settings;
  if (examType === "MOCK") {
    return { hasOutdated: false, hasMissing: false };
  }

  const map = subjectComponentMap ?? {};
  let hasOutdated = false;
  let hasMissing = false;

  for (const student of students) {
    for (const subject of student.subjects) {
      const settingsComponents = map[subject.name] || [];
      const currentComponents = subject.classScoreComponents || [];

      if (settingsComponents.length > 0 && currentComponents.length === 0) {
        hasMissing = true;
      }

      for (const config of settingsComponents) {
        const existing = currentComponents.find(
          (c) => normalizeTaskKey(c.name) === normalizeTaskKey(config.name),
        );
        if (!existing) {
          hasMissing = true;
        } else if (
          existing.maxScore !== config.maxScore ||
          (config.category !== undefined && existing.category !== config.category)
        ) {
          hasOutdated = true;
        }
      }

      for (const current of currentComponents) {
        if (
          !settingsComponents.some(
            (config) => normalizeTaskKey(config.name) === normalizeTaskKey(current.name),
          )
        ) {
          hasOutdated = true;
        }
      }

      if (hasOutdated && hasMissing) {
        return { hasOutdated, hasMissing };
      }
    }
  }

  return { hasOutdated, hasMissing };
}

/**
 * Returns `true` when at least one student is missing a subject from `settings.defaultSubjects`
 * or has SBA task definitions out of sync with `settings.subjectComponentMap`.
 */
export function needsClassSubjectsOrSbaSync(
  students: StudentRecord[],
  settings: SchoolSettings,
): boolean {
  if (students.length === 0) return false;
  const masterList = settings.defaultSubjects || [];

  for (const student of students) {
    if (masterList.some((name) => !student.subjects.some((sub) => sub.name === name))) {
      return true;
    }
  }

  const { hasOutdated, hasMissing } = detectStudentComponentMismatches(students, settings);
  return hasOutdated || hasMissing;
}

export function syncClassSubjectsAndSbaData(
  students: StudentRecord[],
  settings: SchoolSettings,
): {
  nextStudents: StudentRecord[];
  subjectsAddedCount: number;
  modifiedStudentCount: number;
} {
  const masterList = settings.defaultSubjects || [];
  let subjectsAddedCount = 0;

  const withAddedSubjects = students.map((student) => {
    const missing = masterList.filter(
      (name) => !student.subjects.some((sub) => sub.name === name),
    );
    if (missing.length === 0) return student;
    subjectsAddedCount += missing.length;
    const additions: SavedSubject[] = missing.map((name) => ({
      id: crypto.randomUUID(),
      name,
      classScore: 0,
      examScore: 0,
      ...(settings.examType !== "MOCK" && settings.subjectComponentMap?.[name]?.length
        ? {
            classScoreComponents: settings.subjectComponentMap[name].map((task) => ({
              id: crypto.randomUUID(),
              name: task.name,
              score: 0,
              maxScore: task.maxScore,
              category: task.category,
            })),
          }
        : {}),
    }));
    return { ...student, subjects: [...student.subjects, ...additions] };
  });

  const { students: reconciled, modifiedStudentCount } = reconcileStudentsWithSbaConfig(
    withAddedSubjects,
    settings,
    { onClearTasks: "preserve_class_score" },
  );

  return {
    nextStudents: reconciled,
    subjectsAddedCount,
    modifiedStudentCount,
  };
}

export function normalizeSbaConfigSettings(rawNext: SchoolSettings): SchoolSettings {
  const nextMap = rawNext.subjectComponentMap ?? {};
  return {
    ...rawNext,
    subjectComponentMap: nextMap,
    componentLibrary: deriveLibraryFromSubjectMap(nextMap, rawNext.componentLibrary),
  };
}

export function normalizeAssessmentWeightSettings(
  prevSettings: SchoolSettings,
  nextClassScoreMax: number,
  nextExamScoreMax: number,
  explicitExamType?: ExamType,
): {
  nextSettings: SchoolSettings;
  clampedClass: number;
  clampedExam: number;
  nextExamType: ExamType;
  shouldRescale: boolean;
} {
  const nextExamType = explicitExamType ?? prevSettings.examType ?? "TERMLY";
  const rawClass = Number.isFinite(nextClassScoreMax)
    ? nextClassScoreMax
    : Number.isFinite(nextExamScoreMax)
      ? 100 - nextExamScoreMax
      : 50;
  const clampedClass =
    nextExamType === "MOCK" ? 0 : Math.min(90, Math.max(1, Math.round(rawClass)));
  const clampedExam = nextExamType === "MOCK" ? 100 : 100 - clampedClass;

  const nextSettings: SchoolSettings = {
    ...prevSettings,
    examType: nextExamType,
    classScoreMax: clampedClass,
    examScoreMax: clampedExam,
  };

  const weightsChanged =
    prevSettings.classScoreMax !== clampedClass ||
    prevSettings.examScoreMax !== clampedExam;
  const shouldRescale = weightsChanged || prevSettings.examType !== nextExamType;

  return {
    nextSettings,
    clampedClass,
    clampedExam,
    nextExamType,
    shouldRescale,
  };
}

const LEVEL_CORE_RENAME_PAIRS: Record<string, string> = {
  Mathematics: "Core Mathematics",
  "Core Mathematics": "Mathematics",
  Science: "Integrated Science",
  "Integrated Science": "Science",
};

/**
 * Retains SBA component definitions whose subject exists in `newDefaultSubjects`,
 * carrying over `Mathematics` <-> `Core Mathematics` and `Science` <-> `Integrated Science`
 * configs across `JHS` <-> `SHS` level transitions.
 */
export function pruneSubjectComponentMapForLevel(
  prevMap: Record<string, ClassScoreComponentConfig[]> | undefined,
  newDefaultSubjects: string[],
): Record<string, ClassScoreComponentConfig[]> {
  const source = prevMap ?? {};
  const pruned: Record<string, ClassScoreComponentConfig[]> = {};

  for (const subject of newDefaultSubjects) {
    if (source[subject]) {
      pruned[subject] = source[subject];
      continue;
    }
    const counterpart = LEVEL_CORE_RENAME_PAIRS[subject];
    if (counterpart && source[counterpart]) {
      pruned[subject] = source[counterpart];
    }
  }

  return pruned;
}

/**
 * Reconciles every student's `subjects` list to `newDefaultSubjects` after a School Level change:
 * - Preserves shared subjects and safe `JHS` <-> `SHS` core renames (`Mathematics` <-> `Core Mathematics`,
 *   `Science` <-> `Integrated Science`) along with all entered scores and SBA components.
 * - Appends new-level subjects initialized to `0` (with configured SBA tasks when non-`MOCK`).
 * - Drops obsolete subjects from the previous level that are absent from `newDefaultSubjects`.
 */
export function reconcileStudentsForLevelChange(
  students: StudentRecord[],
  newDefaultSubjects: string[],
  settings: Pick<SchoolSettings, "examType" | "subjectComponentMap">,
): StudentRecord[] {
  return students.map((student) => {
    const byName = new Map(student.subjects.map((sub) => [sub.name, sub]));

    const nextSubjects: SavedSubject[] = newDefaultSubjects.map((targetName) => {
      const existing =
        byName.get(targetName) ??
        (LEVEL_CORE_RENAME_PAIRS[targetName]
          ? byName.get(LEVEL_CORE_RENAME_PAIRS[targetName])
          : undefined);

      if (existing) {
        return {
          ...existing,
          name: targetName,
          ...(existing.classScoreComponents
            ? {
                classScoreComponents: existing.classScoreComponents.map((comp) => ({ ...comp })),
              }
            : {}),
        };
      }

      const configuredTasks = settings.subjectComponentMap?.[targetName];
      return {
        id: crypto.randomUUID(),
        name: targetName,
        classScore: 0,
        examScore: 0,
        ...(settings.examType !== "MOCK" && configuredTasks && configuredTasks.length > 0
          ? {
              classScoreComponents: configuredTasks.map((task) => ({
                id: crypto.randomUUID(),
                name: task.name,
                score: 0,
                maxScore: task.maxScore,
                category: task.category,
              })),
            }
          : {}),
      };
    });

    return {
      ...student,
      subjects: nextSubjects,
    };
  });
}

/**
 * Removes `subjectName` from every student record without mutating input arrays.
 */
export function removeSubjectFromStudents(
  students: StudentRecord[],
  subjectName: string,
): { nextStudents: StudentRecord[]; affectedCount: number } {
  let affectedCount = 0;
  const nextStudents = students.map((student) => {
    const filtered = student.subjects.filter((sub) => sub.name !== subjectName);
    if (filtered.length === student.subjects.length) {
      return student;
    }
    affectedCount += 1;
    return {
      ...student,
      subjects: filtered,
    };
  });

  return { nextStudents, affectedCount };
}
