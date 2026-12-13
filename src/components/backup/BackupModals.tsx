import { useId, useRef } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Eye, EyeOff, FolderArchive, FolderInput, Lock, X } from "lucide-react";
import { useDialogA11y } from "../../hooks/useDialogA11y";
import type { ClassWorkspaceMeta } from "../../types";
import type { SingleClassImportMode } from "../../utils/workspaceImportMatcher";
import { ConfirmModal } from "../ConfirmModal";
import { Input } from "../ui";
import { Modal } from "../ui/Modal";

export interface WorkspaceImportModalOptions {
  matchedClass: ClassWorkspaceMeta | null;
  matchReason: "source_id" | "class_identity" | null;
  activeClassName: string;
  selectedMode: SingleClassImportMode;
  onSelectMode: (mode: SingleClassImportMode) => void;
  incomingClassName: string;
  incomingLevel: string;
  incomingAcademicYear: string;
  incomingTerm: string;
}

export interface WorkspaceRestoreModalSummary {
  schoolName: string;
  classCount: number;
  classNames: string[];
  totalStudents: number;
  levelGroupsCount: number;
  includeStudentPhotos: boolean;
  warningCount: number;
  currentClassCount: number;
  hasSnapshots: boolean;
}

interface BackupModalsProps {
  showReloadOverlay: boolean;
  showImportModal: boolean;
  importStats: {
    count: number;
    school: string;
    currentCount: number;
    warningCount: number;
  };
  workspaceImport?: WorkspaceImportModalOptions | null;
  workspaceRestore?: WorkspaceRestoreModalSummary | null;
  isEmptyWorkspaceExport?: boolean;
  isImporting: boolean;
  onCloseImportModal: () => void;
  onConfirmImport: () => void;
  showEmptyExportConfirm: boolean;
  onCloseEmptyExportConfirm: () => void;
  onConfirmEmptyExport: () => void;
  showExportPasswordModal: boolean;
  password: string;
  confirmPassword: string;
  passwordHint: string;
  showPassword: boolean;
  isExportPasswordMismatch: boolean;
  onPasswordChange: (value: string) => void;
  onConfirmPasswordChange: (value: string) => void;
  onPasswordHintChange: (value: string) => void;
  onToggleShowPassword: () => void;
  onCloseExportPasswordModal: () => void;
  onConfirmExportWithPassword: () => void;
  showImportPasswordModal: boolean;
  encryptionHint: string;
  importPassword: string;
  showImportPassword: boolean;
  isDecrypting: boolean;
  onImportPasswordChange: (value: string) => void;
  onToggleShowImportPassword: () => void;
  onCancelImportPasswordModal: () => void;
  onDecryptAndImport: () => void;
}

export function BackupModals({
  showReloadOverlay,
  showImportModal,
  importStats,
  workspaceImport,
  workspaceRestore,
  isEmptyWorkspaceExport = false,
  isImporting,
  onCloseImportModal,
  onConfirmImport,
  showEmptyExportConfirm,
  onCloseEmptyExportConfirm,
  onConfirmEmptyExport,
  showExportPasswordModal,
  password,
  confirmPassword,
  passwordHint,
  showPassword,
  isExportPasswordMismatch,
  onPasswordChange,
  onConfirmPasswordChange,
  onPasswordHintChange,
  onToggleShowPassword,
  onCloseExportPasswordModal,
  onConfirmExportWithPassword,
  showImportPasswordModal,
  encryptionHint,
  importPassword,
  showImportPassword,
  isDecrypting,
  onImportPasswordChange,
  onToggleShowImportPassword,
  onCancelImportPasswordModal,
  onDecryptAndImport,
}: BackupModalsProps) {
  const modalIdPrefix = useId();
  const reloadDialogRef = useRef<HTMLDivElement>(null);
  const reloadTitleId = `${modalIdPrefix}-reload-title`;
  const exportTitleId = `${modalIdPrefix}-export-title`;
  const importTitleId = `${modalIdPrefix}-import-title`;
  const exportPasswordId = `${modalIdPrefix}-export-password`;
  const importPasswordId = `${modalIdPrefix}-import-password`;

  useDialogA11y({
    isOpen: showReloadOverlay,
    onClose: () => {},
    dialogRef: reloadDialogRef,
    closeOnEscape: false,
  });

  const reloadOverlayContent = showReloadOverlay ? (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-6">
      <div
        ref={reloadDialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={reloadTitleId}
        className="border-border bg-elevated rounded-xl border p-6 text-center shadow-2xl focus:outline-none"
      >
        <h2 id={reloadTitleId} className="text-main text-lg font-bold">
          Backup loaded. Reloading...
        </h2>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="bg-primary hover:bg-primary/90 mt-4 rounded-lg px-4 py-2 font-bold text-white"
        >
          Reload now
        </button>
      </div>
    </div>
  ) : null;

  return (
    <>
      {reloadOverlayContent &&
        (typeof document !== "undefined"
          ? createPortal(reloadOverlayContent, document.body)
          : reloadOverlayContent)}

      {workspaceRestore ? (
        <Modal
          isOpen={showImportModal}
          onClose={onCloseImportModal}
          closeOnBackdrop={!isImporting}
          closeOnEscape={!isImporting}
          ariaLabelledBy={importTitleId}
          className="max-h-[90dvh] max-w-md overflow-y-auto"
        >
          <div className="p-5 sm:p-6">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="rounded-lg bg-red-100 p-2 dark:bg-red-950/60">
                  <FolderArchive className="h-5 w-5 text-red-600 dark:text-red-400" />
                </div>
                <h3 id={importTitleId} className="text-main text-lg font-bold" data-record="true">
                  Restore Entire Workspace?
                </h3>
              </div>
              <button
                type="button"
                onClick={onCloseImportModal}
                disabled={isImporting}
                aria-label="Close modal"
                className="text-muted hover:bg-subtle hover:text-main rounded-lg p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="border-border bg-subtle/60 mb-4 space-y-1.5 rounded-xl border p-3.5 text-xs">
              <p className="text-main font-bold">{workspaceRestore.schoolName}</p>
              <p className="text-muted">
                {workspaceRestore.classCount}{" "}
                {workspaceRestore.classCount === 1 ? "class" : "classes"} &middot;{" "}
                {workspaceRestore.totalStudents} student
                {workspaceRestore.totalStudents === 1 ? "" : "s"}
                {workspaceRestore.levelGroupsCount > 0
                  ? ` · ${workspaceRestore.levelGroupsCount} level ${
                      workspaceRestore.levelGroupsCount === 1 ? "group" : "groups"
                    }`
                  : ""}
                {workspaceRestore.hasSnapshots ? " · Includes term history" : ""}
              </p>
              {workspaceRestore.classNames.length > 0 && (
                <p className="text-secondary text-[11px]">
                  Classes:{" "}
                  {workspaceRestore.classNames.slice(0, 5).join(", ")}
                  {workspaceRestore.classNames.length > 5
                    ? ` +${workspaceRestore.classNames.length - 5} more`
                    : ""}
                </p>
              )}
              {!workspaceRestore.includeStudentPhotos && (
                <p
                  className="text-[11px] font-medium text-amber-700 dark:text-amber-300"
                  data-record="true"
                >
                  Student photos were excluded from this workspace backup; rosters, scores,
                  settings, and school branding will still be restored.
                </p>
              )}
              {workspaceRestore.warningCount > 0 && (
                <p className="font-semibold text-amber-700 dark:text-amber-300" data-record="true">
                  {workspaceRestore.warningCount} value
                  {workspaceRestore.warningCount === 1 ? "" : "s"} look unusual and will be
                  imported as-is.
                </p>
              )}
            </div>

            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-800/70 dark:bg-red-950/45 dark:text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <div data-record="true">
                <p className="font-bold">Replaces all classes &amp; Term History on this device</p>
                <p className="mt-0.5 text-[11px]">
                  All {workspaceRestore.currentClassCount} current{" "}
                  {workspaceRestore.currentClassCount === 1 ? "class" : "classes"} and saved Term
                  History snapshots will be replaced atomically with this workspace backup. Your PIN
                  lock and theme preferences stay intact.
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onCloseImportModal}
                disabled={isImporting}
                className="border-border-strong bg-surface text-secondary hover:bg-subtle rounded-lg border px-4 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onConfirmImport}
                disabled={isImporting}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {isImporting ? "Restoring Workspace..." : "Replace Entire Workspace"}
              </button>
            </div>
          </div>
        </Modal>
      ) : workspaceImport ? (
        <Modal
          isOpen={showImportModal}
          onClose={onCloseImportModal}
          closeOnBackdrop={!isImporting}
          closeOnEscape={!isImporting}
          ariaLabelledBy={importTitleId}
          className="max-h-[90dvh] max-w-md overflow-y-auto"
        >
          <div className="p-5 sm:p-6">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="rounded-lg bg-blue-100 p-2 dark:bg-blue-950/60">
                  <FolderInput className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                </div>
                <h3 id={importTitleId} className="text-main text-lg font-bold" data-record="true">
                  Import Class Backup
                </h3>
              </div>
              <button
                type="button"
                onClick={onCloseImportModal}
                disabled={isImporting}
                aria-label="Close modal"
                className="text-muted hover:bg-subtle hover:text-main rounded-lg p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="border-border bg-subtle/60 mb-4 rounded-xl border p-3 text-xs">
              <p className="text-main font-bold">
                {importStats.school} &mdash; {workspaceImport.incomingClassName || "Class"}
              </p>
              <p className="text-muted mt-0.5">
                {workspaceImport.incomingLevel} &middot; {workspaceImport.incomingAcademicYear}{" "}
                &middot; {workspaceImport.incomingTerm} &middot; {importStats.count} student
                {importStats.count === 1 ? "" : "s"}
              </p>
              {importStats.warningCount > 0 && (
                <p className="mt-1.5 font-semibold text-amber-700 dark:text-amber-300">
                  {importStats.warningCount} value{importStats.warningCount === 1 ? "" : "s"} look
                  unusual and will be imported as-is.
                </p>
              )}
            </div>

            <div role="radiogroup" aria-label="Import destination" className="space-y-2">
              {workspaceImport.matchedClass && (
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                    workspaceImport.selectedMode === "update_existing"
                      ? "border-primary bg-primary/5 dark:bg-primary/15"
                      : "border-border hover:bg-subtle"
                  }`}
                >
                  <input
                    type="radio"
                    name="workspace-import-mode"
                    checked={workspaceImport.selectedMode === "update_existing"}
                    onChange={() => workspaceImport.onSelectMode("update_existing")}
                    className="accent-primary mt-0.5 h-4 w-4 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-main text-xs font-bold">
                      Update existing class: {workspaceImport.matchedClass.name} (keeps LevelGroup
                      links)
                    </p>
                    <p className="text-muted mt-0.5 text-[11px]">
                      {workspaceImport.matchReason === "source_id"
                        ? "Matched by class backup ID. Replaces this class's roster and settings cleanly."
                        : "Matched by class name, level, term, and year. Preserves LevelGroup memberships."}
                    </p>
                  </div>
                </label>
              )}

              <label
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                  workspaceImport.selectedMode === "new_class"
                    ? "border-primary bg-primary/5 dark:bg-primary/15"
                    : "border-border hover:bg-subtle"
                }`}
              >
                <input
                  type="radio"
                  name="workspace-import-mode"
                  checked={workspaceImport.selectedMode === "new_class"}
                  onChange={() => workspaceImport.onSelectMode("new_class")}
                  className="accent-primary mt-0.5 h-4 w-4 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-main text-xs font-bold" data-record="true">
                    Import as a new class
                  </p>
                  <p className="text-muted mt-0.5 text-[11px]">
                    Adds this class alongside your existing classes without overwriting any current
                    data.
                  </p>
                </div>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                  workspaceImport.selectedMode === "replace_current"
                    ? "border-red-500 bg-red-50/70 dark:bg-red-950/30"
                    : "border-border hover:bg-subtle"
                }`}
              >
                <input
                  type="radio"
                  name="workspace-import-mode"
                  checked={workspaceImport.selectedMode === "replace_current"}
                  onChange={() => workspaceImport.onSelectMode("replace_current")}
                  className="accent-primary mt-0.5 h-4 w-4 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-main text-xs font-bold">
                    Replace current class ({workspaceImport.activeClassName})
                  </p>
                  <p className="text-muted mt-0.5 text-[11px]">
                    Overwrites {importStats.currentCount} current student
                    {importStats.currentCount === 1 ? "" : "s"} in the active class.
                  </p>
                </div>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                  workspaceImport.selectedMode === "save_to_history"
                    ? "border-primary bg-primary/5 dark:bg-primary/15"
                    : "border-border hover:bg-subtle"
                }`}
              >
                <input
                  type="radio"
                  name="workspace-import-mode"
                  checked={workspaceImport.selectedMode === "save_to_history"}
                  onChange={() => workspaceImport.onSelectMode("save_to_history")}
                  className="accent-primary mt-0.5 h-4 w-4 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-main text-xs font-bold" data-record="true">
                    Save to Term History
                  </p>
                  <p className="text-muted mt-0.5 text-[11px]">
                    Archive this past-term backup as a photo-free snapshot without altering your
                    active classes.
                  </p>
                </div>
              </label>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onCloseImportModal}
                disabled={isImporting}
                className="border-border-strong bg-surface text-secondary hover:bg-subtle rounded-lg border px-4 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onConfirmImport}
                disabled={isImporting}
                className={`rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-50 ${
                  workspaceImport.selectedMode === "replace_current"
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-primary hover:bg-primary/90"
                }`}
              >
                {isImporting
                  ? workspaceImport.selectedMode === "save_to_history"
                    ? "Saving..."
                    : "Importing..."
                  : workspaceImport.selectedMode === "update_existing"
                    ? "Update Class"
                    : workspaceImport.selectedMode === "new_class"
                      ? "Import as New Class"
                      : workspaceImport.selectedMode === "save_to_history"
                        ? "Save to Term History"
                        : "Replace Current Class"}
              </button>
            </div>
          </div>
        </Modal>
      ) : (
        <ConfirmModal
          isOpen={showImportModal}
          title="Load New Class Data?"
          message={`You are about to load "${importStats.school}" (${importStats.count} students). This will replace ${importStats.currentCount} current students on this device.${importStats.warningCount > 0 ? ` ${importStats.warningCount} values look unusual and will be imported as-is.` : ""}`}
          confirmText={isImporting ? "Loading..." : "Yes, Load File"}
          cancelText="Cancel"
          isDangerous={true}
          onClose={onCloseImportModal}
          onConfirm={onConfirmImport}
        />
      )}

      <ConfirmModal
        isOpen={showEmptyExportConfirm}
        title={isEmptyWorkspaceExport ? "Save Empty Workspace File?" : "Save Empty Class File?"}
        message={
          isEmptyWorkspaceExport
            ? "No students found across your classes. This workspace backup will contain no students."
            : "No students found. This backup will contain no students."
        }
        confirmText="Yes, Save File"
        cancelText="Cancel"
        isDangerous={false}
        onClose={onCloseEmptyExportConfirm}
        onConfirm={onConfirmEmptyExport}
      />

      {/* Export Password Modal */}
      <Modal
        isOpen={showExportPasswordModal}
        onClose={onCloseExportPasswordModal}
        closeOnBackdrop={false}
        ariaLabelledBy={exportTitleId}
        className="max-h-[90dvh] max-w-md overflow-y-auto"
      >
        <div className="p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-amber-100 p-2 dark:bg-amber-950/60">
                <Lock className="h-6 w-6 text-amber-600 dark:text-amber-400" />
              </div>
              <h3 id={exportTitleId} className="text-main text-lg font-bold">
                Set Password
              </h3>
            </div>
            <button
              type="button"
              onClick={onCloseExportPasswordModal}
              aria-label="Close modal"
              className="text-muted hover:bg-subtle hover:text-main rounded-lg p-1"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <p className="text-secondary mb-4 text-sm">
            Create a password to encrypt this file. You&apos;ll need this password to open the file
            later.
          </p>

          <div className="space-y-3">
            <div>
              <label
                htmlFor={exportPasswordId}
                className="text-secondary mb-1 block text-sm font-medium"
              >
                Password (min 4 characters)
              </label>
              <div className="relative">
                <Input
                  id={exportPasswordId}
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => onPasswordChange(e.target.value)}
                  className="pr-10 text-sm"
                  placeholder="Enter password"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={onToggleShowPassword}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="text-muted hover:text-main absolute top-1/2 right-1 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Input
              label="Confirm Password"
              type={showPassword ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => onConfirmPasswordChange(e.target.value)}
              error={isExportPasswordMismatch ? "Passwords do not match" : undefined}
              className="text-sm"
              placeholder="Re-enter password"
            />

            <div>
              <Input
                label="Password Hint (optional)"
                type="text"
                value={passwordHint}
                onChange={(e) => onPasswordHintChange(e.target.value)}
                className="text-sm"
                placeholder="e.g., 'My birth year'"
              />
              <p className="text-muted mt-1 text-xs">
                This hint will be shown when someone tries to open the file
              </p>
            </div>
          </div>

          <div className="mt-6 flex gap-3">
            <button
              type="button"
              onClick={onCloseExportPasswordModal}
              className="border-border-strong text-secondary hover:bg-subtle flex-1 rounded-lg border px-4 py-2.5 font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirmExportWithPassword}
              disabled={!password || password.length < 4 || password !== confirmPassword}
              className="flex-1 rounded-lg bg-amber-700 px-4 py-2.5 font-bold text-white hover:bg-amber-800 disabled:opacity-50"
            >
              Encrypt &amp; Save
            </button>
          </div>
        </div>
      </Modal>

      {/* Import Password Modal */}
      <Modal
        isOpen={showImportPasswordModal}
        onClose={onCancelImportPasswordModal}
        closeOnBackdrop={false}
        ariaLabelledBy={importTitleId}
        className="max-h-[90dvh] max-w-md overflow-y-auto"
      >
        <div className="p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-blue-100 p-2 dark:bg-blue-950/60">
                <Lock className="h-6 w-6 text-blue-600 dark:text-blue-400" />
              </div>
              <h3 id={importTitleId} className="text-main text-lg font-bold">
                Password Required
              </h3>
            </div>
            <button
              type="button"
              onClick={onCancelImportPasswordModal}
              aria-label="Close modal"
              className="text-muted hover:bg-subtle hover:text-main rounded-lg p-1"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <p className="text-secondary mb-4 text-sm">
            This file is password-protected. Enter the password to decrypt and load the data.
          </p>

          {encryptionHint && (
            <div className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:border dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
              <strong>💡 Hint:</strong> {encryptionHint}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label
                htmlFor={importPasswordId}
                className="text-secondary mb-1 block text-sm font-medium"
              >
                Password
              </label>
              <div className="relative">
                <Input
                  id={importPasswordId}
                  type={showImportPassword ? "text" : "password"}
                  value={importPassword}
                  onChange={(e) => onImportPasswordChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && importPassword) {
                      onDecryptAndImport();
                    }
                  }}
                  className="pr-10 text-sm"
                  placeholder="Enter password"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={onToggleShowImportPassword}
                  aria-label={showImportPassword ? "Hide password" : "Show password"}
                  className="text-muted hover:text-main absolute top-1/2 right-1 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md"
                >
                  {showImportPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="mt-6 flex gap-3">
            <button
              type="button"
              onClick={onCancelImportPasswordModal}
              className="border-border-strong text-secondary hover:bg-subtle flex-1 rounded-lg border px-4 py-2.5 font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onDecryptAndImport}
              disabled={!importPassword || isDecrypting}
              className="bg-primary hover:bg-primary/90 flex-1 rounded-lg px-4 py-2.5 font-bold text-white disabled:opacity-50"
            >
              {isDecrypting ? "Decrypting..." : "Unlock File"}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
