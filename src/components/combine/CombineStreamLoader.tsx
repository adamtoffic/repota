import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Info, Lock, Trash2, Upload } from "lucide-react";
import { Card } from "../ui/Card";
import type { SchoolSettings } from "../../types";
import { parseClassLevelHint } from "../../utils/classLevelNormalizer";
import { isIOSDevice } from "../../utils/iosInteraction";
import type { CombineStreamInput } from "../../utils/levelRanking";

export interface LockedBackupItem {
  id: string;
  fileName: string;
  rawText: string;
  fileFingerprint: string;
  hint: string;
  password: string;
  error?: string;
  isUnlocking?: boolean;
}

interface CombineStreamLoaderProps {
  allStreams: CombineStreamInput[];
  uploadedCount: number;
  includedStreamCount: number;
  workspaceHasStudents: boolean;
  workspaceSettings: SchoolSettings;
  workspaceStudentsCount: number;
  includeWorkspace: boolean;
  lockedBackups: LockedBackupItem[];
  onFilesSelected: (files: FileList | File[]) => Promise<void>;
  onToggleStreamIncluded: (streamId: string) => void;
  onRemoveUploadedStream: (streamId: string) => void;
  onClearUploadedStreams: () => void;
  onUpdateLockedPassword: (itemId: string, password: string) => void;
  onUnlockBackup: (itemId: string) => Promise<void>;
  onRemoveLockedBackup: (itemId: string) => void;
}

export function CombineStreamLoader({
  allStreams,
  uploadedCount,
  includedStreamCount,
  workspaceHasStudents,
  workspaceSettings,
  workspaceStudentsCount,
  includeWorkspace,
  lockedBackups,
  onFilesSelected,
  onToggleStreamIncluded,
  onRemoveUploadedStream,
  onClearUploadedStreams,
  onUpdateLockedPassword,
  onUnlockBackup,
  onRemoveLockedBackup,
}: CombineStreamLoaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const isIOS = isIOSDevice();

  const handleFileInputChange = async (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await onFilesSelected(e.target.files);
      e.target.value = "";
    }
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await onFilesSelected(e.dataTransfer.files);
    }
  };

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 data-record="true" className="text-main text-base font-bold">
            1. Add Class Streams
          </h2>
          <p data-record="true" className="text-muted text-xs">
            Drop one or more .repota / JSON backups (app-sealed or password-locked) or include your
            active workspace class.
          </p>
        </div>

        <label
          className={`border-border bg-subtle flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-semibold sm:min-h-0 ${
            workspaceHasStudents
              ? "text-main cursor-pointer"
              : "text-muted cursor-not-allowed opacity-70"
          }`}
        >
          <input
            type="checkbox"
            checked={includeWorkspace && workspaceHasStudents}
            disabled={!workspaceHasStudents}
            onChange={() => onToggleStreamIncluded("workspace-current")}
            className="accent-primary h-4 w-4 shrink-0 rounded"
          />
          <span>
            <span data-record="true">Include workspace class</span>
            {workspaceHasStudents
              ? ` (${workspaceSettings.className || "Current"} · ${workspaceStudentsCount})`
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
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          setIsDragging(false);
        }}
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
          accept={isIOS ? undefined : ".repota,.json"}
          multiple
          aria-label="Upload .repota or JSON backup files"
          onChange={handleFileInputChange}
          className="sr-only"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          data-record="true"
          className="bg-primary hover:bg-primary/90 mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition active:scale-95 sm:min-h-0"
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
              className="border-border bg-surface flex flex-col gap-2.5 rounded-xl border p-3 sm:flex-row sm:items-center"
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
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <input
                  type="password"
                  value={item.password}
                  onChange={(e) => onUpdateLockedPassword(item.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      void onUnlockBackup(item.id);
                    }
                  }}
                  placeholder="Backup password"
                  aria-label={`Backup password for ${item.fileName}`}
                  className="border-border-strong bg-input text-main min-w-0 flex-1 rounded-lg border px-2.5 py-2 text-base outline-none focus:ring-1 sm:w-44 sm:flex-none sm:py-1.5 sm:text-xs"
                />
                <button
                  type="button"
                  disabled={item.isUnlocking}
                  onClick={() => void onUnlockBackup(item.id)}
                  data-record="true"
                  className="bg-primary hover:bg-primary/90 min-h-11 shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60 sm:min-h-0"
                >
                  {item.isUnlocking ? "Unlocking..." : "Unlock"}
                </button>
                <button
                  type="button"
                  aria-label={`Remove locked file ${item.fileName}`}
                  onClick={() => onRemoveLockedBackup(item.id)}
                  className="text-muted hover:text-main inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg p-1.5 sm:min-h-0 sm:min-w-0"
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
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p data-record="true" className="text-secondary text-xs font-bold">
              Loaded Streams ({includedStreamCount} of {allStreams.length} included)
            </p>
            {uploadedCount > 0 && (
              <button
                type="button"
                onClick={onClearUploadedStreams}
                data-record="true"
                className="border-border bg-subtle text-secondary hover:text-main inline-flex min-h-9 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold sm:min-h-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear uploaded files</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {allStreams.map((stream) => {
              const isIncluded = stream.included !== false;
              const hint = parseClassLevelHint(stream.streamName, stream.settings.level);
              const isMock = (stream.settings.examType ?? "TERMLY") === "MOCK";
              return (
                <div
                  key={stream.streamId}
                  className={`border-border flex items-start justify-between gap-2 rounded-xl border p-3 transition-opacity ${
                    isIncluded ? "bg-surface" : "bg-subtle/60 opacity-65"
                  }`}
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={isIncluded}
                      onChange={() => onToggleStreamIncluded(stream.streamId)}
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
                      <p className="text-muted mt-1 text-xs break-words">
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
                      onClick={() => onRemoveUploadedStream(stream.streamId)}
                      aria-label={`Remove stream ${stream.streamName}`}
                      className="text-muted hover:text-red-600 dark:hover:text-red-400 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg p-1.5 sm:min-h-0 sm:min-w-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {includedStreamCount === 1 && (
            <div className="border-border bg-subtle/60 text-secondary flex items-center gap-2 rounded-xl border px-3 py-2 text-xs">
              <Info className="text-primary-text h-4 w-4 shrink-0" />
              <span data-record="true">
                Add at least one more .repota backup above to compare parallel streams side by
                side.
              </span>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
