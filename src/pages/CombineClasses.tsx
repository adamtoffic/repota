import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  GitMerge,
  Info,
  Layers,
  Lock,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { parseIncomingBackupContent } from "../components/backup/backupOperations";
import { PageHeader } from "../components/ui/PageHeader";
import { Card } from "../components/ui/Card";
import { useSchoolSettings, useSchoolStudents } from "../hooks/useSchoolData";
import { useToast } from "../hooks/useToast";
import type { SchoolSettings, StudentRecord } from "../types";
import { captureEvent } from "../utils/analytics";
import { parseClassLevelHint } from "../utils/classLevelNormalizer";
import { exportCombinedLevelCSV, type CombinedCsvMode } from "../utils/export";
import {
  combineClassDatasets,
  type CombinedRankCriterion,
  type CombineStreamInput,
} from "../utils/levelRanking";
import { sha256Hex } from "../utils/reportAnalytics";
import { stripDerivedStudentFields } from "../utils/studentSanitizer";

interface UploadedStreamItem extends CombineStreamInput {
  id: string;
}

interface LockedBackupItem {
  id: string;
  fileName: string;
  rawText: string;
  fileFingerprint: string;
  hint: string;
  password: string;
  error?: string;
  isUnlocking?: boolean;
}

async function readBrowserFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Response(file).text();
}

function sanitizeFilenamePart(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function CombineClasses() {
  const workspaceStudents = useSchoolStudents();
  const workspaceSettings = useSchoolSettings();
  const { showToast } = useToast();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [includeWorkspace, setIncludeWorkspace] = useState(() => workspaceStudents.length > 0);
  const [uploadedStreams, setUploadedStreams] = useState<UploadedStreamItem[]>([]);
  const [lockedBackups, setLockedBackups] = useState<LockedBackupItem[]>([]);

  const [customGroupLabel, setCustomGroupLabel] = useState<string | null>(null);
  const [proceedWithWarnings, setProceedWithWarnings] = useState(false);
  const [rankBy, setRankBy] = useState<CombinedRankCriterion>("average");
  const [excludeDemoStudents, setExcludeDemoStudents] = useState(false);
  const [subjectOverrides, setSubjectOverrides] = useState<Record<string, string>>({});
  const [excludedEntryKeys, setExcludedEntryKeys] = useState<Record<string, boolean>>({});

  const [streamFilter, setStreamFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const workspaceHasStudents = workspaceStudents.length > 0;

  const allStreams = useMemo<CombineStreamInput[]>(() => {
    const list: CombineStreamInput[] = [];
    if (workspaceHasStudents) {
      const cleanStudents = workspaceStudents.map(stripDerivedStudentFields);
      list.push({
        streamId: "workspace-current",
        streamName: workspaceSettings.className?.trim() || "Current Workspace Class",
        students: cleanStudents,
        settings: workspaceSettings,
        source: "workspace",
        included: includeWorkspace,
      });
    }
    for (const item of uploadedStreams) {
      list.push(item);
    }
    return list;
  }, [workspaceHasStudents, workspaceStudents, workspaceSettings, includeWorkspace, uploadedStreams]);

  const result = useMemo(
    () =>
      combineClassDatasets(allStreams, {
        rankBy,
        proceedWithWarnings,
        subjectOverrides,
        excludedEntryKeys,
        excludeDemoStudents,
      }),
    [
      allStreams,
      rankBy,
      proceedWithWarnings,
      subjectOverrides,
      excludedEntryKeys,
      excludeDemoStudents,
    ],
  );

  const effectiveGroupLabel =
    customGroupLabel !== null ? customGroupLabel : result.suggestedGroupLabel;

  const appendParsedBackupStream = (
    fileName: string,
    fileFingerprint: string,
    validated: Awaited<ReturnType<typeof parseIncomingBackupContent>> & { requiresPassword: false },
  ) => {
    const parsedSettings = validated.validated.settings as unknown as SchoolSettings;
    const parsedStudents = (validated.validated.students as StudentRecord[]).map(
      stripDerivedStudentFields,
    );
    const streamLabel =
      parsedSettings.className?.trim() || fileName.replace(/\.(repota|json)$/i, "") || "Class";

    setUploadedStreams((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        streamId: `file-${crypto.randomUUID()}`,
        streamName: streamLabel,
        students: parsedStudents,
        settings: parsedSettings,
        source: "file",
        fileName,
        fileFingerprint,
        included: true,
      },
    ]);
    setProceedWithWarnings(false);
  };

  const handleFilesSelected = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    let addedCount = 0;
    let lockedCount = 0;

    for (const file of fileArray) {
      try {
        const rawText = await readBrowserFileText(file);
        const fileFingerprint = sha256Hex(rawText);
        const parsed = await parseIncomingBackupContent(rawText);

        if (parsed.requiresPassword) {
          lockedCount += 1;
          setLockedBackups((prev) => [
            ...prev,
            {
              id: crypto.randomUUID(),
              fileName: file.name,
              rawText,
              fileFingerprint,
              hint: parsed.hint,
              password: "",
            },
          ]);
        } else {
          addedCount += 1;
          appendParsedBackupStream(file.name, fileFingerprint, parsed);
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Could not read backup file.";
        showToast(`${file.name}: ${message}`, "error");
      }
    }

    if (addedCount > 0) {
      showToast(
        `Loaded ${addedCount} class backup ${addedCount === 1 ? "file" : "files"}.`,
        "success",
      );
    }
    if (lockedCount > 0) {
      showToast(
        `${lockedCount} password-protected ${lockedCount === 1 ? "file requires" : "files require"} unlocking.`,
        "info",
      );
    }
  };

  const handleFileInputChange = async (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await handleFilesSelected(e.target.files);
      e.target.value = "";
    }
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await handleFilesSelected(e.dataTransfer.files);
    }
  };

  const handleUnlockBackup = async (itemId: string) => {
    const target = lockedBackups.find((entry) => entry.id === itemId);
    if (!target) return;
    if (!target.password) {
      setLockedBackups((prev) =>
        prev.map((entry) =>
          entry.id === itemId ? { ...entry, error: "Enter the backup password." } : entry,
        ),
      );
      return;
    }

    setLockedBackups((prev) =>
      prev.map((entry) =>
        entry.id === itemId ? { ...entry, isUnlocking: true, error: undefined } : entry,
      ),
    );

    try {
      const parsed = await parseIncomingBackupContent(target.rawText, target.password);
      if (parsed.requiresPassword) {
        setLockedBackups((prev) =>
          prev.map((entry) =>
            entry.id === itemId
              ? { ...entry, isUnlocking: false, error: "Password required." }
              : entry,
          ),
        );
        return;
      }

      appendParsedBackupStream(target.fileName, target.fileFingerprint, parsed);
      setLockedBackups((prev) => prev.filter((entry) => entry.id !== itemId));
      showToast(`Unlocked ${target.fileName}`, "success");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Incorrect password.";
      setLockedBackups((prev) =>
        prev.map((entry) =>
          entry.id === itemId ? { ...entry, isUnlocking: false, error: msg } : entry,
        ),
      );
    }
  };

  const handleToggleStreamIncluded = (streamId: string) => {
    if (streamId === "workspace-current") {
      setIncludeWorkspace((prev) => !prev);
    } else {
      setUploadedStreams((prev) =>
        prev.map((item) =>
          item.streamId === streamId
            ? { ...item, included: item.included === false }
            : item,
        ),
      );
    }
    setProceedWithWarnings(false);
  };

  const handleRemoveUploadedStream = (streamId: string) => {
    setUploadedStreams((prev) => prev.filter((item) => item.streamId !== streamId));
    setProceedWithWarnings(false);
  };

  const handleSubjectOverride = (rawName: string, targetName: string) => {
    setSubjectOverrides((prev) => ({
      ...prev,
      [rawName]: targetName,
    }));
  };

  const handleUndoSubjectMerge = (rawName: string) => {
    setSubjectOverrides((prev) => ({
      ...prev,
      [rawName]: rawName,
    }));
  };

  const handleToggleDuplicateEntry = (entryKey: string, currentlyExcluded: boolean) => {
    setExcludedEntryKeys((prev) => ({
      ...prev,
      [entryKey]: !currentlyExcluded,
    }));
  };

  const handleExportCsv = (mode: CombinedCsvMode) => {
    try {
      const date = new Date().toISOString().split("T")[0];
      const safeLabel =
        sanitizeFilenamePart(effectiveGroupLabel.trim() || result.suggestedGroupLabel) ||
        "Combined_Level";
      const fileName =
        mode === "detailed"
          ? `${safeLabel}_Detailed_Broadsheet_${date}`
          : `${safeLabel}_Combined_Broadsheet_${date}`;

      exportCombinedLevelCSV(result.rankedStudents, {
        mode,
        fileName,
        subjectNames: result.subjectColumns,
        examType: result.examType ?? "TERMLY",
        level: result.schoolLevel ?? workspaceSettings.level,
      });

      showToast(
        mode === "detailed"
          ? "Combined detailed broadsheet exported!"
          : "Combined summary broadsheet exported!",
        "success",
      );

      captureEvent("Class_Tool_Used", {
        tool:
          mode === "detailed"
            ? "combined_detailed_broadsheet_csv_export"
            : "combined_broadsheet_csv_export",
        students_count: result.rankedStudents.length,
        streams_count: result.includedStreamCount,
        school_level: result.schoolLevel || "unknown",
      });
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Could not export combined CSV.",
        "error",
      );
    }
  };

  const effectiveStreamFilter = result.streamSummaries.some(
    (summary) => summary.streamId === streamFilter,
  )
    ? streamFilter
    : "ALL";

  const filteredTableStudents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return result.rankedStudents.filter((student) => {
      if (effectiveStreamFilter !== "ALL" && student.sourceStreamId !== effectiveStreamFilter) {
        return false;
      }
      if (query && !student.name.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
  }, [result.rankedStudents, effectiveStreamFilter, searchQuery]);

  const hasSubjectOverrides = Object.keys(subjectOverrides).length > 0;
  const canonicalChoices = useMemo(
    () => result.subjectAlignment.canonicalOrder,
    [result.subjectAlignment.canonicalOrder],
  );

  return (
    <div className="bg-background flex min-h-dvh flex-col font-sans">
      <PageHeader hideOnDesktop schoolName={workspaceSettings.schoolName} />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 space-y-5 px-4 py-4 focus:outline-none sm:px-6 sm:py-6 lg:px-8"
      >
        {/* Header & Editable Group Label */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Link
              to="/"
              className="text-secondary hover:text-main mb-2 inline-flex items-center gap-1.5 text-xs font-bold transition-colors"
              data-record="true"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Dashboard</span>
            </Link>
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-blue-100 p-2.5 dark:bg-blue-950/60">
                <Layers className="text-primary-text h-5 w-5" />
              </div>
              <div>
                <h1
                  data-record="true"
                  className="text-main text-2xl font-black tracking-tight sm:text-3xl"
                >
                  Combine Parallel Classes
                </h1>
                <p data-record="true" className="text-muted mt-0.5 text-xs sm:text-sm">
                  Merge multiple .repota backups in-memory to rank streams and export a level
                  broadsheet CSV without altering saved class data.
                </p>
              </div>
            </div>
          </div>

          <div className="w-full sm:w-64">
            <label
              htmlFor="combine-group-label"
              data-record="true"
              className="text-secondary mb-1 block text-xs font-bold"
            >
              Combined Level Label
            </label>
            <input
              id="combine-group-label"
              type="text"
              value={effectiveGroupLabel}
              onChange={(e) => setCustomGroupLabel(e.target.value)}
              placeholder={result.suggestedGroupLabel}
              className="border-border-strong bg-input text-main placeholder:text-muted focus:border-primary-text focus:ring-primary-text w-full rounded-xl border px-3 py-2 text-sm font-semibold outline-none focus:ring-1"
            />
          </div>
        </div>

        {/* Step 1: Stream Loader */}
        <Card padding="md" className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 data-record="true" className="text-main text-base font-bold">
                1. Add Class Streams
              </h2>
              <p data-record="true" className="text-muted text-xs">
                Drop one or more .repota / JSON backups (app-sealed or password-locked) or include
                your active workspace class.
              </p>
            </div>

            <label
              className={`border-border bg-subtle flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                workspaceHasStudents
                  ? "text-main cursor-pointer"
                  : "text-muted cursor-not-allowed opacity-70"
              }`}
            >
              <input
                type="checkbox"
                checked={includeWorkspace && workspaceHasStudents}
                disabled={!workspaceHasStudents}
                onChange={() => handleToggleStreamIncluded("workspace-current")}
                className="accent-primary h-4 w-4 rounded"
              />
              <span>
                <span data-record="true">Include workspace class</span>
                {workspaceHasStudents
                  ? ` (${workspaceSettings.className || "Current"} · ${workspaceStudents.length})`
                  : " (No students yet)"}
              </span>
            </label>
          </div>

          {/* Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-7 text-center transition-colors ${
              isDragging
                ? "border-primary bg-primary/5"
                : "border-border-strong bg-subtle/40 hover:border-primary/60"
            }`}
          >
            <Upload className="text-primary-text mb-2 h-7 w-7" />
            <p data-record="true" className="text-main text-sm font-bold">
              Drop .repota or JSON backup files here
            </p>
            <p data-record="true" className="text-muted mt-1 text-xs">
              Files stay strictly in browser memory — nothing in your current class is overwritten.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".repota,.json"
              multiple
              aria-label="Upload .repota or JSON backup files"
              onChange={handleFileInputChange}
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              data-record="true"
              className="bg-primary hover:bg-primary/90 mt-3 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition active:scale-95"
            >
              <Upload className="h-4 w-4" />
              <span>Choose Backup Files</span>
            </button>
          </div>

          {/* Locked File Unlock Queue */}
          {lockedBackups.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-amber-300/70 bg-amber-50/70 p-3.5 dark:border-amber-700/60 dark:bg-amber-950/30">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-300">
                <Lock className="h-4 w-4 shrink-0" />
                <span data-record="true">Password-Protected Backups Waiting to Unlock</span>
              </div>
              {lockedBackups.map((item) => (
                <div
                  key={item.id}
                  className="border-border bg-surface flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-main truncate text-xs font-bold">{item.fileName}</p>
                    {item.hint && (
                      <p className="text-muted truncate text-[11px]">Hint: {item.hint}</p>
                    )}
                    {item.error && (
                      <p className="mt-0.5 text-[11px] font-semibold text-red-600 dark:text-red-400">
                        {item.error}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      value={item.password}
                      onChange={(e) =>
                        setLockedBackups((prev) =>
                          prev.map((entry) =>
                            entry.id === item.id
                              ? { ...entry, password: e.target.value, error: undefined }
                              : entry,
                          ),
                        )
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          void handleUnlockBackup(item.id);
                        }
                      }}
                      placeholder="Backup password"
                      aria-label={`Backup password for ${item.fileName}`}
                      className="border-border-strong bg-input text-main w-44 rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:ring-1"
                    />
                    <button
                      type="button"
                      disabled={item.isUnlocking}
                      onClick={() => void handleUnlockBackup(item.id)}
                      data-record="true"
                      className="bg-primary hover:bg-primary/90 rounded-lg px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
                    >
                      {item.isUnlocking ? "Unlocking..." : "Unlock"}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove locked file ${item.fileName}`}
                      onClick={() =>
                        setLockedBackups((prev) => prev.filter((entry) => entry.id !== item.id))
                      }
                      className="text-muted hover:text-main rounded-lg p-1.5"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Loaded Streams List */}
          {allStreams.length > 0 && (
            <div className="space-y-2">
              <p data-record="true" className="text-secondary text-xs font-bold">
                Loaded Streams ({allStreams.filter((s) => s.included !== false).length} of{" "}
                {allStreams.length} included)
              </p>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {allStreams.map((stream) => {
                  const isIncluded = stream.included !== false;
                  const hint = parseClassLevelHint(stream.streamName, stream.settings.level);
                  const isMock = (stream.settings.examType ?? "TERMLY") === "MOCK";
                  return (
                    <div
                      key={stream.streamId}
                      className={`border-border flex items-start justify-between gap-3 rounded-xl border p-3 transition-opacity ${
                        isIncluded ? "bg-surface" : "bg-subtle/60 opacity-65"
                      }`}
                    >
                      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={isIncluded}
                          onChange={() => handleToggleStreamIncluded(stream.streamId)}
                          aria-label={`Include ${stream.streamName}`}
                          className="accent-primary mt-0.5 h-4 w-4 shrink-0 rounded"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-main truncate text-sm font-bold">
                              {stream.streamName}
                            </span>
                            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-950/70 dark:text-blue-300">
                              {stream.source === "workspace" ? "Workspace" : "Backup"}
                            </span>
                            {hint && (
                              <span className="border-border bg-subtle text-secondary rounded-full border px-2 py-0.5 text-[10px] font-semibold">
                                Hint: {hint.suggestedLabel}
                              </span>
                            )}
                          </div>
                          <p className="text-muted mt-1 text-xs">
                            {stream.students.length} students &bull; {stream.settings.level} &bull;{" "}
                            {isMock
                              ? "Mock (0/100)"
                              : `Termly (${stream.settings.classScoreMax}/${stream.settings.examScoreMax})`}{" "}
                            &bull; {stream.settings.term} {stream.settings.academicYear}
                          </p>
                        </div>
                      </label>

                      {stream.source === "file" && (
                        <button
                          type="button"
                          onClick={() => handleRemoveUploadedStream(stream.streamId)}
                          aria-label={`Remove stream ${stream.streamName}`}
                          className="text-muted hover:text-red-600 dark:hover:text-red-400 rounded-lg p-1.5"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        {/* Hard Blocks (D3) */}
        {result.hardBlocks.length > 0 && (
          <div
            role="alert"
            className="space-y-2 rounded-2xl border border-red-300 bg-red-50 p-4 text-red-900 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-200"
          >
            <div className="flex items-center gap-2 text-sm font-extrabold">
              <AlertOctagon className="h-5 w-5 shrink-0" />
              <span data-record="true">Incompatible Streams — Cannot Combine</span>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-xs">
              {result.hardBlocks.map((issue) => (
                <li key={issue.code}>
                  <span className="font-semibold">{issue.message}</span>{" "}
                  <span className="opacity-85">({issue.affectedStreams.join(", ")})</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Soft Warnings + Proceed Anyway Confirmation (D3) */}
        {result.hardBlocks.length === 0 && result.warnings.length > 0 && (
          <div
            role="region"
            aria-label="Stream mismatch warnings"
            className="space-y-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <div className="flex items-center gap-2 text-sm font-extrabold">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <span data-record="true">Stream Differences Detected — Confirmation Required</span>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-xs">
              {result.warnings.map((warning) => (
                <li key={warning.code}>
                  <span className="font-semibold">{warning.message}</span>{" "}
                  <span className="opacity-85">({warning.affectedStreams.join(", ")})</span>
                </li>
              ))}
            </ul>
            <label
              htmlFor="combine-proceed-warnings"
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-amber-400/70 bg-white/80 px-3 py-2 text-xs font-bold text-amber-950 dark:border-amber-600/50 dark:bg-black/25 dark:text-amber-200"
            >
              <input
                id="combine-proceed-warnings"
                type="checkbox"
                checked={proceedWithWarnings}
                onChange={(e) => setProceedWithWarnings(e.target.checked)}
                className="accent-amber-600 h-4 w-4 rounded"
              />
              <span data-record="true">Proceed anyway and combine these streams</span>
            </label>
          </div>
        )}

        {/* Mixed Demo + Real Warning */}
        {result.hasMixedDemoAndReal && (
          <div className="flex flex-col gap-2 rounded-2xl border border-blue-200 bg-blue-50/80 p-3.5 text-xs text-blue-950 sm:flex-row sm:items-center sm:justify-between dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-200">
            <div>
              <span className="font-bold">Demo &amp; real students are mixed:</span>{" "}
              {result.demoCount} demo and {result.realCount} real student records detected.
            </div>
            <button
              type="button"
              onClick={() => setExcludeDemoStudents((prev) => !prev)}
              data-record="true"
              className="border-border bg-surface text-main hover:bg-subtle shrink-0 rounded-lg border px-3 py-1.5 font-bold"
            >
              {excludeDemoStudents ? "Include Demo Students" : "Exclude Demo Students"}
            </button>
          </div>
        )}

        {/* Subject Alignment Preview (D2) */}
        {result.includedStreamCount > 0 && result.subjectAlignment.groups.length > 0 && (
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
                {result.subjectAlignment.autoMergedCount > 0 && (
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                    {result.subjectAlignment.autoMergedCount} auto-merged
                  </span>
                )}
                {result.subjectAlignment.partialSubjects.length > 0 && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    {result.subjectAlignment.partialSubjects.length} partial across streams
                  </span>
                )}
                {hasSubjectOverrides && (
                  <button
                    type="button"
                    onClick={() => setSubjectOverrides({})}
                    data-record="true"
                    className="border-border bg-subtle text-secondary hover:text-main inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset mappings</span>
                  </button>
                )}
              </div>
            </div>

            <div className="divide-border divide-y rounded-xl border border-border">
              {result.subjectAlignment.groups.map((group) => {
                const isPartial =
                  result.includedStreamCount > 1 &&
                  group.streamCoverageCount < result.includedStreamCount;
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
                        {group.streamCoverageCount}/{result.includedStreamCount} streams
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
                          className="border-border bg-subtle/70 flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px]"
                        >
                          <span className="text-secondary font-semibold">
                            &ldquo;{variant.rawName}&rdquo;
                          </span>
                          <span className="text-muted">({variant.streamNames.join(", ")})</span>
                          {variant.source === "auto" && (
                            <button
                              type="button"
                              onClick={() => handleUndoSubjectMerge(variant.rawName)}
                              data-record="true"
                              className="text-primary-text hover:underline ml-1 font-bold"
                            >
                              Undo
                            </button>
                          )}
                          {(isPartial || variant.source === "manual") && (
                            <select
                              aria-label={`Map subject ${variant.rawName}`}
                              value={group.canonicalName}
                              onChange={(e) =>
                                handleSubjectOverride(variant.rawName, e.target.value)
                              }
                              className="border-border bg-surface text-main ml-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold"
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

        {/* Two-Tier Duplicate Resolver (D4) */}
        {result.duplicates.length > 0 && (
          <Card padding="md" className="space-y-3">
            <div>
              <h2 data-record="true" className="text-main flex items-center gap-2 text-base font-bold">
                <Users className="text-primary-text h-4 w-4" />
                <span>3. Duplicate Check ({result.duplicates.length})</span>
              </h2>
              <p data-record="true" className="text-muted text-xs">
                Exact file/UUID duplicates pre-exclude the less-complete copy; possible Name +
                Gender matches keep both by default so Ghanaian homonyms are preserved.
              </p>
            </div>

            <div className="space-y-3">
              {result.duplicates.map((group) => (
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
                          onClick={() =>
                            handleToggleDuplicateEntry(entry.entryKey, entry.isExcluded)
                          }
                          data-record="true"
                          className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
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

        {/* Combined Results, Top 10, Stream Breakdown & CSV Export (D5) */}
        {result.includedStreamCount > 0 && !result.isBlocked && (
          <div className="space-y-5">
            {/* Export & Rank Toggle Bar */}
            <Card padding="sm" className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-main text-sm font-bold">
                      {effectiveGroupLabel.trim() || result.suggestedGroupLabel}
                    </span>
                    <span className="text-muted text-xs">
                      ({result.overallStats.totalStudents} students across{" "}
                      {result.includedStreamCount}{" "}
                      {result.includedStreamCount === 1 ? "stream" : "streams"})
                    </span>
                  </div>

                  {result.supportsAggregateRanking && (
                    <label
                      htmlFor="combine-rank-by-aggregate"
                      className="border-border bg-subtle text-main inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold"
                    >
                      <input
                        id="combine-rank-by-aggregate"
                        type="checkbox"
                        checked={result.effectiveRankBy === "aggregate"}
                        onChange={(e) =>
                          setRankBy(e.target.checked ? "aggregate" : "average")
                        }
                        className="accent-primary h-4 w-4 rounded"
                      />
                      <span data-record="true">Rank by Aggregate (lowest first)</span>
                    </label>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={result.rankedStudents.length === 0}
                    onClick={() => handleExportCsv("summary")}
                    data-record="true"
                    className="border-border-strong bg-surface text-secondary hover:bg-subtle inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold shadow-xs disabled:opacity-50"
                  >
                    <Download className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <span>Export Summary CSV</span>
                  </button>
                  <button
                    type="button"
                    disabled={result.rankedStudents.length === 0}
                    onClick={() => handleExportCsv("detailed")}
                    data-record="true"
                    className="bg-primary hover:bg-primary/90 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50"
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    <span>Export Detailed Broadsheet</span>
                  </button>
                </div>
              </div>

              <details className="border-border bg-subtle/50 rounded-xl border px-3 py-2 text-xs">
                <summary
                  data-record="true"
                  className="text-secondary hover:text-main flex cursor-pointer items-center gap-1.5 font-bold select-none"
                >
                  <Info className="text-primary-text h-3.5 w-3.5 shrink-0" />
                  <span>How overall ranking &amp; BECE aggregate work</span>
                </summary>
                <div className="text-muted mt-2 space-y-1 pl-5 leading-relaxed">
                  <p>
                    <strong className="text-main">Overall Position:</strong> Defaults to descending{" "}
                    <strong className="text-main">Overall Average (%)</strong> so streams taking
                    different subject counts rank fairly. Pending students remain{" "}
                    <code className="text-main">Pending...</code> without shifting rank numbers.
                  </p>
                  {result.supportsAggregateRanking && (
                    <p>
                      <strong className="text-main">Aggregate Mode (JHS/SHS):</strong> Ranks lowest
                      6-subject aggregate first (JHS: 4 cores + best 2 electives; SHS: English +
                      Core Math + best of Science/Social + best 3 electives), breaking ties
                      CSSPS-style by <strong className="text-main">6-subject raw total</strong>,
                      then overall average. JHS 1–9 bands use standard GES school cutoffs
                      (90/80/70/60/55/50/40/35); national WAEC BECE uses norm-referenced Stanine
                      curves.
                    </p>
                  )}
                </div>
              </details>
            </Card>

            {/* KPI Cards */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
              <Card padding="sm">
                <p data-record="true" className="text-muted text-[11px] font-bold uppercase">
                  Pooled Students
                </p>
                <p className="text-main mt-1 text-xl font-black">
                  {result.overallStats.totalStudents}
                </p>
                <p className="text-muted text-[11px]">
                  {result.overallStats.gradedStudents} ranked &bull;{" "}
                  {result.overallStats.pendingStudents} pending
                </p>
              </Card>
              <Card padding="sm">
                <p data-record="true" className="text-muted text-[11px] font-bold uppercase">
                  Level Average
                </p>
                <p className="text-main mt-1 text-xl font-black">
                  {result.overallStats.averageScore}%
                </p>
                <p className="text-muted text-[11px]">
                  Median {result.overallStats.medianScore}%
                </p>
              </Card>
              <Card padding="sm">
                <p data-record="true" className="text-muted text-[11px] font-bold uppercase">
                  Pass Rate (&ge;50%)
                </p>
                <p className="text-main mt-1 text-xl font-black">
                  {result.overallStats.passRate}%
                </p>
                <p className="text-muted text-[11px]">
                  High {result.overallStats.highestScore}% / Low {result.overallStats.lowestScore}%
                </p>
              </Card>
              <Card padding="sm">
                <p data-record="true" className="text-muted text-[11px] font-bold uppercase">
                  Excellence (&ge;80%)
                </p>
                <p className="text-main mt-1 text-xl font-black">
                  {result.overallStats.excellenceRate}%
                </p>
                <p className="text-muted text-[11px]">
                  Ranked by{" "}
                  {result.effectiveRankBy === "aggregate" ? "Aggregate" : "Average"}
                </p>
              </Card>
              {result.overallStats.meanAggregate !== null && (
                <Card padding="sm">
                  <p data-record="true" className="text-muted text-[11px] font-bold uppercase">
                    Mean Aggregate
                  </p>
                  <p className="text-main mt-1 text-xl font-black">
                    {result.overallStats.meanAggregate}
                  </p>
                  <p className="text-muted text-[11px]">Lower is stronger</p>
                </Card>
              )}
            </div>

            {/* Stream-vs-Stream Breakdown */}
            <Card padding="md" className="space-y-3">
              <h2 data-record="true" className="text-main text-base font-bold">
                Stream-vs-Stream Comparison
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-border text-muted border-b text-[11px] uppercase">
                      <th className="py-2 pr-3 font-bold">Stream</th>
                      <th className="px-2 py-2 font-bold">Students</th>
                      <th className="px-2 py-2 font-bold">Avg (%)</th>
                      <th className="px-2 py-2 font-bold">High / Low</th>
                      <th className="px-2 py-2 font-bold">Pass %</th>
                      <th className="px-2 py-2 font-bold">Exc %</th>
                      <th className="px-2 py-2 font-bold">Mean Agg</th>
                      <th className="pl-2 py-2 font-bold">M / F</th>
                    </tr>
                  </thead>
                  <tbody className="divide-border divide-y">
                    {result.streamSummaries.map((summary) => (
                      <tr key={summary.streamId} className="text-main">
                        <td className="py-2 pr-3 font-bold">{summary.streamName}</td>
                        <td className="px-2 py-2">
                          {summary.totalStudents}
                          {summary.pendingStudents > 0 && (
                            <span className="text-muted"> ({summary.pendingStudents} pending)</span>
                          )}
                        </td>
                        <td className="px-2 py-2 font-semibold">{summary.averageScore}%</td>
                        <td className="px-2 py-2">
                          {summary.highestScore}% / {summary.lowestScore}%
                        </td>
                        <td className="px-2 py-2">{summary.passRate}%</td>
                        <td className="px-2 py-2">{summary.excellenceRate}%</td>
                        <td className="px-2 py-2">
                          {summary.meanAggregate !== null ? summary.meanAggregate : "—"}
                        </td>
                        <td className="pl-2 py-2">
                          {summary.maleCount} / {summary.femaleCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            {/* Overall Top 10 */}
            {result.topPerformers.length > 0 && (
              <Card padding="md" className="space-y-3">
                <h2 data-record="true" className="text-main flex items-center gap-2 text-base font-bold">
                  <Award className="h-4 w-4 text-amber-500" />
                  <span>Overall Top {result.topPerformers.length}</span>
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-border text-muted border-b text-[11px] uppercase">
                        <th className="py-2 pr-3 font-bold">Overall Pos</th>
                        <th className="px-2 py-2 font-bold">Name</th>
                        <th className="px-2 py-2 font-bold">Class</th>
                        <th className="px-2 py-2 font-bold">Class Pos</th>
                        <th className="px-2 py-2 font-bold">Average</th>
                        <th className="px-2 py-2 font-bold">Total</th>
                        <th className="pl-2 py-2 font-bold">Aggregate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-border divide-y">
                      {result.topPerformers.map((student) => (
                        <tr key={student.entryKey} className="text-main">
                          <td className="py-2 pr-3 font-extrabold text-blue-700 dark:text-blue-300">
                            {student.levelPosition}
                          </td>
                          <td className="px-2 py-2 font-bold">{student.name}</td>
                          <td className="px-2 py-2">{student.sourceStreamName}</td>
                          <td className="px-2 py-2">{student.classPosition}</td>
                          <td className="px-2 py-2 font-semibold">{student.averageScore}%</td>
                          <td className="px-2 py-2">{student.totalScore}</td>
                          <td className="pl-2 py-2">
                            {student.aggregate !== null ? student.aggregate : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {/* Full Combined Ranking Table */}
            <Card padding="md" className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h2 data-record="true" className="text-main text-base font-bold">
                  Combined Ranking ({filteredTableStudents.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="text-muted pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search student..."
                      aria-label="Search combined students"
                      className="border-border-strong bg-input text-main placeholder:text-muted rounded-lg border py-1.5 pr-3 pl-8 text-xs outline-none focus:ring-1"
                    />
                  </div>
                  <select
                    aria-label="Filter combined students by stream"
                    value={effectiveStreamFilter}
                    onChange={(e) => setStreamFilter(e.target.value)}
                    className="border-border-strong bg-input text-main rounded-lg border px-2.5 py-1.5 text-xs font-semibold outline-none"
                  >
                    <option value="ALL">All Streams</option>
                    {result.streamSummaries.map((s) => (
                      <option key={s.streamId} value={s.streamId}>
                        {s.streamName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {filteredTableStudents.length === 0 ? (
                <p data-record="true" className="text-muted py-6 text-center text-xs">
                  No students match the current search or stream filter.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-border text-muted border-b text-[11px] uppercase">
                        <th className="py-2 pr-3 font-bold">Overall Pos</th>
                        <th className="px-2 py-2 font-bold">Class</th>
                        <th className="px-2 py-2 font-bold">Class Pos</th>
                        <th className="px-2 py-2 font-bold">Name</th>
                        <th className="px-2 py-2 font-bold">Subjects</th>
                        <th className="px-2 py-2 font-bold">Total</th>
                        <th className="px-2 py-2 font-bold">Average</th>
                        <th className="pl-2 py-2 font-bold">Aggregate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-border divide-y">
                      {filteredTableStudents.map((student) => (
                        <tr key={student.entryKey} className="text-main">
                          <td className="py-2 pr-3 font-bold">{student.levelPosition}</td>
                          <td className="px-2 py-2">{student.sourceStreamName}</td>
                          <td className="px-2 py-2">{student.classPosition}</td>
                          <td className="px-2 py-2 font-semibold">{student.name}</td>
                          <td className="px-2 py-2">{student.subjects.length}</td>
                          <td className="px-2 py-2">{student.totalScore}</td>
                          <td className="px-2 py-2 font-semibold">{student.averageScore}%</td>
                          <td className="pl-2 py-2">
                            {student.aggregate !== null ? student.aggregate : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}

export default CombineClasses;
