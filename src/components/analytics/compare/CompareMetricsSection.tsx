import { useMemo } from "react";
import { AlertTriangle, Award, BarChart3, Target, TrendingUp, Users } from "lucide-react";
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
import { useTheme } from "../../../hooks/useTheme";
import type { TermComparisonResult } from "../../../utils/termComparison";
import { getChartThemeColors } from "../../../utils/theme";
import { Card } from "../../ui/Card";
import { ChartCard } from "../ChartCard";
import { DeltaBadge } from "./DeltaBadge";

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

interface CompareMetricsSectionProps {
  comparison: TermComparisonResult;
}

export function CompareMetricsSection({ comparison }: CompareMetricsSectionProps) {
  const { resolvedTheme } = useTheme();
  const chartColors = getChartThemeColors(resolvedTheme);

  const sharedSubjectChartData = useMemo(
    () =>
      comparison.subjectComparisons
        .filter((row) => row.presence === "both" && row.deltaAverage !== null)
        .map((row) => ({
          subject: row.subjectName,
          baselineAvg: row.baselineAverage,
          currentAvg: row.currentAverage,
          delta: row.deltaAverage!,
        })),
    [comparison.subjectComparisons],
  );

  const autoAlignedPairs = useMemo(() => {
    const pairs: string[] = [];
    const seen = new Set<string>();
    for (const group of comparison.subjectAlignment.groups) {
      for (const variant of group.variants) {
        if (variant.source === "auto" && variant.rawName !== group.canonicalName) {
          const label = `${variant.rawName} → ${group.canonicalName}`;
          if (!seen.has(label)) {
            seen.add(label);
            pairs.push(label);
          }
        }
      }
    }
    return pairs;
  }, [comparison.subjectAlignment.groups]);

  const hasGradeShifts = comparison.gradeDistributionComparison.length > 0;

  return (
    <>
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
            {comparison.current.gradedStudents > 0 ? `${comparison.current.averageScore}%` : "N/A"}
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
            {comparison.current.gradedStudents > 0 ? `${comparison.current.medianScore}%` : "N/A"}{" "}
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
              {comparison.baseline.gradedStudents > 0 ? `${comparison.baseline.passRate}%` : "N/A"}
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
            <DeltaBadge delta={comparison.kpiDeltas.excellenceRate} suffix=" pts" decimals={0} />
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
                        entry.delta > 0 ? "#10b981" : entry.delta < 0 ? "#ef4444" : "#94a3b8"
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
          {autoAlignedPairs.length > 0 && (
            <p className="text-muted mb-3 text-xs">
              <span data-record="true">Auto-aligned GES aliases:</span>{" "}
              {autoAlignedPairs.join(", ")}
            </p>
          )}
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead className="bg-subtle">
                <tr className="border-border border-b">
                  <th scope="col" data-record="true" className="text-main px-3 py-2 font-bold uppercase">
                    Subject
                  </th>
                  <th
                    scope="col"
                    data-record="true"
                    className="text-main px-3 py-2 text-right font-bold uppercase"
                  >
                    Baseline Avg
                  </th>
                  <th
                    scope="col"
                    data-record="true"
                    className="text-main px-3 py-2 text-right font-bold uppercase"
                  >
                    Current Avg
                  </th>
                  <th
                    scope="col"
                    data-record="true"
                    className="text-main px-3 py-2 text-right font-bold uppercase"
                  >
                    &Delta; Avg
                  </th>
                  <th
                    scope="col"
                    data-record="true"
                    className="text-main px-3 py-2 text-right font-bold uppercase"
                  >
                    Pass Rate
                  </th>
                  <th
                    scope="col"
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
      <div className={`grid grid-cols-1 gap-4 ${hasGradeShifts ? "lg:grid-cols-2" : ""}`}>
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

        {hasGradeShifts && (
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
    </>
  );
}
