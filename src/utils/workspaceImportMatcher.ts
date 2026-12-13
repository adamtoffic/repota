import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";
import type { ClassWorkspaceMeta } from "../types";

export type SingleClassImportMode =
  | "update_existing"
  | "new_class"
  | "replace_current"
  | "save_to_history";

export interface IncomingBackupMatchResult {
  matchedClass: ClassWorkspaceMeta | null;
  matchReason: "source_id" | "class_identity" | null;
  defaultMode: SingleClassImportMode;
}

/**
 * Normalizes a Ghanaian class label for identity comparison (`"JHS 1A"`, `"JHS1 A"`,
 * and `"JHS 1-A"` all collapse to `"jhs1a"`, while `"JHS 1A"` vs `"JHS 1B"` stay distinct).
 */
export function normalizeClassIdentityKey(className: string): string {
  return className.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Normalizes academic-year separators (`"2025-2026"` / `"2025 / 2026"` -> `"2025/2026"`).
 */
export function normalizeAcademicYearKey(year: string): string {
  return year
    .trim()
    .replace(/\s*[-–/]\s*/g, "/")
    .replace(/\s+/g, " ");
}

/**
 * Suggests the next available stream label when duplicating a class
 * (e.g., `"JHS 1A"` -> `"JHS 1B"`, `"Basic 7 A"` -> `"Basic 7 B"`, `"Class 5"` -> `"Class 5 B"`).
 */
export function suggestDuplicateClassName(sourceName: string, existingNames: string[]): string {
  const trimmed = sourceName.trim() || "Class";
  const taken = new Set(existingNames.map((name) => name.trim().toLowerCase()));
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

  const trailingLetter = /^(.*?)([A-Za-z])$/.exec(trimmed);
  if (trailingLetter) {
    const prefix = trailingLetter[1];
    const currentLetter = trailingLetter[2].toUpperCase();
    const startIdx = letters.indexOf(currentLetter);
    if (startIdx >= 0) {
      for (let i = startIdx + 1; i < letters.length; i++) {
        const candidate = `${prefix}${letters[i]}`;
        if (!taken.has(candidate.trim().toLowerCase())) {
          return candidate;
        }
      }
    }
  } else {
    for (let i = 1; i < letters.length; i++) {
      const candidate = `${trimmed} ${letters[i]}`;
      if (!taken.has(candidate.trim().toLowerCase())) {
        return candidate;
      }
    }
  }

  let copyIdx = 1;
  while (true) {
    const candidate = copyIdx === 1 ? `${trimmed} (Copy)` : `${trimmed} (Copy ${copyIdx})`;
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
    copyIdx += 1;
  }
}

/**
 * Matches an incoming single-class `.repota` backup against existing workspace classes so
 * Exam Officers re-importing a Form Master's updated file default to updating the existing class
 * (preserving `LevelGroup` links), while unmatched files default to creating a new class
 * unless the workspace is a single empty class (Locked Decisions D7 & D16).
 */
export function matchIncomingBackupToWorkspace({
  sourceClassId,
  settings,
  workspaceClasses,
  activeClassId,
  activeClassHasStudents,
}: {
  sourceClassId?: string;
  settings: Record<string, unknown>;
  workspaceClasses: ClassWorkspaceMeta[];
  activeClassId: string;
  activeClassHasStudents: boolean;
}): IncomingBackupMatchResult {
  const incomingName = typeof settings.className === "string" ? settings.className.trim() : "";
  const incomingLevel = typeof settings.level === "string" ? settings.level : "";
  const incomingYear = typeof settings.academicYear === "string" ? settings.academicYear : "";
  const incomingTerm = typeof settings.term === "string" ? settings.term : "";

  const incomingNameKey = normalizeClassIdentityKey(incomingName);
  const incomingYearKey = normalizeAcademicYearKey(incomingYear);

  // Tier 1: Explicit non-default sourceClassId match
  if (sourceClassId && sourceClassId !== DEFAULT_CLASS_ID) {
    const byId = workspaceClasses.find((cls) => cls.id === sourceClassId);
    if (byId) {
      return {
        matchedClass: byId,
        matchReason: "source_id",
        defaultMode: "update_existing",
      };
    }
  }

  // Tier 1b: Legacy `"default"` sourceClassId only matches `"default"` when class identity aligns
  // so Form Master B's `"default"` export never silently overwrites Form Master A's `"default"` class.
  if (sourceClassId === DEFAULT_CLASS_ID) {
    const defaultClass = workspaceClasses.find((cls) => cls.id === DEFAULT_CLASS_ID);
    if (
      defaultClass &&
      incomingNameKey &&
      normalizeClassIdentityKey(defaultClass.name) === incomingNameKey &&
      defaultClass.level === incomingLevel
    ) {
      return {
        matchedClass: defaultClass,
        matchReason: "source_id",
        defaultMode: "update_existing",
      };
    }
  }

  // Tier 2: Normalized className + level + academicYear + term match
  if (incomingNameKey && incomingLevel && incomingYearKey && incomingTerm) {
    const byIdentity = workspaceClasses.find(
      (cls) =>
        normalizeClassIdentityKey(cls.name) === incomingNameKey &&
        cls.level === incomingLevel &&
        normalizeAcademicYearKey(cls.academicYear) === incomingYearKey &&
        cls.term === incomingTerm,
    );
    if (byIdentity) {
      return {
        matchedClass: byIdentity,
        matchReason: "class_identity",
        defaultMode: "update_existing",
      };
    }
  }

  // Unmatched: Smart default (D7)
  const activeMeta = workspaceClasses.find((cls) => cls.id === activeClassId);
  const activeCount = activeMeta?.studentCount ?? (activeClassHasStudents ? 1 : 0);
  const isEmptySingleClassWorkspace =
    workspaceClasses.length === 1 && !activeClassHasStudents && activeCount === 0;

  return {
    matchedClass: null,
    matchReason: null,
    defaultMode: isEmptySingleClassWorkspace ? "replace_current" : "new_class",
  };
}
