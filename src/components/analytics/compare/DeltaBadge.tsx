import { formatSignedDelta } from "./compareShared";

export function DeltaBadge({
  delta,
  suffix = "%",
  decimals = 1,
  lowerIsBetter = false,
}: {
  delta: number | null;
  suffix?: string;
  decimals?: number;
  lowerIsBetter?: boolean;
}) {
  if (delta === null) {
    return <span className="text-muted text-xs font-semibold">N/A</span>;
  }
  const isNeutral = delta === 0;
  const isImproved = lowerIsBetter ? delta < 0 : delta > 0;
  const colorClass = isNeutral
    ? "bg-subtle text-secondary"
    : isImproved
      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
      : "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${colorClass}`}
    >
      {formatSignedDelta(delta, suffix, decimals)}
    </span>
  );
}
