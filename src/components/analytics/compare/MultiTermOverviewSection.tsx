import { useState } from "react";
import { AlertTriangle, Award, BarChart3, Target, TrendingUp } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTheme } from "../../../hooks/useTheme";
import type {
  ClassTrajectoryPoint,
  MultiTermTrajectoryResult,
} from "../../../utils/termComparison";
import { getChartThemeColors } from "../../../utils/theme";
import { Card } from "../../ui/Card";
import { ChartCard } from "../ChartCard";
import { DeltaBadge } from "./DeltaBadge";

interface ClassTooltipPayloadItem {
  name?: string;
  value?: number | null;
  color?: string;
  payload?: ClassTrajectoryPoint;
}

function ClassTrajectoryTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ClassTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="border-border bg-elevated rounded-lg border p-3 text-xs shadow-lg">
      <p className="text-main font-bold">{point.label}</p>
      <p className="text-muted mt-0.5 text-[11px]">
        {point.gradedStudents} graded of {point.totalStudents} students
      </p>
      {point.gradedStudents === 0 ? (
        <p className="text-muted mt-1.5 italic">No scores recorded yet</p>
      ) : (
        <div className="mt-1.5 space-y-1 tabular-nums">
          {payload.map((entry) => (
            <div key={entry.name} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5">
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: entry.color }}
                />
                <span className="text-secondary">{entry.name}:</span>
              </span>
              <span className="text-main font-bold">
                {entry.value !== null && entry.value !== undefined ? `${entry.value}%` : "N/A"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AggregateTrajectoryTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ClassTrajectoryPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="border-border bg-elevated rounded-lg border p-3 text-xs shadow-lg">
      <p className="text-main font-bold">{point.label}</p>
      <p className="text-main mt-1 font-bold tabular-nums">
        {point.meanAggregate !== null
          ? `Mean Aggregate: ${point.meanAggregate.toFixed(1)}`
          : "No aggregate recorded"}
      </p>
    </div>
  );
}

interface MultiTermOverviewSectionProps {
  result: MultiTermTrajectoryResult;
}

export function MultiTermOverviewSection({ result }: MultiTermOverviewSectionProps) {
  const { resolvedTheme } = useTheme();
  const chartColors = getChartThemeColors(resolvedTheme);
  const [showExcellenceLine, setShowExcellenceLine] = useState(false);

  const gradedSeries = result.classOverviewSeries.filter((p) => p.averageScore !== null);
  const firstPoint = gradedSeries[0] ?? null;
  const latestPoint = gradedSeries[gradedSeries.length - 1] ?? null;
  const aggSeries = result.classOverviewSeries.filter((p) => p.meanAggregate !== null);
  const firstAggPoint = aggSeries[0] ?? null;
  const latestAggPoint = aggSeries[aggSeries.length - 1] ?? null;
  const hasAggregatePoints = result.supportsAggregateTrend && aggSeries.length > 0;
  const aggValues = aggSeries.map((p) => p.meanAggregate!);
  const aggYMin = aggValues.length > 0 ? Math.max(6, Math.floor(Math.min(...aggValues) - 2)) : 6;
  const aggYMax =
    aggValues.length > 0 ? Math.max(aggYMin + 2, Math.ceil(Math.max(...aggValues) + 2)) : 36;

  return (
    <div className="space-y-4">
      {result.warnings.length > 0 && (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          {result.warnings.map((warning) => (
            <div key={warning.code} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{warning.message}</span>
            </div>
          ))}
        </div>
      )}

      {!result.overallDeltas.hasComparableSpan && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900 dark:border-blue-800/70 dark:bg-blue-950/40 dark:text-blue-200">
          <span data-record="true">
            Fewer than two selected checkpoints have recorded scores yet. Unscored terms appear as
            gaps without skewing averages.
          </span>
        </div>
      )}

      {/* 4 KPI Trend Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Card padding="sm" className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span data-record="true" className="text-muted text-xs font-bold uppercase">
              Class Average
            </span>
            <TrendingUp className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          </div>
          <p className="text-main text-2xl font-black tabular-nums">
            {latestPoint?.averageScore !== null && latestPoint?.averageScore !== undefined
              ? `${latestPoint.averageScore}%`
              : "N/A"}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
            <span className="text-muted tabular-nums">
              {firstPoint && latestPoint && firstPoint !== latestPoint
                ? `${firstPoint.shortLabel}: ${firstPoint.averageScore}%`
                : "Span delta"}
            </span>
            <DeltaBadge delta={result.overallDeltas.averageScore} />
          </div>
        </Card>

        <Card padding="sm" className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span data-record="true" className="text-muted text-xs font-bold uppercase">
              Pass Rate
            </span>
            <Target className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="text-main text-2xl font-black tabular-nums">
            {latestPoint?.passRate !== null && latestPoint?.passRate !== undefined
              ? `${latestPoint.passRate}%`
              : "N/A"}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
            <span className="text-muted tabular-nums">
              {firstPoint && latestPoint && firstPoint !== latestPoint
                ? `${firstPoint.shortLabel}: ${firstPoint.passRate}%`
                : "Span delta"}
            </span>
            <DeltaBadge delta={result.overallDeltas.passRate} suffix=" pts" decimals={0} />
          </div>
        </Card>

        <Card padding="sm" className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span data-record="true" className="text-muted text-xs font-bold uppercase">
              Excellence (80%+)
            </span>
            <Award className="h-4 w-4 text-purple-600 dark:text-purple-400" />
          </div>
          <p className="text-main text-2xl font-black tabular-nums">
            {latestPoint?.excellenceRate !== null && latestPoint?.excellenceRate !== undefined
              ? `${latestPoint.excellenceRate}%`
              : "N/A"}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
            <span className="text-muted tabular-nums">
              {firstPoint && latestPoint && firstPoint !== latestPoint
                ? `${firstPoint.shortLabel}: ${firstPoint.excellenceRate}%`
                : "Span delta"}
            </span>
            <DeltaBadge delta={result.overallDeltas.excellenceRate} suffix=" pts" decimals={0} />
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
            {result.supportsAggregateTrend &&
            latestAggPoint?.meanAggregate !== null &&
            latestAggPoint?.meanAggregate !== undefined
              ? latestAggPoint.meanAggregate.toFixed(1)
              : "N/A"}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
            <span className="text-muted tabular-nums">
              {result.supportsAggregateTrend &&
              firstAggPoint?.meanAggregate !== null &&
              firstAggPoint?.meanAggregate !== undefined &&
              firstAggPoint !== latestAggPoint
                ? `${firstAggPoint.shortLabel}: ${firstAggPoint.meanAggregate.toFixed(1)}`
                : "Lower is stronger"}
            </span>
            <DeltaBadge
              delta={result.overallDeltas.meanAggregate}
              suffix=""
              decimals={1}
              lowerIsBetter={true}
            />
          </div>
        </Card>
      </div>

      {/* Trajectory Charts */}
      <div className={`grid grid-cols-1 gap-4 ${hasAggregatePoints ? "xl:grid-cols-3" : ""}`}>
        <ChartCard
          title="Class Performance Trajectory"
          icon={TrendingUp}
          className={hasAggregatePoints ? "xl:col-span-2" : ""}
        >
          <div data-no-print="true" className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p data-record="true" className="text-muted text-xs">
              Class Average (%) and Pass Rate (%) across selected checkpoints
            </p>
            <button
              type="button"
              onClick={() => setShowExcellenceLine((prev) => !prev)}
              aria-pressed={showExcellenceLine}
              data-record="true"
              className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                showExcellenceLine
                  ? "border-purple-500 bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300"
                  : "border-border bg-subtle text-secondary hover:text-main"
              }`}
            >
              {showExcellenceLine ? "Hide Excellence (80%+)" : "+ Show Excellence (80%+)"}
            </button>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%" debounce={50}>
              <LineChart
                data={result.classOverviewSeries}
                margin={{ top: 12, right: 16, left: -12, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  tick={{ fill: chartColors.axis, fontSize: 11 }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fill: chartColors.axis, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip content={<ClassTrajectoryTooltip />} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line
                  type="monotone"
                  dataKey="averageScore"
                  name="Class Average"
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "#2563eb" }}
                  activeDot={{ r: 6 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="passRate"
                  name="Pass Rate"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "#10b981" }}
                  activeDot={{ r: 6 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
                {showExcellenceLine && (
                  <Line
                    type="monotone"
                    dataKey="excellenceRate"
                    name="Excellence (80%+)"
                    stroke="#8b5cf6"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={{ r: 3.5, fill: "#8b5cf6" }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {hasAggregatePoints && (
          <ChartCard title="Mean Aggregate Trajectory" icon={BarChart3}>
            <p data-record="true" className="text-muted mb-3 text-xs">
              Lower GES aggregate is stronger (upward slope indicates improvement)
            </p>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%" debounce={50}>
                <LineChart
                  data={result.classOverviewSeries}
                  margin={{ top: 12, right: 16, left: -16, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fill: chartColors.axis, fontSize: 11 }}
                    tickLine={false}
                  />
                  <YAxis
                    reversed={true}
                    domain={[aggYMin, aggYMax]}
                    allowDecimals={false}
                    tick={{ fill: chartColors.axis, fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip content={<AggregateTrajectoryTooltip />} />
                  <Line
                    type="monotone"
                    dataKey="meanAggregate"
                    name="Mean Aggregate"
                    stroke="#f59e0b"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: "#f59e0b" }}
                    activeDot={{ r: 6 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        )}
      </div>
    </div>
  );
}
