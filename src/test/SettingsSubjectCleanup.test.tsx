import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

const toastMock = vi.hoisted(() => ({
  showToast: vi.fn(),
}));

vi.mock("../hooks/useToast", () => ({
  useToast: () => toastMock,
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: { children: ReactNode }) => <a {...props}>{children}</a>,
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

vi.mock("posthog-js", () => ({
  default: {
    capture: vi.fn(),
  },
}));

vi.mock("../utils/dataProtection", () => ({
  createBackupHeartbeat: storage.createBackupHeartbeat,
  requestPersistentStorage: vi.fn(),
  detectDataLoss: vi.fn(() => false),
  getTimeSinceBackup: vi.fn(() => null),
}));

import { DataGate } from "../components/DataGate";
import { AcademicSessionSection } from "../components/settings/AcademicSessionSection";
import { DEFAULT_SUBJECTS } from "../constants/defaultSubjects";
import { SchoolProvider } from "../context/SchoolContext";
import {
  pruneSubjectComponentMapForLevel,
  reconcileStudentsForLevelChange,
  removeSubjectFromStudents,
} from "../context/school/schoolStudentMutations";
import { SettingsFormProvider } from "../context/SettingsFormContext";
import { useSchoolStudents } from "../hooks/useSchoolData";

const primarySettings: SchoolSettings = {
  schoolName: "Accra Primary School",
  className: "Class 6",
  academicYear: "2025/2026",
  term: "First Term",
  level: "PRIMARY",
  schoolType: "STANDARD",
  classScoreMax: 30,
  examScoreMax: 70,
  defaultSubjects: [...DEFAULT_SUBJECTS.PRIMARY],
  examType: "TERMLY",
  subjectComponentMap: {
    Mathematics: [{ name: "CAT 1", maxScore: 20, category: "CAT" }],
    History: [{ name: "Project", maxScore: 20, category: "PROJECT" }],
  },
};

const primaryStudent: StudentRecord = {
  id: "stu-1",
  name: "Abena Primary",
  className: "Class 6",
  gender: "Female",
  subjects: [
    { id: "s1", name: "English Language", classScore: 25, examScore: 55 },
    {
      id: "s2",
      name: "Mathematics",
      classScore: 24,
      examScore: 50,
      classScoreComponents: [{ id: "c1", name: "CAT 1", score: 16, maxScore: 20, category: "CAT" }],
    },
    { id: "s3", name: "Science", classScore: 22, examScore: 48 },
    { id: "s4", name: "History", classScore: 20, examScore: 45 },
    { id: "s5", name: "RME", classScore: 26, examScore: 60 },
    { id: "s6", name: "Creative Arts", classScore: 21, examScore: 49 },
    { id: "s7", name: "Computing", classScore: 23, examScore: 52 },
    { id: "s8", name: "Ghanaian Language", classScore: 24, examScore: 54 },
  ],
};

function StudentSubjectsProbe() {
  const students = useSchoolStudents();
  return (
    <div data-testid="student-subjects-probe">
      {students.map((s) => `${s.name}:${s.subjects.map((sub) => sub.name).join(",")}`).join("|")}
    </div>
  );
}

describe("Settings subject cleanup on level change & subject deletion", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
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
        return { status: "found", value: [primaryStudent] };
      }
      if (key === "ges_v1_settings") {
        return { status: "found", value: primarySettings };
      }
      return { status: "empty" };
    });
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("reconcileStudentsForLevelChange drops old Primary subjects, adds JHS defaults, and preserves shared & JHS-SHS core scores", () => {
    const jhsStudents = reconcileStudentsForLevelChange(
      [primaryStudent],
      DEFAULT_SUBJECTS.JHS,
      {
        examType: "TERMLY",
        subjectComponentMap: pruneSubjectComponentMapForLevel(
          primarySettings.subjectComponentMap,
          DEFAULT_SUBJECTS.JHS,
        ),
      },
    );

    const names = jhsStudents[0].subjects.map((s) => s.name);
    expect(names).toEqual(DEFAULT_SUBJECTS.JHS);
    expect(names).not.toContain("History");
    expect(names).not.toContain("Creative Arts");
    expect(jhsStudents[0].subjects.find((s) => s.name === "Mathematics")?.examScore).toBe(50);
    expect(
      jhsStudents[0].subjects.find((s) => s.name === "Mathematics")?.classScoreComponents?.[0]
        .score,
    ).toBe(16);
    expect(jhsStudents[0].subjects.find((s) => s.name === "Social Studies")?.classScore).toBe(0);

    // JHS -> SHS carries Mathematics -> Core Mathematics and Science -> Integrated Science
    const shsMap = pruneSubjectComponentMapForLevel(
      primarySettings.subjectComponentMap,
      DEFAULT_SUBJECTS.SHS,
    );
    expect(shsMap["Core Mathematics"]).toHaveLength(1);
    const shsStudents = reconcileStudentsForLevelChange(jhsStudents, DEFAULT_SUBJECTS.SHS, {
      examType: "TERMLY",
      subjectComponentMap: shsMap,
    });
    expect(shsStudents[0].subjects.map((s) => s.name)).toEqual(DEFAULT_SUBJECTS.SHS);
    expect(shsStudents[0].subjects.find((s) => s.name === "Core Mathematics")?.examScore).toBe(50);
    expect(shsStudents[0].subjects.find((s) => s.name === "Integrated Science")?.examScore).toBe(
      48,
    );
  });

  it("removeSubjectFromStudents removes only the named subject without mutating inputs", () => {
    const before = JSON.stringify(primaryStudent);
    const { nextStudents, affectedCount } = removeSubjectFromStudents([primaryStudent], "History");
    expect(JSON.stringify(primaryStudent)).toBe(before);
    expect(affectedCount).toBe(1);
    expect(nextStudents[0].subjects.some((s) => s.name === "History")).toBe(false);
    expect(nextStudents[0].subjects).toHaveLength(7);
  });

  it("reconciles students automatically in Settings UI when changing level from PRIMARY to JHS", async () => {
    render(
      <SchoolProvider>
        <DataGate>
          <SettingsFormProvider>
            <AcademicSessionSection />
            <StudentSubjectsProbe />
          </SettingsFormProvider>
        </DataGate>
      </SchoolProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("student-subjects-probe").textContent).toContain("History"),
    );

    fireEvent.click(screen.getByRole("button", { name: "JHS" }));
    expect(
      screen.getByText(/updates all 1 existing student/i),
    ).toBeInTheDocument();

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Yes, Change Level" }));
    });

    await waitFor(() => {
      const probeText = screen.getByTestId("student-subjects-probe").textContent ?? "";
      expect(probeText).not.toContain("History");
      expect(probeText).not.toContain("Creative Arts,");
      expect(probeText).toContain("Social Studies");
      expect(probeText).toContain("Career Technology");
    });
  });

  it("cascades single-subject deletion to students when checked and preserves them when unchecked", async () => {
    render(
      <SchoolProvider>
        <DataGate>
          <SettingsFormProvider>
            <AcademicSessionSection />
            <StudentSubjectsProbe />
          </SettingsFormProvider>
        </DataGate>
      </SchoolProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("student-subjects-probe").textContent).toContain("History"),
    );

    // 1. Delete Creative Arts with checkbox unchecked -> student keeps Creative Arts
    fireEvent.click(screen.getByRole("button", { name: /Remove Creative Arts/i }));
    const checkbox = screen.getByLabelText(/Also remove from all 1 existing student/i);
    expect(checkbox).toBeChecked();
    expect(screen.getByText(/1 student already has scores entered in this subject/i)).toBeInTheDocument();
    fireEvent.click(checkbox);
    expect(checkbox).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Yes, Delete Subject" }));

    expect(screen.getByTestId("student-subjects-probe").textContent).toContain("Creative Arts");

    // 2. Delete History with default checked -> student loses History
    fireEvent.click(screen.getByRole("button", { name: /Remove History/i }));
    expect(screen.getByLabelText(/Also remove from all 1 existing student/i)).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Yes, Delete Subject" }));

    await waitFor(() => {
      expect(screen.getByTestId("student-subjects-probe").textContent).not.toContain("History");
    });
  });

  it("includes Our World Our People in Primary defaults and preserves scores across KG -> PRIMARY", () => {
    expect(DEFAULT_SUBJECTS.PRIMARY).toContain("Our World Our People");

    const kgStudent: StudentRecord = {
      id: "stu-kg",
      name: "Ama KG",
      className: "KG 2",
      gender: "Female",
      subjects: [
        { id: "k1", name: "Numeracy", classScore: 30, examScore: 50 },
        { id: "k2", name: "Literacy", classScore: 28, examScore: 52 },
        { id: "k3", name: "Creative Arts", classScore: 25, examScore: 45 },
        { id: "k4", name: "Our World Our People", classScore: 27, examScore: 54 },
      ],
    };

    const primaryStudents = reconcileStudentsForLevelChange(
      [kgStudent],
      DEFAULT_SUBJECTS.PRIMARY,
      { examType: "TERMLY" },
    );

    expect(primaryStudents[0].subjects.map((s) => s.name)).toEqual(DEFAULT_SUBJECTS.PRIMARY);
    expect(
      primaryStudents[0].subjects.find((s) => s.name === "Our World Our People")?.examScore,
    ).toBe(54);

    const jhsStudents = reconcileStudentsForLevelChange(primaryStudents, DEFAULT_SUBJECTS.JHS, {
      examType: "TERMLY",
    });
    expect(jhsStudents[0].subjects.map((s) => s.name)).not.toContain("Our World Our People");
  });
});
