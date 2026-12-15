import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../constants/defaultSettings";
import { DEFAULT_SUBJECTS } from "../constants/defaultSubjects";
import { DataBackup } from "../components/DataBackup";
import { DataGate } from "../components/DataGate";
import { SecurityBackupSection } from "../components/settings/SecurityBackupSection";
import { TermHistoryPanel } from "../components/settings/TermHistoryPanel";
import { SchoolProvider } from "../context/SchoolContext";
import { SchoolContext, type SchoolContextType } from "../context/SchoolContextDefinition";
import { SettingsFormProvider } from "../context/SettingsFormContext";
import { useSchoolActions, useSchoolLifecycle } from "../hooks/useSchoolData";
import { Analytics } from "../pages/Analytics";
import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";
import type {
  ProcessedStudent,
  SchoolSettings,
  StudentRecord,
  TermSnapshotMeta,
  WorkspaceIndex,
} from "../types";
import { createBackupPayload } from "../utils/backupValidation";
import { encryptAppSealedBackup, encryptBackupFile } from "../utils/fileEncryption";
import { processStudent } from "../utils/gradeCalculator";
import { hasUnsavedChanges, setUnsavedChanges } from "../utils/preloadErrorHandler";
import { buildTermSnapshot, loadTermSnapshotIndex } from "../utils/termSnapshots";

const memoryDb = vi.hoisted(() => new Map<string, unknown>());
const toastMock = vi.hoisted(() => ({
  showToast: vi.fn(),
  dismissToast: vi.fn(),
}));
const captureEventMock = vi.hoisted(() => vi.fn());

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("../hooks/useToast", () => ({
  useToast: () => toastMock,
}));

vi.mock("../utils/analytics", async () => {
  const actual = await vi.importActual<typeof import("../utils/analytics")>("../utils/analytics");
  return {
    ...actual,
    captureEvent: captureEventMock,
  };
});

vi.mock("../utils/dataProtection", () => ({
  createBackupHeartbeat: vi.fn(),
  requestPersistentStorage: vi.fn(),
  detectDataLoss: vi.fn(() => false),
  recordBackup: vi.fn(),
  getTimeSinceBackup: vi.fn(() => null),
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  BarChart: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="recharts-bar">{children}</div>
  ),
  Bar: () => null,
  PieChart: () => <div data-testid="recharts-pie" />,
  Pie: () => null,
  Cell: () => null,
  RadarChart: () => <div data-testid="recharts-radar" />,
  Radar: () => null,
  PolarGrid: () => null,
  PolarAngleAxis: () => null,
  PolarRadiusAxis: () => null,
  ComposedChart: () => <div data-testid="recharts-composed" />,
  LineChart: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="recharts-line">{children}</div>
  ),
  Line: () => null,
  AreaChart: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="recharts-area">{children}</div>
  ),
  Area: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
  LabelList: () => null,
  ReferenceLine: () => null,
}));

vi.mock("../utils/idbStorage", async () => {
  const actual = await vi.importActual<typeof import("../utils/idbStorage")>("../utils/idbStorage");
  return {
    ...actual,
    initStorage: vi.fn().mockResolvedValue(undefined),
    migrateFromLocalStorage: vi.fn().mockResolvedValue({ success: true }),
    getStorageType: vi.fn(() => "indexeddb"),
    subscribeToStorageSync: vi.fn(() => () => {}),
    flushStorageWriteQueue: vi.fn().mockResolvedValue(undefined),
    loadFromStorageResult: vi.fn(async (key: string) => {
      if (!memoryDb.has(key)) return { status: "empty" as const };
      return { status: "found" as const, value: memoryDb.get(key) };
    }),
    saveToStorage: vi.fn(async (key: string, value: unknown) => {
      memoryDb.set(key, value);
      return true;
    }),
    saveEntriesToStorage: vi.fn(async (entries: Array<{ key: string; value: unknown }>) => {
      for (const entry of entries) {
        memoryDb.set(entry.key, entry.value);
      }
      return true;
    }),
    deleteFromStorage: vi.fn(async (key: string) => {
      memoryDb.delete(key);
      return true;
    }),
    deleteClassStorage: vi.fn(async (classId: string) => {
      memoryDb.delete(actual.getClassStudentsKey(classId));
      memoryDb.delete(actual.getClassSettingsKey(classId));
      return true;
    }),
    hasStoredSnapshots: vi.fn(async () => {
      const idx = memoryDb.get("ges_v2_snapshot_index") as { snapshots?: unknown[] } | undefined;
      return Boolean(idx && Array.isArray(idx.snapshots) && idx.snapshots.length > 0);
    }),
  };
});

const NOW = "2026-12-10T10:00:00.000Z";

function makeJhsSettings(overrides: Partial<SchoolSettings> = {}): SchoolSettings {
  return {
    ...DEFAULT_SETTINGS,
    schoolName: "Heritage Model JHS",
    className: "JHS 2A",
    academicYear: "2025/2026",
    term: "Second Term",
    level: "JHS",
    examType: "TERMLY",
    classScoreMax: 30,
    examScoreMax: 70,
    defaultSubjects: ["English Language", "Mathematics", "Science", "Social Studies"],
    ...overrides,
  };
}

function makeStudent(
  id: string,
  name: string,
  total: number,
  gender: "Male" | "Female" = "Female",
  subjects = ["English Language", "Mathematics", "Science", "Social Studies"],
): StudentRecord {
  const cls = Math.min(30, Math.round(total * 0.3));
  const exm = Math.max(0, total - cls);
  return {
    id,
    name,
    className: "JHS 2A",
    gender,
    subjects: subjects.map((subName, idx) => ({
      id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(idx + 1).padStart(12, "0")}`,
      name: subName,
      classScore: cls,
      examScore: exm,
    })),
  };
}

function makeContext(
  studentsRaw: StudentRecord[],
  settings: SchoolSettings,
  overrides: Partial<SchoolContextType> = {},
): SchoolContextType {
  const processed: ProcessedStudent[] = studentsRaw.map((s) => processStudent(s, settings.level));
  const workspaceIndex: WorkspaceIndex = {
    version: 2,
    activeClassId: DEFAULT_CLASS_ID,
    classes: [
      {
        id: DEFAULT_CLASS_ID,
        name: settings.className || "JHS 2A",
        level: settings.level,
        academicYear: settings.academicYear,
        term: settings.term,
        examType: settings.examType ?? "TERMLY",
        studentCount: studentsRaw.length,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    levelGroups: [],
    updatedAt: NOW,
  };

  return {
    isDataLoaded: true,
    isStorageReady: true,
    loadStatus: { students: "ok", settings: "ok", workspaceIndex: "ok" },
    loadError: false,
    isPersistenceSuspended: false,
    isRollbackIncomplete: false,
    isSaving: false,
    activeRecoveryAction: null,
    setActiveRecoveryAction: vi.fn(),
    students: processed,
    settings,
    workspaceIndex,
    activeClassId: DEFAULT_CLASS_ID,
    flushPendingWrites: vi.fn().mockResolvedValue(true),
    waitForMigration: vi.fn().mockResolvedValue(undefined),
    suspendPersistence: vi.fn(),
    resumePersistence: vi.fn(),
    markIncompleteRollback: vi.fn(),
    clearIncompleteRollback: vi.fn(),
    importClassBackup: vi.fn().mockResolvedValue({ ok: true }),
    ...overrides,
  } as unknown as SchoolContextType;
}

describe("Batch 4A — TermHistoryPanel, Analytics Compare, DataBackup & Demo Integration", () => {
  beforeEach(() => {
    memoryDb.clear();
    localStorage.clear();
    toastMock.showToast.mockReset();
    captureEventMock.mockReset();
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 10, quota: 100 }),
      },
    });
  });

  it("saves the current term snapshot, displays metadata/size, renames inline, and deletes via confirmation", async () => {
    const user = userEvent.setup();
    const settings = makeJhsSettings();
    const students = [
      makeStudent("11111111-1111-4111-8111-000000000001", "Ama Serwaa", 84, "Female"),
      makeStudent("11111111-1111-4111-8111-000000000002", "Kofi Mensah", 66, "Male"),
    ];

    render(
      <SchoolContext.Provider value={makeContext(students, settings)}>
        <TermHistoryPanel variant="settings" />
      </SchoolContext.Provider>,
    );

    expect(await screen.findByText(/No saved term snapshots yet/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Save Current Term/i }));
    const labelInput = screen.getByLabelText(/Snapshot Label/i);
    expect(labelInput).toHaveValue("JHS 2A • Second Term • 2025/2026");

    await user.clear(labelInput);
    await user.type(labelInput, "JHS 2A Mid-Year Checkpoint");
    await user.click(screen.getByRole("button", { name: /Save Snapshot/i }));

    expect(await screen.findByText("JHS 2A Mid-Year Checkpoint")).toBeInTheDocument();
    expect(screen.getByText(/Avg 75\.0%.*Pass 100%.*~\d+ KB/i)).toBeInTheDocument();
    expect(captureEventMock).toHaveBeenCalledWith("Class_Tool_Used", {
      tool: "term_snapshot_saved",
      students_count: 2,
      school_level: "JHS",
      source: "manual",
    });

    // Inline rename
    await user.click(screen.getByRole("button", { name: /Rename JHS 2A Mid-Year Checkpoint/i }));
    const renameInput = screen.getByLabelText(/Rename snapshot label/i);
    await user.clear(renameInput);
    await user.type(renameInput, "JHS 2A Term 2 Final");
    await user.click(screen.getByRole("button", { name: /Save snapshot name/i }));

    expect(await screen.findByText("JHS 2A Term 2 Final")).toBeInTheDocument();

    // Delete via ConfirmModal
    await user.click(screen.getByRole("button", { name: /Delete JHS 2A Term 2 Final/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /Delete Snapshot/i }));

    await waitFor(() => {
      expect(screen.queryByText("JHS 2A Term 2 Final")).not.toBeInTheDocument();
    });
    expect(captureEventMock).toHaveBeenCalledWith("Class_Tool_Used", {
      tool: "term_snapshot_deleted",
      school_level: "JHS",
    });
  });

  it("disables Save, Import, Rename, and Delete while persistence/recovery lock is active and excludes panel from print", async () => {
    const settings = makeJhsSettings();
    const students = [
      makeStudent("11111111-1111-4111-8111-000000000001", "Ama Serwaa", 84, "Female"),
    ];
    const snap = buildTermSnapshot({
      students,
      settings,
      classId: DEFAULT_CLASS_ID,
      label: "Locked Check Snapshot",
      source: "manual",
      nowIso: NOW,
    });
    memoryDb.set(`ges_v2_snapshot:${snap.meta.id}`, snap.payload);
    memoryDb.set("ges_v2_snapshot_index", {
      version: 1,
      snapshots: [snap.meta],
      updatedAt: NOW,
    });

    const { container } = render(
      <SchoolContext.Provider
        value={makeContext(students, settings, {
          isPersistenceSuspended: true,
        })}
      >
        <TermHistoryPanel variant="settings" />
      </SchoolContext.Provider>,
    );

    expect(await screen.findByText("Locked Check Snapshot")).toBeInTheDocument();
    expect(screen.getByText(/Term History edits are paused/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save Current Term/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Import \.repota/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Rename Locked Check Snapshot/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Delete Locked Check Snapshot/i })).toBeDisabled();

    const section = container.querySelector("section");
    expect(section).toHaveAttribute("data-no-print", "true");
    expect(section?.className).toContain("print:hidden");
  });

  it("blocks saving manual snapshots on demo-only classes", async () => {
    const settings = makeJhsSettings();
    const demoStudents = [
      makeStudent("demo-1111-1111-4111-8111-000000000001", "Demo Ama", 75, "Female"),
    ];

    render(
      <SchoolContext.Provider value={makeContext(demoStudents, settings)}>
        <TermHistoryPanel variant="settings" />
      </SchoolContext.Provider>,
    );

    expect(
      await screen.findByText(/Demo-only classes cannot be saved manually to Term History/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save Current Term/i })).toBeDisabled();
  });

  it("imports both app-sealed and password-locked .repota files into Term History without overwriting active students", async () => {
    const user = userEvent.setup();
    const activeSettings = makeJhsSettings();
    const activeStudents = [
      makeStudent("11111111-1111-4111-8111-000000000001", "Active Student", 78, "Female"),
    ];
    const setStudentsMock = vi.fn();

    render(
      <SchoolContext.Provider
        value={makeContext(activeStudents, activeSettings, {
          setSettings: vi.fn(),
          batchUpdateStudents: setStudentsMock,
        })}
      >
        <TermHistoryPanel variant="settings" />
      </SchoolContext.Provider>,
    );

    const pastSettings = makeJhsSettings({ term: "First Term", academicYear: "2024/2025" });
    const pastStudents = [
      makeStudent("11111111-1111-4111-8111-000000000001", "Active Student", 64, "Female"),
    ];

    // 1. App-sealed .repota import
    const sealed = await encryptAppSealedBackup(createBackupPayload(pastStudents, pastSettings));
    const sealedFile = new File([JSON.stringify(sealed)], "past_term1.repota", {
      type: "application/octet-stream",
    });
    const fileInput = screen.getByLabelText(/Import \.repota or JSON backup into Term History/i);
    await user.upload(fileInput, sealedFile);

    expect(await screen.findByText("JHS 2A • First Term • 2024/2025")).toBeInTheDocument();
    expect(setStudentsMock).not.toHaveBeenCalled();

    // 2. Password-locked .repota import
    const lockedSettings = makeJhsSettings({ term: "Third Term", academicYear: "2023/2024" });
    const locked = await encryptBackupFile(
      createBackupPayload(pastStudents, lockedSettings),
      "staff2024",
      "Year code",
    );
    const lockedFile = new File([JSON.stringify(locked)], "locked_term3.repota", {
      type: "application/octet-stream",
    });
    await user.upload(fileInput, lockedFile);

    expect(await screen.findByText(/Password-Protected Backup Import/i)).toBeInTheDocument();
    expect(screen.getByText(/Hint: Year code/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Snapshot import password/i), "staff2024");
    await user.click(screen.getByRole("button", { name: /Unlock & Save/i }));

    expect(await screen.findByText("JHS 2A • Third Term • 2023/2024")).toBeInTheDocument();
    expect(setStudentsMock).not.toHaveBeenCalled();
  });

  it("shows soft storage advisory when total snapshots exceed 24 or device quota exceeds 70%", async () => {
    const settings = makeJhsSettings();
    const students = [
      makeStudent("11111111-1111-4111-8111-000000000001", "Ama Serwaa", 80, "Female"),
    ];

    const metas: TermSnapshotMeta[] = Array.from({ length: 25 }, (_, i) => {
      const built = buildTermSnapshot({
        id: `snap-${i + 1}`,
        students,
        settings,
        classId: DEFAULT_CLASS_ID,
        label: `Snapshot ${i + 1}`,
        source: "manual",
        nowIso: NOW,
      });
      memoryDb.set(`ges_v2_snapshot:${built.meta.id}`, built.payload);
      return built.meta;
    });
    memoryDb.set("ges_v2_snapshot_index", {
      version: 1,
      snapshots: metas,
      updatedAt: NOW,
    });

    const { unmount } = render(
      <SchoolContext.Provider value={makeContext(students, settings)}>
        <TermHistoryPanel variant="settings" />
      </SchoolContext.Provider>,
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/25 saved snapshots \(over 24\)/i);
    unmount();

    // Quota >= 70% triggers warning even with 1 snapshot
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 78, quota: 100 }),
      },
    });
    memoryDb.set("ges_v2_snapshot_index", {
      version: 1,
      snapshots: [metas[0]],
      updatedAt: NOW,
    });

    render(
      <SchoolContext.Provider value={makeContext(students, settings)}>
        <TermHistoryPanel variant="settings" />
      </SchoolContext.Provider>,
    );

    const quotaAlert = await screen.findByRole("alert");
    expect(quotaAlert).toHaveTextContent(/above 70% capacity/i);
  });

  it("compares a saved snapshot in one click inside the Analytics Compare tab", async () => {
    const user = userEvent.setup();
    const currentSettings = makeJhsSettings({ term: "Second Term" });
    const currentStudents = [
      makeStudent("11111111-1111-4111-8111-000000000001", "Ama Serwaa", 88, "Female"),
      makeStudent("11111111-1111-4111-8111-000000000002", "Kofi Mensah", 44, "Male"),
    ];

    const baselineSettings = makeJhsSettings({ term: "First Term" });
    const baselineStudents = [
      makeStudent("11111111-1111-4111-8111-000000000001", "Ama Serwaa", 72, "Female"),
      makeStudent("11111111-1111-4111-8111-000000000002", "Kofi Mensah", 62, "Male"),
    ];
    const snap = buildTermSnapshot({
      students: baselineStudents,
      settings: baselineSettings,
      classId: DEFAULT_CLASS_ID,
      label: "JHS 2A • First Term • 2025/2026",
      source: "manual",
      nowIso: NOW,
    });
    memoryDb.set(`ges_v2_snapshot:${snap.meta.id}`, snap.payload);
    memoryDb.set("ges_v2_snapshot_index", {
      version: 1,
      snapshots: [snap.meta],
      updatedAt: NOW,
    });

    render(
      <SchoolContext.Provider value={makeContext(currentStudents, currentSettings)}>
        <Analytics />
      </SchoolContext.Provider>,
    );

    await user.click(screen.getByRole("tab", { name: /Compare/i }));

    expect(await screen.findByText("JHS 2A • First Term • 2025/2026")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Compare$/i }));

    expect(await screen.findByText(/Saved Term Snapshot/i)).toBeInTheDocument();
    expect(await screen.findByText(/Subject Score Change/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Most Improved \(1\)/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Declining \/ At-Risk \(1\)/i })).toBeInTheDocument();

    // Auto-collapses into a compact bar while comparing; can re-expand and deleting active snapshot clears comparison
    await user.click(screen.getByRole("button", { name: /Manage \/ Switch Snapshot/i }));
    expect(screen.getByRole("button", { name: /^Comparing$/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Delete JHS 2A • First Term • 2025\/2026/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /Delete Snapshot/i }));

    await waitFor(() => {
      expect(screen.queryByText(/Subject Score Change/i)).not.toBeInTheDocument();
    });
  });

  it("supports 'Save to Term History' inside DataBackup single-class import, links matched classId, and keeps unsaved active edits flagged", async () => {
    const user = userEvent.setup();
    const activeSettings = makeJhsSettings({ term: "Second Term" });
    const activeStudents = [
      makeStudent("11111111-1111-4111-8111-000000000001", "Current Student", 80, "Female"),
    ];
    const importClassBackupMock = vi.fn();
    setUnsavedChanges("settings-form", true);

    const { container } = render(
      <SchoolContext.Provider
        value={makeContext(activeStudents, activeSettings, {
          importClassBackup: importClassBackupMock,
        })}
      >
        <DataBackup />
      </SchoolContext.Provider>,
    );

    const pastSettings = makeJhsSettings({ term: "First Term", academicYear: "2024/2025" });
    const pastStudents = [
      makeStudent("11111111-1111-4111-8111-000000000009", "Past Student", 68, "Male"),
    ];
    const sealed = await encryptAppSealedBackup(createBackupPayload(pastStudents, pastSettings));
    const file = new File([JSON.stringify(sealed)], "past_class.repota", {
      type: "application/octet-stream",
    });

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    const historyRadio = await screen.findByRole("radio", { name: /Save to Term History/i });
    expect(historyRadio).toBeEnabled();
    await user.click(historyRadio);
    await user.click(screen.getByRole("button", { name: /Save to Term History/i }));

    await waitFor(async () => {
      const idx = await loadTermSnapshotIndex();
      expect(idx.snapshots).toHaveLength(1);
      expect(idx.snapshots[0].source).toBe("import");
      expect(idx.snapshots[0].term).toBe("First Term");
      expect(idx.snapshots[0].classId).toBe(DEFAULT_CLASS_ID);
    });

    expect(hasUnsavedChanges()).toBe(true);
    setUnsavedChanges("settings-form", false);
    expect(importClassBackupMock).not.toHaveBeenCalled();
  });

  it("seeds a previous-term demo snapshot on loadMultiClassDemo and removes only demo snapshots on clearAllDemoData", async () => {
    const realSettings = makeJhsSettings({
      schoolName: "Real School",
      className: "JHS 2A",
      defaultSubjects: [...DEFAULT_SUBJECTS.JHS],
    });
    const realSnap = buildTermSnapshot({
      students: [
        makeStudent(
          "11111111-1111-4111-8111-000000000001",
          "Real Student",
          74,
          "Female",
          DEFAULT_SUBJECTS.JHS,
        ),
      ],
      settings: realSettings,
      classId: DEFAULT_CLASS_ID,
      label: "Real Preserved Snapshot",
      source: "manual",
      nowIso: NOW,
    });
    memoryDb.set(`ges_v2_snapshot:${realSnap.meta.id}`, realSnap.payload);
    memoryDb.set("ges_v2_snapshot_index", {
      version: 1,
      snapshots: [realSnap.meta],
      updatedAt: NOW,
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <SchoolProvider>{children}</SchoolProvider>
    );
    const { result } = renderHook(
      () => ({
        actions: useSchoolActions(),
        lifecycle: useSchoolLifecycle(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.lifecycle.isDataLoaded).toBe(true));

    let loadRes: Awaited<ReturnType<NonNullable<SchoolContextType["loadMultiClassDemo"]>>> | undefined;
    await act(async () => {
      loadRes = await result.current.actions.loadMultiClassDemo?.();
    });

    expect(loadRes?.ok).toBe(true);
    expect(loadRes?.snapshotId).toMatch(/^snap-/);

    const idxAfterDemo = await loadTermSnapshotIndex();
    expect(idxAfterDemo.snapshots).toHaveLength(2);
    const demoSnapMeta = idxAfterDemo.snapshots.find((s) => s.id === loadRes?.snapshotId);
    expect(demoSnapMeta?.isDemo).toBe(true);
    expect(demoSnapMeta?.source).toBe("demo");

    let clearRes: Awaited<ReturnType<NonNullable<SchoolContextType["clearAllDemoData"]>>> | undefined;
    await act(async () => {
      clearRes = await result.current.actions.clearAllDemoData?.();
    });

    expect(clearRes?.ok).toBe(true);
    expect(clearRes?.removedSnapshotsCount).toBe(1);

    const idxAfterClear = await loadTermSnapshotIndex();
    expect(idxAfterClear.snapshots.map((s) => s.id)).toEqual([realSnap.meta.id]);
    expect(memoryDb.has(`ges_v2_snapshot:${loadRes!.snapshotId}`)).toBe(false);
  });

  it("compacts long Term History lists to 4 items, supports search and year filtering, and renders Rollover badges", async () => {
    const user = userEvent.setup();
    const settings = makeJhsSettings();
    const students = [
      makeStudent("11111111-1111-4111-8111-000000000001", "Ama Serwaa", 80, "Female"),
    ];

    const fixtures = [
      { id: "snap-1", label: "JHS 1A • First Term • 2025/2026", year: "2025/2026", source: "rollover" as const },
      { id: "snap-2", label: "JHS 1B • First Term • 2025/2026", year: "2025/2026", source: "manual" as const },
      { id: "snap-3", label: "JHS 2A • Second Term • 2025/2026", year: "2025/2026", source: "manual" as const },
      { id: "snap-4", label: "JHS 2B • Second Term • 2025/2026", year: "2025/2026", source: "manual" as const },
      { id: "snap-5", label: "JHS 3A • Third Term • 2024/2025", year: "2024/2025", source: "rollover" as const },
      { id: "snap-6", label: "Primary 6 • Third Term • 2024/2025", year: "2024/2025", source: "import" as const },
    ];

    const metas: TermSnapshotMeta[] = fixtures.map((f) => {
      const built = buildTermSnapshot({
        id: f.id,
        students,
        settings: makeJhsSettings({ academicYear: f.year }),
        classId: DEFAULT_CLASS_ID,
        label: f.label,
        source: f.source,
        nowIso: NOW,
      });
      memoryDb.set(`ges_v2_snapshot:${built.meta.id}`, built.payload);
      return built.meta;
    });
    memoryDb.set("ges_v2_snapshot_index", {
      version: 1,
      snapshots: metas,
      updatedAt: NOW,
    });

    render(
      <SchoolContext.Provider value={makeContext(students, settings)}>
        <TermHistoryPanel variant="settings" />
      </SchoolContext.Provider>,
    );

    // Compact view renders first 4 items + expand toggle + Rollover badge
    expect(await screen.findByText("JHS 1A • First Term • 2025/2026")).toBeInTheDocument();
    expect(screen.getByText("Rollover")).toBeInTheDocument();
    expect(screen.queryByText("JHS 3A • Third Term • 2024/2025")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Show all 6 snapshots/i })).toBeInTheDocument();

    // Expand & collapse
    await user.click(screen.getByRole("button", { name: /Show all 6 snapshots/i }));
    expect(screen.getByText("Primary 6 • Third Term • 2024/2025")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Show fewer/i }));
    expect(screen.queryByText("Primary 6 • Third Term • 2024/2025")).not.toBeInTheDocument();

    // Filter by academic year
    await user.selectOptions(
      screen.getByLabelText(/Filter snapshots by academic year/i),
      "2024/2025",
    );
    expect(screen.getByText("JHS 3A • Third Term • 2024/2025")).toBeInTheDocument();
    expect(screen.getByText("Primary 6 • Third Term • 2024/2025")).toBeInTheDocument();
    expect(screen.queryByText("JHS 1A • First Term • 2025/2026")).not.toBeInTheDocument();

    // Search across all years
    await user.selectOptions(screen.getByLabelText(/Filter snapshots by academic year/i), "all");
    await user.type(screen.getByLabelText(/Search term snapshots/i), "Primary 6");
    expect(screen.getByText("Primary 6 • Third Term • 2024/2025")).toBeInTheDocument();
    expect(screen.queryByText("JHS 1A • First Term • 2025/2026")).not.toBeInTheDocument();
  });

  it("renders SecurityBackupSection with flex gap-6 spacing and DataBackup positioned above TermHistoryPanel", async () => {
    const settings = makeJhsSettings();
    const students = [
      makeStudent("11111111-1111-4111-8111-000000000001", "Ama Serwaa", 80, "Female"),
    ];
    memoryDb.set("ges_v1_students", students);
    memoryDb.set("ges_v1_settings", settings);

    render(
      <SchoolProvider>
        <DataGate>
          <SettingsFormProvider>
            <SecurityBackupSection />
          </SettingsFormProvider>
        </DataGate>
      </SchoolProvider>,
    );

    const stack = await screen.findByTestId("security-backup-stack");
    expect(stack.className).toContain("flex");
    expect(stack.className).toContain("flex-col");
    expect(stack.className).toContain("gap-6");

    const backupHeading = screen.getByRole("heading", { name: /Share & Transfer Data/i });
    const historyHeading = screen.getByRole("heading", { name: /Term History & Snapshots/i });
    expect(
      backupHeading.compareDocumentPosition(historyHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
