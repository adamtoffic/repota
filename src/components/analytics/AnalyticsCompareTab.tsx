import { useMemo, useState } from "react";
import type { SchoolSettings, StudentRecord, TermSnapshotPayload } from "../../types";
import { captureEvent } from "../../utils/analytics";
import { stripDerivedStudentFields } from "../../utils/studentSanitizer";
import {
  compareTermDatasets,
  exportTermComparisonCSV,
  type ComparisonMode,
  type ManualStudentPair,
} from "../../utils/termComparison";
import { parseIncomingBackupContent } from "../backup/backupOperations";
import { TermHistoryPanel } from "../settings/TermHistoryPanel";
import { CompareBaselineLoader } from "./compare/CompareBaselineLoader";
import { CompareCohortSection } from "./compare/CompareCohortSection";
import { CompareMetricsSection } from "./compare/CompareMetricsSection";
import {
  readBrowserFileText,
  sanitizeFilenamePart,
  type LoadedBaselineDataset,
  type LockedBaselineFile,
} from "./compare/compareShared";

export type { LoadedBaselineDataset };

interface AnalyticsCompareTabProps {
  students: StudentRecord[];
  settings: SchoolSettings;
  baseline: LoadedBaselineDataset | null;
  onSetBaseline: (next: LoadedBaselineDataset) => void;
  onClearBaseline: () => void;
  manualPairs: ManualStudentPair[];
  onManualPairsChange: (pairs: ManualStudentPair[]) => void;
  modeOverride: ComparisonMode;
  onModeOverrideChange: (mode: ComparisonMode) => void;
  excludeDemoStudents: boolean;
  onExcludeDemoChange: (exclude: boolean) => void;
  includePendingStudents: boolean;
  onIncludePendingChange: (include: boolean) => void;
  showToast: (message: string, type?: "success" | "error" | "info") => void;
}

export function AnalyticsCompareTab({
  students,
  settings,
  baseline,
  onSetBaseline,
  onClearBaseline,
  manualPairs,
  onManualPairsChange,
  modeOverride,
  onModeOverrideChange,
  excludeDemoStudents,
  onExcludeDemoChange,
  includePendingStudents,
  onIncludePendingChange,
  showToast,
}: AnalyticsCompareTabProps) {
  const [lockedFile, setLockedFile] = useState<LockedBaselineFile | null>(null);

  const comparison = useMemo(() => {
    if (!baseline) return null;
    return compareTermDatasets(
      {
        students: baseline.students,
        settings: baseline.settings,
      },
      {
        students,
        settings,
      },
      {
        mode: modeOverride,
        manualPairs,
        excludeDemoStudents,
        includePendingStudents,
      },
    );
  }, [
    baseline,
    students,
    settings,
    modeOverride,
    manualPairs,
    excludeDemoStudents,
    includePendingStudents,
  ]);

  const applyParsedBaseline = (
    fileName: string,
    validated: Awaited<ReturnType<typeof parseIncomingBackupContent>> & { requiresPassword: false },
  ) => {
    const parsedSettings = validated.validated.settings as unknown as SchoolSettings;
    const parsedStudents = (validated.validated.students as StudentRecord[]).map(
      stripDerivedStudentFields,
    );
    onSetBaseline({
      loadId: crypto.randomUUID(),
      fileName,
      sourceKind: "file",
      students: parsedStudents,
      settings: parsedSettings,
    });
    onManualPairsChange([]);
    onModeOverrideChange("auto");
    onExcludeDemoChange(false);
    onIncludePendingChange(false);
    setLockedFile(null);
  };

  const handleSelectSnapshot = (payload: TermSnapshotPayload) => {
    onSetBaseline({
      loadId: crypto.randomUUID(),
      fileName: payload.meta.label,
      snapshotId: payload.id,
      sourceKind: "snapshot",
      students: payload.students,
      settings: payload.settings,
    });
    onManualPairsChange([]);
    onModeOverrideChange("auto");
    onExcludeDemoChange(false);
    onIncludePendingChange(false);
    setLockedFile(null);
    showToast("Loaded snapshot for comparison.", "success");
  };

  const handleFileSelected = async (file: File) => {
    try {
      const rawText = await readBrowserFileText(file);
      const parsed = await parseIncomingBackupContent(rawText);

      if (parsed.requiresPassword) {
        setLockedFile({
          fileName: file.name,
          rawText,
          hint: parsed.hint,
          password: "",
        });
        showToast("Enter the backup password to load this baseline.", "info");
        return;
      }

      applyParsedBaseline(file.name, parsed);
      showToast("Baseline backup loaded for comparison.", "success");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not read backup file.";
      showToast(`${file.name}: ${msg}`, "error");
    }
  };

  const handleUnlockLockedFile = async () => {
    if (!lockedFile) return;
    if (!lockedFile.password) {
      setLockedFile((prev) => (prev ? { ...prev, error: "Enter the backup password." } : null));
      return;
    }

    setLockedFile((prev) => (prev ? { ...prev, isUnlocking: true, error: undefined } : null));
    try {
      const parsed = await parseIncomingBackupContent(lockedFile.rawText, lockedFile.password);
      if (parsed.requiresPassword) {
        setLockedFile((prev) =>
          prev ? { ...prev, isUnlocking: false, error: "Password required." } : null,
        );
        return;
      }
      applyParsedBaseline(lockedFile.fileName, parsed);
      showToast("Baseline backup unlocked for comparison.", "success");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Incorrect password.";
      setLockedFile((prev) => (prev ? { ...prev, isUnlocking: false, error: msg } : null));
    }
  };

  const handleClear = () => {
    setLockedFile(null);
    onClearBaseline();
  };

  const handleExportComparisonCsv = () => {
    if (!comparison) return;
    try {
      const classPart = sanitizeFilenamePart(settings.className || "Class") || "Class";
      const datePart = new Date().toISOString().split("T")[0];
      const fileName = `Comparison_${classPart}_${datePart}.csv`;
      exportTermComparisonCSV(comparison, fileName);
      showToast("Comparison report exported as CSV", "success");
      captureEvent("Class_Tool_Used", {
        tool: "term_comparison_csv_export",
        students_count: comparison.current.totalStudents,
        school_level: settings.level || "unknown",
      });
    } catch (err) {
      console.error("Comparison CSV export failed:", err);
      showToast("Failed to export comparison CSV", "error");
    }
  };

  return (
    <>
      <TermHistoryPanel
        variant="analytics"
        activeBaselineSnapshotId={baseline?.snapshotId}
        hasActiveBaseline={Boolean(baseline)}
        onSelectSnapshot={handleSelectSnapshot}
        onSnapshotDeleted={(deletedId) => {
          if (baseline?.snapshotId === deletedId) {
            handleClear();
          }
        }}
      />

      <CompareBaselineLoader
        comparison={comparison}
        baselineSourceKind={baseline?.sourceKind}
        lockedFile={lockedFile}
        excludeDemoStudents={excludeDemoStudents}
        onFileSelected={handleFileSelected}
        onLockedPasswordChange={(password) =>
          setLockedFile((prev) => (prev ? { ...prev, password, error: undefined } : null))
        }
        onUnlockLockedFile={handleUnlockLockedFile}
        onCancelLockedFile={() => setLockedFile(null)}
        onClearBaseline={handleClear}
        onExportComparisonCsv={handleExportComparisonCsv}
        onModeOverrideChange={onModeOverrideChange}
        onExcludeDemoChange={onExcludeDemoChange}
      />

      {comparison && baseline && (
        <>
          <CompareMetricsSection comparison={comparison} />
          <CompareCohortSection
            key={baseline.loadId}
            comparison={comparison}
            manualPairs={manualPairs}
            onManualPairsChange={onManualPairsChange}
            includePendingStudents={includePendingStudents}
            onIncludePendingChange={onIncludePendingChange}
            showToast={showToast}
          />
        </>
      )}
    </>
  );
}
