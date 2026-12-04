import { useEffect, useId, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Edit3,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  resolveClassSettingsStorageKey,
  resolveClassStudentsStorageKey,
} from "../../context/school/schoolStorageHelpers";
import {
  useSchoolActions,
  useSchoolSettings,
  useSchoolStudents,
  useSchoolWorkspace,
} from "../../hooks/useSchoolData";
import { useToast } from "../../hooks/useToast";
import type { AcademicPeriod, ClassWorkspaceMeta, ExamType, SchoolLevel } from "../../types";
import { loadFromStorageResult } from "../../utils/idbStorage";
import { isDemoStudent } from "../../utils/reportAnalytics";
import {
  getMultiClassCreationAdvisory,
  type MultiClassStorageAdvisory,
} from "../../utils/storageMonitor";
import { stripDerivedStudentFields } from "../../utils/studentSanitizer";
import { suggestDuplicateClassName } from "../../utils/workspaceImportMatcher";
import {
  buildEncryptedBackupArtifact,
  deliverEncryptedBackupBlob,
} from "../backup/backupOperations";
import { Input } from "../ui";
import { Modal } from "../ui/Modal";

const LEVEL_OPTIONS: Array<{ value: SchoolLevel; label: string }> = [
  { value: "KG", label: "KG / Nursery" },
  { value: "PRIMARY", label: "Primary (Basic 1-6)" },
  { value: "JHS", label: "JHS (Basic 7-9)" },
  { value: "SHS", label: "SHS (Senior High)" },
];

const TERM_OPTIONS: AcademicPeriod[] = [
  "First Term",
  "Second Term",
  "Third Term",
  "First Semester",
  "Second Semester",
];

interface ManageClassesModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialView?: "list" | "create";
}

export function ManageClassesModal({
  isOpen,
  onClose,
  initialView = "list",
}: ManageClassesModalProps) {
  if (!isOpen) return null;
  return <ManageClassesModalContent onClose={onClose} initialView={initialView} />;
}

function ManageClassesModalContent({
  onClose,
  initialView,
}: {
  onClose: () => void;
  initialView: "list" | "create";
}) {
  const titleId = useId();
  const { workspaceIndex, activeClassId, isSwitchingClass } = useSchoolWorkspace();
  const activeSettings = useSchoolSettings();
  const activeStudents = useSchoolStudents();
  const {
    switchClass,
    createClass,
    renameClass,
    deleteClass,
    clearAllDemoData,
  } = useSchoolActions();
  const { showToast } = useToast();

  const classes = workspaceIndex.classes;
  const existingNames = classes.map((cls) => cls.name);
  const hasAnyDemoData =
    classes.some((cls) => cls.isDemo) || activeStudents.some((student) => isDemoStudent(student));

  const [view, setView] = useState<"list" | "create">(initialView);
  const [advisory, setAdvisory] = useState<MultiClassStorageAdvisory | null>(null);

  // Create / Duplicate state
  const [createMode, setCreateMode] = useState<"blank" | "duplicate">("blank");
  const [sourceClassId, setSourceClassId] = useState<string>(activeClassId);
  const [newName, setNewName] = useState<string>(() =>
    suggestDuplicateClassName(activeSettings.className || classes[0]?.name || "Class", existingNames),
  );
  const [newLevel, setNewLevel] = useState<SchoolLevel>(activeSettings.level);
  const [newAcademicYear, setNewAcademicYear] = useState<string>(activeSettings.academicYear);
  const [newTerm, setNewTerm] = useState<AcademicPeriod>(activeSettings.term);
  const [newExamType, setNewExamType] = useState<ExamType>(activeSettings.examType ?? "TERMLY");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Inline rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState<ClassWorkspaceMeta | null>(null);
  const [isDownloadingBackup, setIsDownloadingBackup] = useState(false);
  const [backupDownloadedForDelete, setBackupDownloadedForDelete] = useState(false);

  // Clear demo confirmation state
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getMultiClassCreationAdvisory(classes.length).then((res) => {
      if (!cancelled) setAdvisory(res);
    });
    return () => {
      cancelled = true;
    };
  }, [classes.length]);

  const openCreateBlank = () => {
    setCreateMode("blank");
    setNewLevel(activeSettings.level);
    setNewAcademicYear(activeSettings.academicYear);
    setNewTerm(activeSettings.term);
    setNewExamType(activeSettings.examType ?? "TERMLY");
    setNewName("");
    setView("create");
  };

  const openDuplicateFrom = (cls: ClassWorkspaceMeta) => {
    setCreateMode("duplicate");
    setSourceClassId(cls.id);
    setNewLevel(cls.level);
    setNewAcademicYear(cls.academicYear);
    setNewTerm(cls.term);
    setNewExamType(cls.examType ?? "TERMLY");
    setNewName(suggestDuplicateClassName(cls.name, existingNames));
    setView("create");
  };

  const handleSourceClassChange = (nextSourceId: string) => {
    setSourceClassId(nextSourceId);
    const source = classes.find((cls) => cls.id === nextSourceId);
    if (source) {
      setNewLevel(source.level);
      setNewAcademicYear(source.academicYear);
      setNewTerm(source.term);
      setNewExamType(source.examType ?? "TERMLY");
      setNewName(suggestDuplicateClassName(source.name, existingNames));
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createClass || isSubmitting) return;
    const trimmed = newName.trim();
    if (!trimmed) {
      showToast("Please enter a class name.", "error");
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await createClass({
        name: trimmed,
        level: newLevel,
        academicYear: newAcademicYear.trim() || activeSettings.academicYear,
        term: newTerm,
        examType: newExamType,
        ...(createMode === "duplicate" ? { duplicateFromClassId: sourceClassId } : {}),
        switchToNew: true,
      });
      if (created) {
        showToast(`Created "${created.name}"`, "success");
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveRename = async (classId: string) => {
    if (!renameClass || isSubmitting) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      showToast("Class name cannot be empty.", "error");
      return;
    }
    setIsSubmitting(true);
    try {
      const ok = await renameClass(classId, trimmed);
      if (ok) {
        showToast(`Renamed class to "${trimmed}"`, "success");
        setRenamingId(null);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDownloadBackupBeforeDelete = async () => {
    if (!deleteTarget || isDownloadingBackup) return;
    setIsDownloadingBackup(true);
    try {
      let targetStudents: unknown[];
      let targetSettings: Record<string, unknown>;

      if (deleteTarget.id === activeClassId) {
        targetStudents = activeStudents.map(stripDerivedStudentFields);
        targetSettings = activeSettings as unknown as Record<string, unknown>;
      } else {
        const [stuRes, cfgRes] = await Promise.all([
          loadFromStorageResult<unknown[]>(resolveClassStudentsStorageKey(deleteTarget.id)),
          loadFromStorageResult<Record<string, unknown>>(
            resolveClassSettingsStorageKey(deleteTarget.id),
          ),
        ]);
        if (stuRes.status === "error" || cfgRes.status === "error") {
          showToast("Could not read class data for backup.", "error");
          return;
        }
        targetStudents = stuRes.status === "found" ? stuRes.value : [];
        targetSettings = cfgRes.status === "found" ? cfgRes.value : { className: deleteTarget.name };
      }

      const artifact = await buildEncryptedBackupArtifact({
        parsedStudents: targetStudents,
        parsedSettings: targetSettings,
        usePassword: false,
        password: "",
        passwordHint: "",
        sourceClassId: deleteTarget.id,
      });
      const outcome = await deliverEncryptedBackupBlob(artifact);
      if (outcome !== "canceled") {
        setBackupDownloadedForDelete(true);
        showToast("Class backup saved! You can safely delete this class now.", "success");
      }
    } catch {
      showToast("Could not create class backup.", "error");
    } finally {
      setIsDownloadingBackup(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !deleteClass || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const deletedName = deleteTarget.name;
      const ok = await deleteClass(deleteTarget.id);
      if (ok) {
        showToast(`Deleted "${deletedName}"`, "info");
        setDeleteTarget(null);
        setBackupDownloadedForDelete(false);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmClearDemo = async () => {
    if (!clearAllDemoData || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await clearAllDemoData();
      showToast(
        `Cleared ${res.removedStudentsCount} demo student${res.removedStudentsCount === 1 ? "" : "s"}${res.removedClassesCount > 0 ? ` and ${res.removedClassesCount} demo class${res.removedClassesCount === 1 ? "" : "es"}` : ""}.`,
        "success",
      );
      setConfirmClearDemo(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      ariaLabelledBy={titleId}
      className="max-h-[90dvh] max-w-lg overflow-y-auto"
    >
      <div className="p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 id={titleId} className="text-main text-lg font-bold" data-record="true">
              {deleteTarget
                ? "Delete Class?"
                : view === "create"
                  ? "Add Class"
                  : "Manage Classes"}
            </h2>
            <p className="text-muted text-xs">
              {deleteTarget
                ? "Save a .repota backup before permanently removing this class."
                : view === "create"
                  ? "Start blank with school identity pre-filled or duplicate an existing stream."
                  : `${classes.length} class${classes.length === 1 ? "" : "es"} in this workspace`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-muted hover:bg-subtle hover:text-main rounded-lg p-1.5"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Soft storage advisory (Locked Decision D8) */}
        {advisory && advisory.level !== "safe" && advisory.message && !deleteTarget && (
          <div
            role="status"
            className={`mb-4 flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
              advisory.level === "critical"
                ? "border-red-200 bg-red-50 text-red-900 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-200"
                : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200"
            }`}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="leading-relaxed">{advisory.message}</p>
          </div>
        )}

        {deleteTarget ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 dark:border-red-800/70 dark:bg-red-950/40">
              <p className="text-sm font-bold text-red-900 dark:text-red-200">
                Delete &ldquo;{deleteTarget.name}&rdquo;?
              </p>
              <p className="mt-1 text-xs text-red-800 dark:text-red-300">
                This permanently removes {deleteTarget.studentCount ?? 0} student
                {(deleteTarget.studentCount ?? 0) === 1 ? "" : "s"}, scores, photos, and class
                settings on this device.
              </p>
            </div>

            <div className="border-border bg-subtle flex items-center justify-between gap-3 rounded-xl border p-3.5">
              <div className="min-w-0">
                <p className="text-main text-xs font-bold" data-record="true">
                  Recommended: Keep a copy
                </p>
                <p className="text-muted text-[11px]">
                  {backupDownloadedForDelete
                    ? "Backup saved ✓"
                    : "Download an encrypted .repota file first."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDownloadBackupBeforeDelete()}
                disabled={isDownloadingBackup}
                className="border-border-strong bg-surface text-main hover:bg-background inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold shadow-2xs"
                data-record="true"
              >
                {backupDownloadedForDelete ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Download className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                )}
                <span>{isDownloadingBackup ? "Saving..." : "Download backup first"}</span>
              </button>
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget(null);
                  setBackupDownloadedForDelete(false);
                }}
                disabled={isSubmitting}
                className="border-border-strong bg-surface text-secondary hover:bg-subtle rounded-lg border px-4 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={isSubmitting}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
                data-record="true"
              >
                {isSubmitting ? "Deleting..." : "Delete Class"}
              </button>
            </div>
          </div>
        ) : view === "create" ? (
          <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-4">
            <div
              role="group"
              aria-label="Class creation mode"
              className="border-border bg-subtle grid grid-cols-2 gap-1 rounded-xl border p-1"
            >
              <button
                type="button"
                onClick={() => {
                  setCreateMode("blank");
                  setNewName("");
                }}
                aria-pressed={createMode === "blank"}
                className={`rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                  createMode === "blank"
                    ? "bg-surface text-main dark:bg-elevated shadow-xs"
                    : "text-muted hover:text-main"
                }`}
                data-record="true"
              >
                Blank Class
              </button>
              <button
                type="button"
                onClick={() => openDuplicateFrom(classes.find((c) => c.id === sourceClassId) ?? classes[0])}
                aria-pressed={createMode === "duplicate"}
                className={`rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                  createMode === "duplicate"
                    ? "bg-surface text-main dark:bg-elevated shadow-xs"
                    : "text-muted hover:text-main"
                }`}
                data-record="true"
              >
                Duplicate Settings
              </button>
            </div>

            {createMode === "duplicate" && (
              <div>
                <label
                  htmlFor={`${titleId}-source-class`}
                  className="text-muted mb-1 block text-xs font-bold uppercase"
                >
                  Copy Subjects, SBA &amp; Style From
                </label>
                <select
                  id={`${titleId}-source-class`}
                  value={sourceClassId}
                  onChange={(e) => handleSourceClassChange(e.target.value)}
                  className="border-border-strong bg-input text-main w-full rounded-lg border px-3 py-2 text-sm font-medium"
                >
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} ({cls.academicYear} · {cls.term})
                    </option>
                  ))}
                </select>
                <p className="text-muted mt-1 text-[11px]">
                  Copies subjects, SBA tasks, grading weights, and school branding. Class teacher
                  name &amp; signature start blank.
                </p>
              </div>
            )}

            <Input
              label="Class Name"
              type="text"
              required
              maxLength={80}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={createMode === "duplicate" ? "e.g. JHS 1B" : "e.g. JHS 2A or Basic 5"}
              autoFocus
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {createMode === "blank" && (
                <div>
                  <label
                    htmlFor={`${titleId}-level`}
                    className="text-muted mb-1 block text-xs font-bold uppercase"
                  >
                    School Level
                  </label>
                  <select
                    id={`${titleId}-level`}
                    value={newLevel}
                    onChange={(e) => setNewLevel(e.target.value as SchoolLevel)}
                    className="border-border-strong bg-input text-main w-full rounded-lg border px-3 py-2 text-sm font-medium"
                  >
                    {LEVEL_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <Input
                label="Academic Year"
                type="text"
                maxLength={30}
                value={newAcademicYear}
                onChange={(e) => setNewAcademicYear(e.target.value)}
                placeholder="2025/2026"
              />

              <div>
                <label
                  htmlFor={`${titleId}-term`}
                  className="text-muted mb-1 block text-xs font-bold uppercase"
                >
                  Term / Semester
                </label>
                <select
                  id={`${titleId}-term`}
                  value={newTerm}
                  onChange={(e) => setNewTerm(e.target.value as AcademicPeriod)}
                  className="border-border-strong bg-input text-main w-full rounded-lg border px-3 py-2 text-sm font-medium"
                >
                  {TERM_OPTIONS.map((termOpt) => (
                    <option key={termOpt} value={termOpt}>
                      {termOpt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={`${titleId}-exam-type`}
                  className="text-muted mb-1 block text-xs font-bold uppercase"
                >
                  Exam Type
                </label>
                <select
                  id={`${titleId}-exam-type`}
                  value={newExamType}
                  onChange={(e) => setNewExamType(e.target.value as ExamType)}
                  className="border-border-strong bg-input text-main w-full rounded-lg border px-3 py-2 text-sm font-medium"
                >
                  <option value="TERMLY">Termly Assessment</option>
                  <option value="MOCK">Mock Exam (0/100)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setView("list")}
                disabled={isSubmitting}
                className="border-border-strong bg-surface text-secondary hover:bg-subtle rounded-lg border px-4 py-2 text-sm font-semibold"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !newName.trim()}
                className="bg-primary hover:bg-primary/90 inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                data-record="true"
              >
                <Plus className="h-4 w-4" />
                <span>{isSubmitting ? "Creating..." : "Create Class"}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {classes.map((cls) => {
                const isActive = cls.id === activeClassId;
                const isRenaming = renamingId === cls.id;
                const studentCount = isActive ? activeStudents.length : (cls.studentCount ?? 0);

                return (
                  <div
                    key={cls.id}
                    className={`rounded-xl border p-3 transition-colors ${
                      isActive
                        ? "border-primary/40 bg-primary/5 dark:bg-primary/10"
                        : "border-border bg-surface"
                    }`}
                  >
                    {isRenaming ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          aria-label="New class name"
                          className="border-border-strong bg-input text-main flex-1 rounded-lg border px-3 py-1.5 text-sm font-semibold"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void handleSaveRename(cls.id);
                            } else if (e.key === "Escape") {
                              setRenamingId(null);
                            }
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveRename(cls.id)}
                          disabled={isSubmitting}
                          className="bg-primary hover:bg-primary/90 rounded-lg px-3 py-1.5 text-xs font-bold text-white"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingId(null)}
                          className="text-muted hover:text-main px-2 py-1.5 text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-main truncate text-sm font-bold">{cls.name}</span>
                            {isActive && (
                              <span className="bg-primary/15 text-primary-text rounded-full px-2 py-0.5 text-[10px] font-bold">
                                Active
                              </span>
                            )}
                            {cls.isDemo && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                Demo
                              </span>
                            )}
                          </div>
                          <p className="text-muted mt-0.5 text-xs">
                            {cls.academicYear} &middot; {cls.term} &middot; {cls.level} &middot;{" "}
                            {studentCount} student{studentCount === 1 ? "" : "s"}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {!isActive && (
                            <button
                              type="button"
                              disabled={isSwitchingClass}
                              onClick={() => {
                                void switchClass?.(cls.id).then((ok) => {
                                  if (ok) onClose();
                                });
                              }}
                              className="border-border-strong bg-surface text-main hover:bg-subtle rounded-lg border px-2.5 py-1.5 text-xs font-bold"
                            >
                              Switch
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openDuplicateFrom(cls)}
                            aria-label={`Duplicate ${cls.name}`}
                            title="Duplicate settings to a new stream"
                            className="text-secondary hover:bg-subtle hover:text-main rounded-lg p-1.5"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(cls.id);
                              setRenameValue(cls.name);
                            }}
                            aria-label={`Rename ${cls.name}`}
                            title="Rename class"
                            className="text-secondary hover:bg-subtle hover:text-main rounded-lg p-1.5"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={classes.length <= 1}
                            onClick={() => {
                              setDeleteTarget(cls);
                              setBackupDownloadedForDelete(false);
                            }}
                            aria-label={`Delete ${cls.name}`}
                            title={
                              classes.length <= 1
                                ? "At least one class must remain"
                                : "Delete class"
                            }
                            className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-35 dark:text-red-400 dark:hover:bg-red-950/60"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {hasAnyDemoData && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-800/70 dark:bg-amber-950/40">
                {confirmClearDemo ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                      Remove all demo classes &amp; sample students? Real students stay untouched.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmClearDemo(false)}
                        className="text-muted hover:text-main text-xs font-semibold"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleConfirmClearDemo()}
                        disabled={isSubmitting}
                        className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-800"
                      >
                        {isSubmitting ? "Clearing..." : "Confirm Clear Demo"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                      <Sparkles className="h-3.5 w-3.5" />
                      Demo records present
                    </span>
                    <button
                      type="button"
                      onClick={() => setConfirmClearDemo(true)}
                      className="text-xs font-bold text-amber-800 hover:underline dark:text-amber-300"
                      data-record="true"
                    >
                      Clear all demo data
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <button
                type="button"
                onClick={openCreateBlank}
                className="bg-primary hover:bg-primary/90 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm"
                data-record="true"
              >
                <Plus className="h-4 w-4" />
                <span>New Class</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="border-border-strong bg-surface text-secondary hover:bg-subtle rounded-xl border px-4 py-2 text-xs font-bold"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
