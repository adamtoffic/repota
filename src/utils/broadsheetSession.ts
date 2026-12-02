import type { SchoolSettings } from "../types";
import type { CombinedLevelResult, CombinedRankCriterion } from "./levelRanking";

/**
 * Ephemeral in-memory handoff payload from `/combine` to `/print-broadsheet?source=combined`.
 * Stored strictly in memory (never `localStorage` or IndexedDB) so combined student/school data
 * never persists outside the user's explicit session.
 */
export interface CombinedBroadsheetSessionPayload {
  groupLabel: string;
  result: CombinedLevelResult;
  headerSettings: SchoolSettings;
  initialRankBy: CombinedRankCriterion;
}

let pendingCombinedBroadsheet: CombinedBroadsheetSessionPayload | null = null;

export function setPendingCombinedBroadsheet(
  payload: CombinedBroadsheetSessionPayload,
): void {
  pendingCombinedBroadsheet = payload;
}

export function getPendingCombinedBroadsheet(): CombinedBroadsheetSessionPayload | null {
  return pendingCombinedBroadsheet;
}

export function clearPendingCombinedBroadsheet(): void {
  pendingCombinedBroadsheet = null;
}
