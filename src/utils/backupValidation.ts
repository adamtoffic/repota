import { z } from "zod";
import {
  DEFAULT_CLASS_ID,
  IDB_KEY_PREFIXES,
  IDB_KEYS,
  type StorageLoadResult,
} from "./idbStorage";
import { studentRecordSchema } from "../schemas/studentSchema";
import { schoolSettingsSchema } from "../schemas/settingsSchema";
import {
  isValidWorkspaceClassId,
  parseTermSnapshotIndex,
  termSnapshotIndexSchema,
  termSnapshotPayloadSchema,
  workspaceIdSchema,
  workspaceIndexSchema,
} from "../schemas/workspaceSchema";
import type { SchoolSettings, StudentRecord, WorkspaceIndex } from "../types";
import { sanitizeSettingsForSnapshot, sanitizeStudentForSnapshot } from "./termSnapshots";
import { DEFAULT_SETTINGS as BASE_DEFAULT_SETTINGS } from "../constants/defaultSettings";
import { GHANA_REGION_IDS } from "../constants/ghanaRegions";

const compatibleSubjectSchema = z.object({
  id: z.string().min(1, "Invalid subject ID"),
  name: z.string().min(1, "Subject name required"),
  classScore: z.number(),
  examScore: z.number(),
  classScoreComponents: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    score: z.number(),
    maxScore: z.number(),
    category: z.string().optional(),
  }).passthrough()).optional(),
}).passthrough();

/**
 * Permissive `.passthrough()` schema used to accept older or forward-compatible student backups
 * without stripping unknown fields. Strict current-schema anomalies are counted separately for warnings.
 */
export const compatibleStudentSchema = z.object({
  id: z.string().min(1, "Invalid student ID"),
  name: z.string().min(1, "Student name required"),
  className: z.string().min(1, "Class name required"),
  subjects: z.array(compatibleSubjectSchema),
  dateOfBirth: z.string().optional(),
  gender: z.enum(["Male", "Female"]).optional(),
  attendancePresent: z.number().optional(),
  teacherRemark: z.string().optional(),
  conduct: z.string().optional(),
  interest: z.string().optional(),
  pictureUrl: z.string().optional(),
  promotionStatus: z.string().optional(),
  admissionNumber: z.string().optional(),
  feeStatus: z.enum(["PAID", "PART_PAID", "OWING", "SCHOLARSHIP"]).optional(),
  feeArrears: z.number().optional(),
  guardianPhone: z.string().optional(),
  remark: z.string().optional(),
  attendanceTotal: z.number().optional(),
  promotedTo: z.string().optional(),
  headmasterRemark: z.string().optional(),
}).passthrough();

/**
 * Permissive `.passthrough()` schema used after `DEFAULT_SETTINGS` backfilling to preserve
 * unknown/legacy keys while validating structural settings fields required by the app.
 */
export const structuralSettingsSchema = z.object({
  schoolName: z.string(),
  className: z.string().optional(),
  schoolMotto: z.string().optional(),
  phoneNumber: z.string().optional(),
  address: z.string().optional(),
  region: z.enum(GHANA_REGION_IDS).optional(),
  email: z.string().optional(),
  logoUrl: z.string().optional(),
  schoolType: z.enum(["STANDARD", "ISLAMIC", "PRIVATE"]),
  level: z.enum(["KG", "PRIMARY", "JHS", "SHS"]),
  term: z.enum([
    "First Term",
    "Second Term",
    "Third Term",
    "First Semester",
    "Second Semester",
  ]),
  academicYear: z.string(),
  nextTermStarts: z.string().optional(),
  headTeacherName: z.string().optional(),
  classTeacherName: z.string().optional(),
  totalAttendanceDays: z.number().optional(),
  classScoreMax: z.number(),
  examScoreMax: z.number(),
  classSize: z.number().optional(),
  headTeacherSignature: z.string().optional(),
  teacherSignature: z.string().optional(),
  defaultSubjects: z.array(z.string()),
  componentLibrary: z.array(z.object({
    name: z.string(),
    maxScore: z.number(),
    category: z.enum(["CAT", "GROUP", "PROJECT", "HOMEWORK"]).optional(),
  }).passthrough()).optional(),
  subjectComponentMap: z.record(z.string(), z.array(z.object({
    name: z.string(),
    maxScore: z.number(),
    category: z.enum(["CAT", "GROUP", "PROJECT", "HOMEWORK"]).optional(),
  }).passthrough())).optional(),
  schoolGift: z.number().optional(),
  canteenFees: z.number().optional(),
  firstAidFees: z.number().optional(),
  privateFeeItems: z.array(z.object({
    id: z.string(),
    label: z.string(),
    amount: z.number(),
    cycle: z.string(),
    enabled: z.boolean(),
  }).passthrough()).optional(),
  showFeeSchedule: z.boolean().optional(),
  feePaymentNote: z.string().optional(),
  showStudentFeeArrearsOnReport: z.boolean().optional(),
  templateId: z.string().optional(),
  showClassPosition: z.boolean().optional(),
  showSubjectPosition: z.boolean().optional(),
  rankingScope: z.enum(["class", "level", "both"]).optional(),
  useLevelSubjectPosition: z.boolean().optional(),
  useCustomTemplateColor: z.boolean().optional(),
  primaryColor: z.string().optional(),
  accentColor: z.string().optional(),
  examType: z.enum(["TERMLY", "MOCK"]),
  autoLockTimeout: z.number().optional(),
}).passthrough();

function countUnusualValues(students: unknown[], settings: Record<string, unknown>) {
  let count = 0;
  for (const student of students) {
    const result = studentRecordSchema.safeParse(student);
    if (!result.success) count += result.error.issues.length;
  }
  const settingsResult = schoolSettingsSchema.safeParse(settings);
  if (!settingsResult.success) count += settingsResult.error.issues.length;
  return count;
}

function getDefaultSettings() {
  return {
    ...BASE_DEFAULT_SETTINGS,
    examType: "TERMLY" as const,
    componentLibrary: [],
    subjectComponentMap: {},
  };
}

function structuralError(
  result: { error: { issues: Array<{ message?: string }> } },
  prefix: string,
) {
  return new Error(`${prefix}: ${result.error.issues[0]?.message}`);
}

/**
 * Merges incoming settings over `DEFAULT_SETTINGS` and validates against `structuralSettingsSchema`.
 *
 * @throws {Error} When required structural settings fields are missing or invalid.
 */
export function mergeSettings(settings: Record<string, unknown>) {
  const merged = { ...getDefaultSettings(), ...settings };
  const result = structuralSettingsSchema.safeParse(merged);
  if (!result.success) throw structuralError(result, "Settings are invalid");
  return result.data as Record<string, unknown>;
}

export type ValidatedBackup = {
  students: unknown[];
  settings: Record<string, unknown>;
  warningCount: number;
  sourceClassId?: string;
};

/** Additive full-workspace backup envelope format identifier (`repota-workspace-v2`). */
export const WORKSPACE_BACKUP_FORMAT = "repota-workspace-v2" as const;

export interface WorkspaceBackupClassData {
  students: unknown[];
  settings: Record<string, unknown>;
}

export interface WorkspaceBackupSnapshots {
  index?: unknown;
  items?: Record<string, unknown>;
}

export interface WorkspaceBackupPayload {
  backupFormat: typeof WORKSPACE_BACKUP_FORMAT;
  version: "2.0";
  exportDate: string;
  includeStudentPhotos: boolean;
  workspaceIndex: WorkspaceIndex;
  classes: Record<string, WorkspaceBackupClassData>;
  snapshots?: WorkspaceBackupSnapshots;
}

export interface ValidatedWorkspaceBackup {
  backupFormat: typeof WORKSPACE_BACKUP_FORMAT;
  version: string;
  exportDate?: string;
  includeStudentPhotos: boolean;
  workspaceIndex: WorkspaceIndex;
  classes: Record<string, WorkspaceBackupClassData>;
  snapshots?: WorkspaceBackupSnapshots;
  totalStudents: number;
  classCount: number;
  warningCount: number;
}

const workspaceClassDataSchema = z
  .object({
    students: z.array(z.unknown()),
    settings: z.record(z.string(), z.unknown()),
  })
  .passthrough();

const workspaceBackupSnapshotsSchema = z
  .object({
    index: z.unknown().optional(),
    items: z.record(workspaceIdSchema, z.unknown()).optional(),
  })
  .passthrough();

export const workspaceBackupEnvelopeSchema = z
  .object({
    backupFormat: z.literal(WORKSPACE_BACKUP_FORMAT),
    version: z.string().min(1).default("2.0"),
    exportDate: z.string().optional(),
    includeStudentPhotos: z.boolean().default(true),
    workspaceIndex: workspaceIndexSchema,
    classes: z.record(z.string(), workspaceClassDataSchema),
    snapshots: workspaceBackupSnapshotsSchema.optional(),
  })
  .passthrough();

/** Returns `true` when `data` carries the `repota-workspace-v2` full-workspace envelope marker. */
export function isWorkspaceBackupPayload(data: unknown): boolean {
  return Boolean(
    data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      (data as { backupFormat?: unknown }).backupFormat === WORKSPACE_BACKUP_FORMAT,
  );
}

/**
 * Thrown by `importBackupAtomically` and `importWorkspaceBackupAtomically` when an import write
 * fails mid-way and restoring the previous snapshot could not be guaranteed. Callers must keep
 * persistence suspended and surface recovery UI (`markIncompleteRollback`).
 */
export class IncompleteRollbackError extends Error {
  constructor(options?: ErrorOptions) {
    super(
      "Import failed and restoring the previous data was incomplete. Do not close the app; restore from backup.",
      options,
    );
    this.name = "IncompleteRollbackError";
  }
}

/**
 * Validates a parsed `.repota` or JSON backup in two tiers:
 * 1. Structural compatibility (`compatibleStudentSchema`, `structuralSettingsSchema`) — throws if broken.
 * 2. Strict current-schema check (`studentRecordSchema`, `schoolSettingsSchema`) — counts anomalies in
 *    `warningCount` without blocking legacy imports.
 *
 * Missing settings keys are backfilled from `DEFAULT_SETTINGS` via `mergeSettings`.
 *
 * @throws {Error} When the root payload is a v2 workspace backup, or when any student record or merged settings fail structural validation.
 */
export function validateBackup(data: unknown) {
  if (!data || typeof data !== "object") {
    throw new Error("Backup must be a JSON object.");
  }
  if (isWorkspaceBackupPayload(data)) {
    throw new Error(
      "This is a full-workspace backup (.repota v2). Use Settings -> Security & Backup to restore a full workspace, or export individual class files to combine or compare.",
    );
  }
  const backup = data as { students?: unknown; settings?: unknown; sourceClassId?: unknown };
  if (!Array.isArray(backup.students)) {
    throw new Error("Backup students must be an array.");
  }
  for (const [index, student] of backup.students.entries()) {
    const result = compatibleStudentSchema.safeParse(student);
    if (!result.success) {
      throw structuralError(result, `Student at index ${index} is invalid`);
    }
  }
  if (!backup.settings || typeof backup.settings !== "object" || Array.isArray(backup.settings)) {
    throw new Error("Backup settings must be an object.");
  }
  const settings = mergeSettings(backup.settings as Record<string, unknown>);
  const sourceClassId =
    typeof backup.sourceClassId === "string" && isValidWorkspaceClassId(backup.sourceClassId)
      ? backup.sourceClassId
      : undefined;
  return {
    students: backup.students,
    settings,
    warningCount: countUnusualValues(backup.students, settings),
    ...(sourceClassId ? { sourceClassId } : {}),
  } satisfies ValidatedBackup;
}

export function createBackupPayload(
  students: unknown[],
  settings: Record<string, unknown>,
  sourceClassId?: string,
) {
  return {
    version: "1.0",
    exportDate: new Date().toISOString(),
    ...(sourceClassId && isValidWorkspaceClassId(sourceClassId) ? { sourceClassId } : {}),
    students,
    settings,
  };
}

/**
 * Validates a `repota-workspace-v2` full-workspace payload: checks the strict `WorkspaceIndex`,
 * verifies every listed class is present, runs two-tier student/settings validation per class,
 * and drops any unreferenced keys in `classes` so orphaned data cannot enter storage.
 *
 * @throws {Error} When the envelope, `workspaceIndex`, any referenced class, student, or settings object fails structural validation.
 */
export function validateWorkspaceBackup(data: unknown): ValidatedWorkspaceBackup {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Workspace backup must be a JSON object.");
  }
  const envelopeResult = workspaceBackupEnvelopeSchema.safeParse(data);
  if (!envelopeResult.success) {
    const issue = envelopeResult.error.issues[0];
    const pathLabel = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    throw new Error(`Workspace backup is invalid (${pathLabel}${issue?.message ?? "unknown format"}).`);
  }

  const envelope = envelopeResult.data;
  const validatedClasses: Record<string, WorkspaceBackupClassData> = {};
  let totalStudents = 0;
  let warningCount = 0;

  for (const meta of envelope.workspaceIndex.classes) {
    const classEntry = Object.prototype.hasOwnProperty.call(envelope.classes, meta.id)
      ? envelope.classes[meta.id]
      : undefined;
    if (!classEntry) {
      throw new Error(
        `Workspace backup is missing data for class "${meta.name}" (${meta.id}).`,
      );
    }

    for (const [index, student] of classEntry.students.entries()) {
      const studentResult = compatibleStudentSchema.safeParse(student);
      if (!studentResult.success) {
        throw structuralError(
          studentResult,
          `Class "${meta.name}" student at index ${index} is invalid`,
        );
      }
    }

    const mergedSettings = mergeSettings(classEntry.settings);
    warningCount += countUnusualValues(classEntry.students, mergedSettings);
    totalStudents += classEntry.students.length;

    validatedClasses[meta.id] = {
      students: classEntry.students,
      settings: mergedSettings,
    };
  }

function isStructuredSnapshotIndex(value: unknown): boolean {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      (value as { version?: unknown }).version === 1 &&
      Array.isArray((value as { snapshots?: unknown }).snapshots),
  );
}

  let normalizedSnapshots: WorkspaceBackupSnapshots | undefined = undefined;
  if (envelope.snapshots) {
    if (isStructuredSnapshotIndex(envelope.snapshots.index)) {
      const indexResult = termSnapshotIndexSchema.safeParse(envelope.snapshots.index);
      if (!indexResult.success) {
        const issue = indexResult.error.issues[0];
        throw new Error(
          `Workspace backup has an invalid term snapshot index (${issue?.message ?? "unknown format"}).`,
        );
      }
      const rawItems = envelope.snapshots.items ?? {};
      const sanitizedItems: Record<string, unknown> = {};
      for (const meta of indexResult.data.snapshots) {
        const rawPayload = Object.prototype.hasOwnProperty.call(rawItems, meta.id)
          ? rawItems[meta.id]
          : undefined;
        if (!rawPayload) {
          throw new Error(
            `Workspace backup is missing snapshot data for "${meta.label}" (${meta.id}).`,
          );
        }
        const payloadResult = termSnapshotPayloadSchema.safeParse(rawPayload);
        if (!payloadResult.success) {
          const issue = payloadResult.error.issues[0];
          throw new Error(
            `Workspace backup snapshot "${meta.label}" is invalid (${issue?.message ?? "unknown format"}).`,
          );
        }
        sanitizedItems[meta.id] = {
          ...payloadResult.data,
          students: (payloadResult.data.students as StudentRecord[]).map(sanitizeStudentForSnapshot),
          settings: sanitizeSettingsForSnapshot(
            payloadResult.data.settings as unknown as SchoolSettings,
          ),
        };
      }
      normalizedSnapshots = {
        index: indexResult.data,
        items: sanitizedItems,
      };
    } else {
      normalizedSnapshots = {
        ...(envelope.snapshots.index !== undefined ? { index: envelope.snapshots.index } : {}),
        ...(envelope.snapshots.items !== undefined ? { items: envelope.snapshots.items } : {}),
      };
    }
  }

  return {
    backupFormat: WORKSPACE_BACKUP_FORMAT,
    version: envelope.version,
    ...(envelope.exportDate ? { exportDate: envelope.exportDate } : {}),
    includeStudentPhotos: envelope.includeStudentPhotos,
    workspaceIndex: envelope.workspaceIndex as WorkspaceIndex,
    classes: validatedClasses,
    ...(normalizedSnapshots ? { snapshots: normalizedSnapshots } : {}),
    totalStudents,
    classCount: envelope.workspaceIndex.classes.length,
    warningCount,
  };
}

/**
 * Builds a validated `repota-workspace-v2` payload ready for AES-256-GCM encryption.
 *
 * @throws {Error} When `workspaceIndex` fails schema validation or omits data for a listed class.
 */
export function createWorkspaceBackupPayload({
  workspaceIndex,
  classes,
  includeStudentPhotos,
  snapshots,
}: {
  workspaceIndex: WorkspaceIndex;
  classes: Record<string, WorkspaceBackupClassData>;
  includeStudentPhotos: boolean;
  snapshots?: WorkspaceBackupSnapshots;
}): WorkspaceBackupPayload {
  const parsedIndex = workspaceIndexSchema.parse(workspaceIndex) as WorkspaceIndex;
  const normalizedClasses: Record<string, WorkspaceBackupClassData> = {};
  for (const meta of parsedIndex.classes) {
    const entry = Object.prototype.hasOwnProperty.call(classes, meta.id)
      ? classes[meta.id]
      : undefined;
    if (!entry) {
      throw new Error(
        `Cannot build workspace backup: missing data for class "${meta.name}" (${meta.id}).`,
      );
    }
    normalizedClasses[meta.id] = {
      students: entry.students,
      settings: entry.settings,
    };
  }

  return {
    backupFormat: WORKSPACE_BACKUP_FORMAT,
    version: "2.0",
    exportDate: new Date().toISOString(),
    includeStudentPhotos,
    workspaceIndex: parsedIndex,
    classes: normalizedClasses,
    ...(snapshots ? { snapshots } : {}),
  };
}

const FALLBACK_WORKSPACE_INDEX_KEY = "ges_v2_workspace_index";
const FALLBACK_SNAPSHOT_INDEX_KEY = "ges_v2_snapshot_index";
const FALLBACK_CLASS_STUDENTS_PREFIX = "ges_v2_class_students:";
const FALLBACK_CLASS_SETTINGS_PREFIX = "ges_v2_class_settings:";
const FALLBACK_SNAPSHOT_PREFIX = "ges_v2_snapshot:";

function resolveWorkspaceKeyHelpers() {
  const keysObj = IDB_KEYS as Record<string, string | undefined>;
  const prefixesObj = (IDB_KEY_PREFIXES ?? {}) as Record<string, string | undefined>;
  const defaultClassId = DEFAULT_CLASS_ID || "default";
  const studentsPrefix = prefixesObj.CLASS_STUDENTS ?? FALLBACK_CLASS_STUDENTS_PREFIX;
  const settingsPrefix = prefixesObj.CLASS_SETTINGS ?? FALLBACK_CLASS_SETTINGS_PREFIX;
  const snapshotPrefix = prefixesObj.SNAPSHOT ?? FALLBACK_SNAPSHOT_PREFIX;

  return {
    workspaceIndexKey: keysObj.WORKSPACE_INDEX ?? FALLBACK_WORKSPACE_INDEX_KEY,
    snapshotIndexKey: keysObj.SNAPSHOT_INDEX ?? FALLBACK_SNAPSHOT_INDEX_KEY,
    defaultStudentsKey: keysObj.STUDENTS ?? "ges_v1_students",
    defaultSettingsKey: keysObj.SETTINGS ?? "ges_v1_settings",
    classStudentsKey: (classId: string) =>
      classId === defaultClassId
        ? (keysObj.STUDENTS ?? "ges_v1_students")
        : `${studentsPrefix}${classId}`,
    classSettingsKey: (classId: string) =>
      classId === defaultClassId
        ? (keysObj.SETTINGS ?? "ges_v1_settings")
        : `${settingsPrefix}${classId}`,
    snapshotItemKey: (snapshotId: string) => `${snapshotPrefix}${snapshotId}`,
  };
}

export interface WorkspaceAtomicRestoreDeps {
  load: <T>(key: string) => Promise<StorageLoadResult<T>>;
  save: <T>(key: string, value: T) => Promise<boolean>;
  remove: (key: string) => Promise<boolean>;
  replaceWorkspaceBatch?: (
    entries: Array<{ key: string; value: unknown }>,
    options?: { replaceSnapshots?: boolean },
  ) => Promise<boolean>;
  listExistingWorkspaceKeys?: () => Promise<string[]>;
}

/**
 * Atomically replaces the entire multi-class workspace in storage from a `repota-workspace-v2`
 * backup, rolling back or surfacing `IncompleteRollbackError` if any write fails mid-way.
 *
 * Callers must call `waitForMigration()` and `suspendPersistence()` before invoking this.
 *
 * @param options.allowUnreadableCurrent - Set `true` only during `DataGate` corruption recovery.
 * @throws {IncompleteRollbackError} When a write fails and restoring the prior workspace cannot be verified.
 * @throws {Error} When validation fails, current storage is unreadable (`allowUnreadableCurrent` is `false`), or restore fails cleanly with nothing changed.
 */
export async function importWorkspaceBackupAtomically(
  backup: unknown,
  deps: WorkspaceAtomicRestoreDeps,
  options?: { allowUnreadableCurrent?: boolean },
): Promise<ValidatedWorkspaceBackup> {
  const validated = validateWorkspaceBackup(backup);
  const allowUnreadableCurrent = Boolean(options?.allowUnreadableCurrent);
  const keys = resolveWorkspaceKeyHelpers();

  const entries: Array<{ key: string; value: unknown }> = [
    { key: keys.workspaceIndexKey, value: validated.workspaceIndex },
  ];
  for (const meta of validated.workspaceIndex.classes) {
    const classData = validated.classes[meta.id];
    entries.push({ key: keys.classStudentsKey(meta.id), value: classData.students });
    entries.push({ key: keys.classSettingsKey(meta.id), value: classData.settings });
  }

  const replaceSnapshots = true;
  if (validated.snapshots) {
    if (validated.snapshots.index !== undefined) {
      entries.push({ key: keys.snapshotIndexKey, value: validated.snapshots.index });
    }
    if (validated.snapshots.items) {
      for (const [snapshotId, snapshotPayload] of Object.entries(validated.snapshots.items)) {
        entries.push({ key: keys.snapshotItemKey(snapshotId), value: snapshotPayload });
      }
    }
  }

  if (deps.replaceWorkspaceBatch) {
    if (!allowUnreadableCurrent) {
      const [prevIndex, prevStudents, prevSettings] = await Promise.all([
        deps.load<unknown>(keys.workspaceIndexKey),
        deps.load<unknown[]>(keys.defaultStudentsKey),
        deps.load<Record<string, unknown>>(keys.defaultSettingsKey),
      ]);
      if (
        prevIndex.status === "error" ||
        prevStudents.status === "error" ||
        prevSettings.status === "error"
      ) {
        throw new Error("Current data could not be read; nothing was changed.");
      }
    }

    let replaced = false;
    try {
      replaced = await deps.replaceWorkspaceBatch(entries, { replaceSnapshots });
    } catch (error) {
      throw new IncompleteRollbackError({ cause: error });
    }
    if (replaced) {
      return validated;
    }
    throw new Error("Workspace restore failed; nothing was changed.");
  }

  // Sequential fallback with explicit key-level rollback when single-transaction batch helper is unavailable
  const candidateKeys = new Set<string>([
    ...entries.map((entry) => entry.key),
    keys.workspaceIndexKey,
    keys.defaultStudentsKey,
    keys.defaultSettingsKey,
  ]);
  if (replaceSnapshots) {
    candidateKeys.add(keys.snapshotIndexKey);
  }

  const prevIndexResult = await deps.load<unknown>(keys.workspaceIndexKey);
  if (!allowUnreadableCurrent && prevIndexResult.status === "error") {
    throw new Error("Current data could not be read; nothing was changed.");
  }
  if (prevIndexResult.status === "found") {
    const parsedPrevIndex = workspaceIndexSchema.safeParse(prevIndexResult.value);
    if (parsedPrevIndex.success) {
      for (const cls of parsedPrevIndex.data.classes) {
        candidateKeys.add(keys.classStudentsKey(cls.id));
        candidateKeys.add(keys.classSettingsKey(cls.id));
      }
    }
  }
  let prevSnapshotIndexResult: StorageLoadResult<unknown> | undefined;
  if (replaceSnapshots) {
    prevSnapshotIndexResult = await deps.load<unknown>(keys.snapshotIndexKey);
    if (!allowUnreadableCurrent && prevSnapshotIndexResult.status === "error") {
      throw new Error("Current data could not be read; nothing was changed.");
    }
    if (prevSnapshotIndexResult.status === "found") {
      const parsedPrevSnapIndex = parseTermSnapshotIndex(prevSnapshotIndexResult.value);
      if (parsedPrevSnapIndex.success) {
        for (const snap of parsedPrevSnapIndex.data.snapshots) {
          candidateKeys.add(keys.snapshotItemKey(snap.id));
        }
      }
    }
  }
  if (deps.listExistingWorkspaceKeys) {
    const discovered = await deps.listExistingWorkspaceKeys();
    for (const key of discovered) {
      candidateKeys.add(key);
    }
  }

  const priorMap = new Map<string, StorageLoadResult<unknown>>();
  priorMap.set(keys.workspaceIndexKey, prevIndexResult);
  if (prevSnapshotIndexResult) {
    priorMap.set(keys.snapshotIndexKey, prevSnapshotIndexResult);
  }

  for (const key of candidateKeys) {
    if (priorMap.has(key)) continue;
    const loaded = await deps.load<unknown>(key);
    if (!allowUnreadableCurrent && loaded.status === "error") {
      throw new Error("Current data could not be read; nothing was changed.");
    }
    priorMap.set(key, loaded);
  }

  const incomingKeySet = new Set(entries.map((entry) => entry.key));
  const staleKeysToRemove = Array.from(candidateKeys).filter((key) => {
    if (incomingKeySet.has(key)) return false;
    const prior = priorMap.get(key);
    return prior?.status === "found" || (allowUnreadableCurrent && prior?.status === "error");
  });

  const touchedKeys: string[] = [];
  let writeFailed = false;

  for (const entry of entries) {
    try {
      const ok = await deps.save(entry.key, entry.value);
      if (!ok) {
        writeFailed = true;
        break;
      }
      touchedKeys.push(entry.key);
    } catch {
      writeFailed = true;
      break;
    }
  }

  if (!writeFailed) {
    for (const staleKey of staleKeysToRemove) {
      try {
        const ok = await deps.remove(staleKey);
        if (!ok) {
          writeFailed = true;
          break;
        }
        touchedKeys.push(staleKey);
      } catch {
        writeFailed = true;
        break;
      }
    }
  }

  if (!writeFailed) {
    return validated;
  }

  if (touchedKeys.length === 0) {
    throw new Error("Workspace restore failed; nothing was changed.");
  }

  let rollbackSucceeded = true;
  for (const touchedKey of touchedKeys.reverse()) {
    const prior = priorMap.get(touchedKey);
    if (!prior || prior.status === "error") {
      rollbackSucceeded = false;
      continue;
    }
    try {
      const ok =
        prior.status === "found"
          ? await deps.save(touchedKey, prior.value)
          : await deps.remove(touchedKey);
      if (!ok) {
        rollbackSucceeded = false;
      }
    } catch {
      rollbackSucceeded = false;
    }
  }

  if (rollbackSucceeded) {
    throw new Error("Workspace restore failed; nothing was changed.");
  }
  throw new IncompleteRollbackError();
}

/**
 * Replaces persisted students and settings in storage, rolling back if a two-step write fails mid-way.
 *
 * Callers must suspend debounced auto-persistence (`suspendPersistence`) and wait for startup
 * migration (`waitForMigration`) before invoking this.
 *
 * @param allowUnreadableCurrent - Set `true` only during corruption recovery when existing storage cannot be read.
 * @param saveBatch - Preferred single-transaction multi-key writer; falls back to sequential `save` + rollback when omitted.
 * @throws {IncompleteRollbackError} When writing fails and restoring the prior snapshot could not be verified.
 * @throws {Error} When backup validation fails, existing storage is unreadable (`allowUnreadableCurrent` is `false`), or an initial write fails cleanly with nothing changed.
 */
export async function importBackupAtomically(
  backup: unknown,
  load: <T>(key: string) => Promise<StorageLoadResult<T>>,
  save: <T>(key: string, value: T) => Promise<boolean>,
  allowUnreadableCurrent = false,
  remove: (key: string) => Promise<boolean> = async () => false,
  saveBatch?: (entries: Array<{ key: string; value: unknown }>) => Promise<boolean>,
  options?: {
    studentsKey?: string;
    settingsKey?: string;
    extraEntries?: Array<{ key: string; value: unknown }>;
  },
) {
  const validated = validateBackup(backup);
  const studentsKey = options?.studentsKey ?? IDB_KEYS.STUDENTS;
  const settingsKey = options?.settingsKey ?? IDB_KEYS.SETTINGS;
  const extraEntries = options?.extraEntries ?? [];

  const previousStudents = await load<unknown[]>(studentsKey);
  const previousSettings = await load<Record<string, unknown>>(settingsKey);
  if (
    !allowUnreadableCurrent &&
    (previousStudents.status === "error" || previousSettings.status === "error")
  ) {
    throw new Error("Current data could not be read; nothing was changed.");
  }
  if (saveBatch) {
    let saved = false;
    try {
      saved = await saveBatch([
        { key: studentsKey, value: validated.students },
        { key: settingsKey, value: validated.settings },
        ...extraEntries,
      ]);
    } catch (error) {
      throw new IncompleteRollbackError({ cause: error });
    }
    if (saved) return;
    throw new Error("Import failed; nothing was changed.");
  }
  if (!(await save(studentsKey, validated.students))) {
    throw new Error("Students could not be saved; nothing was changed.");
  }
  let settingsSaved = false;
  try {
    settingsSaved = await save(settingsKey, validated.settings);
  } catch {
    settingsSaved = false;
  }
  if (settingsSaved) {
    let allExtraSaved = true;
    for (const extra of extraEntries) {
      try {
        if (!(await save(extra.key, extra.value))) {
          allExtraSaved = false;
          break;
        }
      } catch {
        allExtraSaved = false;
        break;
      }
    }
    if (allExtraSaved) return;
  }

  if (previousStudents.status === "error" || previousSettings.status === "error") {
    throw new IncompleteRollbackError();
  }
  let restoredStudents = false;
  try {
    restoredStudents =
      previousStudents.status === "found"
        ? await save(studentsKey, previousStudents.value)
        : await remove(studentsKey);
  } catch {
    restoredStudents = false;
  }
  let restoredSettings = false;
  try {
    restoredSettings =
      previousSettings.status === "found"
        ? await save(settingsKey, previousSettings.value)
        : await remove(settingsKey);
  } catch {
    restoredSettings = false;
  }
  if (restoredStudents && restoredSettings && (!settingsSaved || extraEntries.length === 0)) {
    throw new Error("Import failed; nothing was changed.");
  }
  throw new IncompleteRollbackError();
}
