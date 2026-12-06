import { useMemo, useState } from "react";
import { AlertTriangle, Archive, ChevronDown, ChevronUp, Download } from "lucide-react";
import { useToast } from "../../hooks/useToast";
import type { SchoolSettings, StudentRecord } from "../../types";
import { captureEvent } from "../../utils/analytics";
import {
  buildSubjectScorePackEntries,
  buildSubjectScorePackZip,
  downloadCsvFile,
} from "../../utils/csvImport";
import { downloadBlob } from "../../utils/fileDownload";
import { Button } from "../ui/Button";

interface ScorePackExportCardProps {
  availableSubjects: string[];
  students: StudentRecord[];
  settings: SchoolSettings;
  hasUploadedFiles: boolean;
}

export function ScorePackExportCard({
  availableSubjects,
  students,
  settings,
  hasUploadedFiles,
}: ScorePackExportCardProps) {
  const { showToast } = useToast();
  const [excludedPackSubjects, setExcludedPackSubjects] = useState<string[]>([]);
  const [includeStudentRef, setIncludeStudentRef] = useState(true);
  const [includeAdmissionNo, setIncludeAdmissionNo] = useState(() =>
    students.some((s) => Boolean(s.admissionNumber?.trim())),
  );
  const [showIndividualCsvs, setShowIndividualCsvs] = useState(false);
  const [packExpandedOverride, setPackExpandedOverride] = useState<boolean | null>(null);

  const selectedPackSubjects = useMemo(
    () => availableSubjects.filter((sub) => !excludedPackSubjects.includes(sub)),
    [availableSubjects, excludedPackSubjects],
  );

  const isPackExpanded = packExpandedOverride !== null ? packExpandedOverride : !hasUploadedFiles;
  const hasStudents = students.length > 0;

  const packEntries = useMemo(
    () =>
      showIndividualCsvs && hasStudents && selectedPackSubjects.length > 0
        ? buildSubjectScorePackEntries(selectedPackSubjects, students, settings, {
            includeStudentRef,
            includeAdmissionNo,
          })
        : [],
    [
      showIndividualCsvs,
      hasStudents,
      selectedPackSubjects,
      students,
      settings,
      includeStudentRef,
      includeAdmissionNo,
    ],
  );

  const togglePackSubject = (subject: string) => {
    setExcludedPackSubjects((prev) =>
      prev.includes(subject) ? prev.filter((item) => item !== subject) : [...prev, subject],
    );
  };

  const handleExportScorePackZip = () => {
    if (!hasStudents || selectedPackSubjects.length === 0) return;
    const pack = buildSubjectScorePackZip(selectedPackSubjects, students, settings, {
      includeStudentRef,
      includeAdmissionNo,
    });
    downloadBlob(pack.blob, pack.filename);
    showToast(
      `Exported ${pack.entries.length} subject sheet${pack.entries.length === 1 ? "" : "s"} in ZIP pack!`,
      "success",
    );
    captureEvent("Class_Tool_Used", {
      tool: "subject_score_pack_export",
      students_count: students.length,
      subjects_count: pack.entries.length,
      school_level: settings.level || "unknown",
    });
  };

  return (
    <section className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 sm:p-4 dark:border-indigo-800/60 dark:bg-indigo-950/30">
      <button
        type="button"
        onClick={() => setPackExpandedOverride(!isPackExpanded)}
        aria-expanded={isPackExpanded}
        className="flex w-full items-center justify-between gap-2 text-left"
        data-record="true"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Archive className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <span className="truncate text-xs font-bold tracking-wider text-indigo-950 uppercase dark:text-indigo-200">
            1. Export Subject Score Pack (.zip)
          </span>
          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200">
            {selectedPackSubjects.length}/{availableSubjects.length}
          </span>
        </span>
        {isPackExpanded ? (
          <ChevronUp className="text-secondary h-4 w-4 shrink-0" />
        ) : (
          <ChevronDown className="text-secondary h-4 w-4 shrink-0" />
        )}
      </button>

      {isPackExpanded && (
        <div className="mt-3 space-y-3">
          <p className="text-secondary text-xs">
            Generate pre-filled CSV sheets for every subject teacher (via WhatsApp or flash drive).
            Returned files merge back together below.
          </p>

          {!hasStudents && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs font-medium text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                Add at least one student to this class before exporting a Subject Score Pack.
              </span>
            </div>
          )}

          <div className="bg-surface space-y-2 rounded-lg border border-indigo-200/80 p-3 dark:border-indigo-800/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-secondary text-[11px] font-bold uppercase" data-record="true">
                Subjects in Pack
              </span>
              <div className="flex gap-2 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setExcludedPackSubjects([])}
                  className="text-indigo-700 hover:underline dark:text-indigo-300"
                  data-record="true"
                >
                  Select All
                </button>
                <span className="text-muted">·</span>
                <button
                  type="button"
                  onClick={() => setExcludedPackSubjects([...availableSubjects])}
                  className="text-secondary hover:underline"
                  data-record="true"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 md:grid-cols-3">
              {availableSubjects.map((subject) => {
                const checked = !excludedPackSubjects.includes(subject);
                return (
                  <label
                    key={subject}
                    className="border-border-subtle hover:bg-subtle flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePackSubject(subject)}
                      className="border-border-strong h-3.5 w-3.5 rounded text-indigo-600"
                    />
                    <span className="text-main truncate font-medium">{subject}</span>
                  </label>
                );
              })}
            </div>

            <div className="border-border-subtle flex flex-wrap gap-4 border-t pt-2 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
                <input
                  type="checkbox"
                  checked={includeStudentRef}
                  onChange={(e) => setIncludeStudentRef(e.target.checked)}
                  className="border-border-strong h-3.5 w-3.5 rounded text-indigo-600"
                />
                <span className="text-main" data-record="true">
                  Include Student Ref column (recommended for same-name students)
                </span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
                <input
                  type="checkbox"
                  checked={includeAdmissionNo}
                  onChange={(e) => setIncludeAdmissionNo(e.target.checked)}
                  className="border-border-strong h-3.5 w-3.5 rounded text-indigo-600"
                />
                <span className="text-main" data-record="true">
                  Include Admission No column
                </span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!hasStudents || selectedPackSubjects.length === 0}
              onClick={handleExportScorePackZip}
            >
              <Download className="h-3.5 w-3.5" />
              <span data-record="true">Export Subject Score Pack (.zip)</span>
            </Button>
            <button
              type="button"
              onClick={() => setShowIndividualCsvs((prev) => !prev)}
              disabled={!hasStudents || selectedPackSubjects.length === 0}
              className="border-border-strong bg-surface text-secondary hover:bg-subtle rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-50"
              data-record="true"
            >
              {showIndividualCsvs
                ? "Hide individual subject CSVs"
                : "Or download individual subject CSVs"}
            </button>
          </div>

          {showIndividualCsvs && packEntries.length > 0 && (
            <div className="bg-surface flex flex-wrap gap-1.5 rounded-lg border border-indigo-200/80 p-2.5 dark:border-indigo-800/60">
              {packEntries.map((entry) => (
                <button
                  key={entry.subjectName}
                  type="button"
                  onClick={() => {
                    downloadCsvFile(entry.csvContent, entry.filename);
                    showToast(`Downloaded ${entry.subjectName} score sheet!`, "success");
                  }}
                  className="border-border-strong bg-subtle hover:bg-elevated text-main inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold"
                >
                  <Download className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                  <span>{entry.subjectName}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
