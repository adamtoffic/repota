import { GitMerge, RotateCcw, Users } from "lucide-react";
import { Card } from "../ui/Card";
import type { SubjectAlignmentResult } from "../../utils/classLevelNormalizer";
import type { DuplicateGroup } from "../../utils/levelRanking";

interface CombineAlignmentAndDuplicatesProps {
  includedStreamCount: number;
  subjectAlignment: SubjectAlignmentResult;
  hasSubjectOverrides: boolean;
  canonicalChoices: string[];
  duplicates: DuplicateGroup[];
  onUndoSubjectMerge: (rawName: string) => void;
  onSubjectOverride: (rawName: string, targetName: string) => void;
  onResetSubjectOverrides: () => void;
  onToggleDuplicateEntry: (entryKey: string, currentlyExcluded: boolean) => void;
}

export function CombineAlignmentAndDuplicates({
  includedStreamCount,
  subjectAlignment,
  hasSubjectOverrides,
  canonicalChoices,
  duplicates,
  onUndoSubjectMerge,
  onSubjectOverride,
  onResetSubjectOverrides,
  onToggleDuplicateEntry,
}: CombineAlignmentAndDuplicatesProps) {
  return (
    <>
      {includedStreamCount > 0 && subjectAlignment.groups.length > 0 && (
        <Card padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 data-record="true" className="text-main flex items-center gap-2 text-base font-bold">
                <GitMerge className="text-primary-text h-4 w-4" />
                <span>2. Subject Alignment Preview</span>
              </h2>
              <p data-record="true" className="text-muted text-xs">
                Known GES variants auto-merge non-destructively. Undo any merge or map unmatched
                subjects manually.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {subjectAlignment.autoMergedCount > 0 && (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  {subjectAlignment.autoMergedCount} auto-merged
                </span>
              )}
              {subjectAlignment.partialSubjects.length > 0 && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  {subjectAlignment.partialSubjects.length} partial across streams
                </span>
              )}
              {hasSubjectOverrides && (
                <button
                  type="button"
                  onClick={onResetSubjectOverrides}
                  data-record="true"
                  className="border-border bg-subtle text-secondary hover:text-main inline-flex min-h-9 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold sm:min-h-0"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset mappings</span>
                </button>
              )}
            </div>
          </div>

          <div className="divide-border divide-y rounded-xl border border-border">
            {subjectAlignment.groups.map((group) => {
              const isPartial =
                includedStreamCount > 1 && group.streamCoverageCount < includedStreamCount;
              return (
                <div
                  key={group.canonicalName}
                  className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-main text-xs font-bold">{group.canonicalName}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        isPartial
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                          : "bg-subtle text-muted"
                      }`}
                    >
                      {group.streamCoverageCount}/{includedStreamCount} streams
                    </span>
                    {group.isAutoMerged && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        Auto-merged
                      </span>
                    )}
                    {group.isManual && (
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                        Custom mapping
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {group.variants.map((variant) => (
                      <div
                        key={`${group.canonicalName}-${variant.rawName}`}
                        className="border-border bg-subtle/70 flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px]"
                      >
                        <span className="text-secondary font-semibold break-words">
                          &ldquo;{variant.rawName}&rdquo;
                        </span>
                        <span className="text-muted">({variant.streamNames.join(", ")})</span>
                        {variant.source === "auto" && (
                          <button
                            type="button"
                            onClick={() => onUndoSubjectMerge(variant.rawName)}
                            data-record="true"
                            className="text-primary-text hover:underline ml-1 min-h-9 px-1 font-bold sm:min-h-0"
                          >
                            Undo
                          </button>
                        )}
                        {(isPartial || variant.source === "manual") && (
                          <select
                            aria-label={`Map subject ${variant.rawName}`}
                            value={group.canonicalName}
                            onChange={(e) => onSubjectOverride(variant.rawName, e.target.value)}
                            className="border-border bg-surface text-main ml-1 max-w-full rounded border px-1.5 py-1 text-base font-semibold sm:py-0.5 sm:text-[11px]"
                          >
                            <option value={variant.rawName}>Keep as {variant.rawName}</option>
                            {canonicalChoices
                              .filter((choice) => choice !== variant.rawName)
                              .map((choice) => (
                                <option key={choice} value={choice}>
                                  Map to {choice}
                                </option>
                              ))}
                          </select>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {duplicates.length > 0 && (
        <Card padding="md" className="space-y-3">
          <div>
            <h2 data-record="true" className="text-main flex items-center gap-2 text-base font-bold">
              <Users className="text-primary-text h-4 w-4" />
              <span>3. Duplicate Check ({duplicates.length})</span>
            </h2>
            <p data-record="true" className="text-muted text-xs">
              Exact file/UUID duplicates pre-exclude the less-complete copy; possible Name + Gender
              matches keep both by default so Ghanaian homonyms are preserved.
            </p>
          </div>

          <div className="space-y-3">
            {duplicates.map((group) => (
              <div
                key={group.groupId}
                className="border-border bg-subtle/40 space-y-2 rounded-xl border p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      group.tier === "exact"
                        ? "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300"
                        : "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                    }`}
                  >
                    {group.tier === "exact"
                      ? "Exact Duplicate"
                      : "Possible Duplicate (Homonym Check)"}
                  </span>
                  <span className="text-secondary text-xs">{group.reason}</span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {group.entries.map((entry) => (
                    <div
                      key={entry.entryKey}
                      className={`border-border bg-surface flex items-center justify-between gap-3 rounded-lg border p-2.5 text-xs ${
                        entry.isExcluded ? "opacity-60" : ""
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-main truncate font-bold">
                          {entry.name} &bull; {entry.streamName}
                        </p>
                        <p className="text-muted text-[11px]">
                          Avg {entry.averageScore}% &bull; {entry.scoredSubjectsCount}/
                          {entry.totalSubjectsCount} scored{" "}
                          {entry.isPending ? "• Pending" : "• Complete"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleDuplicateEntry(entry.entryKey, entry.isExcluded)}
                        data-record="true"
                        className={`min-h-10 shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold sm:min-h-0 ${
                          entry.isExcluded
                            ? "border-border bg-subtle text-secondary border"
                            : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                        }`}
                      >
                        {entry.isExcluded ? "Excluded (Keep)" : "Kept (Exclude)"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}
