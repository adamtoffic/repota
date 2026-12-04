import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FACTORY_SETTINGS } from "../constants/defaultSettings";
import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";
import type { ClassWorkspaceMeta, SchoolSettings, StudentRecord, WorkspaceIndex } from "../types";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const toastMock = vi.hoisted(() => ({
  showToast: vi.fn(),
}));

const storage = vi.hoisted(() => ({
  initStorage: vi.fn(),
  loadFromStorageResult: vi.fn(),
  saveToStorage: vi.fn(),
  saveEntriesToStorage: vi.fn(),
  deleteFromStorage: vi.fn(),
  deleteClassStorage: vi.fn(),
  deleteAllWorkspaceEntries: vi.fn(),
  migrateFromLocalStorage: vi.fn(),
  createBackupHeartbeat: vi.fn(),
  syncListeners: new Set<(keys: string[]) => void>(),
}));

vi.mock("../hooks/useToast", () => ({
  useToast: () => toastMock,
}));

vi.mock("posthog-js", () => ({
  default: { capture: vi.fn() },
}));

vi.mock("../utils/idbStorage", () => ({
  IDB_KEYS: {
    STUDENTS: "ges_v1_students",
    SETTINGS: "ges_v1_settings",
    WORKSPACE_INDEX: "ges_v2_workspace_index",
  },
  getStorageType: vi.fn(() => "indexeddb"),
  subscribeToStorageSync: vi.fn((listener: (keys: string[]) => void) => {
    storage.syncListeners.add(listener);
    return () => {
      storage.syncListeners.delete(listener);
    };
  }),
  flushStorageWriteQueue: vi.fn().mockResolvedValue(undefined),
  ...storage,
}));

vi.mock("../utils/dataProtection", () => ({
  createBackupHeartbeat: storage.createBackupHeartbeat,
  requestPersistentStorage: vi.fn(),
  detectDataLoss: vi.fn(() => false),
  recordBackup: vi.fn(),
  getTimeSinceBackup: vi.fn(() => null),
}));

vi.mock("../utils/fileEncryption", () => ({
  encryptAppSealedBackup: vi.fn(async (payload: unknown) => ({
    version: "v2",
    encrypted: true,
    mode: "app",
    compressed: false,
    payload,
  })),
  encryptBackupFile: vi.fn(),
  decryptBackupFile: vi.fn(async (data: { payload?: unknown }) => data.payload ?? data),
  isEncryptedFile: vi.fn(
    (data: unknown) => Boolean(data && typeof data === "object" && "encrypted" in data),
  ),
  requiresPassword: vi.fn(() => false),
}));

import { DataBackup } from "../components/DataBackup";
import { DataGate } from "../components/DataGate";
import { SchoolIdentitySection } from "../components/settings/SchoolIdentitySection";
import { ApplyToOtherClassesCard } from "../components/workspace/ApplyToOtherClassesModal";
import { ClassSwitcher } from "../components/workspace/ClassSwitcher";
import { ManageClassesModal } from "../components/workspace/ManageClassesModal";
import { SchoolProvider } from "../context/SchoolContext";
import { SettingsFormProvider } from "../context/SettingsFormContext";
import {
  useSchoolActions,
  useSchoolLifecycle,
  useSchoolSettings,
  useSchoolStudents,
  useSchoolWorkspace,
} from "../hooks/useSchoolData";
import { createAppRouter } from "../router";
import { createBackupPayload } from "../utils/backupValidation";
import { createDemoStudents, DEMO_STUDENT_PREFIX } from "../utils/demoData";
import { setUnsavedChanges } from "../utils/preloadErrorHandler";
import {
  matchIncomingBackupToWorkspace,
  suggestDuplicateClassName,
} from "../utils/workspaceImportMatcher";

const makeStudent = (id: string, name: string, className: string): StudentRecord => ({
  id,
  name,
  className,
  gender: "Female",
  subjects: [
    {
      id: `${id}-eng`,
      name: "English Language",
      classScore: 40,
      examScore: 42,
    },
  ],
});

const classASettings: SchoolSettings = {
  ...DEFAULT_FACTORY_SETTINGS,
  schoolName: "Accra Ridge School",
  className: "JHS 1A",
  level: "JHS",
  academicYear: "2025/2026",
  term: "First Term",
  defaultSubjects: ["English Language", "Mathematics"],
  classTeacherName: "Mr. Mensah",
  teacherSignature: "data:image/png;base64,SIG_A",
};

const classBSettings: SchoolSettings = {
  ...DEFAULT_FACTORY_SETTINGS,
  schoolName: "Old School Name",
  className: "JHS 1B",
  level: "JHS",
  academicYear: "2025/2026",
  term: "First Term",
  defaultSubjects: ["English Language", "Mathematics"],
  classTeacherName: "Ms. Owusu",
  teacherSignature: "data:image/png;base64,SIG_B",
};

function makeMeta(
  id: string,
  name: string,
  level: ClassWorkspaceMeta["level"] = "JHS",
  extra: Partial<ClassWorkspaceMeta> = {},
): ClassWorkspaceMeta {
  const now = "2026-01-15T10:00:00.000Z";
  return {
    id,
    name,
    level,
    academicYear: "2025/2026",
    term: "First Term",
    examType: "TERMLY",
    studentCount: 1,
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
}

describe("Batch 2B — Multi-Class Workspace, Draft Isolation, Pinned Print & Smart Import", () => {
  let memoryDb: Record<string, unknown>;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.clear();
    sessionStorage.clear();
    setUnsavedChanges(false);
    vi.clearAllMocks();
    storage.syncListeners.clear();

    memoryDb = {
      ges_v1_students: [makeStudent("stu-a1", "Ama Asante", "JHS 1A")],
      ges_v1_settings: structuredClone(classASettings),
    };

    storage.initStorage.mockResolvedValue(undefined);
    storage.migrateFromLocalStorage.mockResolvedValue({ success: true, studentsCount: 0 });
    storage.loadFromStorageResult.mockImplementation(async (key: string) => {
      if (key in memoryDb) {
        return { status: "found", value: structuredClone(memoryDb[key]) };
      }
      return { status: "empty" };
    });
    storage.saveToStorage.mockImplementation(async (key: string, val: unknown) => {
      memoryDb[key] = structuredClone(val);
      return true;
    });
    storage.saveEntriesToStorage.mockImplementation(
      async (entries: Array<{ key: string; value: unknown }>) => {
        for (const entry of entries) {
          memoryDb[entry.key] = structuredClone(entry.value);
        }
        return true;
      },
    );
    storage.deleteFromStorage.mockImplementation(async (key: string) => {
      delete memoryDb[key];
      return true;
    });
    storage.deleteClassStorage.mockImplementation(async (classId: string) => {
      if (classId === DEFAULT_CLASS_ID) {
        delete memoryDb.ges_v1_students;
        delete memoryDb.ges_v1_settings;
      } else {
        delete memoryDb[`ges_v2_class_students:${classId}`];
        delete memoryDb[`ges_v2_class_settings:${classId}`];
      }
      return true;
    });
    storage.deleteAllWorkspaceEntries.mockImplementation(async () => {
      for (const key of Object.keys(memoryDb)) {
        if (
          key === "ges_v2_workspace_index" ||
          key.startsWith("ges_v2_class_students:") ||
          key.startsWith("ges_v2_class_settings:")
        ) {
          delete memoryDb[key];
        }
      }
      return true;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("workspaceImportMatcher & demoData unit rules", () => {
    it("matches by sourceClassId or normalized class identity and prevents false default overwrite", () => {
      const classes = [
        makeMeta(DEFAULT_CLASS_ID, "JHS 1A", "JHS", { studentCount: 25 }),
        makeMeta("cls-b", "JHS 1B", "JHS", { studentCount: 20 }),
      ];

      // 1. Non-default sourceClassId matches directly
      const byId = matchIncomingBackupToWorkspace({
        sourceClassId: "cls-b",
        settings: { className: "JHS 1B Renamed", level: "JHS", academicYear: "2025/2026", term: "First Term" },
        workspaceClasses: classes,
        activeClassId: DEFAULT_CLASS_ID,
        activeClassHasStudents: true,
      });
      expect(byId).toMatchObject({
        matchReason: "source_id",
        defaultMode: "update_existing",
      });
      expect(byId.matchedClass?.id).toBe("cls-b");

      // 2. sourceClassId === "default" from another teacher's Basic 4 must NOT overwrite JHS 1A
      const foreignDefault = matchIncomingBackupToWorkspace({
        sourceClassId: DEFAULT_CLASS_ID,
        settings: { className: "Basic 4", level: "PRIMARY", academicYear: "2025/2026", term: "First Term" },
        workspaceClasses: classes,
        activeClassId: DEFAULT_CLASS_ID,
        activeClassHasStudents: true,
      });
      expect(foreignDefault).toEqual({
        matchedClass: null,
        matchReason: null,
        defaultMode: "new_class",
      });

      // 3. Normalized identity match ("JHS1 B", "2025-2026") matches JHS 1B
      const byIdentity = matchIncomingBackupToWorkspace({
        settings: { className: "JHS1 B", level: "JHS", academicYear: "2025-2026", term: "First Term" },
        workspaceClasses: classes,
        activeClassId: DEFAULT_CLASS_ID,
        activeClassHasStudents: true,
      });
      expect(byIdentity).toMatchObject({
        matchReason: "class_identity",
        defaultMode: "update_existing",
      });
      expect(byIdentity.matchedClass?.id).toBe("cls-b");

      // 4. Empty single-class workspace defaults to replace_current
      const emptyWorkspace = matchIncomingBackupToWorkspace({
        settings: { className: "Basic 5", level: "PRIMARY", academicYear: "2025/2026", term: "First Term" },
        workspaceClasses: [makeMeta(DEFAULT_CLASS_ID, "Default Class", "PRIMARY", { studentCount: 0 })],
        activeClassId: DEFAULT_CLASS_ID,
        activeClassHasStudents: false,
      });
      expect(emptyWorkspace.defaultMode).toBe("replace_current");
    });

    it("suggests incremented stream names cleanly without collisions", () => {
      expect(suggestDuplicateClassName("JHS 1A", ["JHS 1A"])).toBe("JHS 1B");
      expect(suggestDuplicateClassName("JHS 1A", ["JHS 1A", "JHS 1B"])).toBe("JHS 1C");
      expect(suggestDuplicateClassName("Class 5", ["Class 5"])).toBe("Class 5 B");
    });

    it("generates unique demo-<uuid> IDs, distinct stream rosters, realistic score bands, and admin fields", () => {
      const streamA = createDemoStudents({ ...classASettings, className: "JHS 1A" }, { streamIndex: 0 });
      const streamA2 = createDemoStudents({ ...classASettings, className: "JHS 1A" }, { streamIndex: 0 });
      const streamB = createDemoStudents({ ...classASettings, className: "JHS 1B" }, { streamIndex: 1 });
      const streamC = createDemoStudents({ ...classASettings, className: "JHS 1C" }, { streamIndex: 2 });

      const allIds = [...streamA, ...streamA2, ...streamB, ...streamC].map((s) => s.id);
      expect(allIds.every((id) => id.startsWith(DEMO_STUDENT_PREFIX))).toBe(true);
      expect(allIds.every((id) => !/^demo-\d+$/.test(id))).toBe(true);
      expect(new Set(allIds).size).toBe(allIds.length);

      const namesA = new Set(streamA.map((s) => s.name));
      const namesB = new Set(streamB.map((s) => s.name));
      const namesC = new Set(streamC.map((s) => s.name));
      expect(namesC.size).toBe(10);
      expect(streamB.some((s) => namesA.has(s.name))).toBe(false);
      expect(streamC.some((s) => namesA.has(s.name) || namesB.has(s.name))).toBe(false);

      // Realistic distribution includes both high performers and borderline/failing scores
      const avgRatios = streamA.map(
        (s) => s.subjects[0].classScore + s.subjects[0].examScore,
      );
      expect(Math.max(...avgRatios)).toBeGreaterThanOrEqual(75);
      expect(Math.min(...avgRatios)).toBeLessThanOrEqual(50);

      for (const s of streamA) {
        expect(s.dateOfBirth).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(s.admissionNumber).toMatch(/^ADM-25-A\d{3}$/);
        expect(s.feeStatus).toBeDefined();
        expect(typeof s.feeArrears).toBe("number");
      }
    });
  });

  describe("Lifecycle: class switching, draft isolation, BroadcastChannel sync, and CRUD", () => {
    function seedTwoClassWorkspace(extra: Partial<WorkspaceIndex> = {}) {
      const idx: WorkspaceIndex = {
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [
          makeMeta(DEFAULT_CLASS_ID, "JHS 1A", "JHS", { studentCount: 1 }),
          makeMeta("cls-b", "JHS 1B", "JHS", { studentCount: 1 }),
        ],
        levelGroups: [],
        updatedAt: "2026-01-15T10:00:00.000Z",
        ...extra,
      };
      memoryDb.ges_v2_workspace_index = idx;
      memoryDb["ges_v2_class_students:cls-b"] = [makeStudent("stu-b1", "Kojo Antwi", "JHS 1B")];
      memoryDb["ges_v2_class_settings:cls-b"] = structuredClone(classBSettings);
    }

    it("flushes Class A SettingsFormProvider draft into Class A and never bleeds into Class B on rapid switch", async () => {
      seedTwoClassWorkspace();

      function Harness() {
        const { activeClassId } = useSchoolWorkspace();
        const { switchClass } = useSchoolActions();
        const committed = useSchoolSettings();
        return (
          <div>
            <span data-testid="active-class">{activeClassId}</span>
            <span data-testid="committed-school">{committed.schoolName}</span>
            <button type="button" onClick={() => void switchClass?.("cls-b")}>
              Switch To B
            </button>
            <SettingsFormProvider>
              <SchoolIdentitySection />
            </SettingsFormProvider>
          </div>
        );
      }

      render(
        <SchoolProvider>
          <DataGate>
            <Harness />
          </DataGate>
        </SchoolProvider>,
      );

      await waitFor(() => expect(screen.getByTestId("active-class")).toHaveTextContent(DEFAULT_CLASS_ID));

      const schoolInput = screen.getByDisplayValue("Accra Ridge School");
      fireEvent.change(schoolInput, { target: { value: "Edited Class A Academy" } });

      // Switch IMMEDIATELY before the 500ms debounce timer fires
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Switch To B" }));
        await Promise.resolve();
      });

      await waitFor(() => expect(screen.getByTestId("active-class")).toHaveTextContent("cls-b"));
      expect(screen.getByTestId("committed-school")).toHaveTextContent("Old School Name");
      expect(screen.getByDisplayValue("Old School Name")).toBeInTheDocument();

      // Class A received its flushed edit cleanly and Class B was not overwritten
      expect((memoryDb.ges_v1_settings as SchoolSettings).schoolName).toBe("Edited Class A Academy");
      expect((memoryDb["ges_v2_class_settings:cls-b"] as SchoolSettings).schoolName).toBe(
        "Old School Name",
      );
    });

    it("runs detectStudentComponentMismatches on class switch and surfaces SBA sync toast", async () => {
      seedTwoClassWorkspace();
      memoryDb["ges_v2_class_settings:cls-b"] = {
        ...classBSettings,
        subjectComponentMap: {
          "English Language": [{ name: "CAT 1", maxScore: 20, category: "CAT" }],
        },
      };

      const wrapper = ({ children }: { children: ReactNode }) => (
        <SchoolProvider>{children}</SchoolProvider>
      );
      const { result } = renderHook(
        () => ({
          actions: useSchoolActions(),
          workspace: useSchoolWorkspace(),
          lifecycle: useSchoolLifecycle(),
        }),
        { wrapper },
      );

      await waitFor(() => expect(result.current.lifecycle.isDataLoaded).toBe(true));

      await act(async () => {
        await result.current.actions.switchClass?.("cls-b");
      });

      expect(toastMock.showToast).toHaveBeenCalledWith(
        expect.stringMatching(/SBA tasks in this class are out of sync/i),
        "info",
        expect.objectContaining({ label: "Sync SBA" }),
      );
    });

    it("syncs ges_v2_workspace_index across tabs via BroadcastChannel", async () => {
      seedTwoClassWorkspace();

      const wrapper = ({ children }: { children: ReactNode }) => (
        <SchoolProvider>{children}</SchoolProvider>
      );
      const { result } = renderHook(
        () => ({
          workspace: useSchoolWorkspace(),
          lifecycle: useSchoolLifecycle(),
          students: useSchoolStudents(),
        }),
        { wrapper },
      );

      await waitFor(() => expect(result.current.lifecycle.isDataLoaded).toBe(true));

      // Simulate another tab switching activeClassId to cls-b in IndexedDB and broadcasting
      const nextIndex: WorkspaceIndex = {
        ...(memoryDb.ges_v2_workspace_index as WorkspaceIndex),
        activeClassId: "cls-b",
        updatedAt: "2026-01-16T10:00:00.000Z",
      };
      memoryDb.ges_v2_workspace_index = nextIndex;

      await act(async () => {
        for (const listener of storage.syncListeners) {
          listener(["ges_v2_workspace_index"]);
        }
        await Promise.resolve();
      });

      await waitFor(() => expect(result.current.workspace.activeClassId).toBe("cls-b"));
      expect(result.current.students[0]?.name).toBe("Kojo Antwi");
    });

    it("supports createClass (duplicate), applySettingsToClasses (preserves teacherSignature), deleteClass (prunes LevelGroups), and clearAllDemoData", async () => {
      seedTwoClassWorkspace({
        levelGroups: [
          {
            id: "grp-1",
            name: "JHS 1",
            level: "JHS",
            classIds: [DEFAULT_CLASS_ID, "cls-b"],
            createdAt: "2026-01-15T10:00:00.000Z",
            updatedAt: "2026-01-15T10:00:00.000Z",
          },
        ],
      });

      const wrapper = ({ children }: { children: ReactNode }) => (
        <SchoolProvider>{children}</SchoolProvider>
      );
      const { result } = renderHook(
        () => ({
          actions: useSchoolActions(),
          workspace: useSchoolWorkspace(),
          lifecycle: useSchoolLifecycle(),
          students: useSchoolStudents(),
          settings: useSchoolSettings(),
        }),
        { wrapper },
      );

      await waitFor(() => expect(result.current.lifecycle.isDataLoaded).toBe(true));

      // 1. Apply school details from Class A to Class B -> keeps Class B's teacherSignature & classTeacherName
      let applyRes: { updatedCount: number; failedCount: number } | undefined;
      await act(async () => {
        applyRes = await result.current.actions.applySettingsToClasses?.(["cls-b"], "school_details");
      });
      expect(applyRes).toEqual({ updatedCount: 1, failedCount: 0 });
      const updatedB = memoryDb["ges_v2_class_settings:cls-b"] as SchoolSettings;
      expect(updatedB.schoolName).toBe("Accra Ridge School");
      expect(updatedB.classTeacherName).toBe("Ms. Owusu");
      expect(updatedB.teacherSignature).toBe("data:image/png;base64,SIG_B");

      // 2. Duplicate Class A -> creates new class with blank teacher signature
      let createdMeta: ClassWorkspaceMeta | null | undefined;
      await act(async () => {
        createdMeta = await result.current.actions.createClass?.({
          name: "JHS 1C",
          level: "JHS",
          duplicateFromClassId: DEFAULT_CLASS_ID,
        });
      });
      expect(createdMeta?.name).toBe("JHS 1C");
      expect(result.current.settings.teacherSignature).toBe("");
      expect(result.current.settings.classTeacherName).toBe("");

      // 3. Load demo data in the new class and clearAllDemoData -> removes demo class & keeps real classes
      await act(async () => {
        await result.current.actions.loadDemoData();
      });
      expect(result.current.students.length).toBe(10);

      let demoClearRes: { removedStudentsCount: number; removedClassesCount: number } | undefined;
      await act(async () => {
        demoClearRes = await result.current.actions.clearAllDemoData?.();
      });
      expect(demoClearRes?.removedStudentsCount).toBe(10);
      expect(demoClearRes?.removedClassesCount).toBe(1);

      // 4. Delete cls-b -> prunes cls-b from grp-1 and calls deleteClassStorage
      await act(async () => {
        await result.current.actions.deleteClass?.("cls-b");
      });
      expect(storage.deleteClassStorage).toHaveBeenCalledWith("cls-b");
      const finalIndex = memoryDb.ges_v2_workspace_index as WorkspaceIndex;
      expect(finalIndex.levelGroups[0].classIds).toEqual([DEFAULT_CLASS_ID]);
    });
  });

  describe("/print?classId= pinning & Delete Class backup shortcut", () => {
    beforeAll(async () => {
      await import("../pages/PrintPreview");
    }, 30000);

    it("pins /print?classId=cls-a even when activeClassId switches to cls-b", async () => {
      vi.useRealTimers();
      memoryDb.ges_v2_workspace_index = {
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [
          makeMeta(DEFAULT_CLASS_ID, "JHS 1A", "JHS", { studentCount: 1 }),
          makeMeta("cls-b", "JHS 1B", "JHS", { studentCount: 1 }),
        ],
        levelGroups: [],
        updatedAt: "2026-01-15T10:00:00.000Z",
      } satisfies WorkspaceIndex;
      memoryDb["ges_v2_class_students:cls-b"] = [makeStudent("stu-b1", "Kojo Antwi", "JHS 1B")];
      memoryDb["ges_v2_class_settings:cls-b"] = structuredClone(classBSettings);

      const history = createMemoryHistory({
        initialEntries: [`/print?classId=${DEFAULT_CLASS_ID}`],
      });
      const testRouter = createAppRouter(history);

      render(
        <SchoolProvider>
          <RouterProvider router={testRouter} />
        </SchoolProvider>,
      );

      expect(await screen.findByText("Ama Asante")).toBeInTheDocument();

      // Simulate another tab switching active class to cls-b
      memoryDb.ges_v2_workspace_index = {
        ...(memoryDb.ges_v2_workspace_index as WorkspaceIndex),
        activeClassId: "cls-b",
      };
      await act(async () => {
        for (const listener of storage.syncListeners) {
          listener(["ges_v2_workspace_index"]);
        }
        await Promise.resolve();
      });

      // Open /print tab remains pinned to Class A ("Ama Asante", NOT "Kojo Antwi")
      await waitFor(() => expect(screen.getByText("Ama Asante")).toBeInTheDocument());
      expect(screen.queryByText("Kojo Antwi")).not.toBeInTheDocument();
    });

    it("renders sibling class directly when navigating to /print?classId=cls-b while default is active", async () => {
      vi.useRealTimers();
      memoryDb.ges_v2_workspace_index = {
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [
          makeMeta(DEFAULT_CLASS_ID, "JHS 1A", "JHS", { studentCount: 1 }),
          makeMeta("cls-b", "JHS 1B", "JHS", { studentCount: 1 }),
        ],
        levelGroups: [],
        updatedAt: "2026-01-15T10:00:00.000Z",
      } satisfies WorkspaceIndex;
      memoryDb["ges_v2_class_students:cls-b"] = [makeStudent("stu-b1", "Kojo Antwi", "JHS 1B")];
      memoryDb["ges_v2_class_settings:cls-b"] = structuredClone(classBSettings);

      const history = createMemoryHistory({
        initialEntries: ["/print?classId=cls-b"],
      });
      const testRouter = createAppRouter(history);

      render(
        <SchoolProvider>
          <RouterProvider router={testRouter} />
        </SchoolProvider>,
      );

      expect(await screen.findByText("Kojo Antwi")).toBeInTheDocument();
      expect(screen.queryByText("Ama Asante")).not.toBeInTheDocument();
    });

    it("offers 'Download backup first' inside ManageClassesModal delete confirmation", async () => {
      memoryDb.ges_v2_workspace_index = {
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [
          makeMeta(DEFAULT_CLASS_ID, "JHS 1A", "JHS", { studentCount: 1 }),
          makeMeta("cls-b", "JHS 1B", "JHS", { studentCount: 1 }),
        ],
        levelGroups: [],
        updatedAt: "2026-01-15T10:00:00.000Z",
      } satisfies WorkspaceIndex;
      memoryDb["ges_v2_class_students:cls-b"] = [makeStudent("stu-b1", "Kojo Antwi", "JHS 1B")];
      memoryDb["ges_v2_class_settings:cls-b"] = structuredClone(classBSettings);

      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:backup");
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
      const clickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => undefined);

      render(
        <SchoolProvider>
          <DataGate>
            <ManageClassesModal isOpen={true} onClose={vi.fn()} />
          </DataGate>
        </SchoolProvider>,
      );

      fireEvent.click(await screen.findByRole("button", { name: "Delete JHS 1B" }));
      const backupBtn = await screen.findByRole("button", { name: "Download backup first" });
      fireEvent.click(backupBtn);

      await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
      expect(await screen.findByText("Backup saved ✓")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Delete Class" }));
      await waitFor(() => expect(storage.deleteClassStorage).toHaveBeenCalledWith("cls-b"));
      clickSpy.mockRestore();
    });
  });

  describe("Smart & re-import .repota flows in DataBackup", () => {
    it("pre-selects 'Update existing class' on re-import and keeps LevelGroup links", async () => {
      memoryDb.ges_v2_workspace_index = {
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [
          makeMeta(DEFAULT_CLASS_ID, "JHS 1A", "JHS", { studentCount: 1 }),
          makeMeta("cls-b", "JHS 1B", "JHS", { studentCount: 1 }),
        ],
        levelGroups: [
          {
            id: "grp-jhs1",
            name: "JHS 1",
            level: "JHS",
            classIds: [DEFAULT_CLASS_ID, "cls-b"],
            createdAt: "2026-01-15T10:00:00.000Z",
            updatedAt: "2026-01-15T10:00:00.000Z",
          },
        ],
        updatedAt: "2026-01-15T10:00:00.000Z",
      } satisfies WorkspaceIndex;
      memoryDb["ges_v2_class_students:cls-b"] = [makeStudent("stu-b1", "Kojo Antwi", "JHS 1B")];
      memoryDb["ges_v2_class_settings:cls-b"] = structuredClone(classBSettings);

      const view = render(
        <SchoolProvider>
          <DataGate>
            <DataBackup />
          </DataGate>
        </SchoolProvider>,
      );

      await waitFor(() => expect(screen.getByText("Save Class File")).toBeInTheDocument());

      const updatedBStudents = [
        makeStudent("stu-b1", "Kojo Antwi", "JHS 1B"),
        makeStudent("stu-b2", "Esi Quansah", "JHS 1B"),
      ];
      const payload = createBackupPayload(updatedBStudents, classBSettings, "cls-b");
      const file = new File([JSON.stringify(payload)], "JHS_1B.repota", {
        type: "application/json",
      });

      fireEvent.change(view.container.querySelector('input[type="file"]')!, {
        target: { files: [file] },
      });

      const updateRadio = await screen.findByLabelText(/Update existing class: JHS 1B/i);
      expect(updateRadio).toBeChecked();

      fireEvent.click(screen.getByRole("button", { name: "Update Class" }));

      await waitFor(() =>
        expect((memoryDb["ges_v2_class_students:cls-b"] as StudentRecord[]).length).toBe(2),
      );
      const nextIndex = memoryDb.ges_v2_workspace_index as WorkspaceIndex;
      expect(nextIndex.levelGroups[0].classIds).toEqual([DEFAULT_CLASS_ID, "cls-b"]);
    });

    it("defaults unmatched .repota to 'Import as a new class' when active class has students", async () => {
      const view = render(
        <SchoolProvider>
          <DataGate>
            <DataBackup />
          </DataGate>
        </SchoolProvider>,
      );

      await waitFor(() => expect(screen.getByText("Save Class File")).toBeInTheDocument());

      const incomingSettings = {
        ...classBSettings,
        className: "JHS 2A",
      };
      const payload = createBackupPayload(
        [makeStudent("stu-2a", "Efua Appiah", "JHS 2A")],
        incomingSettings,
      );
      const file = new File([JSON.stringify(payload)], "JHS_2A.repota", {
        type: "application/json",
      });

      fireEvent.change(view.container.querySelector('input[type="file"]')!, {
        target: { files: [file] },
      });

      const newClassRadio = await screen.findByLabelText(/Import as a new class/i);
      expect(newClassRadio).toBeChecked();

      fireEvent.click(screen.getByRole("button", { name: "Import as New Class" }));

      await waitFor(() => {
        const idx = memoryDb.ges_v2_workspace_index as WorkspaceIndex | undefined;
        expect(idx?.classes.length).toBe(2);
      });
    });
  });

  describe("PR-hardening P0 regressions & workspace UI controls", () => {
    it("triggers DataGate recovery on corrupted or unreadable workspace index without overwriting it", async () => {
      memoryDb.ges_v2_workspace_index = { invalid: true };

      render(
        <SchoolProvider>
          <DataGate>
            <div>Workspace Content</div>
          </DataGate>
        </SchoolProvider>,
      );

      expect(await screen.findByText("Saved data could not be loaded")).toBeInTheDocument();
      expect(screen.queryByText("Workspace Content")).not.toBeInTheDocument();
      expect(memoryDb.ges_v2_workspace_index).toEqual({ invalid: true });
    });

    it("prunes incompatible LevelGroup membership when settings level changes", async () => {
      memoryDb.ges_v2_workspace_index = {
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [
          makeMeta(DEFAULT_CLASS_ID, "JHS 1A", "JHS", { studentCount: 1 }),
          makeMeta("cls-b", "JHS 1B", "JHS", { studentCount: 1 }),
        ],
        levelGroups: [
          {
            id: "grp-jhs1",
            name: "JHS 1",
            level: "JHS",
            classIds: [DEFAULT_CLASS_ID, "cls-b"],
            createdAt: "2026-01-15T10:00:00.000Z",
            updatedAt: "2026-01-15T10:00:00.000Z",
          },
        ],
        updatedAt: "2026-01-15T10:00:00.000Z",
      } satisfies WorkspaceIndex;
      memoryDb["ges_v2_class_students:cls-b"] = [makeStudent("stu-b1", "Kojo Antwi", "JHS 1B")];
      memoryDb["ges_v2_class_settings:cls-b"] = structuredClone(classBSettings);

      const wrapper = ({ children }: { children: ReactNode }) => (
        <SchoolProvider>
          <DataGate>{children}</DataGate>
        </SchoolProvider>
      );

      const { result } = renderHook(
        () => ({
          workspace: useSchoolWorkspace(),
          actions: useSchoolActions(),
          settings: useSchoolSettings(),
        }),
        { wrapper },
      );

      await waitFor(() => expect(result.current.workspace.workspaceIndex.classes.length).toBe(2));

      act(() => {
        result.current.actions.setSettings((prev) => ({ ...prev, level: "PRIMARY" }));
      });

      expect(result.current.workspace.workspaceIndex.levelGroups[0].classIds).toEqual(["cls-b"]);

      let switched = false;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(600);
        switched = Boolean(await result.current.actions.switchClass?.("cls-b"));
      });
      expect(switched).toBe(true);
    });

    it("aborts clearAllDemoData without wiping real students when an inactive class fails to load", async () => {
      const demoClsStudents = createDemoStudents(classBSettings, { streamIndex: 1 });
      memoryDb.ges_v2_workspace_index = {
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [
          makeMeta(DEFAULT_CLASS_ID, "JHS 1A", "JHS", { isDemo: true, studentCount: 1 }),
          makeMeta("cls-b", "JHS 1B", "JHS", { isDemo: false, studentCount: 10 }),
        ],
        levelGroups: [],
        updatedAt: "2026-01-15T10:00:00.000Z",
      } satisfies WorkspaceIndex;
      memoryDb.ges_v1_students = [
        { ...demoClsStudents[0], id: `${DEMO_STUDENT_PREFIX}a1` },
      ];
      memoryDb["ges_v2_class_students:cls-b"] = [makeStudent("real-b1", "Real Student", "JHS 1B")];
      memoryDb["ges_v2_class_settings:cls-b"] = structuredClone(classBSettings);

      const baseImpl = storage.loadFromStorageResult.getMockImplementation()!;
      storage.loadFromStorageResult.mockImplementation(async (key: string) => {
        if (key === "ges_v2_class_students:cls-b") {
          return { status: "error" };
        }
        return baseImpl(key);
      });

      const wrapper = ({ children }: { children: ReactNode }) => (
        <SchoolProvider>
          <DataGate>{children}</DataGate>
        </SchoolProvider>
      );

      const { result } = renderHook(() => useSchoolActions(), { wrapper });
      await waitFor(() => expect(result.current.clearAllDemoData).toBeDefined());

      let res: { ok: boolean; removedStudentsCount: number; removedClassesCount: number } | undefined;
      await act(async () => {
        res = await result.current.clearAllDemoData?.();
      });

      expect(res).toEqual({ ok: false, removedStudentsCount: 0, removedClassesCount: 0 });
      expect((memoryDb["ges_v2_class_students:cls-b"] as StudentRecord[]).length).toBe(1);
    });

    it("restores non-default active class during DataGate recoveryOnly without clobbering default class", async () => {
      memoryDb.ges_v2_workspace_index = {
        version: 2,
        activeClassId: "cls-b",
        classes: [
          makeMeta(DEFAULT_CLASS_ID, "JHS 1A", "JHS", { studentCount: 1 }),
          makeMeta("cls-b", "JHS 1B", "JHS", { studentCount: 1 }),
        ],
        levelGroups: [],
        updatedAt: "2026-01-15T10:00:00.000Z",
      } satisfies WorkspaceIndex;
      memoryDb["ges_v2_class_students:cls-b"] = "corrupted-not-an-array";
      memoryDb["ges_v2_class_settings:cls-b"] = structuredClone(classBSettings);

      const view = render(
        <SchoolProvider>
          <DataGate>
            <div>Loaded</div>
          </DataGate>
        </SchoolProvider>,
      );

      expect(await screen.findByText("Saved data could not be loaded")).toBeInTheDocument();

      const payload = createBackupPayload(
        [makeStudent("stu-b-restored", "Recovered Pupil", "JHS 1B")],
        classBSettings,
        "cls-b",
      );
      const file = new File([JSON.stringify(payload)], "recover_cls_b.repota", {
        type: "application/json",
      });

      const fileInput = await waitFor(() => {
        const el = view.container.querySelector('input[type="file"]');
        expect(el).not.toBeNull();
        return el!;
      });

      fireEvent.change(fileInput, { target: { files: [file] } });
      fireEvent.click(await screen.findByRole("button", { name: "Yes, Load File" }));

      await waitFor(() =>
        expect((memoryDb["ges_v2_class_students:cls-b"] as StudentRecord[])[0]?.name).toBe(
          "Recovered Pupil",
        ),
      );
      expect((memoryDb.ges_v1_students as StudentRecord[])[0]?.name).toBe("Ama Asante");
    });

    it("recovers from 'Pinned Class Not Found' via 'View Active Class' and shows pinned banner + hides Style on sibling /print", async () => {
      vi.useRealTimers();
      memoryDb.ges_v2_workspace_index = {
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [
          makeMeta(DEFAULT_CLASS_ID, "JHS 1A", "JHS", { studentCount: 1 }),
          makeMeta("cls-b", "JHS 1B", "JHS", { studentCount: 1 }),
        ],
        levelGroups: [],
        updatedAt: "2026-01-15T10:00:00.000Z",
      } satisfies WorkspaceIndex;
      memoryDb["ges_v2_class_students:cls-b"] = [makeStudent("stu-b1", "Kojo Antwi", "JHS 1B")];
      memoryDb["ges_v2_class_settings:cls-b"] = structuredClone(classBSettings);

      const missingHistory = createMemoryHistory({
        initialEntries: ["/print?classId=cls-deleted"],
      });
      const missingRouter = createAppRouter(missingHistory);

      const missingView = render(
        <SchoolProvider>
          <RouterProvider router={missingRouter} />
        </SchoolProvider>,
      );

      expect(await screen.findByText("Pinned Class Not Found")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("link", { name: "View Active Class" }));
      expect(await screen.findByText("Ama Asante")).toBeInTheDocument();
      missingView.unmount();

      const siblingHistory = createMemoryHistory({
        initialEntries: ["/print?classId=cls-b"],
      });
      const siblingRouter = createAppRouter(siblingHistory);
      render(
        <SchoolProvider>
          <RouterProvider router={siblingRouter} />
        </SchoolProvider>,
      );

      expect(await screen.findByText("Kojo Antwi")).toBeInTheDocument();
      expect(screen.getByText(/Previewing pinned class/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Switch to this class" })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Customize report style" })).not.toBeInTheDocument();
    });

    it("rejects concurrent workspace mutations while a switchClass operation is in flight", async () => {
      memoryDb.ges_v2_workspace_index = {
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [
          makeMeta(DEFAULT_CLASS_ID, "JHS 1A", "JHS", { studentCount: 1 }),
          makeMeta("cls-b", "JHS 1B", "JHS", { studentCount: 1 }),
        ],
        levelGroups: [],
        updatedAt: "2026-01-15T10:00:00.000Z",
      } satisfies WorkspaceIndex;
      memoryDb["ges_v2_class_students:cls-b"] = [makeStudent("stu-b1", "Kojo Antwi", "JHS 1B")];
      memoryDb["ges_v2_class_settings:cls-b"] = structuredClone(classBSettings);

      let resolveDeferredLoad!: (val: { status: "found"; value: unknown }) => void;
      const baseImpl = storage.loadFromStorageResult.getMockImplementation()!;
      storage.loadFromStorageResult.mockImplementation((key: string) => {
        if (key === "ges_v2_class_students:cls-b") {
          return new Promise((resolve) => {
            resolveDeferredLoad = resolve;
          });
        }
        return baseImpl(key);
      });

      const wrapper = ({ children }: { children: ReactNode }) => (
        <SchoolProvider>
          <DataGate>{children}</DataGate>
        </SchoolProvider>
      );

      const { result } = renderHook(() => useSchoolActions(), { wrapper });
      await waitFor(() => expect(result.current.switchClass).toBeDefined());

      let switchPromise!: Promise<boolean> | undefined;
      act(() => {
        switchPromise = result.current.switchClass?.("cls-b");
      });

      let renameOk = true;
      await act(async () => {
        renameOk = Boolean(await result.current.renameClass?.(DEFAULT_CLASS_ID, "Blocked Rename"));
      });
      expect(renameOk).toBe(false);

      await act(async () => {
        resolveDeferredLoad({ status: "found", value: memoryDb["ges_v2_class_students:cls-b"] });
        await switchPromise;
      });
    });

    it("renders ClassSwitcher dropdown and ApplyToOtherClassesCard modal interactions", async () => {
      memoryDb.ges_v2_workspace_index = {
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [
          makeMeta(DEFAULT_CLASS_ID, "JHS 1A", "JHS", { studentCount: 1 }),
          makeMeta("cls-b", "JHS 1B", "JHS", { studentCount: 1 }),
        ],
        levelGroups: [],
        updatedAt: "2026-01-15T10:00:00.000Z",
      } satisfies WorkspaceIndex;
      memoryDb["ges_v2_class_students:cls-b"] = [makeStudent("stu-b1", "Kojo Antwi", "JHS 1B")];
      memoryDb["ges_v2_class_settings:cls-b"] = structuredClone(classBSettings);

      render(
        <SchoolProvider>
          <DataGate>
            <SettingsFormProvider>
              <ClassSwitcher variant="sidebar" />
              <ApplyToOtherClassesCard scope="school_details" />
            </SettingsFormProvider>
          </DataGate>
        </SchoolProvider>,
      );

      const trigger = await screen.findByRole("button", {
        name: /Switch class, current class JHS 1A/i,
      });
      fireEvent.click(trigger);
      expect(screen.getByRole("listbox", { name: "Workspace classes" })).toBeInTheDocument();

      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("listbox", { name: "Workspace classes" })).not.toBeInTheDocument();

      fireEvent.click(
        screen.getByRole("button", { name: /Apply school details to other classes/i }),
      );
      expect(await screen.findByText("Apply School Details to Classes")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Apply to 1 class" }));

      await waitFor(() => {
        const nextB = memoryDb["ges_v2_class_settings:cls-b"] as SchoolSettings;
        expect(nextB.schoolName).toBe("Accra Ridge School");
        expect(nextB.teacherSignature).toBe("data:image/png;base64,SIG_B");
      });
    });
  });
});
