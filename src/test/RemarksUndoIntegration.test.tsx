import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../constants/defaultSettings";
import type { StudentRecord } from "../types";

const toastMock = vi.hoisted(() => ({
  showToast: vi.fn(),
  dismissToast: vi.fn(),
}));

const storage = vi.hoisted(() => ({
  initStorage: vi.fn(),
  loadFromStorageResult: vi.fn(),
  saveToStorage: vi.fn(),
  saveEntriesToStorage: vi.fn(),
  migrateFromLocalStorage: vi.fn(),
  createBackupHeartbeat: vi.fn(),
}));

vi.mock("../hooks/useToast", () => ({
  useToast: () => toastMock,
}));

vi.mock("../utils/idbStorage", () => ({
  IDB_KEYS: { STUDENTS: "ges_v1_students", SETTINGS: "ges_v1_settings" },
  getStorageType: vi.fn(() => "indexeddb"),
  subscribeToStorageSync: vi.fn(() => () => {}),
  ...storage,
}));

vi.mock("../utils/dataProtection", () => ({
  createBackupHeartbeat: storage.createBackupHeartbeat,
  requestPersistentStorage: vi.fn(),
  detectDataLoss: vi.fn(() => false),
}));

import { SchoolProvider } from "../context/SchoolContext";
import { useSchoolData } from "../hooks/useSchoolData";

describe("SchoolContext autoGenerateRemarks guarded Undo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storage.initStorage.mockResolvedValue(undefined);
    storage.migrateFromLocalStorage.mockResolvedValue({ success: true });
    storage.saveToStorage.mockResolvedValue(true);
    storage.saveEntriesToStorage.mockResolvedValue(true);
  });

  it("restores previous teacherRemark/conduct/interest on Undo and ignores stale Undo actions", async () => {
    const initialStudents: StudentRecord[] = [
      {
        id: "stu-undo-1",
        name: "Ama Mensah",
        className: "JHS 2A",
        gender: "Female",
        teacherRemark: "Original custom note.",
        conduct: "Original conduct.",
        interest: "Original interest.",
        subjects: [
          { id: "m1", name: "Mathematics", classScore: 42, examScore: 44 },
          { id: "e1", name: "English Language", classScore: 38, examScore: 40 },
        ],
      },
    ];

    storage.loadFromStorageResult.mockImplementation(async (key: string) => {
      if (key === "ges_v1_students") return { status: "found", value: initialStudents };
      if (key === "ges_v1_settings")
        return { status: "found", value: { ...DEFAULT_SETTINGS, level: "JHS", className: "JHS 2A" } };
      return { status: "empty" };
    });

    toastMock.showToast.mockImplementation(() => "toast-1");

    const wrapper = ({ children }: { children: ReactNode }) => (
      <SchoolProvider>{children}</SchoolProvider>
    );
    const { result } = renderHook(() => useSchoolData(), { wrapper });
    await waitFor(() => expect(result.current.isDataLoaded).toBe(true));

    // 1. Overwrite run -> captures first Undo callback
    await act(async () => {
      await result.current.autoGenerateRemarks(undefined, { mode: "overwrite_all" });
    });

    expect(result.current.students[0].teacherRemark).not.toBe("Original custom note.");
    const firstToastCall = toastMock.showToast.mock.calls.find(
      (call) => call[2]?.label === "Undo",
    );
    expect(firstToastCall).toBeDefined();
    const firstUndo = firstToastCall![2].onClick as () => void;

    // 2. Second overwrite run invalidates first Undo
    toastMock.showToast.mockClear();
    await act(async () => {
      await result.current.autoGenerateRemarks(undefined, { mode: "overwrite_all" });
    });
    const remarkAfterSecondRun = result.current.students[0].teacherRemark;

    // Stale first Undo must be a no-op
    act(() => {
      firstUndo();
    });
    expect(result.current.students[0].teacherRemark).toBe(remarkAfterSecondRun);

    // 3. Valid second Undo restores the state from right before the second run
    const secondToastCall = toastMock.showToast.mock.calls.find(
      (call) => call[2]?.label === "Undo",
    );
    expect(secondToastCall).toBeDefined();
    const secondUndo = secondToastCall![2].onClick as () => void;
    act(() => {
      secondUndo();
    });
    expect(result.current.students[0].teacherRemark).not.toBe(remarkAfterSecondRun);
    expect(toastMock.showToast).toHaveBeenCalledWith("Auto-generated remarks undone.", "info");
  });
});
