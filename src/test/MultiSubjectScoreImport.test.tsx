import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../constants/defaultSettings";
import { SchoolContext, type SchoolContextType } from "../context/SchoolContextDefinition";
import type { ProcessedStudent, SchoolSettings, StudentRecord } from "../types";

const analyticsMock = vi.hoisted(() => ({
  captureEvent: vi.fn(),
}));

const downloadMock = vi.hoisted(() => ({
  downloadBlob: vi.fn(),
}));

const toastMock = vi.hoisted(() => ({
  showToast: vi.fn(),
}));

vi.mock("../utils/analytics", () => ({
  captureEvent: analyticsMock.captureEvent,
}));

vi.mock("../utils/fileDownload", () => ({
  downloadBlob: downloadMock.downloadBlob,
}));

vi.mock("../hooks/useToast", () => ({
  useToast: () => toastMock,
}));

import { ScoreImportModal } from "../components/ScoreImportModal";

const baseSettings: SchoolSettings = {
  ...DEFAULT_SETTINGS,
  schoolName: "Tema Model JHS",
  className: "JHS 1A",
  level: "JHS",
  examType: "TERMLY",
  classScoreMax: 50,
  examScoreMax: 50,
  defaultSubjects: ["Mathematics", "English Language", "RME", "Social Studies"],
  subjectComponentMap: {
    Mathematics: [
      { name: "CAT 1", maxScore: 15, category: "CAT" },
      { name: "Project", maxScore: 35, category: "PROJECT" },
    ],
    "English Language": [
      { name: "Comprehension Quiz", maxScore: 20, category: "CAT" },
      { name: "Essay Writing", maxScore: 30, category: "PROJECT" },
    ],
  },
};

const studentA: ProcessedStudent = {
  id: "stu-a",
  name: "Kwame Mensah",
  admissionNumber: "ADM-001",
  className: "JHS 1A",
  gender: "Male",
  age: 13,
  totalScore: 0,
  averageScore: 0,
  classPosition: "Pending...",
  aggregate: null,
  subjects: [
    {
      id: "m-a",
      name: "Mathematics",
      classScore: 0,
      examScore: 0,
      totalScore: 0,
      grade: 9,
      remark: "Lowest",
      classScoreComponents: [
        { id: "mc1", name: "CAT 1", score: 0, maxScore: 15, category: "CAT" },
        { id: "mc2", name: "Project", score: 0, maxScore: 35, category: "PROJECT" },
      ],
    },
    {
      id: "e-a",
      name: "English Language",
      classScore: 35,
      examScore: 0,
      totalScore: 35,
      grade: 7,
      remark: "Moderate",
      classScoreComponents: [
        { id: "ec1", name: "Comprehension Quiz", score: 14, maxScore: 20, category: "CAT" },
        { id: "ec2", name: "Essay Writing", score: 21, maxScore: 30, category: "PROJECT" },
      ],
    },
    {
      id: "r-a",
      name: "RME",
      classScore: 0,
      examScore: 0,
      totalScore: 0,
      grade: 9,
      remark: "Lowest",
    },
    {
      id: "s-a",
      name: "Social Studies",
      classScore: 28,
      examScore: 36,
      totalScore: 64,
      grade: 4,
      remark: "High",
    },
  ],
};

const studentB: ProcessedStudent = {
  ...studentA,
  id: "stu-b",
  name: "Kwame Mensah",
  admissionNumber: "ADM-002",
  subjects: [
    {
      id: "m-b",
      name: "Mathematics",
      classScore: 0,
      examScore: 0,
      totalScore: 0,
      grade: 9,
      remark: "Lowest",
      classScoreComponents: [
        { id: "mc3", name: "CAT 1", score: 0, maxScore: 15, category: "CAT" },
        { id: "mc4", name: "Project", score: 0, maxScore: 35, category: "PROJECT" },
      ],
    },
    {
      id: "r-b",
      name: "RME",
      classScore: 0,
      examScore: 0,
      totalScore: 0,
      grade: 9,
      remark: "Lowest",
    },
  ],
};

function renderModal(studentList: ProcessedStudent[] = [studentA, studentB]) {
  const batchUpdateStudents = vi.fn();
  const updateStudent = vi.fn();
  const addStudent = vi.fn();
  const setSettings = vi.fn();
  const onClose = vi.fn();

  const ctx = {
    students: studentList,
    settings: baseSettings,
    batchUpdateStudents,
    updateStudent,
    addStudent,
    setSettings,
  } as unknown as SchoolContextType;

  const utils = render(
    <SchoolContext.Provider value={ctx}>
      <ScoreImportModal isOpen={true} onClose={onClose} initialSubject="Mathematics" />
    </SchoolContext.Provider>,
  );

  return { ...utils, batchUpdateStudents, updateStudent, setSettings, onClose };
}

describe("ScoreImportModal Collect & Merge (Multi-Subject)", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("exports a Subject Score Pack ZIP with selected subjects and emits zero-PII telemetry", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByRole("button", { name: /Collect & Merge \(Multi-Subject\)/i }));

    // Uncheck Social Studies so only 3 subjects are packaged
    await user.click(screen.getByLabelText("Social Studies"));
    await user.click(screen.getByRole("button", { name: /^Export Subject Score Pack \(\.zip\)$/i }));

    expect(downloadMock.downloadBlob).toHaveBeenCalledTimes(1);
    const [blob, filename] = downloadMock.downloadBlob.mock.calls[0];
    expect(blob).toBeInstanceOf(Blob);
    expect((blob as Blob).type).toBe("application/zip");
    expect(filename).toMatch(/^JHS_1A_Subject_Score_Pack_\d{4}-\d{2}-\d{2}\.zip$/);

    expect(analyticsMock.captureEvent).toHaveBeenCalledWith("Class_Tool_Used", {
      tool: "subject_score_pack_export",
      students_count: 2,
      subjects_count: 3,
      school_level: "JHS",
    });
  });

  it("handles simultaneous multi-subject upload with alias detection, renamed header remapping, SBA flatten protection, homonym checks, duplicate blocks, and atomic batchUpdateStudents", async () => {
    const user = userEvent.setup();
    const { baseElement, batchUpdateStudents, setSettings, onClose } = renderModal();

    await user.click(screen.getByRole("button", { name: /Collect & Merge \(Multi-Subject\)/i }));

    const fileInput = baseElement.querySelector(
      'input[type="file"][multiple]',
    ) as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    // 1. Maths_7A.csv: uses Student Ref + renamed Excel header "Class Test 1 (/15)" + Project + Exam
    const mathFile = new File(
      [
        [
          "Student Ref,Name,Class Test 1 (/15),Project (/35),Exam (/100)",
          "stu-a,Kwame Mensah,12,28,80",
          "stu-b,Kwame Mensah,15,30,90",
        ].join("\n"),
      ],
      "Maths_7A.csv",
      { type: "text/csv" },
    );

    // 2. English Language sheet with flat Class Score (blocked by default) + Exam (/100)
    const engFile = new File(
      [
        ["Student Ref,Name,Class Score (/50),Exam (/100)", "stu-a,Kwame Mensah,48,88"].join("\n"),
      ],
      "DOC-20260315-WA0002.csv",
      { type: "text/csv" },
    );

    // 3. RME sheet without Student Ref (Name-only homonym) + duplicate subject test file
    const rmeFile = new File(
      [["Name,Class Score (/50),Exam (/100)", "Kwame Mensah,30,70"].join("\n")],
      "RME_JHS1A.csv",
      { type: "text/csv" },
    );

    const dupMathFile = new File(
      [["Student Ref,Name,Exam (/100)", "stu-a,Kwame Mensah,75"].join("\n")],
      "Mathematics_Copy.csv",
      { type: "text/csv" },
    );

    await user.upload(fileInput, [mathFile, engFile, rmeFile, dupMathFile]);

    // Wait for async File.text() ingestion
    await waitFor(() => {
      expect(screen.getByLabelText("Target subject for Maths_7A.csv")).toHaveValue("Mathematics");
    });

    // Duplicate target subject ("Mathematics") blocks Apply until resolved
    expect(screen.getByText(/Duplicate target subject: Mathematics/i)).toBeInTheDocument();
    const applyBtn = screen.getByRole("button", { name: /Apply All Matched Scores/i });
    expect(applyBtn).toBeDisabled();

    // Remove the duplicate Mathematics_Copy.csv file
    await user.click(screen.getByRole("button", { name: /Remove Mathematics_Copy\.csv/i }));
    expect(screen.queryByText(/Duplicate target subject/i)).not.toBeInTheDocument();

    // Opaque WhatsApp file needs manual target subject selection -> pick English Language
    await user.selectOptions(
      screen.getByLabelText("Target subject for DOC-20260315-WA0002.csv"),
      "English Language",
    );

    // SBA flatten warning appears on English Language because Class Score (/50) cannot silently wipe SBA components
    expect(
      screen.getByText(/was held back because English Language has active SBA tasks/i),
    ).toBeInTheDocument();

    // Renamed column "Class Test 1 (/15)" is ignored by default (never auto-created); map it to CAT 1
    expect(
      screen.getByText(/unrecognized\/renamed column ignored \(no new SBA tasks auto-created\)/i),
    ).toBeInTheDocument();
    await user.selectOptions(
      screen.getByLabelText("Map column Class Test 1 (/15) in Maths_7A.csv"),
      "CAT 1",
    );

    // Name-only RME homonym is flagged and skipped by default; resolve it to stu-b (ADM-002)
    expect(screen.getByText(/Same-name student check/i)).toBeInTheDocument();
    await user.selectOptions(
      screen.getByLabelText(/Resolve student for Kwame Mensah row 1 in RME_JHS1A\.csv/i),
      "stu-b",
    );

    expect(applyBtn).toBeEnabled();
    await user.click(applyBtn);

    // Committed in ONE atomic batchUpdateStudents call; no settings mutation (no auto-created SBA tasks)
    expect(setSettings).not.toHaveBeenCalled();
    expect(batchUpdateStudents).toHaveBeenCalledTimes(1);

    const updaterFn = batchUpdateStudents.mock.calls[0][0] as (
      prev: StudentRecord[],
    ) => StudentRecord[];
    expect(batchUpdateStudents.mock.calls[0][1]).toEqual({ silent: true });

    const updatedList = updaterFn([studentA, studentB]);
    const updatedA = updatedList.find((s) => s.id === "stu-a")!;
    const updatedB = updatedList.find((s) => s.id === "stu-b")!;

    // stu-a Mathematics: CAT 1 (12) + Project (28) = 40 classScore, Exam 80/100 -> 40 weighted
    const mathA = updatedA.subjects.find((s) => s.name === "Mathematics")!;
    expect(mathA.classScore).toBe(40);
    expect(mathA.examScore).toBe(40);
    expect(mathA.classScoreComponents?.find((c) => c.name === "CAT 1")?.score).toBe(12);

    // stu-a English Language: held back flat Class Score kept 35 & SBA tasks intact, while Exam 88/100 -> 44 applied!
    const engA = updatedA.subjects.find((s) => s.name === "English Language")!;
    expect(engA.classScore).toBe(35);
    expect(engA.classScoreComponents).toHaveLength(2);
    expect(engA.examScore).toBe(44);

    // stu-a Social Studies untouched
    expect(updatedA.subjects.find((s) => s.name === "Social Studies")).toMatchObject({
      classScore: 28,
      examScore: 36,
    });

    // stu-b RME resolved via manual homonym selector: Class 30, Exam 70/100 -> 35
    const rmeB = updatedB.subjects.find((s) => s.name === "RME")!;
    expect(rmeB.classScore).toBe(30);
    expect(rmeB.examScore).toBe(35);

    expect(analyticsMock.captureEvent).toHaveBeenCalledWith("Scores_Imported", {
      mode: "MULTI_SUBJECT",
      files_count: 3,
      subjects_count: 3,
      students_updated: 2,
      students_created: 0,
      new_tasks_created: 0,
      school_level: "JHS",
      exam_type: "TERMLY",
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("guards against empty rosters, binary .zip/.xlsx drops, intra-file duplicates, and wrong-class Student Refs", async () => {
    const user = userEvent.setup({ applyAccept: false });

    // Empty class disables Score Pack export with clear guidance
    const emptyCtx = renderModal([]);
    await user.click(screen.getByRole("button", { name: /Collect & Merge \(Multi-Subject\)/i }));
    expect(
      screen.getByText(/Add at least one student to this class before exporting a Subject Score Pack/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Export Subject Score Pack \(\.zip\)$/i }),
    ).toBeDisabled();
    emptyCtx.unmount();

    // Non-empty class: drop .zip + .xlsx alongside a CSV containing duplicate rows & wrong-class Student Ref
    const { baseElement } = renderModal();
    await user.click(screen.getByRole("button", { name: /Collect & Merge \(Multi-Subject\)/i }));

    const fileInput = baseElement.querySelector(
      'input[type="file"][multiple]',
    ) as HTMLInputElement;

    const zipFile = new File(["PK\x03\x04"], "Score_Pack.zip", { type: "application/zip" });
    const xlsxFile = new File(["PK\x03\x04"], "Scores.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const rmeWithDupAndWrongRef = new File(
      [
        [
          "Student Ref,Name,Class Score (/50),Exam (/100)",
          "stu-a,Kwame Mensah,25,70",
          "stu-a,Kwame Mensah,30,80", // intra-file duplicate
          "wrong-class-id,Kwame Mensah,40,90", // wrong-class Student Ref
        ].join("\n"),
      ],
      "RME_JHS1A.csv",
      { type: "text/csv" },
    );

    await user.upload(fileInput, [zipFile, xlsxFile, rmeWithDupAndWrongRef]);

    await waitFor(() => {
      expect(screen.getByLabelText("Target subject for RME_JHS1A.csv")).toHaveValue("RME");
    });

    expect(
      screen.getByText(/ZIP archives cannot be merged directly/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Excel spreadsheets \(\.xlsx\/\.xls\) must be saved as CSV first/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Detected 1 duplicate student row in this file — the later row overwrites/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/1 row has a Student Ref not found in this class \(wrong class sheet\?\)/i),
    ).toBeInTheDocument();
  });
});
