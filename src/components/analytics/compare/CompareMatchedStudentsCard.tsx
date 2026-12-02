import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Search, Users } from "lucide-react";
import {
  formatMatchMethodLabel,
  type CohortSummary,
  type MatchedStudentComparison,
} from "../../../utils/termComparison";
import { Card } from "../../ui/Card";
import { DeltaBadge } from "./DeltaBadge";

interface CompareMatchedStudentsCardProps {
  matchedStudents: MatchedStudentComparison[];
  cohortSummary: CohortSummary;
}

const PAGE_SIZE = 50;

export function CompareMatchedStudentsCard({
  matchedStudents,
  cohortSummary,
}: CompareMatchedStudentsCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showAll, setShowAll] = useState(false);

  const matchBreakdownText = useMemo(() => {
    const parts: string[] = [];
    if (cohortSummary.matchBreakdown.id > 0) parts.push(`${cohortSummary.matchBreakdown.id} ID`);
    if (cohortSummary.matchBreakdown.admission_number > 0) {
      parts.push(`${cohortSummary.matchBreakdown.admission_number} Admission No`);
    }
    if (cohortSummary.matchBreakdown.name_gender > 0) {
      parts.push(`${cohortSummary.matchBreakdown.name_gender} Name`);
    }
    if (cohortSummary.matchBreakdown.name_tokens > 0) {
      parts.push(`${cohortSummary.matchBreakdown.name_tokens} Reversed Name`);
    }
    if (cohortSummary.matchBreakdown.manual > 0) {
      parts.push(`${cohortSummary.matchBreakdown.manual} Manual`);
    }
    return parts.join(" • ");
  }, [cohortSummary.matchBreakdown]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...matchedStudents].sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return sorted;
    return sorted.filter(
      (student) =>
        student.name.toLowerCase().includes(q) ||
        student.baselineName.toLowerCase().includes(q) ||
        (student.admissionNumber ?? "").toLowerCase().includes(q),
    );
  }, [matchedStudents, searchQuery]);

  if (matchedStudents.length === 0) {
    return null;
  }

  const visibleRows = showAll ? filteredStudents : filteredStudents.slice(0, PAGE_SIZE);

  return (
    <Card padding="md" className="space-y-3">
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <div>
          <h3 className="text-main flex items-center gap-2 text-sm font-bold sm:text-base">
            <Users className="text-primary-text h-4 w-4" />
            <span>
              <span data-record="true">All Matched Students</span> ({matchedStudents.length})
            </span>
          </h3>
          {matchBreakdownText && (
            <p className="text-muted mt-0.5 text-xs">Matched via {matchBreakdownText}</p>
          )}
        </div>
        <span
          data-no-print="true"
          className="border-border bg-subtle text-secondary inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold"
        >
          <span data-record="true">{isExpanded ? "Hide" : "Browse"}</span>
          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>

      {isExpanded && (
        <div className="border-border space-y-3 border-t pt-3">
          <div data-no-print="true" className="relative">
            <Search className="text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setShowAll(false);
              }}
              aria-label="Search matched students"
              placeholder="Search by student name or admission no..."
              className="border-border-strong bg-input text-main w-full rounded-lg border py-2 pr-3 pl-9 text-base outline-none focus:ring-1 sm:py-1.5 sm:text-xs"
            />
          </div>

          {visibleRows.length === 0 ? (
            <p data-record="true" className="text-muted py-4 text-center text-xs">
              No matched students match your search.
            </p>
          ) : (
            <div className="-mx-4 overflow-x-auto sm:mx-0">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead className="bg-subtle">
                  <tr className="border-border border-b">
                    <th scope="col" data-record="true" className="text-main px-3 py-2 font-bold">
                      Student
                    </th>
                    <th scope="col" data-record="true" className="text-main px-3 py-2 font-bold">
                      Matched By
                    </th>
                    <th scope="col" data-record="true" className="text-main px-3 py-2 font-bold">
                      Status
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
                  {visibleRows.map((student) => (
                    <tr key={student.pairKey} className="border-border border-b last:border-b-0">
                      <td className="px-3 py-2">
                        <p className="text-main font-semibold">{student.name}</p>
                        {student.baselineName !== student.name && (
                          <p className="text-muted text-[11px]">Was: {student.baselineName}</p>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span className="border-border bg-subtle text-secondary rounded-full border px-2 py-0.5 text-[11px] font-semibold">
                          {formatMatchMethodLabel(student.matchMethod)}
                        </span>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {student.comparisonStatus === "comparable" ? (
                          student.comparedOnSharedSubjects ? (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              Pending (shared)
                            </span>
                          ) : (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                              Comparable
                            </span>
                          )
                        ) : student.comparisonStatus === "pending" ? (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            Pending
                          </span>
                        ) : (
                          <span className="bg-subtle text-muted rounded-full px-2 py-0.5 text-[11px] font-bold">
                            Ungraded
                          </span>
                        )}
                      </td>
                      <td className="text-secondary px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {student.baselineAverage !== null && student.currentAverage !== null ? (
                          <>
                            {student.baselineAverage}% &rarr;{" "}
                            <span className="text-main font-bold">{student.currentAverage}%</span>
                          </>
                        ) : (
                          "—"
                        )}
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

          {filteredStudents.length > PAGE_SIZE && (
            <div data-no-print="true" className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="text-primary-text text-xs font-bold hover:underline"
              >
                {showAll
                  ? `Show first ${PAGE_SIZE}`
                  : `Show all (${filteredStudents.length})`}
              </button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
