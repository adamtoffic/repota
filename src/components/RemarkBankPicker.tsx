import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Search, X } from "lucide-react";
import { getGhanaRegionLabel } from "../constants/ghanaRegions";
import type { ConductCategory, InterestCategory } from "../constants/remarks";
import type { GhanaRegion, SchoolLevel, SchoolSettings } from "../types";
import { getFilteredConductTraits, getFilteredInterests } from "../utils/remarkGenerator";

interface BasePickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (value: string) => void;
  currentValue?: string;
  level: SchoolLevel;
  schoolType: SchoolSettings["schoolType"];
}

export type RemarkBankPickerProps =
  | (BasePickerProps & {
      kind: "conduct";
      attendancePct?: number;
    })
  | (BasePickerProps & {
      kind: "interest";
      region?: GhanaRegion;
    });

const CONDUCT_CATEGORY_LABELS: Record<ConductCategory, string> = {
  RESPECT: "Respect",
  PUNCTUALITY: "Punctuality",
  NEATNESS: "Neatness",
  CLASSROOM: "Classroom",
  LEADERSHIP: "Leadership",
  WORK_ETHIC: "Work Ethic",
  NEEDS_ATTENTION: "Needs Attention",
};

const INTEREST_CATEGORY_LABELS: Record<InterestCategory, string> = {
  SPORTS: "Sports",
  CULTURE: "Culture",
  ACADEMICS: "Academics",
  ARTS: "Arts",
  LEADERSHIP: "Leadership",
  NATURE: "Nature",
  VOCATIONAL: "Vocational",
  DIGITAL: "Digital",
};

interface PickerOptionItem {
  text: string;
  category: string;
  isRegional?: boolean;
  tone?: "POSITIVE" | "CONSTRUCTIVE" | "NEEDS_ATTENTION";
}

/**
 * Compact searchable, category-filtered picker for Conduct traits and regional/national Interests.
 */
export function RemarkBankPicker(props: RemarkBankPickerProps) {
  if (!props.isOpen) return null;
  return <RemarkBankPickerContent {...props} />;
}

function RemarkBankPickerContent(props: RemarkBankPickerProps) {
  const { onClose, onSelect, currentValue, level, schoolType, kind } = props;
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("ALL");
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const region = kind === "interest" ? props.region : undefined;
  const attendancePct = kind === "conduct" ? props.attendancePct : undefined;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    const handleMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleMouseDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, [onClose]);

  const items: PickerOptionItem[] = useMemo(() => {
    if (kind === "conduct") {
      return getFilteredConductTraits({
        level,
        schoolType,
        attendancePct,
        allowNeedsAttention: true,
        ignoreAttendanceFilter: true,
      }).map((entry) => ({
        text: entry.text,
        category: entry.category,
        tone: entry.tone,
      }));
    }

    const filtered = getFilteredInterests({ level, schoolType, region });
    const regionalFirst = [...filtered].sort((a, b) => {
      const aReg = a.regions !== "ALL" ? 0 : 1;
      const bReg = b.regions !== "ALL" ? 0 : 1;
      return aReg - bReg;
    });
    return regionalFirst.map((entry) => ({
      text: entry.text,
      category: entry.category,
      isRegional: entry.regions !== "ALL",
    }));
  }, [attendancePct, kind, level, region, schoolType]);

  const categoryTabs = useMemo(() => {
    const labels = kind === "conduct" ? CONDUCT_CATEGORY_LABELS : INTEREST_CATEGORY_LABELS;
    const availableCats = new Set(items.map((item) => item.category));
    const tabs: Array<{ id: string; label: string }> = [{ id: "ALL", label: "All" }];
    if (kind === "interest" && region && items.some((item) => item.isRegional)) {
      tabs.push({ id: "__REGIONAL__", label: getGhanaRegionLabel(region) });
    }
    for (const [catId, catLabel] of Object.entries(labels)) {
      if (availableCats.has(catId)) {
        tabs.push({ id: catId, label: catLabel });
      }
    }
    return tabs;
  }, [items, kind, region]);

  const visibleItems = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (activeCategory === "__REGIONAL__") {
        if (!item.isRegional) return false;
      } else if (activeCategory !== "ALL" && item.category !== activeCategory) {
        return false;
      }
      if (needle && !item.text.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [activeCategory, items, query]);

  const pickerTitle = kind === "conduct" ? "Pick Conduct Trait" : "Pick Interest / Talent";

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={pickerTitle}
      className="border-border-strong bg-surface mt-2 rounded-xl border p-3 shadow-md"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="relative flex-1">
          <Search className="text-muted pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2" />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={kind === "conduct" ? "Search conduct..." : "Search interests..."}
            aria-label={kind === "conduct" ? "Search conduct traits" : "Search interests"}
            className="border-border-strong bg-input text-main placeholder:text-muted focus:border-primary-text w-full rounded-lg border py-1.5 pr-3 pl-8 text-xs outline-none"
          />
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${pickerTitle}`}
          className="text-muted hover:bg-subtle hover:text-main rounded-lg p-1.5 transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mb-2 flex flex-wrap gap-1.5">
        {categoryTabs.map((tab) => {
          const isActive = activeCategory === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveCategory(tab.id)}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                isActive
                  ? "bg-primary text-white"
                  : "bg-subtle text-secondary hover:bg-border/60"
              }`}
            >
              {tab.id === "__REGIONAL__" && <MapPin className="h-2.5 w-2.5" />}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="max-h-48 space-y-1 overflow-y-auto pr-0.5">
        {visibleItems.length === 0 ? (
          <p className="text-muted py-4 text-center text-xs">No matching options found.</p>
        ) : (
          visibleItems.map((item) => {
            const isSelected = currentValue?.trim() === item.text;
            return (
              <button
                key={item.text}
                type="button"
                onClick={() => {
                  onSelect(item.text);
                  onClose();
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                  isSelected
                    ? "bg-primary/15 text-primary-text font-semibold"
                    : "text-main hover:bg-subtle"
                }`}
              >
                <span className="leading-snug">{item.text}</span>
                {item.isRegional && (
                  <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    Regional
                  </span>
                )}
                {item.tone === "NEEDS_ATTENTION" && (
                  <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    Needs Attention
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
