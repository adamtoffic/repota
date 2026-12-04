import { useContext, useState } from "react";
import { Check, Download } from "lucide-react";
import { SettingsFormContext } from "../../context/SettingsFormContextDefinition";
import {
  resolveClassSettingsStorageKey,
  resolveClassStudentsStorageKey,
} from "../../context/school/schoolStorageHelpers";
import { useSchoolSettings, useSchoolStudents } from "../../hooks/useSchoolData";
import { useToast } from "../../hooks/useToast";
import type { ClassWorkspaceMeta } from "../../types";
import { loadFromStorageResult } from "../../utils/idbStorage";
import { stripDerivedStudentFields } from "../../utils/studentSanitizer";
import {
  buildEncryptedBackupArtifact,
  deliverEncryptedBackupBlob,
} from "../backup/backupOperations";

export function DeleteClassConfirmView({
  deleteTarget,
  activeClassId,
  isSubmitting,
  onCancel,
  onConfirmDelete,
}: {
  deleteTarget: ClassWorkspaceMeta;
  activeClassId: string;
  isSubmitting: boolean;
  onCancel: () => void;
  onConfirmDelete: () => Promise<void>;
}) {
  const activeSettings = useSchoolSettings();
  const activeStudents = useSchoolStudents();
  const settingsFormCtx = useContext(SettingsFormContext);
  const { showToast } = useToast();

  const [isDownloadingBackup, setIsDownloadingBackup] = useState(false);
  const [backupDownloaded, setBackupDownloaded] = useState(false);

  const handleDownloadBackupBeforeDelete = async () => {
    if (isDownloadingBackup) return;
    setIsDownloadingBackup(true);
    try {
      let targetStudents: unknown[];
      let targetSettings: Record<string, unknown>;

      if (deleteTarget.id === activeClassId) {
        const flushedSettings = settingsFormCtx?.flushPendingSave();
        targetStudents = activeStudents.map(stripDerivedStudentFields);
        targetSettings = (flushedSettings ??
          activeSettings) as unknown as Record<string, unknown>;
      } else {
        const [stuRes, cfgRes] = await Promise.all([
          loadFromStorageResult<unknown[]>(resolveClassStudentsStorageKey(deleteTarget.id)),
          loadFromStorageResult<Record<string, unknown>>(
            resolveClassSettingsStorageKey(deleteTarget.id),
          ),
        ]);
        if (stuRes.status === "error" || cfgRes.status === "error") {
          showToast("Could not read class data for backup.", "error");
          return;
        }
        targetStudents = stuRes.status === "found" ? stuRes.value : [];
        targetSettings =
          cfgRes.status === "found" ? cfgRes.value : { className: deleteTarget.name };
      }

      const artifact = await buildEncryptedBackupArtifact({
        parsedStudents: targetStudents,
        parsedSettings: targetSettings,
        usePassword: false,
        password: "",
        passwordHint: "",
        sourceClassId: deleteTarget.id,
      });
      const outcome = await deliverEncryptedBackupBlob(artifact);
      if (outcome !== "canceled") {
        setBackupDownloaded(true);
        showToast("Class backup saved! You can safely delete this class now.", "success");
      }
    } catch {
      showToast("Could not create class backup.", "error");
    } finally {
      setIsDownloadingBackup(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 dark:border-red-800/70 dark:bg-red-950/40">
        <p className="text-sm font-bold text-red-900 dark:text-red-200">
          Delete &ldquo;{deleteTarget.name}&rdquo;?
        </p>
        <p className="mt-1 text-xs text-red-800 dark:text-red-300">
          This permanently removes {deleteTarget.studentCount ?? 0} student
          {(deleteTarget.studentCount ?? 0) === 1 ? "" : "s"}, scores, photos, and class settings
          on this device.
        </p>
      </div>

      <div className="border-border bg-subtle flex items-center justify-between gap-3 rounded-xl border p-3.5">
        <div className="min-w-0">
          <p className="text-main text-xs font-bold" data-record="true">
            Recommended: Keep a copy
          </p>
          <p className="text-muted text-[11px]">
            {backupDownloaded ? "Backup saved ✓" : "Download an encrypted .repota file first."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleDownloadBackupBeforeDelete()}
          disabled={isDownloadingBackup}
          className="border-border-strong bg-surface text-main hover:bg-background inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold shadow-2xs"
          data-record="true"
        >
          {backupDownloaded ? (
            <Check className="h-3.5 w-3.5 text-emerald-600" />
          ) : (
            <Download className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
          )}
          <span>{isDownloadingBackup ? "Saving..." : "Download backup first"}</span>
        </button>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          disabled={isSubmitting}
          className="border-border-strong bg-surface text-secondary hover:bg-subtle rounded-lg border px-4 py-2 text-sm font-semibold"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void onConfirmDelete()}
          disabled={isSubmitting}
          className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
          data-record="true"
        >
          {isSubmitting ? "Deleting..." : "Delete Class"}
        </button>
      </div>
    </div>
  );
}
