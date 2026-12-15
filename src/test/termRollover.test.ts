import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FACTORY_SETTINGS } from "../constants/defaultSettings";
import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";
import type { ClassWorkspaceMeta, SchoolSettings, StudentRecord } from "../types";

const harness = vi.hoisted(() => ({
  appData: new Map<string, unknown>(),
  mediaBlobs: new Map<string, string>(),
  mediaDeleteCalls: [] as string[],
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
    transaction: (storeNames: string | string[]) => {
      const names = Array.isArray(storeNames) ? storeNames : [storeNames];
      const makeStoreProxy = (name: string) => ({
        put: async (value: unknown, key: string) => {
          if (name === "app-data") harness.appData.set(key, value);
          if (name === "media-blobs") harness.mediaBlobs.set(key, value as string);
          return key;
        },
        get: async (key: string) => {
          if (name === "app-data") return harness.appData.get(key);
          if (name === "media-blobs") return harness.mediaBlobs.get(key);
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
    openDB: vi.fn(async () => createFakeDb()),
  };
});

import {
  getClassSettingsKey,
  getClassStudentsKey,
  getSnapshotStorageKey,
  IDB_KEYS,
  initStorage,
  loadFromStorageResult,
  saveEntriesToStorage,
} from "../utils/idbStorage";
import { buildTermSnapshot } from "../utils/termSnapshots";
import {
  applyClassRollover,
  classifyStudentPromotionStatus,
  getMultiClassRolloverEligibility,
  getNextTermTransition,
  incrementAcademicYear,
  partitionStudentsForPromotion,
  resetStudentForNewTerm,
  suggestPromotedClassName,
  validateRolloverAcademicYear,
  validateRolloverTransition,
} from "../utils/termRollover";

function makeRichStudent(overrides: Partial<StudentRecord> = {}): StudentRecord {
  return {
    id: "stu-1",
    name: "Ama Mensah",
    className: "JHS 1A",
    gender: "Female",
    dateOfBirth: "2012-05-14",
    admissionNumber: "ADM-101",
    guardianPhone: "0241234567",
    pictureUrl: "data:image/jpeg;base64," + "A".repeat(700),
    attendancePresent: 64,
    conduct: "Respectful",
    interest: "Reading",
    teacherRemark: "Keep up the good work.",
    promotionStatus: "Promoted to Next Class",
    feeStatus: "PART_PAID",
    feeArrears: 320,
    subjects: [
      {
        id: "sub-math",
        name: "Mathematics",
        classScore: 38,
        examScore: 41,
        examRawScore: 82,
        savedDirectClassScore: 38,
        savedDirectClassScoreMax: 50,
        classScoreComponents: [
          { id: "c1", name: "CAT 1", score: 15, maxScore: 20, category: "CAT" },
          { id: "c2", name: "Project", score: 16, maxScore: 20, category: "PROJECT" },
        ],
      },
      {
        id: "sub-eng",
        name: "English Language",
        classScore: 34,
        examScore: 39,
      },
    ],
    ...overrides,
  };
}

function makeSettings(overrides: Partial<SchoolSettings> = {}): SchoolSettings {
  return {
    ...DEFAULT_FACTORY_SETTINGS,
    schoolName: "Accra Academy Basic",
    className: "JHS 1A",
    level: "JHS",
    academicYear: "2025/2026",
    term: "First Term",
    schoolType: "STANDARD",
    nextTermStarts: "2026-01-12",
    logoUrl: "data:image/png;base64," + "L".repeat(700),
    headTeacherSignature: "data:image/png;base64," + "H".repeat(700),
    teacherSignature: "data:image/png;base64," + "T".repeat(700),
    defaultSubjects: ["Mathematics", "English Language"],
    subjectComponentMap: {
      Mathematics: [
        { name: "CAT 1", maxScore: 20, category: "CAT" },
        { name: "Project", maxScore: 20, category: "PROJECT" },
      ],
    },
    ...overrides,
  };
}

describe("termRollover pure engine", () => {
  beforeEach(async () => {
    harness.appData.clear();
    harness.mediaBlobs.clear();
    harness.mediaDeleteCalls = [];
    localStorage.clear();
    await initStorage();
  });

  it("increments academic years and validates YYYY/YYYY rules", () => {
    expect(incrementAcademicYear("2025/2026")).toBe("2026/2027");
    expect(incrementAcademicYear("2025/26")).toBe("2026/27");
    expect(validateRolloverAcademicYear("2026/2027")).toBeNull();
    expect(validateRolloverAcademicYear("2026/2028")).toContain("start year + 1");
    expect(validateRolloverAcademicYear("2026")).toContain("YYYY/YYYY");
  });

  it("blocks accidental no-op transitions when term, year, and class are unchanged", () => {
    expect(
      validateRolloverTransition({
        mode: "next_term",
        currentTerm: "First Term",
        currentAcademicYear: "2025/2026",
        currentClassName: "JHS 1A",
        targetTerm: "First Term",
        targetAcademicYear: "2025/2026",
      }),
    ).toContain("Clear All Scores");

    expect(
      validateRolloverTransition({
        mode: "promote_class",
        currentTerm: "Third Term",
        currentAcademicYear: "2025/2026",
        currentClassName: "JHS 1A",
        targetTerm: "Third Term",
        targetAcademicYear: "2025/2026",
        targetClassName: "jhs 1a",
      }),
    ).toContain("Promotion must change");

    expect(
      validateRolloverTransition({
        mode: "next_term",
        currentTerm: "First Term",
        currentAcademicYear: "2025/2026",
        currentClassName: "JHS 1A",
        targetTerm: "Second Term",
        targetAcademicYear: "2025/2026",
      }),
    ).toBeNull();
  });

  it("advances both Termly and Semester systems accurately", () => {
    expect(getNextTermTransition("First Term", "2025/2026")).toEqual({
      nextTerm: "Second Term",
      nextAcademicYear: "2025/2026",
      isEndOfYear: false,
      periodSystem: "term",
    });
    expect(getNextTermTransition("Second Term", "2025/2026")).toEqual({
      nextTerm: "Third Term",
      nextAcademicYear: "2025/2026",
      isEndOfYear: false,
      periodSystem: "term",
    });
    expect(getNextTermTransition("Third Term", "2025/2026")).toEqual({
      nextTerm: "First Term",
      nextAcademicYear: "2026/2027",
      isEndOfYear: true,
      periodSystem: "term",
    });
    expect(getNextTermTransition("First Semester", "2025/2026")).toEqual({
      nextTerm: "Second Semester",
      nextAcademicYear: "2025/2026",
      isEndOfYear: false,
      periodSystem: "semester",
    });
    expect(getNextTermTransition("Second Semester", "2025/2026")).toEqual({
      nextTerm: "First Semester",
      nextAcademicYear: "2026/2027",
      isEndOfYear: true,
      periodSystem: "semester",
    });
  });

  it("suggests promoted Ghanaian class names and detects terminal years", () => {
    expect(suggestPromotedClassName("JHS 1A", "JHS")).toEqual({
      suggestedName: "JHS 2A",
      isTerminalYear: false,
    });
    expect(suggestPromotedClassName("Basic 7B", "JHS")).toEqual({
      suggestedName: "Basic 8B",
      isTerminalYear: false,
    });
    expect(suggestPromotedClassName("BS 8 Gold", "JHS")).toEqual({
      suggestedName: "BS 9 Gold",
      isTerminalYear: false,
    });
    expect(suggestPromotedClassName("P4 Gold", "PRIMARY")).toEqual({
      suggestedName: "P5 Gold",
      isTerminalYear: false,
    });
    expect(suggestPromotedClassName("SHS 1 Science A", "SHS")).toEqual({
      suggestedName: "SHS 2 Science A",
      isTerminalYear: false,
    });
    expect(suggestPromotedClassName("Creche", "KG")).toEqual({
      suggestedName: "Nursery 1",
      isTerminalYear: false,
    });
    expect(suggestPromotedClassName("KG 1A", "KG")).toEqual({
      suggestedName: "KG 2A",
      isTerminalYear: false,
    });

    expect(suggestPromotedClassName("JHS 3A", "JHS").isTerminalYear).toBe(true);
    expect(suggestPromotedClassName("SHS 3", "SHS").isTerminalYear).toBe(true);
    expect(suggestPromotedClassName("Class 6", "PRIMARY").isTerminalYear).toBe(true);
    expect(suggestPromotedClassName("KG 2", "KG").isTerminalYear).toBe(true);
  });

  it("classifies and partitions repeated and withdrawn students for promotion", () => {
    const promoted = makeRichStudent({ id: "s1", promotionStatus: "Promoted to Next Class" });
    const probation = makeRichStudent({ id: "s2", promotionStatus: "Promoted on Probation" });
    const repeated = makeRichStudent({ id: "s3", promotionStatus: "Repeated JHS 1A" });
    const withdrawn = makeRichStudent({ id: "s4", promotionStatus: "Withdrawn" });
    const unset = makeRichStudent({ id: "s5", promotionStatus: undefined });

    expect(classifyStudentPromotionStatus(promoted.promotionStatus)).toBe("promoted");
    expect(classifyStudentPromotionStatus(probation.promotionStatus)).toBe("probation");
    expect(classifyStudentPromotionStatus(repeated.promotionStatus)).toBe("repeated");
    expect(classifyStudentPromotionStatus(withdrawn.promotionStatus)).toBe("withdrawn");
    expect(classifyStudentPromotionStatus(unset.promotionStatus)).toBe("unset");

    const bothExcluded = partitionStudentsForPromotion(
      [promoted, probation, repeated, withdrawn, unset],
      { excludeRepeated: true, excludeWithdrawn: true },
    );
    expect(bothExcluded.kept.map((s) => s.id)).toEqual(["s1", "s2", "s5"]);
    expect(bothExcluded.excluded.map((s) => s.id)).toEqual(["s3", "s4"]);
    expect(bothExcluded.counts).toEqual({ promotedOrUnset: 3, repeated: 1, withdrawn: 1 });

    const keepRepeated = partitionStudentsForPromotion(
      [promoted, repeated, withdrawn],
      { excludeRepeated: false, excludeWithdrawn: true },
    );
    expect(keepRepeated.kept.map((s) => s.id)).toEqual(["s1", "s3"]);
    expect(keepRepeated.excluded.map((s) => s.id)).toEqual(["s4"]);
  });

  it("resets per-term scores and statuses while preserving IDs, demographics, photos, and SBA task structure", () => {
    const dirtyStudent = {
      ...makeRichStudent(),
      levelPosition: "2nd",
      levelSize: 90,
      levelGroupName: "JHS 1",
    } as StudentRecord & Record<string, unknown>;

    const reset = resetStudentForNewTerm(dirtyStudent, {
      nextClassName: "JHS 2A",
      schoolType: "STANDARD",
      carryForwardFeeArrears: true,
    });

    expect(reset.id).toBe("stu-1");
    expect(reset.name).toBe("Ama Mensah");
    expect(reset.className).toBe("JHS 2A");
    expect(reset.dateOfBirth).toBe("2012-05-14");
    expect(reset.admissionNumber).toBe("ADM-101");
    expect(reset.guardianPhone).toBe("0241234567");
    expect(reset.pictureUrl).toBe(dirtyStudent.pictureUrl);

    expect(reset.attendancePresent).toBeUndefined();
    expect(reset.conduct).toBeUndefined();
    expect(reset.interest).toBeUndefined();
    expect(reset.teacherRemark).toBeUndefined();
    expect(reset.promotionStatus).toBeUndefined();
    expect(reset.feeStatus).toBeUndefined();
    expect(reset.feeArrears).toBeUndefined(); // Non-PRIVATE clears arrears
    expect((reset as unknown as Record<string, unknown>).levelPosition).toBeUndefined();

    expect(reset.subjects[0]).toEqual({
      id: "sub-math",
      name: "Mathematics",
      classScore: 0,
      examScore: 0,
      classScoreComponents: [
        { id: "c1", name: "CAT 1", score: 0, maxScore: 20, category: "CAT" },
        { id: "c2", name: "Project", score: 0, maxScore: 20, category: "PROJECT" },
      ],
    });
    expect(reset.subjects[1]).toEqual({
      id: "sub-eng",
      name: "English Language",
      classScore: 0,
      examScore: 0,
    });
  });

  it("enforces Locked Decision D18 for PRIVATE fee arrears carry-forward vs zeroing", () => {
    const studentWithArrears = makeRichStudent({ feeStatus: "OWING", feeArrears: 450 });
    const privateSettings = makeSettings({ schoolType: "PRIVATE" });

    const carried = applyClassRollover({
      students: [studentWithArrears],
      settings: privateSettings,
      mode: "next_term",
      targetTerm: "Second Term",
      targetAcademicYear: "2025/2026",
      carryForwardFeeArrears: true,
    });
    expect(carried.nextStudents[0].feeStatus).toBeUndefined();
    expect(carried.nextStudents[0].feeArrears).toBe(450);

    const zeroed = applyClassRollover({
      students: [studentWithArrears],
      settings: privateSettings,
      mode: "next_term",
      targetTerm: "Second Term",
      targetAcademicYear: "2025/2026",
      carryForwardFeeArrears: false,
    });
    expect(zeroed.nextStudents[0].feeStatus).toBeUndefined();
    expect(zeroed.nextStudents[0].feeArrears).toBeUndefined();
  });

  it("evaluates multi-class next-term eligibility accurately", () => {
    const now = "2026-12-15T00:00:00.000Z";
    const classes: ClassWorkspaceMeta[] = [
      {
        id: "default",
        name: "JHS 1A",
        level: "JHS",
        academicYear: "2025/2026",
        term: "First Term",
        studentCount: 25,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "cls-1b",
        name: "JHS 1B",
        level: "JHS",
        academicYear: "2025/2026",
        term: "First Term",
        studentCount: 22,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "cls-demo",
        name: "JHS 1C",
        level: "JHS",
        academicYear: "2025/2026",
        term: "First Term",
        studentCount: 10,
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "cls-empty",
        name: "JHS 2A",
        level: "JHS",
        academicYear: "2025/2026",
        term: "First Term",
        studentCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "cls-t2",
        name: "JHS 2B",
        level: "JHS",
        academicYear: "2025/2026",
        term: "Second Term",
        studentCount: 18,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "cls-mock",
        name: "JHS 3A Mock",
        level: "JHS",
        academicYear: "2025/2026",
        term: "First Term",
        examType: "MOCK",
        studentCount: 20,
        createdAt: now,
        updatedAt: now,
      },
    ];

    const eligibility = getMultiClassRolloverEligibility(
      classes,
      "default",
      "First Term",
      "2025/2026",
      "Second Term",
      "TERMLY",
    );
    expect(eligibility.map((e) => ({ id: e.classMeta.id, eligible: e.eligible, reason: e.reason }))).toEqual([
      { id: "cls-1b", eligible: true, reason: undefined },
      { id: "cls-demo", eligible: false, reason: "Demo class" },
      { id: "cls-empty", eligible: false, reason: "No students" },
      { id: "cls-t2", eligible: false, reason: "Already on Second Term" },
      { id: "cls-mock", eligible: false, reason: "Mock exam mode" },
    ]);
  });

  it("preserves media-blobs photos and settings media across multi-class rollover while saving photo-free snapshots", async () => {
    const photoA = "data:image/jpeg;base64," + "A".repeat(750);
    const photoB = "data:image/jpeg;base64," + "B".repeat(750);
    const logoA = "data:image/png;base64," + "C".repeat(750);
    const sigB = "data:image/png;base64," + "D".repeat(750);

    const studentsA = [makeRichStudent({ id: "stu-a1", className: "JHS 1A", pictureUrl: photoA })];
    const settingsA = makeSettings({ className: "JHS 1A", logoUrl: logoA });
    const studentsB = [makeRichStudent({ id: "stu-b1", className: "JHS 1B", pictureUrl: photoB })];
    const settingsB = makeSettings({ className: "JHS 1B", teacherSignature: sigB });

    await saveEntriesToStorage([
      { key: getClassStudentsKey(DEFAULT_CLASS_ID), value: studentsA },
      { key: getClassSettingsKey(DEFAULT_CLASS_ID), value: settingsA },
      { key: getClassStudentsKey("cls-b"), value: studentsB },
      { key: getClassSettingsKey("cls-b"), value: settingsB },
    ]);

    const [loadedStuA, loadedCfgA, loadedStuB, loadedCfgB] = await Promise.all([
      loadFromStorageResult<StudentRecord[]>(getClassStudentsKey(DEFAULT_CLASS_ID)),
      loadFromStorageResult<SchoolSettings>(getClassSettingsKey(DEFAULT_CLASS_ID)),
      loadFromStorageResult<StudentRecord[]>(getClassStudentsKey("cls-b")),
      loadFromStorageResult<SchoolSettings>(getClassSettingsKey("cls-b")),
    ]);

    if (
      loadedStuA.status !== "found" ||
      loadedCfgA.status !== "found" ||
      loadedStuB.status !== "found" ||
      loadedCfgB.status !== "found"
    ) {
      throw new Error("Expected hydrated classes in storage");
    }

    const snapA = buildTermSnapshot({
      students: loadedStuA.value,
      settings: loadedCfgA.value,
      classId: DEFAULT_CLASS_ID,
      source: "rollover",
    });
    const snapB = buildTermSnapshot({
      students: loadedStuB.value,
      settings: loadedCfgB.value,
      classId: "cls-b",
      source: "rollover",
    });

    const rolledA = applyClassRollover({
      students: loadedStuA.value,
      settings: loadedCfgA.value,
      mode: "next_term",
      targetTerm: "Second Term",
      targetAcademicYear: "2025/2026",
    });
    const rolledB = applyClassRollover({
      students: loadedStuB.value,
      settings: loadedCfgB.value,
      mode: "next_term",
      targetTerm: "Second Term",
      targetAcademicYear: "2025/2026",
    });

    harness.mediaDeleteCalls = [];
    await saveEntriesToStorage([
      { key: getSnapshotStorageKey(snapA.meta.id), value: snapA.payload },
      { key: getSnapshotStorageKey(snapB.meta.id), value: snapB.payload },
      { key: IDB_KEYS.SNAPSHOT_INDEX, value: { version: 1, snapshots: [snapA.meta, snapB.meta], updatedAt: snapA.meta.updatedAt } },
      { key: getClassStudentsKey(DEFAULT_CLASS_ID), value: rolledA.nextStudents },
      { key: getClassSettingsKey(DEFAULT_CLASS_ID), value: rolledA.nextSettings },
      { key: getClassStudentsKey("cls-b"), value: rolledB.nextStudents },
      { key: getClassSettingsKey("cls-b"), value: rolledB.nextSettings },
    ]);

    expect(harness.mediaDeleteCalls).toEqual([]);
    expect(harness.mediaBlobs.get("student-photo:stu-a1")).toBe(photoA);
    expect(harness.mediaBlobs.get("student-photo:cls-b:stu-b1")).toBe(photoB);
    expect(harness.mediaBlobs.get("settings-media:logoUrl")).toBe(logoA);
    expect(harness.mediaBlobs.get("settings-media:cls-b:teacherSignature")).toBe(sigB);

    // Snapshots stay photo-free and never contain idb-blob:// references
    expect(JSON.stringify(snapA.payload)).not.toContain("idb-blob://");
    expect(JSON.stringify(snapB.payload)).not.toContain("idb-blob://");
    expect(snapA.payload.students[0].pictureUrl).toBeUndefined();
    expect(snapB.payload.students[0].pictureUrl).toBeUndefined();

    // Hydrated rolled-over classes still resolve their photos and crests
    const rehydratedA = await loadFromStorageResult<StudentRecord[]>(
      getClassStudentsKey(DEFAULT_CLASS_ID),
    );
    const rehydratedB = await loadFromStorageResult<StudentRecord[]>(getClassStudentsKey("cls-b"));
    expect(rehydratedA.status === "found" && rehydratedA.value[0].pictureUrl).toBe(photoA);
    expect(rehydratedB.status === "found" && rehydratedB.value[0].pictureUrl).toBe(photoB);
  });
});
