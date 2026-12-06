import type { SchoolSettings } from "../types";
import type {
  CombinedLevelResult,
  CombinedRankCriterion,
  CombineStreamInput,
} from "./levelRanking";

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
  /** Optional route to return to from `/print-broadsheet?source=combined` (defaults to `"/combine"`). */
  returnTo?: "/" | "/analytics" | "/combine";
}

export interface CombineUploadedStreamItem extends CombineStreamInput {
  id: string;
}

/**
 * Ephemeral in-memory draft of `/combine` state preserved across navigation to
 * `/print-broadsheet?source=combined` and back, without writing backups to disk.
 */
export interface CombineWorkspaceDraft {
  includeWorkspace: boolean;
  uploadedStreams: CombineUploadedStreamItem[];
  customGroupLabel: string | null;
  proceedWithWarnings: boolean;
  rankBy: CombinedRankCriterion;
  excludeDemoStudents: boolean;
  subjectOverrides: Record<string, string>;
  excludedEntryKeys: Record<string, boolean>;
  streamFilter: string;
  searchQuery: string;
}

let pendingCombinedBroadsheet: CombinedBroadsheetSessionPayload | null = null;
let pendingCombineDraft: CombineWorkspaceDraft | null = null;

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

export function saveCombineDraft(draft: CombineWorkspaceDraft): void {
  pendingCombineDraft = draft;
}

export function getCombineDraft(): CombineWorkspaceDraft | null {
  return pendingCombineDraft;
}

export function clearCombineDraft(): void {
  pendingCombineDraft = null;
}
