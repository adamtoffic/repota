import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AutoRemarksModal } from "../components/AutoRemarksModal";
import { SchoolIdentitySection } from "../components/settings/SchoolIdentitySection";
import { DetailsTab } from "../components/tabs/DetailsTab";
import { DEFAULT_SETTINGS } from "../constants/defaultSettings";
import { GHANA_REGIONS } from "../constants/ghanaRegions";
import { SchoolContext, type SchoolContextType } from "../context/SchoolContextDefinition";
import {
  SettingsFormContext,
  type SettingsFormContextType,
} from "../context/SettingsFormContextDefinition";
import { OriginalTemplate } from "../templates/OriginalTemplate";
import type { ProcessedStudent, SchoolSettings, StudentRecord } from "../types";
import { processStudent } from "../utils/gradeCalculator";
import { resetStudentForNewTerm } from "../utils/termRollover";

function makeSchoolCtx(
  settings: SchoolSettings = DEFAULT_SETTINGS,
  students: ProcessedStudent[] = [],
): SchoolContextType {
  return {
    students,
    settings,
    isDataLoaded: true,
    isStorageReady: true,
    loadStatus: { students: "ok", settings: "ok" },
    loadError: false,
    isPersistenceSuspended: false,
    isRollbackIncomplete: false,
    isSaving: false,
    setSettings: vi.fn(),
    addStudent: vi.fn(),
    deleteStudent: vi.fn(),
    deletePendingStudents: vi.fn(),
    updateStudent: vi.fn(),
    clearAllScores: vi.fn(),
    clearAllStudents: vi.fn(),
    clearStudentScores: vi.fn(),
    removeAllStudentPhotos: vi.fn(),
    resetAllAppData: vi.fn().mockResolvedValue(true),
    loadDemoData: vi.fn(),
    updateClassNameForAll: vi.fn(),
    detectComponentMismatches: () => ({ hasOutdated: false, hasMissing: false }),
    syncSubjectComponentsFromSettings: vi.fn(),
    applySbaConfig: vi.fn(),
    updateAssessmentWeights: vi.fn(),
    checkDuplicateName: vi.fn(() => false),
    restoreDefaults: vi.fn(),
    autoGenerateRemarks: vi.fn(),
    retryLoad: vi.fn(),
    startFresh: vi.fn(),
    suspendPersistence: vi.fn(),
    resumePersistence: vi.fn(),
    markIncompleteRollback: vi.fn(),
    clearIncompleteRollback: vi.fn(),
  };
}

function makeSettingsFormCtx(formData: SchoolSettings): SettingsFormContextType {
  return {
    formData,
    setFormData: vi.fn(),
    lastSavedSettings: formData,
    hasUnsavedChanges: false,
    isSaving: false,
    lastSaved: undefined,
    isPersistenceSuspended: false,
    studentsCount: 0,
    committedSchoolName: formData.schoolName,
    newSubject: "",
    setNewSubject: vi.fn(),
    addSubject: vi.fn(),
    removeSubject: vi.fn(),
    confirmDeleteSubject: vi.fn(),
    handleClassNameBlur: vi.fn(),
    flushPendingSave: vi.fn(() => formData),
    syncCommittedSettings: vi.fn(),
    handleLevelChange: vi.fn(),
    applyLevelChange: vi.fn(),
    biometricAvailable: false,
    biometricType: null,
    enrollingBiometric: false,
    checkBiometric: vi.fn().mockResolvedValue(undefined),
    handleEnrollBiometric: vi.fn().mockResolvedValue(undefined),
    handleDisableBiometric: vi.fn(),
    setShowPinSetup: vi.fn(),
    setShowPinRecovery: vi.fn(),
    setShowDisablePinModal: vi.fn(),
    setShowClearStudentsModal: vi.fn(),
    setShowFactoryResetModal: vi.fn(),
    setShowFullAppResetModal: vi.fn(),
  };
}

describe("Elite Remarks Engine UI Integration", () => {
  it("renders all 16 Ghana regions in SchoolIdentitySection and updates settings.region", () => {
    const formCtx = makeSettingsFormCtx(DEFAULT_SETTINGS);
    render(
      <SchoolContext.Provider value={makeSchoolCtx(DEFAULT_SETTINGS)}>
        <SettingsFormContext.Provider value={formCtx}>
          <SchoolIdentitySection />
        </SettingsFormContext.Provider>
      </SchoolContext.Provider>,
    );

    const select = screen.getByLabelText("School Region") as HTMLSelectElement;
    // 1 default "All Ghana" + 16 regions
    expect(select.options).toHaveLength(1 + GHANA_REGIONS.length);

    fireEvent.change(select, { target: { value: "UPPER_EAST" } });
    expect(formCtx.setFormData).toHaveBeenCalledWith(
      expect.objectContaining({ region: "UPPER_EAST" }),
    );

    fireEvent.change(select, { target: { value: "" } });
    expect(formCtx.setFormData).toHaveBeenCalledWith(
      expect.objectContaining({ region: undefined }),
    );
  });

  it("supports categorized Conduct & Interest Quick Pickers, Subject Insights toggle, and custom Head Teacher remark in DetailsTab", () => {
    const settings: SchoolSettings = {
      ...DEFAULT_SETTINGS,
      level: "JHS",
      region: "NORTHERN",
      totalAttendanceDays: 70,
    };
    const rawStudent: StudentRecord = {
      id: "stu-1",
      name: "Fuseini Alhassan",
      className: "JHS 2A",
      gender: "Male",
      attendancePresent: 66,
      subjects: [
        { id: "m1", name: "Mathematics", classScore: 44, examScore: 46 },
        { id: "e1", name: "English Language", classScore: 22, examScore: 28 },
      ],
    };
    const processed = processStudent(rawStudent, "JHS");
    const onUpdate = vi.fn();

    render(
      <SchoolContext.Provider value={makeSchoolCtx(settings, [processed])}>
        <DetailsTab student={processed} onUpdate={onUpdate} />
      </SchoolContext.Provider>,
    );

    // 1. Open Interest picker and filter by Northern regional tab
    fireEvent.click(screen.getByRole("button", { name: "Browse interests" }));
    expect(screen.getByRole("region", { name: "Pick Interest / Talent" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Northern" }));
    fireEvent.click(screen.getByRole("button", { name: /Damba Cultural Dance/i }));
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ interest: "Damba Cultural Dance" }),
      true,
    );

    // 2. Open Conduct picker and verify Punctuality tab is present even without attendance, then pick Needs Attention
    const studentNoAttendance = processStudent(
      { ...rawStudent, attendancePresent: undefined },
      "JHS",
    );
    expect(studentNoAttendance.attendancePresent).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Browse conduct traits" }));
    expect(screen.getByRole("button", { name: "Punctuality" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Needs Attention" }));
    fireEvent.click(screen.getByRole("button", { name: /improve morning punctuality/i }));
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ conduct: "Needs to improve morning punctuality to school." }),
      true,
    );

    // 3. Generate Teacher Remark with Subject insights ON -> includes Mathematics / English Language
    fireEvent.click(screen.getAllByRole("button", { name: /Smart Generate/i })[0]);
    const remarkAfterOn = onUpdate.mock.calls.at(-1)?.[0]?.teacherRemark as string;
    expect(remarkAfterOn).toContain("Strong in Mathematics; focus on English Language.");

    // Toggle Subject insights OFF and regenerate
    fireEvent.click(screen.getByRole("button", { name: "Subject insights" }));
    fireEvent.click(screen.getAllByRole("button", { name: /Smart Generate/i })[0]);
    const remarkAfterOff = onUpdate.mock.calls.at(-1)?.[0]?.teacherRemark as string;
    expect(remarkAfterOff).not.toContain("Strong in Mathematics");

    // 4. Enter custom Head Teacher's Remark and then Clear it
    const hmInput = screen.getByLabelText(/Head Teacher's Remark/i);
    fireEvent.change(hmInput, { target: { value: "Headteacher special prize note." } });
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ headmasterRemark: "Headteacher special prize note." }),
      true,
    );

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ headmasterRemark: undefined }),
      true,
    );
  });

  it("renders AutoRemarksModal options and disables Generate when 0 scored students exist", () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    const students: StudentRecord[] = [
      {
        id: "1",
        name: "Scored",
        className: "JHS 1",
        gender: "Male",
        teacherRemark: "Already filled",
        subjects: [{ id: "s1", name: "Math", classScore: 30, examScore: 40 }],
      },
      {
        id: "2",
        name: "Unscored",
        className: "JHS 1",
        gender: "Female",
        subjects: [{ id: "s2", name: "Math", classScore: 0, examScore: 0 }],
      },
    ];

    const { rerender } = render(
      <AutoRemarksModal isOpen={true} onClose={onClose} students={students} onConfirm={onConfirm} />,
    );

    expect(screen.getByText("1 scored student")).toBeInTheDocument();
    expect(screen.getByText("1 with remarks")).toBeInTheDocument();
    expect(screen.getByText("1 unscored will be skipped")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Regenerate all scored students/i));
    fireEvent.click(screen.getByLabelText(/Include subject strengths/i));
    fireEvent.click(screen.getByRole("button", { name: /Generate Remarks/i }));

    expect(onConfirm).toHaveBeenCalledWith({
      mode: "overwrite_all",
      includeSubjectInsights: false,
      includeConductAndInterest: true,
      skipUnscored: true,
    });
    expect(onClose).toHaveBeenCalled();

    // 0 scored students -> Generate disabled
    rerender(
      <AutoRemarksModal
        isOpen={true}
        onClose={onClose}
        students={[students[1]]}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByRole("button", { name: /Generate Remarks/i })).toBeDisabled();
  });

  it("renders custom student.headmasterRemark on OriginalTemplate and clears it during term rollover", () => {
    const raw: StudentRecord = {
      id: "stu-rpt",
      name: "Abena Boateng",
      className: "JHS 2A",
      gender: "Female",
      headmasterRemark: "Custom Principal Note for Abena.",
      subjects: [{ id: "m1", name: "Mathematics", classScore: 40, examScore: 45 }],
    };
    const processed = processStudent(raw, "JHS");

    render(
      <OriginalTemplate
        student={processed}
        settings={{ ...DEFAULT_SETTINGS, level: "JHS", term: "First Term" }}
      />,
    );
    expect(screen.getByText("Custom Principal Note for Abena.")).toBeInTheDocument();

    const rolledOver = resetStudentForNewTerm(raw, {
      nextClassName: "JHS 2A",
      schoolType: "STANDARD",
      carryForwardFeeArrears: false,
    });
    expect(rolledOver.headmasterRemark).toBeUndefined();
    expect(rolledOver.teacherRemark).toBeUndefined();
  });

  it("wires classScoreMax/examScoreMax into single-student Smart Generate and excludes classmates' headmasterRemarks on Suggest", () => {
    const settings: SchoolSettings = {
      ...DEFAULT_SETTINGS,
      level: "JHS",
      classScoreMax: 50,
      examScoreMax: 50,
      term: "First Term",
      academicYear: "2025/2026",
    };

    const sbaDivergentStudent = processStudent(
      {
        id: "stu-sba",
        name: "Ama Owusu",
        className: "JHS 2A",
        gender: "Female",
        subjects: [
          { id: "m1", name: "Mathematics", classScore: 46, examScore: 22 },
          { id: "e1", name: "English Language", classScore: 46, examScore: 12 },
        ],
      },
      "JHS",
    );

    const peerWithCustomHm = processStudent(
      {
        id: "stu-peer",
        name: "Yaw Boateng",
        className: "JHS 2A",
        gender: "Male",
        headmasterRemark: "An outstanding academic performance. Keep up this high standard.",
        subjects: [{ id: "m2", name: "Mathematics", classScore: 42, examScore: 43 }],
      },
      "JHS",
    );

    const onUpdate = vi.fn();
    render(
      <SchoolContext.Provider
        value={makeSchoolCtx(settings, [sbaDivergentStudent, peerWithCustomHm])}
      >
        <DetailsTab student={sbaDivergentStudent} onUpdate={onUpdate} />
      </SchoolContext.Provider>,
    );

    fireEvent.click(screen.getAllByRole("button", { name: /Smart Generate/i })[0]);
    const generatedTeacherRemark = onUpdate.mock.calls.at(-1)?.[0]?.teacherRemark as string;
    expect(generatedTeacherRemark).toMatch(/classwork|SBA/i);

    fireEvent.click(screen.getByRole("button", { name: "Suggest headteacher remark" }));
    const suggestedHmRemark = onUpdate.mock.calls.at(-1)?.[0]?.headmasterRemark as string;
    expect(suggestedHmRemark).toBeTruthy();
    expect(suggestedHmRemark).not.toBe(peerWithCustomHm.headmasterRemark);
  });
});
