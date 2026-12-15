import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  AlertTriangle,
  Archive,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  GitCompareArrows,
  Lock,
  Pencil,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { SettingsFormContext } from "../../context/SettingsFormContextDefinition";
import {
  useOptionalSchoolLifecycle,
  useOptionalSchoolWorkspace,
  useSchoolActions,
  useSchoolSettings,
  useSchoolStudents,
} from "../../hooks/useSchoolData";
import { useToast } from "../../hooks/useToast";
import type { SchoolSettings, StudentRecord, TermSnapshotMeta, TermSnapshotPayload } from "../../types";
import { captureEvent } from "../../utils/analytics";
import { isIOSDevice } from "../../utils/iosInteraction";
import {
  getSnapshotStorageAdvisory,
  type SnapshotStorageAdvisory,
} from "../../utils/storageMonitor";
import { stripDerivedStudentFields } from "../../utils/studentSanitizer";
import {
  buildDefaultSnapshotLabel,
  deleteTermSnapshot,
  isDemoOnlyDataset,
  loadTermSnapshotIndex,
  loadTermSnapshotPayload,
  renameTermSnapshot,
  resolveSnapshotWorkspaceClassId,
  saveTermSnapshot,
  subscribeToSnapshotChanges,
} from "../../utils/termSnapshots";
import { readBrowserFileText } from "../analytics/compare/compareShared";
import { parseIncomingBackupContent, type ValidatedBackupData } from "../backup/backupOperations";
import { ConfirmModal } from "../ConfirmModal";

interface TermHistoryPanelProps {
  variant?: "settings" | "analytics";
  activeBaselineSnapshotId?: string;
  hasActiveBaseline?: boolean;
  onSelectSnapshot?: (payload: TermSnapshotPayload) => void;
  onSnapshotDeleted?: (snapshotId: string) => void;
}

interface LockedSnapshotImport {
  fileName: string;
  rawText: string;
  hint: string;
  password: string;
  error?: string;
  isUnlocking?: boolean;
}

const COMPACT_SNAPSHOT_LIMIT = 4;

function formatSnapshotSize(bytes?: number): string {
  if (typeof bytes !== "number" || bytes <= 0) return "~1 KB";
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `~${kb} KB`;
}

export function TermHistoryPanel({
  variant = "settings",
  activeBaselineSnapshotId,
  hasActiveBaseline = false,
  onSelectSnapshot,
  onSnapshotDeleted,
}: TermHistoryPanelProps) {
  const students = useSchoolStudents();
  const settings = useSchoolSettings();
  const workspace = useOptionalSchoolWorkspace();
  const lifecycle = useOptionalSchoolLifecycle();
  const { flushPendingWrites } = useSchoolActions();
  const settingsFormCtx = useContext(SettingsFormContext);
  const { showToast } = useToast();

  const effectiveSettings = (settingsFormCtx?.formData ?? settings) as SchoolSettings;
  const activeClassId = workspace?.activeClassId;
  const isStorageLocked = Boolean(
    lifecycle?.isPersistenceSuspended || lifecycle?.loadError || lifecycle?.isRollbackIncomplete,
  );
  const isIOS = isIOSDevice();
  const importInputRef = useRef<HTMLInputElement>(null);

  const [snapshots, setSnapshots] = useState<TermSnapshotMeta[]>([]);
  const [isLoadingIndex, setIsLoadingIndex] = useState(true);
  const [advisory, setAdvisory] = useState<SnapshotStorageAdvisory | null>(null);
  const [scopeFilter, setScopeFilter] = useState<"all" | "this_class">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [yearFilter, setYearFilter] = useState("all");
  const [showAllSnapshots, setShowAllSnapshots] = useState(false);
  const [isExpandedInCompare, setIsExpandedInCompare] = useState(false);

  // Save current term inline form state
  const [isSaveFormOpen, setIsSaveFormOpen] = useState(false);
  const [draftLabel, setDraftLabel] = useState("");
  const [isSavingSnapshot, setIsSavingSnapshot] = useState(false);

  // Import external .repota into history state
  const [isImportingHistory, setIsImportingHistory] = useState(false);
  const [lockedImport, setLockedImport] = useState<LockedSnapshotImport | null>(null);

  // Inline rename state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState("");
  const [isRenaming, setIsRenaming] = useState(false);

  // Delete confirmation & compare loading state
  const [pendingDeleteMeta, setPendingDeleteMeta] = useState<TermSnapshotMeta | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [loadingCompareId, setLoadingCompareId] = useState<string | null>(null);

  // Reset open class-scoped drafts if user switches classes via ClassSwitcher while panel is mounted
  const [prevClassId, setPrevClassId] = useState<string | undefined>(activeClassId);
  if (activeClassId !== prevClassId) {
    setPrevClassId(activeClassId);
    setIsSaveFormOpen(false);
    setDraftLabel("");
    setEditingId(null);
    setEditingLabel("");
    setSearchQuery("");
    setYearFilter("all");
    setShowAllSnapshots(false);
  }

  // Auto-collapse panel in Analytics Compare once a comparison becomes active
  const [prevHasBaseline, setPrevHasBaseline] = useState(hasActiveBaseline);
  if (hasActiveBaseline !== prevHasBaseline) {
    setPrevHasBaseline(hasActiveBaseline);
    if (hasActiveBaseline) {
      setIsExpandedInCompare(false);
    }
  }

  const refreshSnapshots = useCallback(async () => {
    try {
      const index = await loadTermSnapshotIndex();
      setSnapshots(index.snapshots);
    } finally {
      setIsLoadingIndex(false);
    }
  }, []);

  useEffect(() => {
    void refreshSnapshots();
    return subscribeToSnapshotChanges(() => {
      void refreshSnapshots();
    });
  }, [refreshSnapshots]);

  useEffect(() => {
    let cancelled = false;
    void getSnapshotStorageAdvisory(snapshots.length).then((next) => {
      if (!cancelled) setAdvisory(next);
    });
    return () => {
      cancelled = true;
    };
  }, [snapshots.length]);

  const isDemoOnly = useMemo(
    () => isDemoOnlyDataset(students, workspace?.activeClassMeta?.isDemo),
    [students, workspace?.activeClassMeta?.isDemo],
  );
  const canSaveCurrent = students.length > 0 && !isDemoOnly && !isStorageLocked;

  const classScopedCount = useMemo(
    () => (activeClassId ? snapshots.filter((s) => s.classId === activeClassId).length : 0),
    [activeClassId, snapshots],
  );
  const showClassFilter =
    Boolean(activeClassId) &&
    snapshots.length > 0 &&
    snapshots.some((s) => s.classId !== activeClassId);
  const activeFilter = showClassFilter ? scopeFilter : "all";

  const availableYears = useMemo(
    () =>
      Array.from(new Set(snapshots.map((s) => s.academicYear).filter(Boolean))).sort((a, b) =>
        b.localeCompare(a),
      ),
    [snapshots],
  );
  const effectiveYearFilter = availableYears.includes(yearFilter) ? yearFilter : "all";
  const showFilterToolbar =
    showClassFilter || snapshots.length > COMPACT_SNAPSHOT_LIMIT || availableYears.length > 1;

  const visibleSnapshots = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return snapshots.filter((snap) => {
      if (activeFilter === "this_class" && activeClassId && snap.classId !== activeClassId) {
        return false;
      }
      if (effectiveYearFilter !== "all" && snap.academicYear !== effectiveYearFilter) {
        return false;
      }
      if (normalizedQuery) {
        const haystack = `${snap.label} ${snap.className} ${snap.term} ${snap.academicYear}`.toLowerCase();
        if (!haystack.includes(normalizedQuery)) {
          return false;
        }
      }
      return true;
    });
  }, [activeClassId, activeFilter, effectiveYearFilter, searchQuery, snapshots]);

  const isSearchActive = Boolean(searchQuery.trim());
  const canCompact =
    !showAllSnapshots && !isSearchActive && visibleSnapshots.length > COMPACT_SNAPSHOT_LIMIT;
  const displayedSnapshots = useMemo(
    () => (canCompact ? visibleSnapshots.slice(0, COMPACT_SNAPSHOT_LIMIT) : visibleSnapshots),
    [canCompact, visibleSnapshots],
  );

  const openSaveForm = () => {
    if (!canSaveCurrent) return;
    setDraftLabel(buildDefaultSnapshotLabel(effectiveSettings));
    setIsSaveFormOpen(true);
  };

  const handleSaveCurrentSnapshot = async () => {
    if (!canSaveCurrent || isSavingSnapshot) return;
    setIsSavingSnapshot(true);
    try {
      settingsFormCtx?.flushPendingSave();
      if (flushPendingWrites) {
        await flushPendingWrites();
      }
      const cleanStudents = students.map(stripDerivedStudentFields);
      const res = await saveTermSnapshot({
        students: cleanStudents,
        settings: effectiveSettings,
        classId: activeClassId,
        label: draftLabel.trim() || buildDefaultSnapshotLabel(effectiveSettings),
        source: "manual",
      });
      if (!res.ok) {
        showToast(res.error || "Could not save snapshot.", "error");
        return;
      }
      captureEvent("Class_Tool_Used", {
        tool: "term_snapshot_saved",
        students_count: cleanStudents.length,
        school_level: effectiveSettings.level || "unknown",
        source: "manual",
      });
      setIsSaveFormOpen(false);
      setDraftLabel("");
      showToast("Saved term snapshot to Term History!", "success");
    } finally {
      setIsSavingSnapshot(false);
    }
  };

  const saveValidatedBackupIntoHistory = async (validated: ValidatedBackupData) => {
    const importedSettings = validated.settings as unknown as SchoolSettings;
    const importedStudents = validated.students as StudentRecord[];
    const matchedClassId = resolveSnapshotWorkspaceClassId({
      sourceClassId: validated.sourceClassId,
      settings: importedSettings,
      workspaceClasses: workspace?.workspaceIndex.classes ?? [],
    });
    const res = await saveTermSnapshot({
      students: importedStudents,
      settings: importedSettings,
      ...(matchedClassId ? { classId: matchedClassId } : {}),
      source: "import",
      isDemo: isDemoOnlyDataset(importedStudents),
    });
    if (!res.ok) {
      showToast(res.error || "Could not save backup to Term History.", "error");
      return false;
    }
    captureEvent("Class_Tool_Used", {
      tool: "term_snapshot_saved",
      students_count: importedStudents.length,
      school_level: importedSettings.level || "unknown",
      source: "import",
    });
    showToast("Saved backup into Term History!", "success");
    return true;
  };

  const handleImportFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || isImportingHistory) return;

    setIsImportingHistory(true);
    try {
      const rawText = await readBrowserFileText(file);
      const parsed = await parseIncomingBackupContent(rawText);
      if (parsed.requiresPassword) {
        setLockedImport({
          fileName: file.name,
          rawText,
          hint: parsed.hint,
          password: "",
        });
        showToast("Enter the backup password to save this file to Term History.", "info");
        return;
      }
      await saveValidatedBackupIntoHistory(parsed.validated);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not read backup file.";
      showToast(`${file.name}: ${msg}`, "error");
    } finally {
      setIsImportingHistory(false);
    }
  };

  const handleUnlockImportedBackup = async () => {
    if (!lockedImport) return;
    if (!lockedImport.password) {
      setLockedImport((prev) => (prev ? { ...prev, error: "Enter the backup password." } : null));
      return;
    }

    setLockedImport((prev) => (prev ? { ...prev, isUnlocking: true, error: undefined } : null));
    try {
      const parsed = await parseIncomingBackupContent(lockedImport.rawText, lockedImport.password);
      if (parsed.requiresPassword) {
        setLockedImport((prev) =>
          prev ? { ...prev, isUnlocking: false, error: "Incorrect password." } : null,
        );
        return;
      }
      const saved = await saveValidatedBackupIntoHistory(parsed.validated);
      if (saved) {
        setLockedImport(null);
      } else {
        setLockedImport((prev) => (prev ? { ...prev, isUnlocking: false } : null));
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Incorrect password.";
      setLockedImport((prev) => (prev ? { ...prev, isUnlocking: false, error: msg } : null));
    }
  };

  const startRename = (meta: TermSnapshotMeta) => {
    setEditingId(meta.id);
    setEditingLabel(meta.label);
  };

  const commitRename = async () => {
    if (!editingId || isRenaming) return;
    setIsRenaming(true);
    try {
      const res = await renameTermSnapshot(editingId, editingLabel);
      if (!res.ok) {
        showToast(res.error || "Could not rename snapshot.", "error");
        return;
      }
      setEditingId(null);
      setEditingLabel("");
      showToast("Snapshot renamed.", "success");
    } finally {
      setIsRenaming(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDeleteMeta || isDeleting) return;
    setIsDeleting(true);
    try {
      const target = pendingDeleteMeta;
      const res = await deleteTermSnapshot(target.id);
      if (!res.ok) {
        showToast(res.error || "Could not delete snapshot.", "error");
        return;
      }
      captureEvent("Class_Tool_Used", {
        tool: "term_snapshot_deleted",
        school_level: target.level || "unknown",
      });
      setPendingDeleteMeta(null);
      onSnapshotDeleted?.(target.id);
      showToast("Snapshot deleted from Term History.", "success");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCompareSnapshot = async (meta: TermSnapshotMeta) => {
    if (!onSelectSnapshot || loadingCompareId) return;
    setLoadingCompareId(meta.id);
    try {
      const payload = await loadTermSnapshotPayload(meta.id);
      if (!payload) {
        showToast("Could not load snapshot payload from storage.", "error");
        return;
      }
      onSelectSnapshot(payload);
      captureEvent("Class_Tool_Used", {
        tool: "term_snapshot_compared",
        students_count: meta.summary.totalStudents,
        school_level: meta.level || "unknown",
      });
    } finally {
      setLoadingCompareId(null);
    }
  };

  if (variant === "analytics" && hasActiveBaseline && !isExpandedInCompare) {
    return (
      <section
        data-no-print="true"
        aria-labelledby="term-history-collapsed-heading"
        className="border-border bg-surface flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 shadow-xs print:hidden"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="rounded-lg bg-indigo-100 p-1.5 dark:bg-indigo-950/60">
            <Archive className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="min-w-0">
            <h2
              id="term-history-collapsed-heading"
              className="text-main text-xs font-bold sm:text-sm"
              data-record="true"
            >
              Term History &amp; Snapshots
            </h2>
          </div>
          <span className="bg-subtle text-secondary rounded-full px-2 py-0.5 text-[11px] font-bold">
            {snapshots.length} saved
          </span>
        </div>

        <button
          type="button"
          onClick={() => setIsExpandedInCompare(true)}
          data-record="true"
          className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition"
        >
          <span>Manage / Switch Snapshot</span>
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </section>
    );
  }

  return (
    <section
      data-no-print="true"
      aria-labelledby="term-history-heading"
      className="border-border bg-surface rounded-xl border p-5 shadow-sm sm:p-6 print:hidden"
    >
      <input
        ref={importInputRef}
        type="file"
        accept={isIOS ? undefined : ".repota,.json"}
        aria-label="Import .repota or JSON backup into Term History"
        onChange={handleImportFileChange}
        className="sr-only"
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-indigo-100 p-2.5 dark:bg-indigo-950/60">
            <Archive className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="term-history-heading"
                className="text-main text-base font-bold sm:text-lg"
                data-record="true"
              >
                Term History &amp; Snapshots
              </h2>
              {snapshots.length > 0 && (
                <span className="bg-subtle text-secondary rounded-full px-2 py-0.5 text-[11px] font-bold">
                  {snapshots.length} saved
                </span>
              )}
            </div>
            <p className="text-muted mt-0.5 text-xs leading-relaxed" data-record="true">
              {variant === "analytics"
                ? "Pick any saved snapshot for instant comparison, or save your current term before clearing scores."
                : "Photo-free historical archives stored on this device (~15–30 KB each) for longitudinal comparison and workspace backups."}
            </p>
          </div>
        </div>

        <div data-no-print="true" className="flex flex-wrap items-center gap-2">
          {variant === "analytics" && hasActiveBaseline && (
            <button
              type="button"
              onClick={() => setIsExpandedInCompare(false)}
              data-record="true"
              className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex min-h-10 items-center gap-1 rounded-lg border px-3 py-2 text-xs font-bold transition"
            >
              <span>Collapse</span>
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={!canSaveCurrent || isSavingSnapshot}
            onClick={openSaveForm}
            data-record="true"
            className="bg-primary hover:bg-primary/90 inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-white shadow-xs transition disabled:cursor-not-allowed disabled:opacity-50"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            <span>Save Current Term</span>
          </button>
          <button
            type="button"
            disabled={isImportingHistory || isStorageLocked}
            onClick={() => importInputRef.current?.click()}
            data-record="true"
            className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{isImportingHistory ? "Importing..." : "Import .repota"}</span>
          </button>
        </div>
      </div>

      {/* Persistence / rollback lock notice */}
      {isStorageLocked && (
        <div
          role="status"
          className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/45 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p data-record="true">
            Term History edits are paused while storage recovery or persistence lock is active.
          </p>
        </div>
      )}

      {/* Demo-only & empty class notices */}
      {isDemoOnly && (
        <div
          role="status"
          className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/45 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p data-record="true">
            Demo-only classes cannot be saved manually to Term History. Add real students or clear
            demo data first.
          </p>
        </div>
      )}

      {!isDemoOnly && students.length === 0 && (
        <p className="text-muted mt-3 text-xs" data-record="true">
          Add students to save a snapshot of the current term, or import an earlier .repota file.
        </p>
      )}

      {/* Storage bounds soft advisory (D8) */}
      {advisory && advisory.level !== "safe" && advisory.message && (
        <div
          role="alert"
          className={`mt-4 flex items-start gap-2 rounded-lg border p-3 text-xs ${
            advisory.level === "critical"
              ? "border-red-200 bg-red-50 text-red-800 dark:border-red-800/70 dark:bg-red-950/45 dark:text-red-200"
              : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/45 dark:text-amber-200"
          }`}
        >
          <AlertTriangle
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              advisory.level === "critical"
                ? "text-red-600 dark:text-red-400"
                : "text-amber-600 dark:text-amber-400"
            }`}
          />
          <p data-record="true">{advisory.message}</p>
        </div>
      )}

      {/* Inline Save Current Term form */}
      {isSaveFormOpen && (
        <div className="border-primary/30 bg-primary/5 mt-4 space-y-2.5 rounded-xl border p-3.5">
          <label
            htmlFor="snapshot-label-input"
            className="text-main block text-xs font-bold"
            data-record="true"
          >
            Snapshot Label
          </label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              id="snapshot-label-input"
              type="text"
              maxLength={120}
              value={draftLabel}
              onChange={(e) => setDraftLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  void handleSaveCurrentSnapshot();
                } else if (e.key === "Escape") {
                  setIsSaveFormOpen(false);
                }
              }}
              placeholder="e.g. JHS 1A • First Term • 2025/2026"
              className="border-border-strong bg-input text-main min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm outline-none focus:ring-1"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSavingSnapshot}
                onClick={() => void handleSaveCurrentSnapshot()}
                data-record="true"
                className="bg-primary hover:bg-primary/90 rounded-lg px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {isSavingSnapshot ? "Saving..." : "Save Snapshot"}
              </button>
              <button
                type="button"
                disabled={isSavingSnapshot}
                onClick={() => setIsSaveFormOpen(false)}
                data-record="true"
                className="border-border bg-surface text-secondary hover:bg-subtle rounded-lg border px-3 py-2 text-xs font-bold"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inline Password Unlock for external .repota import */}
      {lockedImport && (
        <div className="mt-4 space-y-2.5 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3.5 dark:border-amber-700/60 dark:bg-amber-950/30">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-300">
            <Lock className="h-4 w-4 shrink-0" />
            <span data-record="true">Password-Protected Backup Import</span>
          </div>
          <p className="text-main truncate text-xs font-semibold">{lockedImport.fileName}</p>
          {lockedImport.hint && (
            <p className="text-muted text-[11px]">Hint: {lockedImport.hint}</p>
          )}
          {lockedImport.error && (
            <p className="text-xs font-semibold text-red-600 dark:text-red-400">
              {lockedImport.error}
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="password"
              value={lockedImport.password}
              onChange={(e) =>
                setLockedImport((prev) =>
                  prev ? { ...prev, password: e.target.value, error: undefined } : null,
                )
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  void handleUnlockImportedBackup();
                }
              }}
              placeholder="Backup password"
              aria-label="Snapshot import password"
              className="border-border-strong bg-input text-main min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm outline-none focus:ring-1"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={lockedImport.isUnlocking}
                onClick={() => void handleUnlockImportedBackup()}
                data-record="true"
                className="bg-primary hover:bg-primary/90 rounded-lg px-3.5 py-2 text-xs font-bold text-white disabled:opacity-60"
              >
                {lockedImport.isUnlocking ? "Unlocking..." : "Unlock & Save"}
              </button>
              <button
                type="button"
                onClick={() => setLockedImport(null)}
                data-record="true"
                className="border-border bg-surface text-secondary hover:bg-subtle rounded-lg border px-3 py-2 text-xs font-bold"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scope, Year & Search Filter Bar */}
      {showFilterToolbar && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {showClassFilter && (
              <>
                <button
                  type="button"
                  onClick={() => setScopeFilter("all")}
                  aria-pressed={activeFilter === "all"}
                  data-record="true"
                  className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                    activeFilter === "all"
                      ? "bg-primary text-white"
                      : "bg-subtle text-secondary hover:text-main"
                  }`}
                >
                  All ({snapshots.length})
                </button>
                <button
                  type="button"
                  onClick={() => setScopeFilter("this_class")}
                  aria-pressed={activeFilter === "this_class"}
                  data-record="true"
                  className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                    activeFilter === "this_class"
                      ? "bg-primary text-white"
                      : "bg-subtle text-secondary hover:text-main"
                  }`}
                >
                  This Class ({classScopedCount})
                </button>
              </>
            )}

            {availableYears.length > 1 && (
              <select
                aria-label="Filter snapshots by academic year"
                value={effectiveYearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="border-border-strong bg-input text-main rounded-lg border px-2.5 py-1.5 text-xs font-semibold outline-none focus:ring-1"
              >
                <option value="all">All Years</option>
                {availableYears.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            )}
          </div>

          {snapshots.length > COMPACT_SNAPSHOT_LIMIT && (
            <div className="relative min-w-0 sm:w-64">
              <Search className="text-muted pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search term snapshots"
                placeholder="Filter by class, term, or label..."
                className="border-border-strong bg-input text-main placeholder:text-muted w-full rounded-lg border py-1.5 pr-3 pl-8 text-xs outline-none focus:ring-1"
              />
            </div>
          )}
        </div>
      )}

      {/* Snapshot List */}
      <div
        className={`mt-4 space-y-2.5 ${
          displayedSnapshots.length > COMPACT_SNAPSHOT_LIMIT
            ? "max-h-[440px] overflow-y-auto pr-1"
            : ""
        }`}
      >
        {isLoadingIndex ? (
          <p className="text-muted text-xs" data-record="true">
            Loading saved term snapshots...
          </p>
        ) : visibleSnapshots.length === 0 ? (
          <div className="border-border bg-subtle/40 rounded-xl border border-dashed p-4 text-center">
            <p className="text-secondary text-xs font-semibold" data-record="true">
              {snapshots.length === 0
                ? "No saved term snapshots yet."
                : isSearchActive || effectiveYearFilter !== "all"
                  ? "No snapshots match the current filter."
                  : "No snapshots linked to this class yet."}
            </p>
            <p className="text-muted mt-1 text-[11px]" data-record="true">
              {snapshots.length === 0
                ? "Save the current term before clearing scores, or import a past .repota file directly into Term History."
                : isSearchActive || effectiveYearFilter !== "all"
                  ? "Try clearing the search or year filter."
                  : "Save this class's current term or switch to All to view other classes."}
            </p>
            {(isSearchActive || effectiveYearFilter !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setYearFilter("all");
                }}
                data-record="true"
                className="text-primary-text mt-2 text-xs font-bold hover:underline"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          displayedSnapshots.map((meta) => {
            const isEditingThis = editingId === meta.id;
            const isComparingThis = activeBaselineSnapshotId === meta.id;

            return (
              <div
                key={meta.id}
                className={`rounded-xl border p-3.5 transition-colors ${
                  isComparingThis
                    ? "border-primary bg-primary/5 dark:bg-primary/10"
                    : "border-border bg-subtle/40"
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    {isEditingThis ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          maxLength={120}
                          value={editingLabel}
                          aria-label="Rename snapshot label"
                          onChange={(e) => setEditingLabel(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              void commitRename();
                            } else if (e.key === "Escape") {
                              setEditingId(null);
                            }
                          }}
                          className="border-border-strong bg-input text-main min-w-0 flex-1 rounded-lg border px-2.5 py-1.5 text-sm font-semibold outline-none focus:ring-1"
                        />
                        <button
                          type="button"
                          disabled={isRenaming}
                          onClick={() => void commitRename()}
                          aria-label="Save snapshot name"
                          className="bg-primary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span data-record="true">Save</span>
                        </button>
                        <button
                          type="button"
                          disabled={isRenaming}
                          onClick={() => setEditingId(null)}
                          aria-label="Cancel rename"
                          className="border-border bg-surface text-secondary inline-flex items-center rounded-lg border p-1.5 text-xs font-bold"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-main truncate text-sm font-bold">{meta.label}</p>
                        {meta.isDemo && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            Demo
                          </span>
                        )}
                        {meta.source === "import" && (
                          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                            Imported
                          </span>
                        )}
                        {meta.source === "rollover" && (
                          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                            Rollover
                          </span>
                        )}
                      </div>
                    )}

                    <p className="text-muted mt-1 text-xs">
                      {meta.className} &bull; {meta.term} &bull; {meta.academicYear} &bull;{" "}
                      {meta.level} &bull; {meta.summary.totalStudents} student
                      {meta.summary.totalStudents === 1 ? "" : "s"} &bull; Avg{" "}
                      {meta.summary.averageScore.toFixed(1)}% &bull; Pass {meta.summary.passRate}%
                      {meta.summary.meanAggregate !== null
                        ? ` · Agg ${meta.summary.meanAggregate.toFixed(1)}`
                        : ""}{" "}
                      &bull; {formatSnapshotSize(meta.approxBytes)}
                    </p>
                  </div>

                  <div data-no-print="true" className="flex flex-wrap items-center gap-1.5">
                    {onSelectSnapshot && (
                      <button
                        type="button"
                        disabled={loadingCompareId === meta.id}
                        onClick={() => void handleCompareSnapshot(meta)}
                        data-record="true"
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                          isComparingThis
                            ? "bg-primary text-white"
                            : "border-border-strong bg-surface text-primary-text hover:bg-subtle border"
                        }`}
                      >
                        <GitCompareArrows className="h-3.5 w-3.5" />
                        <span>
                          {loadingCompareId === meta.id
                            ? "Loading..."
                            : isComparingThis
                              ? "Comparing"
                              : "Compare"}
                        </span>
                      </button>
                    )}

                    {!isEditingThis && (
                      <button
                        type="button"
                        disabled={isStorageLocked}
                        onClick={() => startRename(meta)}
                        aria-label={`Rename ${meta.label}`}
                        className="border-border bg-surface text-secondary hover:bg-subtle inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span data-record="true">Rename</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isStorageLocked}
                      onClick={() => setPendingDeleteMeta(meta)}
                      aria-label={`Delete ${meta.label}`}
                      className="border-border bg-surface text-secondary hover:bg-subtle inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span data-record="true">Delete</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {visibleSnapshots.length > COMPACT_SNAPSHOT_LIMIT && !isSearchActive && (
        <div data-no-print="true" className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => setShowAllSnapshots((prev) => !prev)}
            data-record="true"
            className="border-border-strong bg-surface text-primary-text hover:bg-subtle inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-bold transition"
          >
            {showAllSnapshots ? (
              <>
                <span>Show fewer</span>
                <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                <span>Show all {visibleSnapshots.length} snapshots</span>
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(pendingDeleteMeta)}
        onClose={() => {
          if (!isDeleting) setPendingDeleteMeta(null);
        }}
        onConfirm={() => void confirmDelete()}
        title="Delete Term Snapshot?"
        message={
          pendingDeleteMeta
            ? `Delete "${pendingDeleteMeta.label}" from Term History? Your active class data will not be affected.`
            : ""
        }
        confirmText={isDeleting ? "Deleting..." : "Delete Snapshot"}
        isDangerous={true}
      />
    </section>
  );
}
