import { useCallback, useState } from "react";
import * as TanStackRouter from "@tanstack/react-router";
import {
  useOptionalSchoolWorkspace,
  useSchoolSettings,
  useSchoolStudents,
} from "../hooks/useSchoolData";
import { useToast } from "../hooks/useToast";
import type { LevelGroup } from "../types";
import { captureEvent } from "../utils/analytics";
import { setPendingCombinedBroadsheet } from "../utils/broadsheetSession";
import { exportCombinedLevelCSV, type CombinedCsvMode } from "../utils/export";
import { findLevelGroupForClass, loadWorkspaceStreamsReadOnly } from "../utils/levelGroupData";
import {
  combineClassDatasets,
  type CombinedLevelResult,
  type CombinedRankCriterion,
  type CombineIssue,
  type CombineStreamInput,
} from "../utils/levelRanking";

type CombinedReturnRoute = "/" | "/analytics" | "/combine";

export interface PendingCombinedWarningAction {
  kind: "csv" | "broadsheet";
  group: LevelGroup;
  warnings: CombineIssue[];
  streams: CombineStreamInput[];
  mode: CombinedCsvMode;
  returnTo: CombinedReturnRoute;
  rankBy?: CombinedRankCriterion;
}

function sanitizeFilenamePart(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

type BroadsheetNavigateFn = (opts: {
  to: "/print-broadsheet";
  search: { source: "combined" };
}) => unknown;

const NOOP_NAVIGATE: BroadsheetNavigateFn = () => undefined;

const useOptionalBroadsheetNavigate: () => BroadsheetNavigateFn = (() => {
  if (
    Object.prototype.hasOwnProperty.call(TanStackRouter, "useRouter") &&
    typeof TanStackRouter.useRouter === "function"
  ) {
    return function useSafeRouterNavigate(): BroadsheetNavigateFn {
      const router = TanStackRouter.useRouter({ warn: false }) as unknown as
        | { navigate?: BroadsheetNavigateFn }
        | undefined;
      return useCallback(
        (opts) => (typeof router?.navigate === "function" ? router.navigate(opts) : undefined),
        [router],
      );
    };
  }
  if (
    Object.prototype.hasOwnProperty.call(TanStackRouter, "useNavigate") &&
    typeof TanStackRouter.useNavigate === "function"
  ) {
    return function useSafeNavigate(): BroadsheetNavigateFn {
      const navigate = TanStackRouter.useNavigate();
      return useCallback((opts) => navigate(opts), [navigate]);
    };
  }
  return function useNoopNavigate(): BroadsheetNavigateFn {
    return NOOP_NAVIGATE;
  };
})();

/**
 * Provides one-click Combined CSV and Combined Landscape Broadsheet actions for the active
 * class's `LevelGroup`, loading sibling streams read-only without hydrating `media-blobs`,
 * auto-excluding `demo-` students when mixed with real data, and surfacing Section 3 warnings.
 */
export function useLevelGroupActions() {
  const workspace = useOptionalSchoolWorkspace();
  const activeStudents = useSchoolStudents();
  const activeSettings = useSchoolSettings();
  const navigate = useOptionalBroadsheetNavigate();
  const { showToast } = useToast();

  const [isRunningCombinedAction, setIsRunningCombinedAction] = useState(false);
  const [pendingWarningConfirm, setPendingWarningConfirm] =
    useState<PendingCombinedWarningAction | null>(null);

  const activeLevelGroup = findLevelGroupForClass(
    workspace?.workspaceIndex,
    workspace?.activeClassId,
  );
  const hasActionableLevelGroup = Boolean(
    activeLevelGroup && activeLevelGroup.classIds.length >= 2,
  );

  const executeCombinedResult = useCallback(
    (
      kind: "csv" | "broadsheet",
      group: LevelGroup,
      streams: CombineStreamInput[],
      result: CombinedLevelResult,
      options: { mode: CombinedCsvMode; returnTo: CombinedReturnRoute },
    ) => {
      if (result.rankedStudents.length === 0) {
        showToast("No students found across the grouped classes.", "info");
        return;
      }

      if (kind === "csv") {
        const date = new Date().toISOString().split("T")[0];
        const safeLabel =
          sanitizeFilenamePart(group.name.trim() || result.suggestedGroupLabel) ||
          "Combined_Level";
        const fileName =
          options.mode === "detailed"
            ? `${safeLabel}_Detailed_Broadsheet_${date}`
            : `${safeLabel}_Combined_Broadsheet_${date}`;

        exportCombinedLevelCSV(result.rankedStudents, {
          mode: options.mode,
          fileName,
          subjectNames: result.subjectColumns,
          examType: result.examType ?? "TERMLY",
          level: result.schoolLevel ?? activeSettings.level,
        });

        captureEvent("Class_Tool_Used", {
          tool:
            options.mode === "detailed"
              ? "combined_detailed_broadsheet_csv_export"
              : "combined_broadsheet_csv_export",
          students_count: result.rankedStudents.length,
          streams_count: result.includedStreamCount,
          school_level: result.schoolLevel || "unknown",
        });

        const demoNote =
          result.autoExcludedDemoCount > 0
            ? ` (${result.autoExcludedDemoCount} demo excluded)`
            : "";
        showToast(
          `Exported ${group.name} combined CSV (${result.rankedStudents.length} students)${demoNote}`,
          "success",
        );
        return;
      }

      const activeStream = streams.find((s) => s.streamId === workspace?.activeClassId);
      const headerSettings = activeSettings.schoolName?.trim()
        ? activeSettings
        : (activeStream?.settings ?? streams[0]?.settings ?? activeSettings);

      setPendingCombinedBroadsheet({
        groupLabel: group.name,
        result,
        headerSettings,
        initialRankBy: result.effectiveRankBy,
        returnTo: options.returnTo,
      });
      void navigate({ to: "/print-broadsheet", search: { source: "combined" } });
    },
    [activeSettings, navigate, showToast, workspace?.activeClassId],
  );

  const runCombinedAction = useCallback(
    async (
      kind: "csv" | "broadsheet",
      targetGroup?: LevelGroup,
      options?: {
        mode?: CombinedCsvMode;
        returnTo?: CombinedReturnRoute;
        rankBy?: CombinedRankCriterion;
      },
    ) => {
      const group = targetGroup ?? activeLevelGroup;
      if (!group || !workspace || isRunningCombinedAction) return;

      const mode: CombinedCsvMode = options?.mode ?? "summary";
      const returnTo: CombinedReturnRoute = options?.returnTo ?? "/";

      setIsRunningCombinedAction(true);
      try {
        const { streams, failedClassNames } = await loadWorkspaceStreamsReadOnly({
          classIds: group.classIds,
          activeClassId: workspace.activeClassId,
          activeStudents,
          activeSettings,
          classesMeta: workspace.workspaceIndex.classes,
        });

        if (failedClassNames.length > 0) {
          showToast(
            `Could not read ${failedClassNames.join(", ")} from storage.`,
            "error",
          );
          return;
        }

        const result = combineClassDatasets(streams, {
          rankBy: options?.rankBy,
          subjectOverrides: group.subjectOverrides,
          proceedWithWarnings: false,
          autoExcludeDemoWhenMixed: true,
        });

        if (result.hardBlocks.length > 0) {
          showToast(result.hardBlocks[0].message, "error");
          return;
        }

        if (result.warnings.length > 0) {
          setPendingWarningConfirm({
            kind,
            group,
            warnings: result.warnings,
            streams,
            mode,
            returnTo,
            rankBy: options?.rankBy,
          });
          return;
        }

        executeCombinedResult(kind, group, streams, result, { mode, returnTo });
      } catch (error) {
        showToast(
          error instanceof Error ? error.message : "Could not run combined level action.",
          "error",
        );
      } finally {
        setIsRunningCombinedAction(false);
      }
    },
    [
      activeLevelGroup,
      activeSettings,
      activeStudents,
      executeCombinedResult,
      isRunningCombinedAction,
      showToast,
      workspace,
    ],
  );

  const exportLevelGroupCsv = useCallback(
    (group?: LevelGroup, mode: CombinedCsvMode = "summary") =>
      runCombinedAction("csv", group, { mode }),
    [runCombinedAction],
  );

  const printLevelGroupBroadsheet = useCallback(
    (
      group?: LevelGroup,
      options?: { returnTo?: CombinedReturnRoute; rankBy?: CombinedRankCriterion },
    ) => runCombinedAction("broadsheet", group, options),
    [runCombinedAction],
  );

  const confirmPendingWarningAction = useCallback(() => {
    if (!pendingWarningConfirm) return;
    const { kind, group, streams, mode, returnTo, rankBy } = pendingWarningConfirm;
    setPendingWarningConfirm(null);

    const result = combineClassDatasets(streams, {
      rankBy,
      subjectOverrides: group.subjectOverrides,
      proceedWithWarnings: true,
      autoExcludeDemoWhenMixed: true,
    });
    if (result.hardBlocks.length > 0) {
      showToast(result.hardBlocks[0].message, "error");
      return;
    }
    executeCombinedResult(kind, group, streams, result, { mode, returnTo });
  }, [executeCombinedResult, pendingWarningConfirm, showToast]);

  const dismissPendingWarningAction = useCallback(() => {
    setPendingWarningConfirm(null);
  }, []);

  return {
    activeLevelGroup,
    hasActionableLevelGroup,
    isRunningCombinedAction,
    pendingWarningConfirm,
    exportLevelGroupCsv,
    printLevelGroupBroadsheet,
    confirmPendingWarningAction,
    dismissPendingWarningAction,
  };
}
