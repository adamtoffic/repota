import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Link2,
  TrendingDown,
  TrendingUp,
  Unlink,
  UserCheck,
  UserMinus,
  UserPlus,
} from "lucide-react";
import type { ManualStudentPair, TermComparisonResult } from "../../../utils/termComparison";
import { Card } from "../../ui/Card";
import { CompareMatchedStudentsCard } from "./CompareMatchedStudentsCard";
import { formatSignedDelta } from "./compareShared";
import { DeltaBadge } from "./DeltaBadge";

interface CompareCohortSectionProps {
  comparison: TermComparisonResult;
  manualPairs: ManualStudentPair[];
  onManualPairsChange: (pairs: ManualStudentPair[]) => void;
  includePendingStudents: boolean;
  onIncludePendingChange: (include: boolean) => void;
  showToast: (message: string, type?: "success" | "error" | "info") => void;
}

export function CompareCohortSection({
  comparison,
  manualPairs,
  onManualPairsChange,
  includePendingStudents,
  onIncludePendingChange,
  showToast,
}: CompareCohortSectionProps) {
  const [showUnmatchedPanel, setShowUnmatchedPanel] = useState(false);
  const [selectedBaselineStudentId, setSelectedBaselineStudentId] = useState("");
  const [selectedCurrentStudentId, setSelectedCurrentStudentId] = useState("");
  const [showAllImproved, setShowAllImproved] = useState(false);
  const [showAllDeclining, setShowAllDeclining] = useState(false);

  const manualMatchedPairs = useMemo(
    () => comparison.matchedStudents.filter((student) => student.matchMethod === "manual"),
    [comparison.matchedStudents],
  );

  if (comparison.effectiveMode !== "longitudinal" || !comparison.cohortSummary) {
    return null;
  }

  const visibleImproved = showAllImproved
    ? comparison.mostImproved
    : comparison.mostImproved.slice(0, 10);

  const visibleDeclining = showAllDeclining
    ? comparison.decliningStudents
    : comparison.decliningStudents.slice(0, 10);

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

  return (
    <>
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
        {(comparison.cohortSummary.pendingMatchedCount > 0 || includePendingStudents) && (
          <div
            data-no-print="true"
            className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200"
          >
            <label className="flex cursor-pointer items-start gap-2 font-semibold">
              <input
                type="checkbox"
                checked={includePendingStudents}
                onChange={(e) => onIncludePendingChange(e.target.checked)}
                className="accent-primary mt-0.5 h-4 w-4 shrink-0 rounded"
              />
              <span>
                <span data-record="true">
                  Include pending students (compare on shared scored subjects)
                </span>
                <span className="text-muted block text-[11px] font-normal">
                  Compares incomplete records across subjects scored in both periods without
                  estimating missing subjects or aggregate deltas.
                </span>
              </span>
            </label>
          </div>
        )}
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
                data-no-print="true"
                onClick={() => setShowAllImproved((prev) => !prev)}
                className="text-primary-text text-xs font-bold hover:underline"
              >
                {showAllImproved ? "Show top 10" : `Show all (${comparison.mostImproved.length})`}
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
                    <th scope="col" data-record="true" className="text-main px-3 py-2 font-bold">
                      Student
                    </th>
                    <th
                      scope="col"
                      data-record="true"
                      className="text-main px-3 py-2 text-right font-bold"
                    >
                      Avg Shift
                    </th>
                    <th
                      scope="col"
                      data-record="true"
                      className="text-main px-3 py-2 text-right font-bold"
                    >
                      Delta
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleImproved.map((student) => (
                    <tr key={student.pairKey} className="border-border border-b last:border-b-0">
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-main font-semibold">{student.name}</p>
                          {student.comparedOnSharedSubjects && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              Pending (shared)
                            </span>
                          )}
                        </div>
                        {student.biggestSubjectGain && (
                          <p className="text-muted text-[11px]">
                            Top gain: {student.biggestSubjectGain.subjectName} (+
                            {student.biggestSubjectGain.delta.toFixed(1)}%)
                          </p>
                        )}
                      </td>
                      <td className="text-secondary px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {student.baselineAverage}% &rarr;{" "}
                        <span className="text-main font-bold">{student.currentAverage}%</span>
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
                data-no-print="true"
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
                    <th scope="col" data-record="true" className="text-main px-3 py-2 font-bold">
                      Student
                    </th>
                    <th
                      scope="col"
                      data-record="true"
                      className="text-main px-3 py-2 text-right font-bold"
                    >
                      Avg Shift
                    </th>
                    <th
                      scope="col"
                      data-record="true"
                      className="text-main px-3 py-2 text-right font-bold"
                    >
                      Delta
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleDeclining.map((student) => (
                    <tr key={student.pairKey} className="border-border border-b last:border-b-0">
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-main font-semibold">{student.name}</p>
                          {student.comparedOnSharedSubjects && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              Pending (shared)
                            </span>
                          )}
                        </div>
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
                        <span className="text-main font-bold">{student.currentAverage}%</span>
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

      <CompareMatchedStudentsCard
        matchedStudents={comparison.matchedStudents}
        cohortSummary={comparison.cohortSummary}
      />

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
              New in current ({comparison.unmatchedCurrent.length}) &bull; Left from baseline (
              {comparison.unmatchedBaseline.length})
              {manualMatchedPairs.length > 0 &&
                ` • ${manualMatchedPairs.length} manual pair${manualMatchedPairs.length === 1 ? "" : "s"}`}
            </p>
          </div>
          <span
            data-no-print="true"
            className="border-border bg-subtle text-secondary inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold"
          >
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
                        data-no-print="true"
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

            {comparison.unmatchedBaseline.length > 0 && comparison.unmatchedCurrent.length > 0 && (
              <div
                data-no-print="true"
                className="border-border bg-subtle/40 space-y-2.5 rounded-xl border p-3"
              >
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
                            <span className="text-main truncate font-semibold">{student.name}</span>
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
                            <span className="text-main truncate font-semibold">{student.name}</span>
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
    </>
  );
}
