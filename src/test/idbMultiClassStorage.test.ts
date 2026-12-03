import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  appData: new Map<string, unknown>(),
  mediaBlobs: new Map<string, string>(),
  appGetCalls: [] as string[],
  holdAppGets: null as Promise<void> | null,
  mediaPutCalls: [] as Array<{ key: string; value: string }>,
  mediaGetCalls: [] as string[],
  mediaDeleteCalls: [] as string[],
  transactionCalls: [] as Array<{ storeNames: string[]; mode: string }>,
  failNextOpen: false,
  channels: new Map<string, Set<FakeBroadcastChannel>>(),
}));

class FakeBroadcastChannel {
  private listeners = new Set<(event: MessageEvent) => void>();
  name: string;

  constructor(name: string) {
    this.name = name;
    const peers = harness.channels.get(name) ?? new Set();
    peers.add(this);
    harness.channels.set(name, peers);
  }

  addEventListener(_type: string, listener: (event: MessageEvent) => void) {
    this.listeners.add(listener);
  }

  removeEventListener(_type: string, listener: (event: MessageEvent) => void) {
    this.listeners.delete(listener);
  }

  postMessage(data: unknown) {
    const peers = harness.channels.get(this.name);
    if (!peers) return;
    for (const peer of peers) {
      for (const listener of peer.listeners) {
        listener({ data } as MessageEvent);
      }
    }
  }

  close() {
    harness.channels.get(this.name)?.delete(this);
    this.listeners.clear();
  }
}

vi.mock("idb", () => {
  const createFakeDb = () => ({
    objectStoreNames: {
      contains: (name: string) => name === "app-data" || name === "media-blobs",
    },
    put: async (store: string, value: unknown, key: string) => {
      if (store === "app-data") harness.appData.set(key, value);
      if (store === "media-blobs") {
        harness.mediaPutCalls.push({ key, value: value as string });
        harness.mediaBlobs.set(key, value as string);
      }
      return key;
    },
    get: async (store: string, key: string) => {
      if (store === "app-data") {
        harness.appGetCalls.push(key);
        return harness.appData.get(key);
      }
      if (store === "media-blobs") {
        harness.mediaGetCalls.push(key);
        return harness.mediaBlobs.get(key);
      }
      return undefined;
    },
    delete: async (store: string, key: string) => {
      if (store === "app-data") harness.appData.delete(key);
      if (store === "media-blobs") {
        harness.mediaDeleteCalls.push(key);
        harness.mediaBlobs.delete(key);
      }
    },
    clear: async (store: string) => {
      if (store === "app-data") harness.appData.clear();
      if (store === "media-blobs") harness.mediaBlobs.clear();
    },
    close: vi.fn(),
    transaction: (storeNames: string | string[], mode = "readonly") => {
      const names = Array.isArray(storeNames) ? storeNames : [storeNames];
      harness.transactionCalls.push({ storeNames: names, mode });
      const makeStoreProxy = (name: string) => ({
        put: async (value: unknown, key: string) => {
          if (name === "app-data") harness.appData.set(key, value);
          if (name === "media-blobs") {
            harness.mediaPutCalls.push({ key, value: value as string });
            harness.mediaBlobs.set(key, value as string);
          }
          return key;
        },
        get: async (key: string) => {
          if (name === "app-data") {
            harness.appGetCalls.push(key);
            if (harness.holdAppGets) {
              await harness.holdAppGets;
            }
            return harness.appData.get(key);
          }
          if (name === "media-blobs") {
            harness.mediaGetCalls.push(key);
            return harness.mediaBlobs.get(key);
          }
          return undefined;
        },
        delete: async (key: string) => {
          if (name === "app-data") harness.appData.delete(key);
          if (name === "media-blobs") {
            harness.mediaDeleteCalls.push(key);
            harness.mediaBlobs.delete(key);
          }
        },
        getAllKeys: async () =>
          name === "media-blobs"
            ? Array.from(harness.mediaBlobs.keys())
            : Array.from(harness.appData.keys()),
      });

      return {
        store: makeStoreProxy(names[0]),
        objectStore: (name: string) => makeStoreProxy(name),
        abort: vi.fn(),
        done: Promise.resolve(),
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
  DEFAULT_CLASS_ID,
  IDB_KEYS,
  deleteClassStorage,
  deleteFromStorage,
  flushStorageWriteQueue,
  getClassSettingsKey,
  getClassStudentsKey,
  getSettingsMediaBlobPrefix,
  getStorageType,
  getStudentPhotoBlobPrefix,
  initStorage,
  loadClassDataReadOnly,
  loadClassesDataReadOnly,
  loadFromStorageResult,
  loadFromStorageWithoutMediaResult,
  migrateFromLocalStorage,
  saveToStorage,
  subscribeToStorageSync,
} from "../utils/idbStorage";

function resetTelemetry() {
  harness.appGetCalls.length = 0;
  harness.mediaPutCalls.length = 0;
  harness.mediaGetCalls.length = 0;
  harness.mediaDeleteCalls.length = 0;
  harness.transactionCalls.length = 0;
}

describe("idbStorage multi-class namespacing, scoped media-blobs GC, and read-only loaders", () => {
  beforeEach(async () => {
    localStorage.clear();
    harness.appData.clear();
    harness.mediaBlobs.clear();
    harness.holdAppGets = null;
    harness.failNextOpen = false;
    harness.channels.clear();
    resetTelemetry();
    class TestBroadcastChannel extends FakeBroadcastChannel {}
    vi.stubGlobal("BroadcastChannel", TestBroadcastChannel as unknown as typeof BroadcastChannel);
    await initStorage();
    resetTelemetry();
  });

  it("maps default class to legacy ges_v1_* keys and secondary classes to namespaced ges_v2_* keys", () => {
    expect(getClassStudentsKey(DEFAULT_CLASS_ID)).toBe("ges_v1_students");
    expect(getClassSettingsKey(DEFAULT_CLASS_ID)).toBe("ges_v1_settings");
    expect(getStudentPhotoBlobPrefix(DEFAULT_CLASS_ID)).toBe("student-photo:");
    expect(getSettingsMediaBlobPrefix(DEFAULT_CLASS_ID)).toBe("settings-media:");

    expect(getClassStudentsKey("cls-b")).toBe("ges_v2_class_students:cls-b");
    expect(getClassSettingsKey("cls-b")).toBe("ges_v2_class_settings:cls-b");
    expect(getStudentPhotoBlobPrefix("cls-b")).toBe("student-photo:cls-b:");
    expect(getSettingsMediaBlobPrefix("cls-b")).toBe("settings-media:cls-b:");

    for (const badId of ["", "cls:1", "a/b", " cls "]) {
      expect(() => getClassStudentsKey(badId)).toThrow();
      expect(() => getClassSettingsKey(badId)).toThrow();
      expect(() => getStudentPhotoBlobPrefix(badId)).toThrow();
      expect(() => getSettingsMediaBlobPrefix(badId)).toThrow();
    }
  });

  it("isolates media-blobs per class so saving or clearing Class B never deletes Class A or sibling classes", async () => {
    const photoA = `data:image/jpeg;base64,${"A".repeat(700)}`;
    const photoB = `data:image/jpeg;base64,${"B".repeat(700)}`;
    const photoB2 = `data:image/jpeg;base64,${"C".repeat(700)}`;
    const logoA = `data:image/png;base64,${"L".repeat(700)}`;
    const logoB = `data:image/png;base64,${"M".repeat(700)}`;
    const logoB2 = `data:image/png;base64,${"N".repeat(700)}`;

    // Same student ID "stu-1" across three classes (including "cls-b" vs "cls-b2" prefix test)
    await saveToStorage(getClassStudentsKey(DEFAULT_CLASS_ID), [
      { id: "stu-1", name: "Ama Legacy", className: "JHS 1A", subjects: [], pictureUrl: photoA },
    ]);
    await saveToStorage(getClassSettingsKey(DEFAULT_CLASS_ID), {
      schoolName: "Accra JHS",
      className: "JHS 1A",
      logoUrl: logoA,
    });

    await saveToStorage(getClassStudentsKey("cls-b"), [
      { id: "stu-1", name: "Kofi B", className: "JHS 1B", subjects: [], pictureUrl: photoB },
    ]);
    await saveToStorage(getClassSettingsKey("cls-b"), {
      schoolName: "Accra JHS",
      className: "JHS 1B",
      logoUrl: logoB,
    });

    await saveToStorage(getClassStudentsKey("cls-b2"), [
      { id: "stu-1", name: "Yaa B2", className: "JHS 1C", subjects: [], pictureUrl: photoB2 },
    ]);
    await saveToStorage(getClassSettingsKey("cls-b2"), {
      schoolName: "Accra JHS",
      className: "JHS 1C",
      logoUrl: logoB2,
    });

    expect(harness.mediaBlobs.get("student-photo:stu-1")).toBe(photoA);
    expect(harness.mediaBlobs.get("student-photo:cls-b:stu-1")).toBe(photoB);
    expect(harness.mediaBlobs.get("student-photo:cls-b2:stu-1")).toBe(photoB2);
    expect(harness.mediaBlobs.get("settings-media:logoUrl")).toBe(logoA);
    expect(harness.mediaBlobs.get("settings-media:cls-b:logoUrl")).toBe(logoB);
    expect(harness.mediaBlobs.get("settings-media:cls-b2:logoUrl")).toBe(logoB2);

    // Clearing Class B students and logo must NOT touch default or cls-b2 media-blobs
    resetTelemetry();
    expect(await saveToStorage(getClassStudentsKey("cls-b"), [])).toBe(true);
    expect(
      await saveToStorage(getClassSettingsKey("cls-b"), {
        schoolName: "Accra JHS",
        className: "JHS 1B",
        logoUrl: "",
      }),
    ).toBe(true);

    expect(harness.mediaBlobs.has("student-photo:cls-b:stu-1")).toBe(false);
    expect(harness.mediaBlobs.has("settings-media:cls-b:logoUrl")).toBe(false);
    expect(harness.mediaBlobs.get("student-photo:stu-1")).toBe(photoA);
    expect(harness.mediaBlobs.get("settings-media:logoUrl")).toBe(logoA);
    expect(harness.mediaBlobs.get("student-photo:cls-b2:stu-1")).toBe(photoB2);
    expect(harness.mediaBlobs.get("settings-media:cls-b2:logoUrl")).toBe(logoB2);

    // Re-seed cls-b and clear legacy default class: cls-b and cls-b2 must stay intact
    await saveToStorage(getClassStudentsKey("cls-b"), [
      { id: "stu-1", name: "Kofi B", className: "JHS 1B", subjects: [], pictureUrl: photoB },
    ]);
    await saveToStorage(getClassSettingsKey("cls-b"), {
      schoolName: "Accra JHS",
      className: "JHS 1B",
      logoUrl: logoB,
    });

    expect(await saveToStorage(IDB_KEYS.STUDENTS, [])).toBe(true);
    expect(
      await saveToStorage(IDB_KEYS.SETTINGS, {
        schoolName: "Accra JHS",
        className: "JHS 1A",
        logoUrl: "",
      }),
    ).toBe(true);

    expect(harness.mediaBlobs.has("student-photo:stu-1")).toBe(false);
    expect(harness.mediaBlobs.has("settings-media:logoUrl")).toBe(false);
    expect(harness.mediaBlobs.get("student-photo:cls-b:stu-1")).toBe(photoB);
    expect(harness.mediaBlobs.get("settings-media:cls-b:logoUrl")).toBe(logoB);
    expect(harness.mediaBlobs.get("student-photo:cls-b2:stu-1")).toBe(photoB2);
    expect(harness.mediaBlobs.get("settings-media:cls-b2:logoUrl")).toBe(logoB2);

    // deleteClassStorage("cls-b") deletes only cls-b app-data and media-blobs
    expect(await deleteClassStorage("cls-b")).toBe(true);
    expect(harness.appData.has(getClassStudentsKey("cls-b"))).toBe(false);
    expect(harness.appData.has(getClassSettingsKey("cls-b"))).toBe(false);
    expect(harness.mediaBlobs.has("student-photo:cls-b:stu-1")).toBe(false);
    expect(harness.mediaBlobs.has("settings-media:cls-b:logoUrl")).toBe(false);

    const loadedB2Students = await loadFromStorageResult<Array<{ pictureUrl?: string }>>(
      getClassStudentsKey("cls-b2"),
    );
    expect(loadedB2Students.status).toBe("found");
    if (loadedB2Students.status === "found") {
      expect(loadedB2Students.value[0].pictureUrl).toBe(photoB2);
    }

    // deleteFromStorage on default students deletes only default student blobs
    await saveToStorage(IDB_KEYS.STUDENTS, [
      { id: "stu-1", name: "Ama Legacy", className: "JHS 1A", subjects: [], pictureUrl: photoA },
    ]);
    await saveToStorage(IDB_KEYS.SETTINGS, {
      schoolName: "Accra JHS",
      className: "JHS 1A",
      logoUrl: logoA,
    });
    expect(await deleteFromStorage(IDB_KEYS.STUDENTS)).toBe(true);
    expect(harness.mediaBlobs.has("student-photo:stu-1")).toBe(false);
    expect(harness.mediaBlobs.get("settings-media:logoUrl")).toBe(logoA);
    expect(harness.mediaBlobs.get("student-photo:cls-b2:stu-1")).toBe(photoB2);
  });

  it("strips foreign cross-class idb-blob:// refs instead of storing dangling pointers", async () => {
    const photoA = `data:image/jpeg;base64,${"A".repeat(700)}`;
    const logoA = `data:image/png;base64,${"L".repeat(700)}`;

    await saveToStorage(IDB_KEYS.STUDENTS, [
      { id: "stu-1", name: "Ama", className: "JHS 1A", subjects: [], pictureUrl: photoA },
    ]);
    await saveToStorage(IDB_KEYS.SETTINGS, { schoolName: "Accra JHS", logoUrl: logoA });

    await saveToStorage(getClassStudentsKey("cls-b"), [
      {
        id: "stu-1",
        name: "Kofi",
        className: "JHS 1B",
        subjects: [],
        pictureUrl: "idb-blob://student-photo:stu-1",
      },
    ]);
    await saveToStorage(getClassSettingsKey("cls-b"), {
      schoolName: "Accra JHS",
      logoUrl: "idb-blob://settings-media:logoUrl",
    });

    const rawBStudents = harness.appData.get(getClassStudentsKey("cls-b")) as Array<{
      pictureUrl?: string;
    }>;
    const rawBSettings = harness.appData.get(getClassSettingsKey("cls-b")) as Record<string, string>;
    expect(rawBStudents[0].pictureUrl).toBeUndefined();
    expect(rawBSettings.logoUrl).toBe("");
    // Default class media must remain intact
    expect(harness.mediaBlobs.get("student-photo:stu-1")).toBe(photoA);
    expect(harness.mediaBlobs.get("settings-media:logoUrl")).toBe(logoA);
  });

  it("evicts only scoped blobMemoryCache entries on remote BroadcastChannel storage-updated", async () => {
    const unsubscribe = subscribeToStorageSync(() => {});
    const photoA = `data:image/jpeg;base64,${"A".repeat(700)}`;
    const photoB = `data:image/jpeg;base64,${"B".repeat(700)}`;

    await saveToStorage(IDB_KEYS.STUDENTS, [
      { id: "stu-1", name: "Ama", className: "JHS 1A", subjects: [], pictureUrl: photoA },
    ]);
    await saveToStorage(getClassStudentsKey("cls-b"), [
      { id: "stu-1", name: "Kofi", className: "JHS 1B", subjects: [], pictureUrl: photoB },
    ]);

    resetTelemetry();

    // Workspace index update must NOT evict class media caches
    const remotePeer = new FakeBroadcastChannel("repota-storage-sync");
    remotePeer.postMessage({
      type: "storage-updated",
      keys: [IDB_KEYS.WORKSPACE_INDEX],
      senderId: "remote-tab",
    });

    await saveToStorage(IDB_KEYS.STUDENTS, [
      { id: "stu-1", name: "Ama", className: "JHS 1A", subjects: [], pictureUrl: photoA },
    ]);
    expect(harness.mediaPutCalls).toHaveLength(0);

    // Updating cls-b evicts cls-b's blob cache only, leaving default class cached
    harness.mediaBlobs.delete("student-photo:cls-b:stu-1");
    remotePeer.postMessage({
      type: "storage-updated",
      keys: [getClassStudentsKey("cls-b")],
      senderId: "remote-tab",
    });

    await saveToStorage(IDB_KEYS.STUDENTS, [
      { id: "stu-1", name: "Ama", className: "JHS 1A", subjects: [], pictureUrl: photoA },
    ]);
    expect(harness.mediaPutCalls).toHaveLength(0);

    await saveToStorage(getClassStudentsKey("cls-b"), [
      { id: "stu-1", name: "Kofi", className: "JHS 1B", subjects: [], pictureUrl: photoB },
    ]);
    await flushStorageWriteQueue();
    expect(harness.mediaPutCalls).toEqual([{ key: "student-photo:cls-b:stu-1", value: photoB }]);

    remotePeer.close();
    unsubscribe();
  });

  it("loads sibling classes read-only without opening media-blobs or corrupting blobMemoryCache", async () => {
    const photoA = `data:image/jpeg;base64,${"A".repeat(700)}`;
    const photoB = `data:image/jpeg;base64,${"B".repeat(700)}`;
    const logoB = `data:image/png;base64,${"L".repeat(700)}`;
    const sigB = `data:image/png;base64,${"S".repeat(700)}`;

    await saveToStorage(IDB_KEYS.STUDENTS, [
      {
        id: "stu-a",
        name: "Ama",
        className: "JHS 1A",
        subjects: [{ id: "sub-1", name: "Mathematics", classScore: 25, examScore: 55 }],
        pictureUrl: photoA,
      },
    ]);
    await saveToStorage(IDB_KEYS.SETTINGS, {
      schoolName: "Accra JHS",
      className: "JHS 1A",
      logoUrl: logoB,
    });
    await saveToStorage(getClassStudentsKey("cls-b"), [
      {
        id: "stu-b",
        name: "Kofi",
        className: "JHS 1B",
        subjects: [{ id: "sub-2", name: "Mathematics", classScore: 28, examScore: 60 }],
        pictureUrl: photoB,
      },
    ]);
    await saveToStorage(getClassSettingsKey("cls-b"), {
      schoolName: "Accra JHS",
      className: "JHS 1B",
      logoUrl: logoB,
      headTeacherSignature: sigB,
      teacherSignature: sigB,
    });

    resetTelemetry();

    const singleReadOnly = await loadFromStorageWithoutMediaResult<
      Array<{ id: string; name: string; pictureUrl?: string; subjects: unknown[] }>
    >(getClassStudentsKey("cls-b"));
    expect(singleReadOnly.status).toBe("found");
    if (singleReadOnly.status === "found") {
      expect(singleReadOnly.value[0].name).toBe("Kofi");
      expect(singleReadOnly.value[0].subjects).toHaveLength(1);
      expect(singleReadOnly.value[0].pictureUrl).toBeUndefined();
      expect("pictureUrl" in singleReadOnly.value[0]).toBe(false);
    }

    const batchReadOnly = await loadClassesDataReadOnly<
      Array<{ id: string; name: string; pictureUrl?: string }>,
      Record<string, unknown>
    >([DEFAULT_CLASS_ID, "cls-b", "missing-cls"]);

    expect(batchReadOnly).toHaveLength(3);
    expect(batchReadOnly[0].students).toEqual({
      status: "found",
      value: [
        {
          id: "stu-a",
          name: "Ama",
          className: "JHS 1A",
          subjects: [{ id: "sub-1", name: "Mathematics", classScore: 25, examScore: 55 }],
        },
      ],
    });
    expect(batchReadOnly[1].settings).toEqual({
      status: "found",
      value: {
        schoolName: "Accra JHS",
        className: "JHS 1B",
      },
    });
    expect(batchReadOnly[2]).toEqual({
      classId: "missing-cls",
      students: { status: "empty" },
      settings: { status: "empty" },
    });

    const singleClassReadOnly = await loadClassDataReadOnly("cls-b");
    expect(singleClassReadOnly.classId).toBe("cls-b");
    expect(singleClassReadOnly.students.status).toBe("found");

    // Verify ZERO media-blobs transactions or reads occurred
    expect(harness.mediaGetCalls).toHaveLength(0);
    for (const txCall of harness.transactionCalls) {
      expect(txCall.storeNames).toEqual(["app-data"]);
      expect(txCall.mode).toBe("readonly");
    }

    // Verify active class blobMemoryCache remained untouched (re-saving unchanged photoA skips media puts)
    resetTelemetry();
    await saveToStorage(IDB_KEYS.STUDENTS, [
      {
        id: "stu-a",
        name: "Ama",
        className: "JHS 1A",
        subjects: [{ id: "sub-1", name: "Mathematics", classScore: 25, examScore: 55 }],
        pictureUrl: photoA,
      },
    ]);
    expect(harness.mediaPutCalls).toHaveLength(0);
  });

  it("strips inline images in read-only loaders when running in localStorage fallback mode", async () => {
    harness.failNextOpen = true;
    await initStorage();
    expect(getStorageType()).toBe("localstorage");

    const photo = `data:image/jpeg;base64,${"F".repeat(700)}`;
    const logo = `data:image/png;base64,${"G".repeat(700)}`;
    await saveToStorage(getClassStudentsKey("cls-ls"), [
      { id: "stu-1", name: "Esi", className: "Basic 3", subjects: [], pictureUrl: photo },
    ]);
    await saveToStorage(getClassSettingsKey("cls-ls"), {
      schoolName: "Tema Primary",
      logoUrl: logo,
    });

    const readOnly = await loadClassDataReadOnly<
      Array<{ name: string; pictureUrl?: string }>,
      Record<string, unknown>
    >("cls-ls");
    expect(readOnly.students).toEqual({
      status: "found",
      value: [{ id: "stu-1", name: "Esi", className: "Basic 3", subjects: [] }],
    });
    expect(readOnly.settings).toEqual({
      status: "found",
      value: { schoolName: "Tema Primary" },
    });

    // Underlying localStorage data must remain intact for normal loads
    const fullStudents = await loadFromStorageResult<Array<{ pictureUrl?: string }>>(
      getClassStudentsKey("cls-ls"),
    );
    expect(fullStudents.status).toBe("found");
    if (fullStudents.status === "found") {
      expect(fullStudents.value[0].pictureUrl).toBe(photo);
    }

    expect(await deleteClassStorage("cls-ls")).toBe(true);
    expect(localStorage.getItem(getClassStudentsKey("cls-ls"))).toBeNull();
    expect(localStorage.getItem(getClassSettingsKey("cls-ls"))).toBeNull();
  });

  it("issues all app-data gets synchronously in one readonly transaction during batch read-only loads", async () => {
    await saveToStorage(getClassStudentsKey("cls-1"), [{ id: "s1", name: "Ama", className: "JHS 1A", subjects: [] }]);
    await saveToStorage(getClassSettingsKey("cls-1"), { schoolName: "Accra JHS", className: "JHS 1A" });
    await saveToStorage(getClassStudentsKey("cls-2"), [{ id: "s2", name: "Kofi", className: "JHS 1B", subjects: [] }]);
    await saveToStorage(getClassSettingsKey("cls-2"), { schoolName: "Accra JHS", className: "JHS 1B" });

    resetTelemetry();
    let releaseGets!: () => void;
    harness.holdAppGets = new Promise<void>((resolve) => {
      releaseGets = resolve;
    });
    const loadPromise = loadClassesDataReadOnly([DEFAULT_CLASS_ID, "cls-1", "cls-2"]);

    // Yield microtasks so ensureDbConnection + runWithIdbReconnect enter the transaction,
    // while every appStore.get() is still blocked on holdAppGets
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
    }
    expect(harness.transactionCalls).toEqual([{ storeNames: ["app-data"], mode: "readonly" }]);
    expect(harness.appGetCalls).toEqual([
      IDB_KEYS.STUDENTS,
      getClassStudentsKey("cls-1"),
      getClassStudentsKey("cls-2"),
      IDB_KEYS.SETTINGS,
      getClassSettingsKey("cls-1"),
      getClassSettingsKey("cls-2"),
    ]);

    harness.holdAppGets = null;
    releaseGets();
    const results = await loadPromise;
    expect(results).toHaveLength(3);
    expect(results[0].students.status).toBe("empty");
    expect(results[1].students.status).toBe("found");
    expect(results[2].settings.status).toBe("found");
    expect(harness.mediaGetCalls).toHaveLength(0);
  });

  it("does not resurrect stale localStorage default-class data when ges_v2_workspace_index already exists in IDB", async () => {
    await saveToStorage(IDB_KEYS.WORKSPACE_INDEX, {
      version: 2,
      activeClassId: "cls-b",
      classes: [
        {
          id: "cls-b",
          name: "JHS 1B",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          createdAt: "2026-12-03T18:00:00.000Z",
          updatedAt: "2026-12-03T18:00:00.000Z",
        },
      ],
      levelGroups: [],
      updatedAt: "2026-12-03T18:00:00.000Z",
    });

    // Simulate leftover legacy keys in localStorage while legacy "default" class is absent from IDB
    localStorage.setItem(
      IDB_KEYS.STUDENTS,
      JSON.stringify([{ id: "stale-1", name: "Stale Student", className: "Old", subjects: [] }]),
    );
    localStorage.setItem(IDB_KEYS.SETTINGS, JSON.stringify({ schoolName: "Stale School" }));

    const result = await migrateFromLocalStorage();
    expect(result.success).toBe(true);
    expect(result.error).toBe("Data already in IndexedDB");
    expect(harness.appData.has(IDB_KEYS.STUDENTS)).toBe(false);
    expect(harness.appData.has(IDB_KEYS.SETTINGS)).toBe(false);
    expect(localStorage.getItem(IDB_KEYS.STUDENTS)).toBeNull();
    expect(localStorage.getItem(IDB_KEYS.SETTINGS)).toBeNull();
    expect(localStorage.getItem("repota_idb_migrated")).toBe("v2");
  });
});
