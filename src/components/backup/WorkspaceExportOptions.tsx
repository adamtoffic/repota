import { AlertTriangle, FolderArchive, Image } from "lucide-react";

export type BackupExportScope = "class" | "workspace";

interface WorkspaceExportOptionsProps {
  exportScope: BackupExportScope;
  onSelectScope: (scope: BackupExportScope) => void;
  activeClassName: string;
  activeClassStudentCount: number;
  classCount: number;
  totalStudentsEstimate: number;
  levelGroupsCount: number;
  hasSnapshots: boolean;
  includeStudentPhotos: boolean;
  onToggleIncludePhotos: (include: boolean) => void;
  isEstimatingMedia: boolean;
  estimatedStudentPhotosBytes: number | null;
  estimatedTotalMediaBytes: number | null;
  isOverRamThreshold: boolean;
  disabled?: boolean;
}

function formatMegabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

export function WorkspaceExportOptions({
  exportScope,
  onSelectScope,
  activeClassName,
  activeClassStudentCount,
  classCount,
  totalStudentsEstimate,
  levelGroupsCount,
  hasSnapshots,
  includeStudentPhotos,
  onToggleIncludePhotos,
  isEstimatingMedia,
  estimatedStudentPhotosBytes,
  estimatedTotalMediaBytes,
  isOverRamThreshold,
  disabled = false,
}: WorkspaceExportOptionsProps) {
  const mediaLabel = isEstimatingMedia
    ? "Include student photos (calculating...)"
    : estimatedStudentPhotosBytes !== null
      ? `Include student photos (est. ${formatMegabytes(estimatedStudentPhotosBytes)} MB)`
      : "Include student photos";
  const totalMediaLabel =
    estimatedTotalMediaBytes !== null ? `${formatMegabytes(estimatedTotalMediaBytes)} MB` : "15+ MB";

  return (
    <div className="mb-4 space-y-3">
      <div role="radiogroup" aria-label="Backup scope" className="grid gap-2.5 sm:grid-cols-2">
        <label
          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
            exportScope === "class"
              ? "border-primary bg-primary/5 dark:bg-primary/15"
              : "border-border hover:bg-subtle"
          } ${disabled ? "pointer-events-none opacity-60" : ""}`}
        >
          <input
            type="radio"
            name="backup-export-scope"
            checked={exportScope === "class"}
            onChange={() => onSelectScope("class")}
            disabled={disabled}
            className="accent-primary mt-0.5 h-4 w-4 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-main text-xs font-bold" data-record="true">
              Current Class (.repota)
            </p>
            <p className="text-muted mt-0.5 truncate text-[11px]">
              {activeClassName} &middot; {activeClassStudentCount} student
              {activeClassStudentCount === 1 ? "" : "s"}
            </p>
          </div>
        </label>

        <label
          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
            exportScope === "workspace"
              ? "border-primary bg-primary/5 dark:bg-primary/15"
              : "border-border hover:bg-subtle"
          } ${disabled ? "pointer-events-none opacity-60" : ""}`}
        >
          <input
            type="radio"
            name="backup-export-scope"
            checked={exportScope === "workspace"}
            onChange={() => onSelectScope("workspace")}
            disabled={disabled}
            className="accent-primary mt-0.5 h-4 w-4 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <FolderArchive className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
              <p className="text-main text-xs font-bold" data-record="true">
                Entire Workspace (.repota)
              </p>
            </div>
            <p className="text-muted mt-0.5 text-[11px]">
              {classCount} {classCount === 1 ? "class" : "classes"} &middot; ~
              {totalStudentsEstimate} student{totalStudentsEstimate === 1 ? "" : "s"}
              {levelGroupsCount > 0
                ? ` · ${levelGroupsCount} level ${levelGroupsCount === 1 ? "group" : "groups"}`
                : ""}
              {hasSnapshots ? " · Term history" : ""}
            </p>
          </div>
        </label>
      </div>

      {exportScope === "workspace" && (
        <div className="border-border bg-subtle/50 rounded-xl border p-3.5">
          <label
            className={`flex cursor-pointer items-start gap-3 ${
              disabled ? "pointer-events-none opacity-60" : ""
            }`}
          >
            <input
              type="checkbox"
              checked={includeStudentPhotos}
              onChange={(e) => onToggleIncludePhotos(e.target.checked)}
              disabled={disabled}
              className="accent-primary mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <Image className="text-secondary h-3.5 w-3.5 shrink-0" />
                <span className="text-main text-xs font-bold" data-record="true">
                  {mediaLabel}
                </span>
              </div>
              {!includeStudentPhotos && (
                <p className="text-muted mt-1 text-[11px]" data-record="true">
                  Scores, settings, school crests, signatures, and level groups are still backed up.
                </p>
              )}
            </div>
          </label>

          {isOverRamThreshold && (
            <div
              role="alert"
              className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/45 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div data-record="true">
                <p className="font-bold">Large photo archive detected ({totalMediaLabel})</p>
                <p className="mt-0.5 text-[11px]">
                  {includeStudentPhotos ? (
                    <>
                      Including all photos in a full-workspace archive of this size can crash
                      low-RAM mobile browsers during export. Consider using{" "}
                      <strong>Current Class (.repota)</strong> for per-class photo archives.
                    </>
                  ) : (
                    <>
                      Student photos were automatically unchecked to prevent low-RAM browser crashes
                      during export. School crests and signatures stay included. Use{" "}
                      <strong>Current Class (.repota)</strong> for full per-class photo archives.
                    </>
                  )}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
