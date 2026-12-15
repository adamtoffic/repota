import { useMemo, useState } from "react";
import { BookOpen } from "lucide-react";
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
import type { MultiTermTrajectoryResult } from "../../../utils/termComparison";
import { getChartThemeColors } from "../../../utils/theme";
import { Card } from "../../ui/Card";
import { ChartCard } from "../ChartCard";
import { DeltaBadge } from "./DeltaBadge";
import { TRAJECTORY_SERIES_COLORS } from "./compareShared";

interface SubjectTooltipPayloadItem {
  name?: string;
  value?: number | null;
  color?: string;
  payload?: {
    shortLabel?: string;
    label?: string;
  };
}

function SubjectTrendsTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: SubjectTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const header = payload[0]?.payload?.label || payload[0]?.payload?.shortLabel || "";

  return (
    <div className="border-border bg-elevated max-w-xs rounded-lg border p-3 text-xs shadow-lg">
      {header && <p className="text-main mb-1.5 font-bold">{header}</p>}
      <div className="space-y-1 tabular-nums">
        {payload.map((entry) => (
          <div key={entry.name} className="flex items-center justify-between gap-4">
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              <span className="text-secondary truncate">{entry.name}:</span>
            </span>
            <span className="text-main shrink-0 font-bold">
              {entry.value !== null && entry.value !== undefined ? `${entry.value}%` : "N/A"}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface MultiTermSubjectTrendsSectionProps {
  result: MultiTermTrajectoryResult;
}

export function MultiTermSubjectTrendsSection({ result }: MultiTermSubjectTrendsSectionProps) {
  const { resolvedTheme } = useTheme();
  const chartColors = getChartThemeColors(resolvedTheme);

  const allSubjectNames = useMemo(
    () => result.subjectTrends.map((s) => s.subjectName),
    [result.subjectTrends],
  );
  const subjectSignature = useMemo(() => allSubjectNames.join("|"), [allSubjectNames]);

  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(() =>
    allSubjectNames.slice(0, 5),
  );
  const [prevSignature, setPrevSignature] = useState(subjectSignature);
  if (subjectSignature !== prevSignature) {
    setPrevSignature(subjectSignature);
    setSelectedSubjects(allSubjectNames.slice(0, 5));
  }

  const colorBySubject = useMemo(() => {
    const map = new Map<string, string>();
    allSubjectNames.forEach((name, idx) => {
      map.set(name, TRAJECTORY_SERIES_COLORS[idx % TRAJECTORY_SERIES_COLORS.length]);
    });
    return map;
  }, [allSubjectNames]);

  const activeSubjects = useMemo(() => {
    const allowed = new Set(allSubjectNames);
    return selectedSubjects.filter((s) => allowed.has(s));
  }, [allSubjectNames, selectedSubjects]);

  const activeSet = useMemo(() => new Set(activeSubjects), [activeSubjects]);

  const autoAlignedPairs = useMemo(() => {
    const pairs: string[] = [];
    const seen = new Set<string>();
    for (const group of result.subjectAlignment.groups) {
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
  }, [result.subjectAlignment.groups]);

  if (result.subjectTrends.length === 0) {
    return null;
  }

  const toggleSubject = (subjectName: string) => {
    setSelectedSubjects((prev) =>
      prev.includes(subjectName) ? prev.filter((s) => s !== subjectName) : [...prev, subjectName],
    );
  };

  return (
    <div className="space-y-4">
      <ChartCard title="Subject Average Trends" icon={BookOpen}>
        <div data-no-print="true" className="mb-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span data-record="true" className="text-muted text-xs">
              Toggle subjects to keep trend lines clear
            </span>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setSelectedSubjects(allSubjectNames.slice(0, 5))}
                data-record="true"
                className="border-border bg-subtle text-secondary hover:text-main rounded-md border px-2.5 py-1 font-bold"
              >
                Top 5
              </button>
              <button
                type="button"
                onClick={() => setSelectedSubjects(allSubjectNames)}
                data-record="true"
                className="border-border bg-subtle text-secondary hover:text-main rounded-md border px-2.5 py-1 font-bold"
              >
                All ({allSubjectNames.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedSubjects([])}
                data-record="true"
                className="border-border bg-subtle text-secondary hover:text-main rounded-md border px-2.5 py-1 font-bold"
              >
                Clear
              </button>
            </div>
          </div>

          <div
            role="group"
            aria-label="Toggle subject trend lines"
            className="flex flex-wrap gap-1.5"
          >
            {allSubjectNames.map((subjectName) => {
              const isActive = activeSet.has(subjectName);
              const color = colorBySubject.get(subjectName) ?? "#2563eb";
              return (
                <button
                  key={subjectName}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => toggleSubject(subjectName)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                    isActive
                      ? "border-primary/50 bg-primary/10 text-main"
                      : "border-border bg-subtle/40 text-muted hover:text-secondary"
                  }`}
                >
                  <span
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: isActive ? color : "#94a3b8" }}
                  />
                  <span>{subjectName}</span>
                </button>
              );
            })}
          </div>
        </div>

        {activeSubjects.length === 0 ? (
          <div className="border-border bg-subtle/40 rounded-xl border border-dashed py-12 text-center text-xs">
            <p data-record="true" className="text-muted">
              Select at least one subject above to display subject trajectory lines.
            </p>
          </div>
        ) : (
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%" debounce={50}>
              <LineChart
                data={result.subjectChartData}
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
                <Tooltip content={<SubjectTrendsTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {activeSubjects.map((subjectName) => {
                  const color = colorBySubject.get(subjectName) ?? "#2563eb";
                  return (
                    <Line
                      key={subjectName}
                      type="monotone"
                      dataKey={subjectName}
                      name={subjectName}
                      stroke={color}
                      strokeWidth={2}
                      dot={{ r: 3.5, fill: color }}
                      activeDot={{ r: 5 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  );
                })}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {autoAlignedPairs.length > 0 && (
          <p className="text-muted mt-3 text-xs">
            <span data-record="true">Auto-aligned GES aliases:</span> {autoAlignedPairs.join(", ")}
          </p>
        )}
      </ChartCard>

      {/* Multi-Checkpoint Subject Table */}
      <Card padding="md" className="space-y-3">
        <h3 data-record="true" className="text-main text-base font-bold">
          Subject Trajectory Table
        </h3>
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead className="bg-subtle">
              <tr className="border-border border-b">
                <th scope="col" data-record="true" className="text-main px-3 py-2 font-bold uppercase">
                  Subject
                </th>
                {result.checkpoints.map((cp) => (
                  <th
                    key={cp.id}
                    scope="col"
                    className="text-main px-3 py-2 text-right font-bold whitespace-nowrap"
                  >
                    {cp.shortLabel}
                  </th>
                ))}
                <th
                  scope="col"
                  data-record="true"
                  className="text-main px-3 py-2 text-right font-bold uppercase whitespace-nowrap"
                >
                  Net &Delta;
                </th>
              </tr>
            </thead>
            <tbody>
              {result.subjectTrends.map((series) => (
                <tr key={series.subjectName} className="border-border border-b last:border-b-0">
                  <td className="text-main px-3 py-2.5 font-semibold whitespace-nowrap">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: colorBySubject.get(series.subjectName) ?? "#2563eb",
                        }}
                      />
                      <span>{series.subjectName}</span>
                    </span>
                  </td>
                  {series.points.map((pt) => (
                    <td
                      key={pt.checkpointId}
                      className="text-secondary px-3 py-2.5 text-right tabular-nums whitespace-nowrap"
                    >
                      {pt.average !== null ? `${pt.average}%` : "—"}
                    </td>
                  ))}
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <DeltaBadge delta={series.netDelta} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
