import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  AlertTriangle,
  Award,
  BarChart3,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  GitCompareArrows,
  Link2,
  Lock,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  Unlink,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart as RechartsBarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTheme } from "../../hooks/useTheme";
import type { SchoolSettings, StudentRecord } from "../../types";
import { captureEvent } from "../../utils/analytics";
import { stripDerivedStudentFields } from "../../utils/studentSanitizer";
import {
  compareTermDatasets,
  exportTermComparisonCSV,
  type ComparisonMode,
  type ManualStudentPair,
} from "../../utils/termComparison";
import { getChartThemeColors } from "../../utils/theme";
import { parseIncomingBackupContent } from "../backup/backupOperations";
import { Card } from "../ui/Card";
import { ChartCard } from "./ChartCard";

export interface LoadedBaselineDataset {
  fileName: string;
  students: StudentRecord[];
  settings: SchoolSettings;
}

interface LockedBaselineFile {
  fileName: string;
  rawText: string;
  hint: string;
  password: string;
  error?: string;
  isUnlocking?: boolean;
}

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
  showToast: (message: string, type?: "success" | "error" | "info") => void;
}

interface DeltaTooltipPayload {
  payload: {
    subject: string;
    baselineAvg: number | null;
    currentAvg: number | null;
    delta: number;
  };
}

function SubjectDeltaTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: DeltaTooltipPayload[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0].payload;
  const sign = row.delta > 0 ? "+" : "";
  return (
    <div className="border-border bg-elevated rounded-lg border p-3 shadow-lg">
      <p className="text-main text-sm font-bold">{row.subject}</p>
      <p className="text-muted mt-0.5 text-xs">
        Baseline: {row.baselineAvg ?? "—"}% &rarr; Current: {row.currentAvg ?? "—"}%
      </p>
      <p
        className={`mt-1 text-base font-black tabular-nums ${
          row.delta > 0
            ? "text-emerald-600 dark:text-emerald-400"
            : row.delta < 0
              ? "text-red-600 dark:text-red-400"
              : "text-secondary"
        }`}
      >
        {sign}
        {row.delta.toFixed(1)}%
      </p>
    </div>
  );
}

async function readBrowserFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Response(file).text();
}

function sanitizeFilenamePart(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function formatSignedDelta(value: number | null, suffix = "%", decimals = 1): string {
  if (value === null) return "N/A";
  const formatted = decimals === 0 ? String(Math.round(value)) : value.toFixed(decimals);
  return `${value > 0 ? "+" : ""}${formatted}${suffix}`;
}

function DeltaBadge({
  delta,
  suffix = "%",
  decimals = 1,
  lowerIsBetter = false,
}: {
  delta: number | null;
  suffix?: string;
  decimals?: number;
  lowerIsBetter?: boolean;
}) {
  if (delta === null) {
    return <span className="text-muted text-xs font-semibold">N/A</span>;
  }
  const isNeutral = delta === 0;
  const isImproved = lowerIsBetter ? delta < 0 : delta > 0;
  const colorClass = isNeutral
    ? "bg-subtle text-secondary"
    : isImproved
      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
      : "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${colorClass}`}
    >
      {formatSignedDelta(delta, suffix, decimals)}
    </span>
  );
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
  showToast,
}: AnalyticsCompareTabProps) {
  const { resolvedTheme } = useTheme();
  const chartColors = getChartThemeColors(resolvedTheme);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [lockedFile, setLockedFile] = useState<LockedBaselineFile | null>(null);
  const [showUnmatchedPanel, setShowUnmatchedPanel] = useState(false);
  const [selectedBaselineStudentId, setSelectedBaselineStudentId] = useState("");
  const [selectedCurrentStudentId, setSelectedCurrentStudentId] = useState("");
  const [showAllImproved, setShowAllImproved] = useState(false);
  const [showAllDeclining, setShowAllDeclining] = useState(false);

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
      },
    );
  }, [baseline, students, settings, modeOverride, manualPairs, excludeDemoStudents]);

  const applyParsedBaseline = (
    fileName: string,
    validated: Awaited<ReturnType<typeof parseIncomingBackupContent>> & { requiresPassword: false },
  ) => {
    const parsedSettings = validated.validated.settings as unknown as SchoolSettings;
    const parsedStudents = (validated.validated.students as StudentRecord[]).map(
      stripDerivedStudentFields,
    );
    onSetBaseline({
      fileName,
      students: parsedStudents,
      settings: parsedSettings,
    });
    onManualPairsChange([]);
    onModeOverrideChange("auto");
    setLockedFile(null);
    setSelectedBaselineStudentId("");
    setSelectedCurrentStudentId("");
    setShowAllImproved(false);
    setShowAllDeclining(false);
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

  const handleFileInputChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await handleFileSelected(file);
      e.target.value = "";
    }
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await handleFileSelected(file);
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
    setSelectedBaselineStudentId("");
    setSelectedCurrentStudentId("");
    onClearBaseline();
  };

  const handlePairStudents = () => {
    if (!selectedBaselineStudentId || !selectedCurrentStudentId) return;
    const exists = manualPairs.some(
      (p) =>
        p.baselineStudentId === selectedBaselineStudentId ||
        p.currentStudentId === selectedCurrentStudentId,
    );
    if (exists) return;

    onManualPairsChange([
      ...manualPairs,
      {
        baselineStudentId: selectedBaselineStudentId,
        currentStudentId: selectedCurrentStudentId,
      },
    ]);
    setSelectedBaselineStudentId("");
    setSelectedCurrentStudentId("");
    showToast("Students paired for comparison.", "success");
  };

  const handleUnpairStudent = (pair: ManualStudentPair) => {
    onManualPairsChange(
      manualPairs.filter(
        (p) =>
          !(
            p.baselineStudentId === pair.baselineStudentId &&
            p.currentStudentId === pair.currentStudentId
          ),
      ),
    );
  };

  const handleExportComparisonCsv = () => {
    if (!comparison) return;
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
  };

  const sharedSubjectChartData = useMemo(() => {
    if (!comparison) return [];
    return comparison.subjectComparisons
      .filter((row) => row.presence === "both" && row.deltaAverage !== null)
      .map((row) => ({
        subject: row.subjectName,
        baselineAvg: row.baselineAverage,
        currentAvg: row.currentAverage,
        delta: row.deltaAverage!,
      }));
  }, [comparison]);

  const manualMatchedPairs = useMemo(
    () =>
      comparison
        ? comparison.matchedStudents.filter((student) => student.matchMethod === "manual")
        : [],
    [comparison],
  );

  const visibleImproved = comparison
    ? showAllImproved
      ? comparison.mostImproved
      : comparison.mostImproved.slice(0, 10)
    : [];

  const visibleDeclining = comparison
    ? showAllDeclining
      ? comparison.decliningStudents
      : comparison.decliningStudents.slice(0, 10)
    : [];

  return (
    <div className="space-y-4 sm:space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept=".repota,.json"
        aria-label="Upload baseline .repota or JSON backup file"
        onChange={handleFileInputChange}
        className="sr-only"
      />

      {/* Baseline Loader / Header */}
      {!baseline || !comparison ? (
        <Card padding="md" className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-blue-100 p-2.5 dark:bg-blue-950/60">
              <GitCompareArrows className="text-primary-text h-5 w-5" />
            </div>
            <div>
              <h2 data-record="true" className="text-main text-base font-bold sm:text-lg">
                Cross-Term &amp; Year-over-Year Comparison
              </h2>
              <p data-record="true" className="text-muted mt-0.5 text-xs sm:text-sm">
                Load any earlier .repota or JSON backup to compare against your current class
                in-memory — your active records are never overwritten.
              </p>
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node)) return;
              setIsDragging(false);
            }}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-8 text-center transition-colors ${
              isDragging
                ? "border-primary bg-primary/5"
                : "border-border-strong bg-subtle/40 hover:border-primary/60"
            }`}
          >
            <Upload className="text-primary-text mb-2 h-7 w-7" />
            <p data-record="true" className="text-main text-sm font-bold">
              Drop a baseline .repota or JSON backup file here
            </p>
            <p data-record="true" className="text-muted mt-1 max-w-md text-xs">
              Compare last term&apos;s cohort progress, subject gains/drops, or the same term from
              a previous academic year.
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              data-record="true"
              className="bg-primary hover:bg-primary/90 mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition active:scale-95 sm:min-h-0"
            >
              <Upload className="h-4 w-4" />
              <span>Choose Baseline Backup</span>
            </button>
          </div>

          {lockedFile && (
            <div className="space-y-2.5 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3.5 dark:border-amber-700/60 dark:bg-amber-950/30">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-300">
                <Lock className="h-4 w-4 shrink-0" />
                <span data-record="true">Password-Protected Baseline Backup</span>
              </div>
              <p className="text-main truncate text-xs font-semibold">{lockedFile.fileName}</p>
              {lockedFile.hint && (
                <p className="text-muted text-[11px]">Hint: {lockedFile.hint}</p>
              )}
              {lockedFile.error && (
                <p className="text-xs font-semibold text-red-600 dark:text-red-400">
                  {lockedFile.error}
                </p>
              )}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="password"
                  value={lockedFile.password}
                  onChange={(e) =>
                    setLockedFile((prev) =>
                      prev ? { ...prev, password: e.target.value, error: undefined } : null,
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      void handleUnlockLockedFile();
                    }
                  }}
                  placeholder="Backup password"
                  aria-label="Baseline backup password"
                  className="border-border-strong bg-input text-main min-w-0 flex-1 rounded-lg border px-3 py-2 text-base outline-none focus:ring-1 sm:py-1.5 sm:text-xs"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={lockedFile.isUnlocking}
                    onClick={() => void handleUnlockLockedFile()}
                    data-record="true"
                    className="bg-primary hover:bg-primary/90 min-h-11 flex-1 rounded-lg px-3.5 py-2 text-xs font-bold text-white disabled:opacity-60 sm:min-h-0 sm:flex-none"
                  >
                    {lockedFile.isUnlocking ? "Unlocking..." : "Unlock"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLockedFile(null)}
                    data-record="true"
                    className="border-border bg-surface text-secondary hover:bg-subtle min-h-11 rounded-lg border px-3 py-2 text-xs font-bold sm:min-h-0"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}
        </Card>
      ) : (
        <>
          {/* Loaded Baseline Bar */}
          <Card padding="md" className="space-y-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="border-border bg-subtle/60 rounded-xl border p-3">
                  <p
                    data-record="true"
                    className="text-muted text-[11px] font-bold tracking-wider uppercase"
                  >
                    Baseline Backup
                  </p>
                  <p className="text-main mt-0.5 truncate text-sm font-bold">
                    {comparison.baseline.className} &bull; {comparison.baseline.term}
                  </p>
                  <p className="text-muted text-xs">
                    {comparison.baseline.academicYear} &bull; {comparison.baseline.totalStudents}{" "}
                    students &bull; {comparison.baseline.level} ({comparison.baseline.weightsLabel})
                  </p>
                </div>
                <div className="border-primary/30 bg-primary/5 rounded-xl border p-3">
                  <p
                    data-record="true"
                    className="text-primary-text text-[11px] font-bold tracking-wider uppercase"
                  >
                    Current Class
                  </p>
                  <p className="text-main mt-0.5 truncate text-sm font-bold">
                    {comparison.current.className} &bull; {comparison.current.term}
                  </p>
                  <p className="text-muted text-xs">
                    {comparison.current.academicYear} &bull; {comparison.current.totalStudents}{" "}
                    students &bull; {comparison.current.level} ({comparison.current.weightsLabel})
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  data-record="true"
                  className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold sm:min-h-0"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Change File</span>
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  data-record="true"
                  className="border-border-strong bg-surface text-secondary hover:text-red-600 dark:hover:text-red-400 inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold sm:min-h-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportComparisonCsv}
                  data-record="true"
                  className="bg-primary hover:bg-primary/90 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-white shadow-xs sm:min-h-0"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Export Comparison CSV</span>
                </button>
              </div>
            </div>

            {lockedFile && (
              <div className="space-y-2 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 dark:border-amber-700/60 dark:bg-amber-950/30">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-300">
                  Unlock {lockedFile.fileName}
                </p>
                {lockedFile.error && (
                  <p className="text-xs font-semibold text-red-600 dark:text-red-400">
                    {lockedFile.error}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="password"
                    value={lockedFile.password}
                    onChange={(e) =>
                      setLockedFile((prev) =>
                        prev ? { ...prev, password: e.target.value, error: undefined } : null,
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        void handleUnlockLockedFile();
                      }
                    }}
                    placeholder="Backup password"
                    aria-label="Baseline backup password"
                    className="border-border-strong bg-input text-main min-w-0 flex-1 rounded-lg border px-3 py-1.5 text-base sm:text-xs"
                  />
                  <button
                    type="button"
                    disabled={lockedFile.isUnlocking}
                    onClick={() => void handleUnlockLockedFile()}
                    data-record="true"
                    className="bg-primary min-h-11 rounded-lg px-3 py-1.5 text-xs font-bold text-white sm:min-h-0"
                  >
                    Unlock
                  </button>
                  <button
                    type="button"
                    onClick={() => setLockedFile(null)}
                    data-record="true"
                    className="border-border bg-surface text-secondary min-h-11 rounded-lg border px-3 py-1.5 text-xs font-bold sm:min-h-0"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Mode Switcher & Demo Exclusion */}
            <div className="border-border flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <span data-record="true" className="text-muted text-xs font-bold">
                  Comparison Mode:
                </span>
                <div
                  role="group"
                  aria-label="Comparison mode"
                  className="border-border bg-subtle inline-flex rounded-lg border p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => onModeOverrideChange("longitudinal")}
                    aria-pressed={comparison.effectiveMode === "longitudinal"}
                    data-record="true"
                    className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                      comparison.effectiveMode === "longitudinal"
                        ? "bg-primary text-white shadow-xs"
                        : "text-secondary hover:text-main"
                    }`}
                  >
                    Longitudinal (Same Cohort)
                  </button>
                  <button
                    type="button"
                    onClick={() => onModeOverrideChange("aggregate")}
                    aria-pressed={comparison.effectiveMode === "aggregate"}
                    data-record="true"
                    className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                      comparison.effectiveMode === "aggregate"
                        ? "bg-primary text-white shadow-xs"
                        : "text-secondary hover:text-main"
                    }`}
                  >
                    Class / YoY Aggregate
                  </button>
                </div>
              </div>

              {comparison.hasMixedDemoAndReal && (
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
          </Card>

          {/* Compatibility Warnings & Completeness Notices */}
          {comparison.warnings.length > 0 && (
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
              {comparison.warnings.map((warning) => (
                <div key={warning.code} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{warning.message}</span>
                </div>
              ))}
            </div>
          )}

          {!comparison.kpiDeltas.hasComparableMetrics && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900 dark:border-blue-800/70 dark:bg-blue-950/40 dark:text-blue-200">
              At least one period has no recorded scores yet. Enter scores to unlock KPI deltas.
            </div>
          )}

          {/* KPI Delta Cards */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Card padding="sm" className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span data-record="true" className="text-muted text-xs font-bold uppercase">
                  Class Average
                </span>
                <TrendingUp className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              </div>
              <p className="text-main text-2xl font-black tabular-nums">
                {comparison.current.gradedStudents > 0
                  ? `${comparison.current.averageScore}%`
                  : "N/A"}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <span className="text-muted tabular-nums">
                  Was{" "}
                  {comparison.baseline.gradedStudents > 0
                    ? `${comparison.baseline.averageScore}%`
                    : "N/A"}
                </span>
                <DeltaBadge delta={comparison.kpiDeltas.averageScore} />
              </div>
              <p className="text-muted text-[11px] tabular-nums">
                Median:{" "}
                {comparison.current.gradedStudents > 0
                  ? `${comparison.current.medianScore}%`
                  : "N/A"}{" "}
                (was{" "}
                {comparison.baseline.gradedStudents > 0
                  ? `${comparison.baseline.medianScore}%`
                  : "N/A"}
                )
              </p>
            </Card>

            <Card padding="sm" className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span data-record="true" className="text-muted text-xs font-bold uppercase">
                  Pass Rate
                </span>
                <Target className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="text-main text-2xl font-black tabular-nums">
                {comparison.current.gradedStudents > 0 ? `${comparison.current.passRate}%` : "N/A"}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <span className="text-muted tabular-nums">
                  Was{" "}
                  {comparison.baseline.gradedStudents > 0
                    ? `${comparison.baseline.passRate}%`
                    : "N/A"}
                </span>
                <DeltaBadge delta={comparison.kpiDeltas.passRate} suffix=" pts" decimals={0} />
              </div>
              <p className="text-muted text-[11px] tabular-nums">
                Graded: {comparison.current.gradedStudents} vs {comparison.baseline.gradedStudents}
              </p>
            </Card>

            <Card padding="sm" className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span data-record="true" className="text-muted text-xs font-bold uppercase">
                  Excellence (80%+)
                </span>
                <Award className="h-4 w-4 text-purple-600 dark:text-purple-400" />
              </div>
              <p className="text-main text-2xl font-black tabular-nums">
                {comparison.current.gradedStudents > 0
                  ? `${comparison.current.excellenceRate}%`
                  : "N/A"}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <span className="text-muted tabular-nums">
                  Was{" "}
                  {comparison.baseline.gradedStudents > 0
                    ? `${comparison.baseline.excellenceRate}%`
                    : "N/A"}
                </span>
                <DeltaBadge
                  delta={comparison.kpiDeltas.excellenceRate}
                  suffix=" pts"
                  decimals={0}
                />
              </div>
            </Card>

            <Card padding="sm" className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span data-record="true" className="text-muted text-xs font-bold uppercase">
                  Mean Aggregate
                </span>
                <BarChart3 className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              </div>
              <p className="text-main text-2xl font-black tabular-nums">
                {comparison.supportsAggregateDelta && comparison.current.meanAggregate !== null
                  ? comparison.current.meanAggregate.toFixed(1)
                  : "N/A"}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <span className="text-muted tabular-nums">
                  Was{" "}
                  {comparison.supportsAggregateDelta && comparison.baseline.meanAggregate !== null
                    ? comparison.baseline.meanAggregate.toFixed(1)
                    : "N/A"}
                </span>
                <DeltaBadge
                  delta={comparison.kpiDeltas.meanAggregate}
                  suffix=""
                  decimals={1}
                  lowerIsBetter={true}
                />
              </div>
              <p className="text-muted text-[11px]">
                {comparison.supportsAggregateDelta
                  ? "Lower aggregate is stronger"
                  : comparison.current.level === "KG"
                    ? "Not applicable for KG"
                    : "Requires matching school level"}
              </p>
            </Card>
          </div>

          {/* Subject Delta Bar Chart */}
          {sharedSubjectChartData.length > 0 && (
            <ChartCard title="Subject Score Change (Current vs. Baseline)" icon={BarChart3}>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%" debounce={50}>
                  <RechartsBarChart
                    data={sharedSubjectChartData}
                    margin={{ top: 16, right: 12, left: -16, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                    <XAxis
                      dataKey="subject"
                      tick={{ fill: chartColors.axis, fontSize: 11 }}
                      tickLine={false}
                      angle={sharedSubjectChartData.length > 6 ? -30 : 0}
                      textAnchor={sharedSubjectChartData.length > 6 ? "end" : "middle"}
                      height={sharedSubjectChartData.length > 6 ? 60 : 32}
                    />
                    <YAxis
                      tick={{ fill: chartColors.axis, fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => `${v > 0 ? "+" : ""}${v}%`}
                    />
                    <ReferenceLine y={0} stroke={chartColors.axis} strokeWidth={1} />
                    <Tooltip content={<SubjectDeltaTooltip />} cursor={{ fill: chartColors.cursor }} />
                    <Bar dataKey="delta" radius={[6, 6, 6, 6]} maxBarSize={48} isAnimationActive={false}>
                      {sharedSubjectChartData.map((entry) => (
                        <Cell
                          key={entry.subject}
                          fill={
                            entry.delta > 0
                              ? "#10b981"
                              : entry.delta < 0
                                ? "#ef4444"
                                : "#94a3b8"
                          }
                        />
                      ))}
                    </Bar>
                  </RechartsBarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          )}

          {/* Subject Performance Table */}
          {comparison.subjectComparisons.length > 0 && (
            <Card padding="md">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 data-record="true" className="text-main text-base font-bold">
                  Subject Performance Breakdown
                </h2>
                {comparison.subjectAlignment.autoMergedCount > 0 && (
                  <span className="border-border bg-subtle text-secondary rounded-full border px-2.5 py-0.5 text-[11px] font-semibold">
                    {comparison.subjectAlignment.autoMergedCount} GES subject alias
                    {comparison.subjectAlignment.autoMergedCount === 1 ? "" : "es"} auto-aligned
                  </span>
                )}
              </div>
              <div className="-mx-4 overflow-x-auto sm:mx-0">
                <table className="w-full min-w-[540px] text-left text-xs">
                  <thead className="bg-subtle">
                    <tr className="border-border border-b">
                      <th data-record="true" className="text-main px-3 py-2 font-bold uppercase">
                        Subject
                      </th>
                      <th
                        data-record="true"
                        className="text-main px-3 py-2 text-right font-bold uppercase"
                      >
                        Baseline Avg
                      </th>
                      <th
                        data-record="true"
                        className="text-main px-3 py-2 text-right font-bold uppercase"
                      >
                        Current Avg
                      </th>
                      <th
                        data-record="true"
                        className="text-main px-3 py-2 text-right font-bold uppercase"
                      >
                        &Delta; Avg
                      </th>
                      <th
                        data-record="true"
                        className="text-main px-3 py-2 text-right font-bold uppercase"
                      >
                        Pass Rate
                      </th>
                      <th
                        data-record="true"
                        className="text-main px-3 py-2 text-right font-bold uppercase"
                      >
                        &Delta; Pass
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.subjectComparisons.map((row) => (
                      <tr key={row.subjectName} className="border-border border-b last:border-b-0">
                        <td className="text-main px-3 py-2.5 font-semibold whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span>{row.subjectName}</span>
                            {row.presence === "current_only" && (
                              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                                New
                              </span>
                            )}
                            {row.presence === "baseline_only" && (
                              <span className="bg-subtle text-muted rounded-full px-2 py-0.5 text-[10px] font-bold">
                                Baseline only
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="text-secondary px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {row.baselineAverage !== null ? `${row.baselineAverage}%` : "—"}
                        </td>
                        <td className="text-main px-3 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap">
                          {row.currentAverage !== null ? `${row.currentAverage}%` : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <DeltaBadge delta={row.deltaAverage} />
                        </td>
                        <td className="text-secondary px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {row.baselinePassRate !== null && row.currentPassRate !== null
                            ? `${row.baselinePassRate}% → ${row.currentPassRate}%`
                            : row.currentPassRate !== null
                              ? `${row.currentPassRate}%`
                              : row.baselinePassRate !== null
                                ? `${row.baselinePassRate}%`
                                : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <DeltaBadge delta={row.deltaPassRate} suffix=" pts" decimals={0} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {/* Gender & Grade Distribution Comparison */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card padding="md" className="space-y-3">
              <h2
                data-record="true"
                className="text-main flex items-center gap-2 text-base font-bold"
              >
                <Users className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                Gender Average Comparison
              </h2>
              <div className="space-y-2 text-xs">
                <div className="border-border flex items-center justify-between rounded-lg border p-2.5">
                  <span className="text-secondary font-semibold">
                    <span data-record="true">Male</span> ({comparison.baseline.maleCount} &rarr;{" "}
                    {comparison.current.maleCount})
                  </span>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="text-main font-bold">
                      {comparison.baseline.maleCount > 0 ? `${comparison.baseline.maleAverage}%` : "—"}{" "}
                      &rarr;{" "}
                      {comparison.current.maleCount > 0 ? `${comparison.current.maleAverage}%` : "—"}
                    </span>
                    <DeltaBadge delta={comparison.kpiDeltas.maleAverage} />
                  </div>
                </div>
                <div className="border-border flex items-center justify-between rounded-lg border p-2.5">
                  <span className="text-secondary font-semibold">
                    <span data-record="true">Female</span> ({comparison.baseline.femaleCount} &rarr;{" "}
                    {comparison.current.femaleCount})
                  </span>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="text-main font-bold">
                      {comparison.baseline.femaleCount > 0
                        ? `${comparison.baseline.femaleAverage}%`
                        : "—"}{" "}
                      &rarr;{" "}
                      {comparison.current.femaleCount > 0
                        ? `${comparison.current.femaleAverage}%`
                        : "—"}
                    </span>
                    <DeltaBadge delta={comparison.kpiDeltas.femaleAverage} />
                  </div>
                </div>
              </div>
            </Card>

            {comparison.gradeDistributionComparison.length > 0 && (
              <Card padding="md" className="space-y-3">
                <h2 className="text-main text-base font-bold">
                  <span data-record="true">Grade Band Shifts</span> ({comparison.current.level})
                </h2>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {comparison.gradeDistributionComparison.map((band) => (
                    <div
                      key={band.grade}
                      className="border-border bg-subtle/40 rounded-lg border px-2.5 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-main font-black">{band.grade}</span>
                        <DeltaBadge delta={band.deltaPercentage} suffix="%" decimals={0} />
                      </div>
                      <p className="text-muted mt-1 text-[11px] tabular-nums">
                        {band.baselinePercentage}% ({band.baselineCount}) &rarr;{" "}
                        {band.currentPercentage}% ({band.currentCount})
                      </p>
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>

          {/* Longitudinal Student Cohort Section */}
          {comparison.effectiveMode === "longitudinal" && comparison.cohortSummary && (
            <div className="space-y-4">
              {/* Cohort Match Summary */}
              <Card padding="md" className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2
                    data-record="true"
                    className="text-main flex items-center gap-2 text-base font-bold"
                  >
                    <UserCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    Longitudinal Cohort Tracking
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      {comparison.cohortSummary.improvedCount} Improved
                    </span>
                    <span className="rounded-full bg-red-100 px-2.5 py-0.5 font-bold text-red-700 dark:bg-red-950/60 dark:text-red-300">
                      {comparison.cohortSummary.declinedCount} Declined
                    </span>
                    <span className="bg-subtle text-secondary rounded-full px-2.5 py-0.5 font-bold">
                      {comparison.cohortSummary.matchedTotal} Matched
                    </span>
                  </div>
                </div>
                <p className="text-muted text-xs">
                  {comparison.cohortSummary.comparableCount} comparable student
                  {comparison.cohortSummary.comparableCount === 1 ? "" : "s"}
                  {comparison.cohortSummary.cohortDeltaAverage !== null && (
                    <>
                      {" "}
                      &bull; Matched cohort avg:{" "}
                      <strong className="text-main">
                        {comparison.cohortSummary.cohortBaselineAverage}% &rarr;{" "}
                        {comparison.cohortSummary.cohortCurrentAverage}%
                      </strong>{" "}
                      ({formatSignedDelta(comparison.cohortSummary.cohortDeltaAverage)})
                    </>
                  )}
                  {(comparison.cohortSummary.excludedPendingCount > 0 ||
                    comparison.cohortSummary.excludedUngradedCount > 0) && (
                    <>
                      {" "}
                      &bull; {comparison.cohortSummary.excludedPendingCount} pending &amp;{" "}
                      {comparison.cohortSummary.excludedUngradedCount} ungraded excluded from gain/drop
                      rankings
                    </>
                  )}
                </p>
              </Card>

              {/* Most Improved & Declining / At-Risk Tables */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <Card padding="md" className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-main flex items-center gap-2 text-sm font-bold sm:text-base">
                      <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span data-record="true">Most Improved</span> ({comparison.mostImproved.length})
                    </h3>
                    {comparison.mostImproved.length > 10 && (
                      <button
                        type="button"
                        onClick={() => setShowAllImproved((prev) => !prev)}
                        className="text-primary-text text-xs font-bold hover:underline"
                      >
                        {showAllImproved
                          ? "Show top 10"
                          : `Show all (${comparison.mostImproved.length})`}
                      </button>
                    )}
                  </div>

                  {visibleImproved.length === 0 ? (
                    <p data-record="true" className="text-muted py-4 text-center text-xs">
                      No matched comparable students recorded an average increase yet.
                    </p>
                  ) : (
                    <div className="-mx-4 overflow-x-auto sm:mx-0">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-subtle">
                          <tr className="border-border border-b">
                            <th data-record="true" className="text-main px-3 py-2 font-bold">
                              Student
                            </th>
                            <th
                              data-record="true"
                              className="text-main px-3 py-2 text-right font-bold"
                            >
                              Avg Shift
                            </th>
                            <th
                              data-record="true"
                              className="text-main px-3 py-2 text-right font-bold"
                            >
                              Delta
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleImproved.map((student) => (
                            <tr
                              key={student.pairKey}
                              className="border-border border-b last:border-b-0"
                            >
                              <td className="px-3 py-2">
                                <p className="text-main font-semibold">{student.name}</p>
                                {student.biggestSubjectGain && (
                                  <p className="text-muted text-[11px]">
                                    Top gain: {student.biggestSubjectGain.subjectName} (+
                                    {student.biggestSubjectGain.delta.toFixed(1)}%)
                                  </p>
                                )}
                              </td>
                              <td className="text-secondary px-3 py-2 text-right tabular-nums whitespace-nowrap">
                                {student.baselineAverage}% &rarr;{" "}
                                <span className="text-main font-bold">
                                  {student.currentAverage}%
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <DeltaBadge delta={student.deltaAverage} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>

                <Card padding="md" className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-main flex items-center gap-2 text-sm font-bold sm:text-base">
                      <TrendingDown className="h-4 w-4 text-red-600 dark:text-red-400" />
                      <span data-record="true">Declining / At-Risk</span> (
                      {comparison.decliningStudents.length})
                    </h3>
                    {comparison.decliningStudents.length > 10 && (
                      <button
                        type="button"
                        onClick={() => setShowAllDeclining((prev) => !prev)}
                        className="text-primary-text text-xs font-bold hover:underline"
                      >
                        {showAllDeclining
                          ? "Show top 10"
                          : `Show all (${comparison.decliningStudents.length})`}
                      </button>
                    )}
                  </div>

                  {visibleDeclining.length === 0 ? (
                    <p data-record="true" className="text-muted py-4 text-center text-xs">
                      No matched comparable students declined or scored below 50%.
                    </p>
                  ) : (
                    <div className="-mx-4 overflow-x-auto sm:mx-0">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-subtle">
                          <tr className="border-border border-b">
                            <th data-record="true" className="text-main px-3 py-2 font-bold">
                              Student
                            </th>
                            <th
                              data-record="true"
                              className="text-main px-3 py-2 text-right font-bold"
                            >
                              Avg Shift
                            </th>
                            <th
                              data-record="true"
                              className="text-main px-3 py-2 text-right font-bold"
                            >
                              Delta
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleDeclining.map((student) => (
                            <tr
                              key={student.pairKey}
                              className="border-border border-b last:border-b-0"
                            >
                              <td className="px-3 py-2">
                                <p className="text-main font-semibold">{student.name}</p>
                                <div className="mt-0.5 flex flex-wrap gap-1">
                                  {student.riskReasons.map((reason) => (
                                    <span
                                      key={reason}
                                      className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:bg-red-950/60 dark:text-red-300"
                                    >
                                      {reason}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td className="text-secondary px-3 py-2 text-right tabular-nums whitespace-nowrap">
                                {student.baselineAverage}% &rarr;{" "}
                                <span className="text-main font-bold">
                                  {student.currentAverage}%
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <DeltaBadge delta={student.deltaAverage} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>

              {/* Collapsible New / Left & Manual Pairing Panel */}
              <Card padding="md" className="space-y-3">
                <button
                  type="button"
                  aria-expanded={showUnmatchedPanel}
                  onClick={() => setShowUnmatchedPanel((prev) => !prev)}
                  className="flex w-full items-center justify-between gap-3 text-left"
                >
                  <div>
                    <h3
                      data-record="true"
                      className="text-main flex items-center gap-2 text-sm font-bold sm:text-base"
                    >
                      <Link2 className="text-primary-text h-4 w-4" />
                      <span>New / Left &amp; Manual Pairing</span>
                    </h3>
                    <p className="text-muted mt-0.5 text-xs">
                      New in current ({comparison.unmatchedCurrent.length}) &bull; Left from
                      baseline ({comparison.unmatchedBaseline.length})
                      {manualMatchedPairs.length > 0 &&
                        ` • ${manualMatchedPairs.length} manual pair${manualMatchedPairs.length === 1 ? "" : "s"}`}
                    </p>
                  </div>
                  <span className="border-border bg-subtle text-secondary inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold">
                    <span data-record="true">{showUnmatchedPanel ? "Hide" : "Review"}</span>
                    {showUnmatchedPanel ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </span>
                </button>

                {showUnmatchedPanel && (
                  <div className="border-border space-y-4 border-t pt-3">
                    {/* Active Manual Pairs */}
                    {manualMatchedPairs.length > 0 && (
                      <div className="space-y-2">
                        <p data-record="true" className="text-secondary text-xs font-bold">
                          Manual Pairs
                        </p>
                        <div className="space-y-1.5">
                          {manualMatchedPairs.map((pair) => (
                            <div
                              key={pair.pairKey}
                              className="border-border bg-subtle/40 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                            >
                              <span className="text-main font-semibold">
                                {pair.baselineName} &rarr; {pair.name}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUnpairStudent({
                                    baselineStudentId: pair.baselineStudentId,
                                    currentStudentId: pair.currentStudentId,
                                  })
                                }
                                data-record="true"
                                className="inline-flex min-h-9 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700 hover:bg-red-100 sm:min-h-0 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-300"
                              >
                                <Unlink className="h-3.5 w-3.5" />
                                <span>Unpair</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* One-Click Manual Pair Selector */}
                    {comparison.unmatchedBaseline.length > 0 &&
                      comparison.unmatchedCurrent.length > 0 && (
                        <div className="border-border bg-subtle/40 space-y-2.5 rounded-xl border p-3">
                          <p data-record="true" className="text-main text-xs font-bold">
                            Pair a Left (Baseline) student with a New (Current) student
                          </p>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <select
                              aria-label="Select unmatched baseline student"
                              value={selectedBaselineStudentId}
                              onChange={(e) => setSelectedBaselineStudentId(e.target.value)}
                              className="border-border-strong bg-input text-main rounded-lg border px-2.5 py-2 text-base sm:py-1.5 sm:text-xs"
                            >
                              <option value="">Select baseline student...</option>
                              {comparison.unmatchedBaseline.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({s.gender}
                                  {s.averageScore !== null ? ` · ${s.averageScore}%` : ""})
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label="Select unmatched current student"
                              value={selectedCurrentStudentId}
                              onChange={(e) => setSelectedCurrentStudentId(e.target.value)}
                              className="border-border-strong bg-input text-main rounded-lg border px-2.5 py-2 text-base sm:py-1.5 sm:text-xs"
                            >
                              <option value="">Select current student...</option>
                              {comparison.unmatchedCurrent.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({s.gender}
                                  {s.averageScore !== null ? ` · ${s.averageScore}%` : ""})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={!selectedBaselineStudentId || !selectedCurrentStudentId}
                              onClick={handlePairStudents}
                              data-record="true"
                              className="bg-primary hover:bg-primary/90 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0"
                            >
                              <Link2 className="h-3.5 w-3.5" />
                              <span>Pair Students</span>
                            </button>
                          </div>
                        </div>
                      )}

                    {/* Unmatched Student Lists */}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <p className="text-secondary flex items-center gap-1.5 text-xs font-bold">
                          <UserPlus className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                          <span>
                            <span data-record="true">New in Current</span> (
                            {comparison.unmatchedCurrent.length})
                          </span>
                        </p>
                        {comparison.unmatchedCurrent.length === 0 ? (
                          <p data-record="true" className="text-muted text-xs">
                            All current students matched a baseline record.
                          </p>
                        ) : (
                          <ul className="space-y-1.5 text-xs">
                            {comparison.unmatchedCurrent.map((student) => {
                              const isSelected = selectedCurrentStudentId === student.id;
                              return (
                                <li key={student.id}>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSelectedCurrentStudentId((prev) =>
                                        prev === student.id ? "" : student.id,
                                      )
                                    }
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition sm:py-1.5 ${
                                      isSelected
                                        ? "border-primary bg-primary/10"
                                        : "border-border hover:bg-subtle/60"
                                    }`}
                                  >
                                    <span className="text-main truncate font-semibold">
                                      {student.name}
                                    </span>
                                    <span className="text-muted shrink-0 tabular-nums">
                                      {student.averageScore !== null
                                        ? `${student.averageScore}%`
                                        : "Ungraded"}
                                    </span>
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>

                      <div className="space-y-2">
                        <p className="text-secondary flex items-center gap-1.5 text-xs font-bold">
                          <UserMinus className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                          <span>
                            <span data-record="true">Left from Baseline</span> (
                            {comparison.unmatchedBaseline.length})
                          </span>
                        </p>
                        {comparison.unmatchedBaseline.length === 0 ? (
                          <p data-record="true" className="text-muted text-xs">
                            All baseline students are present in the current class.
                          </p>
                        ) : (
                          <ul className="space-y-1.5 text-xs">
                            {comparison.unmatchedBaseline.map((student) => {
                              const isSelected = selectedBaselineStudentId === student.id;
                              return (
                                <li key={student.id}>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSelectedBaselineStudentId((prev) =>
                                        prev === student.id ? "" : student.id,
                                      )
                                    }
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition sm:py-1.5 ${
                                      isSelected
                                        ? "border-primary bg-primary/10"
                                        : "border-border hover:bg-subtle/60"
                                    }`}
                                  >
                                    <span className="text-main truncate font-semibold">
                                      {student.name}
                                    </span>
                                    <span className="text-muted shrink-0 tabular-nums">
                                      {student.averageScore !== null
                                        ? `${student.averageScore}%`
                                        : "Ungraded"}
                                    </span>
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
