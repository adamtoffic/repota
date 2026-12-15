import { Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  Check,
  ChevronDown,
  Download,
  FolderCog,
  Layers,
  Plus,
  Printer,
} from "lucide-react";
import type { SchoolWorkspaceType } from "../../context/SchoolContextDefinition";
import { useLevelGroupActions } from "../../hooks/useLevelGroupActions";
import {
  useOptionalSchoolWorkspace,
  useSchoolActions,
  useSchoolSettings,
  useSchoolStudents,
} from "../../hooks/useSchoolData";
import { lazyWithRetry } from "../../utils/lazyWithRetry";
import { ConfirmModal } from "../ConfirmModal";
import { LevelGroupModal } from "./LevelGroupModal";
import { ManageClassesModal } from "./ManageClassesModal";

const TermRolloverModal = lazyWithRetry(() =>
  import("../TermRolloverModal").then((module) => ({
    default: module.TermRolloverModal,
  })),
);

interface ClassSwitcherProps {
  variant: "sidebar" | "mobile-header";
}

function LegacySidebarClassBadge() {
  const settings = useSchoolSettings();
  if (!settings.className) return null;
  return (
    <div className="mt-3 inline-flex max-w-full items-center rounded-full border border-amber-300/70 bg-amber-50/90 px-2.5 py-0.5 text-xs font-semibold text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300">
      <span className="truncate">{settings.className}</span>
    </div>
  );
}

/**
 * Dropdown class switcher rendered in the desktop sidebar and mobile PageHeader.
 * Displays each class's `academicYear · term` sublabel (Locked Decision D19) and never
 * attaches `data-record="true"` to dynamic class or school names.
 */
export function ClassSwitcher({ variant }: ClassSwitcherProps) {
  const workspace = useOptionalSchoolWorkspace();

  if (!workspace) {
    return variant === "sidebar" ? <LegacySidebarClassBadge /> : null;
  }

  return <ClassSwitcherInner variant={variant} workspace={workspace} />;
}

function ClassSwitcherInner({
  variant,
  workspace,
}: ClassSwitcherProps & { workspace: SchoolWorkspaceType }) {
  const settings = useSchoolSettings();
  const students = useSchoolStudents();
  const { switchClass } = useSchoolActions();

  const [isOpen, setIsOpen] = useState(false);
  const [manageModalState, setManageModalState] = useState<{
    open: boolean;
    view: "list" | "create";
  }>({ open: false, view: "list" });
  const [showLevelGroupModal, setShowLevelGroupModal] = useState(false);
  const [showTermRolloverModal, setShowTermRolloverModal] = useState(false);

  const {
    activeLevelGroup,
    hasActionableLevelGroup,
    isRunningCombinedAction,
    pendingWarningConfirm,
    exportLevelGroupCsv,
    printLevelGroupBroadsheet,
    confirmPendingWarningAction,
    dismissPendingWarningAction,
  } = useLevelGroupActions();

  const containerRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const { workspaceIndex, activeClassId, activeClassMeta, isSwitchingClass } = workspace;
  const classes = workspaceIndex.classes;
  const classToGroupName = useMemo(() => {
    const map = new Map<string, string>();
    for (const group of workspaceIndex.levelGroups) {
      for (const classId of group.classIds) {
        map.set(classId, group.name);
      }
    }
    return map;
  }, [workspaceIndex.levelGroups]);
  const activeDisplayName =
    settings.className?.trim() || activeClassMeta?.name || "Default Class";
  const activeSublabel = `${settings.academicYear || activeClassMeta.academicYear} · ${settings.term || activeClassMeta.term}`;

  const handleSelectClass = async (targetId: string) => {
    setIsOpen(false);
    if (targetId === activeClassId) return;
    await switchClass?.(targetId);
  };

  const switcherContent = (
    <div
      ref={containerRef}
      className={variant === "sidebar" ? "relative mt-3" : "relative"}
    >
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        disabled={isSwitchingClass}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-label={`Switch class, current class ${activeDisplayName}`}
        className={
          variant === "sidebar"
            ? "flex w-full items-center justify-between gap-2 rounded-xl border border-amber-300/70 bg-amber-50/90 px-2.5 py-1.5 text-left transition-colors hover:bg-amber-100/80 dark:border-amber-500/30 dark:bg-amber-500/15 dark:hover:bg-amber-500/25"
            : "border-border bg-subtle/80 hover:bg-subtle flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left transition-colors"
        }
      >
        <div className="min-w-0 flex-1">
          <span
            className={`block truncate font-semibold ${
              variant === "sidebar"
                ? "text-xs text-amber-950 dark:text-amber-200"
                : "text-main text-xs leading-tight"
            }`}
          >
            {activeDisplayName}
          </span>
          <span
            className={`block truncate ${
              variant === "sidebar"
                ? "text-[10px] text-amber-800/80 dark:text-amber-300/80"
                : "text-muted text-[10px] leading-tight"
            }`}
          >
            {activeSublabel}
          </span>
        </div>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${
            isOpen ? "rotate-180" : ""
          } ${variant === "sidebar" ? "text-amber-800 dark:text-amber-300" : "text-muted"}`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          data-testid="class-switcher-menu"
          className="border-border bg-elevated absolute right-0 left-0 z-50 mt-1.5 overflow-hidden rounded-xl border shadow-xl"
        >
          <div
            id={listboxId}
            role="listbox"
            aria-label="Workspace classes"
            className="max-h-60 overflow-y-auto p-1"
          >
            {classes.map((cls) => {
              const isSelected = cls.id === activeClassId;
              const displayName = isSelected ? activeDisplayName : cls.name;
              const sublabel = isSelected
                ? activeSublabel
                : `${cls.academicYear} · ${cls.term}`;
              const count = isSelected ? students.length : (cls.studentCount ?? 0);
              const groupName = classToGroupName.get(cls.id);

              return (
                <button
                  key={cls.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => void handleSelectClass(cls.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    isSelected
                      ? "bg-primary/10 text-primary-text dark:bg-primary/20"
                      : "text-main hover:bg-subtle"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-bold">{displayName}</span>
                      {groupName && (
                        <span className="rounded bg-blue-100 px-1 py-0.5 text-[9px] font-bold text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                          {groupName}
                        </span>
                      )}
                      {cls.isDemo && (
                        <span className="rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          Demo
                        </span>
                      )}
                    </div>
                    <span className="text-muted block truncate text-[10px]">
                      {sublabel} &middot; {count}
                    </span>
                  </div>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          {hasActionableLevelGroup && activeLevelGroup && (
            <div className="border-border bg-subtle/30 space-y-0.5 border-t p-1">
              <p className="text-muted truncate px-2.5 pt-1 pb-0.5 text-[10px] font-bold tracking-wider uppercase">
                Level: {activeLevelGroup.name}
              </p>
              <button
                type="button"
                disabled={isRunningCombinedAction}
                onClick={() => {
                  setIsOpen(false);
                  void exportLevelGroupCsv(activeLevelGroup, "summary");
                }}
                className="text-secondary hover:bg-subtle hover:text-main flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                data-record="true"
              >
                <Download className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                <span>Export Combined CSV</span>
              </button>
              <button
                type="button"
                disabled={isRunningCombinedAction}
                onClick={() => {
                  setIsOpen(false);
                  void printLevelGroupBroadsheet(activeLevelGroup, { returnTo: "/" });
                }}
                className="text-secondary hover:bg-subtle hover:text-main flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                data-record="true"
              >
                <Printer className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>Print Combined Broadsheet</span>
              </button>
            </div>
          )}

          <div className="border-border bg-subtle/50 space-y-0.5 border-t p-1">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setManageModalState({ open: true, view: "create" });
              }}
              className="text-primary-text hover:bg-subtle flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-bold"
              data-record="true"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>New Class</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setManageModalState({ open: true, view: "list" });
              }}
              className="text-secondary hover:bg-subtle hover:text-main flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
              data-record="true"
            >
              <FolderCog className="h-3.5 w-3.5 shrink-0" />
              <span>Manage Classes</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setShowLevelGroupModal(true);
              }}
              className="text-secondary hover:bg-subtle hover:text-main flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
              data-record="true"
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span>Level Groups</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setShowTermRolloverModal(true);
              }}
              className="text-secondary hover:bg-subtle hover:text-main flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
              data-record="true"
            >
              <CalendarClock className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span>End-of-Term Rollover</span>
            </button>
          </div>
        </div>
      )}

      <ManageClassesModal
        isOpen={manageModalState.open}
        initialView={manageModalState.view}
        onClose={() => setManageModalState((prev) => ({ ...prev, open: false }))}
      />

      <LevelGroupModal
        isOpen={showLevelGroupModal}
        onClose={() => setShowLevelGroupModal(false)}
      />

      {showTermRolloverModal && (
        <Suspense fallback={null}>
          <TermRolloverModal
            isOpen={showTermRolloverModal}
            onClose={() => setShowTermRolloverModal(false)}
          />
        </Suspense>
      )}

      <ConfirmModal
        isOpen={Boolean(pendingWarningConfirm)}
        title={`Combine ${pendingWarningConfirm?.group.name ?? "Level Group"} with Differences?`}
        message={
          pendingWarningConfirm
            ? pendingWarningConfirm.warnings
                .map((w) =>
                  w.affectedStreams.length > 0
                    ? `${w.message} (${w.affectedStreams.join(", ")})`
                    : w.message,
                )
                .join(" ")
            : ""
        }
        confirmText="Proceed Anyway"
        onConfirm={confirmPendingWarningAction}
        onClose={dismissPendingWarningAction}
      />
    </div>
  );

  if (variant === "mobile-header") {
    return (
      <div className="border-border/60 bg-surface/60 border-t px-4 py-1.5 md:hidden">
        {switcherContent}
      </div>
    );
  }

  return switcherContent;
}
