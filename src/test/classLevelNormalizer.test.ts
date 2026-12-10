import { describe, expect, it } from "vitest";
import {
  buildSubjectAlignmentPreview,
  normalizeSubjectAlias,
  normalizeSubjectFormatKey,
  parseClassLevelHint,
  suggestCombinedGroupLabel,
} from "../utils/classLevelNormalizer";

describe("parseClassLevelHint", () => {
  it("parses KG variants (Creche, Nursery, KG 1-2)", () => {
    expect(parseClassLevelHint("Creche")).toMatchObject({
      hintKey: "KG_CRECHE",
      level: "KG",
      suggestedLabel: "Creche",
    });
    expect(parseClassLevelHint("Crèche A")).toMatchObject({
      hintKey: "KG_CRECHE",
      level: "KG",
      streamTag: "A",
    });
    expect(parseClassLevelHint("Nursery 1 Gold")).toMatchObject({
      hintKey: "KG_NURSERY_1",
      level: "KG",
      suggestedLabel: "Nursery 1",
      streamTag: "Gold",
    });
    expect(parseClassLevelHint("N2B")).toMatchObject({
      hintKey: "KG_NURSERY_2",
      level: "KG",
      streamTag: "B",
    });
    expect(parseClassLevelHint("KG1 A")).toMatchObject({
      hintKey: "KG_1",
      level: "KG",
      year: 1,
      suggestedLabel: "KG 1",
      streamTag: "A",
    });
    expect(parseClassLevelHint("Kindergarten 2")).toMatchObject({
      hintKey: "KG_2",
      level: "KG",
      year: 2,
    });
  });

  it("parses Primary aliases (P1-P6, Class, Stage, Basic/BS 1-6)", () => {
    expect(parseClassLevelHint("P4A")).toMatchObject({
      hintKey: "PRIMARY_4",
      level: "PRIMARY",
      year: 4,
      suggestedLabel: "Class 4",
      usesBasicNotation: false,
      streamTag: "A",
    });
    expect(parseClassLevelHint("Stage 3 Gold")).toMatchObject({
      hintKey: "PRIMARY_3",
      level: "PRIMARY",
      year: 3,
      streamTag: "Gold",
    });
    expect(parseClassLevelHint("Class 6")).toMatchObject({
      hintKey: "PRIMARY_6",
      level: "PRIMARY",
      year: 6,
    });
    expect(parseClassLevelHint("Basic 5 B")).toMatchObject({
      hintKey: "PRIMARY_5",
      level: "PRIMARY",
      year: 5,
      usesBasicNotation: true,
      streamTag: "B",
    });
    expect(parseClassLevelHint("B.S. 2A")).toMatchObject({
      hintKey: "PRIMARY_2",
      level: "PRIMARY",
      year: 2,
      usesBasicNotation: true,
      streamTag: "A",
    });
  });

  it("parses JHS and Basic 7-9 aliases consistently", () => {
    expect(parseClassLevelHint("JHS 1A")).toMatchObject({
      hintKey: "JHS_1",
      level: "JHS",
      year: 1,
      suggestedLabel: "JHS 1",
      usesBasicNotation: false,
      streamTag: "A",
    });
    expect(parseClassLevelHint("JHS1 B")).toMatchObject({
      hintKey: "JHS_1",
      level: "JHS",
      year: 1,
      streamTag: "B",
    });
    expect(parseClassLevelHint("BS 7 A")).toMatchObject({
      hintKey: "JHS_1",
      level: "JHS",
      year: 1,
      usesBasicNotation: true,
      streamTag: "A",
    });
    expect(parseClassLevelHint("B.S. 8 Gold")).toMatchObject({
      hintKey: "JHS_2",
      level: "JHS",
      year: 2,
      usesBasicNotation: true,
      streamTag: "Gold",
    });
    expect(parseClassLevelHint("B9C")).toMatchObject({
      hintKey: "JHS_3",
      level: "JHS",
      year: 3,
      usesBasicNotation: true,
      streamTag: "C",
    });
  });

  it("disambiguates Form 1-3 using schoolLevel and parses SHS streams", () => {
    expect(parseClassLevelHint("Form 1A")).toMatchObject({
      hintKey: "JHS_1",
      level: "JHS",
      year: 1,
      streamTag: "A",
    });
    expect(parseClassLevelHint("Form 1A", "SHS")).toMatchObject({
      hintKey: "SHS_1",
      level: "SHS",
      year: 1,
      suggestedLabel: "SHS 1",
      streamTag: "A",
    });
    expect(parseClassLevelHint("SHS 1 Science A")).toMatchObject({
      hintKey: "SHS_1",
      level: "SHS",
      year: 1,
      suggestedLabel: "SHS 1",
      streamTag: "Science A",
    });
  });

  it("returns null for empty or unrecognized class names", () => {
    expect(parseClassLevelHint("")).toBeNull();
    expect(parseClassLevelHint("   ")).toBeNull();
    expect(parseClassLevelHint("Gold Stream")).toBeNull();
  });
});

describe("suggestCombinedGroupLabel", () => {
  it("uses Basic notation when streams use Basic/BS/B labels", () => {
    expect(suggestCombinedGroupLabel(["BS 7A", "Basic 7B", "B7C"], "JHS")).toBe("Basic 7");
    expect(suggestCombinedGroupLabel(["JHS 1A", "BS 7B"], "JHS")).toBe("Basic 7");
  });

  it("uses standard level label when all streams use JHS/SHS/Class labels", () => {
    expect(suggestCombinedGroupLabel(["JHS 2A", "JHS 2B"], "JHS")).toBe("JHS 2");
    expect(suggestCombinedGroupLabel(["SHS 1 Science", "SHS 1 Arts"], "SHS")).toBe("SHS 1");
  });

  it("falls back when hints span multiple years or are unrecognized", () => {
    expect(suggestCombinedGroupLabel(["JHS 1A", "JHS 2A"], "JHS")).toBe("JHS Combined");
    expect(suggestCombinedGroupLabel(["Alpha", "Beta"])).toBe("Combined Level");
  });
});

describe("subject normalization & alignment preview", () => {
  it("normalizes dotted acronyms and punctuation cleanly", () => {
    expect(normalizeSubjectFormatKey("R.M.E.")).toBe("rme");
    expect(normalizeSubjectFormatKey("R. M. E.")).toBe("rme");
    expect(normalizeSubjectFormatKey("O.W.O.P.")).toBe("owop");
    expect(normalizeSubjectFormatKey("Creative Arts & Design")).toBe("creative arts and design");
  });

  it("maps known GES aliases while keeping Core vs Elective subjects separate", () => {
    expect(normalizeSubjectAlias("Maths", "JHS").canonicalName).toBe("Mathematics");
    expect(normalizeSubjectAlias("Maths", "SHS").canonicalName).toBe("Core Mathematics");
    expect(normalizeSubjectAlias("Elective Maths", "SHS").canonicalName).toBe(
      "Elective Mathematics",
    );
    expect(normalizeSubjectAlias("Elective Maths", "SHS").key).not.toBe(
      normalizeSubjectAlias("Core Maths", "SHS").key,
    );
    expect(normalizeSubjectAlias("Literature in English", "JHS").isKnownAlias).toBe(false);
    expect(normalizeSubjectAlias("Agricultural Science", "JHS").key).not.toBe(
      normalizeSubjectAlias("Integrated Science", "JHS").key,
    );
    expect(normalizeSubjectAlias("Eng Lang", "JHS").canonicalName).toBe("English Language");
    expect(normalizeSubjectAlias("R.M.E.", "JHS").canonicalName).toBe("RME");
    expect(normalizeSubjectAlias("I.C.T.", "JHS").canonicalName).toBe("Computing");
    expect(normalizeSubjectAlias("Our World Our People (OWOP)", "PRIMARY").canonicalName).toBe(
      "Our World Our People",
    );
  });

  it("auto-merges variants across streams and supports undo and manual mapping", () => {
    const streams = [
      { streamId: "1", streamName: "JHS 1A", subjects: ["Maths", "R.M.E.", "French"] },
      { streamId: "2", streamName: "JHS 1B", subjects: ["Mathematics", "RME", "Twi"] },
    ];

    const autoPreview = buildSubjectAlignmentPreview(streams, "JHS");
    expect(autoPreview.rawToCanonical["Maths"]).toBe("Mathematics");
    expect(autoPreview.rawToCanonical["R.M.E."]).toBe("RME");
    expect(autoPreview.autoMergedCount).toBe(2);
    expect(autoPreview.partialSubjects).toEqual(["French", "Twi"]);

    // Undo R.M.E. auto-merge and manually map Twi -> Ghanaian Language
    const overridden = buildSubjectAlignmentPreview(streams, "JHS", {
      "R.M.E.": "R.M.E.",
      Twi: "Ghanaian Language",
    });
    expect(overridden.rawToCanonical["R.M.E."]).toBe("R.M.E.");
    expect(overridden.rawToCanonical["RME"]).toBe("RME");
    expect(overridden.rawToCanonical["Twi"]).toBe("Ghanaian Language");
    expect(overridden.autoMergedCount).toBe(1);
    expect(overridden.groups.find((g) => g.canonicalName === "R.M.E.")?.isAutoMerged).toBe(false);
    expect(overridden.groups.find((g) => g.canonicalName === "R.M.E.")?.isManual).toBe(true);
  });

  it("preserves exact single-spelling subject names when streams already agree", () => {
    const preview = buildSubjectAlignmentPreview(
      [
        { streamId: "1", streamName: "1A", subjects: ["Maths", "English"] },
        { streamId: "2", streamName: "1B", subjects: ["Maths", "English"] },
      ],
      "JHS",
    );
    expect(preview.rawToCanonical["Maths"]).toBe("Maths");
    expect(preview.rawToCanonical["English"]).toBe("English");
    expect(preview.autoMergedCount).toBe(0);
    expect(preview.partialSubjects).toEqual([]);
  });
});
