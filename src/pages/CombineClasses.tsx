import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertOctagon, AlertTriangle, ArrowLeft, Layers } from "lucide-react";
import { parseIncomingBackupContent } from "../components/backup/backupOperations";
import { CombineAlignmentAndDuplicates } from "../components/combine/CombineAlignmentAndDuplicates";
import { CombineResultsView } from "../components/combine/CombineResultsView";
import {
  CombineStreamLoader,
  type LockedBackupItem,
} from "../components/combine/CombineStreamLoader";
import { ScrollButton } from "../components/ScrollButton";
import { PageHeader } from "../components/ui/PageHeader";
import { useSchoolSettings, useSchoolStudents } from "../hooks/useSchoolData";
import { useToast } from "../hooks/useToast";
import type { SchoolSettings, StudentRecord } from "../types";
import { captureEvent } from "../utils/analytics";
import {
  clearCombineDraft,
  getCombineDraft,
  saveCombineDraft,
  setPendingCombinedBroadsheet,
  type CombineUploadedStreamItem,
} from "../utils/broadsheetSession";
import { exportCombinedLevelCSV, type CombinedCsvMode } from "../utils/export";
import {
  combineClassDatasets,
  type CombinedRankCriterion,
  type CombineStreamInput,
} from "../utils/levelRanking";
import { sha256Hex } from "../utils/reportAnalytics";
import { stripDerivedStudentFields } from "../utils/studentSanitizer";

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
  const navigate = useNavigate();
  const workspaceStudents = useSchoolStudents();
  const workspaceSettings = useSchoolSettings();
  const { showToast } = useToast();

  const [initialDraft] = useState(() => getCombineDraft());

  useEffect(() => {
    clearCombineDraft();
  }, []);

  const [includeWorkspace, setIncludeWorkspace] = useState(
    () => initialDraft?.includeWorkspace ?? workspaceStudents.length > 0,
  );
  const [uploadedStreams, setUploadedStreams] = useState<CombineUploadedStreamItem[]>(
    () => initialDraft?.uploadedStreams ?? [],
  );
  const [lockedBackups, setLockedBackups] = useState<LockedBackupItem[]>([]);

  const [customGroupLabel, setCustomGroupLabel] = useState<string | null>(
    () => initialDraft?.customGroupLabel ?? null,
  );
  const [proceedWithWarnings, setProceedWithWarnings] = useState(
    () => initialDraft?.proceedWithWarnings ?? false,
  );
  const [rankBy, setRankBy] = useState<CombinedRankCriterion>(
    () => initialDraft?.rankBy ?? "average",
  );
  const [excludeDemoStudents, setExcludeDemoStudents] = useState(
    () => initialDraft?.excludeDemoStudents ?? false,
  );
  const [subjectOverrides, setSubjectOverrides] = useState<Record<string, string>>(
    () => initialDraft?.subjectOverrides ?? {},
  );
  const [excludedEntryKeys, setExcludedEntryKeys] = useState<Record<string, boolean>>(
    () => initialDraft?.excludedEntryKeys ?? {},
  );

  const [streamFilter, setStreamFilter] = useState<string>(
    () => initialDraft?.streamFilter ?? "ALL",
  );
  const [searchQuery, setSearchQuery] = useState(() => initialDraft?.searchQuery ?? "");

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
        const message = error instanceof Error ? error.message : "Could not read backup file.";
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
          item.streamId === streamId ? { ...item, included: item.included === false } : item,
        ),
      );
    }
    setProceedWithWarnings(false);
  };

  const handleRemoveUploadedStream = (streamId: string) => {
    setUploadedStreams((prev) => prev.filter((item) => item.streamId !== streamId));
    setProceedWithWarnings(false);
  };

  const handleClearUploadedStreams = () => {
    setUploadedStreams([]);
    setLockedBackups([]);
    setProceedWithWarnings(false);
    clearCombineDraft();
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

  const hasSubjectOverrides = Object.keys(subjectOverrides).length > 0;

  const handlePrintBroadsheet = () => {
    const includedStreams = allStreams.filter((stream) => stream.included !== false);
    const headerSettings = workspaceSettings.schoolName?.trim()
      ? workspaceSettings
      : (includedStreams[0]?.settings ?? workspaceSettings);

    saveCombineDraft({
      includeWorkspace,
      uploadedStreams,
      customGroupLabel,
      proceedWithWarnings,
      rankBy,
      excludeDemoStudents,
      subjectOverrides,
      excludedEntryKeys,
      streamFilter,
      searchQuery,
    });
    setPendingCombinedBroadsheet({
      groupLabel: effectiveGroupLabel.trim() || result.suggestedGroupLabel,
      result,
      headerSettings,
      initialRankBy: result.effectiveRankBy,
    });
    void navigate({ to: "/print-broadsheet", search: { source: "combined" } });
  };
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
              className="text-secondary hover:text-main mb-2 inline-flex min-h-9 items-center gap-1.5 text-xs font-bold transition-colors sm:min-h-0"
              data-record="true"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Home</span>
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
              className="border-border-strong bg-input text-main placeholder:text-muted focus:border-primary-text focus:ring-primary-text w-full rounded-xl border px-3 py-2 text-base font-semibold outline-none focus:ring-1 sm:text-sm"
            />
          </div>
        </div>

        <CombineStreamLoader
          allStreams={allStreams}
          uploadedCount={uploadedStreams.length}
          includedStreamCount={result.includedStreamCount}
          workspaceHasStudents={workspaceHasStudents}
          workspaceSettings={workspaceSettings}
          workspaceStudentsCount={workspaceStudents.length}
          includeWorkspace={includeWorkspace}
          lockedBackups={lockedBackups}
          onFilesSelected={handleFilesSelected}
          onToggleStreamIncluded={handleToggleStreamIncluded}
          onRemoveUploadedStream={handleRemoveUploadedStream}
          onClearUploadedStreams={handleClearUploadedStreams}
          onUpdateLockedPassword={(itemId, password) =>
            setLockedBackups((prev) =>
              prev.map((entry) =>
                entry.id === itemId ? { ...entry, password, error: undefined } : entry,
              ),
            )
          }
          onUnlockBackup={handleUnlockBackup}
          onRemoveLockedBackup={(itemId) =>
            setLockedBackups((prev) => prev.filter((entry) => entry.id !== itemId))
          }
        />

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
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-amber-400/70 bg-white/80 px-3 py-2 text-xs font-bold text-amber-950 sm:min-h-0 dark:border-amber-600/50 dark:bg-black/25 dark:text-amber-200"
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
              className="border-border bg-surface text-main hover:bg-subtle min-h-10 shrink-0 rounded-lg border px-3 py-1.5 font-bold sm:min-h-0"
            >
              {excludeDemoStudents ? "Include Demo Students" : "Exclude Demo Students"}
            </button>
          </div>
        )}

        <CombineAlignmentAndDuplicates
          includedStreamCount={result.includedStreamCount}
          subjectAlignment={result.subjectAlignment}
          hasSubjectOverrides={hasSubjectOverrides}
          canonicalChoices={canonicalChoices}
          duplicates={result.duplicates}
          onUndoSubjectMerge={handleUndoSubjectMerge}
          onSubjectOverride={handleSubjectOverride}
          onResetSubjectOverrides={() => setSubjectOverrides({})}
          onToggleDuplicateEntry={handleToggleDuplicateEntry}
        />

        {result.includedStreamCount > 0 && !result.isBlocked && (
          <CombineResultsView
            result={result}
            groupLabel={effectiveGroupLabel.trim() || result.suggestedGroupLabel}
            searchQuery={searchQuery}
            streamFilter={streamFilter}
            onSearchChange={setSearchQuery}
            onStreamFilterChange={setStreamFilter}
            onRankByChange={setRankBy}
            onExportCsv={handleExportCsv}
            onPrintBroadsheet={handlePrintBroadsheet}
          />
        )}
      </main>

      {result.rankedStudents.length >= 10 && <ScrollButton />}
    </div>
  );
}

export default CombineClasses;
