import { use, useContext } from "react";
import {
  SchoolActionsContext,
  SchoolContext,
  SchoolLifecycleContext,
  SchoolSettingsContext,
  SchoolStudentsContext,
  SchoolWorkspaceContext,
  type SchoolActionsType,
  type SchoolContextType,
  type SchoolLifecycleType,
  type SchoolWorkspaceType,
} from "../context/SchoolContextDefinition";
import { createDefaultWorkspaceIndex } from "../schemas/workspaceSchema";
import type { ProcessedStudent, SchoolSettings } from "../types";

/**
 * Subscribes to the full combined `SchoolContext` (re-renders when students, settings, or
 * lifecycle state change). Prefer `useSchoolStudents`, `useSchoolSettings`, `useSchoolActions`,
 * `useSchoolLifecycle`, or `useSchoolWorkspace` in leaf components to avoid unnecessary re-renders.
 */
export function useSchoolData(): SchoolContextType {
  const context = useContext(SchoolContext);

  if (context === undefined) {
    throw new Error("useSchoolData must be used within a SchoolProvider");
  }

  return context;
}

/**
 * Subscribes only to the processed students slice; conditionally falls back via React 19 `use(SchoolContext)`
 * so tests rendering only `SchoolContext.Provider` work without subscribing twice under `SchoolProvider`.
 */
export function useSchoolStudents(): ProcessedStudent[] {
  const slice = useContext(SchoolStudentsContext);
  if (slice !== undefined) return slice;
  // Conditional fallback via React 19 `use()` prevents subscribing to SchoolContext when SchoolProvider is present
  const fallback = use(SchoolContext);
  if (fallback !== undefined) return fallback.students;
  throw new Error("useSchoolStudents must be used within a SchoolProvider");
}

/**
 * Subscribes only to `SchoolSettings`; falls back conditionally to `SchoolContext` for legacy test providers.
 */
export function useSchoolSettings(): SchoolSettings {
  const slice = useContext(SchoolSettingsContext);
  if (slice !== undefined) return slice;
  const fallback = use(SchoolContext);
  if (fallback !== undefined) return fallback.settings;
  throw new Error("useSchoolSettings must be used within a SchoolProvider");
}

/**
 * Subscribes only to memoized `SchoolActionsType` callbacks; falls back conditionally to `SchoolContext`.
 */
export function useSchoolActions(): SchoolActionsType {
  const slice = useContext(SchoolActionsContext);
  if (slice !== undefined) return slice;
  const fallback = use(SchoolContext);
  if (fallback !== undefined) return fallback;
  throw new Error("useSchoolActions must be used within a SchoolProvider");
}

/**
 * Subscribes only to storage/loading lifecycle flags; falls back conditionally to `SchoolContext`.
 */
export function useSchoolLifecycle(): SchoolLifecycleType {
  const slice = useContext(SchoolLifecycleContext);
  if (slice !== undefined) return slice;
  const fallback = use(SchoolContext);
  if (fallback !== undefined) return fallback;
  throw new Error("useSchoolLifecycle must be used within a SchoolProvider");
}

/**
 * Optionally reads storage/loading lifecycle state without throwing when rendered outside `SchoolProvider`
 * (used by shared UI chrome such as `PageHeader` in standalone tests).
 */
export function useOptionalSchoolLifecycle(): SchoolLifecycleType | undefined {
  const slice = useContext(SchoolLifecycleContext);
  const fallback = useContext(SchoolContext);
  return slice ?? fallback;
}

function buildWorkspaceSliceFromFallback(fallback: SchoolContextType): SchoolWorkspaceType {
  const workspaceIndex =
    fallback.workspaceIndex ??
    createDefaultWorkspaceIndex(fallback.settings, fallback.students.length);
  const activeClassId = fallback.activeClassId ?? workspaceIndex.activeClassId;
  const activeClassMeta =
    workspaceIndex.classes.find((cls) => cls.id === activeClassId) ?? workspaceIndex.classes[0];
  return {
    workspaceIndex,
    activeClassId: activeClassMeta.id,
    activeClassMeta,
    isSwitchingClass: false,
  };
}

/**
 * Subscribes only to multi-class workspace metadata (`workspaceIndex`, `activeClassId`,
 * `activeClassMeta`, `isSwitchingClass`); synthesizes a default single-class slice under legacy `SchoolContext.Provider` mocks.
 */
export function useSchoolWorkspace(): SchoolWorkspaceType {
  const slice = useContext(SchoolWorkspaceContext);
  if (slice !== undefined) return slice;
  const fallback = use(SchoolContext);
  if (fallback !== undefined) return buildWorkspaceSliceFromFallback(fallback);
  throw new Error("useSchoolWorkspace must be used within a SchoolProvider");
}

/**
 * Optionally reads multi-class workspace state without throwing outside `SchoolProvider`.
 * Returns `undefined` under legacy `SchoolContext.Provider` mocks that omit `workspaceIndex`
 * so legacy single-class tests and standalone chrome (`PageHeader`) stay isolated.
 */
export function useOptionalSchoolWorkspace(): SchoolWorkspaceType | undefined {
  const slice = useContext(SchoolWorkspaceContext);
  const fallback = useContext(SchoolContext);
  if (slice !== undefined) return slice;
  if (fallback?.workspaceIndex) {
    return buildWorkspaceSliceFromFallback(fallback);
  }
  return undefined;
}
