import { useId, useMemo, useState } from "react";
import { AlertTriangle, Sparkles, Wand2, X } from "lucide-react";
import type { StudentRecord } from "../types";
import type { AutoRemarksBatchOptions } from "../utils/remarksBatch";
import { hasNoScoresEntered } from "../utils/studentValidation";
import { Button, Modal } from "./ui";

interface AutoRemarksModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: StudentRecord[];
  onConfirm: (options: AutoRemarksBatchOptions) => void;
}

/**
 * Smart batch remark modal allowing teachers to fill empty remarks (preserving custom edits)
 * or regenerate all scored students while skipping unscored records and toggling subject insights.
 */
export function AutoRemarksModal({
  isOpen,
  onClose,
  students,
  onConfirm,
}: AutoRemarksModalProps) {
  if (!isOpen) return null;
  return <AutoRemarksModalContent onClose={onClose} students={students} onConfirm={onConfirm} />;
}

function AutoRemarksModalContent({
  onClose,
  students,
  onConfirm,
}: Omit<AutoRemarksModalProps, "isOpen">) {
  const titleId = useId();
  const [mode, setMode] = useState<"fill_empty" | "overwrite_all">("fill_empty");
  const [includeSubjectInsights, setIncludeSubjectInsights] = useState(true);
  const [includeConductAndInterest, setIncludeConductAndInterest] = useState(true);

  const stats = useMemo(() => {
    let scoredCount = 0;
    let unscoredCount = 0;
    let existingRemarksCount = 0;
    let emptyTargetCount = 0;

    for (const student of students) {
      if (hasNoScoresEntered(student)) {
        unscoredCount += 1;
        continue;
      }
      scoredCount += 1;
      if (student.teacherRemark?.trim()) {
        existingRemarksCount += 1;
      }
      if (
        !student.teacherRemark?.trim() ||
        (includeConductAndInterest && (!student.conduct?.trim() || !student.interest?.trim()))
      ) {
        emptyTargetCount += 1;
      }
    }

    return {
      scoredCount,
      unscoredCount,
      existingRemarksCount,
      emptyTargetCount,
    };
  }, [includeConductAndInterest, students]);

  const handleSubmit = () => {
    onConfirm({
      mode,
      includeSubjectInsights,
      includeConductAndInterest,
      skipUnscored: true,
    });
    onClose();
  };

  return (
    <Modal isOpen={true} onClose={onClose} ariaLabelledBy={titleId} className="max-w-md p-5 sm:p-6">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl bg-amber-100 p-2 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
            <Wand2 className="h-5 w-5" />
          </div>
          <div>
            <h2 id={titleId} className="text-main text-base font-bold" data-record="true">
              Auto-Fill Class Remarks
            </h2>
            <p className="text-muted text-xs" data-record="true">
              Distributes unique, level- &amp; region-matched remarks across your class.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="text-muted hover:bg-subtle hover:text-main rounded-lg p-1.5 transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Live Class Summary */}
      <div className="bg-subtle border-border mb-4 flex flex-wrap items-center gap-2 rounded-xl border p-3 text-xs">
        <span className="text-main font-semibold">
          {stats.scoredCount} scored student{stats.scoredCount === 1 ? "" : "s"}
        </span>
        <span className="text-muted">·</span>
        <span className="text-secondary">
          {stats.existingRemarksCount} with remarks
        </span>
        {stats.unscoredCount > 0 && (
          <>
            <span className="text-muted">·</span>
            <span className="font-medium text-amber-700 dark:text-amber-300">
              {stats.unscoredCount} unscored will be skipped
            </span>
          </>
        )}
      </div>

      {/* Mode Selection */}
      <div className="mb-4 space-y-2.5" role="radiogroup" aria-labelledby={titleId}>
        <label
          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
            mode === "fill_empty"
              ? "border-primary bg-primary/5"
              : "border-border bg-surface hover:bg-subtle"
          }`}
        >
          <input
            type="radio"
            name="autoRemarksMode"
            value="fill_empty"
            checked={mode === "fill_empty"}
            onChange={() => setMode("fill_empty")}
            className="text-primary focus:ring-primary mt-0.5 h-4 w-4"
          />
          <div className="text-xs">
            <div className="text-main font-semibold" data-record="true">
              Fill empty remarks only (Recommended)
            </div>
            <p className="text-muted mt-0.5" data-record="true">
              Keeps custom edits intact and fills only missing remarks/traits (
              {stats.emptyTargetCount} student{stats.emptyTargetCount === 1 ? "" : "s"}).
            </p>
          </div>
        </label>

        <label
          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
            mode === "overwrite_all"
              ? "border-amber-500 bg-amber-50/70 dark:border-amber-500/70 dark:bg-amber-950/30"
              : "border-border bg-surface hover:bg-subtle"
          }`}
        >
          <input
            type="radio"
            name="autoRemarksMode"
            value="overwrite_all"
            checked={mode === "overwrite_all"}
            onChange={() => setMode("overwrite_all")}
            className="mt-0.5 h-4 w-4 text-amber-600 focus:ring-amber-500"
          />
          <div className="text-xs">
            <div className="text-main font-semibold" data-record="true">
              Regenerate all scored students
            </div>
            <p className="text-muted mt-0.5" data-record="true">
              Refreshes remarks for all {stats.scoredCount} scored student
              {stats.scoredCount === 1 ? "" : "s"} (Undo available).
            </p>
            {mode === "overwrite_all" && stats.existingRemarksCount > 0 && (
              <p className="mt-1 inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Replaces {stats.existingRemarksCount} existing teacher remark
                {stats.existingRemarksCount === 1 ? "" : "s"}
              </p>
            )}
          </div>
        </label>
      </div>

      {/* Options */}
      <div className="border-border mb-5 space-y-2.5 border-t pt-3.5">
        <label className="flex cursor-pointer items-center gap-2.5 text-xs">
          <input
            type="checkbox"
            checked={includeSubjectInsights}
            onChange={(e) => setIncludeSubjectInsights(e.target.checked)}
            className="text-primary focus:ring-primary border-border-strong h-4 w-4 rounded"
          />
          <span className="text-main font-medium" data-record="true">
            Include subject strengths &amp; focus areas
          </span>
        </label>

        <label className="flex cursor-pointer items-center gap-2.5 text-xs">
          <input
            type="checkbox"
            checked={includeConductAndInterest}
            onChange={(e) => setIncludeConductAndInterest(e.target.checked)}
            className="text-primary focus:ring-primary border-border-strong h-4 w-4 rounded"
          />
          <span className="text-main font-medium" data-record="true">
            {mode === "overwrite_all"
              ? "Also regenerate Conduct & Interest"
              : "Also fill empty Conduct & Interest"}
          </span>
        </label>
      </div>

      <div className="flex justify-end gap-2.5">
        <Button variant="secondary" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={stats.scoredCount === 0}
          onClick={handleSubmit}
          className="inline-flex items-center gap-1.5"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Generate Remarks</span>
        </Button>
      </div>
    </Modal>
  );
}
