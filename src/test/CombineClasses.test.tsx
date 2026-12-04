import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SchoolSettings, StudentRecord } from "../types";

const storage = vi.hoisted(() => ({
  initStorage: vi.fn(),
  loadFromStorage: vi.fn(),
  loadFromStorageResult: vi.fn(),
  saveToStorage: vi.fn(),
  saveEntriesToStorage: vi.fn(),
  migrateFromLocalStorage: vi.fn(),
  createBackupHeartbeat: vi.fn(),
}));

const analyticsMock = vi.hoisted(() => ({
  captureEvent: vi.fn(),
}));

vi.mock("../utils/idbStorage", () => ({
  IDB_KEYS: {
    STUDENTS: "ges_v1_students",
    SETTINGS: "ges_v1_settings",
  },
  getStorageType: vi.fn(() => "indexeddb"),
  subscribeToStorageSync: vi.fn(() => () => {}),
  ...storage,
}));

vi.mock("../utils/analytics", async () => {
  const actual = await vi.importActual<typeof import("../utils/analytics")>("../utils/analytics");
  return {
    ...actual,
    captureEvent: analyticsMock.captureEvent,
  };
});

vi.mock("../utils/dataProtection", () => ({
  createBackupHeartbeat: storage.createBackupHeartbeat,
  requestPersistentStorage: vi.fn(),
  detectDataLoss: vi.fn(() => false),
  getTimeSinceBackup: vi.fn(() => null),
}));

import { SchoolProvider } from "../context/SchoolContext";
import { createAppRouter } from "../router";
import { createBackupPayload } from "../utils/backupValidation";
import { clearCombineDraft } from "../utils/broadsheetSession";
import { encryptAppSealedBackup, encryptBackupFile } from "../utils/fileEncryption";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

function makeJhsSettings(overrides: Partial<SchoolSettings> = {}): SchoolSettings {
  return {
    schoolName: "Kumasi Model JHS",
    className: "JHS 1A",
    academicYear: "2025/2026",
    term: "First Term",
    level: "JHS",
    schoolType: "STANDARD",
    classScoreMax: 30,
    examScoreMax: 70,
    defaultSubjects: [
      "English Language",
      "Mathematics",
      "Science",
      "Social Studies",
      "RME",
      "Computing",
    ],
    examType: "TERMLY",
    ...overrides,
  };
}

function makeStudent(
  id: string,
  name: string,
  className: string,
  scores: Record<string, [number, number]>,
  gender: "Male" | "Female" = "Female",
): StudentRecord {
  return {
    id,
    name,
    className,
    gender,
    subjects: Object.entries(scores).map(([subjectName, [classScore, examScore]], idx) => ({
      id: `${id}-sub-${idx}`,
      name: subjectName,
      classScore,
      examScore,
    })),
  };
}

function fullScores(totalPerSubject: number): Record<string, [number, number]> {
  const cls = Math.min(30, Math.round(totalPerSubject * 0.3));
  const exm = Math.max(0, totalPerSubject - cls);
  return {
    "English Language": [cls, exm],
    Mathematics: [cls, exm],
    Science: [cls, exm],
    "Social Studies": [cls, exm],
    RME: [cls, exm],
    Computing: [cls, exm],
  };
}

function renderAppAt(initialPath: string) {
  const history = createMemoryHistory({ initialEntries: [initialPath] });
  const testRouter = createAppRouter(history);

  const utils = render(
    <SchoolProvider>
      <RouterProvider router={testRouter} />
    </SchoolProvider>,
  );

  return { ...utils, router: testRouter, history };
}

async function makeRepotaFile(
  fileName: string,
  students: StudentRecord[],
  settings: SchoolSettings,
  password?: { value: string; hint?: string },
): Promise<File> {
  const payload = createBackupPayload(
    students,
    settings as unknown as Record<string, unknown>,
  );
  const envelope = password
    ? await encryptBackupFile(payload, password.value, password.hint)
    : await encryptAppSealedBackup(payload);
  return new File([JSON.stringify(envelope)], fileName, {
    type: "application/octet-stream",
  });
}

describe("CombineClasses (/combine) integration", () => {
  beforeAll(async () => {
    await Promise.all([
      import("../pages/Dashboard"),
      import("../pages/Analytics"),
      import("../pages/CombineClasses"),
    ]);
  }, 60000);

  beforeEach(() => {
    clearCombineDraft();
    localStorage.clear();
    sessionStorage.clear();
    analyticsMock.captureEvent.mockReset();
    storage.initStorage.mockReset();
    storage.loadFromStorageResult.mockReset();
    storage.saveToStorage.mockReset();
    storage.saveEntriesToStorage.mockReset();
    storage.migrateFromLocalStorage.mockReset();
    storage.createBackupHeartbeat.mockReset();

    storage.initStorage.mockResolvedValue(undefined);
    storage.migrateFromLocalStorage.mockResolvedValue({ success: true, studentsCount: 0 });
    storage.saveToStorage.mockResolvedValue(true);
    storage.saveEntriesToStorage.mockResolvedValue(true);
    storage.loadFromStorageResult.mockImplementation(async (key: string) => {
      if (key === "ges_v1_students") {
        return {
          status: "found",
          value: [makeStudent("ws-1", "Ama Workspace", "JHS 1A", fullScores(82), "Female")],
        };
      }
      if (key === "ges_v1_settings") {
        return { status: "found", value: makeJhsSettings() };
      }
      return { status: "empty" };
    });
  });

  afterEach(() => {
    clearCombineDraft();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("renders /combine inside shellRoute keeping 4-item mobile dock untouched and links from Dashboard & Analytics", async () => {
    const { router } = renderAppAt("/");
    await screen.findByRole("heading", { name: "Student Records" });

    // Mobile bottom dock keeps exactly 4 primary links
    const mobileBar = screen.getByLabelText("Mobile bottom navigation");
    expect(within(mobileBar).getAllByRole("link")).toHaveLength(4);

    // Dashboard Class Tools menu exposes Combine Parallel Classes
    fireEvent.click(screen.getByRole("button", { name: /Class Tools/i }));
    const combineMenuItem = screen.getByRole("menuitem", { name: /Combine Parallel Classes/i });
    fireEvent.click(combineMenuItem);

    expect(
      await screen.findByRole("heading", { name: "Combine Parallel Classes" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Sidebar navigation")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Mobile bottom navigation")).getAllByRole("link")).toHaveLength(
      4,
    );

    // Analytics also links to /combine
    await act(async () => {
      await router.navigate({ to: "/analytics" });
      await vi.dynamicImportSettled();
    });
    const analyticsCombineBtn = await screen.findByRole("button", { name: /Combine Classes/i });
    fireEvent.click(analyticsCombineBtn);
    expect(
      await screen.findByRole("heading", { name: "Combine Parallel Classes" }),
    ).toBeInTheDocument();
  }, 15000);

  it("exposes /combine shortcut on empty Dashboard", async () => {
    storage.loadFromStorageResult.mockImplementation(async (key: string) => {
      if (key === "ges_v1_students") return { status: "found", value: [] };
      if (key === "ges_v1_settings") return { status: "found", value: makeJhsSettings() };
      return { status: "empty" };
    });

    renderAppAt("/");
    const emptyLink = await screen.findByRole("link", { name: /Combine \.repota Files/i });
    expect(emptyLink).toHaveAttribute("href", "/combine");
  });

  it("loads app-sealed + password-locked .repota files, resolves subject alignment & duplicates, and exports CSV", async () => {
    let capturedBlob: Blob | null = null;
    vi.spyOn(URL, "createObjectURL").mockImplementation((obj) => {
      capturedBlob = obj as Blob;
      return "blob:combined-ui";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderAppAt("/combine");
    await screen.findByRole("heading", { name: "Combine Parallel Classes" });

    // 1. App-sealed JHS 1B backup with Maths/R.M.E. aliases + homonym "Ama Workspace" (distinct UUID)
    const appSealedFile = await makeRepotaFile(
      "JHS1B.repota",
      [
        makeStudent(
          "b-1",
          "Kwame Top",
          "JHS 1B",
          {
            "English Language": [28, 64],
            Maths: [28, 64],
            Science: [28, 64],
            "Social Studies": [28, 64],
            "R.M.E.": [28, 64],
            Computing: [28, 64],
          },
          "Male",
        ),
        makeStudent(
          "b-homonym",
          "Ama Workspace",
          "JHS 1B",
          {
            "English Language": [20, 50],
            Maths: [20, 50],
            Science: [20, 50],
            "Social Studies": [20, 50],
            "R.M.E.": [20, 50],
            Computing: [20, 50],
          },
          "Female",
        ),
      ],
      makeJhsSettings({
        className: "JHS 1B",
        defaultSubjects: [
          "English Language",
          "Maths",
          "Science",
          "Social Studies",
          "R.M.E.",
          "Computing",
        ],
      }),
    );

    // 2. Password-locked JHS 1C backup
    const lockedFile = await makeRepotaFile(
      "JHS1C.repota",
      [makeStudent("c-1", "Esi Third", "JHS 1C", fullScores(78), "Female")],
      makeJhsSettings({ className: "JHS 1C" }),
      { value: "secret123", hint: "school code" },
    );

    const fileInput = screen.getByLabelText("Upload .repota or JSON backup files");
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [appSealedFile, lockedFile] } });
    });

    // JHS 1B loaded, JHS 1C awaits password
    expect(await screen.findByText(/Password-Protected Backups Waiting to Unlock/i)).toBeInTheDocument();
    expect(screen.getByText(/Hint: school code/i)).toBeInTheDocument();

    const pwInput = screen.getByLabelText("Backup password for JHS1C.repota");
    fireEvent.change(pwInput, { target: { value: "wrongpass" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(
      await screen.findByText(/(?:Incorrect password|password may be incorrect)/i),
    ).toBeInTheDocument();

    fireEvent.change(pwInput, { target: { value: "secret123" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));

    await waitFor(() => {
      expect(
        screen.queryByText(/Password-Protected Backups Waiting to Unlock/i),
      ).not.toBeInTheDocument();
    });

    // Subject Alignment auto-merged Maths & R.M.E. + supports Undo
    expect(screen.getByText("2 auto-merged")).toBeInTheDocument();
    const undoButtons = screen.getAllByRole("button", { name: "Undo" });
    expect(undoButtons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(undoButtons[0]);
    expect(screen.getByRole("button", { name: /Reset mappings/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Reset mappings/i }));

    // Possible duplicate (homonym) defaults to kept (both Ama Workspace records appear)
    expect(screen.getByText(/Possible Duplicate \(Homonym Check\)/i)).toBeInTheDocument();
    expect(screen.getAllByText("Ama Workspace").length).toBeGreaterThanOrEqual(2);

    // Aggregate-first toggle visible for JHS
    const aggToggle = screen.getByLabelText(/Rank by Aggregate/i);
    expect(aggToggle).toBeInTheDocument();
    fireEvent.click(aggToggle);

    // Export Summary CSV and verify zero-PII analytics event
    fireEvent.click(screen.getByRole("button", { name: /Export Summary CSV/i }));
    expect(capturedBlob).not.toBeNull();
    const csvText = await capturedBlob!.text();
    expect(csvText).toContain('"Overall Pos","Class","Class Pos","Name"');
    expect(csvText).toContain("Kwame Top");

    expect(analyticsMock.captureEvent).toHaveBeenCalledWith("Class_Tool_Used", {
      tool: "combined_broadsheet_csv_export",
      students_count: 4,
      streams_count: 3,
      school_level: "JHS",
    });
  }, 15000);

  it("blocks incompatible schoolLevel and gates mismatched terms behind Proceed anyway", async () => {
    renderAppAt("/combine");
    await screen.findByRole("heading", { name: "Combine Parallel Classes" });

    const primaryFile = await makeRepotaFile(
      "Primary6.repota",
      [makeStudent("p-1", "Kojo Primary", "Class 6", fullScores(70), "Male")],
      makeJhsSettings({ level: "PRIMARY", className: "Class 6" }),
    );

    const fileInput = screen.getByLabelText("Upload .repota or JSON backup files");
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [primaryFile] } });
    });

    expect(
      await screen.findByText(/Incompatible Streams — Cannot Combine/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Export Summary CSV/i })).not.toBeInTheDocument();

    // Remove Primary stream, then add a Term 2 JHS stream -> soft warning gated by Proceed anyway
    fireEvent.click(screen.getByLabelText("Remove stream Class 6"));
    const term2File = await makeRepotaFile(
      "JHS1B_Term2.repota",
      [makeStudent("t2-1", "Yaa Term2", "JHS 1B", fullScores(88), "Female")],
      makeJhsSettings({ className: "JHS 1B", term: "Second Term" }),
    );

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [term2File] } });
    });

    expect(
      await screen.findByText(/Stream Differences Detected — Confirmation Required/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Export Summary CSV/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Proceed anyway and combine these streams/i));
    expect(await screen.findByRole("button", { name: /Export Summary CSV/i })).toBeInTheDocument();
    expect(screen.getAllByText("Yaa Term2").length).toBeGreaterThan(0);
  }, 15000);

  it("shows Back to Home, 1-stream nudge, Clear uploaded files, and 50-row pagination for large pools", async () => {
    renderAppAt("/combine");
    await screen.findByRole("heading", { name: "Combine Parallel Classes" });

    // 1. Back link says Back to Home and 1-stream nudge shows while only workspace stream is active
    expect(screen.getByRole("link", { name: /Back to Home/i })).toHaveAttribute("href", "/");
    expect(
      screen.getByText(/Add at least one more \.repota backup above to compare parallel streams/i),
    ).toBeInTheDocument();

    // 2. Upload a 64-student backup -> 65 pooled students triggers 50-row pagination
    const sixtyFourStudents = Array.from({ length: 64 }, (_, idx) =>
      makeStudent(
        `pool-${idx + 1}`,
        `Scholar ${String(idx + 1).padStart(2, "0")}`,
        "JHS 1B",
        fullScores(60 + (idx % 30)),
        idx % 2 === 0 ? "Female" : "Male",
      ),
    );
    const largeBackup = await makeRepotaFile(
      "JHS1B_Large.repota",
      sixtyFourStudents,
      makeJhsSettings({ className: "JHS 1B" }),
    );

    const fileInput = screen.getByLabelText("Upload .repota or JSON backup files");
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [largeBackup] } });
    });

    expect(await screen.findByText(/Showing 1–50 of 65 students/i)).toBeInTheDocument();
    expect(screen.getByText(/Page 1 of 2/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Next/i }));
    expect(screen.getByText(/Showing 51–65 of 65 students/i)).toBeInTheDocument();
    expect(screen.getByText(/Page 2 of 2/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Show all 65/i }));
    expect(screen.getByText(/Showing 1–65 of 65 students/i)).toBeInTheDocument();

    // 3. Clear uploaded files returns cleanly to single workspace stream
    fireEvent.click(screen.getByRole("button", { name: /Clear uploaded files/i }));
    expect(
      screen.getByText(/Add at least one more \.repota backup above to compare parallel streams/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Clear uploaded files/i })).not.toBeInTheDocument();
  }, 15000);

  it("keeps accept='.repota,.json' on desktop and omits accept on iOS so .repota files stay selectable", async () => {
    const originalUserAgent = navigator.userAgent;
    try {
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/135.0.0.0 Safari/537.36",
      });
      const desktopView = renderAppAt("/combine");
      const desktopInput = await screen.findByLabelText("Upload .repota or JSON backup files");
      expect(desktopInput).toHaveAttribute("accept", ".repota,.json");
      desktopView.unmount();

      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
      });
      renderAppAt("/combine");
      const iosInput = await screen.findByLabelText("Upload .repota or JSON backup files");
      expect(iosInput).not.toHaveAttribute("accept");
    } finally {
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value: originalUserAgent,
      });
    }
  });
});
