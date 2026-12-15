import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useOptionalSchoolWorkspace } from "../../../hooks/useSchoolData";
import type {
  SchoolSettings,
  StudentRecord,
  TermSnapshotMeta,
  TermSnapshotPayload,
} from "../../../types";
import { captureEvent } from "../../../utils/analytics";
import { stripDerivedStudentFields } from "../../../utils/studentSanitizer";
import {
  buildMultiTermTrajectory,
  exportMultiTermTrajectoryCSV,
  MAX_TRAJECTORY_SNAPSHOTS,
  type ComparisonMode,
  type MultiTermCheckpointInput,
  type MultiTermManualLink,
} from "../../../utils/termComparison";
import {
  loadTermSnapshotIndex,
  loadTermSnapshotPayload,
  subscribeToSnapshotChanges,
} from "../../../utils/termSnapshots";
import { MultiTermOverviewSection } from "./MultiTermOverviewSection";
import { MultiTermSelectorCard } from "./MultiTermSelectorCard";
import { MultiTermStudentSection } from "./MultiTermStudentSection";
import { MultiTermSubjectTrendsSection } from "./MultiTermSubjectTrendsSection";
import {
  DEFAULT_MULTI_TERM_STATE,
  sanitizeFilenamePart,
  type MultiTermCompareState,
} from "./compareShared";

interface MultiTermTrendsViewProps {
  students: StudentRecord[];
  settings: SchoolSettings;
  state?: MultiTermCompareState;
  onStateChange?: Dispatch<SetStateAction<MultiTermCompareState>>;
  showToast: (message: string, type?: "success" | "error" | "info") => void;
}

function getCacheKey(meta: TermSnapshotMeta): string {
  return `${meta.id}:${meta.updatedAt}`;
}

function pickDefaultSnapshotIds(
  snapshots: TermSnapshotMeta[],
  activeClassId: string | undefined,
  level: SchoolSettings["level"],
): string[] {
  const sameClass = activeClassId
    ? snapshots.filter((s) => s.classId === activeClassId)
    : [];
  const pool =
    sameClass.length > 0 ? sameClass : snapshots.filter((s) => s.level === level);
  return pool.slice(0, Math.min(5, MAX_TRAJECTORY_SNAPSHOTS)).map((s) => s.id);
}

export function MultiTermTrendsView({
  students,
  settings,
  state: controlledState,
  onStateChange: controlledOnStateChange,
  showToast,
}: MultiTermTrendsViewProps) {
  const workspace = useOptionalSchoolWorkspace();
  const activeClassId = workspace?.activeClassId;

  const [internalState, setInternalState] = useState<MultiTermCompareState>(
    DEFAULT_MULTI_TERM_STATE,
  );
  const state = controlledState ?? internalState;
  const setState = controlledOnStateChange ?? setInternalState;

  const [snapshots, setSnapshots] = useState<TermSnapshotMeta[]>([]);
  const [isLoadingIndex, setIsLoadingIndex] = useState(true);
  // `null` records a missing/corrupted payload so failed loads settle cleanly instead of looping
  const [payloadCache, setPayloadCache] = useState<Record<string, TermSnapshotPayload | null>>({});
  const [selectedTrackKey, setSelectedTrackKey] = useState<string | null>(null);
  const lastTrackedViewKeyRef = useRef<string | null>(null);

  // Reset class-scoped multi-term selection if activeClassId changes while mounted
  const [prevClassId, setPrevClassId] = useState<string | undefined>(activeClassId);
  if (activeClassId !== prevClassId) {
    setPrevClassId(activeClassId);
    setSelectedTrackKey(null);
    if (!controlledState) {
      setInternalState(DEFAULT_MULTI_TERM_STATE);
    }
  }

  const refreshIndex = useCallback(async () => {
    try {
      const index = await loadTermSnapshotIndex();
      setSnapshots(index.snapshots);
    } finally {
      setIsLoadingIndex(false);
    }
  }, []);

  useEffect(() => {
    void refreshIndex();
    return subscribeToSnapshotChanges(() => {
      void refreshIndex();
    });
  }, [refreshIndex]);

  const effectiveSelectedIds = useMemo(() => {
    const validIds = new Set(snapshots.map((s) => s.id));
    if (state.selectedSnapshotIds === null) {
      return isLoadingIndex
        ? []
        : pickDefaultSnapshotIds(snapshots, activeClassId, settings.level);
    }
    return state.selectedSnapshotIds.filter((id) => validIds.has(id));
  }, [activeClassId, isLoadingIndex, settings.level, snapshots, state.selectedSnapshotIds]);

  const metaById = useMemo(
    () => new Map(snapshots.map((s) => [s.id, s])),
    [snapshots],
  );

  // Determine which selected snapshot payloads have not yet settled in payloadCache
  const missingMetas = useMemo(
    () =>
      effectiveSelectedIds
        .map((id) => metaById.get(id))
        .filter((meta): meta is TermSnapshotMeta =>
          meta ? !Object.prototype.hasOwnProperty.call(payloadCache, getCacheKey(meta)) : false,
        ),
    [effectiveSelectedIds, metaById, payloadCache],
  );

  useEffect(() => {
    if (missingMetas.length === 0) return;
    let cancelled = false;

    void Promise.all(
      missingMetas.map(async (meta) => {
        try {
          const payload = await loadTermSnapshotPayload(meta.id);
          return { key: getCacheKey(meta), payload: payload ?? null };
        } catch {
          return { key: getCacheKey(meta), payload: null };
        }
      }),
    ).then((loaded) => {
      if (cancelled) return;
      setPayloadCache((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const item of loaded) {
          if (!Object.prototype.hasOwnProperty.call(next, item.key)) {
            next[item.key] = item.payload;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [missingMetas]);

  const failedSnapshotMetas = useMemo(
    () =>
      effectiveSelectedIds
        .map((id) => metaById.get(id))
        .filter((meta): meta is TermSnapshotMeta =>
          meta ? payloadCache[getCacheKey(meta)] === null : false,
        ),
    [effectiveSelectedIds, metaById, payloadCache],
  );

  const checkpointInputs = useMemo<MultiTermCheckpointInput[]>(() => {
    const inputs: MultiTermCheckpointInput[] = [];

    for (const id of effectiveSelectedIds) {
      const meta = metaById.get(id);
      if (!meta) continue;
      const payload = payloadCache[getCacheKey(meta)];
      if (!payload) continue;
      inputs.push({
        id: meta.id,
        label: meta.label,
        sourceKind: "snapshot",
        createdAt: meta.createdAt,
        students: payload.students,
        settings: payload.settings,
      });
    }

    if (state.includeCurrentTerm) {
      inputs.push({
        id: "__current__",
        sourceKind: "current",
        students: students.map(stripDerivedStudentFields),
        settings,
      });
    }

    return inputs;
  }, [
    effectiveSelectedIds,
    metaById,
    payloadCache,
    settings,
    state.includeCurrentTerm,
    students,
  ]);

  const trajectoryResult = useMemo(() => {
    if (checkpointInputs.length < 2) return null;
    return buildMultiTermTrajectory(checkpointInputs, {
      mode: state.modeOverride,
      manualLinks: state.manualLinks,
      excludeDemoStudents: state.excludeDemoStudents,
      includePendingStudents: state.includePendingStudents,
    });
  }, [
    checkpointInputs,
    state.excludeDemoStudents,
    state.includePendingStudents,
    state.manualLinks,
    state.modeOverride,
  ]);

  // Emit deduped zero-PII view telemetry whenever a multi-term trajectory renders
  useEffect(() => {
    if (!trajectoryResult) return;
    const key = `${trajectoryResult.checkpoints.map((c) => c.id).join(",")}|${trajectoryResult.effectiveMode}`;
    if (lastTrackedViewKeyRef.current === key) return;
    lastTrackedViewKeyRef.current = key;
    captureEvent("Class_Tool_Used", {
      tool: "multi_term_trends_viewed",
      checkpoints_count: trajectoryResult.checkpoints.length,
      comparison_mode: trajectoryResult.effectiveMode,
      school_level: settings.level || "unknown",
    });
  }, [settings.level, trajectoryResult]);

  const handleToggleSnapshot = (snapshotId: string) => {
    setState((prev) => {
      const base =
        prev.selectedSnapshotIds ??
        pickDefaultSnapshotIds(snapshots, activeClassId, settings.level);
      const nextIds = base.includes(snapshotId)
        ? base.filter((id) => id !== snapshotId)
        : base.length >= MAX_TRAJECTORY_SNAPSHOTS
          ? base
          : [...base, snapshotId];
      return { ...prev, selectedSnapshotIds: nextIds };
    });
  };

  const handleSelectLatestForClass = () => {
    setState((prev) => ({
      ...prev,
      selectedSnapshotIds: pickDefaultSnapshotIds(snapshots, activeClassId, settings.level),
    }));
  };

  const handleClearSelection = () => {
    setSelectedTrackKey(null);
    setState((prev) => ({ ...prev, selectedSnapshotIds: [] }));
  };

  const handleDeselectUnavailable = () => {
    const failedIds = new Set(failedSnapshotMetas.map((m) => m.id));
    setState((prev) => ({
      ...prev,
      selectedSnapshotIds: effectiveSelectedIds.filter((id) => !failedIds.has(id)),
    }));
  };

  const handleToggleIncludeCurrent = (includeCurrentTerm: boolean) => {
    setState((prev) => ({ ...prev, includeCurrentTerm }));
  };

  const handleModeOverrideChange = (modeOverride: ComparisonMode) => {
    setState((prev) => ({ ...prev, modeOverride }));
  };

  const handleExcludeDemoChange = (excludeDemoStudents: boolean) => {
    setState((prev) => ({ ...prev, excludeDemoStudents }));
  };

  const handleIncludePendingChange = (includePendingStudents: boolean) => {
    setState((prev) => ({ ...prev, includePendingStudents }));
  };

  const handleManualLinksChange = (manualLinks: MultiTermManualLink[]) => {
    setState((prev) => ({ ...prev, manualLinks }));
  };

  const handleExportCsv = () => {
    if (!trajectoryResult) return;
    try {
      const classPart = sanitizeFilenamePart(settings.className || "Class") || "Class";
      const datePart = new Date().toISOString().split("T")[0];
      const fileName = `Trends_${classPart}_${datePart}.csv`;
      exportMultiTermTrajectoryCSV(trajectoryResult, fileName);
      showToast("Multi-term trends exported as CSV", "success");
      captureEvent("Class_Tool_Used", {
        tool: "multi_term_trends_csv_export",
        checkpoints_count: trajectoryResult.checkpoints.length,
        students_count: students.length,
        school_level: settings.level || "unknown",
      });
    } catch (err) {
      console.error("Multi-term trends CSV export failed:", err);
      showToast("Failed to export trends CSV", "error");
    }
  };

  return (
    <>
      <MultiTermSelectorCard
        snapshots={snapshots}
        isLoadingIndex={isLoadingIndex}
        activeClassId={activeClassId}
        currentSettings={settings}
        currentStudentsCount={students.length}
        selectedSnapshotIds={effectiveSelectedIds}
        includeCurrentTerm={state.includeCurrentTerm}
        isLoadingPayloads={missingMetas.length > 0}
        failedSnapshotLabels={failedSnapshotMetas.map((m) => m.label)}
        excludeDemoStudents={state.excludeDemoStudents}
        result={trajectoryResult}
        onToggleSnapshot={handleToggleSnapshot}
        onSelectLatestForClass={handleSelectLatestForClass}
        onClearSelection={handleClearSelection}
        onDeselectUnavailable={handleDeselectUnavailable}
        onToggleIncludeCurrent={handleToggleIncludeCurrent}
        onModeOverrideChange={handleModeOverrideChange}
        onExcludeDemoChange={handleExcludeDemoChange}
        onExportCsv={handleExportCsv}
      />

      {trajectoryResult && (
        <>
          <MultiTermOverviewSection result={trajectoryResult} />
          <MultiTermSubjectTrendsSection result={trajectoryResult} />
          <MultiTermStudentSection
            result={trajectoryResult}
            selectedTrackKey={selectedTrackKey}
            onSelectTrackKey={setSelectedTrackKey}
            manualLinks={state.manualLinks}
            onManualLinksChange={handleManualLinksChange}
            includePendingStudents={state.includePendingStudents}
            onIncludePendingChange={handleIncludePendingChange}
            showToast={showToast}
          />
        </>
      )}
    </>
  );
}
