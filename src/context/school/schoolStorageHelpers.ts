import { z } from "zod";
import { DEFAULT_FACTORY_SETTINGS } from "../../constants/defaultSettings";
import { DEFAULT_SUBJECTS } from "../../constants/defaultSubjects";
import {
  DEFAULT_CLASS_ID,
  isValidWorkspaceClassId,
} from "../../schemas/workspaceSchema";
import type {
  AcademicPeriod,
  ClassWorkspaceMeta,
  ExamType,
  LevelGroup,
  SchoolLevel,
  SchoolSettings,
  StudentRecord,
} from "../../types";
import { compatibleStudentSchema, mergeSettings } from "../../utils/backupValidation";
import { IDB_KEYS, getStorageType } from "../../utils/idbStorage";
import { disablePinLock } from "../../utils/pinSecurity";
import { CHUNK_RELOAD_KEY } from "../../utils/preloadErrorHandler";
import { REPORT_LEDGER_STORAGE_KEY } from "../../utils/reportAnalytics";
import { stripDerivedStudentFields } from "../../utils/studentSanitizer";
import {
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  resolveTheme,
} from "../../utils/theme";
import type { ApplySettingsScope } from "../SchoolContextDefinition";

/** Maximum wait before startup storage hydration fails over to recovery UI. */
export const LOAD_TIMEOUT_MS = 10_000;
/** Maximum wait before `waitForMigration` rejects during backup import or fresh recovery. */
export const MIGRATION_WAIT_TIMEOUT_MS = 10_000;
export type LoadKeyStatus = "ok" | "error";
export type LoadStatus = {
  students: LoadKeyStatus;
  settings: LoadKeyStatus;
  workspaceIndex?: LoadKeyStatus;
};

const CLASS_STUDENTS_KEY_PREFIX = "ges_v2_class_students:";
const CLASS_SETTINGS_KEY_PREFIX = "ges_v2_class_settings:";
const WORKSPACE_INDEX_STORAGE_KEY = "ges_v2_workspace_index";

export function getWorkspaceIndexStorageKey(): string {
  return (IDB_KEYS as Record<string, string | undefined>).WORKSPACE_INDEX ?? WORKSPACE_INDEX_STORAGE_KEY;
}

/**
 * Resolves the `app-data` storage key for `classId`'s students without importing `idbStorage`
 * key helpers directly (preserving compatibility with partial `idbStorage` unit-test mocks).
 *
 * @throws {Error} When `classId` fails `isValidWorkspaceClassId`.
 */
export function resolveClassStudentsStorageKey(classId: string): string {
  if (!isValidWorkspaceClassId(classId)) {
    throw new Error(`Invalid workspace class ID "${classId}".`);
  }
  return classId === DEFAULT_CLASS_ID
    ? IDB_KEYS.STUDENTS
    : `${CLASS_STUDENTS_KEY_PREFIX}${classId}`;
}

/**
 * Resolves the `app-data` storage key for `classId`'s settings without importing `idbStorage`
 * key helpers directly (preserving compatibility with partial `idbStorage` unit-test mocks).
 *
 * @throws {Error} When `classId` fails `isValidWorkspaceClassId`.
 */
export function resolveClassSettingsStorageKey(classId: string): string {
  if (!isValidWorkspaceClassId(classId)) {
    throw new Error(`Invalid workspace class ID "${classId}".`);
  }
  return classId === DEFAULT_CLASS_ID
    ? IDB_KEYS.SETTINGS
    : `${CLASS_SETTINGS_KEY_PREFIX}${classId}`;
}

export function syncClassMetaFromData(
  existing: ClassWorkspaceMeta,
  settings: SchoolSettings,
  studentCount: number,
  nowIso: string,
  overrides?: Partial<Pick<ClassWorkspaceMeta, "isDemo">>,
): ClassWorkspaceMeta {
  const nextName = settings.className?.trim() || existing.name || "Default Class";
  const nextAcademicYear = settings.academicYear?.trim() || existing.academicYear || "2025/2026";
  const nextExamType = settings.examType ?? existing.examType ?? "TERMLY";
  const nextIsDemo = overrides?.isDemo !== undefined ? overrides.isDemo : existing.isDemo;

  return {
    ...existing,
    name: nextName,
    level: settings.level,
    academicYear: nextAcademicYear,
    term: settings.term,
    examType: nextExamType,
    studentCount,
    ...(nextIsDemo !== undefined ? { isDemo: nextIsDemo } : {}),
    updatedAt: nowIso,
  };
}

export function hasClassMetaContentChanged(
  prev: ClassWorkspaceMeta,
  next: ClassWorkspaceMeta,
): boolean {
  return (
    prev.name !== next.name ||
    prev.level !== next.level ||
    prev.academicYear !== next.academicYear ||
    prev.term !== next.term ||
    prev.examType !== next.examType ||
    prev.studentCount !== next.studentCount ||
    prev.isDemo !== next.isDemo
  );
}

/**
 * Builds fresh `SchoolSettings` for a new blank class, pre-filling school identity, crest,
 * head teacher signature, private fee schedule, and template palette from `sourceSettings`
 * while resetting class-specific subjects, SBA tasks, and class teacher details.
 */
export function buildBlankClassSettings(
  sourceSettings: SchoolSettings,
  options: {
    name: string;
    level: SchoolLevel;
    academicYear?: string;
    term?: AcademicPeriod;
    examType?: ExamType;
  },
): SchoolSettings {
  const level = options.level;
  const examType = options.examType ?? sourceSettings.examType ?? "TERMLY";
  const classScoreMax = examType === "MOCK" ? 0 : level === "SHS" ? 30 : 50;
  const examScoreMax = examType === "MOCK" ? 100 : 100 - classScoreMax;

  return {
    ...DEFAULT_FACTORY_SETTINGS,
    schoolName: sourceSettings.schoolName,
    schoolMotto: sourceSettings.schoolMotto ?? "",
    phoneNumber: sourceSettings.phoneNumber ?? "",
    address: sourceSettings.address ?? "",
    region: sourceSettings.region,
    email: sourceSettings.email ?? "",
    logoUrl: sourceSettings.logoUrl ?? "",
    schoolType: sourceSettings.schoolType,
    headTeacherName: sourceSettings.headTeacherName ?? "",
    headTeacherSignature: sourceSettings.headTeacherSignature ?? "",
    nextTermStarts: sourceSettings.nextTermStarts ?? "",
    totalAttendanceDays: sourceSettings.totalAttendanceDays ?? DEFAULT_FACTORY_SETTINGS.totalAttendanceDays,
    privateFeeItems: sourceSettings.privateFeeItems?.map((item) => ({ ...item })),
    showFeeSchedule: sourceSettings.showFeeSchedule,
    feePaymentNote: sourceSettings.feePaymentNote,
    showStudentFeeArrearsOnReport: sourceSettings.showStudentFeeArrearsOnReport,
    templateId: sourceSettings.templateId,
    showClassPosition: sourceSettings.showClassPosition,
    showSubjectPosition: sourceSettings.showSubjectPosition,
    useCustomTemplateColor: sourceSettings.useCustomTemplateColor,
    primaryColor: sourceSettings.primaryColor,
    accentColor: sourceSettings.accentColor,
    autoLockTimeout: sourceSettings.autoLockTimeout,
    className: options.name.trim(),
    level,
    academicYear: options.academicYear?.trim() || sourceSettings.academicYear,
    term: options.term ?? sourceSettings.term,
    examType,
    classScoreMax,
    examScoreMax,
    defaultSubjects: [...(DEFAULT_SUBJECTS[level] || [])],
    classTeacherName: "",
    teacherSignature: "",
    componentLibrary: [],
    subjectComponentMap: {},
  };
}

/**
 * Clones `sourceSettings` for duplicating a parallel stream (e.g., `JHS 1A` -> `JHS 1B`),
 * keeping subjects, SBA task configuration, weights, and branding while clearing the Form Master's
 * name and signature so the duplicated stream starts with its own teacher attribution.
 */
export function buildDuplicatedClassSettings(
  sourceSettings: SchoolSettings,
  nextName: string,
  overrides?: { academicYear?: string; term?: AcademicPeriod; examType?: ExamType },
): SchoolSettings {
  const cloned = structuredClone(sourceSettings);
  const nextExamType = overrides?.examType ?? cloned.examType ?? "TERMLY";
  const nextClassMax =
    nextExamType === "MOCK"
      ? 0
      : cloned.classScoreMax > 0
        ? cloned.classScoreMax
        : cloned.level === "SHS"
          ? 30
          : 50;
  const nextExamMax = nextExamType === "MOCK" ? 100 : 100 - nextClassMax;

  return {
    ...cloned,
    className: nextName.trim(),
    academicYear: overrides?.academicYear?.trim() || cloned.academicYear,
    term: overrides?.term ?? cloned.term,
    examType: nextExamType,
    classScoreMax: nextClassMax,
    examScoreMax: nextExamMax,
    classTeacherName: "",
    teacherSignature: "",
  };
}

export const SHARED_SCHOOL_DETAILS_FIELDS = [
  "schoolName",
  "schoolMotto",
  "phoneNumber",
  "address",
  "region",
  "email",
  "logoUrl",
  "schoolType",
  "headTeacherName",
  "headTeacherSignature",
  "nextTermStarts",
  "totalAttendanceDays",
  "privateFeeItems",
  "showFeeSchedule",
  "feePaymentNote",
  "showStudentFeeArrearsOnReport",
  "schoolGift",
  "canteenFees",
  "firstAidFees",
] as const;

export const SHARED_BRANDING_FIELDS = [
  "templateId",
  "showClassPosition",
  "showSubjectPosition",
  "rankingScope",
  "useLevelSubjectPosition",
  "useCustomTemplateColor",
  "primaryColor",
  "accentColor",
] as const;

/**
 * Applies only the requested school-wide subset (`school_details`, `branding`, or `both`)
 * from `sourceSettings` onto `targetSettings`, leaving class-specific fields (`className`,
 * `level`, `defaultSubjects`, SBA components, weights, `classTeacherName`, `teacherSignature`) untouched.
 */
export function mergeSharedSettingsForTarget(
  targetSettings: SchoolSettings,
  sourceSettings: SchoolSettings,
  scope: ApplySettingsScope,
): SchoolSettings {
  const next = { ...targetSettings };
  const fieldsToCopy: readonly (keyof SchoolSettings)[] =
    scope === "school_details"
      ? SHARED_SCHOOL_DETAILS_FIELDS
      : scope === "branding"
        ? SHARED_BRANDING_FIELDS
        : [...SHARED_SCHOOL_DETAILS_FIELDS, ...SHARED_BRANDING_FIELDS];

  const mutableNext = next as Record<string, unknown>;
  const sourceRecord = sourceSettings as unknown as Record<string, unknown>;
  for (const field of fieldsToCopy) {
    const val = sourceRecord[field];
    mutableNext[field] = val !== undefined && typeof val === "object" ? structuredClone(val) : val;
  }

  return next;
}

export function pruneDeletedClassFromLevelGroups(
  levelGroups: LevelGroup[],
  deletedClassId: string,
): LevelGroup[] {
  return levelGroups
    .map((group) => {
      if (!group.classIds.includes(deletedClassId)) return group;
      return {
        ...group,
        classIds: group.classIds.filter((id) => id !== deletedClassId),
        updatedAt: new Date().toISOString(),
      };
    })
    .filter((group) => group.classIds.length > 0);
}

export function pruneIncompatibleClassFromLevelGroups(
  levelGroups: LevelGroup[],
  classId: string,
  nextLevel: SchoolLevel,
): LevelGroup[] {
  return levelGroups
    .map((group) => {
      if (group.level === nextLevel || !group.classIds.includes(classId)) return group;
      return {
        ...group,
        classIds: group.classIds.filter((id) => id !== classId),
        updatedAt: new Date().toISOString(),
      };
    })
    .filter((group) => group.classIds.length > 0);
}

export function readIncompleteRollbackFlag(): boolean {
  try {
    return localStorage.getItem("repota_incomplete_rollback") === "true";
  } catch {
    return false;
  }
}

export function writeIncompleteRollbackFlag(active: boolean): void {
  try {
    if (active) {
      localStorage.setItem("repota_incomplete_rollback", "true");
    } else {
      localStorage.removeItem("repota_incomplete_rollback");
    }
  } catch {
    // ignore storage access errors
  }
}

export function parseHydratedStudentsValue(value: unknown, stripDerived = false): StudentRecord[] | null {
  const parsed = z.array(compatibleStudentSchema).safeParse(value);
  if (!parsed.success) {
    console.error("Corrupted student records in storage:", parsed.error);
    return null;
  }
  const records = parsed.data as StudentRecord[];
  return stripDerived ? records.map(stripDerivedStudentFields) : records;
}

export function parseHydratedSettingsValue(value: unknown, contextLabel = "storage"): SchoolSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    console.error(`Corrupted settings in ${contextLabel} (not an object):`, value);
    return null;
  }
  try {
    const validated = mergeSettings(value as Record<string, unknown>);
    return validated as unknown as SchoolSettings;
  } catch (err) {
    console.error(`Corrupted settings in ${contextLabel}:`, err);
    return null;
  }
}

export function clearResetDevicePreferences(): void {
  try {
    disablePinLock();
  } catch {
    // ignore storage access errors
  }

  const keysToRemove = [
    "app_pin_lockout",
    "repota_backup_check",
    "repota_last_backup",
    "repota_had_data",
    "repota_incomplete_rollback",
    "repota_idb_migrated",
    "welcome_tour_completed",
    "repota_welcome_tour_v2",
    "pwa-install-dismissed",
    THEME_STORAGE_KEY,
    REPORT_LEDGER_STORAGE_KEY,
    ...(getStorageType() === "indexeddb" ? [IDB_KEYS.STUDENTS, IDB_KEYS.SETTINGS] : []),
  ];
  try {
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage access errors
  }

  try {
    sessionStorage.removeItem("repota_backup_reminder_shown");
    sessionStorage.removeItem("repota_dismiss_photo_warning");
    sessionStorage.removeItem("data_loss_checked");
    sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  } catch {
    // ignore storage access errors
  }

  const resolvedTheme = resolveTheme("system");
  applyThemeToDocument(resolvedTheme);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(THEME_CHANGE_EVENT, {
        detail: { preference: "system", resolved: resolvedTheme },
      }),
    );
  }
}
