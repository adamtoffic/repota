import { Suspense, useState, useEffect, useRef, useCallback, useContext, useMemo } from "react";
import type { ReactNode, SetStateAction } from "react";
import { captureEvent } from "../utils/analytics";
import {
  useOptionalSchoolWorkspace,
  useSchoolActions,
  useSchoolLifecycle,
  useSchoolSettings,
  useSchoolStudents,
} from "../hooks/useSchoolData";
import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";
import { useDebounce } from "../hooks/useDebounce";
import { useToast } from "../hooks/useToast";
import { ConfirmModal } from "../components/ConfirmModal";
import { lazyWithRetry } from "../utils/lazyWithRetry";

const PinSetup = lazyWithRetry(() =>
  import("../components/PinSetup").then((module) => ({ default: module.PinSetup })),
);
const PinRecovery = lazyWithRetry(() =>
  import("../components/PinRecovery").then((module) => ({ default: module.PinRecovery })),
);
import { DEFAULT_FACTORY_SETTINGS } from "../constants/defaultSettings";
import { DEFAULT_SUBJECTS } from "../constants/defaultSubjects";
import { CLASS_OPTIONS } from "../constants/classes";
import type {
  SchoolLevel,
  SchoolSettings,
} from "../types";
import {
  pruneSubjectComponentMapForLevel,
  reconcileStudentsForLevelChange,
  removeSubjectFromStudents,
  updateStudentsClassName,
} from "./school/schoolStudentMutations";
import { stripDerivedStudentFields } from "../utils/studentSanitizer";
import { disablePinLock } from "../utils/pinSecurity";
import {
  isBiometricAvailable,
  enrollBiometric,
  disableBiometric,
  getBiometricName,
} from "../utils/biometricAuth";
import { setUnsavedChanges } from "../utils/preloadErrorHandler";
import { unassignFromSubject } from "../utils/componentRegistry";
import { areSettingsEqual } from "../utils/settingsEquality";
import { SettingsFormContext, type SettingsFormContextType } from "./SettingsFormContextDefinition";

/**
 * Provides shared settings draft state, 500ms debounced auto-save, baseline tracking,
 * read-only suspension locks, and confirmation modals across Settings sections/routes.
 *
 * Mount order: must be mounted inside `DataGate` because inner state snapshots `SchoolContext.settings`
 * on initial mount. Nesting is idempotent: an inner provider reuses the outer provider without duplicating timers.
 */
export function SettingsFormProvider({ children }: { children: ReactNode }) {
  const existing = useContext(SettingsFormContext);
  const activeClassId = useOptionalSchoolWorkspace()?.activeClassId ?? DEFAULT_CLASS_ID;
  if (existing !== undefined) {
    return <>{children}</>;
  }

  return (
    <SettingsFormProviderInner key={activeClassId} activeClassId={activeClassId}>
      {children}
    </SettingsFormProviderInner>
  );
}

function SettingsFormProviderInner({
  children,
  activeClassId,
}: {
  children: ReactNode;
  activeClassId: string;
}) {
  const settings = useSchoolSettings();
  const students = useSchoolStudents();
  const { isSaving, lastSaved, isPersistenceSuspended } = useSchoolLifecycle();
  const {
    setSettings,
    updateClassNameForAll,
    batchUpdateStudents,
    updateStudent,
    clearAllStudents,
    restoreDefaults,
    resetAllAppData,
    registerBeforeClassSwitchFlush,
    getActiveClassId,
  } = useSchoolActions();
  const { showToast, dismissToast } = useToast();

  const formGenerationRef = useRef(0);
  const immediateSaveGenRef = useRef(0);
  const baselineSeqRef = useRef(0);
  const [formPayload, setFormPayload] = useState<{ data: SchoolSettings; generation: number }>({
    data: settings,
    generation: 0,
  });
  const formData = formPayload.data;
  const setFormData = useCallback((action: SetStateAction<SchoolSettings>) => {
    formGenerationRef.current += 1;
    const nextGen = formGenerationRef.current;
    setFormPayload((prev) => {
      const nextData = typeof action === "function" ? action(prev.data) : action;
      return { data: nextData, generation: nextGen };
    });
  }, []);

  const [lastSavedSettings, setLastSavedSettings] = useState<SchoolSettings>(settings);
  const lastAutoSaveSettingsRef = useRef<SchoolSettings>(settings);

  // Form inputs
  const [newSubject, setNewSubject] = useState("");

  // Modal states
  const [showClearStudentsModal, setShowClearStudentsModal] = useState(false);
  const [showFactoryResetModal, setShowFactoryResetModal] = useState(false);
  const [showFullAppResetModal, setShowFullAppResetModal] = useState(false);
  const [isResettingApp, setIsResettingApp] = useState(false);
  const [showDeleteSubjectModal, setShowDeleteSubjectModal] = useState(false);
  const [subjectToDelete, setSubjectToDelete] = useState<{ index: number; name: string } | null>(
    null,
  );
  const [deleteSubjectFromStudents, setDeleteSubjectFromStudents] = useState(true);
  const [showLevelChangeModal, setShowLevelChangeModal] = useState(false);
  const [pendingLevel, setPendingLevel] = useState<SchoolLevel | null>(null);
  const [showPinSetup, setShowPinSetup] = useState(false);
  const [showPinRecovery, setShowPinRecovery] = useState(false);
  const [showDisablePinModal, setShowDisablePinModal] = useState(false);

  // Debounce form data for auto-save (500ms)
  const debouncedPayload = useDebounce(formPayload, 500);
  const debouncedFormData = debouncedPayload.data;

  // Biometric state (probed lazily when Security settings mounts)
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricType, setBiometricType] = useState<"face" | "fingerprint" | "other" | null>(null);
  const [enrollingBiometric, setEnrollingBiometric] = useState(false);
  const biometricCheckedRef = useRef(false);

  const checkBiometric = useCallback(async (force = false) => {
    if (!force && biometricCheckedRef.current) return;
    biometricCheckedRef.current = true;
    const { available, type } = await isBiometricAvailable();
    setBiometricAvailable((prev) => (prev === available ? prev : available));
    setBiometricType((prev) => (prev === type ? prev : type));
  }, []);

  const studentsCountRef = useRef(students.length);
  useEffect(() => {
    studentsCountRef.current = students.length;
  }, [students.length]);

  const mountedClassIdRef = useRef(activeClassId);
  const getActiveClassIdRef = useRef(getActiveClassId);

  const latestFormDataRef = useRef(formData);
  const latestLastSavedClassNameRef = useRef(lastSavedSettings.className);
  const latestIsPersistenceSuspendedRef = useRef(isPersistenceSuspended);
  const setSettingsRef = useRef(setSettings);
  const updateClassNameForAllRef = useRef(updateClassNameForAll);
  const isMountedRef = useRef(true);
  const classRenameSeqRef = useRef(0);
  const renameToastIdRef = useRef<string | number | undefined>(undefined);
  const lastCommittedByFormRef = useRef<SchoolSettings>(settings);

  const dismissRenameToast = useCallback(() => {
    if (renameToastIdRef.current !== undefined) {
      dismissToast?.(renameToastIdRef.current);
      renameToastIdRef.current = undefined;
    }
  }, [dismissToast]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      dismissRenameToast();
    };
  }, [dismissRenameToast]);

  useEffect(() => {
    getActiveClassIdRef.current = getActiveClassId;
  }, [getActiveClassId]);

  useEffect(() => {
    latestFormDataRef.current = formData;
  }, [formData]);

  useEffect(() => {
    latestLastSavedClassNameRef.current = lastSavedSettings.className;
  }, [lastSavedSettings.className]);

  useEffect(() => {
    latestIsPersistenceSuspendedRef.current = isPersistenceSuspended;
  }, [isPersistenceSuspended]);

  useEffect(() => {
    setSettingsRef.current = setSettings;
  }, [setSettings]);

  useEffect(() => {
    updateClassNameForAllRef.current = updateClassNameForAll;
  }, [updateClassNameForAll]);

  const commitSettingsImmediate = useCallback((updated: SchoolSettings) => {
    formGenerationRef.current += 1;
    const nextGen = formGenerationRef.current;
    immediateSaveGenRef.current = nextGen;
    latestFormDataRef.current = updated;
    latestLastSavedClassNameRef.current = updated.className;
    lastAutoSaveSettingsRef.current = updated;
    lastCommittedByFormRef.current = updated;
    ++baselineSeqRef.current;
    setFormPayload({ data: updated, generation: nextGen });
    setLastSavedSettings(updated);
    setSettingsRef.current(updated);
  }, []);

  const flushLatestDraft = useCallback(
    (options: { includeClassName: boolean; updateReactState: boolean }) => {
      if (latestIsPersistenceSuspendedRef.current) return;
      // Guard against flushing a previous class's draft after activeClassId already switched
      const currentActiveClassId = getActiveClassIdRef.current?.();
      if (currentActiveClassId && mountedClassIdRef.current !== currentActiveClassId) return;
      const latestForm = latestFormDataRef.current;
      const savedClassName = latestLastSavedClassNameRef.current;

      if (!options.includeClassName) {
        const toSave =
          latestForm.className !== savedClassName
            ? { ...latestForm, className: savedClassName }
            : latestForm;
        if (areSettingsEqual(toSave, lastAutoSaveSettingsRef.current)) return;

        lastAutoSaveSettingsRef.current = toSave;
        lastCommittedByFormRef.current = toSave;
        setSettingsRef.current(toSave);
        if (options.updateReactState && isMountedRef.current) {
          ++baselineSeqRef.current;
          setLastSavedSettings(toSave);
        }
        return;
      }

      const trimmedClassName = (latestForm.className ?? "").trim();
      const isClassNameEmpty = !trimmedClassName;
      const resolvedClassName = isClassNameEmpty ? savedClassName : trimmedClassName;
      const classNameChanged =
        !isClassNameEmpty && trimmedClassName !== (savedClassName ?? "").trim();
      const toSave =
        resolvedClassName !== latestForm.className
          ? { ...latestForm, className: resolvedClassName }
          : latestForm;

      if (areSettingsEqual(toSave, lastAutoSaveSettingsRef.current)) return;

      lastAutoSaveSettingsRef.current = toSave;
      lastCommittedByFormRef.current = toSave;
      latestLastSavedClassNameRef.current = resolvedClassName;
      setSettingsRef.current(toSave);
      if (classNameChanged) {
        classRenameSeqRef.current += 1;
        if (studentsCountRef.current > 0) {
          updateClassNameForAllRef.current(trimmedClassName);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (typeof registerBeforeClassSwitchFlush !== "function") return;
    return registerBeforeClassSwitchFlush(() => {
      dismissRenameToast();
      flushLatestDraft({ includeClassName: true, updateReactState: false });
    });
  }, [dismissRenameToast, flushLatestDraft, registerBeforeClassSwitchFlush]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return () => {
        dismissRenameToast();
        flushLatestDraft({ includeClassName: true, updateReactState: false });
      };
    }

    const handlePageHide = () =>
      flushLatestDraft({ includeClassName: false, updateReactState: true });
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushLatestDraft({ includeClassName: false, updateReactState: true });
      }
    };

    window.addEventListener("pagehide", handlePageHide);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      dismissRenameToast();
      flushLatestDraft({ includeClassName: true, updateReactState: false });
    };
  }, [dismissRenameToast, flushLatestDraft]);

  const hasUnsavedChanges = useMemo(
    () => !areSettingsEqual(formData, lastSavedSettings),
    [formData, lastSavedSettings],
  );

  useEffect(() => {
    setUnsavedChanges("settings-draft", hasUnsavedChanges);
    return () => setUnsavedChanges("settings-draft", false);
  }, [hasUnsavedChanges]);

  useEffect(() => {
    if (debouncedPayload.generation < immediateSaveGenRef.current) return;
    if (areSettingsEqual(debouncedFormData, lastAutoSaveSettingsRef.current)) return;
    const classNameChanged = debouncedFormData.className !== lastSavedSettings.className;
    const isClassNameEmpty = !(debouncedFormData.className ?? "").trim();
    // Defer className commits to blur/Enter/leave so mid-typing edits don't flash or rewrite students
    if (classNameChanged || isClassNameEmpty) {
      const savedFormData = {
        ...debouncedFormData,
        className: lastSavedSettings.className,
      };
      if (areSettingsEqual(savedFormData, lastAutoSaveSettingsRef.current)) return;
      lastCommittedByFormRef.current = savedFormData;
      setSettings(savedFormData);
      lastAutoSaveSettingsRef.current = savedFormData;

      const seq = ++baselineSeqRef.current;
      requestAnimationFrame(() => {
        if (baselineSeqRef.current === seq) {
          setLastSavedSettings(savedFormData);
        }
      });
      return;
    }

    lastCommittedByFormRef.current = debouncedFormData;
    setSettings(debouncedFormData);
    lastAutoSaveSettingsRef.current = debouncedFormData;

    const seq = ++baselineSeqRef.current;
    requestAnimationFrame(() => {
      if (baselineSeqRef.current === seq) {
        setLastSavedSettings(debouncedFormData);
      }
    });
  }, [
    debouncedFormData,
    debouncedPayload.generation,
    lastSavedSettings.className,
    setSettings,
  ]);

  const handleClassNameBlur = useCallback(() => {
    if (isPersistenceSuspended) return;
    const trimmed = (formData.className ?? "").trim();
    const oldName = (lastSavedSettings.className ?? "").trim();

    // 1. If empty, revert to old name and warn
    if (!trimmed) {
      setFormData((prev) => ({ ...prev, className: lastSavedSettings.className }));
      showToast("Class name cannot be empty", "error");
      return;
    }

    // 2. If no actual change from saved state, just normalize whitespace if needed
    if (trimmed === oldName) {
      if (trimmed !== formData.className) {
        setFormData((prev) => ({ ...prev, className: trimmed }));
      }
      return;
    }

    // 3. Commit immediately and auto-sync all students in the active class
    dismissRenameToast();
    const updated = { ...formData, className: trimmed };
    commitSettingsImmediate(updated);
    classRenameSeqRef.current += 1;
    const renameSeq = classRenameSeqRef.current;

    if (studentsCountRef.current > 0) {
      updateClassNameForAll(trimmed);
      const count = studentsCountRef.current;
      const previousClassName = oldName;
      const committedClassId = mountedClassIdRef.current;

      let undone = false;
      const undoAction = previousClassName
        ? {
            label: "Undo",
            onClick: () => {
              if (undone || !isMountedRef.current || latestIsPersistenceSuspendedRef.current) {
                return;
              }
              const currentActive = getActiveClassIdRef.current?.();
              if (currentActive && currentActive !== committedClassId) return;
              if (classRenameSeqRef.current !== renameSeq) return;
              undone = true;
              classRenameSeqRef.current += 1;
              renameToastIdRef.current = undefined;
              const nextSaved = {
                ...lastAutoSaveSettingsRef.current,
                className: previousClassName,
              };
              const nextForm = {
                ...latestFormDataRef.current,
                className: previousClassName,
              };
              formGenerationRef.current += 1;
              const nextGen = formGenerationRef.current;
              immediateSaveGenRef.current = nextGen;
              latestFormDataRef.current = nextForm;
              latestLastSavedClassNameRef.current = previousClassName;
              lastAutoSaveSettingsRef.current = nextSaved;
              lastCommittedByFormRef.current = nextSaved;
              ++baselineSeqRef.current;
              setFormPayload({ data: nextForm, generation: nextGen });
              setLastSavedSettings(nextSaved);
              setSettingsRef.current(nextSaved);
              updateClassNameForAllRef.current(previousClassName);
              showToast(`Restored class name to "${previousClassName}"`, "info");
            },
          }
        : undefined;

      renameToastIdRef.current = showToast(
        `Renamed class to "${trimmed}" for ${count} student${count === 1 ? "" : "s"}`,
        "success",
        undoAction,
      );
    }
  }, [
    commitSettingsImmediate,
    dismissRenameToast,
    formData,
    isPersistenceSuspended,
    lastSavedSettings.className,
    setFormData,
    showToast,
    updateClassNameForAll,
  ]);

  const handleEnrollBiometric = useCallback(async () => {
    setEnrollingBiometric(true);
    const { success, error } = await enrollBiometric();
    setEnrollingBiometric(false);
    if (success) {
      showToast(`${getBiometricName(biometricType)} enabled successfully!`, "success");
      void checkBiometric(true);
    } else {
      showToast(error || "Failed to enable biometric", "error");
    }
  }, [biometricType, checkBiometric, showToast]);

  const handleDisableBiometric = useCallback(() => {
    disableBiometric();
    showToast("Biometric authentication disabled", "info");
    void checkBiometric(true);
  }, [checkBiometric, showToast]);

  const applyLevelChange = useCallback(
    (newLevel: SchoolLevel) => {
      if (latestIsPersistenceSuspendedRef.current) return;
      dismissRenameToast();
      const currentForm = latestFormDataRef.current;
      const previousLevel = currentForm.level || "unknown";
      const defaultSubs = DEFAULT_SUBJECTS[newLevel] || [];
      const defaultClass = CLASS_OPTIONS[newLevel]?.[0] || "";
      const trimmedDefaultClass = defaultClass.trim();
      const nextPrunedMap = pruneSubjectComponentMapForLevel(
        currentForm.subjectComponentMap,
        defaultSubs,
      );

      const updatedSettings: SchoolSettings = {
        ...currentForm,
        level: newLevel,
        defaultSubjects: defaultSubs,
        className: trimmedDefaultClass || currentForm.className,
        subjectComponentMap: nextPrunedMap,
      };

      commitSettingsImmediate(updatedSettings);
      classRenameSeqRef.current += 1;

      if (studentsCountRef.current > 0) {
        const reconcileSettings = {
          examType: currentForm.examType,
          subjectComponentMap: nextPrunedMap,
        };
        if (batchUpdateStudents) {
          batchUpdateStudents(
            (prev) => {
              const reconciled = reconcileStudentsForLevelChange(
                prev,
                defaultSubs,
                reconcileSettings,
              );
              return trimmedDefaultClass
                ? updateStudentsClassName(reconciled, trimmedDefaultClass)
                : reconciled;
            },
            { silent: true },
          );
        } else {
          const reconciled = reconcileStudentsForLevelChange(
            students.map(stripDerivedStudentFields),
            defaultSubs,
            reconcileSettings,
          );
          const updatedStudents = trimmedDefaultClass
            ? updateStudentsClassName(reconciled, trimmedDefaultClass)
            : reconciled;
          updatedStudents.forEach((student) => updateStudent(student, true));
        }
      }

      showToast(`Loaded presets for ${newLevel}`, "info");
      captureEvent("School_Level_Changed", {
        previous_level: previousLevel,
        new_level: newLevel,
        students_count: studentsCountRef.current,
      });
      setShowLevelChangeModal(false);
      setPendingLevel(null);
    },
    [batchUpdateStudents, commitSettingsImmediate, dismissRenameToast, showToast, students, updateStudent],
  );

  const handleLevelChange = useCallback(
    (newLevel: SchoolLevel) => {
      if (newLevel === formData.level) return;
      if (formData.defaultSubjects && formData.defaultSubjects.length > 0) {
        setPendingLevel(newLevel);
        setShowLevelChangeModal(true);
        return;
      }
      applyLevelChange(newLevel);
    },
    [applyLevelChange, formData.defaultSubjects, formData.level],
  );

  const addSubject = useCallback(() => {
    if (newSubject.trim() && !(formData.defaultSubjects || []).includes(newSubject.trim())) {
      const trimmed = newSubject.trim();
      setFormData((prev) => ({
        ...prev,
        defaultSubjects: [...(prev.defaultSubjects || []), trimmed],
      }));
      setNewSubject("");
    }
  }, [formData.defaultSubjects, newSubject, setFormData]);

  const deleteSubjectStats = useMemo(() => {
    if (!subjectToDelete?.name) {
      return { affectedStudentsCount: 0, scoredStudentsCount: 0 };
    }
    let affectedStudentsCount = 0;
    let scoredStudentsCount = 0;

    for (const student of students) {
      const match = student.subjects.find((sub) => sub.name === subjectToDelete.name);
      if (!match) continue;
      affectedStudentsCount += 1;
      const hasScore =
        match.classScore > 0 ||
        match.examScore > 0 ||
        (match.savedDirectClassScore !== undefined && match.savedDirectClassScore > 0) ||
        Boolean(match.classScoreComponents?.some((comp) => comp.score > 0));
      if (hasScore) {
        scoredStudentsCount += 1;
      }
    }

    return { affectedStudentsCount, scoredStudentsCount };
  }, [students, subjectToDelete]);

  const removeSubject = useCallback(
    (index: number) => {
      const subjectName = formData.defaultSubjects?.[index] || "";
      setSubjectToDelete({ index, name: subjectName });
      setDeleteSubjectFromStudents(true);
      setShowDeleteSubjectModal(true);
    },
    [formData.defaultSubjects],
  );

  const confirmDeleteSubject = useCallback(() => {
    if (subjectToDelete === null) return;
    const deletedName = subjectToDelete.name;
    setFormData((prev) => ({
      ...prev,
      defaultSubjects: prev.defaultSubjects?.filter((_, i) => i !== subjectToDelete.index),
      subjectComponentMap: unassignFromSubject(
        prev.subjectComponentMap || {},
        deletedName,
      ),
    }));

    if (deleteSubjectFromStudents && deleteSubjectStats.affectedStudentsCount > 0) {
      if (batchUpdateStudents) {
        batchUpdateStudents(
          (prev) => removeSubjectFromStudents(prev, deletedName).nextStudents,
          { silent: true },
        );
      } else {
        const { nextStudents } = removeSubjectFromStudents(
          students.map(stripDerivedStudentFields),
          deletedName,
        );
        nextStudents.forEach((student) => updateStudent(student, true));
      }
    }

    showToast(`Deleted ${deletedName}`, "info");
    setShowDeleteSubjectModal(false);
    setSubjectToDelete(null);
  }, [
    batchUpdateStudents,
    deleteSubjectFromStudents,
    deleteSubjectStats.affectedStudentsCount,
    setFormData,
    showToast,
    students,
    subjectToDelete,
    updateStudent,
  ]);

  const flushPendingSave = useCallback((): SchoolSettings => {
    if (latestIsPersistenceSuspendedRef.current) return latestFormDataRef.current;
    const currentActiveClassId = getActiveClassIdRef.current?.();
    if (currentActiveClassId && mountedClassIdRef.current !== currentActiveClassId) {
      return latestFormDataRef.current;
    }
    const latestForm = latestFormDataRef.current;
    const savedClassName = latestLastSavedClassNameRef.current;
    const trimmedClassName = (latestForm.className ?? "").trim();
    const isClassNameEmpty = !trimmedClassName;
    const resolvedClassName = isClassNameEmpty ? savedClassName : trimmedClassName;
    const classNameChanged = !isClassNameEmpty && trimmedClassName !== (savedClassName ?? "").trim();
    const toSave =
      resolvedClassName !== latestForm.className
        ? { ...latestForm, className: resolvedClassName }
        : latestForm;

    if (areSettingsEqual(toSave, lastAutoSaveSettingsRef.current)) {
      if (resolvedClassName !== latestForm.className && isMountedRef.current) {
        latestFormDataRef.current = toSave;
        setFormData((prev) => ({ ...prev, className: resolvedClassName }));
      }
      return toSave;
    }

    commitSettingsImmediate(toSave);
    if (classNameChanged) {
      dismissRenameToast();
      classRenameSeqRef.current += 1;
      if (studentsCountRef.current > 0) {
        updateClassNameForAllRef.current(trimmedClassName);
      }
    }
    return toSave;
  }, [commitSettingsImmediate, dismissRenameToast, setFormData]);

  const syncCommittedSettings = useCallback(
    (nextSettings: SchoolSettings) => {
      dismissRenameToast();
      formGenerationRef.current += 1;
      const nextGen = formGenerationRef.current;
      immediateSaveGenRef.current = nextGen;
      latestFormDataRef.current = nextSettings;
      latestLastSavedClassNameRef.current = nextSettings.className;
      lastAutoSaveSettingsRef.current = nextSettings;
      lastCommittedByFormRef.current = nextSettings;
      ++baselineSeqRef.current;
      setFormPayload({ data: nextSettings, generation: nextGen });
      setLastSavedSettings(nextSettings);
    },
    [dismissRenameToast],
  );

  // Reconcile external/cross-tab/backup settings updates into the local Settings draft
  useEffect(() => {
    if (
      !Object.is(settings, lastCommittedByFormRef.current) &&
      !areSettingsEqual(settings, lastCommittedByFormRef.current)
    ) {
      syncCommittedSettings(settings);
    }
  }, [settings, syncCommittedSettings]);

  const contextValue = useMemo<SettingsFormContextType>(
    () => ({
      formData,
      setFormData,
      lastSavedSettings,
      hasUnsavedChanges,
      isSaving,
      lastSaved,
      isPersistenceSuspended,
      studentsCount: students.length,
      committedSchoolName: settings.schoolName,
      newSubject,
      setNewSubject,
      addSubject,
      removeSubject,
      confirmDeleteSubject,
      handleClassNameBlur,
      flushPendingSave,
      syncCommittedSettings,
      handleLevelChange,
      applyLevelChange,
      biometricAvailable,
      biometricType,
      enrollingBiometric,
      checkBiometric,
      handleEnrollBiometric,
      handleDisableBiometric,
      setShowPinSetup,
      setShowPinRecovery,
      setShowDisablePinModal,
      setShowClearStudentsModal,
      setShowFactoryResetModal,
      setShowFullAppResetModal,
    }),
    [
      addSubject,
      applyLevelChange,
      biometricAvailable,
      biometricType,
      checkBiometric,
      confirmDeleteSubject,
      enrollingBiometric,
      flushPendingSave,
      formData,
      handleClassNameBlur,
      handleDisableBiometric,
      handleEnrollBiometric,
      handleLevelChange,
      hasUnsavedChanges,
      isPersistenceSuspended,
      isSaving,
      lastSaved,
      lastSavedSettings,
      newSubject,
      removeSubject,
      setFormData,
      settings.schoolName,
      students.length,
      syncCommittedSettings,
    ],
  );

  return (
    <SettingsFormContext.Provider value={contextValue}>
      {children}

      {/* SHARED SETTINGS MODALS */}
      <ConfirmModal
        isOpen={showClearStudentsModal}
        title="Remove All Students?"
        message={`This will permanently remove all ${students.length} student${students.length === 1 ? "" : "s"}, their scores, and student photos while keeping your school settings, subjects, SBA tasks, and report style intact. Save a .repota backup first if you may need this class later.`}
        confirmText="Yes, Remove All Students"
        isDangerous={true}
        onClose={() => setShowClearStudentsModal(false)}
        onConfirm={() => {
          if (isPersistenceSuspended) return;
          clearAllStudents();
          setShowClearStudentsModal(false);
        }}
      />

      <ConfirmModal
        isOpen={showFactoryResetModal}
        title="Restore Default Settings?"
        message="This will restore default school details, subjects, and report style. Your students and saved scores will remain untouched."
        confirmText="Yes, Restore Defaults"
        isDangerous={true}
        onClose={() => setShowFactoryResetModal(false)}
        onConfirm={() => {
          if (isPersistenceSuspended) return;
          restoreDefaults();
          syncCommittedSettings(DEFAULT_FACTORY_SETTINGS);
          setShowFactoryResetModal(false);
        }}
      />

      <ConfirmModal
        isOpen={showFullAppResetModal}
        title="Reset Entire App?"
        message="This permanently wipes all students, school settings, logo, signatures, SBA tasks, PIN/biometric locks, and device preferences back to a first-visit state. Save a .repota backup first — this cannot be undone."
        confirmText={isResettingApp ? "Resetting..." : "Yes, Wipe Everything"}
        confirmKeyword="RESET"
        isDangerous={true}
        isLoading={isResettingApp}
        keepOpenOnConfirm={true}
        onClose={() => {
          if (!isResettingApp) {
            setShowFullAppResetModal(false);
          }
        }}
        onConfirm={async () => {
          if (isPersistenceSuspended || isResettingApp) return;
          setIsResettingApp(true);
          try {
            const ok = await resetAllAppData();
            if (ok) {
              syncCommittedSettings(DEFAULT_FACTORY_SETTINGS);
              setShowFullAppResetModal(false);
              showToast("App reset to a fresh start.", "info");
              try {
                window.location.assign("/");
              } catch {
                // ignore navigation errors in test environments
              }
            }
          } finally {
            setIsResettingApp(false);
          }
        }}
      />

      {showPinSetup && (
        <Suspense fallback={null}>
          <PinSetup
            onComplete={() => setShowPinSetup(false)}
            onCancel={() => setShowPinSetup(false)}
          />
        </Suspense>
      )}

      {showPinRecovery && (
        <Suspense fallback={null}>
          <PinRecovery
            onComplete={() => setShowPinRecovery(false)}
            onCancel={() => setShowPinRecovery(false)}
          />
        </Suspense>
      )}

      <ConfirmModal
        isOpen={showDisablePinModal}
        title="Disable PIN Lock?"
        message="This will remove PIN protection from the app. Anyone with access to your device will be able to view student data."
        confirmText="Yes, Disable PIN"
        isDangerous={true}
        onClose={() => setShowDisablePinModal(false)}
        onConfirm={() => {
          disablePinLock();
          setShowDisablePinModal(false);
          showToast("PIN lock has been disabled", "success");
        }}
      />

      <ConfirmModal
        isOpen={showDeleteSubjectModal}
        title="Delete Subject?"
        message={`Are you sure you want to remove "${subjectToDelete?.name}" from this class's default subjects?`}
        confirmText="Yes, Delete Subject"
        isDangerous={true}
        onClose={() => {
          setShowDeleteSubjectModal(false);
          setSubjectToDelete(null);
        }}
        onConfirm={confirmDeleteSubject}
      >
        {deleteSubjectStats.affectedStudentsCount > 0 && (
          <div className="space-y-2 rounded-xl border border-border bg-subtle/60 p-3">
            <label className="text-main flex cursor-pointer items-start gap-2.5 text-xs font-semibold">
              <input
                type="checkbox"
                checked={deleteSubjectFromStudents}
                onChange={(e) => setDeleteSubjectFromStudents(e.target.checked)}
                className="accent-primary mt-0.5 h-4 w-4 shrink-0 rounded"
              />
              <span>
                Also remove from all {deleteSubjectStats.affectedStudentsCount} existing student
                {deleteSubjectStats.affectedStudentsCount === 1 ? "" : "s"}
              </span>
            </label>
            {deleteSubjectFromStudents && deleteSubjectStats.scoredStudentsCount > 0 && (
              <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                {deleteSubjectStats.scoredStudentsCount} student
                {deleteSubjectStats.scoredStudentsCount === 1 ? " already has" : "s already have"}{" "}
                scores entered in this subject.
              </p>
            )}
          </div>
        )}
      </ConfirmModal>

      <ConfirmModal
        isOpen={showLevelChangeModal}
        title="Change School Level?"
        message={(() => {
          const targetClass = pendingLevel ? CLASS_OPTIONS[pendingLevel]?.[0]?.trim() : "";
          const classClause = targetClass ? ` sets the class name to "${targetClass}",` : "";
          return students.length > 0
            ? `Changing from ${formData.level} to ${pendingLevel}${classClause} resets default subjects, and updates all ${students.length} existing student${students.length === 1 ? "" : "s"} (shared subjects keep their scores; old-level subjects are removed). This cannot be undone.`
            : `Changing from ${formData.level} to ${pendingLevel}${classClause} will reset all subjects and default configurations. This cannot be undone.`;
        })()}
        confirmText="Yes, Change Level"
        isDangerous={true}
        onClose={() => {
          setShowLevelChangeModal(false);
          setPendingLevel(null);
        }}
        onConfirm={() => pendingLevel && applyLevelChange(pendingLevel)}
      />
    </SettingsFormContext.Provider>
  );
}
