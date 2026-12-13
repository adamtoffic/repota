import { useEffect, useId, useMemo, useState } from "react";
import { AlertTriangle, Copy, Edit3, Layers, Plus, Sparkles, Trash2, X } from "lucide-react";
import {
  useSchoolActions,
  useSchoolSettings,
  useSchoolStudents,
  useSchoolWorkspace,
} from "../../hooks/useSchoolData";
import { useToast } from "../../hooks/useToast";
import type { ClassWorkspaceMeta } from "../../types";
import { isDemoStudent } from "../../utils/reportAnalytics";
import {
  getMultiClassCreationAdvisory,
  type MultiClassStorageAdvisory,
} from "../../utils/storageMonitor";
import { suggestDuplicateClassName } from "../../utils/workspaceImportMatcher";
import { Modal } from "../ui/Modal";
import { CreateClassFormView, type CreateClassDraft } from "./CreateClassFormView";
import { DeleteClassConfirmView } from "./DeleteClassConfirmView";
import { LevelGroupModal } from "./LevelGroupModal";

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
  const { switchClass, createClass, renameClass, deleteClass, clearAllDemoData, loadMultiClassDemo } =
    useSchoolActions();
  const { showToast } = useToast();

  const classes = workspaceIndex.classes;
  const existingNames = classes.map((cls) => cls.name);
  const hasAnyDemoData =
    classes.some((cls) => cls.isDemo) || activeStudents.some((student) => isDemoStudent(student));
  const classToGroupName = useMemo(() => {
    const map = new Map<string, string>();
    for (const group of workspaceIndex.levelGroups) {
      for (const classId of group.classIds) {
        map.set(classId, group.name);
      }
    }
    return map;
  }, [workspaceIndex.levelGroups]);
  const hasMultiClassDemo = useMemo(
    () =>
      workspaceIndex.levelGroups.some(
        (group) =>
          group.level === "JHS" &&
          group.classIds.length >= 2 &&
          group.classIds.every((id) => Boolean(classes.find((c) => c.id === id)?.isDemo)),
      ),
    [classes, workspaceIndex.levelGroups],
  );

  const buildBlankDraft = (): CreateClassDraft => ({
    mode: "blank",
    sourceClassId: activeClassId,
    name: "",
    level: activeSettings.level,
    academicYear: activeSettings.academicYear,
    term: activeSettings.term,
    examType: activeSettings.examType ?? "TERMLY",
  });

  const [view, setView] = useState<"list" | "create">(initialView);
  const [createDraft, setCreateDraft] = useState<CreateClassDraft>(buildBlankDraft);
  const [advisory, setAdvisory] = useState<MultiClassStorageAdvisory | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Inline rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Delete & demo confirmation state
  const [deleteTarget, setDeleteTarget] = useState<ClassWorkspaceMeta | null>(null);
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [showLevelGroups, setShowLevelGroups] = useState(false);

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
    setCreateDraft(buildBlankDraft());
    setView("create");
  };

  const openDuplicateFrom = (cls: ClassWorkspaceMeta) => {
    setCreateDraft({
      mode: "duplicate",
      sourceClassId: cls.id,
      name: suggestDuplicateClassName(cls.name, existingNames),
      level: cls.level,
      academicYear: cls.academicYear,
      term: cls.term,
      examType: cls.examType ?? "TERMLY",
    });
    setView("create");
  };

  const handleCreateSubmit = async (draft: CreateClassDraft) => {
    if (!createClass || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const created = await createClass({
        name: draft.name,
        level: draft.level,
        academicYear: draft.academicYear,
        term: draft.term,
        examType: draft.examType,
        ...(draft.mode === "duplicate" ? { duplicateFromClassId: draft.sourceClassId } : {}),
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

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !deleteClass || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const deletedName = deleteTarget.name;
      const ok = await deleteClass(deleteTarget.id);
      if (ok) {
        showToast(`Deleted "${deletedName}"`, "info");
        setDeleteTarget(null);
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
      if (!res.ok) return;
      showToast(
        `Cleared ${res.removedStudentsCount} demo student${res.removedStudentsCount === 1 ? "" : "s"}${res.removedClassesCount > 0 ? ` and ${res.removedClassesCount} demo class${res.removedClassesCount === 1 ? "" : "es"}` : ""}.`,
        "success",
      );
      setConfirmClearDemo(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLoadMultiClassDemo = async () => {
    if (!loadMultiClassDemo || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await loadMultiClassDemo();
      if (res.ok) {
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (showLevelGroups) {
    return (
      <LevelGroupModal
        isOpen={true}
        onClose={() => setShowLevelGroups(false)}
      />
    );
  }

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
              {deleteTarget ? "Delete Class?" : view === "create" ? "Add Class" : "Manage Classes"}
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
          <DeleteClassConfirmView
            deleteTarget={deleteTarget}
            activeClassId={activeClassId}
            isSubmitting={isSubmitting}
            onCancel={() => setDeleteTarget(null)}
            onConfirmDelete={handleConfirmDelete}
          />
        ) : view === "create" ? (
          <CreateClassFormView
            key={`${createDraft.mode}:${createDraft.sourceClassId}`}
            titleId={titleId}
            classes={classes}
            activeSettings={activeSettings}
            initialDraft={createDraft}
            isSubmitting={isSubmitting}
            onSubmit={handleCreateSubmit}
            onBack={() => setView("list")}
            onValidationError={(msg) => showToast(msg, "error")}
          />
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
                            {classToGroupName.has(cls.id) && (
                              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                                {classToGroupName.get(cls.id)}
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
                            onClick={() => setDeleteTarget(cls)}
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

            {!hasMultiClassDemo && loadMultiClassDemo && (
              <div className="border-border bg-subtle/50 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-main text-xs font-bold" data-record="true">
                    Try Multi-Class Demo (JHS 1A–C + Prev Term)
                  </p>
                  <p className="text-muted text-[11px]" data-record="true">
                    Adds 3 distinct JHS 1 streams grouped for combined ranking plus a previous-term
                    snapshot for Analytics Compare.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleLoadMultiClassDemo()}
                  className="border-border-strong bg-surface text-main hover:bg-subtle inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                  data-record="true"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  <span>Load JHS 1A–C Demo</span>
                </button>
              </div>
            )}

            <div className="border-border flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <div className="flex flex-wrap items-center gap-2">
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
                  onClick={() => setShowLevelGroups(true)}
                  className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold"
                  data-record="true"
                >
                  <Layers className="h-4 w-4 text-primary-text" />
                  <span>Level Groups</span>
                </button>
              </div>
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
