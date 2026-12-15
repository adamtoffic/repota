import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { sanitizeFilenamePart } from "./compareShared";

interface MultiTermTrendsViewProps {
  students: StudentRecord[];
  settings: SchoolSettings;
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
  showToast,
}: MultiTermTrendsViewProps) {
  const workspace = useOptionalSchoolWorkspace();
  const activeClassId = workspace?.activeClassId;

  const [snapshots, setSnapshots] = useState<TermSnapshotMeta[]>([]);
  const [isLoadingIndex, setIsLoadingIndex] = useState(true);
  const [selectedSnapshotIds, setSelectedSnapshotIds] = useState<string[] | null>(null);
  const [includeCurrentTerm, setIncludeCurrentTerm] = useState(true);
  const [payloadCache, setPayloadCache] = useState<Record<string, TermSnapshotPayload>>({});
  const [manualLinks, setManualLinks] = useState<MultiTermManualLink[]>([]);
  const [modeOverride, setModeOverride] = useState<ComparisonMode>("auto");
  const [excludeDemoStudents, setExcludeDemoStudents] = useState(false);
  const [includePendingStudents, setIncludePendingStudents] = useState(false);
  const [selectedTrackKey, setSelectedTrackKey] = useState<string | null>(null);
  const lastTrackedViewKeyRef = useRef<string | null>(null);

  // Reset class-scoped multi-term state cleanly if activeClassId changes
  const [prevClassId, setPrevClassId] = useState<string | undefined>(activeClassId);
  if (activeClassId !== prevClassId) {
    setPrevClassId(activeClassId);
    setSelectedSnapshotIds(null);
    setManualLinks([]);
    setModeOverride("auto");
    setExcludeDemoStudents(false);
    setIncludePendingStudents(false);
    setSelectedTrackKey(null);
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
    if (selectedSnapshotIds === null) {
      return isLoadingIndex
        ? []
        : pickDefaultSnapshotIds(snapshots, activeClassId, settings.level);
    }
    return selectedSnapshotIds.filter((id) => validIds.has(id));
  }, [activeClassId, isLoadingIndex, selectedSnapshotIds, settings.level, snapshots]);

  const metaById = useMemo(
    () => new Map(snapshots.map((s) => [s.id, s])),
    [snapshots],
  );

  // Determine which selected snapshot payloads still need loading
  const missingMetas = useMemo(
    () =>
      effectiveSelectedIds
        .map((id) => metaById.get(id))
        .filter((meta): meta is TermSnapshotMeta =>
          meta ? !payloadCache[getCacheKey(meta)] : false,
        ),
    [effectiveSelectedIds, metaById, payloadCache],
  );

  useEffect(() => {
    if (missingMetas.length === 0) return;
    let cancelled = false;

    void Promise.all(
      missingMetas.map(async (meta) => {
        const payload = await loadTermSnapshotPayload(meta.id);
        return { key: getCacheKey(meta), payload };
      }),
    ).then((loaded) => {
      if (cancelled) return;
      setPayloadCache((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const item of loaded) {
          if (item.payload && !next[item.key]) {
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

    if (includeCurrentTerm) {
      inputs.push({
        id: "__current__",
        sourceKind: "current",
        students: students.map(stripDerivedStudentFields),
        settings,
      });
    }

    return inputs;
  }, [effectiveSelectedIds, includeCurrentTerm, metaById, payloadCache, settings, students]);

  const trajectoryResult = useMemo(() => {
    if (checkpointInputs.length < 2) return null;
    return buildMultiTermTrajectory(checkpointInputs, {
      mode: modeOverride,
      manualLinks,
      excludeDemoStudents,
      includePendingStudents,
    });
  }, [
    checkpointInputs,
    excludeDemoStudents,
    includePendingStudents,
    manualLinks,
    modeOverride,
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
    setSelectedSnapshotIds((prev) => {
      const base =
        prev ?? pickDefaultSnapshotIds(snapshots, activeClassId, settings.level);
      if (base.includes(snapshotId)) {
        return base.filter((id) => id !== snapshotId);
      }
      if (base.length >= MAX_TRAJECTORY_SNAPSHOTS) {
        return base;
      }
      return [...base, snapshotId];
    });
  };

  const handleSelectLatestForClass = () => {
    setSelectedSnapshotIds(
      pickDefaultSnapshotIds(snapshots, activeClassId, settings.level),
    );
  };

  const handleClearSelection = () => {
    setSelectedSnapshotIds([]);
    setSelectedTrackKey(null);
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
        includeCurrentTerm={includeCurrentTerm}
        isLoadingPayloads={missingMetas.length > 0}
        excludeDemoStudents={excludeDemoStudents}
        result={trajectoryResult}
        onToggleSnapshot={handleToggleSnapshot}
        onSelectLatestForClass={handleSelectLatestForClass}
        onClearSelection={handleClearSelection}
        onToggleIncludeCurrent={setIncludeCurrentTerm}
        onModeOverrideChange={setModeOverride}
        onExcludeDemoChange={setExcludeDemoStudents}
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
            manualLinks={manualLinks}
            onManualLinksChange={setManualLinks}
            includePendingStudents={includePendingStudents}
            onIncludePendingChange={setIncludePendingStudents}
            showToast={showToast}
          />
        </>
      )}
    </>
  );
}
