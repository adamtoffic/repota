import { createContext } from "react";
import type { AutoRemarksBatchOptions, AutoRemarksBatchResult } from "../utils/remarksBatch";
import type {
  AcademicPeriod,
  ClassWorkspaceMeta,
  ExamType,
  LevelGroup,
  ProcessedStudent,
  RankingScope,
  SchoolLevel,
  SchoolSettings,
  StudentRecord,
  WorkspaceIndex,
} from "../types";
import type { SingleClassImportMode } from "../utils/workspaceImportMatcher";
import type {
  TermRolloverOptions,
  TermRolloverResult,
  TermRolloverUndoSnapshot,
} from "../utils/termRollover";

export type LoadKeyStatus = "ok" | "error";
export type LoadStatus = {
  students: LoadKeyStatus;
  settings: LoadKeyStatus;
  workspaceIndex?: LoadKeyStatus;
};
export type RecoveryAction = "retry" | "fresh" | "import" | null;

export interface CreateClassOptions {
  name: string;
  level: SchoolLevel;
  academicYear?: string;
  term?: AcademicPeriod;
  examType?: ExamType;
  /** Copies subjects, SBA config, weights, and branding from an existing class while clearing class teacher details. */
  duplicateFromClassId?: string;
  initialSettings?: SchoolSettings;
  initialStudents?: StudentRecord[];
  isDemo?: boolean;
  /** Defaults to `true`. */
  switchToNew?: boolean;
}

export type ApplySettingsScope = "school_details" | "branding" | "both";

export interface ImportClassBackupOptions {
  students: unknown[];
  settings: Record<string, unknown>;
  mode: SingleClassImportMode;
  targetClassId?: string;
  newClassName?: string;
}

export interface SaveLevelGroupInput {
  id?: string;
  name: string;
  level: SchoolLevel;
  classIds: string[];
  subjectOverrides?: Record<string, string>;
  /** Optional report-card rank scope applied across member classes when explicitly selected in `LevelGroupModal`. */
  rankingScope?: RankingScope;
}

export interface SchoolWorkspaceType {
  workspaceIndex: WorkspaceIndex;
  activeClassId: string;
  activeClassMeta: ClassWorkspaceMeta;
  isSwitchingClass: boolean;
}

export interface SchoolActionsType {
  setSettings: React.Dispatch<React.SetStateAction<SchoolSettings>>;
  /**
   * @param silent - When `true` (or when `student.name === "New Student"`), suppresses the success toast and `Added_Student` analytics event (used during bulk imports).
   */
  addStudent: (student: StudentRecord, silent?: boolean) => void;
  deleteStudent: (id: string) => void;
  /**
   * Removes only students with zero scores entered (`subjects.length === 0` or every score `0`, matching `hasNoScoresEntered`);
   * partially scored pending students are preserved.
   */
  deletePendingStudents: () => void;
  /** @param silent - Suppresses the save confirmation toast for inline/auto-save edits. */
  updateStudent: (updatedStudent: StudentRecord, silent?: boolean) => void;
  /** Atomically applies a multi-student state transition in a single render and persistence cycle. */
  batchUpdateStudents?: (
    updater: (prev: StudentRecord[]) => StudentRecord[],
    options?: { silent?: boolean },
  ) => void;
  clearAllScores: () => void;
  clearStudentScores: (id: string) => void;
  removeAllStudentPhotos: () => void;
  /** Removes every student record while keeping `SchoolSettings` intact. */
  clearAllStudents: () => void;
  /** Atomically wipes students, settings, media blobs, PIN/biometric locks, and device preferences back to a first-visit state. */
  resetAllAppData: () => Promise<boolean>;
  loadDemoData: () => Promise<void> | void;
  updateClassNameForAll: (newClassName: string) => void;
  /** Compares `settings.subjectComponentMap` against existing students' `classScoreComponents` to flag missing, extra, or outdated task definitions. */
  detectComponentMismatches: () => { hasOutdated: boolean; hasMissing: boolean };
  /** Reconciles every student's `classScoreComponents` (and weighted `classScore`) with `settings.subjectComponentMap`. */
  syncSubjectComponentsFromSettings: () => void;
  /** Atomically appends missing default subjects and reconciles SBA components in one state update. */
  syncClassSubjectsAndSba?: () => { subjectsAddedCount: number; sbaSyncedCount: number };
  /**
   * Atomically updates SBA settings (`subjectComponentMap` and derived `componentLibrary`) and immediately
   * reconciles all student records in one step without a manual Sync step.
   */
  applySbaConfig: (
    updater: (prev: SchoolSettings) => {
      settings: SchoolSettings;
      renamedTasks?: Record<string, string>;
      onClearTasks?: "preserve_class_score" | "zero";
    },
    options?: { silent?: boolean; toastMessage?: string },
  ) => SchoolSettings;
  /**
   * Atomically updates grading weights (`classScoreMax`, `examScoreMax`, optional `examType`) and updates
   * existing student scores (losslessly recomputing SBA-tracked subjects; rescaling or clamping direct/exam scores).
   */
  updateAssessmentWeights: (
    nextClassScoreMax: number,
    nextExamScoreMax: number,
    options?: { examType?: ExamType; scoreMode?: "rescale" | "clamp"; silent?: boolean },
  ) => SchoolSettings;
  checkDuplicateName: (name: string) => boolean;
  restoreDefaults: () => void;
  autoGenerateRemarks: (
    onProgress?: (current: number, total: number) => void,
    options?: AutoRemarksBatchOptions,
  ) => Promise<Omit<AutoRemarksBatchResult, "students">> | Promise<void> | void;
  retryLoad: () => void;
  startFresh: () => void;
  /** Pauses debounced storage auto-writes (e.g., before backup import or recovery). */
  suspendPersistence: () => void;
  /** Resumes debounced storage auto-writes; no-op while `isRollbackIncomplete` protection is active. */
  resumePersistence: () => void;
  /** Persists `repota_incomplete_rollback` in `localStorage` so persistence stays locked across reloads until recovery succeeds. */
  markIncompleteRollback: () => void;
  /** Clears `repota_incomplete_rollback` after a full recovery restore or deliberate fresh reset. */
  clearIncompleteRollback: () => void;
  /** Serializes mutually exclusive recovery actions (`"retry" | "fresh" | "import"`). */
  setActiveRecoveryAction?: (action: RecoveryAction) => void;
  /** Waits for startup `localStorage` to IndexedDB migration to settle; rejects after `MIGRATION_WAIT_TIMEOUT_MS`. */
  waitForMigration?: () => Promise<void>;
  /** Immediately persists any debounced student/settings edits to storage. */
  flushPendingWrites?: () => Promise<boolean>;
  /** Flushes pending drafts/writes, loads `classId` from storage, switches active class, and checks SBA mismatches. */
  switchClass?: (classId: string) => Promise<boolean>;
  /** Creates a blank or duplicated class workspace and persists `ges_v2_workspace_index`. */
  createClass?: (options: CreateClassOptions) => Promise<ClassWorkspaceMeta | null>;
  /** Renames a class in workspace metadata and updates its settings (plus student `className` by default). */
  renameClass?: (
    classId: string,
    nextName: string,
    options?: { updateStudentClassNames?: boolean },
  ) => Promise<boolean>;
  /** Deletes a non-sole class, prunes `LevelGroup` memberships, and removes its scoped storage & `media-blobs`. */
  deleteClass?: (classId: string) => Promise<boolean>;
  /** Explicitly copies school identity/fees/staff or template branding to selected sibling classes without altering class/subject config. */
  applySettingsToClasses?: (
    targetClassIds: string[],
    scope: ApplySettingsScope,
  ) => Promise<{ updatedCount: number; failedCount: number }>;
  /** Imports a single-class `.repota` backup as an update to an existing class, a new class, or a current-class replacement. */
  importClassBackup?: (
    options: ImportClassBackupOptions,
  ) => Promise<{ ok: boolean; classId?: string; hasSbaMismatch?: boolean }>;
  /** Removes all `demo-` students, `isDemo` classes, and `isDemo` snapshots across the workspace while keeping at least one real class. */
  clearAllDemoData?: () => Promise<{
    ok: boolean;
    removedStudentsCount: number;
    removedClassesCount: number;
    removedSnapshotsCount?: number;
  }>;
  /** Creates or updates a `LevelGroup` in `ges_v2_workspace_index` after validating level/exam compatibility. */
  saveLevelGroup?: (input: SaveLevelGroupInput) => Promise<LevelGroup | null>;
  /** Deletes a `LevelGroup` from `ges_v2_workspace_index` without modifying its member classes. */
  deleteLevelGroup?: (groupId: string) => Promise<boolean>;
  /** Seeds a 3-stream JHS 1 demo workspace (`JHS 1A`, `JHS 1B`, `JHS 1C`) grouped under `"JHS 1"` plus a sample previous-term snapshot. */
  loadMultiClassDemo?: () => Promise<{
    ok: boolean;
    groupId?: string;
    classIds?: string[];
    snapshotId?: string;
  }>;
  /** Registers a synchronous form-draft flusher (e.g., `SettingsFormProvider`) invoked immediately before class switching. */
  registerBeforeClassSwitchFlush?: (flusher: () => void) => () => void;
  /** Returns the current active class ID synchronously (for unmount guards without stale closures). */
  getActiveClassId?: () => string;
  /**
   * Archives photo-free `TermSnapshot`s (`source: "rollover"`), advances term/year/class metadata,
   * resets per-term scores and statuses while preserving student IDs & `media-blobs` photos,
   * and commits everything atomically with an undo snapshot fallback.
   */
  rolloverTerms?: (options: TermRolloverOptions) => Promise<TermRolloverResult>;
  /** Restores pre-rollover students, settings, workspace index, and removes rollover-created snapshots. */
  undoTermRollover?: (undoSnapshot: TermRolloverUndoSnapshot) => Promise<boolean>;
}

export interface SchoolLifecycleType {
  /** `true` once startup storage hydration (or `LOAD_TIMEOUT_MS` expiry) settles; `DataGate` gates rendering on this. */
  isDataLoaded: boolean;
  /** `true` when IndexedDB/storage initialization succeeded on the current attempt. */
  isStorageReady: boolean;
  loadStatus: LoadStatus;
  loadError: boolean;
  /** `true` while debounced auto-writes to IndexedDB/`localStorage` are paused. */
  isPersistenceSuspended: boolean;
  /** `true` when a previous failed atomic import left `repota_incomplete_rollback` flagged in `localStorage`. */
  isRollbackIncomplete: boolean;
  /** `true` while local state differs from the 500ms debounced snapshot queued for storage persistence. */
  isSaving: boolean;
  /** Non-null when the most recent storage persistence attempt failed. */
  saveError?: string | null;
  lastSaved?: Date;
  activeRecoveryAction?: RecoveryAction;
}

export interface SchoolContextType extends SchoolActionsType, SchoolLifecycleType {
  students: ProcessedStudent[];
  settings: SchoolSettings;
  workspaceIndex?: WorkspaceIndex;
  activeClassId?: string;
}

// Split slice contexts prevent unrelated components from re-rendering when another slice changes;
// `SchoolContext` combines all slices for legacy consumers and isolated test wrappers.
export const SchoolStudentsContext = createContext<ProcessedStudent[] | undefined>(undefined);
export const SchoolSettingsContext = createContext<SchoolSettings | undefined>(undefined);
export const SchoolActionsContext = createContext<SchoolActionsType | undefined>(undefined);
export const SchoolLifecycleContext = createContext<SchoolLifecycleType | undefined>(undefined);
export const SchoolWorkspaceContext = createContext<SchoolWorkspaceType | undefined>(undefined);
export const SchoolContext = createContext<SchoolContextType | undefined>(undefined);
