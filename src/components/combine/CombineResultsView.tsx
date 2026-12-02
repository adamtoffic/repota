import { useMemo, useState } from "react";
import {
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Info,
  Printer,
  Search,
} from "lucide-react";
import { Card } from "../ui/Card";
import type { CombinedCsvMode } from "../../utils/export";
import type { CombinedLevelResult, CombinedRankCriterion } from "../../utils/levelRanking";

const PAGE_SIZE = 50;

interface CombineResultsViewProps {
  result: CombinedLevelResult;
  groupLabel: string;
  searchQuery: string;
  streamFilter: string;
  onSearchChange: (value: string) => void;
  onStreamFilterChange: (streamId: string) => void;
  onRankByChange: (rankBy: CombinedRankCriterion) => void;
  onExportCsv: (mode: CombinedCsvMode) => void;
  onPrintBroadsheet?: () => void;
}

export function CombineResultsView({
  result,
  groupLabel,
  searchQuery,
  streamFilter,
  onSearchChange,
  onStreamFilterChange,
  onRankByChange,
  onExportCsv,
  onPrintBroadsheet,
}: CombineResultsViewProps) {
  const [currentPage, setCurrentPage] = useState(1);
  const [showAllRows, setShowAllRows] = useState(false);

  const effectiveStreamFilter = result.streamSummaries.some(
    (summary) => summary.streamId === streamFilter,
  )
    ? streamFilter
    : "ALL";

  const filteredTableStudents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return result.rankedStudents.filter((student) => {
      if (effectiveStreamFilter !== "ALL" && student.sourceStreamId !== effectiveStreamFilter) {
        return false;
      }
      if (query && !student.name.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
  }, [result.rankedStudents, effectiveStreamFilter, searchQuery]);

  const totalRows = filteredTableStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const needsPagination = totalRows > PAGE_SIZE;

  const visibleRows = useMemo(() => {
    if (!needsPagination || showAllRows) return filteredTableStudents;
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredTableStudents.slice(start, start + PAGE_SIZE);
  }, [filteredTableStudents, needsPagination, safePage, showAllRows]);

  const rangeStart = totalRows === 0 ? 0 : showAllRows || !needsPagination ? 1 : (safePage - 1) * PAGE_SIZE + 1;
  const rangeEnd =
    showAllRows || !needsPagination ? totalRows : Math.min(safePage * PAGE_SIZE, totalRows);

  return (
    <div className="space-y-5">
      {/* Export & Rank Toggle Bar */}
      <Card padding="sm" className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="text-main text-sm font-bold">{groupLabel}</span>
              <span className="text-muted text-xs">
                ({result.overallStats.totalStudents} students across {result.includedStreamCount}{" "}
                {result.includedStreamCount === 1 ? "stream" : "streams"})
              </span>
            </div>

            {result.supportsAggregateRanking && (
              <label
                htmlFor="combine-rank-by-aggregate"
                className="border-border bg-subtle text-main inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold sm:min-h-0"
              >
                <input
                  id="combine-rank-by-aggregate"
                  type="checkbox"
                  checked={result.effectiveRankBy === "aggregate"}
                  onChange={(e) => onRankByChange(e.target.checked ? "aggregate" : "average")}
                  className="accent-primary h-4 w-4 rounded"
                />
                <span data-record="true">Rank by Aggregate (lowest first)</span>
              </label>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <button
              type="button"
              disabled={result.rankedStudents.length === 0}
              onClick={() => onExportCsv("summary")}
              data-record="true"
              className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold shadow-xs disabled:opacity-50 sm:min-h-0"
            >
              <Download className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <span>Export Summary CSV</span>
            </button>
            <button
              type="button"
              disabled={result.rankedStudents.length === 0}
              onClick={() => onExportCsv("detailed")}
              data-record="true"
              className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold shadow-xs disabled:opacity-50 sm:min-h-0"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>Export Detailed Broadsheet</span>
            </button>
            {onPrintBroadsheet && (
              <button
                type="button"
                disabled={result.rankedStudents.length === 0}
                onClick={onPrintBroadsheet}
                data-record="true"
                className="bg-primary hover:bg-primary/90 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50 sm:min-h-0"
              >
                <Printer className="h-4 w-4" />
                <span>Print Combined Broadsheet</span>
              </button>
            )}
          </div>
        </div>

        <details className="border-border bg-subtle/50 rounded-xl border px-3 py-2 text-xs">
          <summary
            data-record="true"
            className="text-secondary hover:text-main flex cursor-pointer items-center gap-1.5 font-bold select-none"
          >
            <Info className="text-primary-text h-3.5 w-3.5 shrink-0" />
            <span>How overall ranking &amp; BECE aggregate work</span>
          </summary>
          <div className="text-muted mt-2 space-y-1 pl-5 leading-relaxed">
            <p>
              <strong className="text-main">Overall Position:</strong> Defaults to descending{" "}
              <strong className="text-main">Overall Average (%)</strong> so streams taking different
              subject counts rank fairly. Pending students remain{" "}
              <code className="text-main">Pending...</code> without shifting rank numbers.
            </p>
            {result.supportsAggregateRanking && (
              <p>
                <strong className="text-main">Aggregate Mode (JHS/SHS):</strong> Ranks lowest
                6-subject aggregate first (JHS: 4 cores + best 2 electives; SHS: English + Core Math
                + best of Science/Social + best 3 electives), breaking ties CSSPS-style by{" "}
                <strong className="text-main">6-subject raw total</strong>, then overall average.
                JHS 1–9 bands use standard GES school cutoffs (90/80/70/60/55/50/40/35); national
                WAEC BECE uses norm-referenced Stanine curves.
              </p>
            )}
          </div>
        </details>
      </Card>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
        <Card padding="sm">
          <p data-record="true" className="text-muted text-[11px] font-bold uppercase">
            Pooled Students
          </p>
          <p className="text-main mt-1 text-xl font-black">{result.overallStats.totalStudents}</p>
          <p className="text-muted text-[11px]">
            {result.overallStats.gradedStudents} ranked &bull; {result.overallStats.pendingStudents}{" "}
            pending
          </p>
        </Card>
        <Card padding="sm">
          <p data-record="true" className="text-muted text-[11px] font-bold uppercase">
            Level Average
          </p>
          <p className="text-main mt-1 text-xl font-black">{result.overallStats.averageScore}%</p>
          <p className="text-muted text-[11px]">Median {result.overallStats.medianScore}%</p>
        </Card>
        <Card padding="sm">
          <p data-record="true" className="text-muted text-[11px] font-bold uppercase">
            Pass Rate (&ge;50%)
          </p>
          <p className="text-main mt-1 text-xl font-black">{result.overallStats.passRate}%</p>
          <p className="text-muted text-[11px]">
            High {result.overallStats.highestScore}% / Low {result.overallStats.lowestScore}%
          </p>
        </Card>
        <Card padding="sm">
          <p data-record="true" className="text-muted text-[11px] font-bold uppercase">
            Excellence (&ge;80%)
          </p>
          <p className="text-main mt-1 text-xl font-black">{result.overallStats.excellenceRate}%</p>
          <p className="text-muted text-[11px]">
            Ranked by {result.effectiveRankBy === "aggregate" ? "Aggregate" : "Average"}
          </p>
        </Card>
        {result.overallStats.meanAggregate !== null && (
          <Card padding="sm">
            <p data-record="true" className="text-muted text-[11px] font-bold uppercase">
              Mean Aggregate
            </p>
            <p className="text-main mt-1 text-xl font-black">{result.overallStats.meanAggregate}</p>
            <p className="text-muted text-[11px]">Lower is stronger</p>
          </Card>
        )}
      </div>

      {/* Stream-vs-Stream Breakdown */}
      <Card padding="md" className="space-y-3">
        <h2 data-record="true" className="text-main text-base font-bold">
          Stream-vs-Stream Comparison
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead>
              <tr className="border-border text-muted border-b text-[11px] whitespace-nowrap uppercase">
                <th className="py-2 pr-3 font-bold">Stream</th>
                <th className="px-2 py-2 font-bold">Students</th>
                <th className="px-2 py-2 font-bold">Avg (%)</th>
                <th className="px-2 py-2 font-bold">High / Low</th>
                <th className="px-2 py-2 font-bold">Pass %</th>
                <th className="px-2 py-2 font-bold">Exc %</th>
                <th className="px-2 py-2 font-bold">Mean Agg</th>
                <th className="pl-2 py-2 font-bold">M / F</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {result.streamSummaries.map((summary) => (
                <tr key={summary.streamId} className="text-main">
                  <td className="py-2 pr-3 font-bold whitespace-nowrap">{summary.streamName}</td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    {summary.totalStudents}
                    {summary.pendingStudents > 0 && (
                      <span className="text-muted"> ({summary.pendingStudents} pending)</span>
                    )}
                  </td>
                  <td className="px-2 py-2 font-semibold whitespace-nowrap">
                    {summary.averageScore}%
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    {summary.highestScore}% / {summary.lowestScore}%
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap">{summary.passRate}%</td>
                  <td className="px-2 py-2 whitespace-nowrap">{summary.excellenceRate}%</td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    {summary.meanAggregate !== null ? summary.meanAggregate : "—"}
                  </td>
                  <td className="pl-2 py-2 whitespace-nowrap">
                    {summary.maleCount} / {summary.femaleCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Overall Top 10 */}
      {result.topPerformers.length > 0 && (
        <Card padding="md" className="space-y-3">
          <h2 data-record="true" className="text-main flex items-center gap-2 text-base font-bold">
            <Award className="h-4 w-4 text-amber-500" />
            <span>Overall Top {result.topPerformers.length}</span>
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead>
                <tr className="border-border text-muted border-b text-[11px] whitespace-nowrap uppercase">
                  <th className="py-2 pr-3 font-bold">Overall Pos</th>
                  <th className="px-2 py-2 font-bold">Name</th>
                  <th className="px-2 py-2 font-bold">Class</th>
                  <th className="px-2 py-2 font-bold">Class Pos</th>
                  <th className="px-2 py-2 font-bold">Average</th>
                  <th className="px-2 py-2 font-bold">Total</th>
                  <th className="pl-2 py-2 font-bold">Aggregate</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {result.topPerformers.map((student) => (
                  <tr key={student.entryKey} className="text-main">
                    <td className="py-2 pr-3 font-extrabold whitespace-nowrap text-blue-700 dark:text-blue-300">
                      {student.levelPosition}
                    </td>
                    <td className="px-2 py-2 font-bold">{student.name}</td>
                    <td className="px-2 py-2 whitespace-nowrap">{student.sourceStreamName}</td>
                    <td className="px-2 py-2 whitespace-nowrap">{student.classPosition}</td>
                    <td className="px-2 py-2 font-semibold whitespace-nowrap">
                      {student.averageScore}%
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">{student.totalScore}</td>
                    <td className="pl-2 py-2 whitespace-nowrap">
                      {student.aggregate !== null ? student.aggregate : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Full Combined Ranking Table */}
      <Card padding="md" className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 data-record="true" className="text-main text-base font-bold">
              Combined Ranking ({totalRows})
            </h2>
            {needsPagination && (
              <p className="text-muted text-[11px]">
                Showing {rangeStart}–{rangeEnd} of {totalRows} students
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative">
              <Search className="text-muted pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search student..."
                aria-label="Search combined students"
                className="border-border-strong bg-input text-main placeholder:text-muted w-full rounded-lg border py-2 pr-3 pl-8 text-base outline-none focus:ring-1 sm:w-48 sm:py-1.5 sm:text-xs"
              />
            </div>
            <select
              aria-label="Filter combined students by stream"
              value={effectiveStreamFilter}
              onChange={(e) => {
                onStreamFilterChange(e.target.value);
                setCurrentPage(1);
              }}
              className="border-border-strong bg-input text-main rounded-lg border px-2.5 py-2 text-base font-semibold outline-none sm:py-1.5 sm:text-xs"
            >
              <option value="ALL">All Streams</option>
              {result.streamSummaries.map((s) => (
                <option key={s.streamId} value={s.streamId}>
                  {s.streamName}
                </option>
              ))}
            </select>
          </div>
        </div>

        {totalRows === 0 ? (
          <p data-record="true" className="text-muted py-6 text-center text-xs">
            No students match the current search or stream filter.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[580px] text-left text-xs">
                <thead>
                  <tr className="border-border text-muted border-b text-[11px] whitespace-nowrap uppercase">
                    <th className="py-2 pr-3 font-bold">Overall Pos</th>
                    <th className="px-2 py-2 font-bold">Class</th>
                    <th className="px-2 py-2 font-bold">Class Pos</th>
                    <th className="px-2 py-2 font-bold">Name</th>
                    <th className="px-2 py-2 font-bold">Subjects</th>
                    <th className="px-2 py-2 font-bold">Total</th>
                    <th className="px-2 py-2 font-bold">Average</th>
                    <th className="pl-2 py-2 font-bold">Aggregate</th>
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {visibleRows.map((student) => (
                    <tr key={student.entryKey} className="text-main">
                      <td className="py-2 pr-3 font-bold whitespace-nowrap">
                        {student.levelPosition}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap">{student.sourceStreamName}</td>
                      <td className="px-2 py-2 whitespace-nowrap">{student.classPosition}</td>
                      <td className="px-2 py-2 font-semibold">{student.name}</td>
                      <td className="px-2 py-2 whitespace-nowrap">{student.subjects.length}</td>
                      <td className="px-2 py-2 whitespace-nowrap">{student.totalScore}</td>
                      <td className="px-2 py-2 font-semibold whitespace-nowrap">
                        {student.averageScore}%
                      </td>
                      <td className="pl-2 py-2 whitespace-nowrap">
                        {student.aggregate !== null ? student.aggregate : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {needsPagination && (
              <div className="border-border flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs">
                <div className="flex items-center gap-2">
                  {!showAllRows && (
                    <>
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        data-record="true"
                        className="border-border bg-subtle text-main hover:bg-surface inline-flex min-h-9 items-center gap-1 rounded-lg border px-2.5 py-1 font-bold disabled:opacity-45 sm:min-h-0"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        <span>Previous</span>
                      </button>
                      <span className="text-muted font-medium">
                        Page {safePage} of {totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        data-record="true"
                        className="border-border bg-subtle text-main hover:bg-surface inline-flex min-h-9 items-center gap-1 rounded-lg border px-2.5 py-1 font-bold disabled:opacity-45 sm:min-h-0"
                      >
                        <span>Next</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowAllRows((prev) => !prev);
                    setCurrentPage(1);
                  }}
                  data-record="true"
                  className="text-primary-text hover:underline min-h-9 px-2 font-bold sm:min-h-0"
                >
                  {showAllRows ? `Paginate (${PAGE_SIZE} per page)` : `Show all ${totalRows}`}
                </button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
