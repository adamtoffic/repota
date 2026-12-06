import { AlertTriangle, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import type { SchoolSettings, StudentRecord } from "../../types";
import type { MultiSubjectFileParseResult, SubjectDetectionSource } from "../../utils/csvImport";

export interface UploadedMergeFileState {
  fileId: string;
  filename: string;
  rawText: string;
  targetSubject: string;
  detectionSource: SubjectDetectionSource;
  included: boolean;
  columnTaskMappings: Record<number, string>;
  allowFlattenSbaBreakdown: boolean;
  manualHomonymOverrides: Record<number, string>;
}

interface MultiSubjectFileCardProps {
  file: MultiSubjectFileParseResult;
  rawState: UploadedMergeFileState | undefined;
  availableSubjects: string[];
  students: StudentRecord[];
  settings: SchoolSettings;
  isDuplicateSubject: boolean;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onRemove: () => void;
  onUpdateState: (updater: (current: UploadedMergeFileState) => UploadedMergeFileState) => void;
}

const DETECTION_BADGE_LABELS: Record<SubjectDetectionSource, string> = {
  filename_exact: "Auto: Filename",
  filename_alias: "Auto: GES Alias",
  sba_headers: "Auto: SBA Headers",
  unresolved: "Needs Subject",
};

export function MultiSubjectFileCard({
  file,
  rawState,
  availableSubjects,
  students,
  settings,
  isDuplicateSubject,
  isExpanded,
  onToggleExpand,
  onRemove,
  onUpdateState,
}: MultiSubjectFileCardProps) {
  const customMappedEntries = Object.entries(rawState?.columnTaskMappings ?? {});
  const manualHomonymRows = file.rows.filter(
    (row) => row.matchMethod === "manual" || row.matchStatus === "ambiguous_homonym",
  );

  return (
    <div
      className={`bg-surface rounded-xl border p-3 ${
        isDuplicateSubject || (file.included && !file.targetSubject)
          ? "border-red-300 dark:border-red-800/70"
          : "border-border"
      } ${!file.included ? "opacity-65" : ""}`}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <input
            type="checkbox"
            aria-label={`Include ${file.filename}`}
            checked={file.included}
            onChange={(e) =>
              onUpdateState((curr) => ({
                ...curr,
                included: e.target.checked,
              }))
            }
            className="border-border-strong h-4 w-4 shrink-0 rounded text-purple-600"
          />
          <div className="min-w-0">
            <p className="text-main truncate text-xs font-bold">{file.filename}</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="bg-subtle text-secondary rounded px-1.5 py-0.5 font-semibold">
                {DETECTION_BADGE_LABELS[file.detectionSource]}
              </span>
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                {file.applicableRowCount} ready
              </span>
              {file.conflictCount > 0 && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  {file.conflictCount} conflict{file.conflictCount === 1 ? "" : "s"}
                </span>
              )}
              {file.duplicateRowCount > 0 && (
                <span className="rounded bg-orange-100 px-1.5 py-0.5 font-semibold text-orange-800 dark:bg-orange-950/60 dark:text-orange-300">
                  {file.duplicateRowCount} duplicate{file.duplicateRowCount === 1 ? "" : "s"}
                </span>
              )}
              {file.overMaxCount > 0 && (
                <span className="rounded bg-red-100 px-1.5 py-0.5 font-semibold text-red-800 dark:bg-red-950/60 dark:text-red-300">
                  {file.overMaxCount} over max
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-initial">
          <select
            aria-label={`Target subject for ${file.filename}`}
            value={file.targetSubject}
            onChange={(e) => {
              const nextSubject = e.target.value;
              onUpdateState((curr) => ({
                ...curr,
                targetSubject: nextSubject,
                columnTaskMappings: {},
                allowFlattenSbaBreakdown: false,
              }));
            }}
            className="border-border-strong bg-input text-main min-w-0 max-w-full flex-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold outline-none focus:border-purple-500 sm:max-w-[13rem] sm:flex-initial"
          >
            <option value="">-- Choose subject --</option>
            {availableSubjects.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={isExpanded}
            aria-label={`Preview rows for ${file.filename}`}
            className="border-border-strong text-secondary hover:bg-subtle shrink-0 rounded-lg border p-1.5"
          >
            {isExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${file.filename}`}
            className="text-muted hover:bg-subtle shrink-0 rounded-lg p-1.5 hover:text-red-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Guardrail Warnings (always visible without expanding) */}
      {!file.hasValidTable && (
        <div
          role="alert"
          className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] font-medium text-red-900 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
        >
          Could not find valid header + student score rows in this file.
        </div>
      )}

      {file.duplicateRowCount > 0 && (
        <div
          role="alert"
          className="mt-2 flex items-start gap-1.5 rounded-lg border border-orange-200 bg-orange-50 p-2.5 text-[11px] font-semibold text-orange-950 dark:border-orange-800/60 dark:bg-orange-950/40 dark:text-orange-200"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600 dark:text-orange-400" />
          <span>
            Detected {file.duplicateRowCount} duplicate student row
            {file.duplicateRowCount === 1 ? "" : "s"} in this file — the later row overwrites the
            earlier row.
          </span>
        </div>
      )}

      {file.unknownStudentRefCount > 0 && (
        <div
          role="alert"
          className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-300 bg-red-50 p-2.5 text-[11px] font-semibold text-red-950 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
          <span>
            {file.unknownStudentRefCount} row{file.unknownStudentRefCount === 1 ? " has" : "s have"}{" "}
            a Student Ref not found in this class (wrong class sheet?) and will be skipped.
          </span>
        </div>
      )}

      {file.unmatchedColumns.length > 0 && (
        <div
          role="alert"
          className="mt-2 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <div className="flex items-start gap-1.5 font-bold">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              {file.unmatchedColumns.length} unrecognized/renamed column
              {file.unmatchedColumns.length === 1 ? "" : "s"} ignored (no new SBA tasks
              auto-created):
            </span>
          </div>
          <div className="space-y-1.5">
            {file.unmatchedColumns.map((col) => (
              <div
                key={col.colIndex}
                className="bg-surface flex min-w-0 flex-wrap items-center justify-between gap-2 rounded border border-amber-200/80 px-2 py-1.5 dark:border-amber-800/60"
              >
                <span className="text-main min-w-0 break-all font-mono font-semibold">
                  {col.rawHeader}
                </span>
                <select
                  aria-label={`Map column ${col.rawHeader} in ${file.filename}`}
                  value={rawState?.columnTaskMappings[col.colIndex] ?? ""}
                  onChange={(e) => {
                    const taskName = e.target.value;
                    onUpdateState((curr) => {
                      const next = { ...curr.columnTaskMappings };
                      if (taskName) next[col.colIndex] = taskName;
                      else delete next[col.colIndex];
                      return { ...curr, columnTaskMappings: next };
                    });
                  }}
                  className="border-border-strong bg-input text-main min-w-0 max-w-full rounded border px-2 py-1 text-[11px] font-semibold"
                >
                  <option value="">Ignore column</option>
                  {file.unmappedExistingTasks.map((task) => (
                    <option key={task.name} value={task.name}>
                      Map to SBA: {task.name} (/{task.maxScore})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {customMappedEntries.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-secondary font-semibold">Remapped:</span>
          {customMappedEntries.map(([colIdxStr, taskName]) => (
            <button
              key={colIdxStr}
              type="button"
              onClick={() =>
                onUpdateState((curr) => {
                  const next = { ...curr.columnTaskMappings };
                  delete next[Number(colIdxStr)];
                  return { ...curr, columnTaskMappings: next };
                })
              }
              className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-900 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200"
            >
              {taskName} ×
            </button>
          ))}
        </div>
      )}

      {file.sbaFlattenWarning && (
        <div
          role="alert"
          className="mt-2 space-y-1.5 rounded-lg border border-red-300 bg-red-50 p-2.5 text-[11px] text-red-950 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <div className="flex items-start gap-1.5 font-bold">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
            <span>
              {file.sbaFlattenWarning.isConfirmed ? (
                <>
                  &ldquo;{file.sbaFlattenWarning.rawHeader}&rdquo; will replace and flatten active
                  SBA tasks ({file.sbaFlattenWarning.activeTaskNames.join(", ")}) on{" "}
                  {file.targetSubject} for non-blank rows. SBA tasks remain in Settings unless
                  removed in SBA Markbook.
                </>
              ) : (
                <>
                  &ldquo;{file.sbaFlattenWarning.rawHeader}&rdquo; was held back because{" "}
                  {file.targetSubject} has active SBA tasks (
                  {file.sbaFlattenWarning.activeTaskNames.join(", ")}). Any Exam (/100) column in
                  this file will still apply safely.
                </>
              )}
            </span>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold">
            <input
              type="checkbox"
              checked={file.sbaFlattenWarning.isConfirmed}
              onChange={(e) =>
                onUpdateState((curr) => ({
                  ...curr,
                  allowFlattenSbaBreakdown: e.target.checked,
                }))
              }
              className="h-3.5 w-3.5 rounded border-red-300 text-red-600"
            />
            <span data-record="true">
              Allow flat Class Score to replace existing SBA tasks for non-blank rows
            </span>
          </label>
        </div>
      )}

      {manualHomonymRows.length > 0 && (
        <div
          role="alert"
          className="mt-2 space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <p className="font-bold">
            Same-name student check ({file.ambiguousHomonymCount} skipped unless chosen):
          </p>
          <div className="space-y-1">
            {manualHomonymRows.map((row) => {
              const candidates =
                row.ambiguousCandidates ??
                students
                  .filter(
                    (s) => s.name.trim().toLowerCase() === row.studentName.trim().toLowerCase(),
                  )
                  .map((s) => ({
                    id: s.id,
                    name: s.name,
                    admissionNumber: s.admissionNumber,
                  }));
              return (
                <div
                  key={row.rowIndex}
                  className="bg-surface flex min-w-0 flex-wrap items-center justify-between gap-2 rounded border border-amber-200 px-2 py-1 dark:border-amber-800/60"
                >
                  <span className="text-main min-w-0 truncate font-semibold">
                    Row {row.rowIndex + 1}: {row.rawName || row.studentName}
                  </span>
                  <select
                    aria-label={`Resolve student for ${row.studentName} row ${row.rowIndex + 1} in ${file.filename}`}
                    value={rawState?.manualHomonymOverrides[row.rowIndex] ?? ""}
                    onChange={(e) => {
                      const studentId = e.target.value;
                      onUpdateState((curr) => {
                        const next = { ...curr.manualHomonymOverrides };
                        if (studentId) next[row.rowIndex] = studentId;
                        else delete next[row.rowIndex];
                        return { ...curr, manualHomonymOverrides: next };
                      });
                    }}
                    className="border-border-strong bg-input text-main min-w-0 max-w-full rounded border px-2 py-1 text-[11px] font-semibold"
                  >
                    <option value="">Skip row (default)</option>
                    {candidates.map((cand) => (
                      <option key={cand.id} value={cand.id}>
                        {cand.name}
                        {cand.admissionNumber ? ` (${cand.admissionNumber})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {file.unmatchedStudentCount > 0 && (
        <p className="text-muted mt-2 text-[11px]">
          {file.unmatchedStudentCount} row
          {file.unmatchedStudentCount === 1 ? "" : "s"} did not match any student in this class and
          will be skipped.
        </p>
      )}

      {isExpanded && file.rows.length > 0 && (
        <div className="border-border mt-2 max-h-48 overflow-auto rounded-lg border">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-subtle text-secondary sticky top-0 text-[10px] font-bold uppercase">
              <tr>
                <th className="px-2.5 py-1.5">Student</th>
                <th className="px-2.5 py-1.5">Match</th>
                <th className="px-2.5 py-1.5">SBA / Class</th>
                <th className="px-2.5 py-1.5 text-center">Class (/{settings.classScoreMax})</th>
                <th className="px-2.5 py-1.5 text-center">Exam (/{settings.examScoreMax})</th>
                <th className="px-2.5 py-1.5 text-center">Total</th>
              </tr>
            </thead>
            <tbody className="divide-border-subtle bg-surface divide-y">
              {file.rows.map((row) => (
                <tr
                  key={row.rowIndex}
                  className={row.hasOverMaxError ? "bg-red-50/60 dark:bg-red-950/35" : undefined}
                >
                  <td className="text-main px-2.5 py-1.5 font-bold">
                    {row.studentName}
                    {row.isDuplicateInFile && (
                      <span className="ml-1 rounded bg-orange-100 px-1 py-0.5 text-[9px] text-orange-800">
                        Dup
                      </span>
                    )}
                  </td>
                  <td className="px-2.5 py-1.5">
                    {row.matchStatus === "matched" ? (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {row.matchMethod === "student_ref"
                          ? "Ref"
                          : row.matchMethod === "admission_no"
                            ? "Adm No"
                            : row.matchMethod === "manual"
                              ? "Manual"
                              : "Name"}
                      </span>
                    ) : row.matchStatus === "ambiguous_homonym" ? (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        Homonym
                      </span>
                    ) : row.unmatchedReason === "unknown_student_ref" ? (
                      <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800 dark:bg-red-950/60 dark:text-red-300">
                        Wrong Ref
                      </span>
                    ) : (
                      <span className="bg-subtle text-muted rounded px-1.5 py-0.5 text-[10px] font-bold">
                        Skipped
                      </span>
                    )}
                  </td>
                  <td className="text-secondary px-2.5 py-1.5">
                    {row.componentScores.length > 0
                      ? row.componentScores.map((c) => `${c.name}: ${c.score}/${c.maxScore}`).join(", ")
                      : row.directClassScore
                        ? `Direct: ${row.directClassScore.score}`
                        : "—"}
                  </td>
                  <td className="text-main px-2.5 py-1.5 text-center font-mono font-bold">
                    {row.computedClassScore}
                  </td>
                  <td className="text-main px-2.5 py-1.5 text-center font-mono font-bold">
                    {row.examRawScore
                      ? `${row.examRawScore.weighted} (${row.examRawScore.raw}%)`
                      : row.existingExamWeighted > 0
                        ? `${row.existingExamWeighted} (kept)`
                        : "—"}
                  </td>
                  <td className="text-primary-text px-2.5 py-1.5 text-center font-mono font-black">
                    {row.computedClassScore + row.effectiveExamWeighted}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
