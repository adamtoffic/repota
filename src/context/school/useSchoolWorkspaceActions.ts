import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { DEFAULT_FACTORY_SETTINGS } from "../../constants/defaultSettings";
import type { ToastType } from "../../hooks/useToast";
import {
  DEFAULT_CLASS_ID,
  parseTermSnapshotIndex,
  termSnapshotIndexSchema,
  workspaceIndexSchema,
} from "../../schemas/workspaceSchema";
import type {
  ClassWorkspaceMeta,
  LevelGroup,
  SchoolSettings,
  StudentRecord,
  TermSnapshotMeta,
  WorkspaceIndex,
} from "../../types";
import { captureEvent } from "../../utils/analytics";
import { createBackupHeartbeat } from "../../utils/dataProtection";
import * as idbStorageApi from "../../utils/idbStorage";
import {
  loadFromStorageResult,
  saveEntriesToStorage,
  saveToStorage,
} from "../../utils/idbStorage";
import { validateLevelGroupCandidate } from "../../utils/levelRanking";
import { setUnsavedChanges } from "../../utils/preloadErrorHandler";
import { isDemoStudent } from "../../utils/reportAnalytics";
import { stripDerivedStudentFields } from "../../utils/studentSanitizer";
import {
  buildTermSnapshot,
  deleteDemoTermSnapshots,
  isDemoOnlyDataset,
  loadTermSnapshotIndex,
  notifySnapshotsUpdated,
  resolveSnapshotIndexKey,
  resolveSnapshotKey,
} from "../../utils/termSnapshots";
import {
  applyClassRollover,
  validateRolloverAcademicYear,
  validateRolloverTransition,
  type TermRolloverClassSummary,
  type TermRolloverOptions,
  type TermRolloverResult,
  type TermRolloverUndoClassState,
  type TermRolloverUndoSnapshot,
} from "../../utils/termRollover";
import type {
  ApplySettingsScope,
  CreateClassOptions,
  ImportClassBackupOptions,
  SaveLevelGroupInput,
} from "../SchoolContextDefinition";
import {
  type LoadStatus,
  buildBlankClassSettings,
  buildDuplicatedClassSettings,
  getWorkspaceIndexStorageKey,
  mergeSharedSettingsForTarget,
  parseHydratedSettingsValue,
  parseHydratedStudentsValue,
  pruneDeletedClassFromLevelGroups,
  pruneIncompatibleClassFromLevelGroups,
  resolveClassSettingsStorageKey,
  resolveClassStudentsStorageKey,
  syncClassMetaFromData,
} from "./schoolStorageHelpers";

type ShowToastFn = (
  message: string,
  type?: ToastType,
  action?: { label: string; onClick: () => void },
) => void;

function generateWorkspaceClassId(): string {
  const raw =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return `cls-${raw}`;
}

function generateLevelGroupId(): string {
  const raw =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return `grp-${raw}`;
}

function sanitizeSubjectOverrides(
  overrides: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!overrides) return undefined;
  const cleaned: Record<string, string> = {};
  for (const [rawKey, rawVal] of Object.entries(overrides)) {
    const key = rawKey.trim();
    const val = rawVal.trim();
    if (key && val) {
      cleaned[key] = val;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export async function deleteClassStorageEntries(classId: string): Promise<void> {
  if (
    Object.prototype.hasOwnProperty.call(idbStorageApi, "deleteClassStorage") &&
    typeof idbStorageApi.deleteClassStorage === "function"
  ) {
    await idbStorageApi.deleteClassStorage(classId);
    return;
  }
  if (
    Object.prototype.hasOwnProperty.call(idbStorageApi, "deleteFromStorage") &&
    typeof idbStorageApi.deleteFromStorage === "function"
  ) {
    await idbStorageApi.deleteFromStorage(resolveClassStudentsStorageKey(classId));
    await idbStorageApi.deleteFromStorage(resolveClassSettingsStorageKey(classId));
  }
}

export interface UseSchoolWorkspaceActionsParams {
  isDataLoaded: boolean;
  isLockedRef: MutableRefObject<boolean>;
  persistenceSuspendedRef: MutableRefObject<boolean>;
  isSwitchingClassRef: MutableRefObject<boolean>;
  setIsSwitchingClass: Dispatch<SetStateAction<boolean>>;
  studentsRef: MutableRefObject<StudentRecord[]>;
  settingsRef: MutableRefObject<SchoolSettings>;
  workspaceIndexRef: MutableRefObject<WorkspaceIndex>;
  activeClassIdRef: MutableRefObject<string>;
  hasPersistedWorkspaceIndexRef: MutableRefObject<boolean>;
  lastPersistedWorkspaceIndexRef: MutableRefObject<WorkspaceIndex | null>;
  lastPersistedStudentsRef: MutableRefObject<StudentRecord[] | null>;
  lastPersistedSettingsRef: MutableRefObject<SchoolSettings | null>;
  studentsWriteSeqRef: MutableRefObject<number>;
  settingsWriteSeqRef: MutableRefObject<number>;
  isSavingRef: MutableRefObject<boolean>;
  showToastRef: MutableRefObject<ShowToastFn>;
  setStudents: Dispatch<SetStateAction<StudentRecord[]>>;
  setSettings: Dispatch<SetStateAction<SchoolSettings>>;
  setWorkspaceIndex: Dispatch<SetStateAction<WorkspaceIndex>>;
  setStudentsSaveError: Dispatch<SetStateAction<string | null>>;
  setSettingsSaveError: Dispatch<SetStateAction<string | null>>;
  setLoadStatus: Dispatch<SetStateAction<LoadStatus>>;
  setLastSaved: Dispatch<SetStateAction<Date | undefined>>;
  flushPendingWrites: () => Promise<boolean>;
  runBeforeClassSwitchFlushers: () => void;
  markIncompleteRollback: () => void;
  notifySbaMismatchIfNeeded: (
    nextStudents: StudentRecord[],
    nextSettings: SchoolSettings,
  ) => boolean;
}

/**
 * Encapsulates multi-class workspace CRUD, class switching, selective settings propagation,
 * workspace-aware backup import, and full demo cleanup, serialized behind `isSwitchingClassRef`.
 */
export function useSchoolWorkspaceActions({
  isDataLoaded,
  isLockedRef,
  persistenceSuspendedRef,
  isSwitchingClassRef,
  setIsSwitchingClass,
  studentsRef,
  settingsRef,
  workspaceIndexRef,
  activeClassIdRef,
  hasPersistedWorkspaceIndexRef,
  lastPersistedWorkspaceIndexRef,
  lastPersistedStudentsRef,
  lastPersistedSettingsRef,
  studentsWriteSeqRef,
  settingsWriteSeqRef,
  isSavingRef,
  showToastRef,
  setStudents,
  setSettings,
  setWorkspaceIndex,
  setStudentsSaveError,
  setSettingsSaveError,
  setLoadStatus,
  setLastSaved,
  flushPendingWrites,
  runBeforeClassSwitchFlushers,
  markIncompleteRollback,
  notifySbaMismatchIfNeeded,
}: UseSchoolWorkspaceActionsParams) {
  const applyActiveClassState = useCallback(
    (
      nextClassId: string,
      nextStudents: StudentRecord[],
      nextSettings: SchoolSettings,
      nextIndex: WorkspaceIndex,
      options?: { persistedIndex?: boolean },
    ) => {
      ++studentsWriteSeqRef.current;
      ++settingsWriteSeqRef.current;
      activeClassIdRef.current = nextClassId;
      studentsRef.current = nextStudents;
      settingsRef.current = nextSettings;
      lastPersistedStudentsRef.current = nextStudents;
      lastPersistedSettingsRef.current = nextSettings;
      workspaceIndexRef.current = nextIndex;
      if (options?.persistedIndex !== undefined) {
        hasPersistedWorkspaceIndexRef.current = options.persistedIndex;
        lastPersistedWorkspaceIndexRef.current = options.persistedIndex ? nextIndex : null;
      } else {
        hasPersistedWorkspaceIndexRef.current = true;
        lastPersistedWorkspaceIndexRef.current = nextIndex;
      }
      isSavingRef.current = false;
      setStudentsSaveError(null);
      setSettingsSaveError(null);
      setLoadStatus({ students: "ok", settings: "ok", workspaceIndex: "ok" });
      setUnsavedChanges("school-context-debounce", false);
      setUnsavedChanges("school-context-students-write", false);
      setUnsavedChanges("school-context-settings-write", false);
      setStudents(nextStudents);
      setSettings(nextSettings);
      setWorkspaceIndex(nextIndex);
    },
    [
      activeClassIdRef,
      hasPersistedWorkspaceIndexRef,
      isSavingRef,
      lastPersistedSettingsRef,
      lastPersistedStudentsRef,
      lastPersistedWorkspaceIndexRef,
      setLoadStatus,
      setSettings,
      setSettingsSaveError,
      setStudents,
      setStudentsSaveError,
      setWorkspaceIndex,
      settingsRef,
      settingsWriteSeqRef,
      studentsRef,
      studentsWriteSeqRef,
      workspaceIndexRef,
    ],
  );

  const switchClass = useCallback(
    async (targetClassId: string): Promise<boolean> => {
      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
        return false;
      }
      if (isSwitchingClassRef.current) {
        return false;
      }
      if (targetClassId === activeClassIdRef.current) {
        return true;
      }
      const targetMeta = workspaceIndexRef.current.classes.find((cls) => cls.id === targetClassId);
      if (!targetMeta) {
        showToastRef.current("Selected class could not be found.", "error");
        return false;
      }

      isSwitchingClassRef.current = true;
      setIsSwitchingClass(true);

      try {
        runBeforeClassSwitchFlushers();
        const flushed = await flushPendingWrites();
        if (!flushed) {
          showToastRef.current("Could not save current class changes before switching.", "error");
          return false;
        }

        const [studentsRes, settingsRes] = await Promise.all([
          loadFromStorageResult<StudentRecord[]>(resolveClassStudentsStorageKey(targetClassId)),
          loadFromStorageResult<SchoolSettings>(resolveClassSettingsStorageKey(targetClassId)),
        ]);

        if (studentsRes.status === "error" || settingsRes.status === "error") {
          showToastRef.current("Could not load the selected class from storage.", "error");
          return false;
        }

        const nextStudents =
          studentsRes.status === "found"
            ? parseHydratedStudentsValue(studentsRes.value, true)
            : [];
        const nextSettings =
          settingsRes.status === "found"
            ? parseHydratedSettingsValue(settingsRes.value, "class switch")
            : DEFAULT_FACTORY_SETTINGS;

        if (!nextStudents || !nextSettings) {
          showToastRef.current("Selected class data is invalid and could not be loaded.", "error");
          return false;
        }

        const nowIso = new Date().toISOString();
        const nextIndex = workspaceIndexSchema.parse({
          ...workspaceIndexRef.current,
          activeClassId: targetClassId,
          classes: workspaceIndexRef.current.classes.map((cls) =>
            cls.id === targetClassId
              ? syncClassMetaFromData(cls, nextSettings, nextStudents.length, nowIso)
              : cls,
          ),
          updatedAt: nowIso,
        });

        const indexSaved = await saveToStorage(getWorkspaceIndexStorageKey(), nextIndex);
        if (!indexSaved) {
          showToastRef.current("Could not switch active class. Check device storage.", "error");
          return false;
        }

        applyActiveClassState(targetClassId, nextStudents, nextSettings, nextIndex);
        notifySbaMismatchIfNeeded(nextStudents, nextSettings);
        return true;
      } catch (err) {
        console.error("switchClass failed:", err);
        showToastRef.current("Could not switch classes. Please try again.", "error");
        return false;
      } finally {
        isSwitchingClassRef.current = false;
        setIsSwitchingClass(false);
      }
    },
    [
      activeClassIdRef,
      applyActiveClassState,
      flushPendingWrites,
      isDataLoaded,
      isLockedRef,
      isSwitchingClassRef,
      notifySbaMismatchIfNeeded,
      persistenceSuspendedRef,
      runBeforeClassSwitchFlushers,
      setIsSwitchingClass,
      showToastRef,
      workspaceIndexRef,
    ],
  );

  const createClass = useCallback(
    async (options: CreateClassOptions): Promise<ClassWorkspaceMeta | null> => {
      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
        return null;
      }
      if (isSwitchingClassRef.current) {
        return null;
      }
      const trimmedName = options.name.trim();
      if (!trimmedName) {
        showToastRef.current("Class name is required.", "error");
        return null;
      }

      isSwitchingClassRef.current = true;
      setIsSwitchingClass(true);

      try {
        runBeforeClassSwitchFlushers();
        const flushed = await flushPendingWrites();
        if (!flushed) {
          showToastRef.current("Could not save current class changes.", "error");
          return null;
        }

        let nextSettings: SchoolSettings;
        if (options.initialSettings) {
          const parsed = parseHydratedSettingsValue(
            { ...options.initialSettings, className: trimmedName },
            "create class",
          );
          nextSettings = parsed ?? { ...options.initialSettings, className: trimmedName };
        } else if (options.duplicateFromClassId) {
          let sourceSettings: SchoolSettings | null = null;
          if (options.duplicateFromClassId === activeClassIdRef.current) {
            sourceSettings = settingsRef.current;
          } else {
            const sourceRes = await loadFromStorageResult<SchoolSettings>(
              resolveClassSettingsStorageKey(options.duplicateFromClassId),
            );
            if (sourceRes.status === "found") {
              sourceSettings = parseHydratedSettingsValue(sourceRes.value, "duplicate class");
            } else if (sourceRes.status === "empty") {
              sourceSettings = DEFAULT_FACTORY_SETTINGS;
            }
          }
          if (!sourceSettings) {
            showToastRef.current("Could not read source class settings to duplicate.", "error");
            return null;
          }
          nextSettings = buildDuplicatedClassSettings(sourceSettings, trimmedName, {
            academicYear: options.academicYear,
            term: options.term,
            examType: options.examType,
          });
        } else {
          nextSettings = buildBlankClassSettings(settingsRef.current, {
            name: trimmedName,
            level: options.level,
            academicYear: options.academicYear,
            term: options.term,
            examType: options.examType,
          });
        }

        const nextStudents = (options.initialStudents ?? []).map(stripDerivedStudentFields);
        const newClassId = generateWorkspaceClassId();
        const nowIso = new Date().toISOString();

        const newMeta: ClassWorkspaceMeta = {
          id: newClassId,
          name: nextSettings.className?.trim() || trimmedName,
          level: nextSettings.level,
          academicYear: nextSettings.academicYear,
          term: nextSettings.term,
          examType: nextSettings.examType ?? "TERMLY",
          studentCount: nextStudents.length,
          ...(options.isDemo ? { isDemo: true } : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const shouldSwitch = options.switchToNew !== false;
        const syncedClasses = workspaceIndexRef.current.classes.map((cls) =>
          cls.id === activeClassIdRef.current
            ? syncClassMetaFromData(cls, settingsRef.current, studentsRef.current.length, nowIso)
            : cls,
        );

        const nextIndex = workspaceIndexSchema.parse({
          ...workspaceIndexRef.current,
          activeClassId: shouldSwitch ? newClassId : workspaceIndexRef.current.activeClassId,
          classes: [...syncedClasses, newMeta],
          updatedAt: nowIso,
        });

        const entries: Array<{ key: string; value: unknown }> = [
          { key: resolveClassStudentsStorageKey(newClassId), value: nextStudents },
          { key: resolveClassSettingsStorageKey(newClassId), value: nextSettings },
          { key: getWorkspaceIndexStorageKey(), value: nextIndex },
        ];

        // Persist default class entries alongside index when first leaving single-class mode
        if (!hasPersistedWorkspaceIndexRef.current && activeClassIdRef.current === DEFAULT_CLASS_ID) {
          entries.push(
            {
              key: resolveClassStudentsStorageKey(DEFAULT_CLASS_ID),
              value: studentsRef.current,
            },
            {
              key: resolveClassSettingsStorageKey(DEFAULT_CLASS_ID),
              value: settingsRef.current,
            },
          );
        }

        const saved = await saveEntriesToStorage(entries);
        if (!saved) {
          showToastRef.current("Could not create class. Check device storage.", "error");
          return null;
        }

        if (shouldSwitch) {
          applyActiveClassState(newClassId, nextStudents, nextSettings, nextIndex);
        } else {
          hasPersistedWorkspaceIndexRef.current = true;
          lastPersistedWorkspaceIndexRef.current = nextIndex;
          workspaceIndexRef.current = nextIndex;
          setWorkspaceIndex(nextIndex);
        }

        return newMeta;
      } catch (err) {
        if (err instanceof Error && err.name === "StorageBatchRollbackError") {
          markIncompleteRollback();
        }
        console.error("createClass failed:", err);
        showToastRef.current("Could not create class. Please try again.", "error");
        return null;
      } finally {
        isSwitchingClassRef.current = false;
        setIsSwitchingClass(false);
      }
    },
    [
      activeClassIdRef,
      applyActiveClassState,
      flushPendingWrites,
      hasPersistedWorkspaceIndexRef,
      isDataLoaded,
      isLockedRef,
      isSwitchingClassRef,
      lastPersistedWorkspaceIndexRef,
      markIncompleteRollback,
      persistenceSuspendedRef,
      runBeforeClassSwitchFlushers,
      setIsSwitchingClass,
      setWorkspaceIndex,
      settingsRef,
      showToastRef,
      studentsRef,
      workspaceIndexRef,
    ],
  );

  const renameClass = useCallback(
    async (
      classId: string,
      nextName: string,
      options?: { updateStudentClassNames?: boolean },
    ): Promise<boolean> => {
      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
        return false;
      }
      if (isSwitchingClassRef.current) {
        return false;
      }
      const trimmed = nextName.trim();
      if (!trimmed) {
        showToastRef.current("Class name cannot be empty.", "error");
        return false;
      }
      const targetMeta = workspaceIndexRef.current.classes.find((cls) => cls.id === classId);
      if (!targetMeta) return false;

      isSwitchingClassRef.current = true;
      setIsSwitchingClass(true);

      try {
        const isTargetActive = classId === activeClassIdRef.current;
        if (isTargetActive) {
          runBeforeClassSwitchFlushers();
        }
        const flushed = await flushPendingWrites();
        if (!flushed) {
          showToastRef.current("Could not save pending changes before renaming.", "error");
          return false;
        }

        let targetStudents: StudentRecord[] | null = null;
        let targetSettings: SchoolSettings | null = null;

        if (isTargetActive) {
          targetStudents = studentsRef.current;
          targetSettings = settingsRef.current;
        } else {
          const [stuRes, cfgRes] = await Promise.all([
            loadFromStorageResult<StudentRecord[]>(resolveClassStudentsStorageKey(classId)),
            loadFromStorageResult<SchoolSettings>(resolveClassSettingsStorageKey(classId)),
          ]);
          if (stuRes.status === "error" || cfgRes.status === "error") {
            showToastRef.current("Could not load class data to rename.", "error");
            return false;
          }
          targetStudents =
            stuRes.status === "found" ? parseHydratedStudentsValue(stuRes.value, true) : [];
          targetSettings =
            cfgRes.status === "found"
              ? parseHydratedSettingsValue(cfgRes.value, "rename class")
              : DEFAULT_FACTORY_SETTINGS;
        }

        if (!targetStudents || !targetSettings) {
          showToastRef.current("Class data is invalid and cannot be renamed.", "error");
          return false;
        }

        const updatedSettings: SchoolSettings = { ...targetSettings, className: trimmed };
        const shouldUpdateStudentNames = options?.updateStudentClassNames !== false;
        const updatedStudents = shouldUpdateStudentNames
          ? targetStudents.map((s) => ({ ...s, className: trimmed }))
          : targetStudents;

        const nowIso = new Date().toISOString();
        const nextIndex = workspaceIndexSchema.parse({
          ...workspaceIndexRef.current,
          classes: workspaceIndexRef.current.classes.map((cls) =>
            cls.id === classId
              ? syncClassMetaFromData(cls, updatedSettings, updatedStudents.length, nowIso)
              : cls,
          ),
          updatedAt: nowIso,
        });

        const saved = await saveEntriesToStorage([
          { key: resolveClassStudentsStorageKey(classId), value: updatedStudents },
          { key: resolveClassSettingsStorageKey(classId), value: updatedSettings },
          { key: getWorkspaceIndexStorageKey(), value: nextIndex },
        ]);
        if (!saved) {
          showToastRef.current("Could not rename class. Check device storage.", "error");
          return false;
        }

        if (isTargetActive) {
          applyActiveClassState(classId, updatedStudents, updatedSettings, nextIndex);
        } else {
          hasPersistedWorkspaceIndexRef.current = true;
          lastPersistedWorkspaceIndexRef.current = nextIndex;
          workspaceIndexRef.current = nextIndex;
          setWorkspaceIndex(nextIndex);
        }
        return true;
      } catch (err) {
        if (err instanceof Error && err.name === "StorageBatchRollbackError") {
          markIncompleteRollback();
        }
        showToastRef.current("Could not rename class. Please try again.", "error");
        return false;
      } finally {
        isSwitchingClassRef.current = false;
        setIsSwitchingClass(false);
      }
    },
    [
      activeClassIdRef,
      applyActiveClassState,
      flushPendingWrites,
      hasPersistedWorkspaceIndexRef,
      isDataLoaded,
      isLockedRef,
      isSwitchingClassRef,
      lastPersistedWorkspaceIndexRef,
      markIncompleteRollback,
      persistenceSuspendedRef,
      runBeforeClassSwitchFlushers,
      setIsSwitchingClass,
      setWorkspaceIndex,
      settingsRef,
      showToastRef,
      studentsRef,
      workspaceIndexRef,
    ],
  );

  const deleteClass = useCallback(
    async (classId: string): Promise<boolean> => {
      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
        return false;
      }
      if (isSwitchingClassRef.current) {
        return false;
      }
      const currentClasses = workspaceIndexRef.current.classes;
      if (currentClasses.length <= 1) {
        showToastRef.current("You must keep at least one class in the workspace.", "error");
        return false;
      }
      const remaining = currentClasses.filter((cls) => cls.id !== classId);
      if (remaining.length === currentClasses.length) {
        return false;
      }

      isSwitchingClassRef.current = true;
      setIsSwitchingClass(true);

      try {
        const isDeletingActive = classId === activeClassIdRef.current;
        if (!isDeletingActive) {
          runBeforeClassSwitchFlushers();
          const flushed = await flushPendingWrites();
          if (!flushed) {
            showToastRef.current("Could not save active class changes before deleting.", "error");
            return false;
          }
        }

        const nextActiveId = isDeletingActive ? remaining[0].id : activeClassIdRef.current;
        let nextActiveStudents: StudentRecord[] = studentsRef.current;
        let nextActiveSettings: SchoolSettings = settingsRef.current;

        if (isDeletingActive) {
          const [stuRes, cfgRes] = await Promise.all([
            loadFromStorageResult<StudentRecord[]>(resolveClassStudentsStorageKey(nextActiveId)),
            loadFromStorageResult<SchoolSettings>(resolveClassSettingsStorageKey(nextActiveId)),
          ]);
          if (stuRes.status === "error" || cfgRes.status === "error") {
            showToastRef.current("Could not load fallback class before deleting.", "error");
            return false;
          }
          const parsedStu =
            stuRes.status === "found" ? parseHydratedStudentsValue(stuRes.value, true) : [];
          const parsedCfg =
            cfgRes.status === "found"
              ? parseHydratedSettingsValue(cfgRes.value, "delete fallback")
              : DEFAULT_FACTORY_SETTINGS;
          if (!parsedStu || !parsedCfg) {
            showToastRef.current("Fallback class data is invalid.", "error");
            return false;
          }
          nextActiveStudents = parsedStu;
          nextActiveSettings = parsedCfg;
        }

        const nowIso = new Date().toISOString();
        const nextLevelGroups = pruneDeletedClassFromLevelGroups(
          workspaceIndexRef.current.levelGroups,
          classId,
        );
        const nextIndex = workspaceIndexSchema.parse({
          ...workspaceIndexRef.current,
          activeClassId: nextActiveId,
          classes: remaining,
          levelGroups: nextLevelGroups,
          updatedAt: nowIso,
        });

        const indexSaved = await saveToStorage(getWorkspaceIndexStorageKey(), nextIndex);
        if (!indexSaved) {
          showToastRef.current("Could not update workspace index.", "error");
          return false;
        }

        await deleteClassStorageEntries(classId);

        if (isDeletingActive) {
          applyActiveClassState(nextActiveId, nextActiveStudents, nextActiveSettings, nextIndex);
        } else {
          hasPersistedWorkspaceIndexRef.current = true;
          lastPersistedWorkspaceIndexRef.current = nextIndex;
          workspaceIndexRef.current = nextIndex;
          setWorkspaceIndex(nextIndex);
        }
        return true;
      } catch (err) {
        console.error("deleteClass failed:", err);
        showToastRef.current("Could not delete class. Please try again.", "error");
        return false;
      } finally {
        isSwitchingClassRef.current = false;
        setIsSwitchingClass(false);
      }
    },
    [
      activeClassIdRef,
      applyActiveClassState,
      flushPendingWrites,
      hasPersistedWorkspaceIndexRef,
      isDataLoaded,
      isLockedRef,
      isSwitchingClassRef,
      lastPersistedWorkspaceIndexRef,
      persistenceSuspendedRef,
      runBeforeClassSwitchFlushers,
      setIsSwitchingClass,
      setWorkspaceIndex,
      settingsRef,
      showToastRef,
      studentsRef,
      workspaceIndexRef,
    ],
  );

  const applySettingsToClasses = useCallback(
    async (
      targetClassIds: string[],
      scope: ApplySettingsScope,
    ): Promise<{ updatedCount: number; failedCount: number }> => {
      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
        return { updatedCount: 0, failedCount: targetClassIds.length };
      }
      if (isSwitchingClassRef.current) {
        return { updatedCount: 0, failedCount: targetClassIds.length };
      }

      isSwitchingClassRef.current = true;
      setIsSwitchingClass(true);

      try {
        runBeforeClassSwitchFlushers();
        const flushed = await flushPendingWrites();
        if (!flushed) {
          showToastRef.current("Could not save current class settings first.", "error");
          return { updatedCount: 0, failedCount: targetClassIds.length };
        }

        const sourceSettings = settingsRef.current;
        const validTargets = Array.from(new Set(targetClassIds)).filter(
          (id) =>
            id !== activeClassIdRef.current &&
            workspaceIndexRef.current.classes.some((cls) => cls.id === id),
        );

        let updatedCount = 0;
        let failedCount = 0;

        for (const targetId of validTargets) {
          const key = resolveClassSettingsStorageKey(targetId);
          // Must load full hydrated settings (never read-only) so target's teacherSignature is preserved
          const res = await loadFromStorageResult<SchoolSettings>(key);
          if (res.status === "error") {
            failedCount += 1;
            continue;
          }
          const existingTarget =
            res.status === "found"
              ? parseHydratedSettingsValue(res.value, "apply shared settings")
              : DEFAULT_FACTORY_SETTINGS;
          if (!existingTarget) {
            failedCount += 1;
            continue;
          }
          const merged = mergeSharedSettingsForTarget(existingTarget, sourceSettings, scope);
          const saved = await saveToStorage(key, merged);
          if (saved) {
            updatedCount += 1;
          } else {
            failedCount += 1;
          }
        }

        return { updatedCount, failedCount };
      } finally {
        isSwitchingClassRef.current = false;
        setIsSwitchingClass(false);
      }
    },
    [
      activeClassIdRef,
      flushPendingWrites,
      isDataLoaded,
      isLockedRef,
      isSwitchingClassRef,
      persistenceSuspendedRef,
      runBeforeClassSwitchFlushers,
      setIsSwitchingClass,
      settingsRef,
      showToastRef,
      workspaceIndexRef,
    ],
  );

  const importClassBackup = useCallback(
    async ({
      students: rawStudents,
      settings: rawSettings,
      mode,
      targetClassId,
      newClassName,
    }: ImportClassBackupOptions): Promise<{
      ok: boolean;
      classId?: string;
      hasSbaMismatch?: boolean;
    }> => {
      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
        return { ok: false };
      }
      if (isSwitchingClassRef.current) {
        return { ok: false };
      }

      isSwitchingClassRef.current = true;
      setIsSwitchingClass(true);

      try {
        runBeforeClassSwitchFlushers();

        const cleanStudents = parseHydratedStudentsValue(rawStudents, true);
        const cleanSettings = parseHydratedSettingsValue(rawSettings, "backup import");
        if (!cleanStudents || !cleanSettings) {
          showToastRef.current(
            "Imported backup contains invalid student or settings data.",
            "error",
          );
          return { ok: false };
        }

        const nowIso = new Date().toISOString();
        let resolvedClassId: string;
        let nextIndex: WorkspaceIndex;
        let finalSettings = cleanSettings;

        if (mode === "update_existing" && targetClassId) {
          const existingMeta = workspaceIndexRef.current.classes.find(
            (cls) => cls.id === targetClassId,
          );
          if (!existingMeta) {
            showToastRef.current("Target class to update was not found.", "error");
            return { ok: false };
          }
          if (targetClassId !== activeClassIdRef.current) {
            const flushed = await flushPendingWrites();
            if (!flushed) {
              showToastRef.current("Could not save current class changes first.", "error");
              return { ok: false };
            }
          }

          resolvedClassId = targetClassId;
          finalSettings = {
            ...cleanSettings,
            className: cleanSettings.className?.trim() || existingMeta.name,
          };
          const isAllDemo =
            cleanStudents.length > 0 && cleanStudents.every((student) => isDemoStudent(student));
          const updatedMeta = syncClassMetaFromData(
            existingMeta,
            finalSettings,
            cleanStudents.length,
            nowIso,
            { isDemo: isAllDemo },
          );
          const nextLevelGroups =
            existingMeta.level !== updatedMeta.level
              ? pruneIncompatibleClassFromLevelGroups(
                  workspaceIndexRef.current.levelGroups,
                  targetClassId,
                  updatedMeta.level,
                )
              : workspaceIndexRef.current.levelGroups;

          nextIndex = workspaceIndexSchema.parse({
            ...workspaceIndexRef.current,
            activeClassId: targetClassId,
            classes: workspaceIndexRef.current.classes.map((cls) =>
              cls.id === targetClassId ? updatedMeta : cls,
            ),
            levelGroups: nextLevelGroups,
            updatedAt: nowIso,
          });
        } else if (mode === "new_class") {
          const flushed = await flushPendingWrites();
          if (!flushed) {
            showToastRef.current("Could not save current class changes first.", "error");
            return { ok: false };
          }

          resolvedClassId = generateWorkspaceClassId();
          const resolvedName =
            newClassName?.trim() || cleanSettings.className?.trim() || "Imported Class";
          finalSettings = { ...cleanSettings, className: resolvedName };
          const isAllDemo =
            cleanStudents.length > 0 && cleanStudents.every((student) => isDemoStudent(student));

          const newMeta: ClassWorkspaceMeta = {
            id: resolvedClassId,
            name: resolvedName,
            level: finalSettings.level,
            academicYear: finalSettings.academicYear,
            term: finalSettings.term,
            examType: finalSettings.examType ?? "TERMLY",
            studentCount: cleanStudents.length,
            ...(isAllDemo ? { isDemo: true } : {}),
            createdAt: nowIso,
            updatedAt: nowIso,
          };

          const syncedClasses = workspaceIndexRef.current.classes.map((cls) =>
            cls.id === activeClassIdRef.current
              ? syncClassMetaFromData(cls, settingsRef.current, studentsRef.current.length, nowIso)
              : cls,
          );

          nextIndex = workspaceIndexSchema.parse({
            ...workspaceIndexRef.current,
            activeClassId: resolvedClassId,
            classes: [...syncedClasses, newMeta],
            updatedAt: nowIso,
          });
        } else {
          // replace_current
          resolvedClassId = activeClassIdRef.current;
          const existingMeta =
            workspaceIndexRef.current.classes.find((cls) => cls.id === resolvedClassId) ??
            workspaceIndexRef.current.classes[0];
          finalSettings = {
            ...cleanSettings,
            className: cleanSettings.className?.trim() || existingMeta.name,
          };
          const isAllDemo =
            cleanStudents.length > 0 && cleanStudents.every((student) => isDemoStudent(student));
          const updatedMeta = syncClassMetaFromData(
            existingMeta,
            finalSettings,
            cleanStudents.length,
            nowIso,
            { isDemo: isAllDemo },
          );
          const nextLevelGroups =
            existingMeta.level !== updatedMeta.level
              ? pruneIncompatibleClassFromLevelGroups(
                  workspaceIndexRef.current.levelGroups,
                  resolvedClassId,
                  updatedMeta.level,
                )
              : workspaceIndexRef.current.levelGroups;

          nextIndex = workspaceIndexSchema.parse({
            ...workspaceIndexRef.current,
            activeClassId: resolvedClassId,
            classes: workspaceIndexRef.current.classes.map((cls) =>
              cls.id === resolvedClassId ? updatedMeta : cls,
            ),
            levelGroups: nextLevelGroups,
            updatedAt: nowIso,
          });
        }

        const entries: Array<{ key: string; value: unknown }> = [
          { key: resolveClassStudentsStorageKey(resolvedClassId), value: cleanStudents },
          { key: resolveClassSettingsStorageKey(resolvedClassId), value: finalSettings },
          { key: getWorkspaceIndexStorageKey(), value: nextIndex },
        ];

        if (
          mode === "new_class" &&
          !hasPersistedWorkspaceIndexRef.current &&
          activeClassIdRef.current === DEFAULT_CLASS_ID
        ) {
          entries.push(
            {
              key: resolveClassStudentsStorageKey(DEFAULT_CLASS_ID),
              value: studentsRef.current,
            },
            {
              key: resolveClassSettingsStorageKey(DEFAULT_CLASS_ID),
              value: settingsRef.current,
            },
          );
        }

        const saved = await saveEntriesToStorage(entries);
        if (!saved) {
          showToastRef.current("Could not save imported class. Check device storage.", "error");
          return { ok: false };
        }

        applyActiveClassState(resolvedClassId, cleanStudents, finalSettings, nextIndex);
        createBackupHeartbeat();
        setLastSaved(new Date());
        const hasSbaMismatch = notifySbaMismatchIfNeeded(cleanStudents, finalSettings);
        return { ok: true, classId: resolvedClassId, hasSbaMismatch };
      } catch (err) {
        if (err instanceof Error && err.name === "StorageBatchRollbackError") {
          markIncompleteRollback();
        }
        console.error("importClassBackup failed:", err);
        showToastRef.current("Could not import class backup. Please try again.", "error");
        return { ok: false };
      } finally {
        isSwitchingClassRef.current = false;
        setIsSwitchingClass(false);
      }
    },
    [
      activeClassIdRef,
      applyActiveClassState,
      flushPendingWrites,
      hasPersistedWorkspaceIndexRef,
      isDataLoaded,
      isLockedRef,
      isSwitchingClassRef,
      markIncompleteRollback,
      notifySbaMismatchIfNeeded,
      persistenceSuspendedRef,
      runBeforeClassSwitchFlushers,
      setIsSwitchingClass,
      setLastSaved,
      settingsRef,
      showToastRef,
      studentsRef,
      workspaceIndexRef,
    ],
  );

  const clearAllDemoData = useCallback(async (): Promise<{
    ok: boolean;
    removedStudentsCount: number;
    removedClassesCount: number;
    removedSnapshotsCount?: number;
  }> => {
    if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
      return { ok: false, removedStudentsCount: 0, removedClassesCount: 0 };
    }
    if (isSwitchingClassRef.current) {
      return { ok: false, removedStudentsCount: 0, removedClassesCount: 0 };
    }

    isSwitchingClassRef.current = true;
    setIsSwitchingClass(true);

    try {
      runBeforeClassSwitchFlushers();
      const flushed = await flushPendingWrites();
      if (!flushed) {
        showToastRef.current("Could not save pending changes before clearing demo data.", "error");
        return { ok: false, removedStudentsCount: 0, removedClassesCount: 0 };
      }

      const currentIndex = workspaceIndexRef.current;
      const nowIso = new Date().toISOString();
      let removedStudentsCount = 0;
      const classStudentUpdates: Array<{
        classId: string;
        realStudents: StudentRecord[];
        deleteWholeClass: boolean;
      }> = [];

      for (const cls of currentIndex.classes) {
        let clsStudents: StudentRecord[];
        if (cls.id === activeClassIdRef.current) {
          clsStudents = studentsRef.current;
        } else {
          const res = await loadFromStorageResult<StudentRecord[]>(
            resolveClassStudentsStorageKey(cls.id),
          );
          if (res.status === "error") {
            showToastRef.current(
              "Could not read all classes before clearing demo data. Nothing was changed.",
              "error",
            );
            return { ok: false, removedStudentsCount: 0, removedClassesCount: 0 };
          }
          if (res.status === "found") {
            const parsed = parseHydratedStudentsValue(res.value, true);
            if (!parsed) {
              showToastRef.current(
                "Could not validate class records before clearing demo data. Nothing was changed.",
                "error",
              );
              return { ok: false, removedStudentsCount: 0, removedClassesCount: 0 };
            }
            clsStudents = parsed;
          } else {
            clsStudents = [];
          }
        }

        const realStudents = clsStudents.filter((student) => !isDemoStudent(student));
        const demoCount = clsStudents.length - realStudents.length;
        removedStudentsCount += demoCount;

        const deleteWholeClass = Boolean(cls.isDemo && realStudents.length === 0);
        classStudentUpdates.push({ classId: cls.id, realStudents, deleteWholeClass });
      }

      // Never delete every class in the workspace; keep at least one fallback class
      const keptUpdates = classStudentUpdates.filter((item) => !item.deleteWholeClass);
      if (keptUpdates.length === 0 && classStudentUpdates.length > 0) {
        const fallback =
          classStudentUpdates.find((item) => item.classId === activeClassIdRef.current) ??
          classStudentUpdates[0];
        fallback.deleteWholeClass = false;
      }

      const deletedClassIds = new Set(
        classStudentUpdates.filter((item) => item.deleteWholeClass).map((item) => item.classId),
      );
      const updatesById = new Map(classStudentUpdates.map((u) => [u.classId, u]));

      const emptyDemoClassIds = new Set(
        currentIndex.classes
          .filter((cls) =>
            Boolean(cls.isDemo && (updatesById.get(cls.id)?.realStudents.length ?? 0) === 0),
          )
          .map((cls) => cls.id),
      );
      const groupsWithDeletedDemoClass = new Set(
        currentIndex.levelGroups
          .filter((group) => group.classIds.some((id) => deletedClassIds.has(id)))
          .map((group) => group.id),
      );
      let nextLevelGroups = currentIndex.levelGroups.filter(
        (group) => !group.classIds.every((id) => emptyDemoClassIds.has(id)),
      );
      for (const deletedId of deletedClassIds) {
        nextLevelGroups = pruneDeletedClassFromLevelGroups(nextLevelGroups, deletedId);
      }
      nextLevelGroups = nextLevelGroups.filter(
        (group) => !groupsWithDeletedDemoClass.has(group.id) || group.classIds.length >= 2,
      );

      const nextClasses = currentIndex.classes
        .filter((cls) => !deletedClassIds.has(cls.id))
        .map((cls) => {
          const update = updatesById.get(cls.id)!;
          return {
            ...cls,
            isDemo: false,
            studentCount: update.realStudents.length,
            updatedAt: nowIso,
          };
        });

      const nextActiveId = deletedClassIds.has(activeClassIdRef.current)
        ? nextClasses[0].id
        : activeClassIdRef.current;

      const nextIndex = workspaceIndexSchema.parse({
        ...currentIndex,
        activeClassId: nextActiveId,
        classes: nextClasses,
        levelGroups: nextLevelGroups,
        updatedAt: nowIso,
      });

      const entriesToSave: Array<{ key: string; value: unknown }> = [];
      for (const cls of nextClasses) {
        const update = updatesById.get(cls.id);
        if (!update) continue;
        entriesToSave.push({
          key: resolveClassStudentsStorageKey(cls.id),
          value: update.realStudents,
        });
      }
      if (hasPersistedWorkspaceIndexRef.current || deletedClassIds.size > 0 || nextClasses.length > 1) {
        entriesToSave.push({ key: getWorkspaceIndexStorageKey(), value: nextIndex });
      }

      if (entriesToSave.length > 0) {
        const saved = await saveEntriesToStorage(entriesToSave);
        if (!saved) {
          showToastRef.current("Could not clear demo data. Check device storage.", "error");
          return { ok: false, removedStudentsCount: 0, removedClassesCount: 0 };
        }
      }

      for (const deletedId of deletedClassIds) {
        await deleteClassStorageEntries(deletedId);
      }

      const activeUpdate = updatesById.get(nextActiveId);
      const nextActiveStudents = activeUpdate ? activeUpdate.realStudents : [];
      let nextActiveSettings = settingsRef.current;
      if (nextActiveId !== activeClassIdRef.current) {
        const cfgRes = await loadFromStorageResult<SchoolSettings>(
          resolveClassSettingsStorageKey(nextActiveId),
        );
        if (cfgRes.status === "found") {
          nextActiveSettings =
            parseHydratedSettingsValue(cfgRes.value, "clear demo fallback") ??
            DEFAULT_FACTORY_SETTINGS;
        }
      }

      applyActiveClassState(nextActiveId, nextActiveStudents, nextActiveSettings, nextIndex, {
        persistedIndex: hasPersistedWorkspaceIndexRef.current || nextClasses.length > 1,
      });

      const snapshotCleanup = await deleteDemoTermSnapshots();

      return {
        ok: true,
        removedStudentsCount,
        removedClassesCount: deletedClassIds.size,
        ...(snapshotCleanup.removedCount > 0
          ? { removedSnapshotsCount: snapshotCleanup.removedCount }
          : {}),
      };
    } catch (err) {
      if (err instanceof Error && err.name === "StorageBatchRollbackError") {
        markIncompleteRollback();
      }
      console.error("clearAllDemoData failed:", err);
      showToastRef.current("Could not clear demo data. Please try again.", "error");
      return { ok: false, removedStudentsCount: 0, removedClassesCount: 0 };
    } finally {
      isSwitchingClassRef.current = false;
      setIsSwitchingClass(false);
    }
  }, [
    activeClassIdRef,
    applyActiveClassState,
    flushPendingWrites,
    hasPersistedWorkspaceIndexRef,
    isDataLoaded,
    isLockedRef,
    isSwitchingClassRef,
    markIncompleteRollback,
    persistenceSuspendedRef,
    runBeforeClassSwitchFlushers,
    setIsSwitchingClass,
    settingsRef,
    showToastRef,
    studentsRef,
    workspaceIndexRef,
  ]);

  const saveLevelGroup = useCallback(
    async (input: SaveLevelGroupInput): Promise<LevelGroup | null> => {
      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
        return null;
      }
      if (isSwitchingClassRef.current) {
        return null;
      }

      isSwitchingClassRef.current = true;
      setIsSwitchingClass(true);

      try {
        runBeforeClassSwitchFlushers();
        const flushed = await flushPendingWrites();
        if (!flushed) {
          showToastRef.current("Could not save pending changes before updating level group.", "error");
          return null;
        }

        const nowIso = new Date().toISOString();
        const currentIndex = workspaceIndexRef.current;
        const syncedClasses = currentIndex.classes.map((cls) =>
          cls.id === activeClassIdRef.current
            ? syncClassMetaFromData(cls, settingsRef.current, studentsRef.current.length, nowIso)
            : cls,
        );

        const uniqueClassIds = Array.from(new Set(input.classIds));
        const validation = validateLevelGroupCandidate({
          id: input.id,
          name: input.name,
          classIds: uniqueClassIds,
          classes: syncedClasses,
          existingGroups: currentIndex.levelGroups,
        });

        if (!validation.isValid) {
          showToastRef.current(
            validation.hardBlocks[0]?.message ?? "Invalid level group configuration.",
            "error",
          );
          return null;
        }

        const existingGroup = input.id
          ? currentIndex.levelGroups.find((g) => g.id === input.id)
          : undefined;
        const resolvedOverrides = sanitizeSubjectOverrides(input.subjectOverrides);

        const savedGroup: LevelGroup = {
          id: existingGroup?.id ?? generateLevelGroupId(),
          name: input.name.trim(),
          level: validation.resolvedLevel ?? input.level,
          classIds: uniqueClassIds,
          ...(resolvedOverrides ? { subjectOverrides: resolvedOverrides } : {}),
          createdAt: existingGroup?.createdAt ?? nowIso,
          updatedAt: nowIso,
        };

        const nextLevelGroups = existingGroup
          ? currentIndex.levelGroups.map((g) => (g.id === existingGroup.id ? savedGroup : g))
          : [...currentIndex.levelGroups, savedGroup];

        const nextIndex = workspaceIndexSchema.parse({
          ...currentIndex,
          classes: syncedClasses,
          levelGroups: nextLevelGroups,
          updatedAt: nowIso,
        });

        const entries: Array<{ key: string; value: unknown }> = [
          { key: getWorkspaceIndexStorageKey(), value: nextIndex },
        ];
        let nextActiveSettings: SchoolSettings | null = null;

        if (input.rankingScope !== undefined) {
          for (const memberId of uniqueClassIds) {
            const settingsKey = resolveClassSettingsStorageKey(memberId);
            if (memberId === activeClassIdRef.current) {
              nextActiveSettings = {
                ...settingsRef.current,
                rankingScope: input.rankingScope,
              };
              entries.push({ key: settingsKey, value: nextActiveSettings });
            } else {
              // Must load full hydrated settings (never read-only) so member signatures/logos stay intact
              const cfgRes = await loadFromStorageResult<SchoolSettings>(settingsKey);
              if (cfgRes.status === "error") continue;
              const existingMemberSettings =
                cfgRes.status === "found"
                  ? parseHydratedSettingsValue(cfgRes.value, "level group rankingScope")
                  : DEFAULT_FACTORY_SETTINGS;
              if (!existingMemberSettings) continue;
              entries.push({
                key: settingsKey,
                value: {
                  ...existingMemberSettings,
                  rankingScope: input.rankingScope,
                },
              });
            }
          }
        }

        if (!hasPersistedWorkspaceIndexRef.current && activeClassIdRef.current === DEFAULT_CLASS_ID) {
          entries.push({
            key: resolveClassStudentsStorageKey(DEFAULT_CLASS_ID),
            value: studentsRef.current,
          });
          if (!nextActiveSettings) {
            entries.push({
              key: resolveClassSettingsStorageKey(DEFAULT_CLASS_ID),
              value: settingsRef.current,
            });
          }
        }

        const saved =
          entries.length === 1
            ? await saveToStorage(entries[0].key, entries[0].value)
            : await saveEntriesToStorage(entries);

        if (!saved) {
          showToastRef.current("Could not save level group. Check device storage.", "error");
          return null;
        }

        if (nextActiveSettings) {
          ++settingsWriteSeqRef.current;
          settingsRef.current = nextActiveSettings;
          lastPersistedSettingsRef.current = nextActiveSettings;
          setSettings(nextActiveSettings);
        }

        hasPersistedWorkspaceIndexRef.current = true;
        lastPersistedWorkspaceIndexRef.current = nextIndex;
        workspaceIndexRef.current = nextIndex;
        setWorkspaceIndex(nextIndex);
        return savedGroup;
      } catch (err) {
        if (err instanceof Error && err.name === "StorageBatchRollbackError") {
          markIncompleteRollback();
        }
        console.error("saveLevelGroup failed:", err);
        showToastRef.current("Could not save level group. Please try again.", "error");
        return null;
      } finally {
        isSwitchingClassRef.current = false;
        setIsSwitchingClass(false);
      }
    },
    [
      activeClassIdRef,
      flushPendingWrites,
      hasPersistedWorkspaceIndexRef,
      isDataLoaded,
      isLockedRef,
      isSwitchingClassRef,
      lastPersistedSettingsRef,
      lastPersistedWorkspaceIndexRef,
      markIncompleteRollback,
      persistenceSuspendedRef,
      runBeforeClassSwitchFlushers,
      setIsSwitchingClass,
      setSettings,
      setWorkspaceIndex,
      settingsRef,
      settingsWriteSeqRef,
      showToastRef,
      studentsRef,
      workspaceIndexRef,
    ],
  );

  const deleteLevelGroup = useCallback(
    async (groupId: string): Promise<boolean> => {
      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
        return false;
      }
      if (isSwitchingClassRef.current) {
        return false;
      }

      const currentIndex = workspaceIndexRef.current;
      if (!currentIndex.levelGroups.some((g) => g.id === groupId)) {
        return false;
      }

      isSwitchingClassRef.current = true;
      setIsSwitchingClass(true);

      try {
        runBeforeClassSwitchFlushers();
        const flushed = await flushPendingWrites();
        if (!flushed) {
          showToastRef.current("Could not save pending changes before deleting level group.", "error");
          return false;
        }

        const nowIso = new Date().toISOString();
        const nextIndex = workspaceIndexSchema.parse({
          ...workspaceIndexRef.current,
          levelGroups: workspaceIndexRef.current.levelGroups.filter((g) => g.id !== groupId),
          updatedAt: nowIso,
        });

        const saved = await saveToStorage(getWorkspaceIndexStorageKey(), nextIndex);
        if (!saved) {
          showToastRef.current("Could not delete level group. Check device storage.", "error");
          return false;
        }

        hasPersistedWorkspaceIndexRef.current = true;
        lastPersistedWorkspaceIndexRef.current = nextIndex;
        workspaceIndexRef.current = nextIndex;
        setWorkspaceIndex(nextIndex);
        return true;
      } catch (err) {
        console.error("deleteLevelGroup failed:", err);
        showToastRef.current("Could not delete level group. Please try again.", "error");
        return false;
      } finally {
        isSwitchingClassRef.current = false;
        setIsSwitchingClass(false);
      }
    },
    [
      flushPendingWrites,
      hasPersistedWorkspaceIndexRef,
      isDataLoaded,
      isLockedRef,
      isSwitchingClassRef,
      lastPersistedWorkspaceIndexRef,
      persistenceSuspendedRef,
      runBeforeClassSwitchFlushers,
      setIsSwitchingClass,
      setWorkspaceIndex,
      showToastRef,
      workspaceIndexRef,
    ],
  );

  const loadMultiClassDemo = useCallback(async (): Promise<{
    ok: boolean;
    groupId?: string;
    classIds?: string[];
    snapshotId?: string;
  }> => {
    if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
      return { ok: false };
    }
    if (isSwitchingClassRef.current) {
      return { ok: false };
    }

    const existingClassesById = new Map(
      workspaceIndexRef.current.classes.map((cls) => [cls.id, cls]),
    );
    const existingDemoGroup = workspaceIndexRef.current.levelGroups.find(
      (group) =>
        group.level === "JHS" &&
        group.classIds.length >= 2 &&
        group.classIds.every((id) => Boolean(existingClassesById.get(id)?.isDemo)),
    );

    if (existingDemoGroup) {
      const targetClassId = existingDemoGroup.classIds[0];
      if (targetClassId && targetClassId !== activeClassIdRef.current) {
        const switched = await switchClass(targetClassId);
        if (!switched) return { ok: false };
      }
      showToastRef.current("Multi-Class Demo (JHS 1A–C) is already loaded.", "info");
      return {
        ok: true,
        groupId: existingDemoGroup.id,
        classIds: existingDemoGroup.classIds,
      };
    }

    isSwitchingClassRef.current = true;
    setIsSwitchingClass(true);

    try {
      runBeforeClassSwitchFlushers();
      const flushed = await flushPendingWrites();
      if (!flushed) {
        showToastRef.current("Could not save pending changes before loading demo.", "error");
        return { ok: false };
      }

      const currentIndex = workspaceIndexRef.current;
      const existingCount = studentsRef.current.length;
      const { createMultiClassDemoPreset } = await import("../../utils/demoData");
      const preset = createMultiClassDemoPreset(settingsRef.current);
      const nowIso = new Date().toISOString();

      const isPristineEmptyDefault =
        currentIndex.classes.length === 1 &&
        currentIndex.classes[0].id === DEFAULT_CLASS_ID &&
        studentsRef.current.length === 0 &&
        !hasPersistedWorkspaceIndexRef.current &&
        settingsRef.current.schoolName === DEFAULT_FACTORY_SETTINGS.schoolName &&
        (!settingsRef.current.className ||
          settingsRef.current.className === DEFAULT_FACTORY_SETTINGS.className);

      const classIds = [
        isPristineEmptyDefault ? DEFAULT_CLASS_ID : generateWorkspaceClassId(),
        generateWorkspaceClassId(),
        generateWorkspaceClassId(),
      ];

      const newMetas: ClassWorkspaceMeta[] = preset.streams.map((stream, index) => ({
        id: classIds[index],
        name: stream.className,
        level: stream.settings.level,
        academicYear: stream.settings.academicYear,
        term: stream.settings.term,
        examType: stream.settings.examType ?? "TERMLY",
        studentCount: stream.students.length,
        isDemo: true,
        createdAt: index === 0 && isPristineEmptyDefault ? currentIndex.classes[0].createdAt : nowIso,
        updatedAt: nowIso,
      }));

      const syncedExisting = currentIndex.classes.map((cls) =>
        cls.id === activeClassIdRef.current
          ? syncClassMetaFromData(cls, settingsRef.current, studentsRef.current.length, nowIso)
          : cls,
      );

      const groupId = generateLevelGroupId();
      const newGroup: LevelGroup = {
        id: groupId,
        name: preset.groupName,
        level: preset.level,
        classIds,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const nextIndex = workspaceIndexSchema.parse({
        ...currentIndex,
        activeClassId: classIds[0],
        classes: isPristineEmptyDefault ? newMetas : [...syncedExisting, ...newMetas],
        levelGroups: [...currentIndex.levelGroups, newGroup],
        updatedAt: nowIso,
      });

      const demoSnapshot = buildTermSnapshot({
        students: preset.previousTermSnapshot.students,
        settings: preset.previousTermSnapshot.settings,
        classId: classIds[0],
        label: preset.previousTermSnapshot.label,
        source: "demo",
        isDemo: true,
        nowIso,
      });
      const existingSnapIndex = await loadTermSnapshotIndex();
      const nextSnapIndex = termSnapshotIndexSchema.parse({
        version: 1,
        snapshots: [
          demoSnapshot.meta,
          ...existingSnapIndex.snapshots.filter((s) => s.id !== demoSnapshot.meta.id),
        ],
        updatedAt: nowIso,
      });

      const entries: Array<{ key: string; value: unknown }> = [];
      preset.streams.forEach((stream, index) => {
        entries.push(
          { key: resolveClassStudentsStorageKey(classIds[index]), value: stream.students },
          { key: resolveClassSettingsStorageKey(classIds[index]), value: stream.settings },
        );
      });
      entries.push(
        { key: resolveSnapshotKey(demoSnapshot.meta.id), value: demoSnapshot.payload },
        { key: resolveSnapshotIndexKey(), value: nextSnapIndex },
        { key: getWorkspaceIndexStorageKey(), value: nextIndex },
      );

      if (
        !isPristineEmptyDefault &&
        !hasPersistedWorkspaceIndexRef.current &&
        activeClassIdRef.current === DEFAULT_CLASS_ID
      ) {
        entries.push(
          {
            key: resolveClassStudentsStorageKey(DEFAULT_CLASS_ID),
            value: studentsRef.current,
          },
          {
            key: resolveClassSettingsStorageKey(DEFAULT_CLASS_ID),
            value: settingsRef.current,
          },
        );
      }

      const saved = await saveEntriesToStorage(entries);
      if (!saved) {
        showToastRef.current("Could not load Multi-Class Demo. Check device storage.", "error");
        return { ok: false };
      }
      notifySnapshotsUpdated();

      const firstStream = preset.streams[0];
      applyActiveClassState(classIds[0], firstStream.students, firstStream.settings, nextIndex);
      createBackupHeartbeat();
      setLastSaved(new Date());

      const totalDemoStudents = preset.streams.reduce((sum, s) => sum + s.students.length, 0);
      captureEvent("Loaded_Demo_Data", {
        school_level: "JHS",
        school_type: firstStream.settings.schoolType || "unknown",
        demo_students_count: totalDemoStudents,
        existing_students_count: existingCount,
        is_empty_workspace: existingCount === 0,
        is_multi_class_demo: true,
      });

      showToastRef.current(
        `Loaded Multi-Class Demo: JHS 1A, 1B & 1C grouped as ${preset.groupName} + Prev Term snapshot (${totalDemoStudents} students)`,
        "success",
      );

      return { ok: true, groupId, classIds, snapshotId: demoSnapshot.meta.id };
    } catch (err) {
      if (err instanceof Error && err.name === "StorageBatchRollbackError") {
        markIncompleteRollback();
      }
      console.error("loadMultiClassDemo failed:", err);
      showToastRef.current("Could not load Multi-Class Demo. Please try again.", "error");
      return { ok: false };
    } finally {
      isSwitchingClassRef.current = false;
      setIsSwitchingClass(false);
    }
  }, [
    activeClassIdRef,
    applyActiveClassState,
    flushPendingWrites,
    hasPersistedWorkspaceIndexRef,
    isDataLoaded,
    isLockedRef,
    isSwitchingClassRef,
    markIncompleteRollback,
    persistenceSuspendedRef,
    runBeforeClassSwitchFlushers,
    setIsSwitchingClass,
    setLastSaved,
    settingsRef,
    showToastRef,
    studentsRef,
    switchClass,
    workspaceIndexRef,
  ]);

  const rolloverTerms = useCallback(
    async (options: TermRolloverOptions): Promise<TermRolloverResult> => {
      const emptyFailure = (error: string): TermRolloverResult => ({
        ok: false,
        error,
        rolledOverClasses: [],
        savedSnapshotIds: [],
        totalStudentsKept: 0,
        totalStudentsExcluded: 0,
      });

      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
        return emptyFailure("Workspace is locked or storage persistence is paused.");
      }
      if (isSwitchingClassRef.current) {
        return emptyFailure("Another workspace operation is in progress.");
      }

      const yearError = validateRolloverAcademicYear(options.targetAcademicYear);
      if (yearError) {
        showToastRef.current(yearError, "error");
        return emptyFailure(yearError);
      }

      const activeId = activeClassIdRef.current;
      const uniqueTargets = Array.from(new Set([activeId, ...options.targetClassIds]));
      const currentIndex = workspaceIndexRef.current;
      const classMetaById = new Map(currentIndex.classes.map((cls) => [cls.id, cls]));

      for (const targetId of uniqueTargets) {
        if (!classMetaById.has(targetId)) {
          const msg = "One or more selected classes could not be found.";
          showToastRef.current(msg, "error");
          return emptyFailure(msg);
        }
      }

      if (options.mode === "promote_class") {
        if (uniqueTargets.length !== 1 || uniqueTargets[0] !== activeId) {
          const msg = "Promote Class only supports the active class.";
          showToastRef.current(msg, "error");
          return emptyFailure(msg);
        }
        const trimmedTargetName = options.targetClassName?.trim() ?? "";
        if (!trimmedTargetName) {
          const msg = "Next class name is required for promotion.";
          showToastRef.current(msg, "error");
          return emptyFailure(msg);
        }
        if (trimmedTargetName.length > 50) {
          const msg = "Class name must be 50 characters or fewer.";
          showToastRef.current(msg, "error");
          return emptyFailure(msg);
        }
      }

      isSwitchingClassRef.current = true;
      setIsSwitchingClass(true);

      try {
        runBeforeClassSwitchFlushers();
        const flushed = await flushPendingWrites();
        if (!flushed) {
          const msg = "Could not save pending changes before rollover.";
          showToastRef.current(msg, "error");
          return emptyFailure(msg);
        }

        const activeMeta = classMetaById.get(activeId)!;
        const activeSettings = settingsRef.current;
        const transitionError = validateRolloverTransition({
          mode: options.mode,
          currentTerm: activeSettings.term,
          currentAcademicYear: activeSettings.academicYear,
          currentClassName: activeSettings.className?.trim() || activeMeta.name,
          targetTerm: options.targetTerm,
          targetAcademicYear: options.targetAcademicYear,
          targetClassName: options.targetClassName,
        });
        if (transitionError) {
          showToastRef.current(transitionError, "error");
          return emptyFailure(transitionError);
        }

        const snapshotIndexKey = resolveSnapshotIndexKey();
        const existingSnapIndexRes = await loadFromStorageResult<unknown>(snapshotIndexKey);
        if (existingSnapIndexRes.status === "error") {
          const msg = "Could not read Term History index from storage.";
          showToastRef.current(msg, "error");
          return emptyFailure(msg);
        }

        let baseSnapshots: TermSnapshotMeta[] = [];
        if (existingSnapIndexRes.status === "found") {
          const parsedSnapIndex = parseTermSnapshotIndex(existingSnapIndexRes.value);
          if (!parsedSnapIndex.success) {
            const msg =
              "Term History index in storage is invalid. Restore a backup or clear Term History before rolling over.";
            showToastRef.current(msg, "error");
            return emptyFailure(msg);
          }
          baseSnapshots = parsedSnapIndex.data.snapshots;
        }

        const loadedClassData: Array<{
          classId: string;
          meta: ClassWorkspaceMeta;
          students: StudentRecord[];
          settings: SchoolSettings;
        }> = [];

        for (const targetId of uniqueTargets) {
          const meta = classMetaById.get(targetId)!;
          let clsStudents: StudentRecord[] | null = null;
          let clsSettings: SchoolSettings | null = null;

          if (targetId === activeId) {
            clsStudents = studentsRef.current;
            clsSettings = settingsRef.current;
          } else {
            // Load full hydrated records (never read-only) so media-blobs refs stay intact on save
            const [stuRes, cfgRes] = await Promise.all([
              loadFromStorageResult<StudentRecord[]>(resolveClassStudentsStorageKey(targetId)),
              loadFromStorageResult<SchoolSettings>(resolveClassSettingsStorageKey(targetId)),
            ]);
            if (stuRes.status === "error" || cfgRes.status === "error") {
              const msg = `Could not load "${meta.name}" from storage before rollover.`;
              showToastRef.current(msg, "error");
              return emptyFailure(msg);
            }
            clsStudents =
              stuRes.status === "found" ? parseHydratedStudentsValue(stuRes.value, true) : [];
            clsSettings =
              cfgRes.status === "found"
                ? parseHydratedSettingsValue(cfgRes.value, "term rollover")
                : DEFAULT_FACTORY_SETTINGS;
          }

          if (!clsStudents || !clsSettings) {
            const msg = `Class "${meta.name}" has invalid data and cannot be rolled over.`;
            showToastRef.current(msg, "error");
            return emptyFailure(msg);
          }

          if (clsStudents.length === 0) {
            const msg = `Add at least one student to "${meta.name}" before rolling over.`;
            showToastRef.current(msg, "error");
            return emptyFailure(msg);
          }

          if (isDemoOnlyDataset(clsStudents, meta.isDemo)) {
            const msg = `Demo-only class "${meta.name}" cannot be rolled over. Clear demo data or add real students first.`;
            showToastRef.current(msg, "error");
            return emptyFailure(msg);
          }

          if (
            targetId !== activeId &&
            (clsSettings.examType ?? "TERMLY") !== (activeSettings.examType ?? "TERMLY")
          ) {
            const msg = `Class "${meta.name}" uses a different exam mode and cannot be rolled over together.`;
            showToastRef.current(msg, "error");
            return emptyFailure(msg);
          }

          loadedClassData.push({
            classId: targetId,
            meta,
            students: clsStudents,
            settings: clsSettings,
          });
        }

        const nowIso = new Date().toISOString();
        const trimmedTargetYear = options.targetAcademicYear.trim();
        const undoClasses: TermRolloverUndoClassState[] = [];
        const savedSnapshotMetas: TermSnapshotMeta[] = [];
        const savedSnapshotIds: string[] = [];
        const rolledOverClasses: TermRolloverClassSummary[] = [];
        const entries: Array<{ key: string; value: unknown }> = [];
        const updatedMetaByClassId = new Map<string, ClassWorkspaceMeta>();

        let nextActiveStudents = studentsRef.current;
        let nextActiveSettings = settingsRef.current;
        let totalStudentsKept = 0;
        let totalStudentsExcluded = 0;

        for (const item of loadedClassData) {
          undoClasses.push({
            classId: item.classId,
            students: structuredClone(item.students),
            settings: structuredClone(item.settings),
          });

          const { meta: snapMeta, payload: snapPayload } = buildTermSnapshot({
            students: item.students,
            settings: item.settings,
            classId: item.classId,
            ...(item.classId === activeId && options.activeSnapshotLabel?.trim()
              ? { label: options.activeSnapshotLabel.trim() }
              : {}),
            source: "rollover",
            nowIso,
          });

          savedSnapshotMetas.push(snapMeta);
          savedSnapshotIds.push(snapMeta.id);
          entries.push({ key: resolveSnapshotKey(snapMeta.id), value: snapPayload });

          const rolled = applyClassRollover({
            students: item.students,
            settings: item.settings,
            mode: options.mode,
            targetTerm: options.targetTerm,
            targetAcademicYear: trimmedTargetYear,
            targetClassName: item.classId === activeId ? options.targetClassName : undefined,
            nextTermStarts: options.nextTermStarts,
            excludeRepeated: options.excludeRepeated,
            excludeWithdrawn: options.excludeWithdrawn,
            carryForwardFeeArrears: options.carryForwardFeeArrears ?? true,
          });

          entries.push(
            { key: resolveClassStudentsStorageKey(item.classId), value: rolled.nextStudents },
            { key: resolveClassSettingsStorageKey(item.classId), value: rolled.nextSettings },
          );

          updatedMetaByClassId.set(
            item.classId,
            syncClassMetaFromData(item.meta, rolled.nextSettings, rolled.nextStudents.length, nowIso),
          );

          if (item.classId === activeId) {
            nextActiveStudents = rolled.nextStudents;
            nextActiveSettings = rolled.nextSettings;
          }

          totalStudentsKept += rolled.keptCount;
          totalStudentsExcluded += rolled.excludedCount;

          rolledOverClasses.push({
            classId: item.classId,
            previousName: item.settings.className?.trim() || item.meta.name,
            nextName: rolled.nextSettings.className?.trim() || item.meta.name,
            previousTerm: item.settings.term,
            nextTerm: rolled.nextSettings.term,
            previousAcademicYear: item.settings.academicYear,
            nextAcademicYear: rolled.nextSettings.academicYear,
            studentsKept: rolled.keptCount,
            studentsExcluded: rolled.excludedCount,
            snapshotId: snapMeta.id,
          });
        }

        const createdIdSet = new Set(savedSnapshotIds);
        const nextSnapIndex = termSnapshotIndexSchema.parse({
          version: 1,
          snapshots: [
            ...savedSnapshotMetas,
            ...baseSnapshots.filter((snap) => !createdIdSet.has(snap.id)),
          ],
          updatedAt: nowIso,
        });

        const nextWorkspaceIndex = workspaceIndexSchema.parse({
          ...currentIndex,
          classes: currentIndex.classes.map((cls) => updatedMetaByClassId.get(cls.id) ?? cls),
          updatedAt: nowIso,
        });

        entries.push(
          { key: snapshotIndexKey, value: nextSnapIndex },
          { key: getWorkspaceIndexStorageKey(), value: nextWorkspaceIndex },
        );

        const saved = await saveEntriesToStorage(entries);
        if (!saved) {
          const msg = "Could not complete rollover. Check device storage.";
          showToastRef.current(msg, "error");
          return emptyFailure(msg);
        }

        const undoSnapshot: TermRolloverUndoSnapshot = {
          activeClassId: activeId,
          workspaceIndex: structuredClone(currentIndex),
          classes: undoClasses,
          createdSnapshotIds: [...savedSnapshotIds],
        };

        notifySnapshotsUpdated();
        applyActiveClassState(activeId, nextActiveStudents, nextActiveSettings, nextWorkspaceIndex);
        createBackupHeartbeat();
        setLastSaved(new Date());

        return {
          ok: true,
          rolledOverClasses,
          savedSnapshotIds,
          totalStudentsKept,
          totalStudentsExcluded,
          undoSnapshot,
        };
      } catch (err) {
        if (err instanceof Error && err.name === "StorageBatchRollbackError") {
          markIncompleteRollback();
        }
        console.error("rolloverTerms failed:", err);
        const msg = err instanceof Error ? err.message : "Could not complete term rollover.";
        showToastRef.current(msg, "error");
        return emptyFailure(msg);
      } finally {
        isSwitchingClassRef.current = false;
        setIsSwitchingClass(false);
      }
    },
    [
      activeClassIdRef,
      applyActiveClassState,
      flushPendingWrites,
      isDataLoaded,
      isLockedRef,
      isSwitchingClassRef,
      markIncompleteRollback,
      persistenceSuspendedRef,
      runBeforeClassSwitchFlushers,
      setIsSwitchingClass,
      setLastSaved,
      settingsRef,
      showToastRef,
      studentsRef,
      workspaceIndexRef,
    ],
  );

  const undoTermRollover = useCallback(
    async (undoSnapshot: TermRolloverUndoSnapshot): Promise<boolean> => {
      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
        return false;
      }
      if (isSwitchingClassRef.current) {
        return false;
      }

      isSwitchingClassRef.current = true;
      setIsSwitchingClass(true);

      try {
        runBeforeClassSwitchFlushers();
        const flushed = await flushPendingWrites();
        if (!flushed) {
          showToastRef.current("Could not save pending changes before undoing rollover.", "error");
          return false;
        }

        const snapshotIndexKey = resolveSnapshotIndexKey();
        const existingSnapIndexRes = await loadFromStorageResult<unknown>(snapshotIndexKey);
        if (existingSnapIndexRes.status === "error") {
          showToastRef.current("Could not read Term History index to undo rollover.", "error");
          return false;
        }

        const createdIdSet = new Set(undoSnapshot.createdSnapshotIds);
        const entries: Array<{ key: string; value: unknown }> = [];

        if (existingSnapIndexRes.status === "found") {
          const parsedSnapIndex = parseTermSnapshotIndex(existingSnapIndexRes.value);
          if (parsedSnapIndex.success) {
            const nextSnapIndex = termSnapshotIndexSchema.parse({
              version: 1,
              snapshots: parsedSnapIndex.data.snapshots.filter((s) => !createdIdSet.has(s.id)),
              updatedAt: new Date().toISOString(),
            });
            entries.push({ key: snapshotIndexKey, value: nextSnapIndex });
          }
        }

        for (const clsState of undoSnapshot.classes) {
          entries.push(
            { key: resolveClassStudentsStorageKey(clsState.classId), value: clsState.students },
            { key: resolveClassSettingsStorageKey(clsState.classId), value: clsState.settings },
          );
        }

        const validatedWorkspaceIndex = workspaceIndexSchema.parse(undoSnapshot.workspaceIndex);
        entries.push({ key: getWorkspaceIndexStorageKey(), value: validatedWorkspaceIndex });

        const saved = await saveEntriesToStorage(entries);
        if (!saved) {
          showToastRef.current("Could not undo rollover. Check device storage.", "error");
          return false;
        }

        if (
          Object.prototype.hasOwnProperty.call(idbStorageApi, "deleteFromStorage") &&
          typeof idbStorageApi.deleteFromStorage === "function"
        ) {
          for (const snapId of undoSnapshot.createdSnapshotIds) {
            await idbStorageApi.deleteFromStorage(resolveSnapshotKey(snapId));
          }
        }

        const activeUndo =
          undoSnapshot.classes.find((item) => item.classId === undoSnapshot.activeClassId) ??
          undoSnapshot.classes[0];
        if (activeUndo) {
          applyActiveClassState(
            undoSnapshot.activeClassId,
            activeUndo.students,
            activeUndo.settings,
            validatedWorkspaceIndex,
          );
        }

        notifySnapshotsUpdated();
        createBackupHeartbeat();
        setLastSaved(new Date());
        showToastRef.current("Rollover undone — previous term restored.", "info");
        return true;
      } catch (err) {
        if (err instanceof Error && err.name === "StorageBatchRollbackError") {
          markIncompleteRollback();
        }
        console.error("undoTermRollover failed:", err);
        showToastRef.current("Could not undo rollover. Please try again.", "error");
        return false;
      } finally {
        isSwitchingClassRef.current = false;
        setIsSwitchingClass(false);
      }
    },
    [
      applyActiveClassState,
      flushPendingWrites,
      isDataLoaded,
      isLockedRef,
      isSwitchingClassRef,
      markIncompleteRollback,
      persistenceSuspendedRef,
      runBeforeClassSwitchFlushers,
      setIsSwitchingClass,
      setLastSaved,
      showToastRef,
    ],
  );

  return {
    applyActiveClassState,
    switchClass,
    createClass,
    renameClass,
    deleteClass,
    applySettingsToClasses,
    importClassBackup,
    clearAllDemoData,
    saveLevelGroup,
    deleteLevelGroup,
    loadMultiClassDemo,
    rolloverTerms,
    undoTermRollover,
  };
}
