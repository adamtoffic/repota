import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FACTORY_SETTINGS } from "../constants/defaultSettings";
import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";
import type { SchoolSettings, StudentRecord, WorkspaceIndex } from "../types";
import {
  loadTermSnapshotIndex,
  loadTermSnapshotPayload,
} from "../utils/termSnapshots";

const memoryDb = vi.hoisted(() => new Map<string, unknown>());
const storageControl = vi.hoisted(() => ({
  failNextBatchSave: false,
}));
const toastMock = vi.hoisted(() => ({
  showToast: vi.fn(),
  dismissToast: vi.fn(),
}));
const captureEventMock = vi.hoisted(() => vi.fn());
const downloadBlobMock = vi.hoisted(() => vi.fn());

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: { children: React.ReactNode; [key: string]: unknown }) => (
    <a href={typeof props.to === "string" ? props.to : "#"} {...props}>
      {children}
    </a>
  ),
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

vi.mock("../utils/fileDownload", () => ({
  downloadBlob: downloadBlobMock,
}));

vi.mock("../utils/dataProtection", () => ({
  createBackupHeartbeat: vi.fn(),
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
  decryptBackupFile: vi.fn(),
  isEncryptedFile: vi.fn(),
  requiresPassword: vi.fn(() => false),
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
      if (storageControl.failNextBatchSave) {
        storageControl.failNextBatchSave = false;
        return false;
      }
      for (const entry of entries) {
        memoryDb.set(entry.key, entry.value);
      }
      return true;
    }),
    deleteFromStorage: vi.fn(async (key: string) => {
      memoryDb.delete(key);
      return true;
    }),
    estimateWorkspaceMediaBytes: vi.fn().mockResolvedValue({
      studentPhotosBytes: 1024,
      settingsMediaBytes: 512,
      totalMediaBytes: 1536,
      studentPhotosCount: 1,
    }),
    loadWorkspaceSnapshotsForExport: vi.fn().mockResolvedValue(undefined),
  };
});

import { DataGate } from "../components/DataGate";
import { TermRolloverModal } from "../components/TermRolloverModal";
import { ClassSwitcher } from "../components/workspace/ClassSwitcher";
import { SchoolProvider } from "../context/SchoolContext";
import { SettingsFormProvider } from "../context/SettingsFormContext";
import { useSettingsForm } from "../hooks/useSettingsForm";
import { useSchoolSettings, useSchoolStudents, useSchoolWorkspace } from "../hooks/useSchoolData";
import { Dashboard } from "../pages/Dashboard";

const NOW = "2026-12-15T05:00:00.000Z";

function makeStudent(id: string, overrides: Partial<StudentRecord> = {}): StudentRecord {
  return {
    id,
    name: `Student ${id}`,
    className: "JHS 1A",
    gender: "Female",
    dateOfBirth: "2012-03-10",
    admissionNumber: `ADM-${id.toUpperCase()}`,
    guardianPhone: "0240000001",
    pictureUrl: `data:image/jpeg;base64,photo-${id}`,
    attendancePresent: 62,
    conduct: "Good",
    interest: "Science",
    teacherRemark: "Good performance",
    promotionStatus: "Promoted to Next Class",
    feeStatus: "PAID",
    subjects: [
      {
        id: `${id}-math`,
        name: "Mathematics",
        classScore: 35,
        examScore: 40,
        examRawScore: 80,
        classScoreComponents: [
          { id: `${id}-c1`, name: "CAT 1", score: 15, maxScore: 20, category: "CAT" },
        ],
      },
      {
        id: `${id}-eng`,
        name: "English Language",
        classScore: 32,
        examScore: 38,
      },
    ],
    ...overrides,
  };
}

function makeSettings(overrides: Partial<SchoolSettings> = {}): SchoolSettings {
  return {
    ...DEFAULT_FACTORY_SETTINGS,
    schoolName: "Unity Model JHS",
    className: "JHS 1A",
    level: "JHS",
    academicYear: "2025/2026",
    term: "First Term",
    schoolType: "STANDARD",
    nextTermStarts: "2026-01-12",
    logoUrl: "data:image/png;base64,school-crest",
    defaultSubjects: ["Mathematics", "English Language"],
    subjectComponentMap: {
      Mathematics: [{ name: "CAT 1", maxScore: 20, category: "CAT" }],
    },
    ...overrides,
  };
}

function StateInspector() {
  const students = useSchoolStudents();
  const settings = useSchoolSettings();
  const workspace = useSchoolWorkspace();
  return (
    <div data-testid="state-inspector">
      <span data-testid="inspected-class">{settings.className}</span>
      <span data-testid="inspected-term">{settings.term}</span>
      <span data-testid="inspected-year">{settings.academicYear}</span>
      <span data-testid="inspected-next-start">{settings.nextTermStarts ?? ""}</span>
      <span data-testid="inspected-count">{students.length}</span>
      <span data-testid="inspected-first-id">{students[0]?.id ?? ""}</span>
      <span data-testid="inspected-first-photo">{students[0]?.pictureUrl ?? ""}</span>
      <span data-testid="inspected-first-adm">{students[0]?.admissionNumber ?? ""}</span>
      <span data-testid="inspected-first-phone">{students[0]?.guardianPhone ?? ""}</span>
      <span data-testid="inspected-first-score">
        {students[0]?.subjects[0]?.classScore ?? -1}/{students[0]?.subjects[0]?.examScore ?? -1}
      </span>
      <span data-testid="inspected-first-comp-score">
        {students[0]?.subjects[0]?.classScoreComponents?.[0]?.score ?? -1}
      </span>
      <span data-testid="inspected-first-fee-status">{students[0]?.feeStatus ?? ""}</span>
      <span data-testid="inspected-first-fee-arrears">
        {students[0]?.feeArrears !== undefined ? String(students[0].feeArrears) : ""}
      </span>
      <span data-testid="inspected-first-promo">{students[0]?.promotionStatus ?? ""}</span>
      <span data-testid="inspected-first-remark">{students[0]?.teacherRemark ?? ""}</span>
      <span data-testid="inspected-first-attendance">
        {students[0]?.attendancePresent !== undefined ? String(students[0].attendancePresent) : ""}
      </span>
      <span data-testid="inspected-workspace-classes">
        {JSON.stringify(
          workspace.workspaceIndex.classes.map((c) => ({
            id: c.id,
            name: c.name,
            term: c.term,
            academicYear: c.academicYear,
            studentCount: c.studentCount,
          })),
        )}
      </span>
    </div>
  );
}

function DraftEditorHelper() {
  const { setFormData } = useSettingsForm();
  return (
    <button
      type="button"
      onClick={() =>
        setFormData((prev) => ({
          ...prev,
          headTeacherName: "Mrs. Draft Flushed",
        }))
      }
    >
      Dirty Head Teacher Draft
    </button>
  );
}

describe("TermRolloverModal integration", () => {
  beforeEach(() => {
    memoryDb.clear();
    storageControl.failNextBatchSave = false;
    toastMock.showToast.mockReset();
    toastMock.dismissToast.mockReset();
    captureEventMock.mockReset();
    downloadBlobMock.mockReset();
    localStorage.clear();
  });

  it("blocks rollover on demo-only classes and empty classes", async () => {
    memoryDb.set("ges_v1_students", [makeStudent("demo-1"), makeStudent("demo-2")]);
    memoryDb.set("ges_v1_settings", makeSettings());

    const { unmount } = render(
      <SchoolProvider>
        <TermRolloverModal isOpen={true} onClose={vi.fn()} />
      </SchoolProvider>,
    );

    await screen.findByText(/Demo-Only Class Blocked from Rollover/i);
    expect(screen.queryByRole("button", { name: /^Next$/i })).not.toBeInTheDocument();
    unmount();

    memoryDb.set("ges_v1_students", []);
    memoryDb.set("ges_v1_settings", makeSettings());
    render(
      <SchoolProvider>
        <TermRolloverModal isOpen={true} onClose={vi.fn()} />
      </SchoolProvider>,
    );

    await screen.findByText(/No Students in This Class Yet/i);
    expect(screen.queryByRole("button", { name: /^Next$/i })).not.toBeInTheDocument();
  });

  it("runs the 3-step Next Term flow (including Semester system), saves rollover snapshot, preserves IDs/photos, and emits zero-PII telemetry", async () => {
    const user = userEvent.setup();
    memoryDb.set("ges_v1_students", [makeStudent("stu-1"), makeStudent("stu-2")]);
    memoryDb.set(
      "ges_v1_settings",
      makeSettings({
        schoolName: "Secret School PII",
        className: "SHS 1A",
        level: "SHS",
        term: "First Semester",
      }),
    );

    render(
      <SchoolProvider>
        <StateInspector />
        <TermRolloverModal isOpen={true} onClose={vi.fn()} />
      </SchoolProvider>,
    );

    await screen.findByDisplayValue(/SHS 1A • First Semester • 2025\/2026/);
    await user.click(screen.getByRole("button", { name: /^Next$/i }));

    // Step 2: Semester defaults to Second Semester same year
    const termSelect = screen.getByLabelText(/Target Term \/ Semester/i) as HTMLSelectElement;
    expect(termSelect.value).toBe("Second Semester");
    await user.click(screen.getByRole("button", { name: /^Next$/i }));

    // Step 3: Confirm & Roll Over
    await user.click(screen.getByRole("button", { name: /Confirm & Roll Over/i }));
    await screen.findByText(/Rollover Complete/i);

    expect(screen.getByTestId("inspected-term")).toHaveTextContent("Second Semester");
    expect(screen.getByTestId("inspected-year")).toHaveTextContent("2025/2026");
    expect(screen.getByTestId("inspected-next-start")).toHaveTextContent("");
    expect(screen.getByTestId("inspected-count")).toHaveTextContent("2");
    expect(screen.getByTestId("inspected-first-id")).toHaveTextContent("stu-1");
    expect(screen.getByTestId("inspected-first-photo")).toHaveTextContent(
      "data:image/jpeg;base64,photo-stu-1",
    );
    expect(screen.getByTestId("inspected-first-adm")).toHaveTextContent("ADM-STU-1");
    expect(screen.getByTestId("inspected-first-phone")).toHaveTextContent("0240000001");
    expect(screen.getByTestId("inspected-first-score")).toHaveTextContent("0/0");
    expect(screen.getByTestId("inspected-first-comp-score")).toHaveTextContent("0");
    expect(screen.getByTestId("inspected-first-fee-status")).toHaveTextContent("");
    expect(screen.getByTestId("inspected-first-promo")).toHaveTextContent("");
    expect(screen.getByTestId("inspected-first-remark")).toHaveTextContent("");
    expect(screen.getByTestId("inspected-first-attendance")).toHaveTextContent("");

    const snapIdx = await loadTermSnapshotIndex();
    expect(snapIdx.snapshots).toHaveLength(1);
    expect(snapIdx.snapshots[0].source).toBe("rollover");
    expect(snapIdx.snapshots[0].term).toBe("First Semester");
    const snapPayload = await loadTermSnapshotPayload(snapIdx.snapshots[0].id);
    expect(snapPayload?.students[0].pictureUrl).toBeUndefined();
    expect(snapPayload?.students[0].subjects[0].examScore).toBe(40);

    // Verify zero-PII telemetry
    expect(captureEventMock).toHaveBeenCalledWith(
      "Class_Tool_Used",
      expect.objectContaining({
        tool: "term_rollover",
        rollover_mode: "next_term",
        classes_count: 1,
        students_count: 2,
        excluded_students_count: 0,
        school_level: "SHS",
        school_type: "STANDARD",
      }),
    );
    const telemetryJson = JSON.stringify(captureEventMock.mock.calls);
    expect(telemetryJson).not.toContain("Student stu-1");
    expect(telemetryJson).not.toContain("Secret School PII");
    expect(telemetryJson).not.toContain("0240000001");
  });

  it("handles Promote Class mode with repeater and withdrawn exclusion preview and className update", async () => {
    const user = userEvent.setup();
    memoryDb.set("ges_v1_students", [
      makeStudent("stu-1", { name: "Kofi Boateng", promotionStatus: "Promoted to Next Class" }),
      makeStudent("stu-2", { name: "Yaa Asantewaa", promotionStatus: "Repeated JHS 1A" }),
      makeStudent("stu-3", { name: "Yaw Mensah", promotionStatus: "Withdrawn" }),
    ]);
    memoryDb.set("ges_v1_settings", makeSettings({ term: "Third Term", className: "JHS 1A" }));

    render(
      <SchoolProvider>
        <StateInspector />
        <TermRolloverModal isOpen={true} onClose={vi.fn()} />
      </SchoolProvider>,
    );

    await screen.findByDisplayValue(/JHS 1A • Third Term • 2025\/2026/);
    await user.click(screen.getByRole("button", { name: /^Next$/i }));

    // Third Term defaults to Promote Class -> JHS 2A, First Term, 2026/2027
    expect((screen.getByLabelText(/Next Class Name/i) as HTMLInputElement).value).toBe("JHS 2A");
    expect((screen.getByLabelText(/Target Academic Year/i) as HTMLInputElement).value).toBe(
      "2026/2027",
    );
    expect(screen.getByText("Yaa Asantewaa")).toBeInTheDocument();
    expect(screen.getByText("Yaw Mensah")).toBeInTheDocument();
    expect(screen.getByText("Advancing: 1")).toBeInTheDocument();

    // Uncheck "Repeated" exclusion so Yaa Asantewaa stays, keep Withdrawn excluded
    await user.click(screen.getByLabelText(/Exclude students marked .Repeated./i));
    expect(screen.getByText("Advancing: 2")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    await user.click(screen.getByRole("button", { name: /Confirm & Roll Over/i }));
    await screen.findByText(/Rollover Complete/i);

    expect(screen.getByTestId("inspected-class")).toHaveTextContent("JHS 2A");
    expect(screen.getByTestId("inspected-term")).toHaveTextContent("First Term");
    expect(screen.getByTestId("inspected-year")).toHaveTextContent("2026/2027");
    expect(screen.getByTestId("inspected-count")).toHaveTextContent("2");
    const persisted = memoryDb.get("ges_v1_students") as StudentRecord[];
    expect(persisted.map((s) => s.id)).toEqual(["stu-1", "stu-2"]);
    expect(persisted.every((s) => s.className === "JHS 2A")).toBe(true);
    expect(persisted.every((s) => s.promotionStatus === undefined)).toBe(true);
  });

  it("handles PRIVATE school feeArrears carry-forward when checked and zeroing when unchecked", async () => {
    const user = userEvent.setup();
    memoryDb.set("ges_v1_students", [
      makeStudent("stu-1", { feeStatus: "OWING", feeArrears: 275 }),
    ]);
    memoryDb.set(
      "ges_v1_settings",
      makeSettings({ schoolType: "PRIVATE", term: "First Term" }),
    );

    const { unmount } = render(
      <SchoolProvider>
        <StateInspector />
        <TermRolloverModal isOpen={true} onClose={vi.fn()} />
      </SchoolProvider>,
    );

    await screen.findByDisplayValue(/JHS 1A • First Term/);
    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    await user.click(screen.getByRole("button", { name: /^Next$/i }));

    const arrearsCheckbox = screen.getByLabelText(/Carry forward unpaid fee arrears balances/i);
    expect(arrearsCheckbox).toBeChecked();

    await user.click(screen.getByRole("button", { name: /Confirm & Roll Over/i }));
    await screen.findByText(/Rollover Complete/i);
    expect(screen.getByTestId("inspected-first-fee-status")).toHaveTextContent("");
    expect(screen.getByTestId("inspected-first-fee-arrears")).toHaveTextContent("275");
    unmount();

    // Now test unchecking arrears carry-forward
    memoryDb.clear();
    memoryDb.set("ges_v1_students", [
      makeStudent("stu-1", { feeStatus: "OWING", feeArrears: 275 }),
    ]);
    memoryDb.set(
      "ges_v1_settings",
      makeSettings({ schoolType: "PRIVATE", term: "First Term" }),
    );

    render(
      <SchoolProvider>
        <StateInspector />
        <TermRolloverModal isOpen={true} onClose={vi.fn()} />
      </SchoolProvider>,
    );

    await screen.findByDisplayValue(/JHS 1A • First Term/);
    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    await user.click(screen.getByLabelText(/Carry forward unpaid fee arrears balances/i));
    await user.click(screen.getByRole("button", { name: /Confirm & Roll Over/i }));
    await screen.findByText(/Rollover Complete/i);

    expect(screen.getByTestId("inspected-first-fee-status")).toHaveTextContent("");
    expect(screen.getByTestId("inspected-first-fee-arrears")).toHaveTextContent("");
  });

  it("advances multiple eligible classes in same-year Next Term mode while skipping demo/ineligible classes", async () => {
    const user = userEvent.setup();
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
          studentCount: 1,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          id: "cls-1b",
          name: "JHS 1B",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          studentCount: 1,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          id: "cls-demo",
          name: "JHS 1C",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          studentCount: 1,
          isDemo: true,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          id: "cls-mock",
          name: "JHS 3A Mock",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "MOCK",
          studentCount: 1,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      levelGroups: [],
      updatedAt: NOW,
    };

    memoryDb.set("ges_v2_workspace_index", index);
    memoryDb.set("ges_v1_students", [makeStudent("stu-a1")]);
    memoryDb.set("ges_v1_settings", makeSettings({ className: "JHS 1A", term: "First Term" }));
    memoryDb.set("ges_v2_class_students:cls-1b", [
      makeStudent("stu-b1", { className: "JHS 1B", pictureUrl: "data:image/jpeg;base64,photo-b1" }),
    ]);
    memoryDb.set(
      "ges_v2_class_settings:cls-1b",
      makeSettings({
        className: "JHS 1B",
        term: "First Term",
        teacherSignature: "data:image/png;base64,sig-1b",
      }),
    );
    memoryDb.set("ges_v2_class_students:cls-demo", [makeStudent("demo-1", { className: "JHS 1C" })]);
    memoryDb.set("ges_v2_class_settings:cls-demo", makeSettings({ className: "JHS 1C", term: "First Term" }));
    memoryDb.set("ges_v2_class_students:cls-mock", [makeStudent("stu-m1", { className: "JHS 3A Mock" })]);
    memoryDb.set(
      "ges_v2_class_settings:cls-mock",
      makeSettings({
        className: "JHS 3A Mock",
        term: "First Term",
        examType: "MOCK",
        classScoreMax: 0,
        examScoreMax: 100,
      }),
    );

    render(
      <SchoolProvider>
        <StateInspector />
        <TermRolloverModal isOpen={true} onClose={vi.fn()} />
      </SchoolProvider>,
    );

    await screen.findByDisplayValue(/JHS 1A • First Term/);
    await user.click(screen.getByRole("button", { name: /^Next$/i }));

    expect(screen.getByText(/Advance multiple classes to Next Term/i)).toBeInTheDocument();
    const demoCheckbox = screen.getByRole("checkbox", { name: /JHS 1C/i });
    expect(demoCheckbox).toBeDisabled();
    const mockCheckbox = screen.getByRole("checkbox", { name: /JHS 3A Mock/i });
    expect(mockCheckbox).toBeDisabled();

    const siblingCheckbox = screen.getByRole("checkbox", { name: /JHS 1B/i });
    await user.click(siblingCheckbox);

    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    expect(screen.getByRole("button", { name: /Download Workspace \.repota/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Confirm & Roll Over/i }));
    await screen.findByText(/Rollover Complete/i);

    const siblingStudents = memoryDb.get("ges_v2_class_students:cls-1b") as StudentRecord[];
    const siblingSettings = memoryDb.get("ges_v2_class_settings:cls-1b") as SchoolSettings;
    expect(siblingSettings.term).toBe("Second Term");
    expect(siblingSettings.teacherSignature).toBe("data:image/png;base64,sig-1b");
    expect(siblingStudents[0].pictureUrl).toBe("data:image/jpeg;base64,photo-b1");
    expect(siblingStudents[0].subjects[0].classScore).toBe(0);

    const snapIdx = await loadTermSnapshotIndex();
    expect(snapIdx.snapshots).toHaveLength(2);
  });

  it("supports Step 1 optional .repota backup download with pending draft flush and Undo Rollover recovery", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    memoryDb.set("ges_v1_students", [makeStudent("stu-1")]);
    memoryDb.set("ges_v1_settings", makeSettings({ term: "First Term" }));

    render(
      <SchoolProvider>
        <DataGate>
          <SettingsFormProvider>
            <DraftEditorHelper />
            <StateInspector />
            <TermRolloverModal isOpen={true} onClose={onClose} />
          </SettingsFormProvider>
        </DataGate>
      </SchoolProvider>,
    );

    await screen.findByDisplayValue(/JHS 1A • First Term/);
    await user.click(screen.getByRole("button", { name: /Dirty Head Teacher Draft/i }));

    await user.click(screen.getByRole("button", { name: /Download Class \.repota/i }));
    await screen.findByText(/Class Backup Saved/i);
    expect(downloadBlobMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    await user.click(screen.getByRole("button", { name: /Confirm & Roll Over/i }));
    await screen.findByText(/Rollover Complete/i);

    expect(screen.getByTestId("inspected-term")).toHaveTextContent("Second Term");
    expect(screen.getByTestId("inspected-first-score")).toHaveTextContent("0/0");
    expect((memoryDb.get("ges_v1_settings") as SchoolSettings).headTeacherName).toBe(
      "Mrs. Draft Flushed",
    );

    // Undo Rollover restores original term, scores, and removes rollover snapshot
    await user.click(screen.getByRole("button", { name: /Undo Rollover/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());

    expect(screen.getByTestId("inspected-term")).toHaveTextContent("First Term");
    expect(screen.getByTestId("inspected-first-score")).toHaveTextContent("35/40");
    expect(screen.getByTestId("inspected-first-photo")).toHaveTextContent(
      "data:image/jpeg;base64,photo-stu-1",
    );
    const snapIdx = await loadTermSnapshotIndex();
    expect(snapIdx.snapshots).toHaveLength(0);
  });

  it("aborts cleanly without mutating class data when snapshot index is corrupted or batch write fails", async () => {
    const user = userEvent.setup();
    memoryDb.set("ges_v1_students", [makeStudent("stu-1")]);
    memoryDb.set("ges_v1_settings", makeSettings({ term: "First Term" }));
    memoryDb.set("ges_v2_snapshot_index", { version: 99, bad: true });

    const { unmount } = render(
      <SchoolProvider>
        <StateInspector />
        <TermRolloverModal isOpen={true} onClose={vi.fn()} />
      </SchoolProvider>,
    );

    await screen.findByDisplayValue(/JHS 1A • First Term/);
    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    await user.click(screen.getByRole("button", { name: /Confirm & Roll Over/i }));

    await screen.findByRole("alert");
    expect(screen.getByTestId("inspected-term")).toHaveTextContent("First Term");
    expect(screen.getByTestId("inspected-first-score")).toHaveTextContent("35/40");
    unmount();

    // Also verify batch write failure leaves active state untouched
    memoryDb.delete("ges_v2_snapshot_index");
    storageControl.failNextBatchSave = true;

    render(
      <SchoolProvider>
        <StateInspector />
        <TermRolloverModal isOpen={true} onClose={vi.fn()} />
      </SchoolProvider>,
    );

    await screen.findByDisplayValue(/JHS 1A • First Term/);
    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    await user.click(screen.getByRole("button", { name: /Confirm & Roll Over/i }));

    await screen.findByRole("alert");
    expect(screen.getByTestId("inspected-term")).toHaveTextContent("First Term");
    expect(screen.getByTestId("inspected-first-score")).toHaveTextContent("35/40");
  });

  it("opens TermRolloverModal from Dashboard Class Tools and ClassSwitcher dropdown", async () => {
    const user = userEvent.setup();
    memoryDb.set("ges_v1_students", [makeStudent("stu-1")]);
    memoryDb.set("ges_v1_settings", makeSettings({ term: "First Term" }));

    render(
      <SchoolProvider>
        <div data-testid="sidebar-switcher-host">
          <ClassSwitcher variant="sidebar" />
        </div>
        <Dashboard />
      </SchoolProvider>,
    );

    // Entry point 1: ClassSwitcher dropdown
    const sidebarHost = screen.getByTestId("sidebar-switcher-host");
    const switcherBtn = await within(sidebarHost).findByRole("button", {
      name: /Switch class, current class JHS 1A/i,
    });
    await user.click(switcherBtn);
    const switcherMenu = screen.getByTestId("class-switcher-menu");
    await user.click(
      within(switcherMenu).getByRole("button", { name: /End-of-Term Rollover/i }),
    );
    await screen.findByRole("dialog", { name: /End-of-Term Rollover Wizard/i });
    await user.click(screen.getByRole("button", { name: /Cancel/i }));

    // Entry point 2: Dashboard Class Tools menu
    await user.click(screen.getByRole("button", { name: /Class Tools/i }));
    await user.click(screen.getByRole("menuitem", { name: /End-of-Term Rollover/i }));
    await screen.findByRole("dialog", { name: /End-of-Term Rollover Wizard/i });
  });

  it("keeps Rollover Complete and Undo Rollover accessible when all students are excluded during promotion", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    memoryDb.set("ges_v1_students", [
      makeStudent("stu-1", { promotionStatus: "Repeated JHS 1A" }),
      makeStudent("stu-2", { promotionStatus: "Withdrawn" }),
    ]);
    memoryDb.set("ges_v1_settings", makeSettings({ term: "Third Term", className: "JHS 1A" }));

    render(
      <SchoolProvider>
        <StateInspector />
        <TermRolloverModal isOpen={true} onClose={onClose} />
      </SchoolProvider>,
    );

    await screen.findByDisplayValue(/JHS 1A • Third Term/);
    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    await user.click(screen.getByRole("button", { name: /^Next$/i }));
    await user.click(screen.getByRole("button", { name: /Confirm & Roll Over/i }));

    await screen.findByText(/Rollover Complete/i);
    expect(screen.queryByText(/No Students in This Class Yet/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("inspected-count")).toHaveTextContent("0");

    await user.click(screen.getByRole("button", { name: /Undo Rollover/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(screen.getByTestId("inspected-count")).toHaveTextContent("2");
  });

  it("blocks advancing to Step 3 when target term and academic year match the current term", async () => {
    const user = userEvent.setup();
    memoryDb.set("ges_v1_students", [makeStudent("stu-1")]);
    memoryDb.set("ges_v1_settings", makeSettings({ term: "First Term", academicYear: "2025/2026" }));

    render(
      <SchoolProvider>
        <TermRolloverModal isOpen={true} onClose={vi.fn()} />
      </SchoolProvider>,
    );

    await screen.findByDisplayValue(/JHS 1A • First Term/);
    await user.click(screen.getByRole("button", { name: /^Next$/i }));

    const termSelect = screen.getByLabelText(/Target Term \/ Semester/i);
    await user.selectOptions(termSelect, "First Term");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Clear All Scores/i);
    expect(screen.getByRole("button", { name: /^Next$/i })).toBeDisabled();
  });
});
