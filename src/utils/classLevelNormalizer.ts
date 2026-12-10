import type { SchoolLevel } from "../types";

export interface ClassLevelHint {
  /** Canonical hint key (e.g. `"JHS_1"`, `"PRIMARY_4"`, `"SHS_2"`, `"KG_1"`, `"KG_CRECHE"`). */
  hintKey: string;
  level: SchoolLevel;
  /** Numeric year within `level` (`0` for Creche/Nursery, `1..6` Primary, `1..3` JHS/SHS, `1..2` KG). */
  year: number;
  suggestedLabel: string;
  /** `true` when the raw class name used `Basic` / `BS` / `B.S.` / `B7–B9` notation. */
  usesBasicNotation: boolean;
  streamTag?: string;
}

export interface SubjectAliasMatch {
  key: string;
  canonicalName: string;
  isKnownAlias: boolean;
}

export interface SubjectAlignmentStreamInput {
  streamId: string;
  streamName: string;
  subjects: string[];
}

export interface SubjectAlignmentVariant {
  rawName: string;
  streamNames: string[];
  source: "exact" | "auto" | "manual";
  defaultTarget: string;
}

export interface SubjectAlignmentGroup {
  canonicalName: string;
  variants: SubjectAlignmentVariant[];
  isAutoMerged: boolean;
  isManual: boolean;
  streamCoverageCount: number;
}

export interface SubjectAlignmentResult {
  groups: SubjectAlignmentGroup[];
  rawToCanonical: Record<string, string>;
  canonicalOrder: string[];
  autoMergedCount: number;
  partialSubjects: string[];
}

function cleanStreamTag(rawRest: string): string | undefined {
  const cleaned = rawRest.replace(/^[\s\-–—:./()]+|[\s\-–—:./()]+$/g, "").trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * Pure hint helper that parses inconsistent Ghanaian class names (`JHS 1A`, `BS 7`, `Basic 7 Gold`,
 * `Form 1`, `P4`, `Stage 3`, `SHS 1 Science A`) into a normalized year hint.
 *
 * Advisory only: callers must never use this to auto-lock class grouping without explicit user confirmation.
 */
export function parseClassLevelHint(
  className: string,
  schoolLevel?: SchoolLevel,
): ClassLevelHint | null {
  const trimmed = className.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;

  // KG: Creche / Nursery / KG 1-2
  const crecheMatch = /^(?:cr[eè]che)\b(.*)$/i.exec(trimmed);
  if (crecheMatch) {
    return {
      hintKey: "KG_CRECHE",
      level: "KG",
      year: 0,
      suggestedLabel: "Creche",
      usesBasicNotation: false,
      streamTag: cleanStreamTag(crecheMatch[1]),
    };
  }

  const nurseryMatch = /^(?:nursery|nur|n)\s*([12])?(?:\b|(?=[a-z]))(.*)$/i.exec(trimmed);
  if (nurseryMatch && (/^(?:nursery|nur)\b/i.test(trimmed) || nurseryMatch[1])) {
    const num = nurseryMatch[1] ? Number(nurseryMatch[1]) : null;
    return {
      hintKey: num ? `KG_NURSERY_${num}` : "KG_NURSERY",
      level: "KG",
      year: 0,
      suggestedLabel: num ? `Nursery ${num}` : "Nursery",
      usesBasicNotation: false,
      streamTag: cleanStreamTag(nurseryMatch[2]),
    };
  }

  const kgMatch = /^(?:k\.?\s*g\.?|kindergarten)\s*([12])(.*)$/i.exec(trimmed);
  if (kgMatch) {
    const year = Number(kgMatch[1]);
    return {
      hintKey: `KG_${year}`,
      level: "KG",
      year,
      suggestedLabel: `KG ${year}`,
      usesBasicNotation: false,
      streamTag: cleanStreamTag(kgMatch[2]),
    };
  }

  // SHS / SSS 1-3 (must precede generic patterns)
  const shsMatch = /^(?:s\.?\s*h\.?\s*s\.?|s\.?\s*s\.?\s*s\.?)\s*([1-3])(.*)$/i.exec(trimmed);
  if (shsMatch) {
    const year = Number(shsMatch[1]);
    return {
      hintKey: `SHS_${year}`,
      level: "SHS",
      year,
      suggestedLabel: `SHS ${year}`,
      usesBasicNotation: false,
      streamTag: cleanStreamTag(shsMatch[2]),
    };
  }

  // JHS / JSS 1-3
  const jhsMatch = /^(?:j\.?\s*h\.?\s*s\.?|j\.?\s*s\.?\s*s\.?)\s*([1-3])(.*)$/i.exec(trimmed);
  if (jhsMatch) {
    const year = Number(jhsMatch[1]);
    return {
      hintKey: `JHS_${year}`,
      level: "JHS",
      year,
      suggestedLabel: `JHS ${year}`,
      usesBasicNotation: false,
      streamTag: cleanStreamTag(jhsMatch[2]),
    };
  }

  // Basic / BS / B.S. / B 1-9 (1-6 -> PRIMARY, 7-9 -> JHS)
  const basicMatch = /^(?:basic|b\.?\s*s\.?|b)\s*([1-9])(.*)$/i.exec(trimmed);
  if (basicMatch) {
    const basicNum = Number(basicMatch[1]);
    const streamTag = cleanStreamTag(basicMatch[2]);
    if (basicNum >= 7) {
      const year = basicNum - 6;
      return {
        hintKey: `JHS_${year}`,
        level: "JHS",
        year,
        suggestedLabel: `JHS ${year}`,
        usesBasicNotation: true,
        streamTag,
      };
    }
    return {
      hintKey: `PRIMARY_${basicNum}`,
      level: "PRIMARY",
      year: basicNum,
      suggestedLabel: `Class ${basicNum}`,
      usesBasicNotation: true,
      streamTag,
    };
  }

  // Primary: P1-P6, Pri 1-6, Primary 1-6, Class 1-6, Stage 1-6
  const primaryMatch =
    /^(?:primary|pri|p|class|cls|stage)\s*([1-6])(.*)$/i.exec(trimmed);
  if (primaryMatch) {
    const year = Number(primaryMatch[1]);
    return {
      hintKey: `PRIMARY_${year}`,
      level: "PRIMARY",
      year,
      suggestedLabel: `Class ${year}`,
      usesBasicNotation: false,
      streamTag: cleanStreamTag(primaryMatch[2]),
    };
  }

  // Form 1-3 (SHS when schoolLevel === "SHS", otherwise JHS)
  const formMatch = /^(?:form|f)\s*([1-3])(.*)$/i.exec(trimmed);
  if (formMatch) {
    const year = Number(formMatch[1]);
    const level: SchoolLevel = schoolLevel === "SHS" ? "SHS" : "JHS";
    return {
      hintKey: `${level}_${year}`,
      level,
      year,
      suggestedLabel: `${level} ${year}`,
      usesBasicNotation: false,
      streamTag: cleanStreamTag(formMatch[2]),
    };
  }

  return null;
}

/**
 * Suggests an editable default group label from the loaded stream class names
 * (e.g., `["BS 7A", "Basic 7B"]` -> `"Basic 7"`, `["JHS 1A", "JHS 1B"]` -> `"JHS 1"`).
 */
export function suggestCombinedGroupLabel(
  classNames: string[],
  schoolLevel?: SchoolLevel,
): string {
  const hints = classNames
    .map((name) => parseClassLevelHint(name, schoolLevel))
    .filter((hint): hint is ClassLevelHint => hint !== null);

  if (hints.length > 0) {
    const firstKey = hints[0].hintKey;
    const allSameHint = hints.every((hint) => hint.hintKey === firstKey);
    if (allSameHint) {
      const anyBasicNotation = hints.some((hint) => hint.usesBasicNotation);
      if (anyBasicNotation && (hints[0].level === "PRIMARY" || hints[0].level === "JHS")) {
        const basicNumber = hints[0].level === "JHS" ? hints[0].year + 6 : hints[0].year;
        return `Basic ${basicNumber}`;
      }
      return hints[0].suggestedLabel;
    }
  }

  return schoolLevel ? `${schoolLevel} Combined` : "Combined Level";
}

/**
 * Normalizes punctuation, casing, and dotted single-letter acronyms (e.g., `"R.M.E."` -> `"rme"`,
 * `"O.W.O.P."` -> `"owop"`) into a whitespace-collapsed lowercase comparison key.
 */
export function normalizeSubjectFormatKey(rawName: string): string {
  const collapsedAcronyms = rawName
    .trim()
    .replace(/(?<![a-z0-9])([a-z](?:\s*\.\s*[a-z])+\.?)(?![a-z0-9])/gi, (match) =>
      match.replace(/[.\s]/g, ""),
    );

  return collapsedAcronyms
    .replace(/&/g, " and ")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface AliasEntry {
  key: string;
  canonicalName: string | ((level?: SchoolLevel) => string);
  variants: string[];
}

const GES_SUBJECT_ALIASES: AliasEntry[] = [
  {
    key: "english",
    canonicalName: "English Language",
    variants: ["english", "eng", "eng lang", "english lang", "english language"],
  },
  {
    key: "core_math",
    canonicalName: (level) => (level === "SHS" ? "Core Mathematics" : "Mathematics"),
    variants: [
      "math",
      "maths",
      "mathematics",
      "core math",
      "core maths",
      "core mathematics",
      "math core",
      "maths core",
    ],
  },
  {
    key: "elective_math",
    canonicalName: "Elective Mathematics",
    variants: [
      "elective math",
      "elective maths",
      "elective mathematics",
      "e math",
      "e maths",
      "emath",
      "emaths",
      "additional math",
      "additional maths",
      "additional mathematics",
    ],
  },
  {
    key: "science",
    canonicalName: (level) => (level === "SHS" ? "Integrated Science" : "Science"),
    variants: [
      "science",
      "sci",
      "int science",
      "int sci",
      "integrated science",
      "integrated sci",
      "general science",
    ],
  },
  {
    key: "social_studies",
    canonicalName: "Social Studies",
    variants: ["social", "soc", "soc studies", "social studies", "social study"],
  },
  {
    key: "rme",
    canonicalName: "RME",
    variants: [
      "rme",
      "r m e",
      "religious and moral education",
      "religious moral education",
      "religious and moral edu",
      "rel and moral edu",
    ],
  },
  {
    key: "computing",
    canonicalName: "Computing",
    variants: [
      "computing",
      "ict",
      "i c t",
      "comp",
      "information and communication technology",
      "information communication technology",
    ],
  },
  {
    key: "career_tech",
    canonicalName: "Career Technology",
    variants: ["career tech", "career technology", "career and technology"],
  },
  {
    key: "bdt",
    canonicalName: "BDT",
    variants: ["bdt", "b d t", "basic design and technology", "basic design technology"],
  },
  {
    key: "cad",
    canonicalName: "Creative Arts and Design",
    variants: ["cad", "c a d", "creative arts and design", "creative art and design"],
  },
  {
    key: "creative_arts",
    canonicalName: "Creative Arts",
    variants: ["creative arts", "creative art", "c arts"],
  },
  {
    key: "ghanaian_language",
    canonicalName: "Ghanaian Language",
    variants: [
      "ghanaian language",
      "ghanaian lang",
      "gh lang",
      "gh language",
      "ghan language",
      "ghanaian language and culture",
    ],
  },
  {
    key: "owop",
    canonicalName: "Our World Our People",
    variants: [
      "owop",
      "o w o p",
      "our world our people",
      "our world our people owop",
      "our world and our people",
      "our world and our people owop",
    ],
  },
  {
    key: "french",
    canonicalName: "French",
    variants: ["french", "french lang", "french language"],
  },
  {
    key: "history",
    canonicalName: "History",
    variants: ["history", "hist", "history of ghana"],
  },
  {
    key: "pe",
    canonicalName: "Physical Education",
    variants: ["pe", "p e", "physical education", "physical edu"],
  },
  {
    key: "agric",
    canonicalName: "Agricultural Science",
    variants: ["agric", "agric science", "agricultural science", "agriculture"],
  },
  {
    key: "arabic",
    canonicalName: "Arabic",
    variants: ["arabic", "arabic lang", "arabic language"],
  },
  {
    key: "islamic_studies",
    canonicalName: "Islamic Studies",
    variants: ["islamic studies", "islamic religious studies", "irs", "i r s"],
  },
];

const ALIAS_LOOKUP = new Map<string, AliasEntry>();
for (const entry of GES_SUBJECT_ALIASES) {
  for (const variant of entry.variants) {
    ALIAS_LOOKUP.set(variant, entry);
  }
}

/**
 * Matches a raw subject name against known GES abbreviations and formatting variants while
 * keeping lookalike pairs separate (e.g. `Core Mathematics` vs `Elective Mathematics`,
 * `English Language` vs `Literature in English`, `Integrated Science` vs `Agricultural Science`).
 */
export function normalizeSubjectAlias(
  rawName: string,
  level?: SchoolLevel,
): SubjectAliasMatch {
  const formatKey = normalizeSubjectFormatKey(rawName);
  const entry = ALIAS_LOOKUP.get(formatKey);
  if (!entry) {
    return {
      key: formatKey,
      canonicalName: rawName.trim(),
      isKnownAlias: false,
    };
  }

  return {
    key: entry.key,
    canonicalName:
      typeof entry.canonicalName === "function" ? entry.canonicalName(level) : entry.canonicalName,
    isKnownAlias: true,
  };
}

function pickFormatClusterCanonical(rawNames: string[]): string {
  const nonLower = rawNames.find((name) => /[A-Z]/.test(name));
  return (nonLower ?? rawNames[0]).trim();
}

/**
 * Builds a non-destructive Subject Alignment plan across streams:
 * - Identical spellings across streams keep their exact original label.
 * - Distinct spellings sharing a format key or known GES alias auto-merge to the canonical label.
 * - `overrides[rawName]` supports both Undo (`overrides[rawName] = rawName`) and manual mapping.
 */
export function buildSubjectAlignmentPreview(
  streams: SubjectAlignmentStreamInput[],
  level?: SchoolLevel,
  overrides: Record<string, string> = {},
): SubjectAlignmentResult {
  const rawOrder: string[] = [];
  const rawStreamIds = new Map<string, Set<string>>();
  const rawStreamNames = new Map<string, Set<string>>();

  for (const stream of streams) {
    for (const raw of stream.subjects) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (!rawStreamIds.has(trimmed)) {
        rawOrder.push(trimmed);
        rawStreamIds.set(trimmed, new Set());
        rawStreamNames.set(trimmed, new Set());
      }
      rawStreamIds.get(trimmed)!.add(stream.streamId);
      rawStreamNames.get(trimmed)!.add(stream.streamName);
    }
  }

  // Group raw spellings by alias/format key to decide default targets
  const clusterMembers = new Map<string, string[]>();
  const aliasByRaw = new Map<string, SubjectAliasMatch>();

  for (const rawName of rawOrder) {
    const match = normalizeSubjectAlias(rawName, level);
    aliasByRaw.set(rawName, match);
    const list = clusterMembers.get(match.key) ?? [];
    list.push(rawName);
    clusterMembers.set(match.key, list);
  }

  const defaultTargetByRaw = new Map<string, string>();
  for (const [, members] of clusterMembers) {
    if (members.length === 1) {
      // Preserve single-spelling subjects verbatim across streams
      defaultTargetByRaw.set(members[0], members[0]);
      continue;
    }
    const sampleMatch = aliasByRaw.get(members[0])!;
    const clusterTarget = sampleMatch.isKnownAlias
      ? sampleMatch.canonicalName
      : pickFormatClusterCanonical(members);
    for (const rawName of members) {
      defaultTargetByRaw.set(rawName, clusterTarget);
    }
  }

  const rawToCanonical: Record<string, string> = {};
  const groupMap = new Map<
    string,
    {
      variants: SubjectAlignmentVariant[];
      streamIds: Set<string>;
    }
  >();

  let autoMergedCount = 0;

  for (const rawName of rawOrder) {
    const defaultTarget = defaultTargetByRaw.get(rawName) ?? rawName;
    const overrideValue = overrides[rawName]?.trim();
    const hasOverride = Boolean(overrideValue && overrideValue !== defaultTarget);
    const target = overrideValue || defaultTarget;

    rawToCanonical[rawName] = target;

    const source: SubjectAlignmentVariant["source"] = hasOverride
      ? "manual"
      : rawName !== defaultTarget
        ? "auto"
        : "exact";

    if (source === "auto") {
      autoMergedCount += 1;
    }

    let group = groupMap.get(target);
    if (!group) {
      group = { variants: [], streamIds: new Set() };
      groupMap.set(target, group);
    }

    group.variants.push({
      rawName,
      streamNames: Array.from(rawStreamNames.get(rawName) ?? []),
      source,
      defaultTarget,
    });

    for (const streamId of rawStreamIds.get(rawName) ?? []) {
      group.streamIds.add(streamId);
    }
  }

  const groups: SubjectAlignmentGroup[] = Array.from(groupMap.entries()).map(
    ([canonicalName, data]) => ({
      canonicalName,
      variants: data.variants,
      isAutoMerged: data.variants.some((v) => v.source === "auto"),
      isManual: data.variants.some((v) => v.source === "manual"),
      streamCoverageCount: data.streamIds.size,
    }),
  );

  const canonicalOrder = groups.map((group) => group.canonicalName);
  const partialSubjects =
    streams.length > 1
      ? groups
          .filter((group) => group.streamCoverageCount < streams.length)
          .map((group) => group.canonicalName)
      : [];

  return {
    groups,
    rawToCanonical,
    canonicalOrder,
    autoMergedCount,
    partialSubjects,
  };
}
