import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FACTORY_SETTINGS } from "../constants/defaultSettings";
import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";
import type { SchoolSettings, StudentRecord, WorkspaceIndex } from "../types";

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

const csvDownloadMock = vi.hoisted(() => ({
  downloadCsvFile: vi.fn(),
}));

const dbStore = vi.hoisted(() => new Map<string, unknown>());

const storageMock = vi.hoisted(() => ({
  initStorage: vi.fn(),
  loadFromStorageResult: vi.fn(),
  loadClassesDataReadOnly: vi.fn(),
  saveToStorage: vi.fn(),
  saveEntriesToStorage: vi.fn(),
  deleteFromStorage: vi.fn(),
  deleteClassStorage: vi.fn(),
  deleteAllWorkspaceEntries: vi.fn(),
  migrateFromLocalStorage: vi.fn(),
  createBackupHeartbeat: vi.fn(),
}));

vi.mock("../hooks/useToast", () => ({
  useToast: () => toastMock,
}));

vi.mock("posthog-js", () => ({
  default: { capture: vi.fn() },
}));

vi.mock("../utils/csv/tabularParser", async () => {
  const actual = await vi.importActual<typeof import("../utils/csv/tabularParser")>(
    "../utils/csv/tabularParser",
  );
  return {
    ...actual,
    downloadCsvFile: csvDownloadMock.downloadCsvFile,
  };
});

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  BarChart: () => <div data-testid="recharts-bar" />,
  Bar: () => null,
  Line: () => null,
  PieChart: () => <div data-testid="recharts-pie" />,
  Pie: () => null,
  Cell: () => null,
  RadarChart: () => <div data-testid="recharts-radar" />,
  Radar: () => null,
  PolarGrid: () => null,
  PolarAngleAxis: () => null,
  PolarRadiusAxis: () => null,
  ComposedChart: () => <div data-testid="recharts-composed" />,
  LineChart: () => <div data-testid="recharts-line" />,
  Line: () => null,
  AreaChart: () => <div data-testid="recharts-area" />,
  Area: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
  LabelList: () => null,
  ReferenceLine: () => null,
}));

vi.mock("../utils/idbStorage", () => ({
  IDB_KEYS: {
    STUDENTS: "ges_v1_students",
    SETTINGS: "ges_v1_settings",
    WORKSPACE_INDEX: "ges_v2_workspace_index",
  },
  getStorageType: vi.fn(() => "indexeddb"),
  subscribeToStorageSync: vi.fn(() => () => {}),
  flushStorageWriteQueue: vi.fn().mockResolvedValue(undefined),
  ...storageMock,
}));

vi.mock("../utils/dataProtection", () => ({
  createBackupHeartbeat: storageMock.createBackupHeartbeat,
  requestPersistentStorage: vi.fn(),
  detectDataLoss: vi.fn(() => false),
  recordBackup: vi.fn(),
  getTimeSinceBackup: vi.fn(() => null),
}));

import { DataGate } from "../components/DataGate";
import { LevelGroupModal } from "../components/workspace/LevelGroupModal";
import { SchoolProvider } from "../context/SchoolContext";
import { createAppRouter } from "../router";
import {
  clearPendingCombinedBroadsheet,
  getPendingCombinedBroadsheet,
} from "../utils/broadsheetSession";
import { DEMO_STUDENT_PREFIX } from "../utils/demoData";

function studentsKey(classId: string): string {
  return classId === DEFAULT_CLASS_ID ? "ges_v1_students" : `ges_v2_class_students:${classId}`;
}

function settingsKey(classId: string): string {
  return classId === DEFAULT_CLASS_ID ? "ges_v1_settings" : `ges_v2_class_settings:${classId}`;
}

function makeJhsSettings(className: string, overrides: Partial<SchoolSettings> = {}): SchoolSettings {
  return {
    ...DEFAULT_FACTORY_SETTINGS,
    schoolName: "Accra Ridge JHS",
    className,
    level: "JHS",
    academicYear: "2025/2026",
    term: "First Term",
    examType: "TERMLY",
    classScoreMax: 50,
    examScoreMax: 50,
    defaultSubjects: [
      "English Language",
      "Mathematics",
      "Science",
      "Social Studies",
      "RME",
      "Computing",
    ],
    ...overrides,
  };
}

function makeStudent(
  id: string,
  name: string,
  className: string,
  gender: "Male" | "Female",
  totalPerSubject: number,
  overrides: Partial<StudentRecord> = {},
): StudentRecord {
  const cls = Math.round(totalPerSubject * 0.5);
  const exm = totalPerSubject - cls;
  const subjects = [
    "English Language",
    "Mathematics",
    "Science",
    "Social Studies",
    "RME",
    "Computing",
  ];
  return {
    id,
    name,
    className,
    gender,
    subjects: subjects.map((subName, idx) => ({
      id: `${id}-sub-${idx}`,
      name: subName,
      classScore: cls,
      examScore: exm,
    })),
    ...overrides,
  };
}

function seedStorage(entries: Record<string, unknown>) {
  dbStore.clear();
  for (const [k, v] of Object.entries(entries)) {
    dbStore.set(k, v);
  }
}

describe("Batch 3A — LevelGroup Management, Multi-Class Demo & Combined Analytics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbStore.clear();
    clearPendingCombinedBroadsheet();
    localStorage.clear();
    localStorage.setItem("repota_welcome_tour_v2", "true");
    sessionStorage.clear();

    storageMock.initStorage.mockResolvedValue(undefined);
    storageMock.migrateFromLocalStorage.mockResolvedValue({ success: true });
    storageMock.loadFromStorageResult.mockImplementation(async (key: string) => {
      if (!dbStore.has(key)) return { status: "empty" };
      return { status: "found", value: structuredClone(dbStore.get(key)) };
    });
    storageMock.loadClassesDataReadOnly.mockImplementation(async (classIds: string[]) =>
      classIds.map((classId) => {
        const stu = dbStore.get(studentsKey(classId));
        const cfg = dbStore.get(settingsKey(classId));
        return {
          classId,
          students:
            stu === undefined
              ? { status: "empty" as const }
              : { status: "found" as const, value: structuredClone(stu) },
          settings:
            cfg === undefined
              ? { status: "empty" as const }
              : { status: "found" as const, value: structuredClone(cfg) },
        };
      }),
    );
    storageMock.saveToStorage.mockImplementation(async (key: string, value: unknown) => {
      dbStore.set(key, structuredClone(value));
      return true;
    });
    storageMock.saveEntriesToStorage.mockImplementation(
      async (entries: Array<{ key: string; value: unknown }>) => {
        for (const entry of entries) {
          dbStore.set(entry.key, structuredClone(entry.value));
        }
        return true;
      },
    );
    storageMock.deleteFromStorage.mockImplementation(async (key: string) => {
      dbStore.delete(key);
      return true;
    });
    storageMock.deleteClassStorage.mockImplementation(async (classId: string) => {
      dbStore.delete(studentsKey(classId));
      dbStore.delete(settingsKey(classId));
      return true;
    });
    storageMock.deleteAllWorkspaceEntries.mockImplementation(async () => {
      for (const key of Array.from(dbStore.keys())) {
        if (
          key === "ges_v2_workspace_index" ||
          key.startsWith("ges_v2_class_students:") ||
          key.startsWith("ges_v2_class_settings:")
        ) {
          dbStore.delete(key);
        }
      }
      return true;
    });
  });

  it("creates via smart suggestion, enforces mixed-level block & term warning confirmation, edits, and deletes a LevelGroup in LevelGroupModal", async () => {
    const now = "2026-01-10T00:00:00.000Z";
    const index: WorkspaceIndex = {
      version: 2,
      activeClassId: DEFAULT_CLASS_ID,
      classes: [
        {
          id: DEFAULT_CLASS_ID,
          name: "JHS 1A",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 1,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "cls-b",
          name: "BS 7B",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 1,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "cls-term2",
          name: "JHS 1C",
          level: "JHS",
          academicYear: "2025/2026",
          term: "Second Term",
          examType: "TERMLY",
          studentCount: 1,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "cls-pri",
          name: "Primary 5A",
          level: "PRIMARY",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 1,
          createdAt: now,
          updatedAt: now,
        },
      ],
      levelGroups: [],
      updatedAt: now,
    };

    seedStorage({
      ges_v2_workspace_index: index,
      ges_v1_students: [makeStudent("s1", "Ama Mensah", "JHS 1A", "Female", 84)],
      ges_v1_settings: makeJhsSettings("JHS 1A"),
      "ges_v2_class_students:cls-b": [makeStudent("s2", "Kojo Antwi", "BS 7B", "Male", 78)],
      "ges_v2_class_settings:cls-b": makeJhsSettings("BS 7B"),
      "ges_v2_class_students:cls-term2": [makeStudent("s3", "Esi Quansah", "JHS 1C", "Female", 74)],
      "ges_v2_class_settings:cls-term2": makeJhsSettings("JHS 1C", { term: "Second Term" }),
      "ges_v2_class_students:cls-pri": [makeStudent("s4", "Yaw Boateng", "Primary 5A", "Male", 70)],
      "ges_v2_class_settings:cls-pri": makeJhsSettings("Primary 5A", { level: "PRIMARY" }),
    });

    render(
      <SchoolProvider>
        <DataGate>
          <LevelGroupModal isOpen={true} onClose={vi.fn()} />
        </DataGate>
      </SchoolProvider>,
    );

    // Smart suggestion combines JHS 1A + BS 7B + JHS 1C under "Basic 7"
    expect(await screen.findByText("Suggested Parallel Stream Groups")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Review & Create/i }));

    const nameInput = await screen.findByLabelText("Level Group Name");
    expect(nameInput).toHaveValue("Basic 7");

    // Initially has JHS 1C (Second Term) checked -> warning requires explicit "Proceed anyway"
    const saveBtn = screen.getByRole("button", { name: /Save Level Group/i });
    expect(saveBtn).toBeDisabled();
    expect(screen.getByText(/different academic terms\/semesters/i)).toBeInTheDocument();

    // Selecting Primary 5A triggers hard block and disables Save even if confirmation checked
    const priCheckbox = screen.getByRole("checkbox", { name: /Primary 5A/i });
    fireEvent.click(priCheckbox);
    expect(
      screen.getByText(/Cannot group classes from different school levels/i),
    ).toBeInTheDocument();
    expect(saveBtn).toBeDisabled();

    // Uncheck Primary 5A and confirm the term mismatch checkbox -> Save succeeds
    fireEvent.click(priCheckbox);
    const proceedCheckbox = screen.getByRole("checkbox", {
      name: /Proceed anyway — I understand these streams have differences/i,
    });
    fireEvent.click(proceedCheckbox);
    expect(saveBtn).toBeEnabled();

    fireEvent.change(nameInput, { target: { value: "JHS 1 Combined" } });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      const savedIdx = dbStore.get("ges_v2_workspace_index") as WorkspaceIndex;
      expect(savedIdx.levelGroups).toHaveLength(1);
      expect(savedIdx.levelGroups[0].name).toBe("JHS 1 Combined");
      expect(savedIdx.levelGroups[0].classIds).toEqual([DEFAULT_CLASS_ID, "cls-b", "cls-term2"]);
    });

    // Edit group name from list view
    fireEvent.click(await screen.findByRole("button", { name: /Edit JHS 1 Combined/i }));
    fireEvent.change(screen.getByLabelText("Level Group Name"), {
      target: { value: "JHS 1 Gold" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /Proceed anyway — I understand these streams have differences/i,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Save Level Group/i }));

    await waitFor(() => {
      const savedIdx = dbStore.get("ges_v2_workspace_index") as WorkspaceIndex;
      expect(savedIdx.levelGroups[0].name).toBe("JHS 1 Gold");
    });

    // Delete the LevelGroup without removing any classes
    fireEvent.click(await screen.findByRole("button", { name: /Delete JHS 1 Gold/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm Delete/i }));

    await waitFor(() => {
      const savedIdx = dbStore.get("ges_v2_workspace_index") as WorkspaceIndex;
      expect(savedIdx.levelGroups).toHaveLength(0);
      expect(savedIdx.classes).toHaveLength(4);
    });
  });

  it("loads Multi-Class Demo (JHS 1A-C + JHS 1 LevelGroup), switches Analytics scope with Stream Comparison, and clears all demo data cleanly", async () => {
    // Seed empty default workspace first
    seedStorage({});

    const router = createAppRouter(createMemoryHistory({ initialEntries: ["/"] }));
    render(
      <SchoolProvider>
        <RouterProvider router={router} />
      </SchoolProvider>,
    );

    const multiDemoBtn = await screen.findByRole("button", {
      name: /Try Multi-Class Demo JHS 1A to 1C/i,
    });
    fireEvent.click(multiDemoBtn);

    await waitFor(() => {
      const savedIdx = dbStore.get("ges_v2_workspace_index") as WorkspaceIndex;
      expect(savedIdx).toBeDefined();
      expect(savedIdx.classes.map((c) => c.name)).toEqual(["JHS 1A", "JHS 1B", "JHS 1C"]);
      expect(savedIdx.classes.every((c) => c.isDemo)).toBe(true);
      expect(savedIdx.levelGroups).toHaveLength(1);
      expect(savedIdx.levelGroups[0].name).toBe("JHS 1");
      expect(savedIdx.levelGroups[0].classIds).toHaveLength(3);
    });

    // Dashboard shows Level Group pill and one-click combined actions
    expect(await screen.findByRole("button", { name: /JHS 1 · 3 streams/i })).toBeInTheDocument();
    const exportCombinedBtn = screen.getByRole("button", { name: /Export Combined CSV/i });
    fireEvent.click(exportCombinedBtn);
    await waitFor(() => {
      expect(csvDownloadMock.downloadCsvFile).toHaveBeenCalledTimes(1);
    });

    // Navigate to Analytics and test Scope Switcher
    await act(async () => {
      await router.navigate({ to: "/analytics" });
    });

    const levelScopeBtn = await screen.findByRole(
      "button",
      {
        name: /Level Group: All JHS 1 \(A, B, C\)/i,
      },
      { timeout: 10_000 },
    );
    fireEvent.click(levelScopeBtn);

    // Wait for Stream Comparison view to render pooled stats for all 30 demo students
    expect(await screen.findByText("Stream-vs-Stream Breakdown")).toBeInTheDocument();
    expect(
      screen.getByText(/Level insights for JHS 1 • 30 students across 3 streams/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/^30 students across 3 streams$/i)).toBeInTheDocument();
    expect(screen.getByText("Subject Comparison Table")).toBeInTheDocument();
    expect(screen.getByText("Overall Top 10")).toBeInTheDocument();
    // Photo-free read-only loader used for sibling streams
    expect(storageMock.loadClassesDataReadOnly).toHaveBeenCalled();

    // Aggregate-first ranking toggle works for JHS
    const aggToggle = screen.getByLabelText(/Rank by Aggregate \(lowest first\)/i);
    fireEvent.click(aggToggle);
    expect(screen.getByText("Ranked by Aggregate")).toBeInTheDocument();

    // Switch back to Dashboard and clear all demo data in one click
    await act(async () => {
      await router.navigate({ to: "/" });
    });
    fireEvent.click(await screen.findByRole("button", { name: /Clear all demo data/i }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /Clear All Demo Data/i }));

    await waitFor(() => {
      const savedIdx = dbStore.get("ges_v2_workspace_index") as WorkspaceIndex;
      expect(savedIdx.classes).toHaveLength(1);
      expect(savedIdx.levelGroups).toHaveLength(0);
      expect(dbStore.get(studentsKey(savedIdx.activeClassId))).toEqual([]);
    });
  }, 30_000);

  it("auto-excludes demo- students in Analytics Level scope when mixed with real students and wires ClassSwitcher combined broadsheet", async () => {
    const now = "2026-01-10T00:00:00.000Z";
    const index: WorkspaceIndex = {
      version: 2,
      activeClassId: DEFAULT_CLASS_ID,
      classes: [
        {
          id: DEFAULT_CLASS_ID,
          name: "JHS 1A",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 2,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "cls-demo-b",
          name: "JHS 1B",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 1,
          isDemo: true,
          createdAt: now,
          updatedAt: now,
        },
      ],
      levelGroups: [
        {
          id: "grp-jhs1",
          name: "JHS 1",
          level: "JHS",
          classIds: [DEFAULT_CLASS_ID, "cls-demo-b"],
          createdAt: now,
          updatedAt: now,
        },
      ],
      updatedAt: now,
    };

    seedStorage({
      ges_v2_workspace_index: index,
      ges_v1_students: [
        makeStudent("real-1", "Abena Boateng", "JHS 1A", "Female", 86),
        makeStudent(`${DEMO_STUDENT_PREFIX}inline`, "Demo Inline", "JHS 1A", "Male", 99),
      ],
      ges_v1_settings: makeJhsSettings("JHS 1A"),
      "ges_v2_class_students:cls-demo-b": [
        makeStudent(`${DEMO_STUDENT_PREFIX}sib`, "Demo Sibling", "JHS 1B", "Male", 96),
      ],
      "ges_v2_class_settings:cls-demo-b": makeJhsSettings("JHS 1B"),
    });

    const router = createAppRouter(createMemoryHistory({ initialEntries: ["/analytics"] }));
    render(
      <SchoolProvider>
        <RouterProvider router={router} />
      </SchoolProvider>,
    );

    const levelScopeBtn = await screen.findByRole("button", {
      name: /Level Group: All JHS 1/i,
    });
    fireEvent.click(levelScopeBtn);

    expect(await screen.findByText(/Excluded/i)).toBeInTheDocument();
    expect(screen.getByText(/1 students across 2 streams/i)).toBeInTheDocument();
    expect(screen.getByText("Abena Boateng")).toBeInTheDocument();
    expect(screen.queryByText("Demo Inline")).not.toBeInTheDocument();
    expect(screen.queryByText("Demo Sibling")).not.toBeInTheDocument();
  });

  it("prepares combined broadsheet session with returnTo='/' when triggered from ClassSwitcher", async () => {
    const now = "2026-01-10T00:00:00.000Z";
    const index: WorkspaceIndex = {
      version: 2,
      activeClassId: DEFAULT_CLASS_ID,
      classes: [
        {
          id: DEFAULT_CLASS_ID,
          name: "JHS 1A",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 1,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "cls-b",
          name: "JHS 1B",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 1,
          createdAt: now,
          updatedAt: now,
        },
      ],
      levelGroups: [
        {
          id: "grp-jhs1",
          name: "JHS 1",
          level: "JHS",
          classIds: [DEFAULT_CLASS_ID, "cls-b"],
          createdAt: now,
          updatedAt: now,
        },
      ],
      updatedAt: now,
    };

    seedStorage({
      ges_v2_workspace_index: index,
      ges_v1_students: [makeStudent("real-1", "Abena Boateng", "JHS 1A", "Female", 86)],
      ges_v1_settings: makeJhsSettings("JHS 1A"),
      "ges_v2_class_students:cls-b": [makeStudent("real-2", "Kojo Antwi", "JHS 1B", "Male", 78)],
      "ges_v2_class_settings:cls-b": makeJhsSettings("JHS 1B"),
    });

    const router = createAppRouter(createMemoryHistory({ initialEntries: ["/"] }));
    render(
      <SchoolProvider>
        <RouterProvider router={router} />
      </SchoolProvider>,
    );

    // Clicking "Level Groups" in ClassSwitcher opens the list view (not locked into edit mode)
    const switcherBtns = await screen.findAllByRole("button", {
      name: /Switch class, current class JHS 1A/i,
    });
    fireEvent.click(switcherBtns[0]);
    const levelGroupsMenuBtn = within(await screen.findByTestId("class-switcher-menu")).getByRole(
      "button",
      { name: /^Level Groups$/i },
    );
    fireEvent.click(levelGroupsMenuBtn);
    expect(await screen.findByRole("heading", { name: "Level Groups" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Create Level Group/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close modal" }));

    // Class list listbox only contains class options (not non-option action buttons)
    fireEvent.click(switcherBtns[0]);
    const menu = await screen.findByTestId("class-switcher-menu");
    const listbox = within(menu).getByRole("listbox", { name: /Workspace classes/i });
    expect(within(listbox).getAllByRole("option")).toHaveLength(2);

    const printCombinedBtn = within(menu).getByRole("button", {
      name: /Print Combined Broadsheet/i,
    });
    fireEvent.click(printCombinedBtn);

    await waitFor(() => {
      const payload = getPendingCombinedBroadsheet();
      expect(payload).not.toBeNull();
      expect(payload?.groupLabel).toBe("JHS 1");
      expect(payload?.returnTo).toBe("/");
      expect(payload?.result.rankedStudents).toHaveLength(2);
    });
  });

  it("shows empty-class LevelGroup switch card on Analytics when active class has 0 students and keeps Back button in initialGroupId modal", async () => {
    const now = "2026-01-10T00:00:00.000Z";
    const index: WorkspaceIndex = {
      version: 2,
      activeClassId: DEFAULT_CLASS_ID,
      classes: [
        {
          id: DEFAULT_CLASS_ID,
          name: "JHS 1C",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 0,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "cls-a",
          name: "JHS 1A",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 1,
          createdAt: now,
          updatedAt: now,
        },
      ],
      levelGroups: [
        {
          id: "grp-jhs1",
          name: "JHS 1",
          level: "JHS",
          classIds: [DEFAULT_CLASS_ID, "cls-a"],
          createdAt: now,
          updatedAt: now,
        },
      ],
      updatedAt: now,
    };

    seedStorage({
      ges_v2_workspace_index: index,
      ges_v1_students: [],
      ges_v1_settings: makeJhsSettings("JHS 1C"),
      "ges_v2_class_students:cls-a": [makeStudent("real-1", "Abena Boateng", "JHS 1A", "Female", 86)],
      "ges_v2_class_settings:cls-a": makeJhsSettings("JHS 1A"),
    });

    const router = createAppRouter(createMemoryHistory({ initialEntries: ["/analytics"] }));
    render(
      <SchoolProvider>
        <RouterProvider router={router} />
      </SchoolProvider>,
    );

    expect(await screen.findByText(/No Students in JHS 1C Yet/i)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Switch to Level Group: All JHS 1 \(C, A\)/i }),
    );
    expect(await screen.findByText("Stream-vs-Stream Breakdown")).toBeInTheDocument();
    expect(screen.getByText(/Level insights for JHS 1 • 1 student across 2 streams/i)).toBeInTheDocument();

    // Manage Group opens edit mode with Back button available to reach the list view
    fireEvent.click(screen.getByRole("button", { name: "Manage Group" }));
    expect(await screen.findByRole("heading", { name: "Edit Level Group" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to level groups" }));
    expect(await screen.findByRole("heading", { name: "Level Groups" })).toBeInTheDocument();
  });

  it("hides empty 0% Analytics sub-tabs and disables Export PDF while Level Scope is blocked by unconfirmed warnings", async () => {
    const now = "2026-01-10T00:00:00.000Z";
    const index: WorkspaceIndex = {
      version: 2,
      activeClassId: DEFAULT_CLASS_ID,
      classes: [
        {
          id: DEFAULT_CLASS_ID,
          name: "JHS 1A",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 1,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "cls-b",
          name: "JHS 1B",
          level: "JHS",
          academicYear: "2025/2026",
          term: "Second Term",
          examType: "TERMLY",
          studentCount: 1,
          createdAt: now,
          updatedAt: now,
        },
      ],
      levelGroups: [
        {
          id: "grp-jhs1",
          name: "JHS 1",
          level: "JHS",
          classIds: [DEFAULT_CLASS_ID, "cls-b"],
          createdAt: now,
          updatedAt: now,
        },
      ],
      updatedAt: now,
    };

    seedStorage({
      ges_v2_workspace_index: index,
      ges_v1_students: [makeStudent("real-1", "Abena Boateng", "JHS 1A", "Female", 86)],
      ges_v1_settings: makeJhsSettings("JHS 1A"),
      "ges_v2_class_students:cls-b": [makeStudent("real-2", "Kojo Antwi", "JHS 1B", "Male", 78)],
      "ges_v2_class_settings:cls-b": {
        ...makeJhsSettings("JHS 1B"),
        term: "Second Term",
      },
    });

    const router = createAppRouter(createMemoryHistory({ initialEntries: ["/analytics"] }));
    render(
      <SchoolProvider>
        <RouterProvider router={router} />
      </SchoolProvider>,
    );

    const levelScopeBtn = await screen.findByRole("button", {
      name: /Level Group: All JHS 1/i,
    });
    fireEvent.click(levelScopeBtn);

    const proceedCheckbox = await screen.findByLabelText(/Proceed anyway/i);
    const pdfBtn = screen.getByRole("button", { name: /Export PDF/i });
    expect(pdfBtn).toBeDisabled();

    // Switching to Overview while unconfirmed must NOT render 0% empty overview charts or FilterPanel
    fireEvent.click(screen.getByRole("tab", { name: /^Overview$/i }));
    expect(screen.queryByText(/^Class Average$/i)).not.toBeInTheDocument();
    expect(pdfBtn).toBeDisabled();

    // Confirm warnings -> Overview populates and Export PDF unlocks
    fireEvent.click(proceedCheckbox);
    expect(await screen.findByText(/^Class Average$/i)).toBeInTheDocument();
    expect(pdfBtn).toBeEnabled();
  });

  it("clearAllDemoData preserves a LevelGroup when 2+ demo classes were converted with real students", async () => {
    const now = "2026-01-10T00:00:00.000Z";
    const index: WorkspaceIndex = {
      version: 2,
      activeClassId: DEFAULT_CLASS_ID,
      classes: [
        {
          id: DEFAULT_CLASS_ID,
          name: "JHS 1A",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 2,
          isDemo: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "cls-b",
          name: "JHS 1B",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 1,
          isDemo: true,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "cls-c",
          name: "JHS 1C",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 1,
          isDemo: true,
          createdAt: now,
          updatedAt: now,
        },
      ],
      levelGroups: [
        {
          id: "grp-jhs1",
          name: "JHS 1",
          level: "JHS",
          classIds: [DEFAULT_CLASS_ID, "cls-b", "cls-c"],
          createdAt: now,
          updatedAt: now,
        },
      ],
      updatedAt: now,
    };

    seedStorage({
      ges_v2_workspace_index: index,
      ges_v1_students: [
        makeStudent("real-1", "Abena Boateng", "JHS 1A", "Female", 86),
        makeStudent(`${DEMO_STUDENT_PREFIX}1a`, "Demo One", "JHS 1A", "Male", 70),
      ],
      ges_v1_settings: makeJhsSettings("JHS 1A"),
      "ges_v2_class_students:cls-b": [
        makeStudent("real-2", "Kojo Antwi", "JHS 1B", "Male", 78),
      ],
      "ges_v2_class_settings:cls-b": makeJhsSettings("JHS 1B"),
      "ges_v2_class_students:cls-c": [
        makeStudent(`${DEMO_STUDENT_PREFIX}1c`, "Demo Only", "JHS 1C", "Female", 75),
      ],
      "ges_v2_class_settings:cls-c": makeJhsSettings("JHS 1C"),
    });

    const router = createAppRouter(createMemoryHistory({ initialEntries: ["/"] }));
    render(
      <SchoolProvider>
        <RouterProvider router={router} />
      </SchoolProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Clear all demo data/i }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /Clear All Demo Data/i }));

    await waitFor(() => {
      const savedIdx = dbStore.get("ges_v2_workspace_index") as WorkspaceIndex;
      expect(savedIdx.classes.map((c) => c.id)).toEqual([DEFAULT_CLASS_ID, "cls-b"]);
      expect(savedIdx.levelGroups).toHaveLength(1);
      expect(savedIdx.levelGroups[0].classIds).toEqual([DEFAULT_CLASS_ID, "cls-b"]);
    });
  });
});
