import type { SchoolSettings, StudentRecord } from "../../../types";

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
