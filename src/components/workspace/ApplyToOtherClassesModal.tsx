import { useId, useState } from "react";
import { CheckSquare, CopyCheck, X } from "lucide-react";
import type { ApplySettingsScope } from "../../context/SchoolContextDefinition";
import { useOptionalSchoolWorkspace, useSchoolActions } from "../../hooks/useSchoolData";
import { useSettingsForm } from "../../hooks/useSettingsForm";
import { useToast } from "../../hooks/useToast";
import { Modal } from "../ui/Modal";

interface ApplyToOtherClassesCardProps {
  scope: Extract<ApplySettingsScope, "school_details" | "branding">;
}

/**
 * Explicit opt-in picker on `/settings/school` and `/settings/templates` allowing teachers
 * to copy school identity/fees or report branding to selected sibling classes without ever
 * overwriting other classes silently (Locked Decision D6).
 */
export function ApplyToOtherClassesCard({ scope }: ApplyToOtherClassesCardProps) {
  const workspace = useOptionalSchoolWorkspace();
  const { applySettingsToClasses } = useSchoolActions();
  const { flushPendingSave, isPersistenceSuspended } = useSettingsForm();
  const { showToast } = useToast();

  const [isOpen, setIsOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isApplying, setIsApplying] = useState(false);
  const titleId = useId();

  if (!workspace || workspace.workspaceIndex.classes.length <= 1 || !applySettingsToClasses) {
    return null;
  }

  const siblingClasses = workspace.workspaceIndex.classes.filter(
    (cls) => cls.id !== workspace.activeClassId,
  );
  if (siblingClasses.length === 0) return null;

  const isSchoolDetails = scope === "school_details";
  const label = isSchoolDetails
    ? "Apply school details to other classes..."
    : "Apply report style & branding to other classes...";
  const description = isSchoolDetails
    ? "Copies school name, crest, contact details, curriculum type, fee schedule, Head Teacher name/signature, and next-term date. Leaves each class's subjects, SBA tasks, and Class Teacher untouched."
    : "Copies selected report template, custom colors, and position display toggles. Leaves each class's school details, subjects, and students untouched.";

  const openModal = () => {
    setSelectedIds(siblingClasses.map((cls) => cls.id));
    setIsOpen(true);
  };

  const toggleId = (classId: string) => {
    setSelectedIds((prev) =>
      prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId],
    );
  };

  const handleApply = async () => {
    if (selectedIds.length === 0 || isApplying || isPersistenceSuspended) return;
    setIsApplying(true);
    try {
      flushPendingSave();
      const { updatedCount, failedCount } = await applySettingsToClasses(selectedIds, scope);
      if (failedCount === 0) {
        showToast(
          `Applied ${isSchoolDetails ? "school details" : "report branding"} to ${updatedCount} class${updatedCount === 1 ? "" : "es"}.`,
          "success",
        );
        setIsOpen(false);
      } else if (updatedCount > 0) {
        showToast(
          `Updated ${updatedCount} class${updatedCount === 1 ? "" : "es"}, but ${failedCount} could not be saved.`,
          "info",
        );
        setIsOpen(false);
      } else {
        showToast("Could not apply settings to the selected classes.", "error");
      }
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <>
      <div className="border-border bg-subtle/60 flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-main text-sm font-bold" data-record="true">
            {isSchoolDetails ? "Share Across Classes" : "Share Branding Across Classes"}
          </p>
          <p className="text-muted mt-0.5 text-xs">
            Each class keeps its own settings by default. Copy these{" "}
            {isSchoolDetails ? "school & staff details" : "template & color settings"} to other
            classes whenever you want.
          </p>
        </div>
        <button
          type="button"
          disabled={isPersistenceSuspended}
          onClick={openModal}
          className="border-border-strong bg-surface text-main hover:bg-background inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold shadow-2xs transition-colors disabled:opacity-50"
          data-record="true"
        >
          <CopyCheck className="text-primary-text h-4 w-4" />
          <span>{label}</span>
        </button>
      </div>

      <Modal
        isOpen={isOpen}
        onClose={() => !isApplying && setIsOpen(false)}
        ariaLabelledBy={titleId}
        className="max-h-[90dvh] max-w-md overflow-y-auto"
      >
        <div className="p-5 sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 id={titleId} className="text-main text-base font-bold" data-record="true">
              {isSchoolDetails
                ? "Apply School Details to Classes"
                : "Apply Report Style to Classes"}
            </h3>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              disabled={isApplying}
              aria-label="Close modal"
              className="text-muted hover:bg-subtle hover:text-main rounded-lg p-1"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <p className="text-secondary mb-4 text-xs leading-relaxed">{description}</p>

          <div className="mb-2 flex items-center justify-between">
            <span className="text-muted text-xs font-bold uppercase">
              Target Classes ({selectedIds.length}/{siblingClasses.length})
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedIds.length === siblingClasses.length
                    ? []
                    : siblingClasses.map((cls) => cls.id),
                )
              }
              className="text-primary-text text-xs font-bold hover:underline"
            >
              {selectedIds.length === siblingClasses.length ? "Deselect all" : "Select all"}
            </button>
          </div>

          <div className="border-border max-h-56 space-y-1.5 overflow-y-auto rounded-xl border p-2">
            {siblingClasses.map((cls) => {
              const checked = selectedIds.includes(cls.id);
              return (
                <label
                  key={cls.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg p-2.5 transition-colors ${
                    checked ? "bg-primary/5 dark:bg-primary/15" : "hover:bg-subtle"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleId(cls.id)}
                    className="accent-primary h-4 w-4 shrink-0 rounded"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-main truncate text-sm font-semibold">{cls.name}</p>
                    <p className="text-muted truncate text-[11px]">
                      {cls.academicYear} &middot; {cls.term} &middot; {cls.level}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              disabled={isApplying}
              className="border-border-strong bg-surface text-secondary hover:bg-subtle rounded-lg border px-4 py-2 text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={isApplying || selectedIds.length === 0}
              className="bg-primary hover:bg-primary/90 inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
              data-record="true"
            >
              <CheckSquare className="h-4 w-4" />
              <span>
                {isApplying
                  ? "Applying..."
                  : `Apply to ${selectedIds.length} class${selectedIds.length === 1 ? "" : "es"}`}
              </span>
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
