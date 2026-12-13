import {
  DEFAULT_CLASS_ID,
  isValidWorkspaceClassId,
  parseTermSnapshotIndex,
  parseTermSnapshotPayload,
  termSnapshotIndexSchema,
  termSnapshotMetaSchema,
  termSnapshotPayloadSchema,
} from "../schemas/workspaceSchema";
import type {
  ClassWorkspaceMeta,
  ExamType,
  SavedSubject,
  SchoolSettings,
  StudentRecord,
  TermSnapshotIndex,
  TermSnapshotMeta,
  TermSnapshotPayload,
  TermSnapshotSource,
  TermSnapshotSummary,
} from "../types";
import { calculateClassMetrics, partitionGradedStudents } from "./analyticsCalculator";
import { assignPositions, processStudent } from "./gradeCalculator";
import * as idbStorageApi from "./idbStorage";
import { isDemoStudent } from "./reportAnalytics";
import { stripDerivedStudentFields } from "./studentSanitizer";
import { isStudentPending } from "./studentValidation";
import { normalizeClassIdentityKey } from "./workspaceImportMatcher";

export const SNAPSHOTS_UPDATED_EVENT = "repota:snapshots-updated";

const FALLBACK_SNAPSHOT_INDEX_KEY = "ges_v2_snapshot_index";
const FALLBACK_SNAPSHOT_PREFIX = "ges_v2_snapshot:";

const SETTINGS_STRIP_FIELDS = [
  "logoUrl",
  "schoolLogo",
  "headTeacherSignature",
  "teacherSignature",
  "componentLibrary",
  "subjectComponentMap",
] as const;

export function resolveSnapshotIndexKey(): string {
  const keysObj = Object.prototype.hasOwnProperty.call(idbStorageApi, "IDB_KEYS")
    ? (idbStorageApi.IDB_KEYS as Record<string, string | undefined> | undefined)
    : undefined;
  return keysObj?.SNAPSHOT_INDEX ?? FALLBACK_SNAPSHOT_INDEX_KEY;
}

export function resolveSnapshotKey(snapshotId: string): string {
  if (!isValidWorkspaceClassId(snapshotId)) {
    throw new Error(
      `Invalid snapshot ID "${snapshotId}". IDs must match /^[a-zA-Z0-9_-]{1,80}$/.`,
    );
  }
  const prefixesObj = Object.prototype.hasOwnProperty.call(idbStorageApi, "IDB_KEY_PREFIXES")
    ? (idbStorageApi.IDB_KEY_PREFIXES as Record<string, string | undefined> | undefined)
    : undefined;
  const prefix = prefixesObj?.SNAPSHOT ?? FALLBACK_SNAPSHOT_PREFIX;
  return `${prefix}${snapshotId}`;
}

export function generateSnapshotId(): string {
  const raw =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return `snap-${raw}`;
}

export function notifySnapshotsUpdated(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(SNAPSHOTS_UPDATED_EVENT));
}

/**
 * Subscribes to same-tab (`SNAPSHOTS_UPDATED_EVENT`) and cross-tab (`BroadcastChannel`)
 * snapshot mutations, returning an unsubscribe callback.
 */
export function subscribeToSnapshotChanges(listener: () => void): () => void {
  const onLocal = () => listener();
  if (typeof window !== "undefined") {
    window.addEventListener(SNAPSHOTS_UPDATED_EVENT, onLocal);
  }

  const indexKey = resolveSnapshotIndexKey();
  const prefixesObj = Object.prototype.hasOwnProperty.call(idbStorageApi, "IDB_KEY_PREFIXES")
    ? (idbStorageApi.IDB_KEY_PREFIXES as Record<string, string | undefined> | undefined)
    : undefined;
  const snapshotPrefix = prefixesObj?.SNAPSHOT ?? FALLBACK_SNAPSHOT_PREFIX;
  const unsubscribeSync =
    Object.prototype.hasOwnProperty.call(idbStorageApi, "subscribeToStorageSync") &&
    typeof idbStorageApi.subscribeToStorageSync === "function"
      ? idbStorageApi.subscribeToStorageSync((keys) => {
          if (
            keys.some(
              (key) => key === indexKey || key.startsWith(snapshotPrefix),
            )
          ) {
            listener();
          }
        })
      : () => {};

  return () => {
    if (typeof window !== "undefined") {
      window.removeEventListener(SNAPSHOTS_UPDATED_EVENT, onLocal);
    }
    unsubscribeSync();
  };
}

/**
 * Strips derived runtime fields, `pictureUrl` (`data:` and `idb-blob://`), and
 * `classScoreComponents` / stashed direct-score fields so snapshots stay compact
 * (~15-30 KB per class) and never reference `media-blobs`.
 */
export function sanitizeStudentForSnapshot(student: StudentRecord): StudentRecord {
  const stripped = stripDerivedStudentFields(student);
  const copy: Record<string, unknown> = { ...stripped };
  delete copy.pictureUrl;

  const cleanSubjects: SavedSubject[] = (stripped.subjects || []).map((subject) => {
    const subCopy: Record<string, unknown> = { ...subject };
    delete subCopy.classScoreComponents;
    delete subCopy.savedDirectClassScore;
    delete subCopy.savedDirectClassScoreMax;
    if (typeof subCopy.examRawScore !== "number" || !Number.isFinite(subCopy.examRawScore)) {
      delete subCopy.examRawScore;
    }
    return subCopy as unknown as SavedSubject;
  });

  return {
    ...(copy as unknown as StudentRecord),
    subjects: cleanSubjects,
  };
}

/**
 * Strips school crest, signatures, and SBA component configuration from settings so
 * historical snapshots never touch `media-blobs` or carry SBA task bloat.
 */
export function sanitizeSettingsForSnapshot(settings: SchoolSettings): SchoolSettings {
  const copy: Record<string, unknown> = { ...settings };
  for (const field of SETTINGS_STRIP_FIELDS) {
    delete copy[field];
  }
  const examType: ExamType = settings.examType ?? "TERMLY";
  copy.examType = examType;
  return copy as unknown as SchoolSettings;
}

export function computeSnapshotSummary(
  students: StudentRecord[],
  settings: SchoolSettings,
): TermSnapshotSummary {
  const cleanStudents = students.map(sanitizeStudentForSnapshot);
  const cleanSettings = sanitizeSettingsForSnapshot(settings);
  const processed = assignPositions(
    cleanStudents.map((s) => processStudent(s, cleanSettings.level)),
    cleanSettings,
  );
  const { graded } = partitionGradedStudents(processed);
  const gradedSet = new Set(graded);

  let completeStudents = 0;
  let pendingStudents = 0;
  for (let i = 0; i < cleanStudents.length; i++) {
    if (!gradedSet.has(processed[i])) continue;
    if (isStudentPending(cleanStudents[i], cleanSettings)) {
      pendingStudents += 1;
    } else {
      completeStudents += 1;
    }
  }

  const metrics = calculateClassMetrics(graded, cleanSettings);
  const aggregates = graded
    .map((s) => s.aggregate)
    .filter((agg): agg is number => agg !== null);
  const meanAggregate =
    cleanSettings.level !== "KG" && aggregates.length > 0
      ? Math.round((aggregates.reduce((sum, val) => sum + val, 0) / aggregates.length) * 10) / 10
      : null;

  const subjectSet = new Set<string>();
  for (const subName of cleanSettings.defaultSubjects || []) {
    const trimmed = subName.trim();
    if (trimmed) subjectSet.add(trimmed);
  }
  for (const student of cleanStudents) {
    for (const sub of student.subjects) {
      const trimmed = sub.name.trim();
      if (trimmed) subjectSet.add(trimmed);
    }
  }

  return {
    totalStudents: cleanStudents.length,
    gradedStudents: graded.length,
    completeStudents,
    pendingStudents,
    averageScore: metrics.averageScore,
    medianScore: metrics.medianScore,
    passRate: metrics.passRate,
    excellenceRate: metrics.excellenceRate,
    meanAggregate,
    subjectCount: subjectSet.size,
  };
}

/**
 * Returns `true` when every student in the class is a `demo-` record (or an empty
 * class explicitly flagged `isDemo`), used to guard Term History & Rollover (D15).
 */
export function isDemoOnlyDataset(
  students: Array<{ id: string }>,
  isClassDemo?: boolean,
): boolean {
  if (students.length > 0) {
    return students.every((student) => isDemoStudent(student));
  }
  return Boolean(isClassDemo);
}

export function buildDefaultSnapshotLabel(settings: SchoolSettings): string {
  const className = settings.className?.trim() || "Class";
  const term = settings.term;
  const year = settings.academicYear?.trim() || "2025/2026";
  const examSuffix = settings.examType === "MOCK" ? " • Mock" : "";
  return `${className} • ${term} • ${year}${examSuffix}`;
}

export interface BuildTermSnapshotInput {
  id?: string;
  label?: string;
  classId?: string;
  students: StudentRecord[];
  settings: SchoolSettings;
  source: TermSnapshotSource;
  isDemo?: boolean;
  nowIso?: string;
}

/**
 * Builds and strictly validates a compact, photo-free `TermSnapshotPayload` and its
 * `TermSnapshotMeta` index entry, computing `approxBytes` from serialized UTF-8 JSON.
 */
export function buildTermSnapshot(input: BuildTermSnapshotInput): {
  meta: TermSnapshotMeta;
  payload: TermSnapshotPayload;
} {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const id = input.id ?? generateSnapshotId();
  const cleanStudents = input.students.map(sanitizeStudentForSnapshot);
  const cleanSettings = sanitizeSettingsForSnapshot(input.settings);
  const summary = computeSnapshotSummary(cleanStudents, cleanSettings);
  const className = (cleanSettings.className?.trim() || "Class").slice(0, 80);
  const schoolName = (cleanSettings.schoolName?.trim() || "School").slice(0, 150);
  const academicYear = (cleanSettings.academicYear?.trim() || "2025/2026").slice(0, 30);
  const label = (input.label?.trim() || buildDefaultSnapshotLabel(cleanSettings)).slice(0, 120);
  const validClassId =
    input.classId && isValidWorkspaceClassId(input.classId) ? input.classId : undefined;
  const isDemo = input.isDemo ?? (cleanStudents.length > 0 && cleanStudents.every(isDemoStudent));

  const baseMeta: TermSnapshotMeta = {
    id,
    label,
    ...(validClassId ? { classId: validClassId } : {}),
    className,
    schoolName,
    level: cleanSettings.level,
    academicYear,
    term: cleanSettings.term,
    examType: cleanSettings.examType ?? "TERMLY",
    source: input.source,
    ...(isDemo ? { isDemo: true } : {}),
    summary,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const draftPayload: TermSnapshotPayload = {
    version: 1,
    id,
    meta: baseMeta,
    students: cleanStudents,
    settings: cleanSettings,
  };

  const approxBytes = new Blob([JSON.stringify(draftPayload)]).size;
  const meta = termSnapshotMetaSchema.parse({
    ...baseMeta,
    approxBytes,
  }) as TermSnapshotMeta;

  const payload = termSnapshotPayloadSchema.parse({
    version: 1,
    id,
    meta,
    students: cleanStudents,
    settings: cleanSettings,
  }) as TermSnapshotPayload;

  return { meta, payload };
}

/**
 * Resolves which workspace class an imported `.repota` snapshot belongs to for the
 * `"This Class"` filter:
 * 1. Explicit non-default `sourceClassId` in `workspaceClasses` (or `"default"` when normalized `className` + `level` align).
 * 2. Unique normalized `className + level` match in `workspaceClasses`.
 * Otherwise returns `undefined` so the snapshot stays visible under `"All"` without mis-attaching.
 */
export function resolveSnapshotWorkspaceClassId({
  sourceClassId,
  settings,
  workspaceClasses,
}: {
  sourceClassId?: string;
  settings: Partial<Pick<SchoolSettings, "className" | "level">>;
  workspaceClasses: ClassWorkspaceMeta[];
}): string | undefined {
  if (workspaceClasses.length === 0) return undefined;
  const incomingNameKey = normalizeClassIdentityKey(settings.className ?? "");
  const incomingLevel = settings.level;

  if (sourceClassId && sourceClassId !== DEFAULT_CLASS_ID) {
    const byId = workspaceClasses.find((cls) => cls.id === sourceClassId);
    if (byId) return byId.id;
  }

  if (sourceClassId === DEFAULT_CLASS_ID) {
    const defaultClass = workspaceClasses.find((cls) => cls.id === DEFAULT_CLASS_ID);
    if (
      defaultClass &&
      incomingNameKey &&
      incomingLevel &&
      normalizeClassIdentityKey(defaultClass.name) === incomingNameKey &&
      defaultClass.level === incomingLevel
    ) {
      return defaultClass.id;
    }
  }

  if (incomingNameKey && incomingLevel) {
    const identityMatches = workspaceClasses.filter(
      (cls) =>
        normalizeClassIdentityKey(cls.name) === incomingNameKey &&
        cls.level === incomingLevel,
    );
    if (identityMatches.length === 1) {
      return identityMatches[0].id;
    }
  }

  return undefined;
}

function createEmptySnapshotIndex(nowIso = new Date().toISOString()): TermSnapshotIndex {
  return {
    version: 1,
    snapshots: [],
    updatedAt: nowIso,
  };
}

async function safeLoadFromStorage<T>(key: string): Promise<idbStorageApi.StorageLoadResult<T>> {
  if (
    !Object.prototype.hasOwnProperty.call(idbStorageApi, "loadFromStorageResult") ||
    typeof idbStorageApi.loadFromStorageResult !== "function"
  ) {
    return { status: "empty" };
  }
  const result = await idbStorageApi.loadFromStorageResult<T>(key);
  if (!result || typeof result !== "object" || !("status" in result)) {
    return { status: "empty" };
  }
  return result;
}

async function safeSaveEntries(entries: Array<{ key: string; value: unknown }>): Promise<boolean> {
  if (
    Object.prototype.hasOwnProperty.call(idbStorageApi, "saveEntriesToStorage") &&
    typeof idbStorageApi.saveEntriesToStorage === "function"
  ) {
    const res = await idbStorageApi.saveEntriesToStorage(entries);
    if (typeof res === "boolean") return res;
  }
  if (
    Object.prototype.hasOwnProperty.call(idbStorageApi, "saveToStorage") &&
    typeof idbStorageApi.saveToStorage === "function"
  ) {
    for (const entry of entries) {
      const ok = await idbStorageApi.saveToStorage(entry.key, entry.value);
      if (!ok) return false;
    }
    return true;
  }
  return false;
}

async function safeSaveSingle(key: string, value: unknown): Promise<boolean> {
  if (
    Object.prototype.hasOwnProperty.call(idbStorageApi, "saveToStorage") &&
    typeof idbStorageApi.saveToStorage === "function"
  ) {
    const res = await idbStorageApi.saveToStorage(key, value);
    if (typeof res === "boolean") return res;
  }
  return safeSaveEntries([{ key, value }]);
}

async function safeDeleteKey(key: string): Promise<boolean> {
  if (
    Object.prototype.hasOwnProperty.call(idbStorageApi, "deleteFromStorage") &&
    typeof idbStorageApi.deleteFromStorage === "function"
  ) {
    const res = await idbStorageApi.deleteFromStorage(key);
    return res !== false;
  }
  return false;
}

export async function loadTermSnapshotIndex(): Promise<TermSnapshotIndex> {
  const result = await safeLoadFromStorage<unknown>(resolveSnapshotIndexKey());
  if (result.status !== "found") {
    return createEmptySnapshotIndex();
  }
  const parsed = parseTermSnapshotIndex(result.value);
  if (!parsed.success) {
    return createEmptySnapshotIndex();
  }
  return parsed.data;
}

export async function loadTermSnapshotPayload(
  snapshotId: string,
): Promise<TermSnapshotPayload | null> {
  if (!isValidWorkspaceClassId(snapshotId)) {
    return null;
  }
  const result = await safeLoadFromStorage<unknown>(resolveSnapshotKey(snapshotId));
  if (result.status !== "found") {
    return null;
  }
  const parsed = parseTermSnapshotPayload(result.value);
  if (!parsed.success) {
    return null;
  }
  return {
    ...parsed.data,
    students: parsed.data.students.map(sanitizeStudentForSnapshot),
    settings: sanitizeSettingsForSnapshot(parsed.data.settings),
  };
}

export async function saveTermSnapshot(
  input: BuildTermSnapshotInput,
): Promise<{ ok: boolean; meta?: TermSnapshotMeta; error?: string }> {
  try {
    const { meta, payload } = buildTermSnapshot(input);
    const indexKey = resolveSnapshotIndexKey();
    const existingRes = await safeLoadFromStorage<unknown>(indexKey);
    if (existingRes.status === "error") {
      return { ok: false, error: "Could not read Term History index from storage." };
    }

    let baseIndex: TermSnapshotIndex;
    if (existingRes.status === "found") {
      const parsedExisting = parseTermSnapshotIndex(existingRes.value);
      if (!parsedExisting.success) {
        return {
          ok: false,
          error:
            "Term History index in storage is invalid. Restore a backup or clear Term History before saving.",
        };
      }
      baseIndex = parsedExisting.data;
    } else {
      baseIndex = createEmptySnapshotIndex(meta.updatedAt);
    }

    const nextIndex = termSnapshotIndexSchema.parse({
      version: 1,
      snapshots: [meta, ...baseIndex.snapshots.filter((item) => item.id !== meta.id)],
      updatedAt: meta.updatedAt,
    }) as TermSnapshotIndex;

    const saved = await safeSaveEntries([
      { key: resolveSnapshotKey(meta.id), value: payload },
      { key: indexKey, value: nextIndex },
    ]);
    if (!saved) {
      return { ok: false, error: "Could not save snapshot. Check device storage." };
    }
    notifySnapshotsUpdated();
    return { ok: true, meta };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not save snapshot.",
    };
  }
}

export async function renameTermSnapshot(
  snapshotId: string,
  nextLabel: string,
): Promise<{ ok: boolean; meta?: TermSnapshotMeta; error?: string }> {
  const trimmed = nextLabel.trim();
  if (!trimmed || trimmed.length > 120) {
    return { ok: false, error: "Snapshot label must be between 1 and 120 characters." };
  }
  if (!isValidWorkspaceClassId(snapshotId)) {
    return { ok: false, error: "Invalid snapshot ID." };
  }

  const indexKey = resolveSnapshotIndexKey();
  const snapshotKey = resolveSnapshotKey(snapshotId);
  const [indexRes, payloadRes] = await Promise.all([
    safeLoadFromStorage<unknown>(indexKey),
    safeLoadFromStorage<unknown>(snapshotKey),
  ]);

  if (indexRes.status !== "found" || payloadRes.status !== "found") {
    return { ok: false, error: "Snapshot could not be found in storage." };
  }

  const parsedIndex = parseTermSnapshotIndex(indexRes.value);
  const parsedPayload = parseTermSnapshotPayload(payloadRes.value);
  if (!parsedIndex.success || !parsedPayload.success) {
    return { ok: false, error: "Snapshot data is invalid." };
  }

  const nowIso = new Date().toISOString();
  const updatedMeta = termSnapshotMetaSchema.parse({
    ...parsedPayload.data.meta,
    label: trimmed,
    updatedAt: nowIso,
  }) as TermSnapshotMeta;

  const updatedPayload = termSnapshotPayloadSchema.parse({
    ...parsedPayload.data,
    meta: updatedMeta,
  }) as TermSnapshotPayload;

  const updatedIndex = termSnapshotIndexSchema.parse({
    version: 1,
    snapshots: parsedIndex.data.snapshots.map((item) =>
      item.id === snapshotId ? updatedMeta : item,
    ),
    updatedAt: nowIso,
  }) as TermSnapshotIndex;

  const saved = await safeSaveEntries([
    { key: snapshotKey, value: updatedPayload },
    { key: indexKey, value: updatedIndex },
  ]);
  if (!saved) {
    return { ok: false, error: "Could not update snapshot label." };
  }
  notifySnapshotsUpdated();
  return { ok: true, meta: updatedMeta };
}

export async function deleteTermSnapshot(
  snapshotId: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!isValidWorkspaceClassId(snapshotId)) {
    return { ok: false, error: "Invalid snapshot ID." };
  }

  const indexKey = resolveSnapshotIndexKey();
  const indexRes = await safeLoadFromStorage<unknown>(indexKey);
  if (indexRes.status === "error") {
    return { ok: false, error: "Could not read Term History index from storage." };
  }
  const nowIso = new Date().toISOString();
  if (indexRes.status === "found") {
    const parsedIndex = parseTermSnapshotIndex(indexRes.value);
    if (!parsedIndex.success) {
      return { ok: false, error: "Term History index in storage is invalid." };
    }
    const nextSnapshots = parsedIndex.data.snapshots.filter((item) => item.id !== snapshotId);
    if (nextSnapshots.length !== parsedIndex.data.snapshots.length) {
      const nextIndex = termSnapshotIndexSchema.parse({
        version: 1,
        snapshots: nextSnapshots,
        updatedAt: nowIso,
      });
      const saved = await safeSaveSingle(indexKey, nextIndex);
      if (!saved) {
        return { ok: false, error: "Could not update Term History index." };
      }
    }
  }

  await safeDeleteKey(resolveSnapshotKey(snapshotId));
  notifySnapshotsUpdated();
  return { ok: true };
}

export async function deleteDemoTermSnapshots(): Promise<{
  ok: boolean;
  removedCount: number;
}> {
  try {
    const indexKey = resolveSnapshotIndexKey();
    const existingRes = await safeLoadFromStorage<unknown>(indexKey);
    if (existingRes.status !== "found") {
      return { ok: true, removedCount: 0 };
    }
    const parsed = parseTermSnapshotIndex(existingRes.value);
    if (!parsed.success) {
      return { ok: true, removedCount: 0 };
    }

    const demoSnapshots = parsed.data.snapshots.filter((snap) => Boolean(snap.isDemo));
    if (demoSnapshots.length === 0) {
      return { ok: true, removedCount: 0 };
    }

    const nowIso = new Date().toISOString();
    const nextIndex = termSnapshotIndexSchema.parse({
      version: 1,
      snapshots: parsed.data.snapshots.filter((snap) => !snap.isDemo),
      updatedAt: nowIso,
    });

    const saved = await safeSaveSingle(indexKey, nextIndex);
    if (!saved) {
      return { ok: false, removedCount: 0 };
    }

    for (const demoSnap of demoSnapshots) {
      await safeDeleteKey(resolveSnapshotKey(demoSnap.id));
    }

    notifySnapshotsUpdated();
    return { ok: true, removedCount: demoSnapshots.length };
  } catch {
    return { ok: false, removedCount: 0 };
  }
}
