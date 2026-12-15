import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CalendarRange,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Info,
  Sparkles,
} from "lucide-react";
import type { SchoolSettings, TermSnapshotMeta } from "../../../types";
import {
  MAX_TRAJECTORY_SNAPSHOTS,
  type ComparisonMode,
  type MultiTermTrajectoryResult,
} from "../../../utils/termComparison";
import { TermHistoryPanel } from "../../settings/TermHistoryPanel";
import { Card } from "../../ui/Card";

interface MultiTermSelectorCardProps {
  snapshots: TermSnapshotMeta[];
  isLoadingIndex: boolean;
  activeClassId?: string;
  currentSettings: SchoolSettings;
  currentStudentsCount: number;
  selectedSnapshotIds: string[];
  includeCurrentTerm: boolean;
  isLoadingPayloads: boolean;
  failedSnapshotLabels?: string[];
  excludeDemoStudents: boolean;
  result: MultiTermTrajectoryResult | null;
  onToggleSnapshot: (snapshotId: string) => void;
  onSelectLatestForClass: () => void;
  onClearSelection: () => void;
  onDeselectUnavailable?: () => void;
  onToggleIncludeCurrent: (include: boolean) => void;
  onModeOverrideChange: (mode: ComparisonMode) => void;
  onExcludeDemoChange: (exclude: boolean) => void;
  onExportCsv: () => void;
}

export function MultiTermSelectorCard({
  snapshots,
  isLoadingIndex,
  activeClassId,
  currentSettings,
  currentStudentsCount,
  selectedSnapshotIds,
  includeCurrentTerm,
  isLoadingPayloads,
  failedSnapshotLabels = [],
  excludeDemoStudents,
  result,
  onToggleSnapshot,
  onSelectLatestForClass,
  onClearSelection,
  onDeselectUnavailable,
  onToggleIncludeCurrent,
  onModeOverrideChange,
  onExcludeDemoChange,
  onExportCsv,
}: MultiTermSelectorCardProps) {
  const [scopeFilter, setScopeFilter] = useState<"all" | "this_class">("all");
  const [managerExpandedOverride, setManagerExpandedOverride] = useState<boolean | null>(null);

  const classRelevantCount = useMemo(
    () =>
      activeClassId
        ? snapshots.filter((s) => s.classId === activeClassId).length
        : snapshots.length,
    [activeClassId, snapshots],
  );
  const shouldAutoExpandManager =
    !isLoadingIndex && (snapshots.length < 2 || classRelevantCount < 2);
  const isManagerExpanded = managerExpandedOverride ?? shouldAutoExpandManager;

  const hasOtherClassSnapshots = useMemo(
    () => Boolean(activeClassId && snapshots.some((s) => s.classId !== activeClassId)),
    [activeClassId, snapshots],
  );
  const effectiveScopeFilter = hasOtherClassSnapshots ? scopeFilter : "all";

  const visibleSnapshots = useMemo(() => {
    if (effectiveScopeFilter === "this_class" && activeClassId) {
      return snapshots.filter((s) => s.classId === activeClassId);
    }
    return snapshots;
  }, [activeClassId, effectiveScopeFilter, snapshots]);

  const selectedSet = useMemo(() => new Set(selectedSnapshotIds), [selectedSnapshotIds]);
  const totalSelectedCount = selectedSnapshotIds.length + (includeCurrentTerm ? 1 : 0);
  const atSnapshotCap = selectedSnapshotIds.length >= MAX_TRAJECTORY_SNAPSHOTS;

  const classLabel = currentSettings.className?.trim() || "Current Class";

  return (
    <div className="space-y-4">
      <Card padding="md" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-indigo-100 p-2.5 dark:bg-indigo-950/60">
              <CalendarRange className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div>
              <h2 data-record="true" className="text-main text-base font-bold sm:text-lg">
                Multi-Term &amp; Mock Trajectory
              </h2>
              <p data-record="true" className="text-muted mt-0.5 text-xs sm:text-sm">
                Select 2 to {MAX_TRAJECTORY_SNAPSHOTS} saved term snapshots alongside your active
                term to plot chronological performance curves and student trajectories.
              </p>
            </div>
          </div>

          <div data-no-print="true" className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setManagerExpandedOverride(!isManagerExpanded)}
              aria-expanded={isManagerExpanded}
              data-record="true"
              className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold transition sm:min-h-0"
            >
              <Archive className="h-3.5 w-3.5" />
              <span>{isManagerExpanded ? "Hide Snapshot Manager" : "Manage / Import Snapshots"}</span>
              {isManagerExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
            {result && (
              <button
                type="button"
                data-no-print="true"
                onClick={onExportCsv}
                data-record="true"
                className="bg-primary hover:bg-primary/90 inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold text-white shadow-xs transition sm:min-h-0"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Export Trends CSV</span>
              </button>
            )}
          </div>
        </div>

        {/* Include Current Term + Quick Actions */}
        <div className="border-border bg-subtle/40 flex flex-col gap-2.5 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex cursor-pointer items-center gap-2.5 text-xs">
            <input
              type="checkbox"
              checked={includeCurrentTerm}
              onChange={(e) => onToggleIncludeCurrent(e.target.checked)}
              className="accent-primary h-4 w-4 shrink-0 rounded"
            />
            <span>
              <span data-record="true" className="text-main font-bold">
                Include Current Class
              </span>{" "}
              <span className="text-muted">
                ({classLabel} &bull; {currentSettings.term} &bull; {currentSettings.academicYear}{" "}
                &bull; {currentStudentsCount} students)
              </span>
            </span>
          </label>

          {snapshots.length > 0 && (
            <div data-no-print="true" className="flex flex-wrap items-center gap-2">
              {hasOtherClassSnapshots && (
                <div
                  role="group"
                  aria-label="Filter snapshots by class"
                  className="border-border bg-surface inline-flex rounded-lg border p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setScopeFilter("all")}
                    aria-pressed={effectiveScopeFilter === "all"}
                    data-record="true"
                    className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                      effectiveScopeFilter === "all"
                        ? "bg-primary text-white"
                        : "text-secondary hover:text-main"
                    }`}
                  >
                    All ({snapshots.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopeFilter("this_class")}
                    aria-pressed={effectiveScopeFilter === "this_class"}
                    data-record="true"
                    className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                      effectiveScopeFilter === "this_class"
                        ? "bg-primary text-white"
                        : "text-secondary hover:text-main"
                    }`}
                  >
                    This Class
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={onSelectLatestForClass}
                data-record="true"
                className="border-border-strong bg-surface text-primary-text hover:bg-subtle rounded-lg border px-2.5 py-1.5 text-xs font-bold transition"
              >
                Auto-Pick Recent
              </button>
              {selectedSnapshotIds.length > 0 && (
                <button
                  type="button"
                  onClick={onClearSelection}
                  data-record="true"
                  className="border-border bg-surface text-secondary hover:bg-subtle rounded-lg border px-2.5 py-1.5 text-xs font-bold transition"
                >
                  Clear
                </button>
              )}
            </div>
          )}
        </div>

        {/* Saved Snapshot Checkboxes */}
        {isLoadingIndex ? (
          <p data-record="true" className="text-muted text-xs">
            Loading saved term snapshots...
          </p>
        ) : snapshots.length === 0 ? (
          <div className="border-border bg-subtle/40 rounded-xl border border-dashed p-5 text-center">
            <Sparkles className="text-primary-text mx-auto mb-2 h-6 w-6" />
            <p data-record="true" className="text-main text-sm font-bold">
              No Saved Term Snapshots Yet
            </p>
            <p data-record="true" className="text-muted mx-auto mt-1 max-w-lg text-xs">
              Save at least 1 past term snapshot (or 2+ snapshots for 3-point curves) below, or
              import earlier .repota backups into Term History to unlock Multi-Term Trends.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span data-record="true" className="text-secondary flex items-center gap-1.5 font-bold">
                <CheckSquare className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>
                  Select Saved Snapshots ({selectedSnapshotIds.length}/{MAX_TRAJECTORY_SNAPSHOTS})
                </span>
              </span>
              {atSnapshotCap && (
                <span data-record="true" className="text-muted text-[11px]">
                  Maximum {MAX_TRAJECTORY_SNAPSHOTS} saved snapshots selected. Uncheck one to swap.
                </span>
              )}
            </div>

            <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {visibleSnapshots.map((meta) => {
                const isSelected = selectedSet.has(meta.id);
                const isDisabled = !isSelected && atSnapshotCap;
                return (
                  <label
                    key={meta.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 text-xs transition ${
                      isSelected
                        ? "border-primary bg-primary/5 dark:bg-primary/10"
                        : isDisabled
                          ? "border-border bg-subtle/30 cursor-not-allowed opacity-55"
                          : "border-border bg-subtle/30 hover:border-border-strong"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={isDisabled}
                      onChange={() => onToggleSnapshot(meta.id)}
                      aria-label={`Include snapshot ${meta.label}`}
                      className="accent-primary mt-0.5 h-4 w-4 shrink-0 rounded"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-main truncate font-bold">{meta.label}</p>
                      <p className="text-muted mt-0.5 truncate text-[11px]">
                        {meta.term} &bull; {meta.academicYear} &bull; {meta.summary.totalStudents}{" "}
                        students &bull; Avg {meta.summary.averageScore.toFixed(1)}%
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Chronological Timeline Strip */}
        {result && result.checkpoints.length >= 2 && (
          <div className="border-border flex flex-wrap items-center gap-1.5 border-t pt-3 text-xs">
            <span data-record="true" className="text-muted mr-1 font-bold">
              Timeline:
            </span>
            {result.checkpoints.map((cp, idx) => (
              <div key={cp.id} className="inline-flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    cp.sourceKind === "current"
                      ? "bg-primary/15 text-primary-text"
                      : "bg-subtle text-main border-border border"
                  }`}
                >
                  <span>{cp.shortLabel}</span>
                  {cp.sourceKind === "current" && (
                    <span data-record="true" className="opacity-80">
                      (Current)
                    </span>
                  )}
                </span>
                {idx < result.checkpoints.length - 1 && (
                  <ArrowRight className="text-muted h-3 w-3 shrink-0" />
                )}
              </div>
            ))}
          </div>
        )}

        {/* Minimum-checkpoint / failed-load / 2-checkpoint guidance */}
        {isLoadingPayloads && (
          <p data-record="true" className="text-muted text-xs">
            Loading selected snapshot data...
          </p>
        )}

        {failedSnapshotLabels.length > 0 && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <span data-record="true">
                  Could not read {failedSnapshotLabels.length} selected snapshot
                  {failedSnapshotLabels.length === 1 ? "" : "s"} from storage:
                </span>{" "}
                {failedSnapshotLabels.join(", ")}.
              </span>
            </div>
            {onDeselectUnavailable && (
              <button
                type="button"
                onClick={onDeselectUnavailable}
                data-record="true"
                className="border-amber-300 bg-white/80 text-amber-900 hover:bg-white shrink-0 rounded-lg border px-2.5 py-1 text-xs font-bold dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-100"
              >
                Deselect unavailable
              </button>
            )}
          </div>
        )}

        {!isLoadingIndex && snapshots.length > 0 && totalSelectedCount < 2 && (
          <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900 dark:border-blue-800/70 dark:bg-blue-950/40 dark:text-blue-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span data-record="true">
              Select at least 2 checkpoints (for example, 1 or more saved snapshots plus your
              current class) to plot trajectory lines.
            </span>
          </div>
        )}

        {result && result.checkpoints.length === 2 && (
          <div className="flex items-start gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-900 dark:border-indigo-800/70 dark:bg-indigo-950/35 dark:text-indigo-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span data-record="true">
              Showing a 2-checkpoint trajectory. Select 1 or more additional saved snapshots for
              full 3+ term trend curves.
            </span>
          </div>
        )}

        {/* Mode Switcher & Demo Exclusion */}
        {result && (
          <div
            data-no-print="true"
            className="border-border flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span data-record="true" className="text-muted text-xs font-bold">
                Comparison Mode:
              </span>
              <div
                role="group"
                aria-label="Multi-term comparison mode"
                className="border-border bg-subtle inline-flex rounded-lg border p-0.5"
              >
                <button
                  type="button"
                  onClick={() => onModeOverrideChange("longitudinal")}
                  aria-pressed={result.effectiveMode === "longitudinal"}
                  data-record="true"
                  className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                    result.effectiveMode === "longitudinal"
                      ? "bg-primary text-white shadow-xs"
                      : "text-secondary hover:text-main"
                  }`}
                >
                  Longitudinal (Same Cohort)
                </button>
                <button
                  type="button"
                  onClick={() => onModeOverrideChange("aggregate")}
                  aria-pressed={result.effectiveMode === "aggregate"}
                  data-record="true"
                  className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                    result.effectiveMode === "aggregate"
                      ? "bg-primary text-white shadow-xs"
                      : "text-secondary hover:text-main"
                  }`}
                >
                  Class / YoY Aggregate
                </button>
              </div>
            </div>

            {(result.hasMixedDemoAndReal || excludeDemoStudents) && (
              <label className="text-secondary flex cursor-pointer items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={excludeDemoStudents}
                  onChange={(e) => onExcludeDemoChange(e.target.checked)}
                  className="accent-primary h-4 w-4 rounded"
                />
                <span data-record="true">Exclude demo students</span>
              </label>
            )}
          </div>
        )}
      </Card>

      {/* Collapsible Snapshot Manager */}
      {isManagerExpanded && <TermHistoryPanel variant="analytics" />}
    </div>
  );
}
