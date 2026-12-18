export const GHANA_REGION_IDS = [
  "GREATER_ACCRA",
  "ASHANTI",
  "CENTRAL",
  "WESTERN",
  "WESTERN_NORTH",
  "EASTERN",
  "VOLTA",
  "OTI",
  "BONO",
  "BONO_EAST",
  "AHAFO",
  "NORTHERN",
  "SAVANNAH",
  "NORTH_EAST",
  "UPPER_EAST",
  "UPPER_WEST",
] as const;

export type GhanaRegion = (typeof GHANA_REGION_IDS)[number];

export interface GhanaRegionOption {
  id: GhanaRegion;
  label: string;
}

export const GHANA_REGIONS: readonly GhanaRegionOption[] = [
  { id: "GREATER_ACCRA", label: "Greater Accra" },
  { id: "ASHANTI", label: "Ashanti" },
  { id: "CENTRAL", label: "Central" },
  { id: "WESTERN", label: "Western" },
  { id: "WESTERN_NORTH", label: "Western North" },
  { id: "EASTERN", label: "Eastern" },
  { id: "VOLTA", label: "Volta" },
  { id: "OTI", label: "Oti" },
  { id: "BONO", label: "Bono" },
  { id: "BONO_EAST", label: "Bono East" },
  { id: "AHAFO", label: "Ahafo" },
  { id: "NORTHERN", label: "Northern" },
  { id: "SAVANNAH", label: "Savannah" },
  { id: "NORTH_EAST", label: "North East" },
  { id: "UPPER_EAST", label: "Upper East" },
  { id: "UPPER_WEST", label: "Upper West" },
] as const;

const REGION_LABEL_MAP: Record<GhanaRegion, string> = Object.fromEntries(
  GHANA_REGIONS.map((entry) => [entry.id, entry.label]),
) as Record<GhanaRegion, string>;

/** Returns the human-readable name for a Ghana region ID, or `"All Ghana"` when unset. */
export function getGhanaRegionLabel(region?: GhanaRegion): string {
  if (!region) return "All Ghana";
  return REGION_LABEL_MAP[region] ?? "All Ghana";
}
