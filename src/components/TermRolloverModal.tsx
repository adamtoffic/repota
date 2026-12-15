import { useContext, useEffect, useId, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Download,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { SettingsFormContext } from "../context/SettingsFormContextDefinition";
import {
  useOptionalSchoolLifecycle,
  useOptionalSchoolWorkspace,
  useSchoolActions,
  useSchoolSettings,
  useSchoolStudents,
} from "../hooks/useSchoolData";
import { useToast } from "../hooks/useToast";
import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";
import type { AcademicPeriod, SchoolSettings } from "../types";
import { captureEvent } from "../utils/analytics";
import {
  WORKSPACE_MEDIA_RAM_WARNING_BYTES,
  estimateWorkspaceMediaBytes,
  loadFromStorageResult,
  loadFromStorageWithoutMediaResult,
  loadWorkspaceSnapshotsForExport,
} from "../utils/idbStorage";
import {
  getSnapshotStorageAdvisory,
  type SnapshotStorageAdvisory,
} from "../utils/storageMonitor";
import { stripDerivedStudentFields } from "../utils/studentSanitizer";
import {
  getMultiClassRolloverEligibility,
  getNextTermTransition,
  getPeriodSystem,
  incrementAcademicYear,
  partitionStudentsForPromotion,
  suggestPromotedClassName,
  validateRolloverAcademicYear,
  validateRolloverTransition,
  type RolloverMode,
  type TermRolloverResult,
} from "../utils/termRollover";
import {
  buildDefaultSnapshotLabel,
  isDemoOnlyDataset,
  loadTermSnapshotIndex,
} from "../utils/termSnapshots";
import {
  assembleWorkspaceExportData,
  buildEncryptedBackupArtifact,
  buildEncryptedWorkspaceBackupArtifact,
  deliverEncryptedBackupBlob,
} from "./backup/backupOperations";
import { Button } from "./ui/Button";
import { Input } from "./ui/Input";
import { Modal } from "./ui/Modal";
import { Select } from "./ui/Select";

interface TermRolloverModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function TermRolloverModal({ isOpen, onClose }: TermRolloverModalProps) {
  const lifecycle = useOptionalSchoolLifecycle();
  if (!isOpen || (lifecycle && !lifecycle.isDataLoaded)) return null;
  return <TermRolloverModalContent onClose={onClose} />;
}

function TermRolloverModalContent({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const students = useSchoolStudents();
  const settings = useSchoolSettings();
  const workspace = useOptionalSchoolWorkspace();
  const lifecycle = useOptionalSchoolLifecycle();
  const { flushPendingWrites, rolloverTerms, undoTermRollover } = useSchoolActions();
  const settingsFormCtx = useContext(SettingsFormContext);
  const { showToast } = useToast();

  const effectiveSettings = (settingsFormCtx?.formData ?? settings) as SchoolSettings;
  const activeClassId = workspace?.activeClassId ?? DEFAULT_CLASS_ID;
  const activeClassName =
    effectiveSettings.className?.trim() || workspace?.activeClassMeta?.name || "Class";
  const classes = useMemo(
    () => workspace?.workspaceIndex.classes ?? [],
    [workspace?.workspaceIndex.classes],
  );

  const isDemoOnly = useMemo(
    () => isDemoOnlyDataset(students, workspace?.activeClassMeta?.isDemo),
    [students, workspace?.activeClassMeta?.isDemo],
  );
  const isStorageLocked = Boolean(
    lifecycle?.isPersistenceSuspended || lifecycle?.loadError || lifecycle?.isRollbackIncomplete,
  );
  const canRollover = !isDemoOnly && students.length > 0 && !isStorageLocked;

  const initialTransition = useMemo(
    () => getNextTermTransition(effectiveSettings.term, effectiveSettings.academicYear),
    [effectiveSettings.academicYear, effectiveSettings.term],
  );
  const initialPromotionSuggestion = useMemo(
    () => suggestPromotedClassName(activeClassName, effectiveSettings.level),
    [activeClassName, effectiveSettings.level],
  );
  const defaultMode: RolloverMode = initialTransition.isEndOfYear ? "promote_class" : "next_term";

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [snapshotLabel, setSnapshotLabel] = useState(() =>
    buildDefaultSnapshotLabel(effectiveSettings),
  );
  const [existingSnapshotCount, setExistingSnapshotCount] = useState(0);
  const [advisory, setAdvisory] = useState<SnapshotStorageAdvisory | null>(null);
  const [isDownloadingBackup, setIsDownloadingBackup] = useState(false);
  const [classBackupDownloaded, setClassBackupDownloaded] = useState(false);
  const [workspaceBackupDownloaded, setWorkspaceBackupDownloaded] = useState(false);

  const [mode, setMode] = useState<RolloverMode>(defaultMode);
  const [targetTerm, setTargetTerm] = useState<AcademicPeriod>(() =>
    defaultMode === "promote_class"
      ? getPeriodSystem(effectiveSettings.term) === "semester"
        ? "First Semester"
        : "First Term"
      : initialTransition.nextTerm,
  );
  const [targetAcademicYear, setTargetAcademicYear] = useState(() =>
    defaultMode === "promote_class"
      ? incrementAcademicYear(effectiveSettings.academicYear)
      : initialTransition.nextAcademicYear,
  );
  const [targetClassName, setTargetClassName] = useState(() =>
    defaultMode === "promote_class"
      ? initialPromotionSuggestion.isTerminalYear
        ? ""
        : initialPromotionSuggestion.suggestedName || activeClassName
      : activeClassName,
  );
  const [nextTermStarts, setNextTermStarts] = useState("");
  const [selectedSiblingIds, setSelectedSiblingIds] = useState<string[]>([]);
  const [excludeRepeated, setExcludeRepeated] = useState(true);
  const [excludeWithdrawn, setExcludeWithdrawn] = useState(true);
  const [carryForwardFeeArrears, setCarryForwardFeeArrears] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUndoing, setIsUndoing] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [completedResult, setCompletedResult] = useState<TermRolloverResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadTermSnapshotIndex()
      .then((index) => {
        if (!cancelled) {
          setExistingSnapshotCount(index.snapshots.length);
        }
      })
      .catch(() => {
        // ignore advisory read error
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isSameYearMultiClassWindow =
    mode === "next_term" &&
    (effectiveSettings.term === "First Term" ||
      effectiveSettings.term === "Second Term" ||
      effectiveSettings.term === "First Semester") &&
    targetAcademicYear.trim() === effectiveSettings.academicYear.trim() &&
    targetTerm !== effectiveSettings.term &&
    classes.length > 1;

  const siblingEligibility = useMemo(() => {
    if (!isSameYearMultiClassWindow) return [];
    return getMultiClassRolloverEligibility(
      classes,
      activeClassId,
      effectiveSettings.term,
      effectiveSettings.academicYear,
      targetTerm,
      effectiveSettings.examType ?? "TERMLY",
    );
  }, [
    activeClassId,
    classes,
    effectiveSettings.academicYear,
    effectiveSettings.examType,
    effectiveSettings.term,
    isSameYearMultiClassWindow,
    targetTerm,
  ]);

  const eligibleSiblingIds = useMemo(
    () =>
      new Set(
        siblingEligibility.filter((item) => item.eligible).map((item) => item.classMeta.id),
      ),
    [siblingEligibility],
  );

  const effectiveTargetClassIds = useMemo(() => {
    if (mode !== "next_term" || !isSameYearMultiClassWindow) {
      return [activeClassId];
    }
    const validSiblings = selectedSiblingIds.filter((id) => eligibleSiblingIds.has(id));
    return [activeClassId, ...validSiblings];
  }, [activeClassId, eligibleSiblingIds, isSameYearMultiClassWindow, mode, selectedSiblingIds]);

  useEffect(() => {
    let cancelled = false;
    void getSnapshotStorageAdvisory(
      existingSnapshotCount + effectiveTargetClassIds.length,
    ).then((next) => {
      if (!cancelled) setAdvisory(next);
    });
    return () => {
      cancelled = true;
    };
  }, [effectiveTargetClassIds.length, existingSnapshotCount]);

  const promotionPartition = useMemo(
    () =>
      partitionStudentsForPromotion(students, {
        excludeRepeated,
        excludeWithdrawn,
      }),
    [excludeRepeated, excludeWithdrawn, students],
  );

  const activeArrearsSummary = useMemo(() => {
    if (effectiveSettings.schoolType !== "PRIVATE") {
      return { count: 0, total: 0 };
    }
    const keptStudents =
      mode === "promote_class" ? promotionPartition.kept : students;
    let count = 0;
    let total = 0;
    for (const student of keptStudents) {
      if (
        typeof student.feeArrears === "number" &&
        Number.isFinite(student.feeArrears) &&
        student.feeArrears > 0
      ) {
        count += 1;
        total += student.feeArrears;
      }
    }
    return { count, total };
  }, [effectiveSettings.schoolType, mode, promotionPartition.kept, students]);

  const activeLevelGroup = useMemo(
    () =>
      workspace?.workspaceIndex.levelGroups.find((group) =>
        group.classIds.includes(activeClassId),
      ) ?? null,
    [activeClassId, workspace?.workspaceIndex.levelGroups],
  );

  const yearError = validateRolloverAcademicYear(targetAcademicYear);
  const trimmedNextClassName = targetClassName.trim();
  const classNameError =
    mode === "promote_class"
      ? !trimmedNextClassName
        ? "Enter the next class name before continuing."
        : trimmedNextClassName.length > 50
          ? "Class name must be 50 characters or fewer."
          : null
      : null;

  const transitionError = validateRolloverTransition({
    mode,
    currentTerm: effectiveSettings.term,
    currentAcademicYear: effectiveSettings.academicYear,
    currentClassName: activeClassName,
    targetTerm,
    targetAcademicYear,
    targetClassName,
  });

  const isStep2Valid = !yearError && !classNameError && !transitionError;

  const handleModeChange = (nextMode: RolloverMode) => {
    setMode(nextMode);
    setSubmitError(null);
    if (nextMode === "next_term") {
      setTargetTerm(initialTransition.nextTerm);
      setTargetAcademicYear(initialTransition.nextAcademicYear);
      setTargetClassName(activeClassName);
    } else {
      setSelectedSiblingIds([]);
      setTargetTerm(
        getPeriodSystem(effectiveSettings.term) === "semester" ? "First Semester" : "First Term",
      );
      setTargetAcademicYear(incrementAcademicYear(effectiveSettings.academicYear));
      setTargetClassName(
        initialPromotionSuggestion.isTerminalYear
          ? ""
          : initialPromotionSuggestion.suggestedName || activeClassName,
      );
    }
  };

  const handleDownloadOptionalBackup = async (scope: "class" | "workspace") => {
    if (isDownloadingBackup || !canRollover) return;
    setIsDownloadingBackup(true);
    try {
      const flushedSettings = settingsFormCtx?.flushPendingSave();
      const liveSettings = (flushedSettings ?? effectiveSettings) as SchoolSettings;
      const flushedOk = flushPendingWrites ? await flushPendingWrites() : true;
      const cleanStudents = students.map(stripDerivedStudentFields);

      if (scope === "workspace" && workspace) {
        const mediaEstimate = await estimateWorkspaceMediaBytes();
        const includePhotos = mediaEstimate.totalMediaBytes < WORKSPACE_MEDIA_RAM_WARNING_BYTES;
        const [assembled, snapshots] = await Promise.all([
          assembleWorkspaceExportData({
            workspaceIndex: workspace.workspaceIndex,
            activeClassId,
            flushed: flushedOk,
            liveStudents: cleanStudents,
            liveSettings: liveSettings as unknown as Record<string, unknown>,
            fallbackSchoolName: liveSettings.schoolName || "School",
            includeStudentPhotos: includePhotos,
            loadFromStorageResult,
            loadFromStorageWithoutMediaResult,
          }),
          loadWorkspaceSnapshotsForExport(),
        ]);
        const artifact = await buildEncryptedWorkspaceBackupArtifact({
          workspaceIndex: assembled.workspaceIndex,
          classes: assembled.classes,
          includeStudentPhotos: includePhotos,
          snapshots,
          usePassword: false,
          password: "",
          passwordHint: "",
        });
        const outcome = await deliverEncryptedBackupBlob(artifact);
        if (outcome !== "canceled") {
          setWorkspaceBackupDownloaded(true);
          showToast("Workspace .repota backup saved!", "success");
        }
      } else {
        const artifact = await buildEncryptedBackupArtifact({
          parsedStudents: cleanStudents,
          parsedSettings: liveSettings as unknown as Record<string, unknown>,
          usePassword: false,
          password: "",
          passwordHint: "",
          sourceClassId: activeClassId,
        });
        const outcome = await deliverEncryptedBackupBlob(artifact);
        if (outcome !== "canceled") {
          setClassBackupDownloaded(true);
          showToast("Class .repota backup saved!", "success");
        }
      }
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Could not create .repota backup.",
        "error",
      );
    } finally {
      setIsDownloadingBackup(false);
    }
  };

  const handleExecuteRollover = async () => {
    if (!rolloverTerms || isSubmitting || !canRollover || !isStep2Valid) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      settingsFormCtx?.flushPendingSave();
      const result = await rolloverTerms({
        mode,
        targetClassIds: effectiveTargetClassIds,
        targetTerm,
        targetAcademicYear: targetAcademicYear.trim(),
        ...(mode === "promote_class" ? { targetClassName: trimmedNextClassName } : {}),
        nextTermStarts: nextTermStarts.trim(),
        activeSnapshotLabel: snapshotLabel.trim() || buildDefaultSnapshotLabel(effectiveSettings),
        excludeRepeated,
        excludeWithdrawn,
        carryForwardFeeArrears,
      });

      if (!result.ok) {
        setSubmitError(result.error || "Could not complete term rollover.");
        return;
      }

      captureEvent("Class_Tool_Used", {
        tool: "term_rollover",
        rollover_mode: mode,
        classes_count: result.rolledOverClasses.length,
        students_count: result.totalStudentsKept,
        excluded_students_count: result.totalStudentsExcluded,
        school_level: effectiveSettings.level || "unknown",
        school_type: effectiveSettings.schoolType || "unknown",
        ...(effectiveSettings.schoolType === "PRIVATE"
          ? { carried_forward_arrears: carryForwardFeeArrears }
          : {}),
        downloaded_backup: classBackupDownloaded || workspaceBackupDownloaded,
      });

      showToast(
        result.rolledOverClasses.length > 1
          ? `Rolled over ${result.rolledOverClasses.length} classes to ${targetTerm} (${targetAcademicYear.trim()})!`
          : `Rolled over to ${targetTerm} (${targetAcademicYear.trim()})!`,
        "success",
      );
      setCompletedResult(result);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUndoRollover = async () => {
    if (!completedResult?.undoSnapshot || !undoTermRollover || isUndoing) return;
    setIsUndoing(true);
    try {
      const ok = await undoTermRollover(completedResult.undoSnapshot);
      if (ok) {
        onClose();
      }
    } finally {
      setIsUndoing(false);
    }
  };

  const toggleSiblingClass = (classId: string) => {
    setSelectedSiblingIds((prev) =>
      prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId],
    );
  };

  const selectAllEligibleSiblings = () => {
    setSelectedSiblingIds(Array.from(eligibleSiblingIds));
  };

  return (
    <Modal
      isOpen={true}
      onClose={isSubmitting || isUndoing ? () => {} : onClose}
      closeOnBackdrop={false}
      closeOnEscape={!isSubmitting && !isUndoing}
      ariaLabelledBy={titleId}
      className="max-w-2xl"
    >
      <div className="flex max-h-[90dvh] flex-col overflow-hidden">
        {/* Header */}
        <div className="border-border-subtle flex shrink-0 items-center justify-between border-b p-4 sm:px-5">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-main flex items-center gap-2 text-lg font-bold"
              data-record="true"
            >
              <CalendarClock className="text-primary-text h-5 w-5 shrink-0" />
              <span>End-of-Term Rollover Wizard</span>
            </h2>
            <p className="text-muted mt-0.5 text-xs" data-record="true">
              Archive current term, advance safely, and keep student IDs &amp; photos intact.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting || isUndoing}
            aria-label="Close modal"
            className="text-muted hover:bg-subtle hover:text-main rounded-lg p-2 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Render completion/undo view before !canRollover so 0-student promotions can still undo */}
        {completedResult ? (
          /* Completion / Undo View */
          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 dark:border-emerald-800/70 dark:bg-emerald-950/40">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h3
                    className="text-sm font-bold text-emerald-950 dark:text-emerald-200"
                    data-record="true"
                  >
                    Rollover Complete
                  </h3>
                  <p className="mt-1 text-xs text-emerald-900 dark:text-emerald-300">
                    Archived{" "}
                    <strong>
                      {completedResult.savedSnapshotIds.length} Term History snapshot
                      {completedResult.savedSnapshotIds.length === 1 ? "" : "s"}
                    </strong>{" "}
                    and prepared{" "}
                    <strong>
                      {completedResult.totalStudentsKept} student
                      {completedResult.totalStudentsKept === 1 ? "" : "s"}
                    </strong>{" "}
                    for the new term
                    {completedResult.totalStudentsExcluded > 0
                      ? ` (${completedResult.totalStudentsExcluded} repeated/withdrawn excluded)`
                      : ""}
                    .
                  </p>
                </div>
              </div>
            </div>

            <div className="border-border divide-border-subtle divide-y rounded-xl border">
              {completedResult.rolledOverClasses.map((item) => (
                <div
                  key={item.classId}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="text-main font-bold">
                      {item.previousName === item.nextName
                        ? item.nextName
                        : `${item.previousName} → ${item.nextName}`}
                    </p>
                    <p className="text-muted">
                      {item.previousTerm} ({item.previousAcademicYear}) → {item.nextTerm} (
                      {item.nextAcademicYear})
                    </p>
                  </div>
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                    {item.studentsKept} kept
                  </span>
                </div>
              ))}
            </div>

            <div className="border-border bg-subtle/60 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5">
              <div className="min-w-0">
                <p className="text-main text-xs font-bold" data-record="true">
                  Need to revert this rollover?
                </p>
                <p className="text-muted text-[11px]" data-record="true">
                  Restores all scores, statuses, class settings, and removes the rollover snapshot.
                </p>
              </div>
              {completedResult.undoSnapshot && undoTermRollover && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={isUndoing}
                  onClick={() => void handleUndoRollover()}
                  data-record="true"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Undo Rollover</span>
                </Button>
              )}
            </div>

            <div className="flex justify-end pt-1">
              <Button type="button" variant="primary" onClick={onClose} data-record="true">
                Done
              </Button>
            </div>
          </div>
        ) : !canRollover ? (
          <div className="space-y-4 overflow-y-auto p-5">
            {isStorageLocked ? (
              <div className="rounded-xl border border-red-200 bg-red-50/80 p-4 dark:border-red-800/70 dark:bg-red-950/40">
                <p className="flex items-center gap-2 text-sm font-bold text-red-900 dark:text-red-200">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span data-record="true">Storage Recovery Active</span>
                </p>
                <p className="mt-1 text-xs text-red-800 dark:text-red-300" data-record="true">
                  Term rollover is paused while storage persistence is suspended or incomplete.
                  Resolve storage recovery before rolling over.
                </p>
              </div>
            ) : isDemoOnly ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 dark:border-amber-800/70 dark:bg-amber-950/40">
                <p className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
                  <Sparkles className="h-4 w-4 shrink-0" />
                  <span data-record="true">Demo-Only Class Blocked from Rollover</span>
                </p>
                <p className="mt-1 text-xs text-amber-800 dark:text-amber-300" data-record="true">
                  Demo sample classes cannot be rolled over into Term History. Clear demo data or
                  add real students first before running End-of-Term Rollover.
                </p>
              </div>
            ) : (
              <div className="border-border bg-subtle rounded-xl border p-4">
                <p className="flex items-center gap-2 text-sm font-bold text-main">
                  <Users className="text-primary-text h-4 w-4 shrink-0" />
                  <span data-record="true">No Students in This Class Yet</span>
                </p>
                <p className="text-muted mt-1 text-xs" data-record="true">
                  Add or import students before rolling over a term. If you just want to change the
                  term or academic year on an empty class, update it in Academic Settings.
                </p>
              </div>
            )}

            <div className="flex justify-end">
              <Button type="button" variant="secondary" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        ) : (
          /* 3-Step Wizard */
          <>
            {/* Stepper */}
            <div className="border-border-subtle bg-subtle/40 shrink-0 border-b px-4 py-2.5 sm:px-5">
              <ol className="grid grid-cols-3 gap-2 text-xs font-bold" data-record="true">
                {[
                  { id: 1 as const, label: "1. Archive" },
                  { id: 2 as const, label: "2. Advance" },
                  { id: 3 as const, label: "3. Reset" },
                ].map((item) => {
                  const isActive = step === item.id;
                  const isDone = step > item.id;
                  return (
                    <li
                      key={item.id}
                      aria-current={isActive ? "step" : undefined}
                      className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-center transition-colors ${
                        isActive
                          ? "bg-primary text-white shadow-2xs"
                          : isDone
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : "bg-surface text-muted border-border border"
                      }`}
                    >
                      {isDone && <Check className="h-3.5 w-3.5 shrink-0" />}
                      <span className="truncate">{item.label}</span>
                    </li>
                  );
                })}
              </ol>
            </div>

            {/* Step Body */}
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {step === 1 && (
                <>
                  <div className="border-border bg-subtle/60 rounded-xl border p-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p
                          className="text-muted text-[11px] font-bold tracking-wider uppercase"
                          data-record="true"
                        >
                          Current Class to Archive
                        </p>
                        <p className="text-main mt-0.5 truncate text-sm font-bold">
                          {activeClassName}
                        </p>
                        <p className="text-muted text-xs">
                          {effectiveSettings.term} &bull; {effectiveSettings.academicYear} &bull;{" "}
                          {students.length} student{students.length === 1 ? "" : "s"}
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-blue-100 px-2.5 py-1 text-[11px] font-bold text-blue-800 dark:bg-blue-950/70 dark:text-blue-300">
                        <Archive className="h-3 w-3" />
                        <span data-record="true">Auto-Snapshot</span>
                      </span>
                    </div>
                  </div>

                  <Input
                    label="Term History Snapshot Label"
                    value={snapshotLabel}
                    onChange={(e) => setSnapshotLabel(e.target.value)}
                    maxLength={120}
                    placeholder={buildDefaultSnapshotLabel(effectiveSettings)}
                    helperText="Saved automatically to Term History (photo-free) so you can compare performance across terms."
                  />

                  {advisory?.message && (
                    <div
                      role="status"
                      className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                        advisory.level === "critical"
                          ? "border-red-200 bg-red-50/80 text-red-900 dark:border-red-800/70 dark:bg-red-950/40 dark:text-red-200"
                          : "border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
                      }`}
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{advisory.message}</span>
                    </div>
                  )}

                  <div className="border-border bg-surface flex flex-col justify-between gap-3 rounded-xl border p-3.5 sm:flex-row sm:items-center">
                    <div className="min-w-0">
                      <p className="text-main text-xs font-bold" data-record="true">
                        Optional: Save a Class .repota Backup First
                      </p>
                      <p className="text-muted text-[11px]" data-record="true">
                        {classBackupDownloaded
                          ? "Encrypted class backup downloaded ✓"
                          : "Recommended if you want an external archive of this class with full student photos."}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      isLoading={isDownloadingBackup}
                      onClick={() => void handleDownloadOptionalBackup("class")}
                      data-record="true"
                    >
                      {classBackupDownloaded ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Download className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      )}
                      <span>
                        {classBackupDownloaded ? "Class Backup Saved" : "Download Class .repota"}
                      </span>
                    </Button>
                  </div>
                </>
              )}

              {step === 2 && (
                <>
                  {/* Rollover Mode Selector */}
                  <div>
                    <span
                      className="text-muted mb-2 block text-xs font-bold tracking-wider uppercase"
                      data-record="true"
                    >
                      Rollover Mode
                    </span>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        aria-pressed={mode === "next_term"}
                        onClick={() => handleModeChange("next_term")}
                        className={`rounded-xl border-2 p-3 text-left transition-all ${
                          mode === "next_term"
                            ? "border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40"
                            : "border-border bg-surface hover:bg-subtle"
                        }`}
                        data-record="true"
                      >
                        <p className="text-main text-sm font-bold">Next Term (Same Class)</p>
                        <p className="text-muted mt-0.5 text-xs">
                          Advance term within the same class and keep all students.
                        </p>
                      </button>

                      <button
                        type="button"
                        aria-pressed={mode === "promote_class"}
                        onClick={() => handleModeChange("promote_class")}
                        className={`rounded-xl border-2 p-3 text-left transition-all ${
                          mode === "promote_class"
                            ? "border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40"
                            : "border-border bg-surface hover:bg-subtle"
                        }`}
                        data-record="true"
                      >
                        <p className="text-main text-sm font-bold">Promote Class (New Year)</p>
                        <p className="text-muted mt-0.5 text-xs">
                          Move to the next class &amp; academic year, filtering repeaters if needed.
                        </p>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <Select
                      label="Target Term / Semester"
                      value={targetTerm}
                      onChange={(e) => setTargetTerm(e.target.value as AcademicPeriod)}
                      className="font-semibold"
                    >
                      <optgroup label="Termly System">
                        <option value="First Term">First Term</option>
                        <option value="Second Term">Second Term</option>
                        <option value="Third Term">Third Term</option>
                      </optgroup>
                      <optgroup label="Semester System">
                        <option value="First Semester">First Semester</option>
                        <option value="Second Semester">Second Semester</option>
                      </optgroup>
                    </Select>

                    <Input
                      label="Target Academic Year"
                      value={targetAcademicYear}
                      onChange={(e) => setTargetAcademicYear(e.target.value)}
                      placeholder="e.g. 2026/2027"
                      error={yearError ?? undefined}
                      className="font-semibold"
                    />
                  </div>

                  {transitionError && !yearError && !classNameError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs font-medium text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{transitionError}</span>
                    </div>
                  )}

                  {mode === "promote_class" && (
                    <div className="space-y-3">
                      <Input
                        label="Next Class Name"
                        value={targetClassName}
                        onChange={(e) => setTargetClassName(e.target.value)}
                        placeholder="e.g. JHS 2A"
                        maxLength={50}
                        error={classNameError ?? undefined}
                        className="font-bold"
                      />

                      {initialPromotionSuggestion.isTerminalYear &&
                        initialPromotionSuggestion.terminalNote && (
                          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>{initialPromotionSuggestion.terminalNote}</span>
                          </div>
                        )}

                      {activeLevelGroup &&
                        trimmedNextClassName &&
                        trimmedNextClassName !== activeClassName && (
                          <p className="text-muted text-xs">
                            This class belongs to a Level Group. You can rename or adjust group
                            membership in <strong>Level Groups</strong> after promoting.
                          </p>
                        )}
                    </div>
                  )}

                  <Input
                    label="Next Term Begins (Optional)"
                    type="date"
                    value={nextTermStarts}
                    onChange={(e) => setNextTermStarts(e.target.value)}
                    helperText={
                      effectiveSettings.nextTermStarts
                        ? `Previous resumption date (${effectiveSettings.nextTermStarts}) will be cleared unless you set a new one.`
                        : "Leave blank if next term resumption date is not announced yet."
                    }
                  />

                  {/* Optional Multi-Class Next Term Checklist (D14) */}
                  {isSameYearMultiClassWindow && siblingEligibility.length > 0 && (
                    <div className="border-border bg-subtle/50 space-y-2.5 rounded-xl border p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-main text-xs font-bold" data-record="true">
                            Advance multiple classes to Next Term (same year)
                          </p>
                          <p className="text-muted text-[11px]" data-record="true">
                            Optional: include other classes currently in the same term &amp; year.
                          </p>
                        </div>
                        {eligibleSiblingIds.size > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              selectedSiblingIds.length === eligibleSiblingIds.size
                                ? setSelectedSiblingIds([])
                                : selectAllEligibleSiblings()
                            }
                            className="text-primary-text text-xs font-bold hover:underline"
                            data-record="true"
                          >
                            {selectedSiblingIds.length === eligibleSiblingIds.size
                              ? "Clear all"
                              : `Select all eligible (${eligibleSiblingIds.size})`}
                          </button>
                        )}
                      </div>

                      <div className="max-h-40 space-y-1.5 overflow-y-auto">
                        {siblingEligibility.map(({ classMeta, eligible, reason }) => {
                          const checked = eligible && selectedSiblingIds.includes(classMeta.id);
                          return (
                            <label
                              key={classMeta.id}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                                eligible
                                  ? "border-border bg-surface cursor-pointer"
                                  : "border-border/60 bg-subtle/40 cursor-not-allowed opacity-60"
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <input
                                  type="checkbox"
                                  disabled={!eligible}
                                  checked={checked}
                                  onChange={() => toggleSiblingClass(classMeta.id)}
                                  className="accent-primary h-4 w-4 shrink-0 rounded"
                                />
                                <span className="text-main truncate font-semibold">
                                  {classMeta.name}
                                </span>
                                <span className="text-muted shrink-0">
                                  ({classMeta.studentCount ?? 0})
                                </span>
                              </span>
                              <span className="text-muted shrink-0 text-[11px]">
                                {eligible ? `${classMeta.term}` : reason}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Promotion Repeater / Withdrawn Exclusion Filter */}
                  {mode === "promote_class" && (
                    <div className="border-border bg-subtle/50 space-y-2.5 rounded-xl border p-3.5">
                      <p className="text-main text-xs font-bold" data-record="true">
                        Promotion Filter Preview
                      </p>
                      <div className="space-y-2 text-xs">
                        <label className="text-main flex cursor-pointer items-center gap-2 font-medium">
                          <input
                            type="checkbox"
                            checked={excludeRepeated}
                            onChange={(e) => setExcludeRepeated(e.target.checked)}
                            className="accent-primary h-4 w-4 rounded"
                          />
                          <span>
                            Exclude students marked &ldquo;Repeated&rdquo; (
                            {promotionPartition.counts.repeated})
                          </span>
                        </label>
                        <label className="text-main flex cursor-pointer items-center gap-2 font-medium">
                          <input
                            type="checkbox"
                            checked={excludeWithdrawn}
                            onChange={(e) => setExcludeWithdrawn(e.target.checked)}
                            className="accent-primary h-4 w-4 rounded"
                          />
                          <span>
                            Exclude students marked &ldquo;Withdrawn&rdquo; (
                            {promotionPartition.counts.withdrawn})
                          </span>
                        </label>
                      </div>

                      <div className="border-border-subtle flex flex-wrap gap-2 border-t pt-2 text-[11px]">
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                          Advancing: {promotionPartition.kept.length}
                        </span>
                        {promotionPartition.excluded.length > 0 && (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                            Excluded: {promotionPartition.excluded.length}
                          </span>
                        )}
                      </div>

                      {promotionPartition.excluded.length > 0 && (
                        <div className="border-border bg-surface max-h-28 divide-y divide-border-subtle overflow-y-auto rounded-lg border text-xs">
                          {promotionPartition.excluded.map((student) => (
                            <div
                              key={student.id}
                              className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                            >
                              <span className="text-main truncate font-medium">{student.name}</span>
                              <span className="text-muted shrink-0 text-[11px]">
                                {student.promotionStatus}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {promotionPartition.kept.length === 0 && (
                        <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                          All students are currently excluded by your filters. Uncheck a filter if
                          some students should remain in the promoted class.
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}

              {step === 3 && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-800/60 dark:bg-emerald-950/35">
                      <p
                        className="flex items-center gap-1.5 text-xs font-bold text-emerald-900 dark:text-emerald-200"
                        data-record="true"
                      >
                        <ShieldCheck className="h-4 w-4 shrink-0" />
                        <span>Preserved Safely</span>
                      </p>
                      <ul
                        className="mt-2 space-y-1 text-xs text-emerald-900/90 dark:text-emerald-200/90"
                        data-record="true"
                      >
                        <li>&bull; Student IDs (for multi-term trajectory tracking)</li>
                        <li>&bull; Demographics, Admission No. &amp; Guardian Phone</li>
                        <li>&bull; All Student Photos, School Crest &amp; Signatures</li>
                        <li>&bull; Subject List &amp; SBA Task Structure</li>
                      </ul>
                    </div>

                    <div className="border-border bg-subtle/60 rounded-xl border p-3.5">
                      <p className="text-main text-xs font-bold" data-record="true">
                        Reset for New Term
                      </p>
                      <ul className="text-muted mt-2 space-y-1 text-xs" data-record="true">
                        <li>&bull; Class, Exam &amp; SBA Task Scores &rarr; 0</li>
                        <li>&bull; Attendance, Conduct, Interest &amp; Remarks</li>
                        <li>&bull; Promotion Status &amp; Term Fee Status</li>
                      </ul>
                    </div>
                  </div>

                  {effectiveSettings.schoolType === "PRIVATE" && (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 dark:border-indigo-800/60 dark:bg-indigo-950/35">
                      <label className="text-main flex cursor-pointer items-start gap-2.5 text-xs font-bold">
                        <input
                          type="checkbox"
                          checked={carryForwardFeeArrears}
                          onChange={(e) => setCarryForwardFeeArrears(e.target.checked)}
                          className="accent-primary mt-0.5 h-4 w-4 shrink-0 rounded"
                        />
                        <div>
                          <span data-record="true">
                            Carry forward unpaid fee arrears balances
                          </span>
                          <p className="text-muted mt-0.5 font-normal" data-record="true">
                            {carryForwardFeeArrears
                              ? "Unpaid arrears balances remain attached to each student while Fee Status resets for the new term."
                              : "Unchecked: all student fee arrears balances will be zeroed for the new term."}
                          </p>
                          {activeArrearsSummary.count > 0 && (
                            <p className="mt-1 text-[11px] font-semibold text-indigo-800 dark:text-indigo-300">
                              {activeArrearsSummary.count} student
                              {activeArrearsSummary.count === 1 ? "" : "s"} in this class{" "}
                              {activeArrearsSummary.count === 1 ? "has" : "have"} unpaid arrears
                              totaling GH₵ {activeArrearsSummary.total.toFixed(2)}.
                            </p>
                          )}
                        </div>
                      </label>
                    </div>
                  )}

                  {effectiveTargetClassIds.length > 1 && workspace && (
                    <div className="border-border bg-surface flex flex-col justify-between gap-3 rounded-xl border p-3.5 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <p className="text-main text-xs font-bold" data-record="true">
                          Optional: Save a Full Workspace .repota Backup
                        </p>
                        <p className="text-muted text-[11px]" data-record="true">
                          {workspaceBackupDownloaded
                            ? "Encrypted workspace backup downloaded ✓"
                            : "Backs up all selected classes together before advancing them."}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        isLoading={isDownloadingBackup}
                        onClick={() => void handleDownloadOptionalBackup("workspace")}
                        data-record="true"
                      >
                        {workspaceBackupDownloaded ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Download className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                        )}
                        <span>
                          {workspaceBackupDownloaded
                            ? "Workspace Backup Saved"
                            : "Download Workspace .repota"}
                        </span>
                      </Button>
                    </div>
                  )}

                  <div className="border-border bg-surface rounded-xl border p-3.5 text-xs">
                    <p
                      className="text-muted text-[11px] font-bold tracking-wider uppercase"
                      data-record="true"
                    >
                      Rollover Summary
                    </p>
                    <p className="text-main mt-1 font-semibold">
                      {effectiveTargetClassIds.length === 1
                        ? `${activeClassName} → ${mode === "promote_class" ? trimmedNextClassName : activeClassName}`
                        : `${effectiveTargetClassIds.length} classes`}{" "}
                      &rarr; {targetTerm} ({targetAcademicYear.trim()})
                    </p>
                    <p className="text-muted mt-0.5">
                      {mode === "promote_class"
                        ? `${promotionPartition.kept.length} student${promotionPartition.kept.length === 1 ? "" : "s"} advancing${
                            promotionPartition.excluded.length > 0
                              ? `, ${promotionPartition.excluded.length} excluded`
                              : ""
                          }.`
                        : `Auto-saves ${effectiveTargetClassIds.length} photo-free Term History snapshot${
                            effectiveTargetClassIds.length === 1 ? "" : "s"
                          } before resetting scores.`}
                    </p>
                  </div>

                  {submitError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-red-200 bg-red-50/80 p-3 text-xs font-medium text-red-900 dark:border-red-800/70 dark:bg-red-950/40 dark:text-red-200"
                    >
                      {submitError}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            <div className="border-border-subtle flex shrink-0 items-center justify-between gap-2 border-t px-4 py-3 sm:px-5">
              <div>
                {step > 1 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isSubmitting}
                    onClick={() => setStep((prev) => (prev === 3 ? 2 : 1))}
                    data-record="true"
                  >
                    Back
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isSubmitting}
                    onClick={onClose}
                    data-record="true"
                  >
                    Cancel
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {step < 3 ? (
                  <Button
                    type="button"
                    variant="primary"
                    disabled={step === 2 && !isStep2Valid}
                    onClick={() => setStep((prev) => (prev === 1 ? 2 : 3))}
                    data-record="true"
                  >
                    <span>Next</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="primary"
                    isLoading={isSubmitting}
                    disabled={!isStep2Valid || !rolloverTerms}
                    onClick={() => void handleExecuteRollover()}
                    data-record="true"
                  >
                    Confirm &amp; Roll Over
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
