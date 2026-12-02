import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../constants/defaultSettings";
import { SchoolContext, type SchoolContextType } from "../context/SchoolContextDefinition";
import { Analytics } from "../pages/Analytics";
import type { ProcessedStudent, SchoolSettings, StudentRecord } from "../types";
import { createBackupPayload } from "../utils/backupValidation";
import { encryptAppSealedBackup, encryptBackupFile } from "../utils/fileEncryption";
import { processStudent } from "../utils/gradeCalculator";

const analyticsMock = vi.hoisted(() => ({
  captureEvent: vi.fn(),
}));

const downloadMock = vi.hoisted(() => ({
  downloadBlob: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("../utils/analytics", async () => {
  const actual = await vi.importActual<typeof import("../utils/analytics")>("../utils/analytics");
  return {
    ...actual,
    captureEvent: analyticsMock.captureEvent,
  };
});

vi.mock("../utils/fileDownload", () => ({
  downloadBlob: downloadMock.downloadBlob,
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
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
  LabelList: () => null,
  ReferenceLine: () => null,
}));

const currentSettings: SchoolSettings = {
  ...DEFAULT_SETTINGS,
  schoolName: "Heritage Model JHS",
  className: "JHS 2A",
  academicYear: "2025/2026",
  term: "Second Term",
  level: "JHS",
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
};

function makeScores(total: number): StudentRecord["subjects"] {
  const cls = Math.min(30, Math.round(total * 0.3));
  const exm = Math.max(0, total - cls);
  return currentSettings.defaultSubjects.map((name, idx) => ({
    id: `sub-${idx}-${total}`,
    name,
    classScore: cls,
    examScore: exm,
  }));
}

function makeStudent(
  id: string,
  name: string,
  total: number,
  gender: "Male" | "Female" = "Female",
): StudentRecord {
  return {
    id,
    name,
    className: "JHS 2A",
    gender,
    subjects: makeScores(total),
  };
}

const currentRawStudents: StudentRecord[] = [
  makeStudent("s1", "Ama Serwaa", 88, "Female"),
  makeStudent("s2", "Kofi Mensah", 42, "Male"),
  makeStudent("c-only", "New Student Akua", 76, "Female"),
];

const baselineRawStudents: StudentRecord[] = [
  makeStudent("s1", "Ama Serwaa", 72, "Female"),
  makeStudent("s2", "Kofi Mensah", 62, "Male"),
  makeStudent("b-only", "Transferred Student Yaw", 68, "Male"),
];

const baselineSettings: SchoolSettings = {
  ...currentSettings,
  term: "First Term",
};

function renderAnalyticsWithContext(overrideCtx: Partial<SchoolContextType> = {}) {
  const processed: ProcessedStudent[] = currentRawStudents.map((s) =>
    processStudent(s, currentSettings.level),
  );
  const importBackupData = vi.fn();
  const ctx = {
    students: processed,
    settings: currentSettings,
    importBackupData,
    ...overrideCtx,
  } as unknown as SchoolContextType;

  return {
    importBackupData,
    ...render(
      <SchoolContext.Provider value={ctx}>
        <Analytics />
      </SchoolContext.Provider>,
    ),
  };
}

describe("AnalyticsCompareTab", () => {
  beforeEach(() => {
    analyticsMock.captureEvent.mockClear();
    downloadMock.downloadBlob.mockClear();
  });

  it("hides FilterPanel on the Compare tab and loads an app-sealed .repota baseline strictly in-memory", async () => {
    const user = userEvent.setup();
    const { importBackupData } = renderAnalyticsWithContext();

    // Filters visible initially on Overview
    expect(screen.getByDisplayValue("All Students")).toBeInTheDocument();

    // Switch to Compare tab
    await user.click(screen.getByRole("tab", { name: /Compare/i }));

    expect(screen.queryByDisplayValue("All Students")).not.toBeInTheDocument();
    expect(
      screen.getByText(/Drop a baseline \.repota or JSON backup file here/i),
    ).toBeInTheDocument();

    // Upload app-sealed .repota baseline
    const payload = createBackupPayload(baselineRawStudents, baselineSettings);
    const sealed = await encryptAppSealedBackup(payload);
    const file = new File([JSON.stringify(sealed)], "jhs2a_term1.repota", {
      type: "application/octet-stream",
    });

    const input = screen.getByLabelText(/Upload baseline \.repota or JSON backup file/i);
    await user.upload(input, file);

    // Baseline & Current cards + KPI deltas rendered
    expect(await screen.findByText(/Subject Score Change/i)).toBeInTheDocument();
    expect(screen.getByText(/First Term/i)).toBeInTheDocument();
    expect(screen.getByTestId("recharts-bar")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Most Improved \(1\)/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Declining \/ At-Risk \(1\)/i })).toBeInTheDocument();
    expect(screen.getByText("Ama Serwaa")).toBeInTheDocument();
    expect(screen.getByText("Kofi Mensah")).toBeInTheDocument();

    // Never mutates workspace storage
    expect(importBackupData).not.toHaveBeenCalled();

    // Export Comparison CSV triggers download and zero-PII event
    await user.click(screen.getByRole("button", { name: /Export Comparison CSV/i }));
    expect(downloadMock.downloadBlob).toHaveBeenCalledTimes(1);
    const [, exportedName] = downloadMock.downloadBlob.mock.calls[0];
    expect(exportedName).toMatch(/^Comparison_JHS_2A_.*\.csv$/);
    expect(analyticsMock.captureEvent).toHaveBeenCalledWith("Class_Tool_Used", {
      tool: "term_comparison_csv_export",
      students_count: 3,
      school_level: "JHS",
    });
  });

  it("prompts for password on encrypted .repota baselines, shows error on wrong password, and unlocks on correct password", async () => {
    const user = userEvent.setup();
    renderAnalyticsWithContext();

    await user.click(screen.getByRole("tab", { name: /Compare/i }));

    const payload = createBackupPayload(baselineRawStudents, baselineSettings);
    const encrypted = await encryptBackupFile(payload, "secret-123", "Staff room code");
    const file = new File([JSON.stringify(encrypted)], "locked_term1.repota", {
      type: "application/octet-stream",
    });

    const input = screen.getByLabelText(/Upload baseline \.repota or JSON backup file/i);
    await user.upload(input, file);

    expect(await screen.findByText(/Password-Protected Baseline Backup/i)).toBeInTheDocument();
    expect(screen.getByText(/Hint: Staff room code/i)).toBeInTheDocument();

    const passwordInput = screen.getByLabelText(/Baseline backup password/i);
    await user.type(passwordInput, "wrong-pass");
    await user.click(screen.getByRole("button", { name: /^Unlock$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Incorrect password|failed/i)).toBeInTheDocument();
    });

    await user.clear(passwordInput);
    await user.type(passwordInput, "secret-123");
    await user.click(screen.getByRole("button", { name: /^Unlock$/i }));

    expect(await screen.findByText(/Subject Score Change/i)).toBeInTheDocument();
    expect(screen.getByText("Ama Serwaa")).toBeInTheDocument();
  });

  it("supports collapsible New / Left manual pairing, unpairing, and Aggregate / Longitudinal mode switching", async () => {
    const user = userEvent.setup();
    renderAnalyticsWithContext();

    await user.click(screen.getByRole("tab", { name: /Compare/i }));

    const payload = createBackupPayload(baselineRawStudents, baselineSettings);
    const file = new File([JSON.stringify(payload)], "term1.json", {
      type: "application/json",
    });

    const input = screen.getByLabelText(/Upload baseline \.repota or JSON backup file/i);
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText(/New \/ Left & Manual Pairing/i)).toBeInTheDocument();
    expect(screen.getByText(/New in current \(1\) • Left from baseline \(1\)/i)).toBeInTheDocument();

    // Expand New / Left panel
    await user.click(screen.getByRole("button", { name: /New \/ Left & Manual Pairing/i }));

    expect(screen.getByText("New Student Akua")).toBeInTheDocument();
    expect(screen.getByText("Transferred Student Yaw")).toBeInTheDocument();

    // Manually pair baseline "Transferred Student Yaw" (68%) with current "New Student Akua" (76%)
    await user.selectOptions(
      screen.getByLabelText(/Select unmatched baseline student/i),
      "b-only",
    );
    await user.selectOptions(
      screen.getByLabelText(/Select unmatched current student/i),
      "c-only",
    );
    await user.click(screen.getByRole("button", { name: /Pair Students/i }));

    // Now Most Improved increases to 2 and New / Left drops to 0 / 0
    expect(screen.getByRole("heading", { name: /Most Improved \(2\)/i })).toBeInTheDocument();
    expect(screen.getByText(/New in current \(0\) • Left from baseline \(0\)/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Unpair/i })).toBeInTheDocument();

    // Unpair restores them back to New / Left
    await user.click(screen.getByRole("button", { name: /Unpair/i }));
    expect(screen.getByRole("heading", { name: /Most Improved \(1\)/i })).toBeInTheDocument();
    expect(screen.getByText(/New in current \(1\) • Left from baseline \(1\)/i)).toBeInTheDocument();

    // Switch to Class / YoY Aggregate mode hides longitudinal student tables
    await user.click(screen.getByRole("button", { name: /Class \/ YoY Aggregate/i }));
    expect(screen.queryByText(/Longitudinal Cohort Tracking/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Subject Performance Breakdown/i)).toBeInTheDocument();

    // Switch back to Longitudinal restores cohort tracking
    await user.click(screen.getByRole("button", { name: /Longitudinal \(Same Cohort\)/i }));
    expect(screen.getByText(/Longitudinal Cohort Tracking/i)).toBeInTheDocument();
  });

  it("resets header subtitle to full class, hides single-class Export CSV on Compare, sets scope='col' on table headers, and resets demo exclusion when swapping files", async () => {
    const user = userEvent.setup();
    renderAnalyticsWithContext();

    // Apply Female filter on Overview (1 of 3 students)
    await user.selectOptions(screen.getByDisplayValue("All Students"), "Female");
    expect(screen.getByText(/2 of 3 students/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Export CSV/i })).toBeInTheDocument();

    // Switch to Compare: subtitle reflects full class and single-class Export CSV is hidden
    await user.click(screen.getByRole("tab", { name: /Compare/i }));
    expect(screen.getByText(/3 students \(full class comparison\)/i)).toBeInTheDocument();
    expect(screen.queryByTitle("Export analytics data as CSV")).not.toBeInTheDocument();

    // Load a baseline containing a demo student alongside real students -> Exclude demo checkbox appears
    const mixedBaseline = [
      ...baselineRawStudents,
      makeStudent("demo-1", "Demo Baseline", 90, "Female"),
    ];
    const mixedFile = new File(
      [JSON.stringify(createBackupPayload(mixedBaseline, baselineSettings))],
      "mixed_term1.json",
      { type: "application/json" },
    );
    const input = screen.getByLabelText(/Upload baseline \.repota or JSON backup file/i);
    fireEvent.change(input, { target: { files: [mixedFile] } });

    expect(await screen.findByText(/Subject Score Change/i)).toBeInTheDocument();
    const excludeCheckbox = screen.getByRole("checkbox", { name: /Exclude demo students/i });
    await user.click(excludeCheckbox);
    expect(excludeCheckbox).toBeChecked();

    // Every <th> across Compare tables has scope="col"
    const headers = screen.getAllByRole("columnheader");
    expect(headers.length).toBeGreaterThan(0);
    for (const th of headers) {
      expect(th).toHaveAttribute("scope", "col");
    }

    // Swapping to a new baseline without demo students resets excludeDemoStudents to false
    const cleanFile = new File(
      [JSON.stringify(createBackupPayload(baselineRawStudents, baselineSettings))],
      "clean_term1.json",
      { type: "application/json" },
    );
    const changeInput = screen.getByLabelText(/Upload baseline \.repota or JSON backup file/i);
    fireEvent.change(changeInput, { target: { files: [cleanFile] } });

    await waitFor(() => {
      expect(screen.queryByRole("checkbox", { name: /Exclude demo students/i })).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Baseline Backup/i)).toBeInTheDocument();
  });

  it("supports opt-in pending student comparison, searchable All Matched Students table, and inline GES alias visibility", async () => {
    const user = userEvent.setup();

    // Current class has a pending student (missing Computing) while Ama & Kofi are complete
    const pendingCurrent: ProcessedStudent[] = [
      processStudent(makeStudent("s1", "Ama Serwaa", 88, "Female"), currentSettings.level),
      processStudent(makeStudent("s2", "Kofi Mensah", 62, "Male"), currentSettings.level),
      processStudent(
        {
          id: "s-pending",
          name: "Yaw Pending",
          className: "JHS 2A",
          gender: "Male",
          subjects: makeScores(80).map((sub) =>
            sub.name === "Computing" ? { ...sub, classScore: 0, examScore: 0 } : sub,
          ),
        },
        currentSettings.level,
      ),
    ];

    renderAnalyticsWithContext({ students: pendingCurrent });
    await user.click(screen.getByRole("tab", { name: /Compare/i }));

    // Baseline uses "Maths" alias instead of "Mathematics" and includes Yaw Pending with lower scores
    const aliasBaseline: StudentRecord[] = [
      {
        ...makeStudent("s1", "Ama Serwaa", 72, "Female"),
        subjects: makeScores(72).map((sub) =>
          sub.name === "Mathematics" ? { ...sub, name: "Maths" } : sub,
        ),
      },
      {
        ...makeStudent("s2", "Kofi Mensah", 62, "Male"),
        subjects: makeScores(62).map((sub) =>
          sub.name === "Mathematics" ? { ...sub, name: "Maths" } : sub,
        ),
      },
      {
        ...makeStudent("s-pending", "Yaw Pending", 60, "Male"),
        subjects: makeScores(60).map((sub) =>
          sub.name === "Mathematics" ? { ...sub, name: "Maths" } : sub,
        ),
      },
    ];

    const aliasBaselineSettings: SchoolSettings = {
      ...baselineSettings,
      defaultSubjects: ["English Language", "Maths", "Science", "Social Studies", "RME", "Computing"],
    };

    const file = new File(
      [JSON.stringify(createBackupPayload(aliasBaseline, aliasBaselineSettings))],
      "alias_pending.json",
      { type: "application/json" },
    );
    const input = screen.getByLabelText(/Upload baseline \.repota or JSON backup file/i);
    fireEvent.change(input, { target: { files: [file] } });

    // Inline auto-aligned GES alias text shown
    expect(await screen.findByText(/Auto-aligned GES aliases:/i)).toBeInTheDocument();
    expect(screen.getByText(/Maths → Mathematics/i)).toBeInTheDocument();

    // Initially only Ama is in Most Improved (Yaw Pending is excluded by default)
    expect(screen.getByRole("heading", { name: /Most Improved \(1\)/i })).toBeInTheDocument();

    // Opt in to comparing pending students on shared scored subjects
    const pendingToggle = screen.getByRole("checkbox", {
      name: /Include pending students/i,
    });
    await user.click(pendingToggle);

    expect(screen.getByRole("heading", { name: /Most Improved \(2\)/i })).toBeInTheDocument();
    expect(screen.getByText("Yaw Pending")).toBeInTheDocument();
    expect(screen.getByText("Pending (shared)")).toBeInTheDocument();

    // Expand collapsible All Matched Students card, check match-method badge, and search
    await user.click(screen.getByRole("button", { name: /All Matched Students/i }));
    expect(screen.getAllByText("Student ID").length).toBeGreaterThanOrEqual(3);

    const searchInput = screen.getByLabelText(/Search matched students/i);
    await user.type(searchInput, "Ama");
    const matchedCard = screen.getByRole("button", { name: /All Matched Students/i }).parentElement!;
    expect(within(matchedCard).getByText("Ama Serwaa")).toBeInTheDocument();
    expect(within(matchedCard).queryByText("Kofi Mensah")).not.toBeInTheDocument();
    expect(within(matchedCard).queryByText("Yaw Pending")).not.toBeInTheDocument();
  });

  it("keeps accept='.repota,.json' on desktop and omits accept on iOS so .repota files stay selectable", async () => {
    const user = userEvent.setup();
    const originalUserAgent = navigator.userAgent;
    try {
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/135.0.0.0 Safari/537.36",
      });
      const desktopView = renderAnalyticsWithContext();
      await user.click(screen.getByRole("tab", { name: /Compare/i }));
      const desktopInput = screen.getByLabelText(/Upload baseline \.repota or JSON backup file/i);
      expect(desktopInput).toHaveAttribute("accept", ".repota,.json");
      desktopView.unmount();

      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
      });
      renderAnalyticsWithContext();
      await user.click(screen.getByRole("tab", { name: /Compare/i }));
      const iosInput = screen.getByLabelText(/Upload baseline \.repota or JSON backup file/i);
      expect(iosInput).not.toHaveAttribute("accept");
    } finally {
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value: originalUserAgent,
      });
    }
  });
});
