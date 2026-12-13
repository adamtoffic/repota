import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../constants/defaultSettings";
import { DEFAULT_SUBJECTS } from "../constants/defaultSubjects";
import type {
  ProcessedStudent,
  SchoolSettings,
  StudentRecord,
  WorkspaceIndex,
} from "../types";

const harness = vi.hoisted(() => ({
  appData: new Map<string, unknown>(),
  mediaBlobs: new Map<string, string>(),
  failNextOpen: false,
}));

vi.mock("idb", () => {
  const createFakeDb = () => ({
    objectStoreNames: {
      contains: (name: string) => name === "app-data" || name === "media-blobs",
    },
    put: async (store: string, value: unknown, key: string) => {
      if (store === "app-data") harness.appData.set(key, value);
      if (store === "media-blobs") harness.mediaBlobs.set(key, value as string);
      return key;
    },
    get: async (store: string, key: string) => {
      if (store === "app-data") return harness.appData.get(key);
      if (store === "media-blobs") return harness.mediaBlobs.get(key);
      return undefined;
    },
    delete: async (store: string, key: string) => {
      if (store === "app-data") harness.appData.delete(key);
      if (store === "media-blobs") harness.mediaBlobs.delete(key);
    },
    clear: async (store: string) => {
      if (store === "app-data") harness.appData.clear();
      if (store === "media-blobs") harness.mediaBlobs.clear();
    },
    close: vi.fn(),
    transaction: (storeNames: string | string[]) => {
      const names = Array.isArray(storeNames) ? storeNames : [storeNames];
      const appSnapshot = new Map(harness.appData);
      const mediaSnapshot = new Map(harness.mediaBlobs);
      let aborted = false;

      const makeStoreProxy = (name: string) => ({
        put: async (value: unknown, key: string) => {
          if (name === "app-data") harness.appData.set(key, value);
          if (name === "media-blobs") harness.mediaBlobs.set(key, value as string);
          return key;
        },
        get: async (key: string) =>
          name === "app-data" ? harness.appData.get(key) : harness.mediaBlobs.get(key),
        delete: async (key: string) => {
          if (name === "app-data") harness.appData.delete(key);
          if (name === "media-blobs") harness.mediaBlobs.delete(key);
        },
        getAllKeys: async () =>
          name === "media-blobs"
            ? Array.from(harness.mediaBlobs.keys())
            : Array.from(harness.appData.keys()),
      });

      return {
        store: makeStoreProxy(names[0]),
        objectStore: (name: string) => makeStoreProxy(name),
        abort: () => {
          aborted = true;
          harness.appData.clear();
          for (const [k, v] of appSnapshot.entries()) harness.appData.set(k, v);
          harness.mediaBlobs.clear();
          for (const [k, v] of mediaSnapshot.entries()) harness.mediaBlobs.set(k, v);
        },
        done: Promise.resolve().then(() => {
          if (aborted) throw new Error("Transaction aborted");
        }),
      };
    },
  });

  return {
    openDB: vi.fn(async () => {
      if (harness.failNextOpen) {
        harness.failNextOpen = false;
        throw new Error("IDB disabled");
      }
      return createFakeDb();
    }),
  };
});

import {
  buildEncryptedWorkspaceBackupArtifact,
  parseIncomingAnyBackupContent,
} from "../components/backup/backupOperations";
import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";
import {
  createWorkspaceBackupPayload,
  importWorkspaceBackupAtomically,
  validateWorkspaceBackup,
} from "../utils/backupValidation";
import { createMultiClassDemoPreset } from "../utils/demoData";
import {
  IDB_KEYS,
  clearAllStorage,
  deleteAllWorkspaceEntries,
  deleteFromStorage,
  getClassSettingsKey,
  getClassStudentsKey,
  getSnapshotStorageKey,
  getStorageType,
  hasStoredSnapshots,
  initStorage,
  loadFromStorageResult,
  loadWorkspaceSnapshotsForExport,
  replaceWorkspaceEntriesInStorage,
  saveToStorage,
} from "../utils/idbStorage";
import {
  SNAPSHOT_SOFT_WARNING_LIMIT,
  getSnapshotStorageAdvisory,
} from "../utils/storageMonitor";
import {
  buildTermSnapshot,
  deleteDemoTermSnapshots,
  deleteTermSnapshot,
  isDemoOnlyDataset,
  loadTermSnapshotIndex,
  loadTermSnapshotPayload,
  renameTermSnapshot,
  resolveSnapshotWorkspaceClassId,
  saveTermSnapshot,
} from "../utils/termSnapshots";

const NOW = "2026-12-10T09:00:00.000Z";
const LARGE_PHOTO = `data:image/jpeg;base64,${"A".repeat(2000)}`;
const LARGE_LOGO = `data:image/png;base64,${"L".repeat(1500)}`;

function makeJhsSettings(overrides: Partial<SchoolSettings> = {}): SchoolSettings {
  return {
    ...DEFAULT_SETTINGS,
    schoolName: "Accra Model JHS",
    className: "JHS 1A",
    level: "JHS",
    academicYear: "2025/2026",
    term: "First Term",
    examType: "TERMLY",
    classScoreMax: 50,
    examScoreMax: 50,
    defaultSubjects: [...DEFAULT_SUBJECTS.JHS],
    logoUrl: LARGE_LOGO,
    headTeacherSignature: LARGE_LOGO,
    teacherSignature: LARGE_LOGO,
    componentLibrary: [{ name: "CAT 1", maxScore: 20, category: "CAT" }],
    subjectComponentMap: {
      Mathematics: [{ name: "CAT 1", maxScore: 20, category: "CAT" }],
    },
    ...overrides,
  };
}

function makeRichStudents(count: number, subjects: string[]): ProcessedStudent[] {
  return Array.from({ length: count }, (_, idx) => {
    const base = 25 + (idx % 20);
    return {
      id: `11111111-1111-4111-8111-${String(idx + 1).padStart(12, "0")}`,
      name: `Student ${idx + 1}`,
      className: "JHS 1A",
      gender: idx % 2 === 0 ? "Female" : "Male",
      pictureUrl: idx % 2 === 0 ? LARGE_PHOTO : "idb-blob://student-photo:default:s1",
      attendancePresent: 65,
      age: 13,
      averageScore: 72,
      totalScore: 648,
      classPosition: `${idx + 1}st`,
      levelPosition: `${idx + 1}st`,
      levelSize: 120,
      levelGroupName: "JHS 1",
      aggregate: 12,
      subjects: subjects.map((subName) => ({
        id: `22222222-2222-4222-8222-${String(idx + 1).padStart(12, "0")}`,
        name: subName,
        classScore: base,
        examScore: base + 5,
        examRawScore: Math.round(((base + 5) / 50) * 100),
        savedDirectClassScore: base,
        savedDirectClassScoreMax: 50,
        totalScore: base * 2 + 5,
        grade: 2,
        remark: "Very Good",
        subjectPosition: "1st",
        levelSubjectPosition: "2nd",
        classScoreComponents: [
          { id: "c1", name: "CAT 1", score: 15, maxScore: 20, category: "CAT" },
          { id: "c2", name: "Project", score: 18, maxScore: 20, category: "PROJECT" },
        ],
      })),
    } as unknown as ProcessedStudent;
  });
}

describe("Batch 4A — TermSnapshot sanitization, storage, bounds, and workspace backup", () => {
  beforeEach(async () => {
    harness.appData.clear();
    harness.mediaBlobs.clear();
    harness.failNextOpen = false;
    localStorage.clear();
    await initStorage();
    await clearAllStorage();
  });

  it("strips media blobs, SBA component bloat, and derived fields while keeping snapshots compact and preserving weighted exam scores", () => {
    const settings = makeJhsSettings();
    const students = makeRichStudents(40, settings.defaultSubjects);
    const { meta, payload } = buildTermSnapshot({
      students,
      settings,
      classId: DEFAULT_CLASS_ID,
      source: "manual",
      nowIso: NOW,
    });

    expect(meta.id).toMatch(/^snap-/);
    expect(meta.label).toBe("JHS 1A • First Term • 2025/2026");
    expect(meta.summary.totalStudents).toBe(40);
    expect(meta.summary.gradedStudents).toBe(40);
    expect(meta.summary.meanAggregate).not.toBeNull();
    expect(meta.summary.subjectCount).toBe(settings.defaultSubjects.length);

    // Media & SBA fields stripped from settings
    const sObj = payload.settings as unknown as Record<string, unknown>;
    expect(sObj.logoUrl).toBeUndefined();
    expect(sObj.headTeacherSignature).toBeUndefined();
    expect(sObj.teacherSignature).toBeUndefined();
    expect(sObj.componentLibrary).toBeUndefined();
    expect(sObj.subjectComponentMap).toBeUndefined();

    // Photos, derived fields, and SBA breakdowns stripped from students; weighted examScore preserved
    const first = payload.students[0] as unknown as Record<string, unknown>;
    expect(first.pictureUrl).toBeUndefined();
    expect(first.classPosition).toBeUndefined();
    expect(first.levelPosition).toBeUndefined();
    expect(first.levelSize).toBeUndefined();
    expect(first.levelGroupName).toBeUndefined();
    expect(first.aggregate).toBeUndefined();

    const firstSub = payload.students[0].subjects[0] as unknown as Record<string, unknown>;
    expect(firstSub.classScoreComponents).toBeUndefined();
    expect(firstSub.savedDirectClassScore).toBeUndefined();
    expect(firstSub.savedDirectClassScoreMax).toBeUndefined();
    expect(firstSub.levelSubjectPosition).toBeUndefined();
    expect(firstSub.examScore).toBe(30);
    expect(firstSub.examRawScore).toBe(60);

    // Compact payload size even for 40 students x 9 subjects (dramatically smaller than unstripped media+SBA payload)
    const rawBytes = new Blob([JSON.stringify({ students, settings })]).size;
    const serializedBytes = new Blob([JSON.stringify(payload)]).size;
    expect(serializedBytes).toBeLessThan(55 * 1024);
    expect(serializedBytes).toBeLessThan(rawBytes * 0.45);
    expect(meta.approxBytes).toBeGreaterThan(0);

    // KG snapshots have null meanAggregate
    const kgSettings = makeJhsSettings({
      level: "KG",
      className: "KG 1",
      defaultSubjects: ["Literacy", "Numeracy"],
    });
    const kgSnap = buildTermSnapshot({
      students: makeRichStudents(3, ["Literacy", "Numeracy"]),
      settings: kgSettings,
      source: "manual",
      nowIso: NOW,
    });
    expect(kgSnap.meta.summary.meanAggregate).toBeNull();
  });

  it("persists, lists, loads, renames, and deletes snapshots in IndexedDB without disturbing media-blobs", async () => {
    const settings = makeJhsSettings();
    const students = makeRichStudents(3, ["English Language", "Mathematics"]);

    // Seed active class with photos in media-blobs
    await saveToStorage(getClassStudentsKey(DEFAULT_CLASS_ID), students);
    await saveToStorage(getClassSettingsKey(DEFAULT_CLASS_ID), settings);
    const mediaCountBefore = harness.mediaBlobs.size;
    expect(mediaCountBefore).toBeGreaterThan(0);

    const saved = await saveTermSnapshot({
      students,
      settings,
      classId: DEFAULT_CLASS_ID,
      label: "Term 1 Archive",
      source: "manual",
      nowIso: NOW,
    });
    expect(saved.ok).toBe(true);
    expect(saved.meta?.label).toBe("Term 1 Archive");
    expect(await hasStoredSnapshots()).toBe(true);

    const index = await loadTermSnapshotIndex();
    expect(index.snapshots).toHaveLength(1);
    expect(harness.appData.has(getSnapshotStorageKey(saved.meta!.id))).toBe(true);

    const loaded = await loadTermSnapshotPayload(saved.meta!.id);
    expect(loaded?.students).toHaveLength(3);
    expect(loaded?.students[0].pictureUrl).toBeUndefined();

    const renamed = await renameTermSnapshot(saved.meta!.id, "JHS 1A Mid-Year");
    expect(renamed.ok).toBe(true);
    expect(renamed.meta?.label).toBe("JHS 1A Mid-Year");
    const indexAfterRename = await loadTermSnapshotIndex();
    expect(indexAfterRename.snapshots[0].label).toBe("JHS 1A Mid-Year");

    // media-blobs untouched throughout snapshot lifecycle
    expect(harness.mediaBlobs.size).toBe(mediaCountBefore);

    const deleted = await deleteTermSnapshot(saved.meta!.id);
    expect(deleted.ok).toBe(true);
    expect((await loadTermSnapshotIndex()).snapshots).toHaveLength(0);
    expect(harness.appData.has(getSnapshotStorageKey(saved.meta!.id))).toBe(false);
    expect(harness.mediaBlobs.size).toBe(mediaCountBefore);
    expect(await hasStoredSnapshots()).toBe(false);
    expect(await loadWorkspaceSnapshotsForExport()).toBeUndefined();
  });

  it("identifies demo-only classes vs mixed real+demo classes and cleans only demo snapshots", async () => {
    const settings = makeJhsSettings();
    const preset = createMultiClassDemoPreset(settings);

    expect(isDemoOnlyDataset(preset.streams[0].students, true)).toBe(true);
    expect(isDemoOnlyDataset([], true)).toBe(true);
    expect(isDemoOnlyDataset([], false)).toBe(false);

    const realStudent = makeRichStudents(1, ["English Language"])[0];
    expect(isDemoOnlyDataset([preset.streams[0].students[0], realStudent], true)).toBe(false);

    const realSnap = await saveTermSnapshot({
      students: [realStudent],
      settings,
      classId: DEFAULT_CLASS_ID,
      label: "Real Term 1",
      source: "manual",
      nowIso: NOW,
    });
    const demoSnap = await saveTermSnapshot({
      students: preset.previousTermSnapshot.students,
      settings: preset.previousTermSnapshot.settings,
      classId: "cls-demo",
      label: preset.previousTermSnapshot.label,
      source: "demo",
      isDemo: true,
      nowIso: NOW,
    });

    expect(realSnap.ok && demoSnap.ok).toBe(true);
    expect((await loadTermSnapshotIndex()).snapshots).toHaveLength(2);

    const cleared = await deleteDemoTermSnapshots();
    expect(cleared).toEqual({ ok: true, removedCount: 1 });

    const remaining = await loadTermSnapshotIndex();
    expect(remaining.snapshots).toHaveLength(1);
    expect(remaining.snapshots[0].id).toBe(realSnap.meta!.id);
    expect(harness.appData.has(getSnapshotStorageKey(demoSnap.meta!.id))).toBe(false);
  });

  it("evaluates Locked Decision D8 soft advisories at >24 snapshots, 70%/90% quota, and localStorage fallback", async () => {
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 10, quota: 100 }),
      },
    });

    expect(SNAPSHOT_SOFT_WARNING_LIMIT).toBe(24);
    expect(await getSnapshotStorageAdvisory(24)).toMatchObject({
      blocked: false,
      level: "safe",
      warningKind: null,
    });

    expect(await getSnapshotStorageAdvisory(25)).toMatchObject({
      blocked: false,
      level: "warning",
      warningKind: "snapshot_count_high",
    });

    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 75, quota: 100 }),
      },
    });
    expect(await getSnapshotStorageAdvisory(3)).toMatchObject({
      blocked: false,
      level: "warning",
      warningKind: "quota_warning",
    });

    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 95, quota: 100 }),
      },
    });
    expect(await getSnapshotStorageAdvisory(3)).toMatchObject({
      blocked: false,
      level: "critical",
      warningKind: "quota_critical",
    });

    // localStorage fallback warning
    harness.failNextOpen = true;
    localStorage.clear();
    await initStorage();
    expect(getStorageType()).toBe("localstorage");
    expect(await getSnapshotStorageAdvisory(5)).toMatchObject({
      blocked: false,
      level: "warning",
      storageType: "localstorage",
      warningKind: "localstorage_fallback",
    });
  });

  it("round-trips structured snapshots in repota-workspace-v2 backups, strips smuggled media/SBA, and cleans snapshots on workspace reset", async () => {
    const settings = makeJhsSettings();
    const students = makeRichStudents(2, ["English Language", "Mathematics"]);
    const savedSnap = await saveTermSnapshot({
      students,
      settings,
      classId: DEFAULT_CLASS_ID,
      label: "Term 1 2025/2026",
      source: "manual",
      nowIso: NOW,
    });
    expect(savedSnap.ok).toBe(true);

    const workspaceIndex: WorkspaceIndex = {
      version: 2,
      activeClassId: DEFAULT_CLASS_ID,
      classes: [
        {
          id: DEFAULT_CLASS_ID,
          name: "JHS 1A",
          level: "JHS",
          academicYear: "2025/2026",
          term: "Second Term",
          examType: "TERMLY",
          studentCount: 2,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      levelGroups: [],
      updatedAt: NOW,
    };

    const exportedSnaps = await loadWorkspaceSnapshotsForExport();
    expect(exportedSnaps).toBeDefined();

    const artifact = await buildEncryptedWorkspaceBackupArtifact({
      workspaceIndex,
      classes: {
        [DEFAULT_CLASS_ID]: {
          students,
          settings: settings as unknown as Record<string, unknown>,
        },
      },
      includeStudentPhotos: false,
      snapshots: exportedSnaps,
      usePassword: false,
      password: "",
      passwordHint: "",
    });

    const parsed = await parseIncomingAnyBackupContent(await artifact.blob.text());
    expect(parsed.requiresPassword).toBe(false);
    if (parsed.requiresPassword || parsed.kind !== "workspace") {
      throw new Error("Expected workspace backup");
    }
    expect(parsed.validated.snapshots?.items?.[savedSnap.meta!.id]).toBeDefined();

    // Tampered snapshot payload smuggling pictureUrl + classScoreComponents is sanitized; orphan items dropped
    const rawPayload = createWorkspaceBackupPayload({
      workspaceIndex,
      classes: {
        [DEFAULT_CLASS_ID]: {
          students,
          settings: settings as unknown as Record<string, unknown>,
        },
      },
      includeStudentPhotos: false,
      snapshots: {
        index: exportedSnaps!.index,
        items: {
          [savedSnap.meta!.id]: {
            ...(exportedSnaps!.items[savedSnap.meta!.id] as Record<string, unknown>),
            students: students,
            settings: settings,
          },
          "snap-orphan": exportedSnaps!.items[savedSnap.meta!.id],
        },
      },
    });
    const validated = validateWorkspaceBackup(rawPayload);
    expect(Object.keys(validated.snapshots?.items ?? {})).toEqual([savedSnap.meta!.id]);
    const sanitizedSnap = validated.snapshots!.items![savedSnap.meta!.id] as {
      students: StudentRecord[];
      settings: Record<string, unknown>;
    };
    expect(sanitizedSnap.students[0].pictureUrl).toBeUndefined();
    expect(sanitizedSnap.students[0].subjects[0].classScoreComponents).toBeUndefined();
    expect(sanitizedSnap.settings.logoUrl).toBeUndefined();

    // Missing referenced snapshot item throws
    expect(() =>
      validateWorkspaceBackup({
        ...rawPayload,
        snapshots: { index: exportedSnaps!.index, items: {} },
      }),
    ).toThrow(/missing snapshot data/i);

    // Atomic workspace restore clears existing snapshots even when incoming v2 backup omits `snapshots`
    const incomingNoSnapshotsPayload = createWorkspaceBackupPayload({
      workspaceIndex,
      classes: {
        [DEFAULT_CLASS_ID]: {
          students,
          settings: settings as unknown as Record<string, unknown>,
        },
      },
      includeStudentPhotos: false,
    });
    await importWorkspaceBackupAtomically(incomingNoSnapshotsPayload, {
      load: loadFromStorageResult,
      save: saveToStorage,
      remove: deleteFromStorage,
      replaceWorkspaceBatch: replaceWorkspaceEntriesInStorage,
    });
    expect((await loadTermSnapshotIndex()).snapshots).toHaveLength(0);
    expect(harness.appData.has(getSnapshotStorageKey(savedSnap.meta!.id))).toBe(false);

    // Re-save a snapshot and verify deleteAllWorkspaceEntries wipes snapshot keys too
    const savedAgain = await saveTermSnapshot({
      students,
      settings,
      classId: DEFAULT_CLASS_ID,
      source: "manual",
      nowIso: NOW,
    });
    expect(harness.appData.has(IDB_KEYS.SNAPSHOT_INDEX)).toBe(true);
    expect(harness.appData.has(getSnapshotStorageKey(savedAgain.meta!.id))).toBe(true);
    await deleteAllWorkspaceEntries();
    expect(harness.appData.has(IDB_KEYS.SNAPSHOT_INDEX)).toBe(false);
    expect(harness.appData.has(getSnapshotStorageKey(savedAgain.meta!.id))).toBe(false);
  });

  it("fails closed when snapshot index in storage is corrupted and resolves workspace class links safely", async () => {
    const settings = makeJhsSettings();
    const students = makeRichStudents(2, ["English Language", "Mathematics"]);

    // Corrupted index refuses overwrite instead of orphaning prior snapshots
    await saveToStorage(IDB_KEYS.SNAPSHOT_INDEX, { version: 99, corrupted: true });
    const res = await saveTermSnapshot({
      students,
      settings,
      classId: DEFAULT_CLASS_ID,
      source: "manual",
      nowIso: NOW,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/invalid/i);
    expect(harness.appData.get(IDB_KEYS.SNAPSHOT_INDEX)).toEqual({ version: 99, corrupted: true });

    // Workspace class linking: sourceClassId -> default identity -> unique className+level -> undefined
    const workspaceClasses = [
      {
        id: DEFAULT_CLASS_ID,
        name: "JHS 1A",
        level: "JHS" as const,
        academicYear: "2025/2026",
        term: "Second Term" as const,
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "cls-1b",
        name: "JHS 1B",
        level: "JHS" as const,
        academicYear: "2025/2026",
        term: "Second Term" as const,
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "cls-dup-1",
        name: "JHS 2A",
        level: "JHS" as const,
        academicYear: "2025/2026",
        term: "First Term" as const,
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "cls-dup-2",
        name: "JHS 2A",
        level: "JHS" as const,
        academicYear: "2024/2025",
        term: "Third Term" as const,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];

    expect(
      resolveSnapshotWorkspaceClassId({
        sourceClassId: "cls-1b",
        settings: { className: "JHS 1B", level: "JHS" },
        workspaceClasses,
      }),
    ).toBe("cls-1b");

    // "default" sourceClassId only links when className + level align
    expect(
      resolveSnapshotWorkspaceClassId({
        sourceClassId: DEFAULT_CLASS_ID,
        settings: { className: "JHS 1A", level: "JHS" },
        workspaceClasses,
      }),
    ).toBe(DEFAULT_CLASS_ID);
    expect(
      resolveSnapshotWorkspaceClassId({
        sourceClassId: DEFAULT_CLASS_ID,
        settings: { className: "JHS 3C", level: "JHS" },
        workspaceClasses,
      }),
    ).toBeUndefined();

    // Unique normalized className + level match
    expect(
      resolveSnapshotWorkspaceClassId({
        settings: { className: "jhs1 b", level: "JHS" },
        workspaceClasses,
      }),
    ).toBe("cls-1b");

    // Ambiguous duplicate className + level stays unlinked
    expect(
      resolveSnapshotWorkspaceClassId({
        settings: { className: "JHS 2A", level: "JHS" },
        workspaceClasses,
      }),
    ).toBeUndefined();
  });
});
