import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, FolderUp, ShieldAlert } from "lucide-react";
import type { ClassScoreComponentConfig, SchoolSettings, StudentRecord } from "../../types";
import {
  MAX_MULTI_SUBJECT_FILES,
  buildMultiSubjectMergePlan,
  detectSubjectForScoreCsv,
  evaluateMultiSubjectBatch,
  parseMultiSubjectFile,
  resolveSubjectSbaTasks,
  type MultiSubjectBatchEvaluation,
  type MultiSubjectFileParseResult,
  type MultiSubjectMergePlan,
  type SbaConflictPolicy,
} from "../../utils/csvImport";
import { Button } from "../ui/Button";
import {
  MultiSubjectFileCard,
  type UploadedMergeFileState,
} from "./MultiSubjectFileCard";
import { ScorePackExportCard } from "./ScorePackExportCard";

interface MultiSubjectMergePanelProps {
  availableSubjects: string[];
  students: StudentRecord[];
  settings: SchoolSettings;
  onApplyMergedBatch: (plan: MultiSubjectMergePlan, batch: MultiSubjectBatchEvaluation) => void;
  onClose: () => void;
}

const EXCEL_EXTENSIONS = new Set([".xlsx", ".xls", ".xlsm", ".ods"]);
const SUPPORTED_TEXT_EXTENSIONS = new Set([".csv", ".tsv", ".txt"]);

function getLowerExtension(filename: string): string {
  const dotIdx = filename.lastIndexOf(".");
  return dotIdx >= 0 ? filename.slice(dotIdx).toLowerCase() : "";
}

export function MultiSubjectMergePanel({
  availableSubjects,
  students,
  settings,
  onApplyMergedBatch,
  onClose,
}: MultiSubjectMergePanelProps) {
  const [uploadedFiles, setUploadedFiles] = useState<UploadedMergeFileState[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [conflictPolicy, setConflictPolicy] = useState<SbaConflictPolicy>("OVERWRITE");
  const [allowClampExceeding, setAllowClampExceeding] = useState(false);
  const [expandedFileIds, setExpandedFileIds] = useState<Record<string, boolean>>({});
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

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

  const ingestFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const validTextFiles: File[] = [];
    let zipCount = 0;
    let excelCount = 0;
    let otherBinaryCount = 0;

    for (const file of incoming) {
      const ext = getLowerExtension(file.name);
      if (ext === ".zip") {
        zipCount++;
      } else if (EXCEL_EXTENSIONS.has(ext)) {
        excelCount++;
      } else if (ext && !SUPPORTED_TEXT_EXTENSIONS.has(ext)) {
        otherBinaryCount++;
      } else {
        validTextFiles.push(file);
      }
    }

    const typeWarnings: string[] = [];
    if (zipCount > 0) {
      typeWarnings.push(
        "ZIP archives cannot be merged directly — extract the CSV files first, then drop them here.",
      );
    }
    if (excelCount > 0) {
      typeWarnings.push(
        "Excel spreadsheets (.xlsx/.xls) must be saved as CSV first (File -> Save As -> CSV), then dropped here.",
      );
    }
    if (otherBinaryCount > 0) {
      typeWarnings.push("Only .csv, .tsv, or .txt score sheets are supported.");
    }

    if (validTextFiles.length === 0) {
      if (typeWarnings.length > 0) setUploadNotice(typeWarnings.join(" "));
      return;
    }

    const remainingSlots = Math.max(0, MAX_MULTI_SUBJECT_FILES - uploadedFiles.length);
    if (remainingSlots === 0) {
      setUploadNotice(
        `Maximum of ${MAX_MULTI_SUBJECT_FILES} files per batch reached. Clear or remove files before adding more.`,
      );
      return;
    }

    const accepted = validTextFiles.slice(0, remainingSlots);
    if (validTextFiles.length > remainingSlots) {
      typeWarnings.push(
        `Loaded ${accepted.length} file${accepted.length === 1 ? "" : "s"} (limit ${MAX_MULTI_SUBJECT_FILES} per batch). ${validTextFiles.length - accepted.length} extra file${validTextFiles.length - accepted.length === 1 ? " was" : "s were"} skipped.`,
      );
    }
    setUploadNotice(typeWarnings.length > 0 ? typeWarnings.join(" ") : null);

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
    setUploadNotice(null);
  };

  const handleClearAllFiles = () => {
    setUploadedFiles([]);
    setAllowClampExceeding(false);
    setExpandedFileIds({});
    setUploadNotice(null);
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
      <ScorePackExportCard
        availableSubjects={availableSubjects}
        students={students}
        settings={settings}
        hasUploadedFiles={uploadedFiles.length > 0}
      />

      {/* Step 2: Multi-File Drop / Upload Zone */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-main text-xs font-bold tracking-wider uppercase" data-record="true">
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

        {uploadNotice && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs font-medium text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{uploadNotice}</span>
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
            {batch.files.map((file) => (
              <MultiSubjectFileCard
                key={file.fileId}
                file={file}
                rawState={stateById.get(file.fileId)}
                availableSubjects={availableSubjects}
                students={students}
                settings={settings}
                isDuplicateSubject={batch.duplicateSubjectConflicts.some((conflict) =>
                  conflict.fileIds.includes(file.fileId),
                )}
                isExpanded={Boolean(expandedFileIds[file.fileId])}
                onToggleExpand={() =>
                  setExpandedFileIds((prev) => ({
                    ...prev,
                    [file.fileId]: !prev[file.fileId],
                  }))
                }
                onRemove={() => handleRemoveFile(file.fileId)}
                onUpdateState={(updater) => updateFileState(file.fileId, updater)}
              />
            ))}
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
