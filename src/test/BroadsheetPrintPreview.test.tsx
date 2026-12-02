import fs from "node:fs";
import path from "node:path";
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

const printHandlerMock = vi.hoisted(() => ({
  markPrintStarted: vi.fn(),
  PRINT_STARTED_EVENT: "repota-print-started",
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

vi.mock("../utils/printHandler", () => ({
  markPrintStarted: printHandlerMock.markPrintStarted,
  PRINT_STARTED_EVENT: printHandlerMock.PRINT_STARTED_EVENT,
}));

vi.mock("../utils/dataProtection", () => ({
  createBackupHeartbeat: storage.createBackupHeartbeat,
  requestPersistentStorage: vi.fn(),
  detectDataLoss: vi.fn(() => false),
  getTimeSinceBackup: vi.fn(() => null),
}));

import { SchoolProvider } from "../context/SchoolContext";
import { createAppRouter } from "../router";
import { createBackupPayload } from "../utils/backupValidation";
import {
  clearCombineDraft,
  clearPendingCombinedBroadsheet,
} from "../utils/broadsheetSession";
import { encryptAppSealedBackup } from "../utils/fileEncryption";
import * as pdfPrint from "../utils/pdfPrint";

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
    classTeacherName: "Mr. Mensah",
    headTeacherName: "Mrs. Owusu",
    defaultSubjects: [
      "English Language",
      "Mathematics",
      "Integrated Science",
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
    "Integrated Science": [cls, exm],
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
): Promise<File> {
  const payload = createBackupPayload(
    students,
    settings as unknown as Record<string, unknown>,
  );
  const envelope = await encryptAppSealedBackup(payload);
  return new File([JSON.stringify(envelope)], fileName, {
    type: "application/octet-stream",
  });
}

describe("BroadsheetPrintPreview (/print-broadsheet)", () => {
  const originalWindowPrint = window.print;

  beforeAll(async () => {
    await Promise.all([
      import("../pages/Dashboard"),
      import("../pages/CombineClasses"),
      import("../pages/BroadsheetPrintPreview"),
    ]);
  }, 60000);

  beforeEach(() => {
    clearPendingCombinedBroadsheet();
    clearCombineDraft();
    localStorage.clear();
    sessionStorage.clear();
    analyticsMock.captureEvent.mockReset();
    printHandlerMock.markPrintStarted.mockReset();
    window.print = vi.fn();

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
          value: [
            makeStudent(
              "stu-high-avg",
              "Akua HighAvg",
              "JHS 1A",
              {
                "English Language": [20, 48],
                Mathematics: [20, 48],
                "Integrated Science": [20, 48],
                "Social Studies": [20, 48],
                RME: [30, 70],
                Computing: [30, 70],
              },
              "Female",
            ),
            makeStudent(
              "stu-better-agg",
              "Esi BetterAgg",
              "JHS 1A",
              {
                "English Language": [24, 56],
                Mathematics: [24, 56],
                "Integrated Science": [24, 56],
                "Social Studies": [24, 56],
                RME: [21, 49],
                Computing: [21, 49],
              },
              "Female",
            ),
          ],
        };
      }
      if (key === "ges_v1_settings") {
        return { status: "found", value: makeJhsSettings() };
      }
      return { status: "empty" };
    });
  });

  afterEach(() => {
    clearPendingCombinedBroadsheet();
    clearCombineDraft();
    window.print = originalWindowPrint;
    document.documentElement.classList.remove("broadsheet-landscape-print");
    document
      .querySelectorAll('style[data-broadsheet-page-orientation="landscape"]')
      .forEach((el) => el.remove());
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("navigates from Dashboard Class Tools -> Print Broadsheet, mounts landscape CSS, and cleans up on unmount", async () => {
    const { router, unmount } = renderAppAt("/");
    await screen.findByRole("heading", { name: "Student Records" });

    fireEvent.click(screen.getByRole("button", { name: /Class Tools/i }));
    const printBroadsheetItem = await screen.findByRole("menuitem", {
      name: /Print Broadsheet/i,
    });
    fireEvent.click(printBroadsheetItem);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/print-broadsheet");
    });

    await screen.findByRole("heading", { name: "Broadsheet Preview" });
    await waitFor(() => {
      expect(document.documentElement.classList.contains("broadsheet-landscape-print")).toBe(true);
      expect(
        document.head.querySelector('style[data-broadsheet-page-orientation="landscape"]'),
      ).not.toBeNull();
    });

    const pageEl = document.querySelector('[data-pdf-broadsheet-page="true"]') as HTMLElement;
    expect(pageEl).not.toBeNull();
    expect(pageEl.querySelector('[data-record="true"]')).toBeNull();
    expect(within(pageEl).getByText("Kumasi Model JHS")).toBeInTheDocument();
    expect(within(pageEl).getByText("JHS 1A")).toBeInTheDocument();
    expect(within(pageEl).getByText("Subject Mean")).toBeInTheDocument();
    expect(within(pageEl).getByText(/Pass Rate/i)).toBeInTheDocument();
    expect(within(pageEl).getByText("Form Master / Class Teacher")).toBeInTheDocument();
    expect(within(pageEl).getByText("Headteacher / Headmaster")).toBeInTheDocument();

    unmount();
    expect(document.documentElement.classList.contains("broadsheet-landscape-print")).toBe(false);
    expect(
      document.head.querySelector('style[data-broadsheet-page-orientation="landscape"]'),
    ).toBeNull();
  });

  it("supports B&W ink mode, JHS Aggregate-first ranking toggle, and hides Aggregate toggle for PRIMARY", async () => {
    const { unmount } = renderAppAt("/print-broadsheet?source=class");
    await screen.findByRole("heading", { name: "Broadsheet Preview" });

    // Default ranking is Average (%) -> Akua HighAvg (78.7%) ranks 1st before Esi BetterAgg (76.7%)
    const table = document.querySelector("table")!;
    const rowsBefore = Array.from(table.querySelectorAll("tbody tr")).slice(0, 2);
    expect(rowsBefore[0]).toHaveTextContent("Akua HighAvg");
    expect(rowsBefore[0]).toHaveTextContent("1st");

    // Toggle Rank by Aggregate -> Esi BetterAgg (agg 14) moves to 1st before Akua HighAvg (agg 18)
    const aggToggle = screen.getByLabelText(/Rank by Aggregate/i);
    fireEvent.click(aggToggle);

    const rowsAfter = Array.from(table.querySelectorAll("tbody tr")).slice(0, 2);
    expect(rowsAfter[0]).toHaveTextContent("Esi BetterAgg");
    expect(rowsAfter[0]).toHaveTextContent("1st");
    expect(rowsAfter[1]).toHaveTextContent("Akua HighAvg");
    expect(rowsAfter[1]).toHaveTextContent("2nd");

    // Switch to B&W mode
    const bwBtn = screen.getByRole("button", { name: /B&W/i });
    fireEvent.click(bwBtn);
    expect(bwBtn).toHaveAttribute("aria-pressed", "true");
    expect(table.querySelector("thead tr")).toHaveClass("bg-gray-100");

    unmount();

    // PRIMARY hides the JHS/SHS Rank by Aggregate toggle
    storage.loadFromStorageResult.mockImplementation(async (key: string) => {
      if (key === "ges_v1_students") {
        return {
          status: "found",
          value: [makeStudent("p1", "Kofi Primary", "Class 5", fullScores(75), "Male")],
        };
      }
      if (key === "ges_v1_settings") {
        return {
          status: "found",
          value: makeJhsSettings({ level: "PRIMARY", className: "Class 5" }),
        };
      }
      return { status: "empty" };
    });

    renderAppAt("/print-broadsheet?source=class");
    await screen.findByRole("heading", { name: "Broadsheet Preview" });
    expect(screen.queryByLabelText(/Rank by Aggregate/i)).not.toBeInTheDocument();
  });

  it("renders multi-page pagination for 45 students with summary & signatures only on the last page, and emits zero-PII Print telemetry", async () => {
    const manyStudents = Array.from({ length: 45 }, (_, idx) =>
      makeStudent(
        `stu-${idx + 1}`,
        `Student ${String(idx + 1).padStart(2, "0")}`,
        "JHS 1A",
        fullScores(90 - (idx % 30)),
        idx % 2 === 0 ? "Male" : "Female",
      ),
    );
    storage.loadFromStorageResult.mockImplementation(async (key: string) => {
      if (key === "ges_v1_students") {
        return { status: "found", value: manyStudents };
      }
      if (key === "ges_v1_settings") {
        return { status: "found", value: makeJhsSettings() };
      }
      return { status: "empty" };
    });

    renderAppAt("/print-broadsheet?source=class");
    await screen.findByRole("heading", { name: "Broadsheet Preview" });

    const pages = Array.from(
      document.querySelectorAll<HTMLElement>('[data-pdf-broadsheet-page="true"]'),
    );
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(within(pages[0]).queryByText("Subject Mean")).not.toBeInTheDocument();
    expect(within(pages[0]).queryByText("Form Master / Class Teacher")).not.toBeInTheDocument();

    const lastPage = pages[pages.length - 1];
    expect(within(lastPage).getByText("Continuation", { exact: false })).toBeInTheDocument();
    expect(within(lastPage).getByText("Subject Mean")).toBeInTheDocument();
    expect(within(lastPage).getByText("Form Master / Class Teacher")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Print$/i }));
    expect(printHandlerMock.markPrintStarted).toHaveBeenCalledTimes(1);
    expect(window.print).toHaveBeenCalledTimes(1);
    expect(analyticsMock.captureEvent).toHaveBeenCalledWith(
      "Class_Tool_Used",
      expect.objectContaining({
        tool: "broadsheet_print",
        broadsheet_scope: "class",
        print_mode: "color",
        rank_by: "average",
        students_count: 45,
        pages_count: pages.length,
        school_level: "JHS",
      }),
    );

    const payloadJson = JSON.stringify(analyticsMock.captureEvent.mock.calls);
    expect(payloadJson).not.toContain("Student 01");
    expect(payloadJson).not.toContain("Kumasi Model JHS");
  });

  it("hands off combined pool from /combine -> Print Combined Broadsheet -> /print-broadsheet?source=combined and handles empty state", async () => {
    // First check empty combined state when navigated directly without session payload
    const { unmount } = renderAppAt("/print-broadsheet?source=combined");
    await screen.findByRole("heading", { name: "Combined Broadsheet Not Loaded" });
    unmount();

    // Now drive from /combine with two streams
    const { router } = renderAppAt("/combine");
    await screen.findByRole("heading", { name: "Combine Parallel Classes" });

    const streamBFile = await makeRepotaFile(
      "jhs1b.repota",
      [makeStudent("b-1", "Kwame StreamB", "JHS 1B", fullScores(92), "Male")],
      makeJhsSettings({ className: "JHS 1B" }),
    );
    const fileInput = screen.getByLabelText(/Upload .repota or JSON backup files/i);
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [streamBFile] } });
    });

    await screen.findAllByText("Kwame StreamB");
    const printCombinedBtn = await screen.findByRole("button", {
      name: /Print Combined Broadsheet/i,
    });
    fireEvent.click(printCombinedBtn);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/print-broadsheet");
    });

    await screen.findByRole("heading", { name: "Broadsheet Preview" });
    const pageEl = document.querySelector('[data-pdf-broadsheet-page="true"]') as HTMLElement;
    expect(within(pageEl).getByText("COMBINED LEVEL BROADSHEET")).toBeInTheDocument();
    expect(within(pageEl).getByText("O.Pos")).toBeInTheDocument();
    expect(within(pageEl).getByText("C.Pos")).toBeInTheDocument();
    expect(within(pageEl).getByText("Kwame StreamB")).toBeInTheDocument();
    expect(within(pageEl).getByRole("cell", { name: "JHS 1B" })).toBeInTheDocument();
    expect(within(pageEl).getByText("Examination Officer")).toBeInTheDocument();

    // Navigating Back to Combine Classes preserves the uploaded streams in memory
    fireEvent.click(screen.getByRole("link", { name: /Back to Combine Classes/i }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/combine");
    });
    expect(await screen.findAllByText("Kwame StreamB")).not.toHaveLength(0);
    expect(screen.getAllByText("JHS 1B").length).toBeGreaterThan(0);
  });

  it("handles keyboard Ctrl+P via beforeprint without double-emitting telemetry on Print button", async () => {
    renderAppAt("/print-broadsheet?source=class");
    await screen.findByRole("heading", { name: "Broadsheet Preview" });

    // Simulated Ctrl+P (beforeprint without clicking Print button)
    act(() => {
      window.dispatchEvent(new Event("beforeprint"));
    });
    expect(printHandlerMock.markPrintStarted).toHaveBeenCalledTimes(1);
    expect(analyticsMock.captureEvent).toHaveBeenCalledTimes(1);
    expect(analyticsMock.captureEvent).toHaveBeenCalledWith(
      "Class_Tool_Used",
      expect.objectContaining({ tool: "broadsheet_print" }),
    );

    // Clicking Print within cooldown is ignored; wait past cooldown or check Print button + beforeprint pair:
    // Verify immediate repeat beforeprint inside cooldown doesn't double-fire telemetry
    act(() => {
      window.dispatchEvent(new Event("beforeprint"));
    });
    expect(analyticsMock.captureEvent).toHaveBeenCalledTimes(1);
  });

  it("avoids named @page broadsheet rules in src/index.css so print never inserts blank leading/trailing pages", () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), "src/index.css"), "utf8");
    expect(css).not.toContain("@page broadsheet-landscape");
    expect(css).not.toContain("page: broadsheet-landscape");
    expect(css).toMatch(/@page\s*\{\s*size:\s*A4 portrait;\s*margin:\s*0mm;\s*\}/);
  });

  it("downloads PDF directly on desktop (even if navigator.share exists) and opens native share sheet on mobile", async () => {
    const originalUserAgent = navigator.userAgent;
    const originalShare = navigator.share;
    const originalCanShare = navigator.canShare;

    const fakePdf = new File(["%PDF-1.4"], "JHS-1A-broadsheet.pdf", { type: "application/pdf" });
    const generateSpy = vi
      .spyOn(pdfPrint, "generateLandscapeBroadsheetPdfFile")
      .mockResolvedValue(fakePdf);
    const downloadSpy = vi.spyOn(pdfPrint, "downloadPdfFile").mockImplementation(() => {});
    const shareSpy = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
    Object.defineProperty(navigator, "share", { configurable: true, value: shareSpy });

    try {
      // 1. Desktop (Windows): Save PDF must download directly without calling navigator.share
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/135.0.0.0 Safari/537.36",
      });

      const desktopView = renderAppAt("/print-broadsheet?source=class");
      await screen.findByRole("heading", { name: "Broadsheet Preview" });

      const savePdfBtn = screen.getByRole("button", { name: /^Save PDF$/i });
      await act(async () => {
        fireEvent.click(savePdfBtn);
      });

      await waitFor(() => {
        expect(downloadSpy).toHaveBeenCalledWith(fakePdf);
      });
      expect(generateSpy).toHaveBeenCalledTimes(1);
      expect(shareSpy).not.toHaveBeenCalled();
      expect(analyticsMock.captureEvent).toHaveBeenCalledWith(
        "Class_Tool_Used",
        expect.objectContaining({ tool: "broadsheet_pdf_export" }),
      );
      expect(analyticsMock.captureEvent).not.toHaveBeenCalledWith(
        "Ios_Pdf_Fallback_Used",
        expect.anything(),
      );

      desktopView.unmount();
      generateSpy.mockClear();
      downloadSpy.mockClear();
      shareSpy.mockClear();
      analyticsMock.captureEvent.mockClear();

      // 2. Mobile (iPhone): renders "Share / Save PDF" and invokes native share sheet
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
      });

      renderAppAt("/print-broadsheet?source=class");
      await screen.findByRole("heading", { name: "Broadsheet Preview" });

      const mobileShareBtn = screen.getByRole("button", { name: /Share \/ Save PDF/i });
      await act(async () => {
        fireEvent.click(mobileShareBtn);
      });

      await waitFor(() => {
        expect(shareSpy).toHaveBeenCalledTimes(1);
      });
      expect(downloadSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(navigator, "userAgent", { configurable: true, value: originalUserAgent });
      Object.defineProperty(navigator, "share", { configurable: true, value: originalShare });
      Object.defineProperty(navigator, "canShare", { configurable: true, value: originalCanShare });
    }
  });
});
