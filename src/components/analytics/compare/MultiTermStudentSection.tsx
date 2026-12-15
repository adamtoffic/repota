import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Link2,
  Search,
  TrendingUp,
  Unlink,
  UserCheck,
} from "lucide-react";
import {
  formatMatchMethodLabel,
  type MultiTermManualLink,
  type MultiTermTrajectoryResult,
  type SingleCheckpointStudent,
} from "../../../utils/termComparison";
import { Card } from "../../ui/Card";
import { DeltaBadge } from "./DeltaBadge";
import { StudentTrajectoryDetailCard } from "./StudentTrajectoryDetailCard";

type StudentTrendFilter = "all" | "improving" | "declining" | "partial";

interface MultiTermStudentSectionProps {
  result: MultiTermTrajectoryResult;
  selectedTrackKey: string | null;
  onSelectTrackKey: (trackKey: string | null) => void;
  manualLinks: MultiTermManualLink[];
  onManualLinksChange: (links: MultiTermManualLink[]) => void;
  includePendingStudents: boolean;
  onIncludePendingChange: (include: boolean) => void;
  showToast: (message: string, type?: "success" | "error" | "info") => void;
}

const PAGE_SIZE = 40;

function encodeStudentRef(checkpointId: string, studentId: string): string {
  return `${checkpointId}::${studentId}`;
}

function decodeStudentRef(encoded: string): { checkpointId: string; studentId: string } | null {
  const sep = encoded.indexOf("::");
  if (sep <= 0) return null;
  const checkpointId = encoded.slice(0, sep);
  const studentId = encoded.slice(sep + 2);
  if (!checkpointId || !studentId) return null;
  return { checkpointId, studentId };
}

export function MultiTermStudentSection({
  result,
  selectedTrackKey,
  onSelectTrackKey,
  manualLinks,
  onManualLinksChange,
  includePendingStudents,
  onIncludePendingChange,
  showToast,
}: MultiTermStudentSectionProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [trendFilter, setTrendFilter] = useState<StudentTrendFilter>("all");
  const [showAllStudents, setShowAllStudents] = useState(false);
  const [showUnmatchedPanel, setShowUnmatchedPanel] = useState(false);
  const [sourceRef, setSourceRef] = useState("");
  const [targetRef, setTargetRef] = useState("");

  const cohortSummary = result.cohortSummary;

  const selectedStudent = useMemo(
    () =>
      selectedTrackKey
        ? result.studentTrajectories.find((s) => s.trackKey === selectedTrackKey) ?? null
        : null,
    [result.studentTrajectories, selectedTrackKey],
  );

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return result.studentTrajectories.filter((student) => {
      if (trendFilter === "improving" && student.trendDirection !== "improving") return false;
      if (trendFilter === "declining" && student.trendDirection !== "declining") return false;
      if (trendFilter === "partial" && !student.hasAttendanceGaps) return false;
      if (q) {
        const matchesName =
          student.name.toLowerCase().includes(q) ||
          student.alternateNames.some((alt) => alt.toLowerCase().includes(q)) ||
          (student.admissionNumber ?? "").toLowerCase().includes(q);
        if (!matchesName) return false;
      }
      return true;
    });
  }, [result.studentTrajectories, searchQuery, trendFilter]);

  const singleStudentsByCheckpoint = useMemo(() => {
    const groups = new Map<string, SingleCheckpointStudent[]>();
    for (const item of result.singleCheckpointStudents) {
      const list = groups.get(item.checkpointId) ?? [];
      list.push(item);
      groups.set(item.checkpointId, list);
    }
    return groups;
  }, [result.singleCheckpointStudents]);

  const parsedSource = decodeStudentRef(sourceRef);
  const targetOptions = useMemo(() => {
    if (!parsedSource) return [];
    const singleTargets = result.singleCheckpointStudents
      .filter((s) => s.checkpointId !== parsedSource.checkpointId)
      .map((s) => ({
        value: encodeStudentRef(s.checkpointId, s.id),
        label: `[${s.checkpointShortLabel}] ${s.name}${s.averageScore !== null ? ` (${s.averageScore}%)` : ""}`,
      }));

    const trackTargets = result.studentTrajectories
      .filter((track) => {
        if (!track.hasAttendanceGaps) return false;
        const pointInSourceCp = track.points.find(
          (p) => p.checkpointId === parsedSource.checkpointId,
        );
        return Boolean(pointInSourceCp && !pointInSourceCp.present);
      })
      .map((track) => {
        const presentPoints = track.points.filter((p) => p.present && p.studentId);
        const anchor = presentPoints[0];
        if (!anchor || !anchor.studentId) return null;
        const termList = presentPoints.map((p) => p.shortLabel).join(", ");
        return {
          value: encodeStudentRef(anchor.checkpointId, anchor.studentId),
          label: `[Trajectory: ${termList}] ${track.name}`,
        };
      })
      .filter((item): item is { value: string; label: string } => item !== null);

    return [...singleTargets, ...trackTargets];
  }, [parsedSource, result.singleCheckpointStudents, result.studentTrajectories]);

  const canPairAnyStudent = useMemo(() => {
    if (result.singleCheckpointStudents.length === 0) return false;
    if (result.singleCheckpointStudents.length >= 2) {
      const uniqueCps = new Set(result.singleCheckpointStudents.map((s) => s.checkpointId));
      if (uniqueCps.size >= 2) return true;
    }
    return result.singleCheckpointStudents.some((single) =>
      result.studentTrajectories.some((track) => {
        if (!track.hasAttendanceGaps) return false;
        const pt = track.points.find((p) => p.checkpointId === single.checkpointId);
        return Boolean(pt && !pt.present);
      }),
    );
  }, [result.singleCheckpointStudents, result.studentTrajectories]);

  if (result.effectiveMode !== "longitudinal" || !cohortSummary) {
    return null;
  }

  const visibleStudents = showAllStudents
    ? filteredStudents
    : filteredStudents.slice(0, PAGE_SIZE);

  const handlePair = () => {
    const src = decodeStudentRef(sourceRef);
    const tgt = decodeStudentRef(targetRef);
    if (!src || !tgt || src.checkpointId === tgt.checkpointId) return;

    const alreadyExists = manualLinks.some(
      (link) =>
        (link.sourceCheckpointId === src.checkpointId &&
          link.sourceStudentId === src.studentId &&
          link.targetCheckpointId === tgt.checkpointId &&
          link.targetStudentId === tgt.studentId) ||
        (link.sourceCheckpointId === tgt.checkpointId &&
          link.sourceStudentId === tgt.studentId &&
          link.targetCheckpointId === src.checkpointId &&
          link.targetStudentId === src.studentId),
    );
    if (alreadyExists) return;

    onManualLinksChange([
      ...manualLinks,
      {
        sourceCheckpointId: src.checkpointId,
        sourceStudentId: src.studentId,
        targetCheckpointId: tgt.checkpointId,
        targetStudentId: tgt.studentId,
      },
    ]);
    setSourceRef("");
    setTargetRef("");
    showToast("Students linked across checkpoints.", "success");
  };

  const handleRemoveLink = (targetLink: MultiTermManualLink) => {
    onManualLinksChange(
      manualLinks.filter(
        (item) =>
          !(
            item.sourceCheckpointId === targetLink.sourceCheckpointId &&
            item.sourceStudentId === targetLink.sourceStudentId &&
            item.targetCheckpointId === targetLink.targetCheckpointId &&
            item.targetStudentId === targetLink.targetStudentId
          ),
      ),
    );
  };

  return (
    <div className="space-y-4">
      {/* Cohort Summary */}
      <Card padding="md" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3
            data-record="true"
            className="text-main flex items-center gap-2 text-base font-bold"
          >
            <UserCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>Longitudinal Cohort Trajectories</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              {cohortSummary.improvingCount} Improving
            </span>
            <span className="rounded-full bg-red-100 px-2.5 py-0.5 font-bold text-red-700 dark:bg-red-950/60 dark:text-red-300">
              {cohortSummary.decliningCount} Declining
            </span>
            <span className="bg-subtle text-secondary rounded-full px-2.5 py-0.5 font-bold">
              {cohortSummary.trackedStudentsCount} Tracked
            </span>
          </div>
        </div>

        <p className="text-muted text-xs">
          {cohortSummary.fullAttendanceCount} present in all checkpoints
          {cohortSummary.partialAttendanceCount > 0 &&
            ` • ${cohortSummary.partialAttendanceCount} with absent/gap checkpoints (never filled with 0s)`}
          {cohortSummary.singleCheckpointCount > 0 &&
            ` • ${cohortSummary.singleCheckpointCount} single-term only`}
        </p>

        {(cohortSummary.pendingCheckpointEntriesCount > 0 || includePendingStudents) && (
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
                  Include pending checkpoint records (average over scored subjects only)
                </span>
                <span className="text-muted block text-[11px] font-normal">
                  When unchecked, incomplete checkpoints show a gap instead of skewing trend lines.
                </span>
              </span>
            </label>
          </div>
        )}
      </Card>

      {/* Selected Student Trajectory Breakdown */}
      {selectedStudent && (
        <StudentTrajectoryDetailCard
          student={selectedStudent}
          checkpoints={result.checkpoints}
          classOverviewSeries={result.classOverviewSeries}
          onClose={() => onSelectTrackKey(null)}
        />
      )}

      {/* Clickable Student Trajectory List */}
      <Card padding="md" className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 data-record="true" className="text-main flex items-center gap-2 text-sm font-bold sm:text-base">
              <TrendingUp className="text-primary-text h-4 w-4" />
              <span>Student Trajectory Breakdown</span>
            </h3>
            <p data-record="true" className="text-muted mt-0.5 text-xs">
              Click any student row to inspect their individual term-by-term and subject progression.
            </p>
          </div>
        </div>

        <div data-no-print="true" className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setShowAllStudents(false);
              }}
              aria-label="Search tracked students"
              placeholder="Search student name or admission no..."
              className="border-border-strong bg-input text-main w-full rounded-lg border py-2 pr-3 pl-9 text-base outline-none focus:ring-1 sm:py-1.5 sm:text-xs"
            />
          </div>

          <div
            role="group"
            aria-label="Filter student trajectories"
            className="flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                { id: "all", label: `All (${result.studentTrajectories.length})` },
                { id: "improving", label: `Improving (${cohortSummary.improvingCount})` },
                { id: "declining", label: `Declining (${cohortSummary.decliningCount})` },
                { id: "partial", label: `Partial (${cohortSummary.partialAttendanceCount})` },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                aria-pressed={trendFilter === pill.id}
                onClick={() => {
                  setTrendFilter(pill.id);
                  setShowAllStudents(false);
                }}
                data-record="true"
                className={`rounded-full border px-2.5 py-1 text-xs font-bold transition ${
                  trendFilter === pill.id
                    ? "border-primary bg-primary text-white"
                    : "border-border bg-subtle text-secondary hover:text-main"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {visibleStudents.length === 0 ? (
          <p data-record="true" className="text-muted py-4 text-center text-xs">
            No tracked students match the current filter.
          </p>
        ) : (
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[580px] text-left text-xs">
              <thead className="bg-subtle">
                <tr className="border-border border-b">
                  <th scope="col" data-record="true" className="text-main px-3 py-2 font-bold">
                    Student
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
                    className="text-main px-3 py-2 text-right font-bold whitespace-nowrap"
                  >
                    Net &Delta;
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleStudents.map((student) => {
                  const isSelected = selectedStudent?.trackKey === student.trackKey;
                  return (
                    <tr
                      key={student.trackKey}
                      className={`border-border border-b transition-colors last:border-b-0 ${
                        isSelected ? "bg-primary/10" : "hover:bg-subtle/50"
                      }`}
                    >
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() =>
                            onSelectTrackKey(isSelected ? null : student.trackKey)
                          }
                          className="group flex w-full flex-col text-left focus:outline-none"
                        >
                          <span className="text-main group-hover:text-primary-text font-semibold underline-offset-2 group-hover:underline">
                            {student.name}
                          </span>
                          <span className="text-muted text-[11px]">
                            {student.presentCount}/{student.totalCheckpoints} terms
                            {student.hasAttendanceGaps ? " • Gap" : ""}
                            {student.matchMethods.length > 0
                              ? ` • ${formatMatchMethodLabel(student.matchMethods[0])}`
                              : ""}
                          </span>
                        </button>
                      </td>
                      {student.points.map((pt) => (
                        <td
                          key={pt.checkpointId}
                          className="px-3 py-2 text-right tabular-nums whitespace-nowrap"
                        >
                          {pt.averageScore !== null ? (
                            <span className="text-main font-semibold">{pt.averageScore}%</span>
                          ) : pt.status === "absent" ? (
                            <span className="text-muted italic">Absent</span>
                          ) : pt.status === "pending" ? (
                            <span className="text-amber-700 dark:text-amber-300">Pending</span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <DeltaBadge delta={student.netDeltaAverage} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {filteredStudents.length > PAGE_SIZE && (
          <div data-no-print="true" className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setShowAllStudents((prev) => !prev)}
              data-record="true"
              className="text-primary-text text-xs font-bold hover:underline"
            >
              {showAllStudents
                ? `Show first ${PAGE_SIZE}`
                : `Show all (${filteredStudents.length})`}
            </button>
          </div>
        )}
      </Card>

      {/* Collapsible New / Left & Manual Pairing */}
      {(result.singleCheckpointStudents.length > 0 || manualLinks.length > 0) && (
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
                {result.singleCheckpointStudents.length} single-checkpoint record
                {result.singleCheckpointStudents.length === 1 ? "" : "s"}
                {manualLinks.length > 0 &&
                  ` • ${manualLinks.length} manual link${manualLinks.length === 1 ? "" : "s"}`}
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
              {result.resolvedManualLinks.length > 0 && (
                <div className="space-y-2">
                  <p data-record="true" className="text-secondary text-xs font-bold">
                    Manual Links
                  </p>
                  <div className="space-y-1.5">
                    {result.resolvedManualLinks.map((resolved) => (
                      <div
                        key={`${resolved.link.sourceCheckpointId}:${resolved.link.sourceStudentId}:${resolved.link.targetCheckpointId}:${resolved.link.targetStudentId}`}
                        className="border-border bg-subtle/40 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                      >
                        <span className="text-main font-semibold">
                          [{resolved.sourceCheckpointShortLabel}] {resolved.sourceName} &harr; [
                          {resolved.targetCheckpointShortLabel}] {resolved.targetName}
                        </span>
                        <button
                          type="button"
                          data-no-print="true"
                          onClick={() => handleRemoveLink(resolved.link)}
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

              {canPairAnyStudent && (
                <div
                  data-no-print="true"
                  className="border-border bg-subtle/40 space-y-2.5 rounded-xl border p-3"
                >
                  <p data-record="true" className="text-main text-xs font-bold">
                    Link an unmatched student with another checkpoint or existing trajectory
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <select
                      aria-label="Select unmatched student"
                      value={sourceRef}
                      onChange={(e) => {
                        setSourceRef(e.target.value);
                        setTargetRef("");
                      }}
                      className="border-border-strong bg-input text-main rounded-lg border px-2.5 py-2 text-base sm:py-1.5 sm:text-xs"
                    >
                      <option value="">Select unmatched student...</option>
                      {result.singleCheckpointStudents.map((s) => (
                        <option
                          key={encodeStudentRef(s.checkpointId, s.id)}
                          value={encodeStudentRef(s.checkpointId, s.id)}
                        >
                          [{s.checkpointShortLabel}] {s.name}
                          {s.averageScore !== null ? ` (${s.averageScore}%)` : ""}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Select matching student or trajectory"
                      value={targetRef}
                      onChange={(e) => setTargetRef(e.target.value)}
                      disabled={!sourceRef}
                      className="border-border-strong bg-input text-main rounded-lg border px-2.5 py-2 text-base disabled:opacity-60 sm:py-1.5 sm:text-xs"
                    >
                      <option value="">Select matching student or track...</option>
                      {targetOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!sourceRef || !targetRef}
                      onClick={handlePair}
                      data-record="true"
                      className="bg-primary hover:bg-primary/90 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      <span>Pair Students</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {result.checkpoints.map((cp) => {
                  const list = singleStudentsByCheckpoint.get(cp.id) ?? [];
                  if (list.length === 0) return null;
                  return (
                    <div key={cp.id} className="border-border rounded-xl border p-3 text-xs">
                      <p className="text-secondary mb-2 font-bold">
                        {cp.shortLabel} only ({list.length})
                      </p>
                      <ul className="space-y-1">
                        {list.map((s) => (
                          <li
                            key={`${cp.id}:${s.id}`}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="text-main truncate font-medium">{s.name}</span>
                            <span className="text-muted shrink-0 tabular-nums">
                              {s.averageScore !== null ? `${s.averageScore}%` : "Ungraded"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
