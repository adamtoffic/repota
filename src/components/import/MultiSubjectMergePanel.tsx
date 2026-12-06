import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FolderUp,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useToast } from "../../hooks/useToast";
import type { ClassScoreComponentConfig, SchoolSettings, StudentRecord } from "../../types";
import { captureEvent } from "../../utils/analytics";
import {
  MAX_MULTI_SUBJECT_FILES,
  buildMultiSubjectMergePlan,
  buildSubjectScorePackEntries,
  buildSubjectScorePackZip,
  detectSubjectForScoreCsv,
  downloadCsvFile,
  evaluateMultiSubjectBatch,
  parseMultiSubjectFile,
  resolveSubjectSbaTasks,
  type MultiSubjectBatchEvaluation,
  type MultiSubjectFileParseResult,
  type MultiSubjectMergePlan,
  type SbaConflictPolicy,
  type SubjectDetectionSource,
} from "../../utils/csvImport";
import { downloadBlob } from "../../utils/fileDownload";
import { Button } from "../ui/Button";

interface UploadedMergeFileState {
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

interface MultiSubjectMergePanelProps {
  availableSubjects: string[];
  students: StudentRecord[];
  settings: SchoolSettings;
  onApplyMergedBatch: (plan: MultiSubjectMergePlan, batch: MultiSubjectBatchEvaluation) => void;
  onClose: () => void;
}

const DETECTION_BADGE_LABELS: Record<SubjectDetectionSource, string> = {
  filename_exact: "Auto: Filename",
  filename_alias: "Auto: GES Alias",
  sba_headers: "Auto: SBA Headers",
  unresolved: "Needs Subject",
};

export function MultiSubjectMergePanel({
  availableSubjects,
  students,
  settings,
  onApplyMergedBatch,
  onClose,
}: MultiSubjectMergePanelProps) {
  const { showToast } = useToast();

  // Score Pack Export state
  const [excludedPackSubjects, setExcludedPackSubjects] = useState<string[]>([]);
  const [includeStudentRef, setIncludeStudentRef] = useState(true);
  const [includeAdmissionNo, setIncludeAdmissionNo] = useState(() =>
    students.some((s) => Boolean(s.admissionNumber?.trim())),
  );
  const [showIndividualCsvs, setShowIndividualCsvs] = useState(false);
  const [packExpandedOverride, setPackExpandedOverride] = useState<boolean | null>(null);

  // Multi-file Collect & Merge state
  const [uploadedFiles, setUploadedFiles] = useState<UploadedMergeFileState[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [conflictPolicy, setConflictPolicy] = useState<SbaConflictPolicy>("OVERWRITE");
  const [allowClampExceeding, setAllowClampExceeding] = useState(false);
  const [expandedFileIds, setExpandedFileIds] = useState<Record<string, boolean>>({});
  const [fileCapNotice, setFileCapNotice] = useState<string | null>(null);

  const selectedPackSubjects = useMemo(
    () => availableSubjects.filter((sub) => !excludedPackSubjects.includes(sub)),
    [availableSubjects, excludedPackSubjects],
  );

  const isPackExpanded =
    packExpandedOverride !== null ? packExpandedOverride : uploadedFiles.length === 0;

  const existingTasksBySubject = useMemo(() => {
    const map: Record<string, ClassScoreComponentConfig[]> = {};
    for (const sub of availableSubjects) {
      map[sub] = resolveSubjectSbaTasks(sub, students, settings);
    }
    return map;
  }, [availableSubjects, students, settings]);

  const parsedFiles = useMemo<MultiSubjectFileParseResult[]>(
    () =>
      uploadedFiles.map((file) =>
        parseMultiSubjectFile({
          fileId: file.fileId,
          filename: file.filename,
          rawText: file.rawText,
          targetSubject: file.targetSubject,
          existingStudents: students,
          settings,
          conflictPolicy,
          columnTaskMappings: file.columnTaskMappings,
          allowFlattenSbaBreakdown: file.allowFlattenSbaBreakdown,
          manualHomonymOverrides: file.manualHomonymOverrides,
          included: file.included,
          detectionSource: file.detectionSource,
        }),
      ),
    [uploadedFiles, students, settings, conflictPolicy],
  );

  const batch = useMemo(
    () => evaluateMultiSubjectBatch(parsedFiles, allowClampExceeding),
    [parsedFiles, allowClampExceeding],
  );

  const packEntries = useMemo(
    () =>
      showIndividualCsvs && selectedPackSubjects.length > 0
        ? buildSubjectScorePackEntries(selectedPackSubjects, students, settings, {
            includeStudentRef,
            includeAdmissionNo,
          })
        : [],
    [showIndividualCsvs, selectedPackSubjects, students, settings, includeStudentRef, includeAdmissionNo],
  );

  const togglePackSubject = (subject: string) => {
    setExcludedPackSubjects((prev) =>
      prev.includes(subject) ? prev.filter((item) => item !== subject) : [...prev, subject],
    );
  };

  const handleExportScorePackZip = () => {
    if (selectedPackSubjects.length === 0) return;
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

  const ingestFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remainingSlots = Math.max(0, MAX_MULTI_SUBJECT_FILES - uploadedFiles.length);
    if (remainingSlots === 0) {
      setFileCapNotice(
        `Maximum of ${MAX_MULTI_SUBJECT_FILES} files per batch reached. Clear or remove files before adding more.`,
      );
      return;
    }

    const accepted = incoming.slice(0, remainingSlots);
    if (incoming.length > remainingSlots) {
      setFileCapNotice(
        `Loaded ${accepted.length} file${accepted.length === 1 ? "" : "s"} (limit ${MAX_MULTI_SUBJECT_FILES} per batch). ${incoming.length - accepted.length} extra file${incoming.length - accepted.length === 1 ? " was" : "s were"} skipped.`,
      );
    } else {
      setFileCapNotice(null);
    }

    const readItems = await Promise.all(
      accepted.map(async (file, idx) => {
        const rawText =
          typeof file.text === "function" ? await file.text() : await new Response(file).text();
        const detection = detectSubjectForScoreCsv({
          filename: file.name,
          rawText,
          availableSubjects,
          existingTasksBySubject,
          schoolLevel: settings.level,
        });
        const fileId =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `merge-${Date.now()}-${idx}`;
        return {
          fileId,
          filename: file.name,
          rawText,
          targetSubject: detection.detectedSubject ?? "",
          detectionSource: detection.source,
          included: true,
          columnTaskMappings: {},
          allowFlattenSbaBreakdown: false,
          manualHomonymOverrides: {},
        } satisfies UploadedMergeFileState;
      }),
    );

    setUploadedFiles((prev) => [...prev, ...readItems]);
    setAllowClampExceeding(false);
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      await ingestFiles(e.target.files);
    }
    e.target.value = "";
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      await ingestFiles(e.dataTransfer.files);
    }
  };

  const updateFileState = (
    fileId: string,
    updater: (current: UploadedMergeFileState) => UploadedMergeFileState,
  ) => {
    setUploadedFiles((prev) => prev.map((item) => (item.fileId === fileId ? updater(item) : item)));
  };

  const handleRemoveFile = (fileId: string) => {
    setUploadedFiles((prev) => prev.filter((item) => item.fileId !== fileId));
    setFileCapNotice(null);
  };

  const handleClearAllFiles = () => {
    setUploadedFiles([]);
    setAllowClampExceeding(false);
    setExpandedFileIds({});
    setFileCapNotice(null);
  };

  const handleApplyAll = () => {
    if (!batch.canApply) return;
    const plan = buildMultiSubjectMergePlan({
      batch,
      existingStudents: students,
      settings,
      conflictPolicy,
    });
    onApplyMergedBatch(plan, batch);
  };

  const stateById = useMemo(
    () => new Map(uploadedFiles.map((item) => [item.fileId, item])),
    [uploadedFiles],
  );

  return (
    <div className="space-y-4">
      {/* Step 1: Export Subject Score Pack */}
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
              Generate pre-filled CSV sheets for every subject teacher (via WhatsApp or flash
              drive). Returned files merge back together below.
            </p>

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
                disabled={selectedPackSubjects.length === 0}
                onClick={handleExportScorePackZip}
              >
                <Download className="h-3.5 w-3.5" />
                <span data-record="true">Export Subject Score Pack (.zip)</span>
              </Button>
              <button
                type="button"
                onClick={() => setShowIndividualCsvs((prev) => !prev)}
                disabled={selectedPackSubjects.length === 0}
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

      {/* Step 2: Multi-File Drop / Upload Zone */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4
            className="text-main text-xs font-bold tracking-wider uppercase"
            data-record="true"
          >
            2. Upload Returned Subject CSVs ({uploadedFiles.length}/{MAX_MULTI_SUBJECT_FILES})
          </h4>
          {uploadedFiles.length > 0 && (
            <button
              type="button"
              onClick={handleClearAllFiles}
              className="text-xs font-bold text-red-700 hover:underline dark:text-red-400"
              data-record="true"
            >
              Clear all files
            </button>
          )}
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
            isDragging
              ? "border-purple-500 bg-purple-50/70 dark:bg-purple-950/40"
              : "border-border-strong bg-subtle/50"
          }`}
        >
          <FolderUp className="text-primary-text mx-auto mb-1.5 h-6 w-6" />
          <p className="text-main text-xs font-bold" data-record="true">
            Drop 2–{MAX_MULTI_SUBJECT_FILES} completed subject CSVs here
          </p>
          <p className="text-muted mt-0.5 text-[11px]" data-record="true">
            Auto-detects subjects from filenames or SBA column headers (no new SBA tasks are created
            from renamed headers).
          </p>
          <div className="mt-3">
            <label className="focus-within:ring-primary-text focus-within:ring-offset-surface inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-purple-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-purple-800 focus-within:ring-2 focus-within:ring-offset-2">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span data-record="true">
                {uploadedFiles.length > 0 ? "Add More CSV Files" : "Select Subject CSV Files"}
              </span>
              <input
                type="file"
                multiple
                accept=".csv,.tsv,.txt,text/csv"
                aria-label="Upload multiple subject CSV files"
                onChange={handleFileInputChange}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {fileCapNotice && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{fileCapNotice}</span>
          </div>
        )}
      </section>

      {/* Step 3: Batch Review & Per-File Guardrails */}
      {uploadedFiles.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/80 p-3 text-xs text-emerald-950 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                <strong>{batch.includedFileCount}</strong> file
                {batch.includedFileCount === 1 ? "" : "s"} selected ·{" "}
                <strong>{batch.readySubjectCount}</strong> subject
                {batch.readySubjectCount === 1 ? "" : "s"} ready ·{" "}
                <strong>{batch.uniqueMatchedStudentCount}</strong> student
                {batch.uniqueMatchedStudentCount === 1 ? "" : "s"} to update
              </span>
            </div>
          </div>

          {batch.duplicateSubjectConflicts.length > 0 && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-900 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <span>
                Duplicate target subject:{" "}
                {batch.duplicateSubjectConflicts.map((c) => c.subjectName).join(", ")}. Uncheck or
                reassign duplicate files before applying.
              </span>
            </div>
          )}

          {batch.unresolvedSubjectFileIds.length > 0 && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                {batch.unresolvedSubjectFileIds.length} file
                {batch.unresolvedSubjectFileIds.length === 1 ? " needs" : "s need"} a target
                subject selected below.
              </span>
            </div>
          )}

          {batch.totalConflictCount > 0 && (
            <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
              <div className="flex items-center gap-2 font-bold">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  {batch.totalConflictCount} existing score
                  {batch.totalConflictCount === 1 ? "" : "s"} already recorded across selected files
                </span>
              </div>
              <div className="flex flex-wrap gap-4">
                <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold">
                  <input
                    type="radio"
                    name="multiSubjectConflictPolicy"
                    checked={conflictPolicy === "OVERWRITE"}
                    onChange={() => setConflictPolicy("OVERWRITE")}
                    className="text-amber-600"
                  />
                  <span data-record="true">Overwrite existing scores</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold">
                  <input
                    type="radio"
                    name="multiSubjectConflictPolicy"
                    checked={conflictPolicy === "KEEP_EXISTING"}
                    onChange={() => setConflictPolicy("KEEP_EXISTING")}
                    className="text-amber-600"
                  />
                  <span data-record="true">Keep existing scores (fill blank / 0 only)</span>
                </label>
              </div>
            </div>
          )}

          {batch.totalOverMaxCount > 0 && (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-950 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
            >
              <div className="flex items-start gap-2 font-bold">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <span>
                  {batch.totalOverMaxCount} score
                  {batch.totalOverMaxCount === 1 ? " exceeds" : "s exceed"} the maximum allowed
                  limit. Fix the sheet or allow clamping below.
                </span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold">
                <input
                  type="checkbox"
                  checked={allowClampExceeding}
                  onChange={(e) => setAllowClampExceeding(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-red-300 text-red-600"
                />
                <span data-record="true">Clamp scores above maximum to allowed limit</span>
              </label>
            </div>
          )}

          <div className="space-y-2.5">
            {batch.files.map((file) => {
              const rawState = stateById.get(file.fileId);
              const isExpanded = Boolean(expandedFileIds[file.fileId]);
              const isDuplicateSubject = batch.duplicateSubjectConflicts.some((conflict) =>
                conflict.fileIds.includes(file.fileId),
              );
              const customMappedEntries = Object.entries(rawState?.columnTaskMappings ?? {});
              const manualHomonymRows = file.rows.filter(
                (row) => row.matchMethod === "manual" || row.matchStatus === "ambiguous_homonym",
              );

              return (
                <div
                  key={file.fileId}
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
                          updateFileState(file.fileId, (curr) => ({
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
                          {file.overMaxCount > 0 && (
                            <span className="rounded bg-red-100 px-1.5 py-0.5 font-semibold text-red-800 dark:bg-red-950/60 dark:text-red-300">
                              {file.overMaxCount} over max
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <select
                        aria-label={`Target subject for ${file.filename}`}
                        value={file.targetSubject}
                        onChange={(e) => {
                          const nextSubject = e.target.value;
                          updateFileState(file.fileId, (curr) => ({
                            ...curr,
                            targetSubject: nextSubject,
                            columnTaskMappings: {},
                            allowFlattenSbaBreakdown: false,
                          }));
                        }}
                        className="border-border-strong bg-input text-main rounded-lg border px-2.5 py-1.5 text-xs font-bold outline-none focus:border-purple-500"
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
                        onClick={() =>
                          setExpandedFileIds((prev) => ({
                            ...prev,
                            [file.fileId]: !prev[file.fileId],
                          }))
                        }
                        aria-expanded={isExpanded}
                        aria-label={`Preview rows for ${file.filename}`}
                        className="border-border-strong text-secondary hover:bg-subtle rounded-lg border p-1.5"
                      >
                        {isExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveFile(file.fileId)}
                        aria-label={`Remove ${file.filename}`}
                        className="text-muted hover:bg-subtle rounded-lg p-1.5 hover:text-red-600"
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
                            className="bg-surface flex flex-wrap items-center justify-between gap-2 rounded border border-amber-200/80 px-2 py-1.5 dark:border-amber-800/60"
                          >
                            <span className="text-main font-mono font-semibold">
                              {col.rawHeader}
                            </span>
                            <select
                              aria-label={`Map column ${col.rawHeader} in ${file.filename}`}
                              value={rawState?.columnTaskMappings[col.colIndex] ?? ""}
                              onChange={(e) => {
                                const taskName = e.target.value;
                                updateFileState(file.fileId, (curr) => {
                                  const next = { ...curr.columnTaskMappings };
                                  if (taskName) next[col.colIndex] = taskName;
                                  else delete next[col.colIndex];
                                  return { ...curr, columnTaskMappings: next };
                                });
                              }}
                              className="border-border-strong bg-input text-main rounded border px-2 py-1 text-[11px] font-semibold"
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
                            updateFileState(file.fileId, (curr) => {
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
                              &ldquo;{file.sbaFlattenWarning.rawHeader}&rdquo; will replace and
                              flatten active SBA tasks (
                              {file.sbaFlattenWarning.activeTaskNames.join(", ")}) on{" "}
                              {file.targetSubject} for non-blank rows.
                            </>
                          ) : (
                            <>
                              &ldquo;{file.sbaFlattenWarning.rawHeader}&rdquo; was held back because{" "}
                              {file.targetSubject} has active SBA tasks (
                              {file.sbaFlattenWarning.activeTaskNames.join(", ")}). Any Exam (/100)
                              column in this file will still apply safely.
                            </>
                          )}
                        </span>
                      </div>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold">
                        <input
                          type="checkbox"
                          checked={file.sbaFlattenWarning.isConfirmed}
                          onChange={(e) =>
                            updateFileState(file.fileId, (curr) => ({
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
                                (s) =>
                                  s.name.trim().toLowerCase() ===
                                  row.studentName.trim().toLowerCase(),
                              )
                              .map((s) => ({
                                id: s.id,
                                name: s.name,
                                admissionNumber: s.admissionNumber,
                              }));
                          return (
                            <div
                              key={row.rowIndex}
                              className="bg-surface flex flex-wrap items-center justify-between gap-2 rounded border border-amber-200 px-2 py-1 dark:border-amber-800/60"
                            >
                              <span className="text-main font-semibold">
                                Row {row.rowIndex + 1}: {row.rawName || row.studentName}
                              </span>
                              <select
                                aria-label={`Resolve student for ${row.studentName} row ${row.rowIndex + 1} in ${file.filename}`}
                                value={rawState?.manualHomonymOverrides[row.rowIndex] ?? ""}
                                onChange={(e) => {
                                  const studentId = e.target.value;
                                  updateFileState(file.fileId, (curr) => {
                                    const next = { ...curr.manualHomonymOverrides };
                                    if (studentId) next[row.rowIndex] = studentId;
                                    else delete next[row.rowIndex];
                                    return { ...curr, manualHomonymOverrides: next };
                                  });
                                }}
                                className="border-border-strong bg-input text-main rounded border px-2 py-1 text-[11px] font-semibold"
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
                      {file.unmatchedStudentCount === 1 ? "" : "s"} did not match any student in
                      this class and will be skipped.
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
                            <th className="px-2.5 py-1.5 text-center">
                              Class (/{settings.classScoreMax})
                            </th>
                            <th className="px-2.5 py-1.5 text-center">
                              Exam (/{settings.examScoreMax})
                            </th>
                            <th className="px-2.5 py-1.5 text-center">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-border-subtle bg-surface divide-y">
                          {file.rows.map((row) => (
                            <tr
                              key={row.rowIndex}
                              className={
                                row.hasOverMaxError ? "bg-red-50/60 dark:bg-red-950/35" : undefined
                              }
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
                                ) : (
                                  <span className="bg-subtle text-muted rounded px-1.5 py-0.5 text-[10px] font-bold">
                                    Skipped
                                  </span>
                                )}
                              </td>
                              <td className="text-secondary px-2.5 py-1.5">
                                {row.componentScores.length > 0
                                  ? row.componentScores
                                      .map((c) => `${c.name}: ${c.score}/${c.maxScore}`)
                                      .join(", ")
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
            })}
          </div>
        </section>
      )}

      {/* Footer Actions */}
      <div className="border-border-subtle flex flex-wrap items-center justify-end gap-2 border-t pt-3">
        <Button type="button" variant="secondary" size="md" onClick={onClose}>
          Close
        </Button>
        {uploadedFiles.length > 0 && (
          <Button
            type="button"
            variant="primary"
            size="md"
            disabled={!batch.canApply}
            onClick={handleApplyAll}
          >
            <span data-record="true">Apply All Matched Scores</span>
          </Button>
        )}
      </div>
    </div>
  );
}
