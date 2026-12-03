import { beforeEach, describe, expect, it, vi } from "vitest";

const storageTypeMock = vi.hoisted(() => ({
  getStorageType: vi.fn<"indexeddb" | "localstorage">(() => "indexeddb"),
}));

vi.mock("../utils/idbStorage", () => ({
  IDB_KEYS: { STUDENTS: "ges_v1_students", SETTINGS: "ges_v1_settings" },
  getStorageType: storageTypeMock.getStorageType,
}));

import { createBackupHeartbeat, detectDataLoss } from "../utils/dataProtection";
import {
  getAsyncStorageWarningLevel,
  getMultiClassCreationAdvisory,
  getStorageStats,
  getStorageWarningLevel,
  isMultiClassLocalStorageWarning,
} from "../utils/storageMonitor";

describe("detectDataLoss & storageMonitor storage-awareness", () => {
  beforeEach(() => {
    localStorage.clear();
    storageTypeMock.getStorageType.mockReturnValue("indexeddb");
    vi.restoreAllMocks();
  });

  it("does not report false data loss on IndexedDB when IDB contains data even if localStorage is empty", () => {
    createBackupHeartbeat();

    // Typical IndexedDB session: legacy localStorage keys have been removed
    expect(detectDataLoss()).toBe(false);
    expect(detectDataLoss({ studentsEmpty: false, settingsEmpty: false })).toBe(false);
    expect(detectDataLoss({ studentsEmpty: true, settingsEmpty: false })).toBe(false);

    // True wipe: user had data previously AND both IndexedDB keys came back empty
    expect(detectDataLoss({ studentsEmpty: true, settingsEmpty: true })).toBe(true);
  });

  it("still detects missing localStorage keys when running in localStorage fallback mode", () => {
    storageTypeMock.getStorageType.mockReturnValue("localstorage");
    createBackupHeartbeat();

    expect(detectDataLoss()).toBe(true);

    localStorage.setItem("ges_v1_students", "[]");
    localStorage.setItem("ges_v1_settings", "{}");
    expect(detectDataLoss()).toBe(false);
  });

  it("returns safe synchronously on IndexedDB and checks navigator.storage.estimate asynchronously", async () => {
    localStorage.setItem("ges_v1_students", "x".repeat(1000));
    expect(getStorageWarningLevel()).toBe("safe");

    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 95, quota: 100 }),
      },
    });
    expect(await getAsyncStorageWarningLevel()).toBe("critical");

    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 75, quota: 100 }),
      },
    });
    expect(await getAsyncStorageWarningLevel()).toBe("warning");
  });

  it("never imposes a hard cap on healthy IndexedDB and issues soft D8 advisories on quota or localStorage fallback", async () => {
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 10, quota: 100 }),
      },
    });

    for (const classCount of [1, 5, 50]) {
      const advisory = await getMultiClassCreationAdvisory(classCount);
      expect(advisory).toEqual({
        blocked: false,
        level: "safe",
        storageType: "indexeddb",
        warningKind: null,
        message: null,
      });
    }
    expect(isMultiClassLocalStorageWarning(5)).toBe(false);

    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 75, quota: 100 }),
      },
    });
    expect(await getMultiClassCreationAdvisory(3)).toMatchObject({
      blocked: false,
      level: "warning",
      storageType: "indexeddb",
      warningKind: "quota_warning",
    });

    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 95, quota: 100 }),
      },
    });
    expect(await getMultiClassCreationAdvisory(3)).toMatchObject({
      blocked: false,
      level: "critical",
      storageType: "indexeddb",
      warningKind: "quota_critical",
    });

    // localStorage / Private Mode: first class safe when quota low, 2nd+ class gets soft warning
    storageTypeMock.getStorageType.mockReturnValue("localstorage");
    expect(isMultiClassLocalStorageWarning(0)).toBe(false);
    expect(isMultiClassLocalStorageWarning(1)).toBe(true);

    expect(await getMultiClassCreationAdvisory(0)).toEqual({
      blocked: false,
      level: "safe",
      storageType: "localstorage",
      warningKind: null,
      message: null,
    });

    expect(await getMultiClassCreationAdvisory(1)).toMatchObject({
      blocked: false,
      level: "warning",
      storageType: "localstorage",
      warningKind: "localstorage_fallback",
    });

    localStorage.setItem("ges_v2_class_students:cls-b", "x".repeat(4_900_000));
    expect(await getMultiClassCreationAdvisory(1)).toMatchObject({
      blocked: false,
      level: "critical",
      storageType: "localstorage",
      warningKind: "quota_critical",
    });
  });

  it("aggregates ges_v1_* and ges_v2_* class keys in getStorageStats", () => {
    const photo = `data:image/jpeg;base64,${"A".repeat(200)}`;
    const logo = `data:image/png;base64,${"B".repeat(150)}`;

    localStorage.setItem(
      "ges_v1_students",
      JSON.stringify([{ id: "s1", name: "Ama", pictureUrl: photo }]),
    );
    localStorage.setItem("ges_v1_settings", JSON.stringify({ schoolName: "Accra JHS", logoUrl: logo }));
    localStorage.setItem(
      "ges_v2_class_students:cls-b",
      JSON.stringify([
        { id: "s2", name: "Kofi", pictureUrl: photo },
        { id: "s3", name: "Esi" },
      ]),
    );
    localStorage.setItem(
      "ges_v2_class_settings:cls-b",
      JSON.stringify({ schoolName: "Accra JHS", headTeacherSignature: logo }),
    );
    localStorage.setItem("ges_v2_workspace_index", JSON.stringify({ version: 2, activeClassId: "default" }));

    const stats = getStorageStats();
    expect(stats.studentCount).toBe(3);
    expect(stats.studentsWithPhotos).toBe(2);
    expect(stats.breakdown.studentPhotos).toBe(new Blob([photo]).size * 2);
    expect(stats.breakdown.logoAndSignatures).toBe(new Blob([logo]).size * 2);
    expect(stats.usedBytes).toBe(stats.breakdown.students + stats.breakdown.settings);
  });
});
