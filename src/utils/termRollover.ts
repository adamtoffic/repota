import type {
  AcademicPeriod,
  ClassWorkspaceMeta,
  ExamType,
  SavedSubject,
  SchoolLevel,
  SchoolSettings,
  StudentRecord,
  WorkspaceIndex,
} from "../types";
import { stripDerivedStudentFields } from "./studentSanitizer";

export type RolloverMode = "next_term" | "promote_class";

export type StudentPromotionCategory =
  | "promoted"
  | "probation"
  | "repeated"
  | "withdrawn"
  | "unset";

export interface NextTermTransition {
  nextTerm: AcademicPeriod;
  nextAcademicYear: string;
  isEndOfYear: boolean;
  periodSystem: "term" | "semester";
}

export interface PromotedClassNameSuggestion {
  suggestedName: string;
  isTerminalYear: boolean;
  terminalNote?: string;
}

export interface TermRolloverOptions {
  mode: RolloverMode;
  /** Must include the active class; `promote_class` only supports `[activeClassId]`. */
  targetClassIds: string[];
  targetTerm: AcademicPeriod;
  targetAcademicYear: string;
  /** Required when `mode === "promote_class"`; updates active class name and student `className`. */
  targetClassName?: string;
  /** Optional `YYYY-MM-DD` date for the new term's `nextTermStarts` (`""` clears stale prior date). */
  nextTermStarts?: string;
  /** Optional custom snapshot label for the active class; sibling classes use `buildDefaultSnapshotLabel`. */
  activeSnapshotLabel?: string;
  /** Promote-class filter: exclude students whose `promotionStatus` classifies as `"repeated"`. */
  excludeRepeated?: boolean;
  /** Promote-class filter: exclude students whose `promotionStatus` classifies as `"withdrawn"`. */
  excludeWithdrawn?: boolean;
  /**
   * For `PRIVATE` schools: when `true` (default), preserves positive `feeArrears` balances;
   * when `false`, clears `feeArrears`. Non-`PRIVATE` schools always clear `feeArrears`.
   */
  carryForwardFeeArrears?: boolean;
}

export interface TermRolloverClassSummary {
  classId: string;
  previousName: string;
  nextName: string;
  previousTerm: AcademicPeriod;
  nextTerm: AcademicPeriod;
  previousAcademicYear: string;
  nextAcademicYear: string;
  studentsKept: number;
  studentsExcluded: number;
  snapshotId: string;
}

export interface TermRolloverUndoClassState {
  classId: string;
  students: StudentRecord[];
  settings: SchoolSettings;
}

export interface TermRolloverUndoSnapshot {
  activeClassId: string;
  workspaceIndex: WorkspaceIndex;
  classes: TermRolloverUndoClassState[];
  createdSnapshotIds: string[];
}

export interface TermRolloverResult {
  ok: boolean;
  error?: string;
  rolledOverClasses: TermRolloverClassSummary[];
  savedSnapshotIds: string[];
  totalStudentsKept: number;
  totalStudentsExcluded: number;
  undoSnapshot?: TermRolloverUndoSnapshot;
}

export interface MultiClassRolloverEligibility {
  classMeta: ClassWorkspaceMeta;
  eligible: boolean;
  reason?: string;
}

export function incrementAcademicYear(academicYear: string): string {
  const trimmed = academicYear.trim();
  const fullMatch = /^(\d{4})\s*\/\s*(\d{4})$/.exec(trimmed);
  if (fullMatch) {
    const start = Number(fullMatch[1]);
    const end = Number(fullMatch[2]);
    return `${start + 1}/${end + 1}`;
  }

  const shortMatch = /^(\d{4})\s*\/\s*(\d{2})$/.exec(trimmed);
  if (shortMatch) {
    const start = Number(shortMatch[1]);
    const shortEnd = Number(shortMatch[2]);
    return `${start + 1}/${String((shortEnd + 1) % 100).padStart(2, "0")}`;
  }

  return trimmed;
}

/**
 * Validates `YYYY/YYYY` academic-year format matching `schoolSettingsSchema` (`end === start + 1`).
 */
export function validateRolloverAcademicYear(academicYear: string): string | null {
  const trimmed = academicYear.trim();
  const match = /^(\d{4})\/(\d{4})$/.exec(trimmed);
  if (!match) {
    return "Academic year must be in format YYYY/YYYY (e.g. 2026/2027).";
  }
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (end !== start + 1) {
    return "End year must be start year + 1.";
  }
  return null;
}

/**
 * Prevents accidental no-op rollovers that would wipe scores without advancing term, year, or class.
 */
export function validateRolloverTransition({
  mode,
  currentTerm,
  currentAcademicYear,
  currentClassName,
  targetTerm,
  targetAcademicYear,
  targetClassName,
}: {
  mode: RolloverMode;
  currentTerm: AcademicPeriod;
  currentAcademicYear: string;
  currentClassName: string;
  targetTerm: AcademicPeriod;
  targetAcademicYear: string;
  targetClassName?: string;
}): string | null {
  const yearError = validateRolloverAcademicYear(targetAcademicYear);
  if (yearError) return yearError;

  const curYear = currentAcademicYear.trim();
  const nextYear = targetAcademicYear.trim();

  if (mode === "next_term") {
    if (targetTerm === currentTerm && nextYear === curYear) {
      return 'Choose a different target term or academic year to roll over (use "Clear All Scores" if you only want to reset the current term).';
    }
    return null;
  }

  const trimmedTargetClass = (targetClassName ?? "").trim();
  if (!trimmedTargetClass) {
    return "Enter the next class name before continuing.";
  }
  if (trimmedTargetClass.length > 50) {
    return "Class name must be 50 characters or fewer.";
  }
  const curClass = currentClassName.trim().toLowerCase();
  const nextClass = trimmedTargetClass.toLowerCase();
  if (targetTerm === currentTerm && nextYear === curYear && nextClass === curClass) {
    return 'Promotion must change the class name, academic year, or term (use "Clear All Scores" if you only want to reset the current term).';
  }
  return null;
}

export function getPeriodSystem(term: AcademicPeriod): "term" | "semester" {
  return term === "First Semester" || term === "Second Semester" ? "semester" : "term";
}

export function getNextTermTransition(
  currentTerm: AcademicPeriod,
  currentAcademicYear: string,
): NextTermTransition {
  const trimmedYear = currentAcademicYear.trim();
  switch (currentTerm) {
    case "First Term":
      return {
        nextTerm: "Second Term",
        nextAcademicYear: trimmedYear,
        isEndOfYear: false,
        periodSystem: "term",
      };
    case "Second Term":
      return {
        nextTerm: "Third Term",
        nextAcademicYear: trimmedYear,
        isEndOfYear: false,
        periodSystem: "term",
      };
    case "Third Term":
      return {
        nextTerm: "First Term",
        nextAcademicYear: incrementAcademicYear(trimmedYear),
        isEndOfYear: true,
        periodSystem: "term",
      };
    case "First Semester":
      return {
        nextTerm: "Second Semester",
        nextAcademicYear: trimmedYear,
        isEndOfYear: false,
        periodSystem: "semester",
      };
    case "Second Semester":
      return {
        nextTerm: "First Semester",
        nextAcademicYear: incrementAcademicYear(trimmedYear),
        isEndOfYear: true,
        periodSystem: "semester",
      };
  }
}

/**
 * Suggests the promoted next-year class name while preserving stream tags and Ghanaian naming
 * style (`JHS 1A` -> `JHS 2A`, `BS 7B` -> `BS 8B`, `P4 Gold` -> `P5 Gold`, `SHS 1 Science A` -> `SHS 2 Science A`).
 * Terminal years (`JHS 3`, `Basic 9`, `SHS 3`, `Class 6`, `KG 2`) return `isTerminalYear: true`.
 */
export function suggestPromotedClassName(
  className: string,
  schoolLevel?: SchoolLevel,
): PromotedClassNameSuggestion {
  const trimmed = className.replace(/\s+/g, " ").trim();
  if (!trimmed) {
    return { suggestedName: "", isTerminalYear: false };
  }

  // Creche / Nursery / KG 1-2
  const crecheMatch = /^(?:cr[eè]che)\b(.*)$/i.exec(trimmed);
  if (crecheMatch) {
    const suffix = crecheMatch[1] ?? "";
    return {
      suggestedName: `Nursery 1${suffix}`,
      isTerminalYear: false,
    };
  }

  const nurseryNumMatch = /^(?:nursery|nur)\s*([12])(?![0-9])(.*)$/i.exec(trimmed);
  if (nurseryNumMatch) {
    const num = Number(nurseryNumMatch[1]);
    const suffix = nurseryNumMatch[2] ?? "";
    if (num === 1) {
      return {
        suggestedName: `${trimmed.replace(/1(?![0-9])/, "2")}`,
        isTerminalYear: false,
      };
    }
    return {
      suggestedName: `KG 1${suffix}`,
      isTerminalYear: false,
    };
  }

  const bareNurseryMatch = /^(?:nursery|nur)\b(.*)$/i.exec(trimmed);
  if (bareNurseryMatch) {
    const suffix = bareNurseryMatch[1] ?? "";
    return {
      suggestedName: `KG 1${suffix}`,
      isTerminalYear: false,
    };
  }

  const kgMatch = /^((?:k\.?\s*g\.?|kindergarten)\s*)([12])(?![0-9])(.*)$/i.exec(trimmed);
  if (kgMatch) {
    const year = Number(kgMatch[2]);
    if (year >= 2) {
      return {
        suggestedName: "",
        isTerminalYear: true,
        terminalNote:
          "KG 2 is the final Kindergarten year. Enter the next class name manually (and update School Level to PRIMARY in Settings if advancing to Class 1).",
      };
    }
    return {
      suggestedName: `${kgMatch[1]}${year + 1}${kgMatch[3]}`,
      isTerminalYear: false,
    };
  }

  // SHS / SSS 1-3
  const shsMatch = /^((?:s\.?\s*h\.?\s*s\.?|s\.?\s*s\.?\s*s\.?)\s*)([1-3])(?![0-9])(.*)$/i.exec(
    trimmed,
  );
  if (shsMatch) {
    const year = Number(shsMatch[2]);
    if (year >= 3) {
      return {
        suggestedName: "",
        isTerminalYear: true,
        terminalNote:
          "SHS 3 is the final Senior High year (graduating cohort). Enter a target class name manually only if reassigning this workspace.",
      };
    }
    return {
      suggestedName: `${shsMatch[1]}${year + 1}${shsMatch[3]}`,
      isTerminalYear: false,
    };
  }

  // JHS / JSS 1-3
  const jhsMatch = /^((?:j\.?\s*h\.?\s*s\.?|j\.?\s*s\.?\s*s\.?)\s*)([1-3])(?![0-9])(.*)$/i.exec(
    trimmed,
  );
  if (jhsMatch) {
    const year = Number(jhsMatch[2]);
    if (year >= 3) {
      return {
        suggestedName: "",
        isTerminalYear: true,
        terminalNote:
          "JHS 3 is the final Junior High year (BECE graduating cohort). Enter a target class name manually only if reassigning this workspace.",
      };
    }
    return {
      suggestedName: `${jhsMatch[1]}${year + 1}${jhsMatch[3]}`,
      isTerminalYear: false,
    };
  }

  // Basic / BS / B.S. / B 1-9
  const basicMatch = /^((?:basic|b\.?\s*s\.?|b)\s*)([1-9])(?![0-9])(.*)$/i.exec(trimmed);
  if (basicMatch) {
    const basicNum = Number(basicMatch[2]);
    if (basicNum === 6) {
      return {
        suggestedName: "",
        isTerminalYear: true,
        terminalNote:
          "Basic 6 is the final Primary year. Enter a target class name manually (and update School Level to JHS in Settings if advancing to Basic 7 / JHS 1).",
      };
    }
    if (basicNum >= 9) {
      return {
        suggestedName: "",
        isTerminalYear: true,
        terminalNote:
          "Basic 9 is the final Junior High year (BECE graduating cohort). Enter a target class name manually only if reassigning this workspace.",
      };
    }
    return {
      suggestedName: `${basicMatch[1]}${basicNum + 1}${basicMatch[3]}`,
      isTerminalYear: false,
    };
  }

  // Primary: P1-P6, Pri 1-6, Primary 1-6, Class 1-6, Stage 1-6
  const primaryMatch = /^((?:primary|pri|p|class|cls|stage)\s*)([1-6])(?![0-9])(.*)$/i.exec(
    trimmed,
  );
  if (primaryMatch) {
    const year = Number(primaryMatch[2]);
    if (year >= 6) {
      return {
        suggestedName: "",
        isTerminalYear: true,
        terminalNote:
          "Class 6 is the final Primary year. Enter a target class name manually (and update School Level to JHS in Settings if advancing to JHS 1).",
      };
    }
    return {
      suggestedName: `${primaryMatch[1]}${year + 1}${primaryMatch[3]}`,
      isTerminalYear: false,
    };
  }

  // Form 1-3 (JHS / SHS)
  const formMatch = /^((?:form|f)\s*)([1-3])(?![0-9])(.*)$/i.exec(trimmed);
  if (formMatch) {
    const year = Number(formMatch[2]);
    if (year >= 3) {
      const levelLabel = schoolLevel === "SHS" ? "SHS Form 3" : "Form 3";
      return {
        suggestedName: "",
        isTerminalYear: true,
        terminalNote: `${levelLabel} is a final graduating year. Enter a target class name manually only if reassigning this workspace.`,
      };
    }
    return {
      suggestedName: `${formMatch[1]}${year + 1}${formMatch[3]}`,
      isTerminalYear: false,
    };
  }

  return {
    suggestedName: trimmed,
    isTerminalYear: false,
  };
}

export function classifyStudentPromotionStatus(promotionStatus?: string): StudentPromotionCategory {
  const trimmed = promotionStatus?.trim() ?? "";
  if (!trimmed) return "unset";
  if (/\brepeat/i.test(trimmed)) return "repeated";
  if (/\bwithdraw/i.test(trimmed)) return "withdrawn";
  if (/\bprobation/i.test(trimmed)) return "probation";
  return "promoted";
}

export function partitionStudentsForPromotion(
  students: StudentRecord[],
  options: { excludeRepeated: boolean; excludeWithdrawn: boolean },
): {
  kept: StudentRecord[];
  excluded: StudentRecord[];
  counts: {
    promotedOrUnset: number;
    repeated: number;
    withdrawn: number;
  };
} {
  const kept: StudentRecord[] = [];
  const excluded: StudentRecord[] = [];
  let promotedOrUnset = 0;
  let repeated = 0;
  let withdrawn = 0;

  for (const student of students) {
    const category = classifyStudentPromotionStatus(student.promotionStatus);
    if (category === "repeated") {
      repeated += 1;
      if (options.excludeRepeated) {
        excluded.push(student);
        continue;
      }
    } else if (category === "withdrawn") {
      withdrawn += 1;
      if (options.excludeWithdrawn) {
        excluded.push(student);
        continue;
      }
    } else {
      promotedOrUnset += 1;
    }
    kept.push(student);
  }

  return {
    kept,
    excluded,
    counts: {
      promotedOrUnset,
      repeated,
      withdrawn,
    },
  };
}

/**
 * Resets a student record for the new term while preserving longitudinal identity (`id`),
 * demographics, `admissionNumber`, `guardianPhone`, `pictureUrl` (`media-blobs` safe), and
 * SBA component definitions (`score` reset to `0`).
 *
 * Enforces Locked Decision D18 for `PRIVATE` fee arrears and Critical Pitfall #4 by stripping
 * runtime-derived rank fields and clearing weighted/raw exam score caches.
 */
export function resetStudentForNewTerm(
  student: StudentRecord,
  options: {
    nextClassName: string;
    schoolType: SchoolSettings["schoolType"];
    carryForwardFeeArrears: boolean;
  },
): StudentRecord {
  const cleaned = stripDerivedStudentFields(student);
  const copy: Record<string, unknown> = {
    ...cleaned,
    className: options.nextClassName,
  };

  delete copy.attendancePresent;
  delete copy.conduct;
  delete copy.interest;
  delete copy.teacherRemark;
  delete copy.headmasterRemark;
  delete copy.promotionStatus;
  delete copy.feeStatus;

  const hasPositiveArrears =
    typeof cleaned.feeArrears === "number" &&
    Number.isFinite(cleaned.feeArrears) &&
    cleaned.feeArrears > 0;

  if (options.schoolType === "PRIVATE" && options.carryForwardFeeArrears && hasPositiveArrears) {
    copy.feeArrears = cleaned.feeArrears;
  } else {
    delete copy.feeArrears;
  }

  const resetSubjects: SavedSubject[] = (cleaned.subjects || []).map((subject) => {
    const nextSubject: SavedSubject = {
      id: subject.id,
      name: subject.name,
      classScore: 0,
      examScore: 0,
      ...(Array.isArray(subject.classScoreComponents)
        ? {
            classScoreComponents: subject.classScoreComponents.map((comp) => ({
              ...comp,
              score: 0,
            })),
          }
        : {}),
    };
    return nextSubject;
  });

  return {
    ...(copy as unknown as StudentRecord),
    subjects: resetSubjects,
  };
}

export interface ApplyClassRolloverInput {
  students: StudentRecord[];
  settings: SchoolSettings;
  mode: RolloverMode;
  targetTerm: AcademicPeriod;
  targetAcademicYear: string;
  targetClassName?: string;
  nextTermStarts?: string;
  excludeRepeated?: boolean;
  excludeWithdrawn?: boolean;
  carryForwardFeeArrears?: boolean;
}

/**
 * Pure rollover transform for a single class: keeps all settings media (`logoUrl`, signatures),
 * SBA task definitions, and student `id` / `pictureUrl` intact while advancing term metadata
 * and resetting per-term scores/statuses.
 */
export function applyClassRollover({
  students,
  settings,
  mode,
  targetTerm,
  targetAcademicYear,
  targetClassName,
  nextTermStarts,
  excludeRepeated = true,
  excludeWithdrawn = true,
  carryForwardFeeArrears = true,
}: ApplyClassRolloverInput): {
  nextStudents: StudentRecord[];
  nextSettings: SchoolSettings;
  keptCount: number;
  excludedCount: number;
} {
  const trimmedTargetYear = targetAcademicYear.trim();
  const resolvedClassName =
    mode === "promote_class"
      ? targetClassName?.trim() || settings.className?.trim() || students[0]?.className || "Class"
      : settings.className?.trim() || students[0]?.className || "Class";

  const partition =
    mode === "promote_class"
      ? partitionStudentsForPromotion(students, {
          excludeRepeated,
          excludeWithdrawn,
        })
      : {
          kept: students,
          excluded: [] as StudentRecord[],
        };

  const nextStudents = partition.kept.map((student) =>
    resetStudentForNewTerm(student, {
      nextClassName: resolvedClassName,
      schoolType: settings.schoolType,
      carryForwardFeeArrears,
    }),
  );

  const shouldSyncAutoClassSize =
    mode === "promote_class" &&
    settings.classSize === students.length &&
    nextStudents.length > 0 &&
    nextStudents.length !== students.length;

  const nextSettings: SchoolSettings = {
    ...settings,
    term: targetTerm,
    academicYear: trimmedTargetYear,
    nextTermStarts: nextTermStarts !== undefined ? nextTermStarts.trim() : "",
    ...(mode === "promote_class" ? { className: resolvedClassName } : {}),
    ...(shouldSyncAutoClassSize ? { classSize: nextStudents.length } : {}),
  };

  return {
    nextStudents,
    nextSettings,
    keptCount: nextStudents.length,
    excludedCount: partition.excluded.length,
  };
}

/**
 * Evaluates sibling classes for the optional `"Advance multiple classes to Next Term (same year)"`
 * checklist (Locked Decision D14), excluding demo-only, empty, mismatched `examType`,
 * different-year, or mismatched-term classes.
 */
export function getMultiClassRolloverEligibility(
  classes: ClassWorkspaceMeta[],
  activeClassId: string,
  activeTerm: AcademicPeriod,
  activeAcademicYear: string,
  targetTerm: AcademicPeriod,
  activeExamType: ExamType = "TERMLY",
): MultiClassRolloverEligibility[] {
  const trimmedActiveYear = activeAcademicYear.trim();
  return classes
    .filter((cls) => cls.id !== activeClassId)
    .map((cls) => {
      if (cls.isDemo) {
        return { classMeta: cls, eligible: false, reason: "Demo class" };
      }
      if ((cls.studentCount ?? 0) === 0) {
        return { classMeta: cls, eligible: false, reason: "No students" };
      }
      const clsExamType = cls.examType ?? "TERMLY";
      if (clsExamType !== activeExamType) {
        return {
          classMeta: cls,
          eligible: false,
          reason: clsExamType === "MOCK" ? "Mock exam mode" : "Termly exam mode",
        };
      }
      if (cls.academicYear.trim() !== trimmedActiveYear) {
        return { classMeta: cls, eligible: false, reason: `Year ${cls.academicYear}` };
      }
      if (cls.term === targetTerm) {
        return { classMeta: cls, eligible: false, reason: `Already on ${targetTerm}` };
      }
      if (cls.term !== activeTerm) {
        return { classMeta: cls, eligible: false, reason: `Currently ${cls.term}` };
      }
      return { classMeta: cls, eligible: true };
    });
}
