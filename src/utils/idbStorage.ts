/**
 * IndexedDB storage wrapper with localStorage fallback
 * Provides 50MB+ capacity vs localStorage's 5-10MB limit
 * Falls back to localStorage for Safari Private Mode
 */

import { openDB } from "idb";
import type { DBSchema, IDBPDatabase } from "idb";
import { DEFAULT_CLASS_ID, isValidWorkspaceClassId } from "../schemas/workspaceSchema";

export { DEFAULT_CLASS_ID };

// Database configuration
const DB_NAME = "repota-storage";
const DB_VERSION = 2;
const STORE_NAME = "app-data";
const MEDIA_STORE_NAME = "media-blobs";
const BLOB_REF_PREFIX = "idb-blob://";
const STUDENT_PHOTO_PREFIX = "student-photo:";
const SETTINGS_MEDIA_PREFIX = "settings-media:";
const SETTINGS_MEDIA_FIELDS = [
  "logoUrl",
  "schoolLogo",
  "headTeacherSignature",
  "teacherSignature",
] as const;
const INLINE_BLOB_MIN_LENGTH = 512;

export const IDB_KEY_PREFIXES = {
  CLASS_STUDENTS: "ges_v2_class_students:",
  CLASS_SETTINGS: "ges_v2_class_settings:",
  SNAPSHOT: "ges_v2_snapshot:",
} as const;

/**
 * Storage keys (same as localStorage for compatibility; v2 multi-class keys are additive in `app-data`).
 */
export const IDB_KEYS = {
  STUDENTS: "ges_v1_students",
  SETTINGS: "ges_v1_settings",
  WORKSPACE_INDEX: "ges_v2_workspace_index",
  SNAPSHOT_INDEX: "ges_v2_snapshot_index",
} as const;
const IDB_MIGRATED_MARKER_KEY = "repota_idb_migrated";

function assertValidClassId(classId: string): void {
  if (!isValidWorkspaceClassId(classId)) {
    throw new Error(
      `Invalid workspace class ID "${classId}". IDs must match /^[a-zA-Z0-9_-]{1,80}$/.`,
    );
  }
}

/**
 * Returns the `app-data` storage key for a class's students array (`ges_v1_students` for `"default"`).
 *
 * @throws {Error} When `classId` is empty or contains disallowed characters such as `:`.
 */
export function getClassStudentsKey(classId: string): string {
  assertValidClassId(classId);
  return classId === DEFAULT_CLASS_ID
    ? IDB_KEYS.STUDENTS
    : `${IDB_KEY_PREFIXES.CLASS_STUDENTS}${classId}`;
}

/**
 * Returns the `app-data` storage key for a class's settings object (`ges_v1_settings` for `"default"`).
 *
 * @throws {Error} When `classId` is empty or contains disallowed characters such as `:`.
 */
export function getClassSettingsKey(classId: string): string {
  assertValidClassId(classId);
  return classId === DEFAULT_CLASS_ID
    ? IDB_KEYS.SETTINGS
    : `${IDB_KEY_PREFIXES.CLASS_SETTINGS}${classId}`;
}

/**
 * Returns the `app-data` storage key for a persisted term snapshot (`ges_v2_snapshot:<snapshotId>`).
 *
 * @throws {Error} When `snapshotId` fails `isValidWorkspaceClassId`.
 */
export function getSnapshotStorageKey(snapshotId: string): string {
  assertValidClassId(snapshotId);
  return `${IDB_KEY_PREFIXES.SNAPSHOT}${snapshotId}`;
}

/**
 * Returns the `media-blobs` key prefix for a class's student photos.
 *
 * @throws {Error} When `classId` is empty or contains disallowed characters such as `:`.
 */
export function getStudentPhotoBlobPrefix(classId: string): string {
  assertValidClassId(classId);
  return classId === DEFAULT_CLASS_ID
    ? STUDENT_PHOTO_PREFIX
    : `${STUDENT_PHOTO_PREFIX}${classId}:`;
}

/**
 * Returns the `media-blobs` key prefix for a class's school crest and signatures.
 *
 * @throws {Error} When `classId` is empty or contains disallowed characters such as `:`.
 */
export function getSettingsMediaBlobPrefix(classId: string): string {
  assertValidClassId(classId);
  return classId === DEFAULT_CLASS_ID
    ? SETTINGS_MEDIA_PREFIX
    : `${SETTINGS_MEDIA_PREFIX}${classId}:`;
}

interface MediaStorageTarget {
  kind: "students" | "settings";
  classId: string;
  blobPrefix: string;
  /** Matches only media keys owned by this exact class slot so GC never crosses into legacy or sibling classes. */
  ownsMediaKey: (mediaKey: string) => boolean;
}

function isLegacyDefaultMediaKey(prefix: string, mediaKey: string): boolean {
  return mediaKey.startsWith(prefix) && !mediaKey.slice(prefix.length).includes(":");
}

function resolveMediaStorageTarget(key: string): MediaStorageTarget | null {
  if (key === IDB_KEYS.STUDENTS) {
    return {
      kind: "students",
      classId: DEFAULT_CLASS_ID,
      blobPrefix: STUDENT_PHOTO_PREFIX,
      ownsMediaKey: (mediaKey) => isLegacyDefaultMediaKey(STUDENT_PHOTO_PREFIX, mediaKey),
    };
  }
  if (key === IDB_KEYS.SETTINGS) {
    return {
      kind: "settings",
      classId: DEFAULT_CLASS_ID,
      blobPrefix: SETTINGS_MEDIA_PREFIX,
      ownsMediaKey: (mediaKey) => isLegacyDefaultMediaKey(SETTINGS_MEDIA_PREFIX, mediaKey),
    };
  }
  if (key.startsWith(IDB_KEY_PREFIXES.CLASS_STUDENTS)) {
    const classId = key.slice(IDB_KEY_PREFIXES.CLASS_STUDENTS.length);
    if (!isValidWorkspaceClassId(classId) || classId === DEFAULT_CLASS_ID) {
      return null;
    }
    const blobPrefix = `${STUDENT_PHOTO_PREFIX}${classId}:`;
    return {
      kind: "students",
      classId,
      blobPrefix,
      ownsMediaKey: (mediaKey) => mediaKey.startsWith(blobPrefix),
    };
  }
  if (key.startsWith(IDB_KEY_PREFIXES.CLASS_SETTINGS)) {
    const classId = key.slice(IDB_KEY_PREFIXES.CLASS_SETTINGS.length);
    if (!isValidWorkspaceClassId(classId) || classId === DEFAULT_CLASS_ID) {
      return null;
    }
    const blobPrefix = `${SETTINGS_MEDIA_PREFIX}${classId}:`;
    return {
      kind: "settings",
      classId,
      blobPrefix,
      ownsMediaKey: (mediaKey) => mediaKey.startsWith(blobPrefix),
    };
  }
  return null;
}

// Database schema
interface RepotaDB extends DBSchema {
  "app-data": {
    key: string;
    value: unknown;
  };
  "media-blobs": {
    key: string;
    value: string;
  };
}

// Track if IndexedDB is available
let isIndexedDBAvailable = true;
let db: IDBPDatabase<RepotaDB> | null = null;
let initPromise: Promise<void> | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();

// Remember last persisted blob strings per key so routine score/setting writes skip rewriting unchanged photos
const blobMemoryCache = new Map<string, string>();

const STORAGE_SYNC_CHANNEL = "repota-storage-sync";
const TAB_SYNC_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `tab-${Math.random().toString(36).slice(2)}`;

interface StorageSyncMessage {
  type: "storage-updated";
  keys: string[];
  senderId: string;
}

let syncChannel: BroadcastChannel | null = null;
let syncChannelCtor: typeof BroadcastChannel | null = null;

function clearBlobCacheForKeys(keys: string[]): void {
  for (const key of keys) {
    if (
      key === IDB_KEYS.WORKSPACE_INDEX ||
      key === IDB_KEYS.SNAPSHOT_INDEX ||
      key.startsWith(IDB_KEY_PREFIXES.SNAPSHOT)
    ) {
      continue;
    }
    const target = resolveMediaStorageTarget(key);
    if (!target) {
      blobMemoryCache.clear();
      return;
    }
    for (const cacheKey of Array.from(blobMemoryCache.keys())) {
      if (target.ownsMediaKey(cacheKey)) {
        blobMemoryCache.delete(cacheKey);
      }
    }
  }
}

function hasMigratedToIndexedDB(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(IDB_MIGRATED_MARKER_KEY) === "v2";
  } catch {
    return false;
  }
}

function getSyncChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") {
    syncChannel = null;
    syncChannelCtor = null;
    return null;
  }
  if (!syncChannel || syncChannelCtor !== BroadcastChannel) {
    try {
      syncChannel?.close();
    } catch {
      // ignore close errors on stale handles
    }
    try {
      const nextChannel = new BroadcastChannel(STORAGE_SYNC_CHANNEL);
      nextChannel.addEventListener("message", (event: MessageEvent<StorageSyncMessage>) => {
        const msg = event.data;
        if (
          msg &&
          msg.type === "storage-updated" &&
          msg.senderId !== TAB_SYNC_ID &&
          Array.isArray(msg.keys)
        ) {
          // Evict cross-tab invalidated blob refs immediately so stale cache cannot skip IDB puts
          clearBlobCacheForKeys(msg.keys);
        }
      });
      syncChannel = nextChannel;
      syncChannelCtor = BroadcastChannel;
    } catch {
      syncChannel = null;
      syncChannelCtor = null;
      return null;
    }
  }
  return syncChannel;
}

function notifyStorageUpdated(keys: string[]): void {
  if (keys.length === 0) return;
  const channel = getSyncChannel();
  if (!channel) return;
  try {
    channel.postMessage({
      type: "storage-updated",
      keys,
      senderId: TAB_SYNC_ID,
    } satisfies StorageSyncMessage);
  } catch {
    // Ignore blocked or closed BroadcastChannel errors
  }
}

/**
 * Subscribes to cross-tab storage change notifications emitted on successful writes,
 * deletes, or clears. Returns an unsubscribe cleanup callback (no-op when unsupported).
 */
export function subscribeToStorageSync(listener: (keys: string[]) => void): () => void {
  const channel = getSyncChannel();
  if (!channel) return () => {};

  const handler = (event: MessageEvent<StorageSyncMessage>) => {
    const msg = event.data;
    if (
      msg &&
      msg.type === "storage-updated" &&
      msg.senderId !== TAB_SYNC_ID &&
      Array.isArray(msg.keys)
    ) {
      listener(msg.keys);
    }
  };
  channel.addEventListener("message", handler);
  return () => {
    channel.removeEventListener("message", handler);
  };
}

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task);
  writeQueue = run.catch(() => {});
  return run;
}

/**
 * Waits for all queued storage writes or migrations to settle before snapshotting/importing.
 */
export function flushStorageWriteQueue(): Promise<void> {
  return writeQueue.then(
    () => undefined,
    () => undefined,
  );
}

function ensureStores(database: IDBPDatabase<RepotaDB>): void {
  if (!database.objectStoreNames.contains(STORE_NAME)) {
    database.createObjectStore(STORE_NAME);
  }
  if (!database.objectStoreNames.contains(MEDIA_STORE_NAME)) {
    database.createObjectStore(MEDIA_STORE_NAME);
  }
}

function isInvalidStateReconnectable(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "InvalidStateError" || /closing|closed|terminated/i.test(error.message))
  );
}

/**
 * Initialize storage system (call on app startup). Coalesces concurrent init calls,
 * opens `repota-storage` once with lifecycle recovery handlers, and falls back to
 * `localStorage` only on un-migrated fresh devices or Safari Private Mode.
 */
export const initStorage = async (): Promise<void> => {
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    let openedDb: IDBPDatabase<RepotaDB> | null = null;
    try {
      openedDb = await openDB<RepotaDB>(DB_NAME, DB_VERSION, {
        upgrade(database) {
          ensureStores(database);
        },
        blocking() {
          if (db === openedDb) {
            try {
              openedDb?.close();
            } catch {
              // ignore close errors
            }
            db = null;
          }
        },
        terminated() {
          if (db === openedDb) {
            db = null;
          }
        },
      });

      // Read-only probe verifies IndexedDB queryability without failing on full-disk quota
      await openedDb.get(STORE_NAME, "idb_test");

      isIndexedDBAvailable = true;
      blobMemoryCache.clear();
      db = openedDb;
    } catch (error) {
      try {
        openedDb?.close();
      } catch {
        // ignore close errors
      }
      db = null;
      if (hasMigratedToIndexedDB()) {
        // Never silently boot an empty localStorage workspace if this device already migrated to IDB
        isIndexedDBAvailable = true;
        console.error("IndexedDB unavailable on migrated device:", error);
        throw error instanceof Error
          ? error
          : new Error("IndexedDB unavailable on previously migrated device");
      }
      isIndexedDBAvailable = false;
      console.warn("IndexedDB not available, falling back to localStorage:", error);
      console.warn("⚠️ Using localStorage fallback (Safari Private Mode detected)");
    }
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
};

async function ensureDbConnection(): Promise<IDBPDatabase<RepotaDB> | null> {
  if (!isIndexedDBAvailable) return null;
  if (db) return db;
  await initStorage();
  return isIndexedDBAvailable ? db : null;
}

async function runWithIdbReconnect<T>(
  operation: (database: IDBPDatabase<RepotaDB>) => Promise<T>,
): Promise<T> {
  const activeDb = await ensureDbConnection();
  if (!activeDb) {
    throw new Error("IndexedDB unavailable");
  }
  try {
    return await operation(activeDb);
  } catch (error) {
    if (isInvalidStateReconnectable(error)) {
      try {
        activeDb.close();
      } catch {
        // ignore close error on dead handle
      }
      if (db === activeDb) {
        db = null;
      }
      const reopened = await ensureDbConnection();
      if (reopened) {
        return await operation(reopened);
      }
    }
    throw error;
  }
}

function isExtractableMediaString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !value.startsWith(BLOB_REF_PREFIX) &&
    (value.startsWith("data:") || value.length >= INLINE_BLOB_MIN_LENGTH)
  );
}

interface PreparedEntry {
  key: string;
  strippedValue: unknown;
  blobsToPut: Array<{ key: string; value: string }>;
  cleanupScope?: { ownsMediaKey: (key: string) => boolean; keepKeys: Set<string> };
}

function prepareEntryForIdb(key: string, value: unknown, forcePutBlobs = false): PreparedEntry {
  const target = resolveMediaStorageTarget(key);
  if (!target) {
    return { key, strippedValue: value, blobsToPut: [] };
  }

  if (target.kind === "students" && Array.isArray(value)) {
    const keepKeys = new Set<string>();
    const blobsToPut: Array<{ key: string; value: string }> = [];
    const strippedStudents = value.map((item) => {
      if (!item || typeof item !== "object") return item;
      const student = item as { id?: unknown; pictureUrl?: unknown };
      if (typeof student.id !== "string") return item;
      const blobKey = `${target.blobPrefix}${student.id}`;

      if (typeof student.pictureUrl === "string" && student.pictureUrl.startsWith(BLOB_REF_PREFIX)) {
        const existingRefKey = student.pictureUrl.slice(BLOB_REF_PREFIX.length);
        if (target.ownsMediaKey(existingRefKey)) {
          keepKeys.add(existingRefKey);
          return item;
        }
        return { ...student, pictureUrl: undefined };
      }

      if (isExtractableMediaString(student.pictureUrl)) {
        keepKeys.add(blobKey);
        if (forcePutBlobs || blobMemoryCache.get(blobKey) !== student.pictureUrl) {
          blobsToPut.push({ key: blobKey, value: student.pictureUrl });
        }
        return { ...student, pictureUrl: `${BLOB_REF_PREFIX}${blobKey}` };
      }

      return item;
    });

    return {
      key,
      strippedValue: strippedStudents,
      blobsToPut,
      cleanupScope: { ownsMediaKey: target.ownsMediaKey, keepKeys },
    };
  }

  if (target.kind === "settings" && value && typeof value === "object" && !Array.isArray(value)) {
    const keepKeys = new Set<string>();
    const blobsToPut: Array<{ key: string; value: string }> = [];
    let cloned: Record<string, unknown> | null = null;
    const settingsObj = value as Record<string, unknown>;

    for (const field of SETTINGS_MEDIA_FIELDS) {
      const fieldVal = settingsObj[field];
      const blobKey = `${target.blobPrefix}${field}`;

      if (typeof fieldVal === "string" && fieldVal.startsWith(BLOB_REF_PREFIX)) {
        const existingRefKey = fieldVal.slice(BLOB_REF_PREFIX.length);
        if (target.ownsMediaKey(existingRefKey)) {
          keepKeys.add(existingRefKey);
          continue;
        }
        if (!cloned) cloned = { ...settingsObj };
        cloned[field] = "";
        continue;
      }

      if (isExtractableMediaString(fieldVal)) {
        keepKeys.add(blobKey);
        if (forcePutBlobs || blobMemoryCache.get(blobKey) !== fieldVal) {
          blobsToPut.push({ key: blobKey, value: fieldVal });
        }
        if (!cloned) cloned = { ...settingsObj };
        cloned[field] = `${BLOB_REF_PREFIX}${blobKey}`;
      }
    }

    return {
      key,
      strippedValue: cloned ?? value,
      blobsToPut,
      cleanupScope: { ownsMediaKey: target.ownsMediaKey, keepKeys },
    };
  }

  return { key, strippedValue: value, blobsToPut: [] };
}

async function writeEntriesToIdb(
  database: IDBPDatabase<RepotaDB>,
  entries: Array<{ key: string; value: unknown }>,
): Promise<void> {
  const prepared = entries.map((e) => prepareEntryForIdb(e.key, e.value));
  const useMediaStore = database.objectStoreNames.contains(MEDIA_STORE_NAME);

  if (!useMediaStore) {
    const tx = database.transaction(STORE_NAME, "readwrite");
    try {
      for (const entry of entries) {
        await tx.store.put(entry.value, entry.key);
      }
      await tx.done;
      return;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // ignore if already aborted
      }
      await tx.done.catch(() => {});
      throw error;
    }
  }

  const tx = database.transaction([STORE_NAME, MEDIA_STORE_NAME], "readwrite");
  const appStore = tx.objectStore(STORE_NAME);
  const mediaStore = tx.objectStore(MEDIA_STORE_NAME);
  const pendingCacheUpdates: Array<{ key: string; value: string }> = [];
  const pendingCacheDeletes: string[] = [];

  try {
    const scopes = prepared
      .map((p) => p.cleanupScope)
      .filter((scope): scope is { ownsMediaKey: (key: string) => boolean; keepKeys: Set<string> } =>
        Boolean(scope),
      );
    const existingMediaKeys = scopes.length > 0 ? await mediaStore.getAllKeys() : [];

    for (const entry of prepared) {
      for (const blob of entry.blobsToPut) {
        await mediaStore.put(blob.value, blob.key);
        pendingCacheUpdates.push(blob);
      }

      if (entry.cleanupScope) {
        const { ownsMediaKey, keepKeys } = entry.cleanupScope;
        for (const existingKey of existingMediaKeys) {
          if (
            typeof existingKey === "string" &&
            ownsMediaKey(existingKey) &&
            !keepKeys.has(existingKey)
          ) {
            await mediaStore.delete(existingKey);
            pendingCacheDeletes.push(existingKey);
          }
        }
      }

      await appStore.put(entry.strippedValue, entry.key);
    }

    await tx.done;

    for (const delKey of pendingCacheDeletes) {
      blobMemoryCache.delete(delKey);
    }
    for (const update of pendingCacheUpdates) {
      blobMemoryCache.set(update.key, update.value);
    }
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // ignore if already aborted
    }
    await tx.done.catch(() => {});
    throw error;
  }
}

interface ReadonlyMediaStore {
  get: (key: string) => Promise<string | undefined>;
}

function evictUnreferencedBlobCacheKeys(
  ownsMediaKey: (key: string) => boolean,
  referencedKeys: Set<string>,
): void {
  for (const cacheKey of Array.from(blobMemoryCache.keys())) {
    if (ownsMediaKey(cacheKey) && !referencedKeys.has(cacheKey)) {
      blobMemoryCache.delete(cacheKey);
    }
  }
}

async function hydrateValueFromMediaStore(
  mediaStore: ReadonlyMediaStore,
  key: string,
  rawValue: unknown,
): Promise<unknown> {
  if (!rawValue) {
    return rawValue;
  }

  const target = resolveMediaStorageTarget(key);
  if (!target) {
    return rawValue;
  }

  if (target.kind === "students" && Array.isArray(rawValue)) {
    const refsNeeded: Array<{ index: number; blobKey: string }> = [];
    const referencedKeys = new Set<string>();
    for (let i = 0; i < rawValue.length; i++) {
      const item = rawValue[i] as { pictureUrl?: unknown } | null | undefined;
      if (item && typeof item.pictureUrl === "string" && item.pictureUrl.startsWith(BLOB_REF_PREFIX)) {
        const blobKey = item.pictureUrl.slice(BLOB_REF_PREFIX.length);
        referencedKeys.add(blobKey);
        refsNeeded.push({ index: i, blobKey });
      }
    }
    evictUnreferencedBlobCacheKeys(target.ownsMediaKey, referencedKeys);
    if (refsNeeded.length === 0) return rawValue;

    const blobs = await Promise.all(refsNeeded.map((ref) => mediaStore.get(ref.blobKey)));

    const hydrated = [...rawValue];
    for (let i = 0; i < refsNeeded.length; i++) {
      const { index, blobKey } = refsNeeded[i];
      const resolved = blobs[i];
      const student = hydrated[index] as Record<string, unknown>;
      if (typeof resolved === "string") {
        blobMemoryCache.set(blobKey, resolved);
        hydrated[index] = { ...student, pictureUrl: resolved };
      } else {
        blobMemoryCache.delete(blobKey);
        hydrated[index] = { ...student, pictureUrl: undefined };
      }
    }
    return hydrated;
  }

  if (target.kind === "settings" && typeof rawValue === "object" && !Array.isArray(rawValue)) {
    const settingsObj = rawValue as Record<string, unknown>;
    const refsNeeded: Array<{ field: string; blobKey: string }> = [];
    const referencedKeys = new Set<string>();
    for (const field of SETTINGS_MEDIA_FIELDS) {
      const val = settingsObj[field];
      if (typeof val === "string" && val.startsWith(BLOB_REF_PREFIX)) {
        const blobKey = val.slice(BLOB_REF_PREFIX.length);
        referencedKeys.add(blobKey);
        refsNeeded.push({ field, blobKey });
      }
    }
    evictUnreferencedBlobCacheKeys(target.ownsMediaKey, referencedKeys);
    if (refsNeeded.length === 0) return rawValue;

    const blobs = await Promise.all(refsNeeded.map((ref) => mediaStore.get(ref.blobKey)));

    const hydrated = { ...settingsObj };
    for (let i = 0; i < refsNeeded.length; i++) {
      const { field, blobKey } = refsNeeded[i];
      const resolved = blobs[i];
      if (typeof resolved === "string") {
        blobMemoryCache.set(blobKey, resolved);
        hydrated[field] = resolved;
      } else {
        blobMemoryCache.delete(blobKey);
        hydrated[field] = "";
      }
    }
    return hydrated;
  }

  return rawValue;
}

function stripMediaFieldsForReadOnly(kind: "students" | "settings", rawValue: unknown): unknown {
  if (kind === "students" && Array.isArray(rawValue)) {
    return rawValue.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return item;
      const student = item as Record<string, unknown>;
      if (!("pictureUrl" in student) || student.pictureUrl === undefined) {
        return item;
      }
      const copy = { ...student };
      delete copy.pictureUrl;
      return copy;
    });
  }

  if (kind === "settings" && rawValue && typeof rawValue === "object" && !Array.isArray(rawValue)) {
    const settingsObj = rawValue as Record<string, unknown>;
    const hasMediaField = SETTINGS_MEDIA_FIELDS.some(
      (field) => field in settingsObj && settingsObj[field] !== undefined,
    );
    if (!hasMediaField) return rawValue;
    const copy = { ...settingsObj };
    for (const field of SETTINGS_MEDIA_FIELDS) {
      delete copy[field];
    }
    return copy;
  }

  return rawValue;
}

export const STORAGE_QUOTA_EXCEEDED_EVENT = "repota:storage-quota-exceeded";
const QUOTA_NOTIFY_COOLDOWN_MS = 10_000;
let lastQuotaNotifyAt = 0;

function isQuotaExceededError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED")
  );
}

function notifyQuotaExceeded(): void {
  console.error("Storage quota exceeded");
  if (typeof window === "undefined") return;
  const now = Date.now();
  if (now - lastQuotaNotifyAt < QUOTA_NOTIFY_COOLDOWN_MS) return;
  lastQuotaNotifyAt = now;
  window.dispatchEvent(
    new CustomEvent(STORAGE_QUOTA_EXCEEDED_EVENT, {
      detail: {
        message:
          "Storage full: cannot save latest changes. Save a .repota backup and clear old photos or unused records.",
      },
    }),
  );
}

/**
 * Save data to storage (IndexedDB or localStorage fallback)
 */
export const saveToStorage = <T>(key: string, value: T): Promise<boolean> =>
  enqueueWrite(async () => {
    try {
      const activeDb = await ensureDbConnection();
      if (activeDb) {
        await runWithIdbReconnect((database) => writeEntriesToIdb(database, [{ key, value }]));
      } else {
        // localStorage fallback: 5-10MB limit
        const jsonString = JSON.stringify(value);
        localStorage.setItem(key, jsonString);
      }
      notifyStorageUpdated([key]);
      return true;
    } catch (error: unknown) {
      if (isQuotaExceededError(error)) {
        notifyQuotaExceeded();
        return false;
      }

      console.error("Storage save error:", error);
      return false;
    }
  });

export class StorageBatchRollbackError extends Error {
  constructor(
    message = "Storage batch write failed and rollback was incomplete.",
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "StorageBatchRollbackError";
  }
}

export const WORKSPACE_MEDIA_RAM_WARNING_BYTES = 15 * 1024 * 1024;

export interface WorkspaceMediaSizeEstimate {
  studentPhotosBytes: number;
  settingsMediaBytes: number;
  totalMediaBytes: number;
  studentPhotosCount: number;
}

function accumulateInlineMediaStats(
  rawStudents: unknown,
  rawSettings: unknown,
  totals: WorkspaceMediaSizeEstimate,
): void {
  if (Array.isArray(rawStudents)) {
    for (const item of rawStudents) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const pictureUrl = (item as { pictureUrl?: unknown }).pictureUrl;
      if (isExtractableMediaString(pictureUrl)) {
        totals.studentPhotosBytes += pictureUrl.length;
        totals.studentPhotosCount += 1;
      }
    }
  }
  if (rawSettings && typeof rawSettings === "object" && !Array.isArray(rawSettings)) {
    const settingsObj = rawSettings as Record<string, unknown>;
    for (const field of SETTINGS_MEDIA_FIELDS) {
      const val = settingsObj[field];
      if (isExtractableMediaString(val)) {
        totals.settingsMediaBytes += val.length;
      }
    }
  }
}

function buildMediaOwnershipMatchers(classIds?: string[]): {
  matchesStudentKey: (mediaKey: string) => boolean;
  matchesSettingsKey: (mediaKey: string) => boolean;
} {
  if (!classIds) {
    return {
      matchesStudentKey: (mediaKey) => mediaKey.startsWith(STUDENT_PHOTO_PREFIX),
      matchesSettingsKey: (mediaKey) => mediaKey.startsWith(SETTINGS_MEDIA_PREFIX),
    };
  }
  const studentTargets: MediaStorageTarget[] = [];
  const settingsTargets: MediaStorageTarget[] = [];
  for (const classId of classIds) {
    const sTarget = resolveMediaStorageTarget(getClassStudentsKey(classId));
    const cfgTarget = resolveMediaStorageTarget(getClassSettingsKey(classId));
    if (sTarget) studentTargets.push(sTarget);
    if (cfgTarget) settingsTargets.push(cfgTarget);
  }
  return {
    matchesStudentKey: (mediaKey) => studentTargets.some((target) => target.ownsMediaKey(mediaKey)),
    matchesSettingsKey: (mediaKey) => settingsTargets.some((target) => target.ownsMediaKey(mediaKey)),
  };
}

function listWorkspaceClassKeysFromLocalStorage(classIds?: string[]): {
  studentKeys: string[];
  settingsKeys: string[];
} {
  if (classIds) {
    return {
      studentKeys: classIds.map((id) => getClassStudentsKey(id)),
      settingsKeys: classIds.map((id) => getClassSettingsKey(id)),
    };
  }
  const studentKeys: string[] = [];
  const settingsKeys: string[] = [];
  if (typeof localStorage === "undefined") {
    return { studentKeys, settingsKeys };
  }
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;
    if (key === IDB_KEYS.STUDENTS || key.startsWith(IDB_KEY_PREFIXES.CLASS_STUDENTS)) {
      studentKeys.push(key);
    } else if (key === IDB_KEYS.SETTINGS || key.startsWith(IDB_KEY_PREFIXES.CLASS_SETTINGS)) {
      settingsKeys.push(key);
    }
  }
  return { studentKeys, settingsKeys };
}

/**
 * Estimates total persisted media payload size across the requested workspace classes (or all
 * classes when omitted) using a streaming `media-blobs` cursor so low-RAM devices avoid loading
 * every student photo into memory at once.
 */
export async function estimateWorkspaceMediaBytes(
  classIds?: string[],
): Promise<WorkspaceMediaSizeEstimate> {
  const totals: WorkspaceMediaSizeEstimate = {
    studentPhotosBytes: 0,
    settingsMediaBytes: 0,
    totalMediaBytes: 0,
    studentPhotosCount: 0,
  };

  try {
    const { matchesStudentKey, matchesSettingsKey } = buildMediaOwnershipMatchers(classIds);
    const activeDb = await ensureDbConnection();

    if (activeDb) {
      await runWithIdbReconnect(async (database) => {
        const hasMediaStore = database.objectStoreNames.contains(MEDIA_STORE_NAME);
        if (hasMediaStore) {
          const tx = database.transaction([MEDIA_STORE_NAME], "readonly");
          const mediaStore = tx.objectStore(MEDIA_STORE_NAME) as unknown as {
            openCursor?: () => Promise<{
              key: unknown;
              value: unknown;
              continue: () => Promise<unknown>;
            } | null>;
            getAllKeys: () => Promise<unknown[]>;
            get: (key: string) => Promise<string | undefined>;
          };

          if (typeof mediaStore.openCursor === "function") {
            let cursor = await mediaStore.openCursor();
            while (cursor) {
              const key = cursor.key;
              const val = cursor.value;
              if (typeof key === "string" && typeof val === "string") {
                if (matchesStudentKey(key)) {
                  totals.studentPhotosBytes += val.length;
                  totals.studentPhotosCount += 1;
                } else if (matchesSettingsKey(key)) {
                  totals.settingsMediaBytes += val.length;
                }
              }
              cursor = (await cursor.continue()) as typeof cursor;
            }
          } else {
            const keys = await mediaStore.getAllKeys();
            for (const key of keys) {
              if (typeof key !== "string") continue;
              const isStudent = matchesStudentKey(key);
              const isSettings = !isStudent && matchesSettingsKey(key);
              if (!isStudent && !isSettings) continue;
              const val = await mediaStore.get(key);
              if (typeof val !== "string") continue;
              if (isStudent) {
                totals.studentPhotosBytes += val.length;
                totals.studentPhotosCount += 1;
              } else {
                totals.settingsMediaBytes += val.length;
              }
            }
          }
          await tx.done;
        } else {
          const tx = database.transaction([STORE_NAME], "readonly");
          const appStore = tx.objectStore(STORE_NAME);
          const keysToInspect: string[] = classIds
            ? classIds.flatMap((id) => [getClassStudentsKey(id), getClassSettingsKey(id)])
            : (await appStore.getAllKeys()).filter(
                (key): key is string =>
                  typeof key === "string" &&
                  (key === IDB_KEYS.STUDENTS ||
                    key === IDB_KEYS.SETTINGS ||
                    key.startsWith(IDB_KEY_PREFIXES.CLASS_STUDENTS) ||
                    key.startsWith(IDB_KEY_PREFIXES.CLASS_SETTINGS)),
              );
          for (const key of keysToInspect) {
            const rawVal = await appStore.get(key);
            if (key === IDB_KEYS.STUDENTS || key.startsWith(IDB_KEY_PREFIXES.CLASS_STUDENTS)) {
              accumulateInlineMediaStats(rawVal, null, totals);
            } else {
              accumulateInlineMediaStats(null, rawVal, totals);
            }
          }
          await tx.done;
        }
      });
    } else if (typeof localStorage !== "undefined") {
      const { studentKeys, settingsKeys } = listWorkspaceClassKeysFromLocalStorage(classIds);
      for (const key of studentKeys) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        try {
          accumulateInlineMediaStats(JSON.parse(raw), null, totals);
        } catch {
          // ignore malformed localStorage entry
        }
      }
      for (const key of settingsKeys) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        try {
          accumulateInlineMediaStats(null, JSON.parse(raw), totals);
        } catch {
          // ignore malformed localStorage entry
        }
      }
    }
  } catch (error) {
    console.warn("Failed to estimate workspace media size:", error);
    return {
      studentPhotosBytes: 0,
      settingsMediaBytes: 0,
      totalMediaBytes: 0,
      studentPhotosCount: 0,
    };
  }

  totals.totalMediaBytes = totals.studentPhotosBytes + totals.settingsMediaBytes;
  return totals;
}

function isNonEmptySnapshotIndex(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === "object") {
    const obj = value as { snapshots?: unknown };
    if (Array.isArray(obj.snapshots)) return obj.snapshots.length > 0;
    return Object.keys(obj).length > 0;
  }
  return false;
}

/**
 * Checks whether any historical term snapshots (`ges_v2_snapshot_index`) exist in storage.
 */
export async function hasStoredSnapshots(): Promise<boolean> {
  try {
    const activeDb = await ensureDbConnection();
    if (activeDb) {
      return await runWithIdbReconnect(async (database) => {
        const tx = database.transaction([STORE_NAME], "readonly");
        const appStore = tx.objectStore(STORE_NAME);
        const indexValue = await appStore.get(IDB_KEYS.SNAPSHOT_INDEX);
        if (isNonEmptySnapshotIndex(indexValue)) {
          await tx.done;
          return true;
        }
        const allKeys = await appStore.getAllKeys();
        await tx.done;
        return allKeys.some(
          (key) => typeof key === "string" && key.startsWith(IDB_KEY_PREFIXES.SNAPSHOT),
        );
      });
    }
    if (typeof localStorage === "undefined") return false;
    const rawIndex = localStorage.getItem(IDB_KEYS.SNAPSHOT_INDEX);
    if (rawIndex) {
      try {
        if (isNonEmptySnapshotIndex(JSON.parse(rawIndex))) return true;
      } catch {
        // ignore malformed JSON
      }
    }
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(IDB_KEY_PREFIXES.SNAPSHOT)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Loads persisted term snapshot index and payload entries (`ges_v2_snapshot_index`,
 * `ges_v2_snapshot:<id>`) for inclusion in a full-workspace v2 backup.
 */
export async function loadWorkspaceSnapshotsForExport(): Promise<
  { index?: unknown; items: Record<string, unknown> } | undefined
> {
  try {
    const activeDb = await ensureDbConnection();
    if (activeDb) {
      return await runWithIdbReconnect(async (database) => {
        const tx = database.transaction([STORE_NAME], "readonly");
        const appStore = tx.objectStore(STORE_NAME);
        const allKeys = await appStore.getAllKeys();
        const snapshotKeys = allKeys.filter(
          (key): key is string => typeof key === "string" && key.startsWith(IDB_KEY_PREFIXES.SNAPSHOT),
        );
        const indexPromise = appStore.get(IDB_KEYS.SNAPSHOT_INDEX);
        const itemPromises = snapshotKeys.map((key) => appStore.get(key));
        const [indexValue, itemValues] = await Promise.all([
          indexPromise,
          Promise.all(itemPromises),
        ]);
        await tx.done;

        const items: Record<string, unknown> = {};
        snapshotKeys.forEach((key, idx) => {
          const snapshotId = key.slice(IDB_KEY_PREFIXES.SNAPSHOT.length);
          if (snapshotId && itemValues[idx] !== undefined) {
            items[snapshotId] = itemValues[idx];
          }
        });

        if (
          !isNonEmptySnapshotIndex(indexValue) &&
          Object.keys(items).length === 0
        ) {
          return undefined;
        }
        return {
          ...(indexValue !== undefined ? { index: indexValue } : {}),
          items,
        };
      });
    }

    if (typeof localStorage === "undefined") return undefined;
    let indexValue: unknown = undefined;
    const rawIndex = localStorage.getItem(IDB_KEYS.SNAPSHOT_INDEX);
    if (rawIndex !== null) {
      try {
        indexValue = JSON.parse(rawIndex);
      } catch {
        indexValue = undefined;
      }
    }
    const items: Record<string, unknown> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(IDB_KEY_PREFIXES.SNAPSHOT)) continue;
      const snapshotId = key.slice(IDB_KEY_PREFIXES.SNAPSHOT.length);
      const rawVal = localStorage.getItem(key);
      if (!snapshotId || rawVal === null) continue;
      try {
        items[snapshotId] = JSON.parse(rawVal);
      } catch {
        // skip unreadable snapshot
      }
    }
    if (!isNonEmptySnapshotIndex(indexValue) && Object.keys(items).length === 0) {
      return undefined;
    }
    return {
      ...(indexValue !== undefined ? { index: indexValue } : {}),
      items,
    };
  } catch (error) {
    console.warn("Failed to load snapshots for workspace export:", error);
    return undefined;
  }
}

function isWorkspaceDataAppKey(key: string, includeSnapshots: boolean): boolean {
  if (
    key === IDB_KEYS.STUDENTS ||
    key === IDB_KEYS.SETTINGS ||
    key === IDB_KEYS.WORKSPACE_INDEX ||
    key.startsWith(IDB_KEY_PREFIXES.CLASS_STUDENTS) ||
    key.startsWith(IDB_KEY_PREFIXES.CLASS_SETTINGS)
  ) {
    return true;
  }
  if (includeSnapshots) {
    return key === IDB_KEYS.SNAPSHOT_INDEX || key.startsWith(IDB_KEY_PREFIXES.SNAPSHOT);
  }
  return false;
}

function isWorkspaceMediaKey(mediaKey: string): boolean {
  return mediaKey.startsWith(STUDENT_PHOTO_PREFIX) || mediaKey.startsWith(SETTINGS_MEDIA_PREFIX);
}

/**
 * Atomically replaces all workspace entries in storage in a single transaction, removing stale
 * classes (and optionally stale snapshots) plus unreferenced `media-blobs`, while leaving PIN,
 * theme, and UI preference keys in `localStorage` untouched.
 *
 * @throws {StorageBatchRollbackError} When `localStorage` fallback fails mid-write and cannot restore prior entries.
 */
export const replaceWorkspaceEntriesInStorage = (
  entries: Array<{ key: string; value: unknown }>,
  options?: { replaceSnapshots?: boolean },
): Promise<boolean> =>
  enqueueWrite(async () => {
    const replaceSnapshots = Boolean(options?.replaceSnapshots);
    const incomingKeySet = new Set(entries.map((entry) => entry.key));
    try {
      const activeDb = await ensureDbConnection();
      if (activeDb) {
        try {
          const affectedAppKeys = new Set<string>(entries.map((entry) => entry.key));
          await runWithIdbReconnect(async (database) => {
            const prepared = entries.map((entry) => prepareEntryForIdb(entry.key, entry.value, true));
            const hasMediaStore = database.objectStoreNames.contains(MEDIA_STORE_NAME);
            const storeNames = hasMediaStore ? [STORE_NAME, MEDIA_STORE_NAME] : [STORE_NAME];
            const tx = database.transaction(storeNames as ("app-data" | "media-blobs")[], "readwrite");
            const appStore = tx.objectStore(STORE_NAME);
            const pendingCacheUpdates: Array<{ key: string; value: string }> = [];
            const pendingCacheDeletes: string[] = [];

            try {
              const existingAppKeys = await appStore.getAllKeys();
              for (const existingKey of existingAppKeys) {
                if (
                  typeof existingKey === "string" &&
                  isWorkspaceDataAppKey(existingKey, replaceSnapshots) &&
                  !incomingKeySet.has(existingKey)
                ) {
                  await appStore.delete(existingKey);
                  affectedAppKeys.add(existingKey);
                }
              }

              if (hasMediaStore) {
                const mediaStore = tx.objectStore(MEDIA_STORE_NAME);
                const keepMediaKeys = new Set<string>();
                for (const entry of prepared) {
                  for (const blob of entry.blobsToPut) {
                    keepMediaKeys.add(blob.key);
                  }
                  if (entry.cleanupScope) {
                    for (const keepKey of entry.cleanupScope.keepKeys) {
                      keepMediaKeys.add(keepKey);
                    }
                  }
                }

                const existingMediaKeys = await mediaStore.getAllKeys();
                for (const existingMediaKey of existingMediaKeys) {
                  if (
                    typeof existingMediaKey === "string" &&
                    isWorkspaceMediaKey(existingMediaKey) &&
                    !keepMediaKeys.has(existingMediaKey)
                  ) {
                    await mediaStore.delete(existingMediaKey);
                    pendingCacheDeletes.push(existingMediaKey);
                  }
                }

                for (const entry of prepared) {
                  for (const blob of entry.blobsToPut) {
                    await mediaStore.put(blob.value, blob.key);
                    pendingCacheUpdates.push(blob);
                  }
                }
              }

              for (const entry of prepared) {
                await appStore.put(entry.strippedValue, entry.key);
              }

              await tx.done;

              for (const delKey of pendingCacheDeletes) {
                blobMemoryCache.delete(delKey);
              }
              for (const update of pendingCacheUpdates) {
                blobMemoryCache.set(update.key, update.value);
              }
            } catch (txError) {
              try {
                tx.abort();
              } catch {
                // ignore if already aborted
              }
              await tx.done.catch(() => {});
              throw txError;
            }
          });
          notifyStorageUpdated(Array.from(affectedAppKeys));
          return true;
        } catch (error) {
          if (isQuotaExceededError(error)) {
            notifyQuotaExceeded();
          } else {
            console.error("Workspace replace batch write error:", error);
          }
          return false;
        }
      }

      const existingKeysToManage: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && isWorkspaceDataAppKey(key, replaceSnapshots)) {
          existingKeysToManage.push(key);
        }
      }
      const allKeysToSnapshot = Array.from(new Set([...existingKeysToManage, ...incomingKeySet]));
      const snapshots = allKeysToSnapshot.map((key) => ({
        key,
        value: localStorage.getItem(key),
      }));

      try {
        for (const existingKey of existingKeysToManage) {
          if (!incomingKeySet.has(existingKey)) {
            localStorage.removeItem(existingKey);
          }
        }
        for (const entry of entries) {
          localStorage.setItem(entry.key, JSON.stringify(entry.value));
        }
      } catch (writeError) {
        let rollbackFailed = false;
        for (const snapshot of snapshots) {
          try {
            if (snapshot.value !== null) {
              localStorage.setItem(snapshot.key, snapshot.value);
            } else {
              localStorage.removeItem(snapshot.key);
            }
          } catch {
            rollbackFailed = true;
          }
        }
        if (rollbackFailed) {
          throw new StorageBatchRollbackError(undefined, { cause: writeError });
        }
        if (isQuotaExceededError(writeError)) {
          notifyQuotaExceeded();
          return false;
        }
        console.error("Workspace localStorage replace error:", writeError);
        return false;
      }

      notifyStorageUpdated(allKeysToSnapshot);
      return true;
    } catch (error: unknown) {
      if (error instanceof StorageBatchRollbackError) {
        throw error;
      }
      if (isQuotaExceededError(error)) {
        notifyQuotaExceeded();
        return false;
      }
      console.error("Workspace replace error:", error);
      return false;
    }
  });

/**
 * Save multiple entries atomically in a single readwrite transaction
 */
export const saveEntriesToStorage = (
  entries: Array<{ key: string; value: unknown }>,
): Promise<boolean> =>
  enqueueWrite(async () => {
    try {
      const activeDb = await ensureDbConnection();
      if (activeDb) {
        try {
          await runWithIdbReconnect((database) => writeEntriesToIdb(database, entries));
          notifyStorageUpdated(entries.map((entry) => entry.key));
          return true;
        } catch (error) {
          if (isQuotaExceededError(error)) {
            notifyQuotaExceeded();
          } else {
            console.error("Storage batch write error:", error);
          }
          return false;
        }
      } else {
        const snapshots: Array<{ key: string; value: string | null }> = entries.map((e) => ({
          key: e.key,
          value: localStorage.getItem(e.key),
        }));

        try {
          for (const entry of entries) {
            const jsonString = JSON.stringify(entry.value);
            localStorage.setItem(entry.key, jsonString);
          }
        } catch (writeError) {
          let rollbackFailed = false;
          for (const snapshot of snapshots) {
            try {
              if (snapshot.value !== null) {
                localStorage.setItem(snapshot.key, snapshot.value);
              } else {
                localStorage.removeItem(snapshot.key);
              }
            } catch {
              rollbackFailed = true;
            }
          }
          if (rollbackFailed) {
            throw new StorageBatchRollbackError(undefined, { cause: writeError });
          }
          throw writeError;
        }
        notifyStorageUpdated(entries.map((entry) => entry.key));
      }
      return true;
    } catch (error: unknown) {
      if (error instanceof StorageBatchRollbackError) {
        throw error;
      }
      if (isQuotaExceededError(error)) {
        notifyQuotaExceeded();
        return false;
      }

      console.error("Storage save entries error:", error);
      return false;
    }
  });

export type StorageLoadResult<T> =
  | { status: "found"; value: T }
  | { status: "empty" }
  | { status: "error" };

/**
 * Load data from storage (IndexedDB or localStorage fallback)
 */
export const loadFromStorageResult = async <T>(key: string): Promise<StorageLoadResult<T>> => {
  try {
    const activeDb = await ensureDbConnection();
    if (activeDb) {
      return await runWithIdbReconnect(async (database) => {
        const hasMediaStore = database.objectStoreNames.contains(MEDIA_STORE_NAME);
        const storeNames = hasMediaStore ? [STORE_NAME, MEDIA_STORE_NAME] : [STORE_NAME];
        const tx = database.transaction(storeNames as ("app-data" | "media-blobs")[], "readonly");
        const rawValue = await tx.objectStore(STORE_NAME).get(key);
        if (rawValue == null) {
          clearBlobCacheForKeys([key]);
          await tx.done;
          return { status: "empty" } as const;
        }
        const value = hasMediaStore
          ? await hydrateValueFromMediaStore(tx.objectStore(MEDIA_STORE_NAME), key, rawValue)
          : rawValue;
        await tx.done;
        return { status: "found", value: value as T } as const;
      });
    } else {
      // localStorage fallback
      const jsonString = localStorage.getItem(key);
      if (jsonString === null) {
        return { status: "empty" };
      }
      const parsed = JSON.parse(jsonString);
      return parsed == null ? { status: "empty" } : { status: "found", value: parsed as T };
    }
  } catch (error) {
    console.error("Storage load error:", error);
    return { status: "error" };
  }
};

/**
 * Load data from storage, preserving the legacy null-on-error API.
 */
export const loadFromStorage = async <T>(key: string): Promise<T | null> => {
  const result = await loadFromStorageResult<T>(key);
  return result.status === "found" ? result.value : null;
};

/**
 * Loads a single `app-data` key without opening `media-blobs` or mutating `blobMemoryCache`.
 * Strips `pictureUrl` / settings media fields so `idb-blob://` refs and inline images are omitted.
 */
export const loadFromStorageWithoutMediaResult = async <T>(
  key: string,
): Promise<StorageLoadResult<T>> => {
  try {
    const target = resolveMediaStorageTarget(key);
    const activeDb = await ensureDbConnection();
    if (activeDb) {
      return await runWithIdbReconnect(async (database) => {
        const tx = database.transaction([STORE_NAME], "readonly");
        const rawValue = await tx.objectStore(STORE_NAME).get(key);
        await tx.done;
        if (rawValue == null) {
          return { status: "empty" } as const;
        }
        const value = target ? stripMediaFieldsForReadOnly(target.kind, rawValue) : rawValue;
        return { status: "found", value: value as T } as const;
      });
    }

    const jsonString = localStorage.getItem(key);
    if (jsonString === null) {
      return { status: "empty" };
    }
    const parsed = JSON.parse(jsonString);
    if (parsed == null) {
      return { status: "empty" };
    }
    const value = target ? stripMediaFieldsForReadOnly(target.kind, parsed) : parsed;
    return { status: "found", value: value as T };
  } catch (error) {
    console.error("Storage read-only load error:", error);
    return { status: "error" };
  }
};

export interface ClassReadOnlyLoadResult<
  TStudents = unknown[],
  TSettings = Record<string, unknown>,
> {
  classId: string;
  students: StorageLoadResult<TStudents>;
  settings: StorageLoadResult<TSettings>;
}

/**
 * Loads multiple classes' students and settings in a single read-only `app-data` transaction
 * without hydrating `media-blobs` or touching `blobMemoryCache` (for fast combined ranking).
 *
 * @throws {Error} When any ID in `classIds` fails `isValidWorkspaceClassId`.
 */
export async function loadClassesDataReadOnly<
  TStudents = unknown[],
  TSettings = Record<string, unknown>,
>(classIds: string[]): Promise<Array<ClassReadOnlyLoadResult<TStudents, TSettings>>> {
  const keyDescriptors = classIds.map((classId) => ({
    classId,
    studentsKey: getClassStudentsKey(classId),
    settingsKey: getClassSettingsKey(classId),
  }));
  if (keyDescriptors.length === 0) {
    return [];
  }

  try {
    const activeDb = await ensureDbConnection();
    if (activeDb) {
      return await runWithIdbReconnect(async (database) => {
        const tx = database.transaction([STORE_NAME], "readonly");
        const appStore = tx.objectStore(STORE_NAME);
        // Issue every IDB get synchronously before awaiting so Safari/WebKit never auto-commits mid-loop
        const studentGets = keyDescriptors.map((descriptor) => appStore.get(descriptor.studentsKey));
        const settingsGets = keyDescriptors.map((descriptor) => appStore.get(descriptor.settingsKey));
        const [rawStudentsList, rawSettingsList] = await Promise.all([
          Promise.all(studentGets),
          Promise.all(settingsGets),
        ]);
        await tx.done;

        return keyDescriptors.map(({ classId }, index) => {
          const rawStudents = rawStudentsList[index];
          const rawSettings = rawSettingsList[index];
          return {
            classId,
            students:
              rawStudents == null
                ? ({ status: "empty" } as const)
                : ({
                    status: "found",
                    value: stripMediaFieldsForReadOnly("students", rawStudents) as TStudents,
                  } as const),
            settings:
              rawSettings == null
                ? ({ status: "empty" } as const)
                : ({
                    status: "found",
                    value: stripMediaFieldsForReadOnly("settings", rawSettings) as TSettings,
                  } as const),
          };
        });
      });
    }

    const parseLocalKey = <T>(
      storageKey: string,
      kind: "students" | "settings",
    ): StorageLoadResult<T> => {
      try {
        const jsonString = localStorage.getItem(storageKey);
        if (jsonString === null) return { status: "empty" };
        const parsed = JSON.parse(jsonString);
        if (parsed == null) return { status: "empty" };
        return {
          status: "found",
          value: stripMediaFieldsForReadOnly(kind, parsed) as T,
        };
      } catch (error) {
        console.error("Storage read-only localStorage load error:", error);
        return { status: "error" };
      }
    };

    return keyDescriptors.map((descriptor) => ({
      classId: descriptor.classId,
      students: parseLocalKey<TStudents>(descriptor.studentsKey, "students"),
      settings: parseLocalKey<TSettings>(descriptor.settingsKey, "settings"),
    }));
  } catch (error) {
    console.error("Storage batch read-only load error:", error);
    return keyDescriptors.map(({ classId }) => ({
      classId,
      students: { status: "error" } as const,
      settings: { status: "error" } as const,
    }));
  }
}

/**
 * Loads one class's students and settings read-only without hydrating `media-blobs`.
 *
 * @throws {Error} When `classId` fails `isValidWorkspaceClassId`.
 */
export async function loadClassDataReadOnly<
  TStudents = unknown[],
  TSettings = Record<string, unknown>,
>(classId: string): Promise<ClassReadOnlyLoadResult<TStudents, TSettings>> {
  const [result] = await loadClassesDataReadOnly<TStudents, TSettings>([classId]);
  return result;
}

/**
 * Delete specific key from storage
 */
export const deleteFromStorage = (key: string): Promise<boolean> =>
  enqueueWrite(async () => {
    try {
      const activeDb = await ensureDbConnection();
      if (activeDb) {
        await runWithIdbReconnect(async (database) => {
          const target = resolveMediaStorageTarget(key);

          if (target && database.objectStoreNames.contains(MEDIA_STORE_NAME)) {
            const tx = database.transaction([STORE_NAME, MEDIA_STORE_NAME], "readwrite");
            const mediaStore = tx.objectStore(MEDIA_STORE_NAME);
            const mediaKeys = await mediaStore.getAllKeys();
            const deletedMediaKeys: string[] = [];
            for (const mediaKey of mediaKeys) {
              if (typeof mediaKey === "string" && target.ownsMediaKey(mediaKey)) {
                await mediaStore.delete(mediaKey);
                deletedMediaKeys.push(mediaKey);
              }
            }
            await tx.objectStore(STORE_NAME).delete(key);
            await tx.done;
            for (const mediaKey of deletedMediaKeys) {
              blobMemoryCache.delete(mediaKey);
            }
          } else {
            await database.delete(STORE_NAME, key);
          }
        });
      } else {
        localStorage.removeItem(key);
      }
      notifyStorageUpdated([key]);
      return true;
    } catch (error) {
      console.error("Storage delete error:", error);
      return false;
    }
  });

/**
 * Atomically deletes a single class's students, settings, and scoped `media-blobs` entries
 * without touching sibling classes or the `default` class's media.
 *
 * @throws {Error} When `classId` fails `isValidWorkspaceClassId`.
 */
export const deleteClassStorage = async (classId: string): Promise<boolean> => {
  const studentsKey = getClassStudentsKey(classId);
  const settingsKey = getClassSettingsKey(classId);
  const studentsTarget = resolveMediaStorageTarget(studentsKey);
  const settingsTarget = resolveMediaStorageTarget(settingsKey);
  const ownsClassMediaKey = (mediaKey: string) =>
    Boolean(studentsTarget?.ownsMediaKey(mediaKey) || settingsTarget?.ownsMediaKey(mediaKey));

  return enqueueWrite(async () => {
    try {
      const activeDb = await ensureDbConnection();
      if (activeDb) {
        await runWithIdbReconnect(async (database) => {
          const hasMediaStore = database.objectStoreNames.contains(MEDIA_STORE_NAME);
          const storeNames = hasMediaStore ? [STORE_NAME, MEDIA_STORE_NAME] : [STORE_NAME];
          const tx = database.transaction(storeNames as ("app-data" | "media-blobs")[], "readwrite");
          const deletedMediaKeys: string[] = [];

          if (hasMediaStore) {
            const mediaStore = tx.objectStore(MEDIA_STORE_NAME);
            const mediaKeys = await mediaStore.getAllKeys();
            for (const mediaKey of mediaKeys) {
              if (typeof mediaKey === "string" && ownsClassMediaKey(mediaKey)) {
                await mediaStore.delete(mediaKey);
                deletedMediaKeys.push(mediaKey);
              }
            }
          }

          const appStore = tx.objectStore(STORE_NAME);
          await appStore.delete(studentsKey);
          await appStore.delete(settingsKey);
          await tx.done;

          for (const mediaKey of deletedMediaKeys) {
            blobMemoryCache.delete(mediaKey);
          }
        });
      } else {
        localStorage.removeItem(studentsKey);
        localStorage.removeItem(settingsKey);
      }

      notifyStorageUpdated([studentsKey, settingsKey]);
      return true;
    } catch (error) {
      console.error("Class storage delete error:", error);
      return false;
    }
  });
};

function isNonDefaultClassMediaKey(mediaKey: string): boolean {
  if (mediaKey.startsWith(STUDENT_PHOTO_PREFIX)) {
    return mediaKey.slice(STUDENT_PHOTO_PREFIX.length).includes(":");
  }
  if (mediaKey.startsWith(SETTINGS_MEDIA_PREFIX)) {
    return mediaKey.slice(SETTINGS_MEDIA_PREFIX.length).includes(":");
  }
  return false;
}

function isNonDefaultWorkspaceAppKey(key: string): boolean {
  return (
    key === IDB_KEYS.WORKSPACE_INDEX ||
    key.startsWith(IDB_KEY_PREFIXES.CLASS_STUDENTS) ||
    key.startsWith(IDB_KEY_PREFIXES.CLASS_SETTINGS) ||
    key === IDB_KEYS.SNAPSHOT_INDEX ||
    key.startsWith(IDB_KEY_PREFIXES.SNAPSHOT)
  );
}

/**
 * Deletes `ges_v2_workspace_index`, every non-default `ges_v2_class_*` entry, and every
 * non-default class's scoped `media-blobs` entries without touching `"default"` keys or
 * localStorage PIN/theme preferences. Used during recovery `startFresh` and full app reset
 * so orphaned classes from a corrupted workspace index never remain in storage.
 */
export const deleteAllWorkspaceEntries = (): Promise<boolean> =>
  enqueueWrite(async () => {
    try {
      const deletedKeys: string[] = [IDB_KEYS.WORKSPACE_INDEX];
      const activeDb = await ensureDbConnection();
      if (activeDb) {
        await runWithIdbReconnect(async (database) => {
          const hasMediaStore = database.objectStoreNames.contains(MEDIA_STORE_NAME);
          const storeNames = hasMediaStore ? [STORE_NAME, MEDIA_STORE_NAME] : [STORE_NAME];
          const tx = database.transaction(storeNames as ("app-data" | "media-blobs")[], "readwrite");
          const appStore = tx.objectStore(STORE_NAME);
          const appKeys = await appStore.getAllKeys();
          for (const key of appKeys) {
            if (typeof key === "string" && isNonDefaultWorkspaceAppKey(key)) {
              await appStore.delete(key);
              if (!deletedKeys.includes(key)) {
                deletedKeys.push(key);
              }
            }
          }

          const deletedMediaKeys: string[] = [];
          if (hasMediaStore) {
            const mediaStore = tx.objectStore(MEDIA_STORE_NAME);
            const mediaKeys = await mediaStore.getAllKeys();
            for (const mediaKey of mediaKeys) {
              if (typeof mediaKey === "string" && isNonDefaultClassMediaKey(mediaKey)) {
                await mediaStore.delete(mediaKey);
                deletedMediaKeys.push(mediaKey);
              }
            }
          }

          await tx.done;

          for (const mediaKey of deletedMediaKeys) {
            blobMemoryCache.delete(mediaKey);
          }
        });
      } else {
        for (const key of Object.keys(localStorage)) {
          if (isNonDefaultWorkspaceAppKey(key)) {
            localStorage.removeItem(key);
            if (!deletedKeys.includes(key)) {
              deletedKeys.push(key);
            }
          }
        }
      }

      notifyStorageUpdated(deletedKeys);
      return true;
    } catch (error) {
      console.error("Failed to delete workspace entries:", error);
      return false;
    }
  });

/**
 * Clear all data from storage (use with caution!)
 */
export const clearAllStorage = (): Promise<boolean> =>
  enqueueWrite(async () => {
    try {
      blobMemoryCache.clear();
      let notifiedKeys: string[] = [
        IDB_KEYS.STUDENTS,
        IDB_KEYS.SETTINGS,
        IDB_KEYS.WORKSPACE_INDEX,
      ];
      const activeDb = await ensureDbConnection();
      if (activeDb) {
        await runWithIdbReconnect(async (database) => {
          try {
            const keyTx = database.transaction(STORE_NAME, "readonly");
            const existingKeys = await keyTx.objectStore(STORE_NAME).getAllKeys();
            await keyTx.done;
            const stringKeys = existingKeys.filter(
              (key): key is string => typeof key === "string",
            );
            notifiedKeys = Array.from(new Set([...notifiedKeys, ...stringKeys]));
          } catch {
            // Fall back to static keys if a minimal DB handle lacks getAllKeys
          }
          await database.clear(STORE_NAME);
          if (database.objectStoreNames.contains(MEDIA_STORE_NAME)) {
            await database.clear(MEDIA_STORE_NAME);
          }
        });
      } else {
        localStorage.clear();
      }
      notifyStorageUpdated(notifiedKeys);
      return true;
    } catch (error) {
      console.error("Storage clear error:", error);
      return false;
    }
  });

/**
 * Get storage type being used
 */
export const getStorageType = (): "indexeddb" | "localstorage" => {
  return isIndexedDBAvailable ? "indexeddb" : "localstorage";
};

/**
 * Migrate data from localStorage to IndexedDB
 * Call this once when switching from localStorage to IndexedDB
 */
export const migrateFromLocalStorage = (): Promise<{
  success: boolean;
  studentsCount?: number;
  settingsMigrated?: boolean;
  error?: string;
}> =>
  enqueueWrite(async () => {
    try {
      // Check if IndexedDB is available
      const activeDb = await ensureDbConnection();
      if (!activeDb) {
        return {
          success: false,
          error: "IndexedDB not available - using localStorage fallback",
        };
      }

      // Check if already migrated (include workspace index so deleting the default class cannot resurrect stale localStorage data)
      const [existingStudents, existingSettings, existingWorkspaceIndex] = await runWithIdbReconnect(
        (database) =>
          Promise.all([
            database.get(STORE_NAME, IDB_KEYS.STUDENTS),
            database.get(STORE_NAME, IDB_KEYS.SETTINGS),
            database.get(STORE_NAME, IDB_KEYS.WORKSPACE_INDEX),
          ]),
      );
      if (
        existingStudents !== undefined ||
        existingSettings !== undefined ||
        existingWorkspaceIndex !== undefined
      ) {
        try {
          localStorage.removeItem(IDB_KEYS.STUDENTS);
          localStorage.removeItem(IDB_KEYS.SETTINGS);
          localStorage.setItem(IDB_MIGRATED_MARKER_KEY, "v2");
        } catch {
          // ignore localStorage cleanup errors
        }
        return {
          success: true,
          studentsCount: Array.isArray(existingStudents) ? existingStudents.length : 0,
          settingsMigrated: existingSettings !== undefined,
          error: "Data already in IndexedDB",
        };
      }

      // Migrate students
      const studentsJSON = localStorage.getItem(IDB_KEYS.STUDENTS);
      const students = studentsJSON ? JSON.parse(studentsJSON) : [];

      const migrationEntries: Array<{ key: string; value: unknown }> = [];
      if (students.length > 0) {
        migrationEntries.push({ key: IDB_KEYS.STUDENTS, value: students });
      }

      // Migrate settings
      const settingsJSON = localStorage.getItem(IDB_KEYS.SETTINGS);
      const settings = settingsJSON ? JSON.parse(settingsJSON) : null;

      if (settings) {
        migrationEntries.push({ key: IDB_KEYS.SETTINGS, value: settings });
      }

      if (migrationEntries.length > 0) {
        await runWithIdbReconnect((database) => writeEntriesToIdb(database, migrationEntries));
        notifyStorageUpdated(migrationEntries.map((entry) => entry.key));
      }

      try {
        localStorage.removeItem(IDB_KEYS.STUDENTS);
        localStorage.removeItem(IDB_KEYS.SETTINGS);
        localStorage.setItem(IDB_MIGRATED_MARKER_KEY, "v2");
      } catch {
        // ignore localStorage cleanup errors
      }

      // Success!

      return {
        success: true,
        studentsCount: students.length,
        settingsMigrated: !!settings,
      };
    } catch (error) {
      console.error("Migration error:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      };
    }
  });
