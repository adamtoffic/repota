import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { FileSpreadsheet, GitCompareArrows, Lock, Trash2, Upload } from "lucide-react";
import { isIOSDevice } from "../../../utils/iosInteraction";
import type { ComparisonMode, TermComparisonResult } from "../../../utils/termComparison";
import { Card } from "../../ui/Card";
import type { LockedBaselineFile } from "./compareShared";

interface CompareBaselineLoaderProps {
  comparison: TermComparisonResult | null;
  baselineSourceKind?: "file" | "snapshot";
  lockedFile: LockedBaselineFile | null;
  excludeDemoStudents: boolean;
  onFileSelected: (file: File) => Promise<void>;
  onLockedPasswordChange: (password: string) => void;
  onUnlockLockedFile: () => Promise<void>;
  onCancelLockedFile: () => void;
  onClearBaseline: () => void;
  onExportComparisonCsv: () => void;
  onModeOverrideChange: (mode: ComparisonMode) => void;
  onExcludeDemoChange: (exclude: boolean) => void;
}

export function CompareBaselineLoader({
  comparison,
  baselineSourceKind = "file",
  lockedFile,
  excludeDemoStudents,
  onFileSelected,
  onLockedPasswordChange,
  onUnlockLockedFile,
  onCancelLockedFile,
  onClearBaseline,
  onExportComparisonCsv,
  onModeOverrideChange,
  onExcludeDemoChange,
}: CompareBaselineLoaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const isIOS = isIOSDevice();

  const handleFileInputChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await onFileSelected(file);
      e.target.value = "";
    }
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await onFileSelected(file);
    }
  };

  const fileInputElement = (
    <input
      ref={fileInputRef}
      type="file"
      accept={isIOS ? undefined : ".repota,.json"}
      aria-label="Upload baseline .repota or JSON backup file"
      onChange={handleFileInputChange}
      className="sr-only"
    />
  );

  if (!comparison) {
    return (
      <Card padding="md" className="space-y-4">
        {fileInputElement}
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
            Compare last term&apos;s cohort progress, subject gains/drops, or the same term from a
            previous academic year.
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
          <div
            data-no-print="true"
            className="space-y-2.5 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3.5 dark:border-amber-700/60 dark:bg-amber-950/30"
          >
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
                onChange={(e) => onLockedPasswordChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    void onUnlockLockedFile();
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
                  onClick={() => void onUnlockLockedFile()}
                  data-record="true"
                  className="bg-primary hover:bg-primary/90 min-h-11 flex-1 rounded-lg px-3.5 py-2 text-xs font-bold text-white disabled:opacity-60 sm:min-h-0 sm:flex-none"
                >
                  {lockedFile.isUnlocking ? "Unlocking..." : "Unlock"}
                </button>
                <button
                  type="button"
                  onClick={onCancelLockedFile}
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
    );
  }

  return (
    <Card padding="md" className="space-y-4">
      {fileInputElement}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="border-border bg-subtle/60 rounded-xl border p-3">
            <p
              data-record="true"
              className="text-muted text-[11px] font-bold tracking-wider uppercase"
            >
              {baselineSourceKind === "snapshot" ? "Saved Term Snapshot" : "Baseline Backup"}
            </p>
            <p className="text-main mt-0.5 truncate text-sm font-bold">
              {comparison.baseline.className} &bull; {comparison.baseline.term}
            </p>
            <p className="text-muted text-xs">
              {comparison.baseline.academicYear} &bull; {comparison.baseline.totalStudents} students
              &bull; {comparison.baseline.level} ({comparison.baseline.weightsLabel})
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
              {comparison.current.academicYear} &bull; {comparison.current.totalStudents} students
              &bull; {comparison.current.level} ({comparison.current.weightsLabel})
            </p>
          </div>
        </div>

        <div data-no-print="true" className="flex flex-wrap items-center gap-2">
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
            onClick={onClearBaseline}
            data-record="true"
            className="border-border-strong bg-surface text-secondary hover:text-red-600 dark:hover:text-red-400 inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold sm:min-h-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
          <button
            type="button"
            onClick={onExportComparisonCsv}
            data-record="true"
            className="bg-primary hover:bg-primary/90 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-white shadow-xs sm:min-h-0"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Export Comparison CSV</span>
          </button>
        </div>
      </div>

      {lockedFile && (
        <div
          data-no-print="true"
          className="space-y-2 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3 dark:border-amber-700/60 dark:bg-amber-950/30"
        >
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
              onChange={(e) => onLockedPasswordChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  void onUnlockLockedFile();
                }
              }}
              placeholder="Backup password"
              aria-label="Baseline backup password"
              className="border-border-strong bg-input text-main min-w-0 flex-1 rounded-lg border px-3 py-1.5 text-base sm:text-xs"
            />
            <button
              type="button"
              disabled={lockedFile.isUnlocking}
              onClick={() => void onUnlockLockedFile()}
              data-record="true"
              className="bg-primary min-h-11 rounded-lg px-3 py-1.5 text-xs font-bold text-white sm:min-h-0"
            >
              Unlock
            </button>
            <button
              type="button"
              onClick={onCancelLockedFile}
              data-record="true"
              className="border-border bg-surface text-secondary min-h-11 rounded-lg border px-3 py-1.5 text-xs font-bold sm:min-h-0"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Mode Switcher & Demo Exclusion */}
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

        {(comparison.hasMixedDemoAndReal || excludeDemoStudents) && (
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
  );
}
