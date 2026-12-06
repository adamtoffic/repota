import { useMemo } from "react";
import {
  Award,
  BarChart3,
  BookOpen,
  Download,
  Edit3,
  Layers,
  Printer,
  Target,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  buildStreamSubjectComparison,
  type CombinedLevelResult,
  type CombinedRankCriterion,
} from "../../utils/levelRanking";
import { ComposedChart } from "../charts/ComposedChart";
import { Card } from "../ui/Card";
import { ChartCard } from "./ChartCard";
import { StatCard } from "./StatCard";

const STREAM_CHART_COLORS = [
  "#2563eb",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#0ea5e9",
];

const STREAM_TAG_CLASSES = [
  "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  "bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300",
  "bg-pink-100 text-pink-800 dark:bg-pink-950/60 dark:text-pink-300",
];

interface AnalyticsStreamsTabProps {
  groupName: string;
  result: CombinedLevelResult;
  onRankByChange: (next: CombinedRankCriterion) => void;
  onExportCsv: () => void;
  onPrintBroadsheet: () => void;
  onEditGroup: () => void;
}

export function AnalyticsStreamsTab({
  groupName,
  result,
  onRankByChange,
  onExportCsv,
  onPrintBroadsheet,
  onEditGroup,
}: AnalyticsStreamsTabProps) {
  const subjectComparison = useMemo(
    () => buildStreamSubjectComparison(result),
    [result],
  );

  const streamTagClassById = useMemo(() => {
    const map = new Map<string, string>();
    result.streamSummaries.forEach((summary, idx) => {
      map.set(summary.streamId, STREAM_TAG_CLASSES[idx % STREAM_TAG_CLASSES.length]);
    });
    return map;
  }, [result.streamSummaries]);

  const streamPerformanceChartData = useMemo(
    () =>
      result.streamSummaries.map((s) => ({
        name: s.streamName,
        Average: s.averageScore,
        "Pass Rate": s.passRate,
        Excellence: s.excellenceRate,
      })),
    [result.streamSummaries],
  );

  const genderBalanceChartData = useMemo(
    () =>
      result.streamSummaries.map((s) => ({
        name: s.streamName,
        Male: s.maleCount,
        Female: s.femaleCount,
      })),
    [result.streamSummaries],
  );

  const subjectChartData = useMemo(
    () =>
      subjectComparison.slice(0, 10).map((row) => {
        const entry: { name: string; [key: string]: string | number | null | undefined } = {
          name: row.subjectName,
        };
        for (const stream of result.streamSummaries) {
          const stats = row.byStream[stream.streamId];
          if (stats?.average !== null && stats?.average !== undefined) {
            entry[stream.streamId] = stats.average;
          }
        }
        return entry;
      }),
    [result.streamSummaries, subjectComparison],
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header / Action Strip */}
      <Card padding="sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="bg-primary/10 text-primary-text inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold">
              <Layers className="h-3.5 w-3.5" />
              <span>{groupName}</span>
            </span>
            <span className="text-muted text-xs">
              {result.overallStats.totalStudents} students across {result.includedStreamCount}{" "}
              {result.includedStreamCount === 1 ? "stream" : "streams"}
            </span>
            {result.supportsAggregateRanking && (
              <label
                htmlFor="analytics-level-rank-by-aggregate"
                className="border-border bg-subtle text-main inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl border px-3 py-1 text-xs font-bold"
              >
                <input
                  id="analytics-level-rank-by-aggregate"
                  type="checkbox"
                  checked={result.effectiveRankBy === "aggregate"}
                  onChange={(e) => onRankByChange(e.target.checked ? "aggregate" : "average")}
                  className="accent-primary h-4 w-4 rounded"
                />
                <span data-record="true">Rank by Aggregate (lowest first)</span>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2" data-no-print="true">
            <button
              type="button"
              onClick={onEditGroup}
              data-record="true"
              className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>Edit Group</span>
            </button>
            <button
              type="button"
              disabled={result.rankedStudents.length === 0}
              onClick={onExportCsv}
              data-record="true"
              className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>Export Combined CSV</span>
            </button>
            <button
              type="button"
              disabled={result.rankedStudents.length === 0}
              onClick={onPrintBroadsheet}
              data-record="true"
              className="bg-primary hover:bg-primary/90 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-sm disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print Combined Broadsheet</span>
            </button>
          </div>
        </div>
      </Card>

      {/* Level KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <StatCard
          title="Pooled Students"
          value={result.overallStats.totalStudents}
          icon={Users}
          color="blue"
          subtitle={`${result.overallStats.gradedStudents} ranked • ${result.overallStats.pendingStudents} pending`}
        />
        <StatCard
          title="Level Average"
          value={`${result.overallStats.averageScore}%`}
          icon={TrendingUp}
          color="green"
          subtitle={`Median: ${result.overallStats.medianScore}%`}
        />
        <StatCard
          title="Pass Rate"
          value={`${result.overallStats.passRate}%`}
          icon={Target}
          color="amber"
          subtitle={`High ${result.overallStats.highestScore}% / Low ${result.overallStats.lowestScore}%`}
        />
        <StatCard
          title="Excellence"
          value={`${result.overallStats.excellenceRate}%`}
          icon={Award}
          color="purple"
          subtitle={`Ranked by ${result.effectiveRankBy === "aggregate" ? "Aggregate" : "Average"}`}
        />
        {result.overallStats.meanAggregate !== null && (
          <StatCard
            title="Mean Aggregate"
            value={result.overallStats.meanAggregate}
            icon={BarChart3}
            color="blue"
            subtitle="Lower is stronger"
          />
        )}
      </div>

      {/* Stream Performance & Gender Balance Charts */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <ChartCard title="Stream Average, Pass & Excellence (%)" icon={BarChart3}>
          <ComposedChart
            data={streamPerformanceChartData}
            barKeys={[
              { key: "Average", color: "#2563eb", name: "Avg (%)" },
              { key: "Pass Rate", color: "#10b981", name: "Pass (%)" },
              { key: "Excellence", color: "#8b5cf6", name: "Excellence (%)" },
            ]}
            height={280}
          />
        </ChartCard>

        <ChartCard title="Gender Balance Across Streams" icon={Users}>
          <ComposedChart
            data={genderBalanceChartData}
            barKeys={[
              { key: "Male", color: "#3b82f6", name: "Male" },
              { key: "Female", color: "#ec4899", name: "Female" },
            ]}
            height={280}
          />
        </ChartCard>
      </div>

      {/* Stream-vs-Stream Breakdown Table */}
      <Card padding="md" className="space-y-3">
        <h2 data-record="true" className="text-main text-base font-bold">
          Stream-vs-Stream Breakdown
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead>
              <tr className="border-border text-muted border-b text-[11px] whitespace-nowrap uppercase">
                <th className="py-2 pr-3 font-bold">Stream</th>
                <th className="px-2 py-2 font-bold">Students</th>
                <th className="px-2 py-2 font-bold">Avg (%)</th>
                <th className="px-2 py-2 font-bold">High / Low</th>
                <th className="px-2 py-2 font-bold">Pass Rate</th>
                <th className="px-2 py-2 font-bold">Excellence</th>
                <th className="px-2 py-2 font-bold">Mean Agg</th>
                <th className="pl-2 py-2 font-bold">Gender (M / F)</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {result.streamSummaries.map((summary) => {
                const genderTotal = summary.maleCount + summary.femaleCount;
                const malePct =
                  genderTotal > 0 ? Math.round((summary.maleCount / genderTotal) * 100) : 0;
                const femalePct = genderTotal > 0 ? 100 - malePct : 0;

                return (
                  <tr key={summary.streamId} className="text-main">
                    <td className="py-2.5 pr-3 font-bold whitespace-nowrap">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                          streamTagClassById.get(summary.streamId) ?? "bg-subtle text-main"
                        }`}
                      >
                        {summary.streamName}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 whitespace-nowrap">
                      {summary.totalStudents}
                      {summary.pendingStudents > 0 && (
                        <span className="text-muted"> ({summary.pendingStudents} pending)</span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 font-semibold whitespace-nowrap">
                      {summary.averageScore}%
                    </td>
                    <td className="px-2 py-2.5 whitespace-nowrap">
                      {summary.highestScore}% / {summary.lowestScore}%
                    </td>
                    <td className="px-2 py-2.5 whitespace-nowrap">{summary.passRate}%</td>
                    <td className="px-2 py-2.5 whitespace-nowrap">{summary.excellenceRate}%</td>
                    <td className="px-2 py-2.5 whitespace-nowrap">
                      {summary.meanAggregate !== null ? summary.meanAggregate : "—"}
                    </td>
                    <td className="pl-2 py-2.5 whitespace-nowrap">
                      {summary.maleCount} / {summary.femaleCount}
                      {genderTotal > 0 && (
                        <span className="text-muted">
                          {" "}
                          ({malePct}% / {femalePct}%)
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Subject Comparison Across Streams */}
      {subjectComparison.length > 0 && (
        <>
          <ChartCard title="Subject Averages Across Streams (%)" icon={BookOpen}>
            <ComposedChart
              data={subjectChartData}
              barKeys={result.streamSummaries.map((stream, index) => ({
                key: stream.streamId,
                color: STREAM_CHART_COLORS[index % STREAM_CHART_COLORS.length],
                name: stream.streamName,
              }))}
              height={320}
            />
          </ChartCard>

          <Card padding="md" className="space-y-3">
            <h2 data-record="true" className="text-main text-base font-bold">
              Subject Comparison Table
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead>
                  <tr className="border-border text-muted border-b text-[11px] whitespace-nowrap uppercase">
                    <th className="py-2 pr-3 font-bold">Subject</th>
                    {result.streamSummaries.map((s) => (
                      <th key={s.streamId} className="px-2 py-2 font-bold">
                        {s.streamName}
                      </th>
                    ))}
                    <th className="px-2 py-2 font-bold">Level Avg</th>
                    <th className="px-2 py-2 font-bold">Pass Rate</th>
                    <th className="pl-2 py-2 font-bold">Spread</th>
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {subjectComparison.map((row) => (
                    <tr key={row.subjectName} className="text-main">
                      <td className="py-2 pr-3 font-bold whitespace-nowrap">{row.subjectName}</td>
                      {result.streamSummaries.map((s) => {
                        const cell = row.byStream[s.streamId];
                        const isTop = row.highestStreamId === s.streamId;
                        return (
                          <td
                            key={s.streamId}
                            className={`px-2 py-2 whitespace-nowrap ${
                              isTop ? "font-extrabold text-emerald-700 dark:text-emerald-400" : ""
                            }`}
                          >
                            {cell?.average !== null && cell?.average !== undefined
                              ? `${cell.average}%`
                              : "—"}
                          </td>
                        );
                      })}
                      <td className="px-2 py-2 font-semibold whitespace-nowrap">
                        {row.overallAverage}%
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap">{row.overallPassRate}%</td>
                      <td className="pl-2 py-2 whitespace-nowrap">
                        {row.spread > 0 ? `${row.spread}%` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* Overall Top 10 with Stream Tags */}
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
                  <th className="px-2 py-2 font-bold">Stream</th>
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
                    <td className="px-2 py-2 whitespace-nowrap">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                          streamTagClassById.get(student.sourceStreamId) ?? "bg-subtle text-main"
                        }`}
                      >
                        {student.sourceStreamName}
                      </span>
                    </td>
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
    </div>
  );
}
