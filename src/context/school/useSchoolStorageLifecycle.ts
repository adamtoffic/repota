import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_FACTORY_SETTINGS, DEFAULT_SETTINGS } from "../../constants/defaultSettings";
import { useDebounce } from "../../hooks/useDebounce";
import type { ToastType } from "../../hooks/useToast";
import {
  DEFAULT_CLASS_ID,
  createDefaultWorkspaceIndex,
  parseWorkspaceIndex,
  workspaceIndexSchema,
} from "../../schemas/workspaceSchema";
import type {
  ClassWorkspaceMeta,
  SchoolSettings,
  StudentRecord,
  WorkspaceIndex,
} from "../../types";
import { captureEvent } from "../../utils/analytics";
import {
  createBackupHeartbeat,
  detectDataLoss,
  requestPersistentStorage,
} from "../../utils/dataProtection";
import * as idbStorageApi from "../../utils/idbStorage";
import {
  IDB_KEYS,
  getStorageType,
  initStorage,
  loadFromStorageResult,
  migrateFromLocalStorage,
  saveEntriesToStorage,
  saveToStorage,
  subscribeToStorageSync,
} from "../../utils/idbStorage";
import {
  hasUnsavedChanges as hasGlobalUnsavedChanges,
  setUnsavedChanges,
} from "../../utils/preloadErrorHandler";
import { isDemoStudent } from "../../utils/reportAnalytics";
import { areSettingsEqual } from "../../utils/settingsEquality";
import { stripDerivedStudentFields } from "../../utils/studentSanitizer";
import type {
  ApplySettingsScope,
  CreateClassOptions,
  ImportClassBackupOptions,
  RecoveryAction,
} from "../SchoolContextDefinition";
import {
  LOAD_TIMEOUT_MS,
  MIGRATION_WAIT_TIMEOUT_MS,
  type LoadKeyStatus,
  type LoadStatus,
  buildBlankClassSettings,
  buildDuplicatedClassSettings,
  clearResetDevicePreferences,
  getWorkspaceIndexStorageKey,
  hasClassMetaContentChanged,
  mergeSharedSettingsForTarget,
  parseHydratedSettingsValue,
  parseHydratedStudentsValue,
  pruneDeletedClassFromLevelGroups,
  pruneIncompatibleClassFromLevelGroups,
  readIncompleteRollbackFlag,
  resolveClassSettingsStorageKey,
  resolveClassStudentsStorageKey,
  syncClassMetaFromData,
  writeIncompleteRollbackFlag,
} from "./schoolStorageHelpers";
import { detectStudentComponentMismatches } from "./schoolStudentMutations";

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

async function deleteClassStorageEntries(classId: string): Promise<void> {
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

export function useSchoolStorageLifecycle({
  isLocked,
  showToast,
  onRequestSbaSync,
}: {
  isLocked: boolean;
  showToast: ShowToastFn;
  onRequestSbaSync?: () => void;
}) {
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const studentsRef = useRef<StudentRecord[]>([]);
  useEffect(() => {
    studentsRef.current = students;
  }, [students]);

  const [settings, setSettings] = useState<SchoolSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef<SchoolSettings>(DEFAULT_SETTINGS);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const [workspaceIndex, setWorkspaceIndex] = useState<WorkspaceIndex>(() =>
    createDefaultWorkspaceIndex(DEFAULT_SETTINGS, 0),
  );
  const workspaceIndexRef = useRef<WorkspaceIndex>(workspaceIndex);
  const activeClassIdRef = useRef<string>(DEFAULT_CLASS_ID);
  const hasPersistedWorkspaceIndexRef = useRef(false);
  const lastPersistedWorkspaceIndexRef = useRef<WorkspaceIndex | null>(null);
  const [isSwitchingClass, setIsSwitchingClass] = useState(false);
  const isSwitchingClassRef = useRef(false);
  const beforeClassSwitchFlushersRef = useRef<Set<() => void>>(new Set());

  const showToastRef = useRef(showToast);
  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  const onRequestSbaSyncRef = useRef(onRequestSbaSync);
  useEffect(() => {
    onRequestSbaSyncRef.current = onRequestSbaSync;
  }, [onRequestSbaSync]);

  const [isDataLoaded, setIsDataLoaded] = useState(false);
  const [isStorageReady, setIsStorageReady] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>({ students: "ok", settings: "ok" });
  const [showFreshConfirm, setShowFreshConfirm] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const loadAttemptRef = useRef(0);

  const initialRollbackIncomplete = readIncompleteRollbackFlag();
  const persistenceSuspendedRef = useRef(initialRollbackIncomplete);
  const suspendedUntilHydratedRef = useRef(initialRollbackIncomplete);
  const [isPersistenceSuspended, setIsPersistenceSuspended] = useState(initialRollbackIncomplete);
  const [isRollbackIncomplete, setIsRollbackIncomplete] = useState(initialRollbackIncomplete);
  const storageReadyRef = useRef(false);
  const migrationPromiseRef = useRef<Promise<unknown> | null>(null);
  const [activeRecoveryAction, setActiveRecoveryAction] = useState<RecoveryAction>(null);
  const [isFreshWriting, setIsFreshWriting] = useState(false);
  const freshOpTokenRef = useRef(0);
  const freshWritesStartedRef = useRef(false);
  const studentsWriteSeqRef = useRef(0);
  const settingsWriteSeqRef = useRef(0);
  const lastPersistedStudentsRef = useRef<StudentRecord[] | null>(null);
  const lastPersistedSettingsRef = useRef<SchoolSettings | null>(null);
  const [resumeGeneration, setResumeGeneration] = useState(0);

  const [prevIsLocked, setPrevIsLocked] = useState(isLocked);
  if (isLocked !== prevIsLocked) {
    setPrevIsLocked(isLocked);
    if (isLocked) {
      if (showFreshConfirm) {
        setShowFreshConfirm(false);
      }
      if (activeRecoveryAction === "fresh" && !isFreshWriting) {
        setActiveRecoveryAction(null);
      }
    }
  }

  const isLockedRef = useRef(isLocked);
  useEffect(() => {
    isLockedRef.current = isLocked;
    if (isLocked && !freshWritesStartedRef.current) {
      ++freshOpTokenRef.current;
    }
  }, [isLocked]);

  const debouncedStudents = useDebounce(students, 500);
  const debouncedSettings = useDebounce(settings, 500);

  const [lastSaved, setLastSaved] = useState<Date>();
  const [studentsSaveError, setStudentsSaveError] = useState<string | null>(null);
  const [settingsSaveError, setSettingsSaveError] = useState<string | null>(null);
  const saveError = studentsSaveError ?? settingsSaveError;

  const isSaving = students !== debouncedStudents || settings !== debouncedSettings;
  const isSavingRef = useRef(false);

  useEffect(() => {
    isSavingRef.current = isSaving;
    setUnsavedChanges("school-context-debounce", isSaving);
  }, [isSaving]);

  useEffect(() => {
    return () => {
      setUnsavedChanges("school-context-debounce", false);
      setUnsavedChanges("school-context-students-write", false);
      setUnsavedChanges("school-context-settings-write", false);
    };
  }, []);

  const syncActiveClassMetaInMemory = useCallback(
    (
      nextSettings: SchoolSettings,
      nextStudents: StudentRecord[],
      overrides?: Partial<Pick<ClassWorkspaceMeta, "isDemo">>,
    ) => {
      const currentIndex = workspaceIndexRef.current;
      const targetId = activeClassIdRef.current;
      const nowIso = new Date().toISOString();
      let changed = false;

      const nextClasses = currentIndex.classes.map((cls) => {
        if (cls.id !== targetId) return cls;
        const synced = syncClassMetaFromData(
          cls,
          nextSettings,
          nextStudents.length,
          nowIso,
          overrides,
        );
        if (hasClassMetaContentChanged(cls, synced)) {
          changed = true;
          return synced;
        }
        return cls;
      });

      if (!changed) return;

      const nextIndex: WorkspaceIndex = {
        ...currentIndex,
        classes: nextClasses,
        updatedAt: nowIso,
      };
      workspaceIndexRef.current = nextIndex;
      setWorkspaceIndex(nextIndex);
    },
    [],
  );

  const markActiveClassDemoFlag = useCallback((isDemo: boolean) => {
    const currentIndex = workspaceIndexRef.current;
    const targetId = activeClassIdRef.current;
    const target = currentIndex.classes.find((cls) => cls.id === targetId);
    if (!target || Boolean(target.isDemo) === isDemo) return;
    const nowIso = new Date().toISOString();
    const nextIndex: WorkspaceIndex = {
      ...currentIndex,
      classes: currentIndex.classes.map((cls) =>
        cls.id === targetId ? { ...cls, isDemo, updatedAt: nowIso } : cls,
      ),
      updatedAt: nowIso,
    };
    workspaceIndexRef.current = nextIndex;
    setWorkspaceIndex(nextIndex);
  }, []);

  const registerBeforeClassSwitchFlush = useCallback((flusher: () => void) => {
    beforeClassSwitchFlushersRef.current.add(flusher);
    return () => {
      beforeClassSwitchFlushersRef.current.delete(flusher);
    };
  }, []);

  const getActiveClassId = useCallback(() => activeClassIdRef.current, []);

  const runBeforeClassSwitchFlushers = useCallback(() => {
    for (const flusher of Array.from(beforeClassSwitchFlushersRef.current)) {
      try {
        flusher();
      } catch (err) {
        console.error("Failed to flush settings draft before class switch:", err);
      }
    }
  }, []);

  const handleSetSettings: React.Dispatch<React.SetStateAction<SchoolSettings>> = useCallback(
    (value) => {
      const prev = settingsRef.current;
      const next = typeof value === "function" ? value(prev) : value;
      if (areSettingsEqual(next, prev)) {
        setUnsavedChanges("school-context-debounce", isSavingRef.current);
        return;
      }
      settingsRef.current = next;
      isSavingRef.current = true;
      setUnsavedChanges("school-context-debounce", true);
      setSettings(next);
      syncActiveClassMetaInMemory(next, studentsRef.current);
    },
    [syncActiveClassMetaInMemory],
  );

  const handleSetStudents: React.Dispatch<React.SetStateAction<StudentRecord[]>> = useCallback(
    (value) => {
      const prev = studentsRef.current;
      const rawNext = typeof value === "function" ? value(prev) : value;
      const next = rawNext.map(stripDerivedStudentFields);
      studentsRef.current = next;
      setUnsavedChanges("school-context-debounce", true);
      setStudents(next);
      syncActiveClassMetaInMemory(settingsRef.current, next);
    },
    [syncActiveClassMetaInMemory],
  );

  const handleSetActiveRecoveryAction = useCallback((action: RecoveryAction) => {
    if (freshWritesStartedRef.current && action !== "fresh") {
      return;
    }
    if (action !== "fresh") {
      ++freshOpTokenRef.current;
    }
    setActiveRecoveryAction(action);
  }, []);

  const notifySbaMismatchIfNeeded = useCallback(
    (nextStudents: StudentRecord[], nextSettings: SchoolSettings) => {
      const mismatch = detectStudentComponentMismatches(nextStudents, nextSettings);
      if (mismatch.hasOutdated || mismatch.hasMissing) {
        showToastRef.current(
          "SBA tasks in this class are out of sync with settings.",
          "info",
          onRequestSbaSyncRef.current
            ? {
                label: "Sync SBA",
                onClick: () => onRequestSbaSyncRef.current?.(),
              }
            : undefined,
        );
        return true;
      }
      return false;
    },
    [],
  );

  // Initialize IndexedDB, run localStorage migration, and hydrate initial workspace + active class
  useEffect(() => {
    storageReadyRef.current = false;
    const attempt = ++loadAttemptRef.current;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      if (loadAttemptRef.current !== attempt) return;
      timedOut = true;
      setActiveRecoveryAction(null);
      setLoadStatus({ students: "error", settings: "error" });
      setIsDataLoaded(true);
    }, LOAD_TIMEOUT_MS);

    const initializeStorage = async () => {
      try {
        await initStorage();
        if (loadAttemptRef.current !== attempt || timedOut) return;
        storageReadyRef.current = true;
        setIsStorageReady(true);

        const migrationPromise = migrateFromLocalStorage();
        migrationPromiseRef.current = migrationPromise;
        migrationPromise.finally(() => {
          if (migrationPromiseRef.current === migrationPromise) {
            migrationPromiseRef.current = null;
          }
        });
        const migration = await migrationPromise;
        if (loadAttemptRef.current !== attempt || timedOut) return;
        if (getStorageType() === "indexeddb" && !migration.success) {
          setLoadStatus({ students: "error", settings: "error" });
          setIsDataLoaded(true);
          return;
        }

        const hasWorkspaceIndexKey = Boolean(
          (IDB_KEYS as Record<string, unknown>).WORKSPACE_INDEX,
        );
        const indexKey = getWorkspaceIndexStorageKey();
        const indexResult = hasWorkspaceIndexKey
          ? await loadFromStorageResult<unknown>(indexKey)
          : ({ status: "empty" } as const);
        if (loadAttemptRef.current !== attempt || timedOut) return;

        let resolvedIndex: WorkspaceIndex;
        let persistedIndexExists = false;
        if (indexResult.status === "found") {
          const parsedIndex = parseWorkspaceIndex(indexResult.value);
          if (parsedIndex.success) {
            resolvedIndex = parsedIndex.data;
            persistedIndexExists = true;
          } else {
            resolvedIndex = createDefaultWorkspaceIndex(undefined, 0);
          }
        } else {
          resolvedIndex = createDefaultWorkspaceIndex(undefined, 0);
        }

        hasPersistedWorkspaceIndexRef.current = persistedIndexExists;
        lastPersistedWorkspaceIndexRef.current = persistedIndexExists ? resolvedIndex : null;
        activeClassIdRef.current = resolvedIndex.activeClassId;
        workspaceIndexRef.current = resolvedIndex;
        setWorkspaceIndex(resolvedIndex);

        const studentsKey = resolveClassStudentsStorageKey(resolvedIndex.activeClassId);
        const settingsKey = resolveClassSettingsStorageKey(resolvedIndex.activeClassId);

        let studentsLoadStatus: LoadKeyStatus = "ok";
        let loadedStudents: StudentRecord[] = [];
        const studentsResult = await loadFromStorageResult<StudentRecord[]>(studentsKey);
        if (loadAttemptRef.current !== attempt || timedOut) return;
        if (studentsResult.status === "found") {
          const hydratedStudents = parseHydratedStudentsValue(studentsResult.value);
          if (hydratedStudents) {
            loadedStudents = hydratedStudents;
            lastPersistedStudentsRef.current = hydratedStudents;
            studentsRef.current = hydratedStudents;
            setStudents(hydratedStudents);
            setStudentsSaveError(null);
          } else {
            studentsLoadStatus = "error";
          }
        } else if (studentsResult.status === "empty") {
          const emptyStudents: StudentRecord[] = [];
          loadedStudents = emptyStudents;
          lastPersistedStudentsRef.current = emptyStudents;
          studentsRef.current = emptyStudents;
          setStudents(emptyStudents);
          setStudentsSaveError(null);
        } else {
          studentsLoadStatus = "error";
        }

        let settingsLoadStatus: LoadKeyStatus = "ok";
        let loadedSettings: SchoolSettings = DEFAULT_FACTORY_SETTINGS;
        const settingsResult = await loadFromStorageResult<SchoolSettings>(settingsKey);
        if (loadAttemptRef.current !== attempt || timedOut) return;
        if (settingsResult.status === "found") {
          const hydratedSettings = parseHydratedSettingsValue(settingsResult.value);
          if (hydratedSettings) {
            loadedSettings = hydratedSettings;
            lastPersistedSettingsRef.current = hydratedSettings;
            settingsRef.current = hydratedSettings;
            setSettings(hydratedSettings);
            setSettingsSaveError(null);
          } else {
            settingsLoadStatus = "error";
          }
        } else if (settingsResult.status === "empty") {
          loadedSettings = DEFAULT_FACTORY_SETTINGS;
          lastPersistedSettingsRef.current = DEFAULT_FACTORY_SETTINGS;
          settingsRef.current = DEFAULT_FACTORY_SETTINGS;
          setSettings(DEFAULT_FACTORY_SETTINGS);
          setSettingsSaveError(null);
        } else {
          settingsLoadStatus = "error";
        }

        const hasNoErrors = studentsLoadStatus === "ok" && settingsLoadStatus === "ok";
        if (hasNoErrors) {
          const nowIso = new Date().toISOString();
          const reconciledClasses = resolvedIndex.classes.map((cls) =>
            cls.id === resolvedIndex.activeClassId
              ? syncClassMetaFromData(cls, loadedSettings, loadedStudents.length, nowIso)
              : cls,
          );
          const reconciledIndex: WorkspaceIndex = {
            ...resolvedIndex,
            classes: reconciledClasses,
          };
          workspaceIndexRef.current = reconciledIndex;
          if (!persistedIndexExists) {
            lastPersistedWorkspaceIndexRef.current = reconciledIndex;
          }
          setWorkspaceIndex(reconciledIndex);
        }

        setLoadStatus({ students: studentsLoadStatus, settings: settingsLoadStatus });

        if (hasNoErrors) {
          const dataLossChecked = sessionStorage.getItem("data_loss_checked");
          if (
            !dataLossChecked &&
            !persistedIndexExists &&
            detectDataLoss({
              studentsEmpty: studentsResult.status === "empty",
              settingsEmpty: settingsResult.status === "empty",
            })
          ) {
            showToastRef.current(
              "⚠️ Data may have been cleared. Please restore from backup if needed.",
              "error",
            );
            sessionStorage.setItem("data_loss_checked", "true");
            captureEvent("Data_Loss_Detected", { storage_type: getStorageType() });
          }

          if (!readIncompleteRollbackFlag()) {
            suspendedUntilHydratedRef.current = false;
            persistenceSuspendedRef.current = false;
            setIsPersistenceSuspended(false);
            setResumeGeneration((current) => current + 1);
          }
        }
      } catch (error) {
        console.error("Failed to load school data:", error);
        if (loadAttemptRef.current === attempt && !timedOut) {
          storageReadyRef.current = false;
          setIsStorageReady(false);
          setLoadStatus({ students: "error", settings: "error" });
          setIsDataLoaded(true);
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (loadAttemptRef.current === attempt && !timedOut) {
          setIsDataLoaded(true);
          setActiveRecoveryAction(null);
        }
      }
    };

    initializeStorage();
    return () => window.clearTimeout(timeoutId);
  }, [loadAttempt]);

  // Cross-tab BroadcastChannel sync after initial hydration settles
  const syncSeqRef = useRef(0);
  useEffect(() => {
    if (!isDataLoaded) return;
    let isCancelled = false;

    const unsubscribe = subscribeToStorageSync((keys) => {
      if (persistenceSuspendedRef.current || isSwitchingClassRef.current) return;

      const indexKey = getWorkspaceIndexStorageKey();
      const targetClassId = activeClassIdRef.current;
      const currentStudentsKey = resolveClassStudentsStorageKey(targetClassId);
      const currentSettingsKey = resolveClassSettingsStorageKey(targetClassId);

      const syncIndex = keys.includes(indexKey);
      const syncStudents = keys.includes(currentStudentsKey);
      const syncSettings = keys.includes(currentSettingsKey);
      if (!syncIndex && !syncStudents && !syncSettings) return;

      const syncSeq = ++syncSeqRef.current;
      const initialStudentsWriteSeq = studentsWriteSeqRef.current;
      const initialSettingsWriteSeq = settingsWriteSeqRef.current;

      void (async () => {
        let resolvedActiveClassId = targetClassId;
        let forceLoadNewActive = false;

        if (syncIndex) {
          const indexResult = await loadFromStorageResult<unknown>(indexKey);
          if (
            isCancelled ||
            persistenceSuspendedRef.current ||
            isSwitchingClassRef.current ||
            syncSeqRef.current !== syncSeq
          ) {
            return;
          }
          if (indexResult.status === "found") {
            const parsed = parseWorkspaceIndex(indexResult.value);
            if (parsed.success) {
              hasPersistedWorkspaceIndexRef.current = true;
              lastPersistedWorkspaceIndexRef.current = parsed.data;
              workspaceIndexRef.current = parsed.data;
              setWorkspaceIndex(parsed.data);
              if (parsed.data.activeClassId !== activeClassIdRef.current) {
                resolvedActiveClassId = parsed.data.activeClassId;
                activeClassIdRef.current = resolvedActiveClassId;
                forceLoadNewActive = true;
              }
            }
          }
        }

        const studentsKeyToLoad = resolveClassStudentsStorageKey(resolvedActiveClassId);
        const settingsKeyToLoad = resolveClassSettingsStorageKey(resolvedActiveClassId);

        if (syncStudents || forceLoadNewActive) {
          const studentsResult = await loadFromStorageResult<StudentRecord[]>(studentsKeyToLoad);
          if (
            isCancelled ||
            persistenceSuspendedRef.current ||
            isSwitchingClassRef.current ||
            syncSeqRef.current !== syncSeq ||
            activeClassIdRef.current !== resolvedActiveClassId ||
            (!forceLoadNewActive && studentsWriteSeqRef.current !== initialStudentsWriteSeq)
          ) {
            return;
          }
          if (studentsResult.status === "found") {
            const nextStudents = parseHydratedStudentsValue(studentsResult.value, true);
            if (nextStudents) {
              ++studentsWriteSeqRef.current;
              lastPersistedStudentsRef.current = nextStudents;
              studentsRef.current = nextStudents;
              setStudents(nextStudents);
              setStudentsSaveError(null);
              setUnsavedChanges("school-context-students-write", false);
            }
          } else if (studentsResult.status === "empty") {
            const emptyStudents: StudentRecord[] = [];
            ++studentsWriteSeqRef.current;
            lastPersistedStudentsRef.current = emptyStudents;
            studentsRef.current = emptyStudents;
            setStudents(emptyStudents);
            setStudentsSaveError(null);
            setUnsavedChanges("school-context-students-write", false);
          }
        }

        if (syncSettings || forceLoadNewActive) {
          const settingsResult = await loadFromStorageResult<SchoolSettings>(settingsKeyToLoad);
          if (
            isCancelled ||
            persistenceSuspendedRef.current ||
            isSwitchingClassRef.current ||
            syncSeqRef.current !== syncSeq ||
            activeClassIdRef.current !== resolvedActiveClassId ||
            (!forceLoadNewActive && settingsWriteSeqRef.current !== initialSettingsWriteSeq)
          ) {
            return;
          }
          if (settingsResult.status === "found") {
            const nextSettings = parseHydratedSettingsValue(
              settingsResult.value,
              "another tab sync",
            );
            if (nextSettings) {
              ++settingsWriteSeqRef.current;
              lastPersistedSettingsRef.current = nextSettings;
              settingsRef.current = nextSettings;
              setSettings(nextSettings);
              setSettingsSaveError(null);
              setUnsavedChanges("school-context-settings-write", false);
            }
          } else if (settingsResult.status === "empty") {
            ++settingsWriteSeqRef.current;
            lastPersistedSettingsRef.current = DEFAULT_FACTORY_SETTINGS;
            settingsRef.current = DEFAULT_FACTORY_SETTINGS;
            setSettings(DEFAULT_FACTORY_SETTINGS);
            setSettingsSaveError(null);
            setUnsavedChanges("school-context-settings-write", false);
          }
        }
      })();
    });

    return () => {
      isCancelled = true;
      unsubscribe();
    };
  }, [isDataLoaded]);

  const hasLoadError = loadStatus.students === "error" || loadStatus.settings === "error";

  useEffect(() => {
    if (
      !isDataLoaded ||
      persistenceSuspendedRef.current ||
      isSwitchingClassRef.current ||
      loadStatus.students === "error"
    ) {
      return;
    }
    if (debouncedStudents !== students) return;
    if (Object.is(debouncedStudents, lastPersistedStudentsRef.current)) return;

    const targetClassId = activeClassIdRef.current;
    const studentsKey = resolveClassStudentsStorageKey(targetClassId);
    const seq = ++studentsWriteSeqRef.current;
    const snapshot = debouncedStudents;
    const indexSnapshot = hasPersistedWorkspaceIndexRef.current ? workspaceIndexRef.current : null;
    const shouldWriteIndex =
      indexSnapshot !== null && !Object.is(indexSnapshot, lastPersistedWorkspaceIndexRef.current);

    setUnsavedChanges("school-context-students-write", true);
    const writePromise = shouldWriteIndex
      ? saveEntriesToStorage([
          { key: studentsKey, value: snapshot },
          { key: getWorkspaceIndexStorageKey(), value: indexSnapshot },
        ])
      : saveToStorage(studentsKey, snapshot);

    Promise.resolve(writePromise)
      .then((saved) => {
        if (activeClassIdRef.current !== targetClassId || studentsWriteSeqRef.current !== seq) {
          return;
        }
        if (saved !== false) {
          lastPersistedStudentsRef.current = snapshot;
          if (shouldWriteIndex) {
            lastPersistedWorkspaceIndexRef.current = indexSnapshot;
          }
          setUnsavedChanges("school-context-students-write", false);
          setStudentsSaveError(null);
          if (!hasLoadError) createBackupHeartbeat();
          setLastSaved(new Date());
        } else {
          setStudentsSaveError("Changes couldn't be saved. Check device storage.");
        }
      })
      .catch(() => {
        if (activeClassIdRef.current === targetClassId && studentsWriteSeqRef.current === seq) {
          setStudentsSaveError("Changes couldn't be saved. Check device storage.");
        }
      });
  }, [debouncedStudents, hasLoadError, isDataLoaded, loadStatus.students, resumeGeneration, students]);

  useEffect(() => {
    if (
      !isDataLoaded ||
      persistenceSuspendedRef.current ||
      isSwitchingClassRef.current ||
      loadStatus.settings === "error"
    ) {
      return;
    }
    if (debouncedSettings !== settings) return;
    if (Object.is(debouncedSettings, lastPersistedSettingsRef.current)) return;

    const targetClassId = activeClassIdRef.current;
    const settingsKey = resolveClassSettingsStorageKey(targetClassId);
    const seq = ++settingsWriteSeqRef.current;
    const snapshot = debouncedSettings;
    const indexSnapshot = hasPersistedWorkspaceIndexRef.current ? workspaceIndexRef.current : null;
    const shouldWriteIndex =
      indexSnapshot !== null && !Object.is(indexSnapshot, lastPersistedWorkspaceIndexRef.current);

    setUnsavedChanges("school-context-settings-write", true);
    const writePromise = shouldWriteIndex
      ? saveEntriesToStorage([
          { key: settingsKey, value: snapshot },
          { key: getWorkspaceIndexStorageKey(), value: indexSnapshot },
        ])
      : saveToStorage(settingsKey, snapshot);

    Promise.resolve(writePromise)
      .then((saved) => {
        if (activeClassIdRef.current !== targetClassId || settingsWriteSeqRef.current !== seq) {
          return;
        }
        if (saved !== false) {
          lastPersistedSettingsRef.current = snapshot;
          if (shouldWriteIndex) {
            lastPersistedWorkspaceIndexRef.current = indexSnapshot;
          }
          setUnsavedChanges("school-context-settings-write", false);
          setSettingsSaveError(null);
          if (!hasLoadError) createBackupHeartbeat();
          setLastSaved(new Date());
        } else {
          setSettingsSaveError("Changes couldn't be saved. Check device storage.");
        }
      })
      .catch(() => {
        if (activeClassIdRef.current === targetClassId && settingsWriteSeqRef.current === seq) {
          setSettingsSaveError("Changes couldn't be saved. Check device storage.");
        }
      });
  }, [debouncedSettings, hasLoadError, isDataLoaded, loadStatus.settings, resumeGeneration, settings]);

  const markIncompleteRollback = useCallback(() => {
    writeIncompleteRollbackFlag(true);
    suspendedUntilHydratedRef.current = true;
    persistenceSuspendedRef.current = true;
    setIsPersistenceSuspended(true);
    setIsRollbackIncomplete(true);
  }, []);

  const clearIncompleteRollback = useCallback(() => {
    writeIncompleteRollbackFlag(false);
    setIsRollbackIncomplete(false);
    suspendedUntilHydratedRef.current = false;
  }, []);

  const flushPendingWrites = useCallback(async (): Promise<boolean> => {
    if (!isDataLoaded || persistenceSuspendedRef.current) {
      return false;
    }

    const targetClassId = activeClassIdRef.current;
    const studentsSnapshot = studentsRef.current;
    const settingsSnapshot = settingsRef.current;
    const flushStudents =
      loadStatus.students !== "error" &&
      !Object.is(studentsSnapshot, lastPersistedStudentsRef.current);
    const flushSettings =
      loadStatus.settings !== "error" &&
      !Object.is(settingsSnapshot, lastPersistedSettingsRef.current);
    const indexSnapshot = hasPersistedWorkspaceIndexRef.current ? workspaceIndexRef.current : null;
    const flushIndex =
      indexSnapshot !== null && !Object.is(indexSnapshot, lastPersistedWorkspaceIndexRef.current);

    if (!flushStudents && !flushSettings && !flushIndex) {
      return true;
    }

    const entries: Array<{ key: string; value: unknown }> = [];
    const sSeq = flushStudents ? ++studentsWriteSeqRef.current : studentsWriteSeqRef.current;
    const cfgSeq = flushSettings ? ++settingsWriteSeqRef.current : settingsWriteSeqRef.current;

    if (flushStudents) {
      setUnsavedChanges("school-context-students-write", true);
      entries.push({ key: resolveClassStudentsStorageKey(targetClassId), value: studentsSnapshot });
    }
    if (flushSettings) {
      setUnsavedChanges("school-context-settings-write", true);
      entries.push({ key: resolveClassSettingsStorageKey(targetClassId), value: settingsSnapshot });
    }
    if (flushIndex && indexSnapshot) {
      entries.push({ key: getWorkspaceIndexStorageKey(), value: indexSnapshot });
    }

    try {
      const saved =
        entries.length === 1
          ? await saveToStorage(entries[0].key, entries[0].value)
          : await saveEntriesToStorage(entries);

      if (saved !== false) {
        if (flushStudents && studentsWriteSeqRef.current === sSeq) {
          lastPersistedStudentsRef.current = studentsSnapshot;
          setUnsavedChanges("school-context-students-write", false);
          setStudentsSaveError(null);
        }
        if (flushSettings && settingsWriteSeqRef.current === cfgSeq) {
          lastPersistedSettingsRef.current = settingsSnapshot;
          setUnsavedChanges("school-context-settings-write", false);
          setSettingsSaveError(null);
        }
        if (flushIndex && indexSnapshot) {
          lastPersistedWorkspaceIndexRef.current = indexSnapshot;
        }
        if (!hasLoadError) createBackupHeartbeat();
        setLastSaved(new Date());
        return true;
      }

      if (flushStudents && studentsWriteSeqRef.current === sSeq) {
        setStudentsSaveError("Changes couldn't be saved. Check device storage.");
      }
      if (flushSettings && settingsWriteSeqRef.current === cfgSeq) {
        setSettingsSaveError("Changes couldn't be saved. Check device storage.");
      }
      return false;
    } catch (error) {
      if (error instanceof Error && error.name === "StorageBatchRollbackError") {
        markIncompleteRollback();
      }
      if (flushStudents && studentsWriteSeqRef.current === sSeq) {
        setStudentsSaveError("Changes couldn't be saved. Check device storage.");
      }
      if (flushSettings && settingsWriteSeqRef.current === cfgSeq) {
        setSettingsSaveError("Changes couldn't be saved. Check device storage.");
      }
      return false;
    }
  }, [hasLoadError, isDataLoaded, loadStatus.settings, loadStatus.students, markIncompleteRollback]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const hasDirtyState = () =>
      (lastPersistedStudentsRef.current !== null &&
        !Object.is(studentsRef.current, lastPersistedStudentsRef.current)) ||
      (lastPersistedSettingsRef.current !== null &&
        !Object.is(settingsRef.current, lastPersistedSettingsRef.current));

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasGlobalUnsavedChanges() || hasDirtyState()) {
        void flushPendingWrites();
        e.preventDefault();
        e.returnValue = "";
      }
    };
    const handlePageHide = () => {
      if (hasDirtyState()) {
        void flushPendingWrites();
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden" && hasDirtyState()) {
        void flushPendingWrites();
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handlePageHide);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handlePageHide);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [flushPendingWrites]);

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
      setLoadStatus({ students: "ok", settings: "ok" });
      setUnsavedChanges("school-context-debounce", false);
      setUnsavedChanges("school-context-students-write", false);
      setUnsavedChanges("school-context-settings-write", false);
      setStudents(nextStudents);
      setSettings(nextSettings);
      setWorkspaceIndex(nextIndex);
    },
    [],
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
        // Flush any uncommitted SettingsFormProvider draft synchronously before reading refs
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
      applyActiveClassState,
      flushPendingWrites,
      isDataLoaded,
      notifySbaMismatchIfNeeded,
      runBeforeClassSwitchFlushers,
    ],
  );

  const createClass = useCallback(
    async (options: CreateClassOptions): Promise<ClassWorkspaceMeta | null> => {
      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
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

        // Ensure default class settings/students are also persisted if this is the first time leaving single-class mode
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
      applyActiveClassState,
      flushPendingWrites,
      isDataLoaded,
      markIncompleteRollback,
      runBeforeClassSwitchFlushers,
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
      const trimmed = nextName.trim();
      if (!trimmed) {
        showToastRef.current("Class name cannot be empty.", "error");
        return false;
      }
      const targetMeta = workspaceIndexRef.current.classes.find((cls) => cls.id === classId);
      if (!targetMeta) return false;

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

      try {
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
      }
    },
    [
      applyActiveClassState,
      flushPendingWrites,
      isDataLoaded,
      markIncompleteRollback,
      runBeforeClassSwitchFlushers,
    ],
  );

  const deleteClass = useCallback(
    async (classId: string): Promise<boolean> => {
      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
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
        runBeforeClassSwitchFlushers();
        const isDeletingActive = classId === activeClassIdRef.current;
        if (!isDeletingActive) {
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
    [applyActiveClassState, flushPendingWrites, isDataLoaded, runBeforeClassSwitchFlushers],
  );

  const applySettingsToClasses = useCallback(
    async (
      targetClassIds: string[],
      scope: ApplySettingsScope,
    ): Promise<{ updatedCount: number; failedCount: number }> => {
      if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
        return { updatedCount: 0, failedCount: targetClassIds.length };
      }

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
    },
    [flushPendingWrites, isDataLoaded, runBeforeClassSwitchFlushers],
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

      isSwitchingClassRef.current = true;
      setIsSwitchingClass(true);

      try {
        runBeforeClassSwitchFlushers();

        const cleanStudents = parseHydratedStudentsValue(rawStudents, true);
        const cleanSettings = parseHydratedSettingsValue(rawSettings, "backup import");
        if (!cleanStudents || !cleanSettings) {
          showToastRef.current("Imported backup contains invalid student or settings data.", "error");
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
      applyActiveClassState,
      flushPendingWrites,
      isDataLoaded,
      markIncompleteRollback,
      notifySbaMismatchIfNeeded,
      runBeforeClassSwitchFlushers,
    ],
  );

  const clearAllDemoData = useCallback(async (): Promise<{
    removedStudentsCount: number;
    removedClassesCount: number;
  }> => {
    if (!isDataLoaded || isLockedRef.current || persistenceSuspendedRef.current) {
      return { removedStudentsCount: 0, removedClassesCount: 0 };
    }

    isSwitchingClassRef.current = true;
    setIsSwitchingClass(true);

    try {
      runBeforeClassSwitchFlushers();
      const flushed = await flushPendingWrites();
      if (!flushed) {
        showToastRef.current("Could not save pending changes before clearing demo data.", "error");
        return { removedStudentsCount: 0, removedClassesCount: 0 };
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
          clsStudents =
            res.status === "found" ? (parseHydratedStudentsValue(res.value, true) ?? []) : [];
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

      let nextLevelGroups = currentIndex.levelGroups;
      for (const deletedId of deletedClassIds) {
        nextLevelGroups = pruneDeletedClassFromLevelGroups(nextLevelGroups, deletedId);
      }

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
          return { removedStudentsCount: 0, removedClassesCount: 0 };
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

      return {
        removedStudentsCount,
        removedClassesCount: deletedClassIds.size,
      };
    } catch (err) {
      if (err instanceof Error && err.name === "StorageBatchRollbackError") {
        markIncompleteRollback();
      }
      console.error("clearAllDemoData failed:", err);
      showToastRef.current("Could not clear demo data. Please try again.", "error");
      return { removedStudentsCount: 0, removedClassesCount: 0 };
    } finally {
      isSwitchingClassRef.current = false;
      setIsSwitchingClass(false);
    }
  }, [
    applyActiveClassState,
    flushPendingWrites,
    isDataLoaded,
    markIncompleteRollback,
    runBeforeClassSwitchFlushers,
  ]);

  const retryLoad = useCallback(() => {
    if (freshWritesStartedRef.current) return;
    ++freshOpTokenRef.current;
    setActiveRecoveryAction("retry");
    setIsDataLoaded(false);
    setIsStorageReady(false);
    storageReadyRef.current = false;
    setLoadStatus({ students: "ok", settings: "ok" });
    setLoadAttempt((current) => current + 1);
  }, []);

  const suspendPersistence = useCallback(() => {
    persistenceSuspendedRef.current = true;
    setIsPersistenceSuspended(true);
  }, []);

  const resumePersistence = useCallback(() => {
    if (suspendedUntilHydratedRef.current) return;
    persistenceSuspendedRef.current = false;
    setIsPersistenceSuspended(false);
    setResumeGeneration((current) => current + 1);
  }, []);

  const waitForMigration = useCallback(async (): Promise<void> => {
    const pending = migrationPromiseRef.current;
    if (!pending) return;
    let timeoutId: number | null = null;
    try {
      await Promise.race([
        pending.then(
          () => undefined,
          () => undefined,
        ),
        new Promise<never>((_, reject) => {
          timeoutId = window.setTimeout(() => {
            reject(
              new Error("Storage migration is still in progress. Please try again shortly."),
            );
          }, MIGRATION_WAIT_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    }
  }, []);

  const clearNonDefaultWorkspaceEntries = useCallback(async () => {
    const nonDefaultIds = workspaceIndexRef.current.classes
      .map((cls) => cls.id)
      .filter((id) => id !== DEFAULT_CLASS_ID);
    for (const id of nonDefaultIds) {
      await deleteClassStorageEntries(id);
    }
    if (
      Object.prototype.hasOwnProperty.call(idbStorageApi, "deleteFromStorage") &&
      typeof idbStorageApi.deleteFromStorage === "function"
    ) {
      await idbStorageApi.deleteFromStorage(getWorkspaceIndexStorageKey());
    }
  }, []);

  const startFresh = useCallback(async () => {
    if (isLockedRef.current || freshWritesStartedRef.current) {
      return;
    }
    if (!storageReadyRef.current) {
      ++freshOpTokenRef.current;
      setActiveRecoveryAction(null);
      showToastRef.current("Storage is not ready. Try again after recovery finishes.", "error");
      return;
    }
    const token = ++freshOpTokenRef.current;
    ++loadAttemptRef.current;
    setActiveRecoveryAction("fresh");
    let startedWrites = false;
    try {
      await waitForMigration();
      if (freshOpTokenRef.current !== token || isLockedRef.current) {
        return;
      }
      startedWrites = true;
      freshWritesStartedRef.current = true;
      setIsFreshWriting(true);
      const defaultSettings = DEFAULT_FACTORY_SETTINGS;
      const emptyStudents: StudentRecord[] = [];
      const freshIndex = createDefaultWorkspaceIndex(defaultSettings, 0);
      persistenceSuspendedRef.current = true;
      setIsPersistenceSuspended(true);
      activeClassIdRef.current = DEFAULT_CLASS_ID;
      studentsRef.current = emptyStudents;
      settingsRef.current = defaultSettings;
      workspaceIndexRef.current = freshIndex;
      setStudents(emptyStudents);
      setSettings(defaultSettings);
      setWorkspaceIndex(freshIndex);

      const saved = await saveEntriesToStorage([
        { key: IDB_KEYS.STUDENTS, value: [] },
        { key: IDB_KEYS.SETTINGS, value: defaultSettings },
      ]);
      if (!saved) {
        markIncompleteRollback();
        showToastRef.current("Could not save fresh data. Recovery remains active.", "error");
        return;
      }

      await clearNonDefaultWorkspaceEntries();

      hasPersistedWorkspaceIndexRef.current = false;
      lastPersistedWorkspaceIndexRef.current = null;
      lastPersistedStudentsRef.current = emptyStudents;
      lastPersistedSettingsRef.current = defaultSettings;
      setStudentsSaveError(null);
      setSettingsSaveError(null);
      writeIncompleteRollbackFlag(false);
      setLoadStatus({ students: "ok", settings: "ok" });
      setIsDataLoaded(true);
      setShowFreshConfirm(false);
      suspendedUntilHydratedRef.current = false;
      persistenceSuspendedRef.current = false;
      setIsPersistenceSuspended(false);
      setIsRollbackIncomplete(false);
      setResumeGeneration((current) => current + 1);
    } catch (error) {
      if (error instanceof Error && error.name === "StorageBatchRollbackError") {
        markIncompleteRollback();
      }
      if (freshOpTokenRef.current === token) {
        showToastRef.current(
          error instanceof Error ? error.message : "Could not start fresh. Please try again.",
          "error",
        );
      }
    } finally {
      if (startedWrites) {
        freshWritesStartedRef.current = false;
        setIsFreshWriting(false);
      }
      if (freshOpTokenRef.current === token || startedWrites) {
        setActiveRecoveryAction((prev) => (prev === "fresh" ? null : prev));
      }
    }
  }, [clearNonDefaultWorkspaceEntries, markIncompleteRollback, waitForMigration]);

  const openStartFreshConfirm = useCallback(() => {
    if (isLockedRef.current || freshWritesStartedRef.current) return;
    setActiveRecoveryAction("fresh");
    setShowFreshConfirm(true);
  }, []);

  const cancelStartFreshConfirm = useCallback(() => {
    if (!freshWritesStartedRef.current) {
      ++freshOpTokenRef.current;
      setActiveRecoveryAction(null);
    }
  }, []);

  const closeStartFreshConfirm = useCallback(() => {
    setShowFreshConfirm(false);
  }, []);

  const resetAllAppData = useCallback(async (): Promise<boolean> => {
    if (isLockedRef.current || freshWritesStartedRef.current) {
      return false;
    }
    if (!storageReadyRef.current) {
      showToastRef.current("Storage is not ready. Try again shortly.", "error");
      return false;
    }

    let startedWrites = false;
    try {
      await waitForMigration();
      if (isLockedRef.current || freshWritesStartedRef.current) {
        return false;
      }

      startedWrites = true;
      freshWritesStartedRef.current = true;
      persistenceSuspendedRef.current = true;
      setIsPersistenceSuspended(true);

      const saved = await saveEntriesToStorage([
        { key: IDB_KEYS.STUDENTS, value: [] },
        { key: IDB_KEYS.SETTINGS, value: DEFAULT_FACTORY_SETTINGS },
      ]);

      if (!saved) {
        persistenceSuspendedRef.current = false;
        setIsPersistenceSuspended(false);
        showToastRef.current("Could not reset app data. Please try again.", "error");
        return false;
      }

      await clearNonDefaultWorkspaceEntries();
      clearResetDevicePreferences();

      const emptyStudents: StudentRecord[] = [];
      const freshIndex = createDefaultWorkspaceIndex(DEFAULT_FACTORY_SETTINGS, 0);
      applyActiveClassState(DEFAULT_CLASS_ID, emptyStudents, DEFAULT_FACTORY_SETTINGS, freshIndex, {
        persistedIndex: false,
      });
      setIsRollbackIncomplete(false);
      suspendedUntilHydratedRef.current = false;

      persistenceSuspendedRef.current = false;
      setIsPersistenceSuspended(false);
      return true;
    } catch (error) {
      if (error instanceof Error && error.name === "StorageBatchRollbackError") {
        markIncompleteRollback();
      } else {
        persistenceSuspendedRef.current = false;
        setIsPersistenceSuspended(false);
      }
      showToastRef.current(
        error instanceof Error ? error.message : "Could not reset app data. Please try again.",
        "error",
      );
      return false;
    } finally {
      if (startedWrites) {
        freshWritesStartedRef.current = false;
      }
    }
  }, [
    applyActiveClassState,
    clearNonDefaultWorkspaceEntries,
    markIncompleteRollback,
    waitForMigration,
  ]);

  // Request persistent storage on mount (Android protection)
  useEffect(() => {
    requestPersistentStorage();
  }, []);

  return {
    students,
    studentsRef,
    settings,
    settingsRef,
    workspaceIndex,
    workspaceIndexRef,
    activeClassId: workspaceIndex.activeClassId,
    isSwitchingClass,
    handleSetStudents,
    handleSetSettings,
    markActiveClassDemoFlag,
    isDataLoaded,
    isStorageReady,
    loadStatus,
    hasLoadError,
    isPersistenceSuspended,
    isRollbackIncomplete,
    isSaving,
    saveError,
    lastSaved,
    activeRecoveryAction,
    showFreshConfirm,
    startFresh,
    openStartFreshConfirm,
    cancelStartFreshConfirm,
    closeStartFreshConfirm,
    retryLoad,
    suspendPersistence,
    resumePersistence,
    markIncompleteRollback,
    clearIncompleteRollback,
    handleSetActiveRecoveryAction,
    waitForMigration,
    flushPendingWrites,
    switchClass,
    createClass,
    renameClass,
    deleteClass,
    applySettingsToClasses,
    importClassBackup,
    clearAllDemoData,
    registerBeforeClassSwitchFlush,
    getActiveClassId,
    resetAllAppData,
  };
}
