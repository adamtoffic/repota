import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../constants/defaultSettings";
import type { SchoolSettings, StudentRecord, WorkspaceIndex } from "../types";

const harness = vi.hoisted(() => ({
  appData: new Map<string, unknown>(),
  mediaBlobs: new Map<string, string>(),
  failNextOpen: false,
  throwOnAppPutKey: null as string | null,
  throwOnMediaPutKey: null as string | null,
  disableCursor: false,
  cursorOpenedCount: 0,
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

      const makeStoreProxy = (name: string) => {
        const base: Record<string, unknown> = {
          put: async (value: unknown, key: string) => {
            if (name === "app-data") {
              if (harness.throwOnAppPutKey === key) {
                throw new Error(`Simulated write failure on ${key}`);
              }
              harness.appData.set(key, value);
            }
            if (name === "media-blobs") {
              if (harness.throwOnMediaPutKey === key) {
                throw new Error(`Simulated media write failure on ${key}`);
              }
              harness.mediaBlobs.set(key, value as string);
            }
            return key;
          },
          get: async (key: string) => {
            if (name === "app-data") return harness.appData.get(key);
            if (name === "media-blobs") return harness.mediaBlobs.get(key);
            return undefined;
          },
          delete: async (key: string) => {
            if (name === "app-data") harness.appData.delete(key);
            if (name === "media-blobs") harness.mediaBlobs.delete(key);
          },
          getAllKeys: async () =>
            name === "media-blobs"
              ? Array.from(harness.mediaBlobs.keys())
              : Array.from(harness.appData.keys()),
        };

        if (!harness.disableCursor && name === "media-blobs") {
          base.openCursor = async () => {
            harness.cursorOpenedCount += 1;
            const entries = Array.from(harness.mediaBlobs.entries());
            let idx = 0;
            const makeCursor = (): {
              key: string;
              value: string;
              continue: () => Promise<unknown>;
            } | null => {
              if (idx >= entries.length) return null;
              const [key, value] = entries[idx];
              return {
                key,
                value,
                continue: async () => {
                  idx += 1;
                  return makeCursor();
                },
              };
            };
            return makeCursor();
          };
        }

        return base;
      };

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
  buildEncryptedBackupArtifact,
  buildEncryptedWorkspaceBackupArtifact,
  parseIncomingAnyBackupContent,
  parseIncomingBackupContent,
} from "../components/backup/backupOperations";
import {
  IncompleteRollbackError,
  WORKSPACE_BACKUP_FORMAT,
  createBackupPayload,
  createWorkspaceBackupPayload,
  importWorkspaceBackupAtomically,
  isWorkspaceBackupPayload,
  validateBackup,
  validateWorkspaceBackup,
} from "../utils/backupValidation";
import {
  DEFAULT_CLASS_ID,
  IDB_KEYS,
  StorageBatchRollbackError,
  deleteFromStorage,
  estimateWorkspaceMediaBytes,
  getClassSettingsKey,
  getClassStudentsKey,
  getStorageType,
  hasStoredSnapshots,
  initStorage,
  loadFromStorageResult,
  loadWorkspaceSnapshotsForExport,
  replaceWorkspaceEntriesInStorage,
  saveToStorage,
} from "../utils/idbStorage";

const NOW = "2026-12-01T10:00:00.000Z";
const LARGE_PHOTO = `data:image/jpeg;base64,${"A".repeat(800)}`;
const LARGE_LOGO = `data:image/png;base64,${"L".repeat(700)}`;

function makeSettings(overrides: Partial<SchoolSettings> = {}): SchoolSettings {
  return {
    ...DEFAULT_SETTINGS,
    schoolName: "Accra Academy JHS",
    className: "JHS 1A",
    level: "JHS",
    academicYear: "2025/2026",
    term: "First Term",
    defaultSubjects: ["English Language", "Mathematics"],
    classScoreMax: 50,
    examScoreMax: 50,
    schoolType: "STANDARD",
    examType: "TERMLY",
    ...overrides,
  };
}

function makeStudent(id: string, name: string, className: string, pictureUrl?: string): StudentRecord {
  return {
    id,
    name,
    className,
    gender: "Female",
    ...(pictureUrl ? { pictureUrl } : {}),
    subjects: [
      { id: "sub-1", name: "English Language", classScore: 40, examScore: 42 },
      { id: "sub-2", name: "Mathematics", classScore: 38, examScore: 40 },
    ],
  };
}

function makeWorkspaceIndex(activeClassId = DEFAULT_CLASS_ID): WorkspaceIndex {
  return {
    version: 2,
    activeClassId,
    classes: [
      {
        id: DEFAULT_CLASS_ID,
        name: "JHS 1A",
        level: "JHS",
        academicYear: "2025/2026",
        term: "First Term",
        examType: "TERMLY",
        studentCount: 1,
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "cls-b",
        name: "JHS 1B",
        level: "JHS",
        academicYear: "2025/2026",
        term: "First Term",
        examType: "TERMLY",
        studentCount: 1,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    levelGroups: [
      {
        id: "grp-jhs1",
        name: "JHS 1",
        level: "JHS",
        classIds: [DEFAULT_CLASS_ID, "cls-b"],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    updatedAt: NOW,
  };
}

describe("Batch 2C: Full-Workspace .repota v2 Backup, Media Guard & Atomic Restore", () => {
  beforeEach(async () => {
    localStorage.clear();
    harness.appData.clear();
    harness.mediaBlobs.clear();
    harness.failNextOpen = false;
    harness.throwOnAppPutKey = null;
    harness.throwOnMediaPutKey = null;
    harness.disableCursor = false;
    harness.cursorOpenedCount = 0;
    await initStorage();
  });

  it("encrypts and decrypts both v1 single-class and v2 full-workspace .repota files cleanly", async () => {
    const classASettings = makeSettings({ className: "JHS 1A", logoUrl: LARGE_LOGO });
    const classBSettings = makeSettings({ className: "JHS 1B", logoUrl: LARGE_LOGO });
    const classAStudents = [makeStudent("stu-1", "Ama Mensah", "JHS 1A", LARGE_PHOTO)];
    const classBStudents = [makeStudent("stu-2", "Kofi Boateng", "JHS 1B", LARGE_PHOTO)];

    // 1. v1 single-class app-sealed round-trip
    const v1Artifact = await buildEncryptedBackupArtifact({
      parsedStudents: classAStudents,
      parsedSettings: classASettings as unknown as Record<string, unknown>,
      usePassword: false,
      password: "",
      passwordHint: "",
      sourceClassId: DEFAULT_CLASS_ID,
    });
    const v1Text = await v1Artifact.blob.text();
    const v1Parsed = await parseIncomingAnyBackupContent(v1Text);
    expect(v1Parsed.requiresPassword).toBe(false);
    if (v1Parsed.requiresPassword || v1Parsed.kind !== "class") {
      throw new Error("Expected unlocked class backup");
    }
    expect(v1Parsed.validated.students).toHaveLength(1);
    expect(v1Parsed.validated.sourceClassId).toBe(DEFAULT_CLASS_ID);

    // 2. v2 full-workspace password-locked round-trip (with snapshots)
    const workspaceIndex = makeWorkspaceIndex();
    const v2Artifact = await buildEncryptedWorkspaceBackupArtifact({
      workspaceIndex,
      classes: {
        [DEFAULT_CLASS_ID]: {
          students: classAStudents,
          settings: classASettings as unknown as Record<string, unknown>,
        },
        "cls-b": {
          students: classBStudents,
          settings: classBSettings as unknown as Record<string, unknown>,
        },
      },
      includeStudentPhotos: true,
      snapshots: {
        index: [{ id: "snap-1", classId: DEFAULT_CLASS_ID, label: "Term 1 2025/2026" }],
        items: { "snap-1": { students: classAStudents, settings: classASettings } },
      },
      usePassword: true,
      password: "secret-pass",
      passwordHint: "School motto",
    });

    expect(v2Artifact.fileName).toMatch(/Accra_Academy_JHS_Workspace_2Classes_.*\.repota$/);
    expect(v2Artifact.classCount).toBe(2);
    expect(v2Artifact.totalStudents).toBe(2);
    expect(v2Artifact.levelGroupsCount).toBe(1);

    const v2Text = await v2Artifact.blob.text();
    const promptResult = await parseIncomingAnyBackupContent(v2Text);
    expect(promptResult).toEqual({ requiresPassword: true, hint: "School motto" });

    const v2Parsed = await parseIncomingAnyBackupContent(v2Text, "secret-pass");
    expect(v2Parsed.requiresPassword).toBe(false);
    if (v2Parsed.requiresPassword || v2Parsed.kind !== "workspace") {
      throw new Error("Expected unlocked workspace backup");
    }
    expect(v2Parsed.validated.backupFormat).toBe(WORKSPACE_BACKUP_FORMAT);
    expect(v2Parsed.validated.classCount).toBe(2);
    expect(v2Parsed.validated.totalStudents).toBe(2);
    expect(v2Parsed.validated.workspaceIndex.levelGroups).toHaveLength(1);
    expect(v2Parsed.validated.snapshots?.items?.["snap-1"]).toBeDefined();

    // Single-class parser rejects v2 workspace files with guidance
    await expect(parseIncomingBackupContent(v2Text, "secret-pass")).rejects.toThrow(
      /full-workspace backup/i,
    );
  });

  it("validates v2 payloads strictly and omits orphaned classes or invalid structures", () => {
    const index = makeWorkspaceIndex();
    const validPayload = createWorkspaceBackupPayload({
      workspaceIndex: index,
      classes: {
        [DEFAULT_CLASS_ID]: {
          students: [makeStudent("s1", "Abena", "JHS 1A")],
          settings: makeSettings() as unknown as Record<string, unknown>,
        },
        "cls-b": {
          students: [makeStudent("s2", "Yaw", "JHS 1B")],
          settings: makeSettings({ className: "JHS 1B" }) as unknown as Record<string, unknown>,
        },
      },
      includeStudentPhotos: false,
    });

    expect(isWorkspaceBackupPayload(validPayload)).toBe(true);
    expect(isWorkspaceBackupPayload(createBackupPayload([], makeSettings() as unknown as Record<string, unknown>))).toBe(false);
    expect(() => validateBackup(validPayload)).toThrow(/full-workspace backup/i);

    // Extra unreferenced keys in `classes` are stripped during validation
    const withOrphan = {
      ...validPayload,
      classes: {
        ...validPayload.classes,
        "orphan-cls": {
          students: [makeStudent("o1", "Orphan", "JHS 9")],
          settings: makeSettings(),
        },
      },
    };
    const validated = validateWorkspaceBackup(withOrphan);
    expect(Object.keys(validated.classes)).toEqual([DEFAULT_CLASS_ID, "cls-b"]);

    // Missing class data referenced in workspaceIndex throws
    const missingClass = {
      ...validPayload,
      classes: { [DEFAULT_CLASS_ID]: validPayload.classes[DEFAULT_CLASS_ID] },
    };
    expect(() => validateWorkspaceBackup(missingClass)).toThrow(/missing data for class/i);

    // Object.prototype key (e.g. "constructor") in workspaceIndex without own property in classes throws
    const protoKeyClass = {
      ...validPayload,
      workspaceIndex: {
        ...index,
        classes: [
          index.classes[0],
          { ...index.classes[1], id: "constructor", name: "Constructor Class" },
        ],
        levelGroups: [],
      },
    };
    expect(() => validateWorkspaceBackup(protoKeyClass)).toThrow(/missing data for class/i);

    // Invalid student inside class B throws
    const badStudent = {
      ...validPayload,
      classes: {
        ...validPayload.classes,
        "cls-b": {
          ...validPayload.classes["cls-b"],
          students: [{ name: "No ID" }],
        },
      },
    };
    expect(() => validateWorkspaceBackup(badStudent)).toThrow(/JHS 1B.*index 0/i);
  });

  it("estimates workspace media bytes via streaming cursor and localStorage fallback, and exports snapshots", async () => {
    await saveToStorage(getClassStudentsKey(DEFAULT_CLASS_ID), [
      makeStudent("s1", "Ama", "JHS 1A", LARGE_PHOTO),
    ]);
    await saveToStorage(
      getClassSettingsKey(DEFAULT_CLASS_ID),
      makeSettings({ logoUrl: LARGE_LOGO }),
    );
    await saveToStorage(getClassStudentsKey("cls-b"), [
      makeStudent("s2", "Kofi", "JHS 1B", `${LARGE_PHOTO}EXTRA`),
    ]);
    // Unrelated orphaned blob should NOT be counted when scoping to [DEFAULT_CLASS_ID, "cls-b"]
    harness.mediaBlobs.set("student-photo:orphan:s99", "X".repeat(5000));

    const scopedEstimate = await estimateWorkspaceMediaBytes([DEFAULT_CLASS_ID, "cls-b"]);
    expect(harness.cursorOpenedCount).toBe(1);
    expect(scopedEstimate.studentPhotosCount).toBe(2);
    expect(scopedEstimate.studentPhotosBytes).toBe(LARGE_PHOTO.length * 2 + "EXTRA".length);
    expect(scopedEstimate.settingsMediaBytes).toBe(LARGE_LOGO.length);
    expect(scopedEstimate.totalMediaBytes).toBe(
      scopedEstimate.studentPhotosBytes + scopedEstimate.settingsMediaBytes,
    );

    // Fallback path when openCursor is unavailable
    harness.disableCursor = true;
    const noCursorEstimate = await estimateWorkspaceMediaBytes([DEFAULT_CLASS_ID]);
    expect(noCursorEstimate.studentPhotosCount).toBe(1);
    expect(noCursorEstimate.studentPhotosBytes).toBe(LARGE_PHOTO.length);

    // Snapshot detection & export helper
    expect(await hasStoredSnapshots()).toBe(false);
    await saveToStorage(IDB_KEYS.SNAPSHOT_INDEX, [{ id: "snap-1" }]);
    await saveToStorage("ges_v2_snapshot:snap-1", { summary: { avg: 72 } });
    expect(await hasStoredSnapshots()).toBe(true);
    const exportedSnaps = await loadWorkspaceSnapshotsForExport();
    expect(exportedSnaps).toEqual({
      index: [{ id: "snap-1" }],
      items: { "snap-1": { summary: { avg: 72 } } },
    });

    // localStorage fallback estimation
    harness.failNextOpen = true;
    localStorage.clear();
    await initStorage();
    expect(getStorageType()).toBe("localstorage");
    localStorage.setItem(
      getClassStudentsKey(DEFAULT_CLASS_ID),
      JSON.stringify([makeStudent("s1", "Ama", "JHS 1A", LARGE_PHOTO)]),
    );
    localStorage.setItem(
      getClassSettingsKey(DEFAULT_CLASS_ID),
      JSON.stringify(makeSettings({ logoUrl: LARGE_LOGO })),
    );
    const lsEstimate = await estimateWorkspaceMediaBytes([DEFAULT_CLASS_ID]);
    expect(lsEstimate.studentPhotosCount).toBe(1);
    expect(lsEstimate.studentPhotosBytes).toBe(LARGE_PHOTO.length);
    expect(lsEstimate.settingsMediaBytes).toBe(LARGE_LOGO.length);
  });

  it("atomically replaces multi-class workspace in IndexedDB, cleans stale blobs, and rolls back on write error", async () => {
    // Seed existing workspace with default + cls-old + photos
    const oldIndex: WorkspaceIndex = {
      version: 2,
      activeClassId: "cls-old",
      classes: [
        {
          id: DEFAULT_CLASS_ID,
          name: "Old Default",
          level: "JHS",
          academicYear: "2024/2025",
          term: "Third Term",
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          id: "cls-old",
          name: "Old Stream",
          level: "JHS",
          academicYear: "2024/2025",
          term: "Third Term",
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      levelGroups: [],
      updatedAt: NOW,
    };
    await saveToStorage(IDB_KEYS.WORKSPACE_INDEX, oldIndex);
    await saveToStorage(getClassStudentsKey(DEFAULT_CLASS_ID), [
      makeStudent("old-1", "Old Student", "Old Default", LARGE_PHOTO),
    ]);
    await saveToStorage(getClassSettingsKey(DEFAULT_CLASS_ID), makeSettings({ logoUrl: LARGE_LOGO }));
    await saveToStorage(getClassStudentsKey("cls-old"), [
      makeStudent("old-2", "Removed Student", "Old Stream", LARGE_PHOTO),
    ]);
    await saveToStorage(getClassSettingsKey("cls-old"), makeSettings({ className: "Old Stream" }));

    // Prepare incoming v2 workspace that replaces everything with cls-new only (drops default & cls-old!)
    const newIndex: WorkspaceIndex = {
      version: 2,
      activeClassId: "cls-new",
      classes: [
        {
          id: "cls-new",
          name: "JHS 2A",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 1,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      levelGroups: [],
      updatedAt: NOW,
    };
    const newPhoto = `data:image/jpeg;base64,${"N".repeat(750)}`;
    const newPayload = createWorkspaceBackupPayload({
      workspaceIndex: newIndex,
      classes: {
        "cls-new": {
          students: [makeStudent("new-1", "New Student", "JHS 2A", newPhoto)],
          settings: makeSettings({ className: "JHS 2A", logoUrl: LARGE_LOGO }) as unknown as Record<
            string,
            unknown
          >,
        },
      },
      includeStudentPhotos: true,
    });

    // 1. Simulate mid-transaction failure -> IDB aborts and preserves ALL prior state
    harness.throwOnAppPutKey = getClassSettingsKey("cls-new");
    await expect(
      importWorkspaceBackupAtomically(newPayload, {
        load: loadFromStorageResult,
        save: saveToStorage,
        remove: deleteFromStorage,
        replaceWorkspaceBatch: replaceWorkspaceEntriesInStorage,
      }),
    ).rejects.toThrow(/nothing was changed/i);

    expect((await loadFromStorageResult<WorkspaceIndex>(IDB_KEYS.WORKSPACE_INDEX))).toEqual({
      status: "found",
      value: oldIndex,
    });
    expect(harness.appData.has(getClassStudentsKey("cls-old"))).toBe(true);
    expect(harness.appData.has(getClassStudentsKey("cls-new"))).toBe(false);
    expect(harness.mediaBlobs.has("student-photo:cls-old:old-2")).toBe(true);

    // 2. Clean restore succeeds, removes stale keys & blobs, and hydrates new class photos
    harness.throwOnAppPutKey = null;
    const restored = await importWorkspaceBackupAtomically(newPayload, {
      load: loadFromStorageResult,
      save: saveToStorage,
      remove: deleteFromStorage,
      replaceWorkspaceBatch: replaceWorkspaceEntriesInStorage,
    });
    expect(restored.classCount).toBe(1);
    expect(harness.appData.has(IDB_KEYS.STUDENTS)).toBe(false);
    expect(harness.appData.has(IDB_KEYS.SETTINGS)).toBe(false);
    expect(harness.appData.has(getClassStudentsKey("cls-old"))).toBe(false);
    expect(harness.mediaBlobs.has("student-photo:old-1")).toBe(false);
    expect(harness.mediaBlobs.has("student-photo:cls-old:old-2")).toBe(false);
    expect(harness.mediaBlobs.get("student-photo:cls-new:new-1")).toBe(newPhoto);

    const loadedNewStudents = await loadFromStorageResult<StudentRecord[]>(
      getClassStudentsKey("cls-new"),
    );
    expect(loadedNewStudents).toMatchObject({
      status: "found",
      value: [expect.objectContaining({ id: "new-1", pictureUrl: newPhoto })],
    });
  });

  it("handles localStorage fallback rollback and throws StorageBatchRollbackError / IncompleteRollbackError when rollback fails", async () => {
    harness.failNextOpen = true;
    localStorage.clear();
    await initStorage();
    expect(getStorageType()).toBe("localstorage");

    localStorage.setItem("app_pin_hash", "keep-pin-intact");
    localStorage.setItem("repota_theme", "dark");
    localStorage.setItem(IDB_KEYS.STUDENTS, JSON.stringify([makeStudent("orig", "Orig", "P1")]));
    localStorage.setItem(IDB_KEYS.SETTINGS, JSON.stringify(makeSettings({ className: "P1" })));

    const newIndex = makeWorkspaceIndex();
    const newPayload = createWorkspaceBackupPayload({
      workspaceIndex: newIndex,
      classes: {
        [DEFAULT_CLASS_ID]: {
          students: [makeStudent("s1", "Ama", "JHS 1A")],
          settings: makeSettings() as unknown as Record<string, unknown>,
        },
        "cls-b": {
          students: [makeStudent("s2", "Kofi", "JHS 1B")],
          settings: makeSettings({ className: "JHS 1B" }) as unknown as Record<string, unknown>,
        },
      },
      includeStudentPhotos: false,
    });

    // Clean quota failure rolls back localStorage and preserves unrelated keys
    const originalSetItem = localStorage.setItem.bind(localStorage);
    const quotaFailSpy = vi
      .spyOn(localStorage, "setItem")
      .mockImplementation((key: string, value: string) => {
        if (key === getClassSettingsKey("cls-b")) {
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        }
        return originalSetItem(key, value);
      });

    await expect(
      importWorkspaceBackupAtomically(newPayload, {
        load: loadFromStorageResult,
        save: saveToStorage,
        remove: deleteFromStorage,
        replaceWorkspaceBatch: replaceWorkspaceEntriesInStorage,
      }),
    ).rejects.toThrow(/nothing was changed/i);

    quotaFailSpy.mockRestore();
    expect(localStorage.getItem("app_pin_hash")).toBe("keep-pin-intact");
    expect(localStorage.getItem("repota_theme")).toBe("dark");
    expect(JSON.parse(localStorage.getItem(IDB_KEYS.STUDENTS)!)).toHaveLength(1);
    expect(localStorage.getItem(getClassStudentsKey("cls-b"))).toBeNull();

    // Failed rollback throws StorageBatchRollbackError -> IncompleteRollbackError
    let rollbackPhase = false;
    const doubleFailSpy = vi
      .spyOn(localStorage, "setItem")
      .mockImplementation((key: string, value: string) => {
        if (!rollbackPhase && key === getClassSettingsKey("cls-b")) {
          rollbackPhase = true;
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        }
        if (rollbackPhase && key === IDB_KEYS.STUDENTS) {
          throw new Error("Rollback write failed");
        }
        return originalSetItem(key, value);
      });

    await expect(
      replaceWorkspaceEntriesInStorage([
        { key: IDB_KEYS.WORKSPACE_INDEX, value: newIndex },
        { key: IDB_KEYS.STUDENTS, value: [] },
        { key: getClassSettingsKey("cls-b"), value: makeSettings() },
      ]),
    ).rejects.toBeInstanceOf(StorageBatchRollbackError);

    doubleFailSpy.mockRestore();

    await expect(
      importWorkspaceBackupAtomically(newPayload, {
        load: loadFromStorageResult,
        save: saveToStorage,
        remove: deleteFromStorage,
        replaceWorkspaceBatch: vi.fn().mockRejectedValueOnce(new StorageBatchRollbackError()),
      }),
    ).rejects.toBeInstanceOf(IncompleteRollbackError);
  });

  it("enforces allowUnreadableCurrent and sequential fallback rollback semantics in importWorkspaceBackupAtomically", async () => {
    const payload = createWorkspaceBackupPayload({
      workspaceIndex: makeWorkspaceIndex(),
      classes: {
        [DEFAULT_CLASS_ID]: {
          students: [makeStudent("s1", "Ama", "JHS 1A")],
          settings: makeSettings() as unknown as Record<string, unknown>,
        },
        "cls-b": {
          students: [makeStudent("s2", "Kofi", "JHS 1B")],
          settings: makeSettings({ className: "JHS 1B" }) as unknown as Record<string, unknown>,
        },
      },
      includeStudentPhotos: false,
    });

    // Unreadable current storage blocks non-recovery restore
    await expect(
      importWorkspaceBackupAtomically(payload, {
        load: vi.fn().mockResolvedValue({ status: "error" }),
        save: vi.fn().mockResolvedValue(true),
        remove: vi.fn().mockResolvedValue(true),
        replaceWorkspaceBatch: vi.fn(),
      }),
    ).rejects.toThrow(/could not be read/i);

    // Sequential fallback: clean rollback vs failed rollback
    const store = new Map<string, unknown>([
      [IDB_KEYS.STUDENTS, [{ id: "prev-1", name: "Prev", className: "P1", gender: "Male", subjects: [] }]],
      [IDB_KEYS.SETTINGS, makeSettings({ className: "P1" })],
    ]);
    const seqLoad = async <T>(key: string) =>
      store.has(key) ? ({ status: "found", value: store.get(key) as T } as const) : ({ status: "empty" } as const);
    const seqRemove = async (key: string) => {
      store.delete(key);
      return true;
    };

    // Fail on cls-b settings save; rollback succeeds -> throws normal Error
    await expect(
      importWorkspaceBackupAtomically(payload, {
        load: seqLoad,
        save: async (key, value) => {
          if (key === getClassSettingsKey("cls-b")) return false;
          store.set(key, value);
          return true;
        },
        remove: seqRemove,
      }),
    ).rejects.toThrow(/nothing was changed/i);
    expect(store.has(IDB_KEYS.WORKSPACE_INDEX)).toBe(false);
    expect(store.get(IDB_KEYS.STUDENTS)).toHaveLength(1);

    // Fail on cls-b settings AND fail rollback -> throws IncompleteRollbackError
    await expect(
      importWorkspaceBackupAtomically(payload, {
        load: seqLoad,
        save: async (key, value) => {
          if (key === getClassSettingsKey("cls-b")) return false;
          if (key === IDB_KEYS.STUDENTS && Array.isArray(value) && (value[0] as { id?: string })?.id === "prev-1") {
            return false;
          }
          store.set(key, value);
          return true;
        },
        remove: seqRemove,
      }),
    ).rejects.toBeInstanceOf(IncompleteRollbackError);
  });
});
