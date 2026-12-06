import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FACTORY_SETTINGS } from "../constants/defaultSettings";
import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";
import type { LevelGroup, ProcessedStudent, SchoolSettings, StudentRecord, WorkspaceIndex } from "../types";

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

const storageMock = vi.hoisted(() => ({
  loadFromStorageResult: vi.fn(),
  loadClassesDataReadOnly: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: { children: ReactNode }) => <a {...props}>{children}</a>,
  useSearch: () => ({ id: undefined, classId: undefined }),
}));

vi.mock("posthog-js", () => ({
  default: { capture: vi.fn() },
}));

vi.mock("../hooks/useToast", () => ({
  useToast: () => toastMock,
}));

vi.mock("../utils/idbStorage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../utils/idbStorage")>();
  return {
    ...actual,
    loadFromStorageResult: storageMock.loadFromStorageResult,
    loadClassesDataReadOnly: storageMock.loadClassesDataReadOnly,
  };
});

import { ReportTemplateSection } from "../components/settings/ReportTemplateSection";
import { LevelGroupModal } from "../components/workspace/LevelGroupModal";
import { SchoolContext, type SchoolContextType } from "../context/SchoolContextDefinition";
import { SettingsFormContext, type SettingsFormContextType } from "../context/SettingsFormContextDefinition";
import { PrintPreview } from "../pages/PrintPreview";
import { assignPositions, assignSubjectPositions, processStudent } from "../utils/gradeCalculator";

function makeJhsSettings(
  className: string,
  overrides: Partial<SchoolSettings> = {},
): SchoolSettings {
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
    classSize: 30,
    defaultSubjects: ["Mathematics", "English Language"],
    ...overrides,
  };
}

function makeRawStudent(
  id: string,
  name: string,
  className: string,
  mathTotal: number,
  engTotal: number,
): StudentRecord {
  const half = (t: number) => ({ cls: Math.floor(t / 2), exm: t - Math.floor(t / 2) });
  const m = half(mathTotal);
  const e = half(engTotal);
  return {
    id,
    name,
    className,
    gender: "Female",
    subjects: [
      { id: `${id}-m`, name: "Mathematics", classScore: m.cls, examScore: m.exm },
      { id: `${id}-e`, name: "English Language", classScore: e.cls, examScore: e.exm },
    ],
  };
}

function makeWorkspaceContext(
  activeStudents: ProcessedStudent[],
  activeSettings: SchoolSettings,
  workspaceIndex: WorkspaceIndex,
  overrides: Partial<SchoolContextType> = {},
): SchoolContextType {
  return {
    students: activeStudents,
    settings: activeSettings,
    workspaceIndex,
    activeClassId: workspaceIndex.activeClassId,
    isDataLoaded: true,
    isStorageReady: true,
    loadStatus: { students: "ok", settings: "ok", workspaceIndex: "ok" },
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
    ...overrides,
  };
}

describe("Batch 3B PrintPreview, LevelGroupModal & ReportTemplateSection level ranking", () => {
  const settingsA = makeJhsSettings("JHS 1A", { classSize: 2 });
  const settingsB = makeJhsSettings("JHS 1B", { classSize: 2 });

  const rawA1 = makeRawStudent("a1", "Ama Mensah", "JHS 1A", 80, 70); // avg 75 -> 2nd in 1A, 3rd in JHS 1
  const rawA2 = makeRawStudent("a2", "Kofi Owusu", "JHS 1A", 90, 90); // avg 90 -> 1st in 1A, 1st in JHS 1
  const rawB1 = makeRawStudent("b1", "Esi Quansah", "JHS 1B", 88, 86); // avg 87 -> 2nd in JHS 1
  const rawB2 = makeRawStudent("b2", "Kojo Antwi", "JHS 1B", 60, 60); // avg 60 -> 4th in JHS 1

  const processedA = assignPositions(
    assignSubjectPositions([rawA1, rawA2].map((s) => processStudent(s, "JHS"))),
    settingsA,
  );

  const levelGroup: LevelGroup = {
    id: "grp-jhs1",
    name: "JHS 1",
    level: "JHS",
    classIds: [DEFAULT_CLASS_ID, "cls-1b"],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  const baseWorkspaceIndex: WorkspaceIndex = {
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
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "cls-1b",
        name: "JHS 1B",
        level: "JHS",
        academicYear: "2025/2026",
        term: "First Term",
        examType: "TERMLY",
        studentCount: 2,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    levelGroups: [levelGroup],
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    storageMock.loadClassesDataReadOnly.mockResolvedValue([
      {
        classId: "cls-1b",
        students: { status: "found", value: [rawB1, rawB2] },
        settings: { status: "found", value: settingsB },
      },
    ]);
  });

  it("skips sibling reads in default 'class' mode, lazily loads once on 'both'/'level', and updates report cards", async () => {
    const setSettings = vi.fn();
    const ctx = makeWorkspaceContext(processedA, settingsA, baseWorkspaceIndex, { setSettings });

    render(
      <SchoolContext.Provider value={ctx}>
        <PrintPreview />
      </SchoolContext.Provider>,
    );

    expect(storageMock.loadClassesDataReadOnly).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Rank display" })).toBeInTheDocument();
    expect(screen.queryByText(/in JHS 1/)).not.toBeInTheDocument();

    // Switch to Both -> lazily loads sibling class once (photo-free)
    fireEvent.click(screen.getByRole("button", { name: "Both" }));

    await waitFor(() => {
      expect(storageMock.loadClassesDataReadOnly).toHaveBeenCalledTimes(1);
      expect(storageMock.loadClassesDataReadOnly).toHaveBeenCalledWith(["cls-1b"]);
    });

    await waitFor(() => {
      expect(screen.getAllByText("2nd (3rd in JHS 1)").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("2 (4 in JHS 1)").length).toBeGreaterThanOrEqual(1);
    });
    expect(setSettings).toHaveBeenCalledTimes(1);

    // Toggle subject Pos. to level-wide (Ama Mathematics: 2nd in class vs 3rd in JHS 1)
    const subjectToggle = screen.getByRole("checkbox", {
      name: /use level-wide rank in subject pos\. column/i,
    });
    expect(screen.queryByText("3rd")).not.toBeInTheDocument();
    fireEvent.click(subjectToggle);
    expect(screen.getAllByText("3rd").length).toBeGreaterThanOrEqual(1);

    // Switch to Level -> reuses cached sibling streams without extra IDB load
    fireEvent.click(screen.getByRole("button", { name: "Level" }));
    await waitFor(() => {
      expect(screen.getAllByText("3rd (JHS 1)").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("4 (JHS 1)").length).toBeGreaterThanOrEqual(1);
    });
    expect(storageMock.loadClassesDataReadOnly).toHaveBeenCalledTimes(1);
  });

  it("falls back safely to Class Rank when sibling streams fail a hard compatibility rule", async () => {
    storageMock.loadClassesDataReadOnly.mockResolvedValueOnce([
      {
        classId: "cls-1b",
        students: { status: "found", value: [rawB1, rawB2] },
        settings: { status: "found", value: { ...settingsB, level: "PRIMARY" } },
      },
    ]);

    const ctx = makeWorkspaceContext(
      processedA,
      { ...settingsA, rankingScope: "both" },
      baseWorkspaceIndex,
    );

    render(
      <SchoolContext.Provider value={ctx}>
        <PrintPreview />
      </SchoolContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Showing Class Rank only:/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/in JHS 1/)).not.toBeInTheDocument();
    expect(screen.getAllByText("2nd").length).toBeGreaterThanOrEqual(1);
  });

  it("LevelGroupModal defaults rank display to 'class' and passes chosen rankingScope on save", async () => {
    const saveLevelGroup = vi.fn().mockResolvedValue(levelGroup);
    const ungroupedIndex: WorkspaceIndex = {
      ...baseWorkspaceIndex,
      levelGroups: [],
    };
    const ctx = makeWorkspaceContext(processedA, settingsA, ungroupedIndex, { saveLevelGroup });

    render(
      <SchoolContext.Provider value={ctx}>
        <LevelGroupModal isOpen={true} onClose={vi.fn()} initialView="edit" />
      </SchoolContext.Provider>,
    );

    const classOnlyBtn = screen.getByRole("button", { name: "Class only" });
    expect(classOnlyBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.change(screen.getByPlaceholderText(/e\.g\., JHS 1/i), {
      target: { value: "JHS 1" },
    });
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[1]);

    await waitFor(() => {
      expect(storageMock.loadClassesDataReadOnly).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Both" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /save level group/i }));
    });

    expect(saveLevelGroup).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "JHS 1",
        classIds: [DEFAULT_CLASS_ID, "cls-1b"],
        rankingScope: "both",
      }),
    );
  });

  it("ReportTemplateSection exposes the 3-way Rank Scope selector and conditional subject rank toggle", () => {
    const setFormData = vi.fn();
    let currentForm: SchoolSettings = { ...settingsA, rankingScope: "class" };

    const makeSettingsFormValue = (data: SchoolSettings): SettingsFormContextType => ({
      formData: data,
      setFormData: (updater) => {
        currentForm = typeof updater === "function" ? updater(currentForm) : updater;
        setFormData(currentForm);
      },
      lastSavedSettings: data,
      hasUnsavedChanges: false,
      isSaving: false,
      isPersistenceSuspended: false,
      studentsCount: 2,
      committedSchoolName: data.schoolName,
      newSubject: "",
      setNewSubject: vi.fn(),
      addSubject: vi.fn(),
      removeSubject: vi.fn(),
      confirmDeleteSubject: vi.fn(),
      handleClassNameBlur: vi.fn(),
      handleKeepOldClassName: vi.fn(),
      finalizeSave: vi.fn(),
      flushPendingSave: () => currentForm,
      syncCommittedSettings: vi.fn(),
      handleLevelChange: vi.fn(),
      applyLevelChange: vi.fn(),
      biometricAvailable: false,
      biometricType: null,
      enrollingBiometric: false,
      checkBiometric: vi.fn(),
      handleEnrollBiometric: vi.fn(),
      handleDisableBiometric: vi.fn(),
      setShowPinSetup: vi.fn(),
      setShowPinRecovery: vi.fn(),
      setShowDisablePinModal: vi.fn(),
      setShowClearStudentsModal: vi.fn(),
      setShowFactoryResetModal: vi.fn(),
      setShowFullAppResetModal: vi.fn(),
    });

    const ctx = makeWorkspaceContext(processedA, settingsA, baseWorkspaceIndex);
    const { rerender } = render(
      <SchoolContext.Provider value={ctx}>
        <SettingsFormContext.Provider value={makeSettingsFormValue(currentForm)}>
          <ReportTemplateSection />
        </SettingsFormContext.Provider>
      </SchoolContext.Provider>,
    );

    expect(screen.getByRole("group", { name: "Report card rank scope" })).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: "Use Level-Wide Subject Positions" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Both" }));
    expect(setFormData).toHaveBeenCalledWith(expect.objectContaining({ rankingScope: "both" }));

    rerender(
      <SchoolContext.Provider value={ctx}>
        <SettingsFormContext.Provider
          value={makeSettingsFormValue({ ...settingsA, rankingScope: "both" })}
        >
          <ReportTemplateSection />
        </SettingsFormContext.Provider>
      </SchoolContext.Provider>,
    );

    const subjectPosCheckbox = screen.getByRole("checkbox", {
      name: "Use Level-Wide Subject Positions",
    });
    expect(subjectPosCheckbox).toBeInTheDocument();
    fireEvent.click(subjectPosCheckbox);
    expect(setFormData).toHaveBeenLastCalledWith(
      expect.objectContaining({ useLevelSubjectPosition: true }),
    );
  });

  it("gates D3 soft stream mismatches in PrintPreview behind an explicit Proceed anyway checkbox", async () => {
    storageMock.loadClassesDataReadOnly.mockResolvedValueOnce([
      {
        classId: "cls-1b",
        students: { status: "found", value: [rawB1, rawB2] },
        settings: { status: "found", value: { ...settingsB, term: "Second Term" } },
      },
    ]);

    const ctx = makeWorkspaceContext(
      processedA,
      { ...settingsA, rankingScope: "both" },
      baseWorkspaceIndex,
    );

    render(
      <SchoolContext.Provider value={ctx}>
        <PrintPreview />
      </SchoolContext.Provider>,
    );

    const proceedCheckbox = await screen.findByRole("checkbox", {
      name: /Proceed anyway/i,
    });
    expect(
      screen.getByText(/Showing Class Rank only until confirmed/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/3rd in JHS 1/)).not.toBeInTheDocument();

    fireEvent.click(proceedCheckbox);

    await waitFor(() => {
      expect(screen.getAllByText("2nd (3rd in JHS 1)").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("disables Print while sibling streams are loading and hides Rank Display when all position toggles are off", async () => {
    let resolveLoad!: (value: unknown) => void;
    storageMock.loadClassesDataReadOnly.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const ctxLoading = makeWorkspaceContext(
      processedA,
      { ...settingsA, rankingScope: "both" },
      baseWorkspaceIndex,
    );

    const { unmount } = render(
      <SchoolContext.Provider value={ctxLoading}>
        <PrintPreview />
      </SchoolContext.Provider>,
    );

    const printBtn = screen.getByRole("button", { name: "Print" });
    expect(printBtn).toBeDisabled();

    await act(async () => {
      resolveLoad([
        {
          classId: "cls-1b",
          students: { status: "found", value: [rawB1, rawB2] },
          settings: { status: "found", value: settingsB },
        },
      ]);
    });

    await waitFor(() => {
      expect(printBtn).not.toBeDisabled();
    });
    unmount();

    const ctxHiddenPositions = makeWorkspaceContext(
      processedA,
      {
        ...settingsA,
        rankingScope: "both",
        showClassPosition: false,
        showSubjectPosition: false,
      },
      baseWorkspaceIndex,
    );

    render(
      <SchoolContext.Provider value={ctxHiddenPositions}>
        <PrintPreview />
      </SchoolContext.Provider>,
    );

    expect(screen.queryByRole("group", { name: "Rank display" })).not.toBeInTheDocument();
    expect(storageMock.loadClassesDataReadOnly).toHaveBeenCalledTimes(1);
  });

  it("hydrates displayed rankingScope from member streams when editing a group from a non-member class", async () => {
    const nonMemberActiveIndex: WorkspaceIndex = {
      ...baseWorkspaceIndex,
      activeClassId: "cls-other",
      classes: [
        ...baseWorkspaceIndex.classes,
        {
          id: "cls-other",
          name: "JHS 2A",
          level: "JHS",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          studentCount: 0,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    };

    storageMock.loadClassesDataReadOnly.mockResolvedValueOnce([
      {
        classId: DEFAULT_CLASS_ID,
        students: { status: "found", value: [rawA1, rawA2] },
        settings: { status: "found", value: { ...settingsA, rankingScope: "both" } },
      },
      {
        classId: "cls-1b",
        students: { status: "found", value: [rawB1, rawB2] },
        settings: { status: "found", value: { ...settingsB, rankingScope: "both" } },
      },
    ]);

    const ctx = makeWorkspaceContext([], makeJhsSettings("JHS 2A"), nonMemberActiveIndex);

    render(
      <SchoolContext.Provider value={ctx}>
        <LevelGroupModal
          isOpen={true}
          onClose={vi.fn()}
          initialGroupId={levelGroup.id}
          initialView="edit"
        />
      </SchoolContext.Provider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Both" })).toHaveAttribute("aria-pressed", "true");
    });
  });
});
