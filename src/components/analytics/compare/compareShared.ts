import type { SchoolSettings, StudentRecord } from "../../../types";
import type { ComparisonMode, MultiTermManualLink } from "../../../utils/termComparison";

export interface MultiTermCompareState {
  selectedSnapshotIds: string[] | null;
  includeCurrentTerm: boolean;
  modeOverride: ComparisonMode;
  manualLinks: MultiTermManualLink[];
  excludeDemoStudents: boolean;
  includePendingStudents: boolean;
}

export const DEFAULT_MULTI_TERM_STATE: MultiTermCompareState = {
  selectedSnapshotIds: null,
  includeCurrentTerm: true,
  modeOverride: "auto",
  manualLinks: [],
  excludeDemoStudents: false,
  includePendingStudents: false,
};

export interface LoadedBaselineDataset {
  loadId: string;
  fileName: string;
  snapshotId?: string;
  sourceKind?: "file" | "snapshot";
  students: StudentRecord[];
  settings: SchoolSettings;
}

export interface LockedBaselineFile {
  fileName: string;
  rawText: string;
  hint: string;
  password: string;
  error?: string;
  isUnlocking?: boolean;
}

export async function readBrowserFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Response(file).text();
}

export function sanitizeFilenamePart(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function formatSignedDelta(value: number | null, suffix = "%", decimals = 1): string {
  if (value === null) return "N/A";
  const formatted = decimals === 0 ? String(Math.round(value)) : value.toFixed(decimals);
  return `${value > 0 ? "+" : ""}${formatted}${suffix}`;
}

export const TRAJECTORY_SERIES_COLORS = [
  "#2563eb",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ef4444",
  "#0ea5e9",
  "#ec4899",
  "#14b8a6",
  "#f97316",
  "#6366f1",
  "#84cc16",
  "#a855f7",
];
