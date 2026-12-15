import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_FACTORY_SETTINGS, DEFAULT_SETTINGS } from "../../constants/defaultSettings";
import { useDebounce } from "../../hooks/useDebounce";
import type { ToastType } from "../../hooks/useToast";
import {
  DEFAULT_CLASS_ID,
  createDefaultWorkspaceIndex,
  parseWorkspaceIndex,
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
import { areSettingsEqual } from "../../utils/settingsEquality";
import { stripDerivedStudentFields } from "../../utils/studentSanitizer";
import type { RecoveryAction } from "../SchoolContextDefinition";
import {
  LOAD_TIMEOUT_MS,
  MIGRATION_WAIT_TIMEOUT_MS,
  type LoadKeyStatus,
  type LoadStatus,
  clearResetDevicePreferences,
  getWorkspaceIndexStorageKey,
  hasClassMetaContentChanged,
  parseHydratedSettingsValue,
  parseHydratedStudentsValue,
  pruneIncompatibleClassFromLevelGroups,
  readIncompleteRollbackFlag,
  resolveClassSettingsStorageKey,
  resolveClassStudentsStorageKey,
  syncClassMetaFromData,
  writeIncompleteRollbackFlag,
} from "./schoolStorageHelpers";
import { detectStudentComponentMismatches } from "./schoolStudentMutations";
import {
  deleteClassStorageEntries,
  useSchoolWorkspaceActions,
} from "./useSchoolWorkspaceActions";

type ShowToastFn = (
  message: string,
  type?: ToastType,
  action?: { label: string; onClick: () => void },
) => void;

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
  const [loadStatus, setLoadStatus] = useState<LoadStatus>({
    students: "ok",
    settings: "ok",
    workspaceIndex: "ok",
  });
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
      let nextLevelGroups = currentIndex.levelGroups;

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
          if (cls.level !== synced.level) {
            const pruned = pruneIncompatibleClassFromLevelGroups(
              nextLevelGroups,
              targetId,
              synced.level,
            );
            if (pruned !== nextLevelGroups) {
              nextLevelGroups = pruned;
            }
          }
          return synced;
        }
        return cls;
      });

      if (!changed) return;

      const nextIndex: WorkspaceIndex = {
        ...currentIndex,
        classes: nextClasses,
        levelGroups: nextLevelGroups,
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
      setLoadStatus({ students: "error", settings: "error", workspaceIndex: "ok" });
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
          setLoadStatus({ students: "error", settings: "error", workspaceIndex: "ok" });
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
        let workspaceIndexLoadStatus: LoadKeyStatus = "ok";
        if (indexResult.status === "found") {
          const parsedIndex = parseWorkspaceIndex(indexResult.value);
          if (parsedIndex.success) {
            resolvedIndex = parsedIndex.data;
            persistedIndexExists = true;
          } else {
            console.error("Corrupted workspace index in storage:", parsedIndex.error);
            workspaceIndexLoadStatus = "error";
            resolvedIndex = createDefaultWorkspaceIndex(undefined, 0);
          }
        } else if (indexResult.status === "error") {
          console.error("Failed to read workspace index from storage.");
          workspaceIndexLoadStatus = "error";
          resolvedIndex = createDefaultWorkspaceIndex(undefined, 0);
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

        const hasNoErrors =
          workspaceIndexLoadStatus === "ok" &&
          studentsLoadStatus === "ok" &&
          settingsLoadStatus === "ok";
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

        setLoadStatus({
          students: studentsLoadStatus,
          settings: settingsLoadStatus,
          workspaceIndex: workspaceIndexLoadStatus,
        });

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
          setLoadStatus({ students: "error", settings: "error", workspaceIndex: "ok" });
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

  const hasLoadError =
    loadStatus.students === "error" ||
    loadStatus.settings === "error" ||
    loadStatus.workspaceIndex === "error";

  useEffect(() => {
    if (
      !isDataLoaded ||
      persistenceSuspendedRef.current ||
      isSwitchingClassRef.current ||
      loadStatus.students === "error" ||
      loadStatus.workspaceIndex === "error"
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
  }, [
    debouncedStudents,
    hasLoadError,
    isDataLoaded,
    loadStatus.students,
    loadStatus.workspaceIndex,
    resumeGeneration,
    students,
  ]);

  useEffect(() => {
    if (
      !isDataLoaded ||
      persistenceSuspendedRef.current ||
      isSwitchingClassRef.current ||
      loadStatus.settings === "error" ||
      loadStatus.workspaceIndex === "error"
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
  }, [
    debouncedSettings,
    hasLoadError,
    isDataLoaded,
    loadStatus.settings,
    loadStatus.workspaceIndex,
    resumeGeneration,
    settings,
  ]);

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
    const workspaceHealthy = loadStatus.workspaceIndex !== "error";
    const flushStudents =
      workspaceHealthy &&
      loadStatus.students !== "error" &&
      !Object.is(studentsSnapshot, lastPersistedStudentsRef.current);
    const flushSettings =
      workspaceHealthy &&
      loadStatus.settings !== "error" &&
      !Object.is(settingsSnapshot, lastPersistedSettingsRef.current);
    const indexSnapshot =
      workspaceHealthy && hasPersistedWorkspaceIndexRef.current
        ? workspaceIndexRef.current
        : null;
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
  }, [
    hasLoadError,
    isDataLoaded,
    loadStatus.settings,
    loadStatus.students,
    loadStatus.workspaceIndex,
    markIncompleteRollback,
  ]);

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

  const {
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
  } = useSchoolWorkspaceActions({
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
  });

  const retryLoad = useCallback(() => {
    if (freshWritesStartedRef.current) return;
    ++freshOpTokenRef.current;
    setActiveRecoveryAction("retry");
    setIsDataLoaded(false);
    setIsStorageReady(false);
    storageReadyRef.current = false;
    setLoadStatus({ students: "ok", settings: "ok", workspaceIndex: "ok" });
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
    if (
      Object.prototype.hasOwnProperty.call(idbStorageApi, "deleteAllWorkspaceEntries") &&
      typeof idbStorageApi.deleteAllWorkspaceEntries === "function"
    ) {
      await idbStorageApi.deleteAllWorkspaceEntries();
      return;
    }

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
      setLoadStatus({ students: "ok", settings: "ok", workspaceIndex: "ok" });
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
    saveLevelGroup,
    deleteLevelGroup,
    loadMultiClassDemo,
    rolloverTerms,
    undoTermRollover,
    registerBeforeClassSwitchFlush,
    getActiveClassId,
    resetAllAppData,
  };
}
