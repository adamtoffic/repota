import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataBackup } from "../components/DataBackup";
import { DEFAULT_SETTINGS } from "../constants/defaultSettings";
import { SchoolContext, type SchoolContextType } from "../context/SchoolContextDefinition";
import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";
import type { ProcessedStudent, SchoolSettings, WorkspaceIndex } from "../types";
import { WORKSPACE_BACKUP_FORMAT, createWorkspaceBackupPayload } from "../utils/backupValidation";
import { WORKSPACE_MEDIA_RAM_WARNING_BYTES, StorageBatchRollbackError } from "../utils/idbStorage";

const storageMocks = vi.hoisted(() => ({
  loadFromStorageResult: vi.fn(),
  loadFromStorageWithoutMediaResult: vi.fn(),
  saveToStorage: vi.fn(),
  saveEntriesToStorage: vi.fn(),
  deleteFromStorage: vi.fn(),
  replaceWorkspaceEntriesInStorage: vi.fn(),
  estimateWorkspaceMediaBytes: vi.fn(),
  hasStoredSnapshots: vi.fn(),
  loadWorkspaceSnapshotsForExport: vi.fn(),
  flushStorageWriteQueue: vi.fn(),
}));

const showToast = vi.hoisted(() => vi.fn());
const recordBackup = vi.hoisted(() => vi.fn());
const captureEvent = vi.hoisted(() => vi.fn());

vi.mock("../utils/idbStorage", async () => {
  const actual = await vi.importActual<typeof import("../utils/idbStorage")>("../utils/idbStorage");
  return {
    ...actual,
    loadFromStorageResult: storageMocks.loadFromStorageResult,
    loadFromStorageWithoutMediaResult: storageMocks.loadFromStorageWithoutMediaResult,
    saveToStorage: storageMocks.saveToStorage,
    saveEntriesToStorage: storageMocks.saveEntriesToStorage,
    deleteFromStorage: storageMocks.deleteFromStorage,
    replaceWorkspaceEntriesInStorage: storageMocks.replaceWorkspaceEntriesInStorage,
    estimateWorkspaceMediaBytes: storageMocks.estimateWorkspaceMediaBytes,
    hasStoredSnapshots: storageMocks.hasStoredSnapshots,
    loadWorkspaceSnapshotsForExport: storageMocks.loadWorkspaceSnapshotsForExport,
    flushStorageWriteQueue: storageMocks.flushStorageWriteQueue,
  };
});

vi.mock("../hooks/useToast", () => ({ useToast: () => ({ showToast }) }));
vi.mock("../utils/dataProtection", () => ({ recordBackup }));
vi.mock("../utils/analytics", () => ({ captureEvent }));

const NOW = "2026-12-01T10:00:00.000Z";
const PHOTO_DATA = `data:image/jpeg;base64,${"P".repeat(700)}`;
const LOGO_DATA = `data:image/png;base64,${"L".repeat(700)}`;

function makeSettings(className: string): SchoolSettings {
  return {
    ...DEFAULT_SETTINGS,
    schoolName: "Kumasi Model JHS",
    className,
    level: "JHS",
    academicYear: "2025/2026",
    term: "First Term",
    examType: "TERMLY",
    classScoreMax: 50,
    examScoreMax: 50,
    defaultSubjects: ["English Language", "Mathematics"],
    logoUrl: LOGO_DATA,
  };
}

function makeStudent(id: string, name: string, className: string, pictureUrl?: string): ProcessedStudent {
  return {
    id,
    name,
    className,
    gender: "Female",
    ...(pictureUrl ? { pictureUrl } : {}),
    subjects: [
      { id: "s1", name: "English Language", classScore: 40, examScore: 42 },
      { id: "s2", name: "Mathematics", classScore: 38, examScore: 40 },
    ],
    processedSubjects: [],
    totalScore: 160,
    averageScore: 80,
    aggregate: 6,
    position: 1,
    rank: 1,
  } as unknown as ProcessedStudent;
}

function makeMultiWorkspaceIndex(): WorkspaceIndex {
  return {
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
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "cls-1b",
        name: "JHS 1B",
        level: "JHS",
        academicYear: "2025/2026",
        term: "First Term",
        examType: "TERMLY",
        studentCount: 1,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    levelGroups: [
      {
        id: "grp-1",
        name: "JHS 1",
        level: "JHS",
        classIds: [DEFAULT_CLASS_ID, "cls-1b"],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    updatedAt: NOW,
  };
}

function makeContext(overrides: Partial<SchoolContextType> = {}): SchoolContextType {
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
    students: [makeStudent("11111111-1111-4111-8111-111111111111", "Ama Mensah", "JHS 1A", PHOTO_DATA)],
    settings: makeSettings("JHS 1A"),
    workspaceIndex: makeMultiWorkspaceIndex(),
    activeClassId: DEFAULT_CLASS_ID,
    suspendPersistence: vi.fn(),
    resumePersistence: vi.fn(),
    markIncompleteRollback: vi.fn(),
    clearIncompleteRollback: vi.fn(),
    waitForMigration: vi.fn().mockResolvedValue(undefined),
    flushPendingWrites: vi.fn().mockResolvedValue(true),
    importClassBackup: vi.fn().mockResolvedValue({ ok: true }),
    ...overrides,
  } as unknown as SchoolContextType;
}

describe("DataBackup full-workspace export, low-RAM photo guard, and atomic restore", () => {
  beforeEach(() => {
    localStorage.clear();
    Object.values(storageMocks).forEach((mockFn) => mockFn.mockReset());
    showToast.mockReset();
    recordBackup.mockReset();
    captureEvent.mockReset();

    storageMocks.flushStorageWriteQueue.mockResolvedValue(undefined);
    storageMocks.hasStoredSnapshots.mockResolvedValue(false);
    storageMocks.loadWorkspaceSnapshotsForExport.mockResolvedValue(undefined);
    storageMocks.estimateWorkspaceMediaBytes.mockResolvedValue({
      studentPhotosBytes: 2.5 * 1024 * 1024,
      settingsMediaBytes: 100 * 1024,
      totalMediaBytes: 2.5 * 1024 * 1024,
      studentPhotosCount: 2,
    });
    storageMocks.replaceWorkspaceEntriesInStorage.mockResolvedValue(true);

    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:workspace-test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("hides the workspace scope toggle on a single-class workspace with no snapshots", async () => {
    const singleIndex: WorkspaceIndex = {
      version: 2,
      activeClassId: DEFAULT_CLASS_ID,
      classes: [makeMultiWorkspaceIndex().classes[0]],
      levelGroups: [],
      updatedAt: NOW,
    };

    render(
      <SchoolContext.Provider value={makeContext({ workspaceIndex: singleIndex })}>
        <DataBackup />
      </SchoolContext.Provider>,
    );

    await waitFor(() => expect(storageMocks.hasStoredSnapshots).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("radiogroup", { name: "Backup scope" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Class File" })).toBeVisible();
  });

  it("shows workspace scope options and checks student photos by default when media < 15 MB", async () => {
    render(
      <SchoolContext.Provider value={makeContext()}>
        <DataBackup />
      </SchoolContext.Provider>,
    );

    expect(screen.getByRole("radiogroup", { name: "Backup scope" })).toBeVisible();
    const workspaceRadio = screen.getByRole("radio", { name: /Entire Workspace/i });
    fireEvent.click(workspaceRadio);

    const photoCheckbox = await screen.findByRole("checkbox", {
      name: /Include student photos \(est\. 2\.5 MB\)/i,
    });
    expect(photoCheckbox).toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Workspace File" })).toBeVisible();
  });

  it("auto-unchecks student photos with a low-RAM warning when media >= 15 MB and excludes photos on export", async () => {
    storageMocks.estimateWorkspaceMediaBytes.mockResolvedValue({
      studentPhotosBytes: 18 * 1024 * 1024,
      settingsMediaBytes: 200 * 1024,
      totalMediaBytes: 18.2 * 1024 * 1024,
      studentPhotosCount: 120,
    });
    expect(18.2 * 1024 * 1024).toBeGreaterThanOrEqual(WORKSPACE_MEDIA_RAM_WARNING_BYTES);

    const capturedBlobs: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) capturedBlobs.push(obj);
      return "blob:workspace-no-photos";
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    storageMocks.loadFromStorageWithoutMediaResult.mockImplementation(async (key: string) => {
      if (key === "ges_v1_students") {
        return {
          status: "found",
          value: [makeStudent("stu-a1", "Ama Mensah", "JHS 1A")],
        };
      }
      return {
        status: "found",
        value: [makeStudent("stu-b1", "Kofi Boateng", "JHS 1B")],
      };
    });
    storageMocks.loadFromStorageResult.mockImplementation(async (key: string) => {
      if (key === "ges_v1_settings") {
        return { status: "found", value: makeSettings("JHS 1A") };
      }
      return { status: "found", value: makeSettings("JHS 1B") };
    });

    render(
      <SchoolContext.Provider value={makeContext()}>
        <DataBackup />
      </SchoolContext.Provider>,
    );

    fireEvent.click(screen.getByRole("radio", { name: /Entire Workspace/i }));

    const photoCheckbox = await screen.findByRole("checkbox", {
      name: /Include student photos \(est\. 18\.2 MB\)/i,
    });
    expect(photoCheckbox).not.toBeChecked();
    expect(screen.getByRole("alert")).toHaveTextContent(/15 MB/i);
    expect(screen.getByRole("alert")).toHaveTextContent(/Current Class \(\.repota\)/i);

    fireEvent.click(screen.getByRole("button", { name: "Save Workspace File" }));

    await waitFor(() => expect(recordBackup).toHaveBeenCalledTimes(1));
    expect(storageMocks.loadFromStorageWithoutMediaResult).toHaveBeenCalledTimes(2);
    expect(capturedBlobs).toHaveLength(1);
    expect(captureEvent).toHaveBeenCalledWith("Backup_Exported", {
      password_protected: false,
      delivery_method: "download",
      students_count: 2,
      is_demo: false,
      backup_scope: "workspace",
      classes_count: 2,
      included_student_photos: false,
    });
    const anchor = clickSpy.mock.instances[0] as HTMLAnchorElement | undefined;
    expect(anchor?.download).toMatch(/Workspace_2Classes_.*\.repota$/);

    // User can still manually re-check student photos if desired
    fireEvent.click(photoCheckbox);
    expect(photoCheckbox).toBeChecked();
  });

  it("exports a password-protected v2 workspace backup and restores it atomically via DataBackup", async () => {
    const capturedBlobs: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) capturedBlobs.push(obj);
      return "blob:workspace-pw";
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    storageMocks.loadFromStorageResult.mockImplementation(async (key: string) => {
      if (key === "ges_v1_students") {
        return {
          status: "found",
          value: [makeStudent("11111111-1111-4111-8111-111111111111", "Ama Mensah", "JHS 1A", PHOTO_DATA)],
        };
      }
      if (key === "ges_v1_settings") {
        return { status: "found", value: makeSettings("JHS 1A") };
      }
      if (key === "ges_v2_class_students:cls-1b") {
        return {
          status: "found",
          value: [makeStudent("22222222-2222-4222-8222-222222222222", "Kofi Boateng", "JHS 1B", PHOTO_DATA)],
        };
      }
      if (key === "ges_v2_class_settings:cls-1b") {
        return { status: "found", value: makeSettings("JHS 1B") };
      }
      return { status: "empty" };
    });

    const ctx = makeContext();
    const view = render(
      <SchoolContext.Provider value={ctx}>
        <DataBackup />
      </SchoolContext.Provider>,
    );

    fireEvent.click(screen.getByRole("radio", { name: /Entire Workspace/i }));
    await screen.findByRole("checkbox", { name: /Include student photos \(est\. 2\.5 MB\)/i });

    fireEvent.click(screen.getByRole("checkbox", { name: /Password protect this file/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save Encrypted Workspace" }));

    fireEvent.change(screen.getByLabelText(/Password \(min 4 characters\)/i), {
      target: { value: "pass1234" },
    });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
      target: { value: "pass1234" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Encrypt & Save/i }));

    await waitFor(() => expect(capturedBlobs).toHaveLength(1));
    const exportedText = await capturedBlobs[0].text();

    // Now import that encrypted v2 workspace file back in
    const reloadSpy = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
    const file = new File([exportedText], "workspace.repota", {
      type: "application/octet-stream",
    });
    const fileInput = view.container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    await screen.findByText("Password Required");
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "pass1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock File" }));

    await screen.findByRole("heading", { name: "Restore Entire Workspace?" });
    expect(screen.getByText(/2 classes · 2 students · 1 level group/i)).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Replace Entire Workspace" }));

    await waitFor(() =>
      expect(storageMocks.replaceWorkspaceEntriesInStorage).toHaveBeenCalledTimes(1),
    );
    expect(ctx.waitForMigration).toHaveBeenCalledTimes(1);
    expect(ctx.suspendPersistence).toHaveBeenCalledTimes(1);
    expect(storageMocks.flushStorageWriteQueue).toHaveBeenCalledTimes(1);
    expect(ctx.resumePersistence).not.toHaveBeenCalled();
    expect(ctx.clearIncompleteRollback).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Backup loaded. Reloading...")).toBeVisible();
    expect(captureEvent).toHaveBeenCalledWith("Backup_Restored", {
      students_count: 2,
      from_recovery_mode: false,
      had_warnings: expect.any(Boolean),
      backup_scope: "workspace",
      classes_count: 2,
      included_student_photos: true,
    });
    reloadSpy.mockRestore();
  });

  it("handles clean rollback vs IncompleteRollbackError during workspace restore, and supports recoveryOnly mode", async () => {
    const payload = createWorkspaceBackupPayload({
      workspaceIndex: makeMultiWorkspaceIndex(),
      classes: {
        [DEFAULT_CLASS_ID]: {
          students: [makeStudent("stu-a1", "Ama Mensah", "JHS 1A")],
          settings: makeSettings("JHS 1A") as unknown as Record<string, unknown>,
        },
        "cls-1b": {
          students: [makeStudent("stu-b1", "Kofi Boateng", "JHS 1B")],
          settings: makeSettings("JHS 1B") as unknown as Record<string, unknown>,
        },
      },
      includeStudentPhotos: false,
    });
    expect(payload.backupFormat).toBe(WORKSPACE_BACKUP_FORMAT);

    // 1. Clean batch failure -> resumes persistence and does NOT markIncompleteRollback
    storageMocks.loadFromStorageResult.mockResolvedValue({ status: "empty" });
    storageMocks.replaceWorkspaceEntriesInStorage.mockResolvedValueOnce(false);

    const ctx1 = makeContext();
    const view1 = render(
      <SchoolContext.Provider value={ctx1}>
        <DataBackup />
      </SchoolContext.Provider>,
    );

    const file1 = new File([JSON.stringify(payload)], "ws1.json", { type: "application/json" });
    fireEvent.change(view1.container.querySelector('input[type="file"]')!, {
      target: { files: [file1] },
    });
    await screen.findByRole("heading", { name: "Restore Entire Workspace?" });
    fireEvent.click(screen.getByRole("button", { name: "Replace Entire Workspace" }));

    await waitFor(() => expect(ctx1.resumePersistence).toHaveBeenCalledTimes(1));
    expect(ctx1.markIncompleteRollback).not.toHaveBeenCalled();
    view1.unmount();

    // 2. StorageBatchRollbackError -> calls markIncompleteRollback and keeps persistence suspended
    storageMocks.replaceWorkspaceEntriesInStorage.mockRejectedValueOnce(
      new StorageBatchRollbackError(),
    );

    const ctx2 = makeContext();
    const view2 = render(
      <SchoolContext.Provider value={ctx2}>
        <DataBackup />
      </SchoolContext.Provider>,
    );
    const file2 = new File([JSON.stringify(payload)], "ws2.json", { type: "application/json" });
    fireEvent.change(view2.container.querySelector('input[type="file"]')!, {
      target: { files: [file2] },
    });
    await screen.findByRole("heading", { name: "Restore Entire Workspace?" });
    fireEvent.click(screen.getByRole("button", { name: "Replace Entire Workspace" }));

    await waitFor(() => expect(ctx2.markIncompleteRollback).toHaveBeenCalledTimes(1));
    expect(ctx2.resumePersistence).not.toHaveBeenCalled();
    view2.unmount();

    // 3. recoveryOnly mode allows restoring workspace backup even when current storage reads fail
    storageMocks.loadFromStorageResult.mockResolvedValue({ status: "error" });
    storageMocks.replaceWorkspaceEntriesInStorage.mockResolvedValueOnce(true);

    const ctx3 = makeContext({ loadError: true, isRollbackIncomplete: true });
    const view3 = render(
      <SchoolContext.Provider value={ctx3}>
        <DataBackup recoveryOnly />
      </SchoolContext.Provider>,
    );
    const file3 = new File([JSON.stringify(payload)], "ws-recovery.json", {
      type: "application/json",
    });
    fireEvent.change(view3.container.querySelector('input[type="file"]')!, {
      target: { files: [file3] },
    });
    await screen.findByRole("heading", { name: "Restore Entire Workspace?" });
    fireEvent.click(screen.getByRole("button", { name: "Replace Entire Workspace" }));

    await waitFor(() =>
      expect(storageMocks.replaceWorkspaceEntriesInStorage).toHaveBeenCalledTimes(3),
    );
    expect(ctx3.clearIncompleteRollback).toHaveBeenCalledTimes(1);
    expect(captureEvent).toHaveBeenCalledWith(
      "Backup_Restored",
      expect.objectContaining({
        from_recovery_mode: true,
        backup_scope: "workspace",
        classes_count: 2,
      }),
    );
  });
});
