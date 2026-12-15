import { useMemo, useState } from "react";
import { BookOpen, TrendingUp, UserCheck, X } from "lucide-react";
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
import {
  formatMatchMethodLabel,
  type ClassTrajectoryPoint,
  type StudentCheckpointPoint,
  type StudentTrajectory,
  type TrajectoryCheckpointSummary,
} from "../../../utils/termComparison";
import { getChartThemeColors } from "../../../utils/theme";
import { Modal } from "../../ui/Modal";
import { ChartCard } from "../ChartCard";
import { DeltaBadge } from "./DeltaBadge";
import { TRAJECTORY_SERIES_COLORS } from "./compareShared";

interface StudentOverallChartDatum {
  shortLabel: string;
  label: string;
  studentAvg: number | null;
  classAvg: number | null;
  status: StudentCheckpointPoint["status"];
  classPosition: string | null;
}

function StudentOverallTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: StudentOverallChartDatum }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  const statusText =
    row.status === "absent"
      ? "Absent / Not recorded in this term"
      : row.status === "ungraded"
        ? "Present (ungraded)"
        : row.status === "pending" && row.studentAvg === null
          ? "Pending (incomplete subjects)"
          : null;

  return (
    <div className="border-border bg-elevated rounded-lg border p-3 text-xs shadow-lg">
      <p className="text-main font-bold">{row.label}</p>
      {statusText ? (
        <p className="text-muted mt-1 italic">{statusText}</p>
      ) : (
        <p className="text-main mt-1 font-bold tabular-nums">
          Student Avg: {row.studentAvg}%
          {row.classPosition && row.classPosition !== "pending..."
            ? ` (Pos: ${row.classPosition})`
            : ""}
        </p>
      )}
      {row.classAvg !== null && (
        <p className="text-muted mt-0.5 tabular-nums">Class Avg: {row.classAvg}%</p>
      )}
    </div>
  );
}

interface StudentSubjectTooltipItem {
  name?: string;
  value?: number | null;
  color?: string;
  payload?: { label?: string };
}

function StudentSubjectTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: StudentSubjectTooltipItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const label = payload[0]?.payload?.label ?? "";

  return (
    <div className="border-border bg-elevated max-w-xs rounded-lg border p-3 text-xs shadow-lg">
      {label && <p className="text-main mb-1.5 font-bold">{label}</p>}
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

interface StudentTrajectoryDetailCardProps {
  student: StudentTrajectory;
  checkpoints: TrajectoryCheckpointSummary[];
  classOverviewSeries: ClassTrajectoryPoint[];
  onClose: () => void;
}

export function StudentTrajectoryDetailCard({
  student,
  checkpoints,
  classOverviewSeries,
  onClose,
}: StudentTrajectoryDetailCardProps) {
  const { resolvedTheme } = useTheme();
  const chartColors = getChartThemeColors(resolvedTheme);

  const subjectNames = useMemo(
    () => student.subjectTrajectories.map((s) => s.subjectName),
    [student.subjectTrajectories],
  );
  const trackKeySignature = `${student.trackKey}:${subjectNames.join("|")}`;

  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(() =>
    subjectNames.slice(0, 5),
  );
  const [prevSig, setPrevSig] = useState(trackKeySignature);
  if (trackKeySignature !== prevSig) {
    setPrevSig(trackKeySignature);
    setSelectedSubjects(subjectNames.slice(0, 5));
  }

  const overallChartData = useMemo<StudentOverallChartDatum[]>(
    () =>
      student.points.map((pt, idx) => ({
        shortLabel: pt.shortLabel,
        label: pt.label,
        studentAvg: pt.averageScore,
        classAvg: classOverviewSeries[idx]?.averageScore ?? null,
        status: pt.status,
        classPosition: pt.classPosition,
      })),
    [classOverviewSeries, student.points],
  );

  const subjectChartData = useMemo(
    () =>
      checkpoints.map((cp, idx) => {
        const row: Record<string, string | number | null> = {
          shortLabel: cp.shortLabel,
          label: cp.label,
        };
        for (const sub of student.subjectTrajectories) {
          row[sub.subjectName] = sub.scores[idx];
        }
        return row;
      }),
    [checkpoints, student.subjectTrajectories],
  );

  const activeSubjects = useMemo(() => {
    const allowed = new Set(subjectNames);
    return selectedSubjects.filter((s) => allowed.has(s));
  }, [selectedSubjects, subjectNames]);
  const activeSet = useMemo(() => new Set(activeSubjects), [activeSubjects]);

  const uniqueMatchMethods = useMemo(
    () => Array.from(new Set(student.matchMethods)),
    [student.matchMethods],
  );

  const toggleSubject = (name: string) => {
    setSelectedSubjects((prev) =>
      prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name],
    );
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      ariaLabel="Individual student trajectory"
      className="max-h-[90dvh] max-w-3xl overflow-y-auto p-4 sm:p-6"
    >
      <div className="space-y-4">
      {/* Header — strictly no data-record="true" on student identity or scores */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <UserCheck className="text-primary-text h-4 w-4 shrink-0" />
            <h3 className="text-main text-base font-black sm:text-lg">{student.name}</h3>
            <DeltaBadge delta={student.netDeltaAverage} />
            {student.netDeltaAggregate !== null && (
              <DeltaBadge
                delta={student.netDeltaAggregate}
                suffix=" agg"
                decimals={0}
                lowerIsBetter={true}
              />
            )}
          </div>
          <div className="text-muted flex flex-wrap items-center gap-2 text-xs">
            <span>{student.gender}</span>
            {student.admissionNumber && <span>&bull; {student.admissionNumber}</span>}
            <span>
              &bull; Present in {student.presentCount} of {student.totalCheckpoints} checkpoints
            </span>
            {student.alternateNames.length > 0 && (
              <span>&bull; Previously: {student.alternateNames.join(", ")}</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {uniqueMatchMethods.map((method) => (
              <span
                key={method}
                className="border-border bg-subtle text-secondary rounded-full border px-2 py-0.5 text-[11px] font-semibold"
              >
                {formatMatchMethodLabel(method)}
              </span>
            ))}
          </div>
        </div>

        <button
          type="button"
          data-no-print="true"
          onClick={onClose}
          aria-label="Close student trajectory"
          className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-bold sm:min-h-0"
        >
          <X className="h-3.5 w-3.5" />
          <span data-record="true">Close</span>
        </button>
      </div>

      {/* Checkpoint Status Strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {student.points.map((pt) => (
          <div
            key={pt.checkpointId}
            className={`rounded-xl border px-3 py-2 text-xs ${
              pt.present
                ? "border-border bg-subtle/50"
                : "border-border bg-subtle/20 border-dashed opacity-80"
            }`}
          >
            <p className="text-muted truncate text-[11px] font-bold">{pt.shortLabel}</p>
            {pt.status === "absent" ? (
              <p className="text-muted mt-0.5 font-semibold italic">Absent</p>
            ) : pt.status === "ungraded" ? (
              <p className="text-muted mt-0.5 font-semibold">Ungraded</p>
            ) : pt.status === "pending" && pt.averageScore === null ? (
              <p className="mt-0.5 font-semibold text-amber-700 dark:text-amber-300">
                Pending ({pt.recordedAverage ?? "—"}%)
              </p>
            ) : (
              <div className="mt-0.5 flex items-baseline justify-between gap-2 tabular-nums">
                <span className="text-main text-sm font-black">{pt.averageScore}%</span>
                {pt.classPosition && pt.classPosition !== "pending..." && (
                  <span className="text-muted text-[11px]">Pos {pt.classPosition}</span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Overall Student Trajectory Chart */}
      <ChartCard title="Student Average Trajectory" icon={TrendingUp}>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%" debounce={50}>
            <LineChart
              data={overallChartData}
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
              <Tooltip content={<StudentOverallTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line
                type="monotone"
                dataKey="studentAvg"
                name="Student Average"
                stroke="#2563eb"
                strokeWidth={2.5}
                dot={{ r: 4.5, fill: "#2563eb" }}
                activeDot={{ r: 6 }}
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="classAvg"
                name="Class Average"
                stroke="#94a3b8"
                strokeWidth={2}
                strokeDasharray="5 5"
                dot={{ r: 3, fill: "#94a3b8" }}
                connectNulls={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>

      {/* Per-Subject Progression Chart + Table */}
      {student.subjectTrajectories.length > 0 && (
        <div className="space-y-3">
          <ChartCard title="Subject Score Progression" icon={BookOpen}>
            <div data-no-print="true" className="mb-3 flex flex-wrap gap-1.5">
              {subjectNames.map((subName, idx) => {
                const isActive = activeSet.has(subName);
                const color = TRAJECTORY_SERIES_COLORS[idx % TRAJECTORY_SERIES_COLORS.length];
                return (
                  <button
                    key={subName}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => toggleSubject(subName)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                      isActive
                        ? "border-primary/50 bg-primary/10 text-main"
                        : "border-border bg-subtle/40 text-muted hover:text-secondary"
                    }`}
                  >
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: isActive ? color : "#94a3b8" }}
                    />
                    <span>{subName}</span>
                  </button>
                );
              })}
            </div>
            {activeSubjects.length > 0 && (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%" debounce={50}>
                  <LineChart
                    data={subjectChartData}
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
                    <Tooltip content={<StudentSubjectTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {activeSubjects.map((subName) => {
                      const idx = subjectNames.indexOf(subName);
                      const color =
                        TRAJECTORY_SERIES_COLORS[
                          (idx >= 0 ? idx : 0) % TRAJECTORY_SERIES_COLORS.length
                        ];
                      return (
                        <Line
                          key={subName}
                          type="monotone"
                          dataKey={subName}
                          name={subName}
                          stroke={color}
                          strokeWidth={2}
                          dot={{ r: 3.5, fill: color }}
                          connectNulls={false}
                          isAnimationActive={false}
                        />
                      );
                    })}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </ChartCard>

          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[480px] text-left text-xs">
              <thead className="bg-subtle">
                <tr className="border-border border-b">
                  <th scope="col" data-record="true" className="text-main px-3 py-2 font-bold">
                    Subject
                  </th>
                  {checkpoints.map((cp) => (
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
                    className="text-main px-3 py-2 text-right font-bold whitespace-nowrap"
                  >
                    Net &Delta;
                  </th>
                </tr>
              </thead>
              <tbody>
                {student.subjectTrajectories.map((sub) => (
                  <tr key={sub.subjectName} className="border-border border-b last:border-b-0">
                    <td className="text-main px-3 py-2 font-semibold whitespace-nowrap">
                      {sub.subjectName}
                    </td>
                    {sub.scores.map((score, idx) => (
                      <td
                        key={checkpoints[idx].id}
                        className="text-secondary px-3 py-2 text-right tabular-nums whitespace-nowrap"
                      >
                        {score !== null
                          ? `${score}%`
                          : student.points[idx]?.present
                            ? "—"
                            : "Absent"}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <DeltaBadge delta={sub.netDelta} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </div>
    </Modal>
  );
}
