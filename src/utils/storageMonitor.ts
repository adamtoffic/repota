/**
 * Storage monitoring utilities to track localStorage fallback usage and IndexedDB quota.
 * Prevents bogus 5MB localStorage warnings when running on IndexedDB.
 */

import { getStorageType, IDB_KEYS as STORAGE_KEYS } from "./idbStorage";

const CLASS_STUDENTS_PREFIX = "ges_v2_class_students:";
const CLASS_SETTINGS_PREFIX = "ges_v2_class_settings:";
const WORKSPACE_INDEX_KEY = STORAGE_KEYS.WORKSPACE_INDEX ?? "ges_v2_workspace_index";
const SNAPSHOT_INDEX_KEY = STORAGE_KEYS.SNAPSHOT_INDEX ?? "ges_v2_snapshot_index";
const SNAPSHOT_PREFIX = "ges_v2_snapshot:";

/** Soft advisory threshold for total saved snapshots (Locked Decision D8: never a hard cap on IndexedDB). */
export const SNAPSHOT_SOFT_WARNING_LIMIT = 24;

export type SnapshotStorageWarningKind =
  | "snapshot_count_high"
  | "localstorage_fallback"
  | "quota_warning"
  | "quota_critical";

export interface SnapshotStorageAdvisory {
  /** Always `false` (Locked Decision D8: soft advisories only, never a hard cap). */
  blocked: false;
  level: "safe" | "warning" | "critical";
  storageType: "indexeddb" | "localstorage";
  warningKind: SnapshotStorageWarningKind | null;
  snapshotCount: number;
  message: string | null;
}

export interface StorageStats {
  usedBytes: number;
  usedMB: number;
  totalEstimatedMB: number;
  usagePercent: number;
  breakdown: {
    students: number;
    settings: number;
    studentPhotos: number;
    logoAndSignatures: number;
  };
  studentCount: number;
  studentsWithPhotos: number;
  averagePhotoSize: number;
}

export type MultiClassCreationWarningKind =
  | "localstorage_fallback"
  | "quota_warning"
  | "quota_critical";

export interface MultiClassStorageAdvisory {
  /** Always `false` on healthy IndexedDB (Locked Decision D8: no artificial hard class cap). */
  blocked: false;
  level: "safe" | "warning" | "critical";
  storageType: "indexeddb" | "localstorage";
  warningKind: MultiClassCreationWarningKind | null;
  message: string | null;
}

/**
 * Calculate the size of a string in bytes (including UTF-8 encoding)
 */
const getStringSize = (str: string): number => {
  return new Blob([str]).size;
};

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    const parsed = JSON.parse(raw);
    return parsed == null ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

/**
 * Get comprehensive storage statistics across single-class (`ges_v1_*`) and
 * multi-class (`ges_v2_*`) `localStorage` entries.
 */
export const getStorageStats = (): StorageStats => {
  const legacyStudents = localStorage.getItem(STORAGE_KEYS.STUDENTS) || "[]";
  const legacySettings = localStorage.getItem(STORAGE_KEYS.SETTINGS) || "{}";

  const studentPayloads = [legacyStudents];
  const settingsPayloads = [legacySettings];

  if (typeof localStorage !== "undefined") {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (key.startsWith(CLASS_STUDENTS_PREFIX)) {
        const val = localStorage.getItem(key);
        if (val) studentPayloads.push(val);
      } else if (
        key.startsWith(CLASS_SETTINGS_PREFIX) ||
        key === WORKSPACE_INDEX_KEY ||
        key === SNAPSHOT_INDEX_KEY ||
        key.startsWith(SNAPSHOT_PREFIX)
      ) {
        const val = localStorage.getItem(key);
        if (val) settingsPayloads.push(val);
      }
    }
  }

  let studentsSize = 0;
  let studentPhotosSize = 0;
  let studentCount = 0;
  let studentsWithPhotos = 0;

  for (const raw of studentPayloads) {
    studentsSize += getStringSize(raw);
    const parsed = safeParseJson<unknown>(raw, []);
    if (!Array.isArray(parsed)) continue;
    studentCount += parsed.length;
    for (const item of parsed) {
      const student = item as { pictureUrl?: unknown } | null | undefined;
      if (
        student &&
        typeof student.pictureUrl === "string" &&
        student.pictureUrl.startsWith("data:image")
      ) {
        studentPhotosSize += getStringSize(student.pictureUrl);
        studentsWithPhotos++;
      }
    }
  }

  let settingsSize = 0;
  let logoAndSigsSize = 0;

  for (const raw of settingsPayloads) {
    settingsSize += getStringSize(raw);
    const parsed = safeParseJson<unknown>(raw, {});
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    const settingsData = parsed as {
      logoUrl?: unknown;
      schoolLogo?: unknown;
      headTeacherSignature?: unknown;
      teacherSignature?: unknown;
    };
    for (const val of [
      settingsData.logoUrl,
      settingsData.schoolLogo,
      settingsData.headTeacherSignature,
      settingsData.teacherSignature,
    ]) {
      if (typeof val === "string" && val.startsWith("data:image")) {
        logoAndSigsSize += getStringSize(val);
      }
    }
  }

  const totalUsed = studentsSize + settingsSize;
  const totalUsedMB = totalUsed / (1024 * 1024);

  // Estimate browser limit (conservative: 5MB for Safari)
  const estimatedLimit = 5;
  const usagePercent = (totalUsedMB / estimatedLimit) * 100;

  return {
    usedBytes: totalUsed,
    usedMB: parseFloat(totalUsedMB.toFixed(2)),
    totalEstimatedMB: estimatedLimit,
    usagePercent: parseFloat(usagePercent.toFixed(1)),
    breakdown: {
      students: studentsSize,
      settings: settingsSize,
      studentPhotos: studentPhotosSize,
      logoAndSignatures: logoAndSigsSize,
    },
    studentCount,
    studentsWithPhotos,
    averagePhotoSize:
      studentsWithPhotos > 0 ? Math.round(studentPhotosSize / studentsWithPhotos / 1024) : 0,
  };
};

/**
 * Check if localStorage fallback is approaching capacity (>70% = warning, >90% = critical).
 * Returns `"safe"` immediately when using IndexedDB (use `getAsyncStorageWarningLevel` for IDB quota checks).
 */
export const getStorageWarningLevel = (): "safe" | "warning" | "critical" => {
  if (getStorageType() === "indexeddb") {
    return "safe";
  }
  const stats = getStorageStats();
  if (stats.usagePercent >= 90) return "critical";
  if (stats.usagePercent >= 70) return "warning";
  return "safe";
};

/**
 * Storage-aware capacity check: inspects `navigator.storage.estimate()` on IndexedDB
 * and falls back to synchronous `localStorage` byte accounting when IDB is unavailable.
 */
export const getAsyncStorageWarningLevel = async (): Promise<
  "safe" | "warning" | "critical"
> => {
  if (getStorageType() === "localstorage") {
    return getStorageWarningLevel();
  }

  try {
    if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
      const { usage, quota } = await navigator.storage.estimate();
      if (typeof usage === "number" && typeof quota === "number" && quota > 0) {
        const usagePercent = (usage / quota) * 100;
        if (usagePercent >= 90) return "critical";
        if (usagePercent >= 70) return "warning";
      }
    }
  } catch {
    // Ignore storage estimate permission/support errors on restricted WebViews
  }

  return "safe";
};

/**
 * Returns `true` when creating an additional class while running on `localStorage` fallback
 * (e.g., Safari Private Mode) where ~5 MB capacity warrants a soft warning.
 */
export const isMultiClassLocalStorageWarning = (existingClassCount: number): boolean => {
  return getStorageType() === "localstorage" && existingClassCount >= 1;
};

/**
 * Evaluates Locked Decision D8 storage advisories before adding a class:
 * never imposes a hard cap on healthy IndexedDB, while reusing `70%` / `90%` quota checks
 * and issuing a soft warning when adding a 2nd+ class in `localStorage` / Private Mode.
 */
export const getMultiClassCreationAdvisory = async (
  existingClassCount: number,
): Promise<MultiClassStorageAdvisory> => {
  const storageType = getStorageType();
  const quotaLevel = await getAsyncStorageWarningLevel();

  if (quotaLevel === "critical") {
    return {
      blocked: false,
      level: "critical",
      storageType,
      warningKind: "quota_critical",
      message:
        "Device storage is above 90% capacity. Download a .repota backup and clear unused photos before adding another class.",
    };
  }

  if (storageType === "localstorage" && existingClassCount >= 1) {
    return {
      blocked: false,
      level: "warning",
      storageType,
      warningKind: "localstorage_fallback",
      message:
        quotaLevel === "warning"
          ? "Limited browser storage (Private Mode, >70% full): adding multiple classes shares a ~5 MB limit. Keep .repota backups handy."
          : "Limited browser storage (Private Mode / localStorage fallback): adding multiple classes shares a ~5 MB limit. Keep .repota backups handy.",
    };
  }

  if (quotaLevel === "warning") {
    return {
      blocked: false,
      level: "warning",
      storageType,
      warningKind: "quota_warning",
      message:
        "Device storage is above 70% capacity. Consider downloading a .repota backup or trimming large student photos.",
    };
  }

  return {
    blocked: false,
    level: "safe",
    storageType,
    warningKind: null,
    message: null,
  };
};

/**
 * Evaluates Locked Decision D8 soft storage advisories for saved Term History snapshots:
 * reuses `70%` / `90%` quota checks and issues soft warnings above `24` snapshots or when
 * running on `localStorage` fallback without imposing a hard cap.
 */
export const getSnapshotStorageAdvisory = async (
  snapshotCount: number,
): Promise<SnapshotStorageAdvisory> => {
  const storageType = getStorageType();
  const quotaLevel = await getAsyncStorageWarningLevel();

  if (quotaLevel === "critical") {
    return {
      blocked: false,
      level: "critical",
      storageType,
      warningKind: "quota_critical",
      snapshotCount,
      message:
        "Device storage is above 90% capacity. Download a workspace .repota backup and delete old snapshots you no longer need.",
    };
  }

  if (quotaLevel === "warning") {
    return {
      blocked: false,
      level: "warning",
      storageType,
      warningKind: "quota_warning",
      snapshotCount,
      message:
        "Device storage is above 70% capacity. Consider deleting older snapshots or trimming large student photos.",
    };
  }

  if (snapshotCount > SNAPSHOT_SOFT_WARNING_LIMIT) {
    return {
      blocked: false,
      level: "warning",
      storageType,
      warningKind: "snapshot_count_high",
      snapshotCount,
      message: `You have ${snapshotCount} saved snapshots (over ${SNAPSHOT_SOFT_WARNING_LIMIT}). Consider exporting a workspace .repota backup and removing old snapshots to keep Term History tidy.`,
    };
  }

  if (storageType === "localstorage" && snapshotCount >= 5) {
    return {
      blocked: false,
      level: "warning",
      storageType,
      warningKind: "localstorage_fallback",
      snapshotCount,
      message:
        "Limited browser storage (Private Mode / localStorage fallback): saved snapshots share a ~5 MB limit. Keep .repota backups handy.",
    };
  }

  return {
    blocked: false,
    level: "safe",
    storageType,
    warningKind: null,
    snapshotCount,
    message: null,
  };
};
