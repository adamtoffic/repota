import { describe, expect, it } from "vitest";
import {
  formatReportClassSize,
  formatReportDate,
  formatReportPosition,
  formatReportSubjectPosition,
  getActivePrivateFeeItems,
  hasActiveLevelRankingDisplay,
  resolveEditablePrivateFeeItems,
  resolvePositionVisibility,
  syncLegacyFeesFromItems,
} from "../utils/privateSchoolFees";
import {
  getContrastTextColor,
  getReportPalette,
  isValidHexColor,
  mixHex,
  SCHOOL_COLOR_PRESETS,
} from "../utils/reportTheme";

describe("privateSchoolFees", () => {
  it("migrates legacy fee fields into 3 editable slots when privateFeeItems is undefined", () => {
    const items = resolveEditablePrivateFeeItems({
      schoolGift: 450,
      canteenFees: 15,
      firstAidFees: 0,
    });

    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ label: "School Fees", amount: 450, cycle: "Per Term", enabled: true });
    expect(items[1]).toMatchObject({ label: "Canteen Fees", amount: 15, cycle: "Daily", enabled: true });
    expect(items[2]).toMatchObject({ label: "First Aid Fees", amount: 0, cycle: "Per Term", enabled: false });
  });

  it("caps active fee items at 3 and excludes disabled or zero-amount items", () => {
    const active = getActivePrivateFeeItems({
      schoolType: "PRIVATE",
      showFeeSchedule: true,
      privateFeeItems: [
        { id: "1", label: "Tuition", amount: 800, cycle: "Per Term", enabled: true },
        { id: "2", label: "School Bus", amount: 250, cycle: "Per Term", enabled: false },
        { id: "3", label: "ICT & Lab", amount: 120, cycle: "Per Term", enabled: true },
        { id: "4", label: "Extra", amount: 99, cycle: "Per Term", enabled: true },
      ],
    });

    expect(active).toHaveLength(2);
    expect(active.map((i) => i.label)).toEqual(["Tuition", "ICT & Lab"]);
  });

  it("returns no fee items when showFeeSchedule is false or schoolType is not PRIVATE", () => {
    expect(
      getActivePrivateFeeItems({
        schoolType: "STANDARD",
        schoolGift: 500,
      }),
    ).toEqual([]);

    expect(
      getActivePrivateFeeItems({
        schoolType: "PRIVATE",
        showFeeSchedule: false,
        schoolGift: 500,
      }),
    ).toEqual([]);
  });

  it("syncs legacy fee scalars cleanly from enabled items", () => {
    const legacy = syncLegacyFeesFromItems([
      { id: "1", label: "Tuition", amount: 900, cycle: "Per Term", enabled: true },
      { id: "2", label: "Bus", amount: 100, cycle: "Daily", enabled: false },
      { id: "3", label: "Books", amount: 150, cycle: "Per Term", enabled: true },
    ]);

    expect(legacy).toEqual({
      schoolGift: 900,
      canteenFees: undefined,
      firstAidFees: 150,
    });
  });

  it("resolves class and subject position visibility independently while preserving KG defaults", () => {
    expect(resolvePositionVisibility({ level: "PRIMARY" })).toEqual({
      showClassPositionHeader: true,
      showClassPositionSummary: true,
      showSubjectPosition: true,
    });

    expect(resolvePositionVisibility({ level: "KG" })).toEqual({
      showClassPositionHeader: false,
      showClassPositionSummary: false,
      showSubjectPosition: false,
    });

    expect(
      resolvePositionVisibility({
        level: "JHS",
        showClassPosition: false,
        showSubjectPosition: true,
      }),
    ).toEqual({
      showClassPositionHeader: false,
      showClassPositionSummary: false,
      showSubjectPosition: true,
    });

    expect(
      resolvePositionVisibility({
        level: "KG",
        showClassPosition: false,
        showSubjectPosition: true,
      }),
    ).toEqual({
      showClassPositionHeader: false,
      showClassPositionSummary: false,
      showSubjectPosition: true,
    });
  });

  it("formats report position and roll size consistently across class, level, and both scopes", () => {
    const rankedStudent = {
      classPosition: "3rd",
      levelPosition: "7th",
      levelSize: 125,
      levelGroupName: "JHS 1",
    };

    expect(formatReportPosition(rankedStudent, { rankingScope: "class" })).toBe("3rd");
    expect(formatReportClassSize(rankedStudent, { classSize: 42, rankingScope: "class" })).toBe("42");
    expect(hasActiveLevelRankingDisplay(rankedStudent, { rankingScope: "class" })).toBe(false);

    expect(formatReportPosition(rankedStudent, { rankingScope: "both" })).toBe("3rd (7th in JHS 1)");
    expect(formatReportClassSize(rankedStudent, { classSize: 42, rankingScope: "both" })).toBe(
      "42 (125 in JHS 1)",
    );
    expect(hasActiveLevelRankingDisplay(rankedStudent, { rankingScope: "both" })).toBe(true);

    expect(formatReportPosition(rankedStudent, { rankingScope: "level" })).toBe("7th (JHS 1)");
    expect(formatReportClassSize(rankedStudent, { classSize: 42, rankingScope: "level" })).toBe(
      "125 (JHS 1)",
    );
    expect(hasActiveLevelRankingDisplay(rankedStudent, { rankingScope: "level" })).toBe(true);
  });

  it("falls back cleanly for pending students, missing classSize, and ungrouped students", () => {
    const pendingStudent = {
      classPosition: "Pending...",
      levelPosition: "Pending...",
      levelSize: 90,
      levelGroupName: "JHS 1",
    };
    expect(formatReportPosition(pendingStudent, { rankingScope: "level" })).toBe("Pending...");
    expect(formatReportPosition(pendingStudent, { rankingScope: "both" })).toBe("Pending...");

    const ungroupedStudent = {
      classPosition: "2nd",
    };
    expect(formatReportPosition(ungroupedStudent, { rankingScope: "both" })).toBe("2nd");
    expect(formatReportClassSize(ungroupedStudent, { classSize: undefined, rankingScope: "both" })).toBe(
      "-",
    );
    expect(hasActiveLevelRankingDisplay(ungroupedStudent, { rankingScope: "both" })).toBe(false);

    expect(
      formatReportClassSize(
        { levelSize: 90, levelGroupName: "JHS 1" },
        { classSize: undefined, rankingScope: "both" },
      ),
    ).toBe("- (90 in JHS 1)");
  });

  it("selects single ordinal subject position according to rankingScope and useLevelSubjectPosition", () => {
    const subject = { subjectPosition: "2nd", levelSubjectPosition: "5th" };

    expect(formatReportSubjectPosition(subject, { rankingScope: "class" })).toBe("2nd");
    expect(
      formatReportSubjectPosition(subject, {
        rankingScope: "both",
        useLevelSubjectPosition: false,
      }),
    ).toBe("2nd");
    expect(
      formatReportSubjectPosition(subject, {
        rankingScope: "both",
        useLevelSubjectPosition: true,
      }),
    ).toBe("5th");
    expect(
      formatReportSubjectPosition(subject, {
        rankingScope: "level",
        useLevelSubjectPosition: false,
      }),
    ).toBe("5th");
    expect(
      formatReportSubjectPosition(
        { subjectPosition: undefined, levelSubjectPosition: undefined },
        { rankingScope: "level" },
      ),
    ).toBe("-");
  });

  it("keeps Roll as class size and disables level ranking display when all position toggles are off", () => {
    const student = {
      levelPosition: "7th",
      levelSize: 125,
      levelGroupName: "JHS 1",
    };

    expect(
      hasActiveLevelRankingDisplay(student, {
        rankingScope: "both",
        level: "JHS",
        showClassPosition: false,
        showSubjectPosition: false,
      }),
    ).toBe(false);
    expect(
      formatReportClassSize(student, {
        classSize: 42,
        rankingScope: "both",
        level: "JHS",
        showClassPosition: false,
        showSubjectPosition: false,
      }),
    ).toBe("42");

    // KG default hides both overall and subject positions
    expect(
      hasActiveLevelRankingDisplay(student, {
        rankingScope: "level",
        level: "KG",
      }),
    ).toBe(false);
    expect(
      formatReportClassSize(student, {
        classSize: 28,
        rankingScope: "level",
        level: "KG",
      }),
    ).toBe("28");

    // Enabling subject positions alone keeps level ranking active
    expect(
      hasActiveLevelRankingDisplay(student, {
        rankingScope: "both",
        level: "JHS",
        showClassPosition: false,
        showSubjectPosition: true,
      }),
    ).toBe(true);
  });
});

describe("reportTheme", () => {
  it("validates hex colors and computes high-contrast text colors", () => {
    expect(isValidHexColor("#1e3a8a")).toBe(true);
    expect(isValidHexColor("#FFF")).toBe(false);
    expect(isValidHexColor("blue")).toBe(false);

    expect(getContrastTextColor("#1e3a8a")).toBe("#ffffff");
    expect(getContrastTextColor("#d97706")).toBe("#0f172a");
    expect(getContrastTextColor("#fcd34d")).toBe("#0f172a");
  });

  it("formats report dates on local calendar without UTC off-by-one shift or Invalid Date", () => {
    expect(formatReportDate("2026-09-07", "TBA")).toBe("07/09/2026");
    expect(formatReportDate("not-a-date", "TBA")).toBe("not-a-date");
    expect(formatReportDate("not-a-date", "TBA")).not.toBe("Invalid Date");
    expect(formatReportDate("", "TBA")).toBe("TBA");
  });

  it("mixes solid hex tints cleanly", () => {
    expect(mixHex("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mixHex("#000000", "#ffffff", 1)).toBe("#ffffff");
  });

  it("overrides custom school colors with strict monochrome in B&W print mode", () => {
    const bwPalette = getReportPalette({
      settings: {
        useCustomTemplateColor: true,
        primaryColor: "#881337",
        accentColor: "#f59e0b",
      },
      printMode: "bw",
      defaultPrimary: "#1e3a8a",
    });

    expect(bwPalette.isBW).toBe(true);
    expect(bwPalette.isCustomActive).toBe(false);
    expect(bwPalette.primary).toBe("#000000");
    expect(bwPalette.primarySoft).toBe("#f3f4f6");
    expect(bwPalette.bannerBg).toBe("#f3f4f6");
    expect(bwPalette.bannerText).toBe("#000000");
    expect(bwPalette.highlightBg).toBe("#111827");
    expect(bwPalette.highlightText).toBe("#ffffff");
    expect(bwPalette.tableHeaderBg).toBe("#e5e7eb");
    expect(bwPalette.tableHeaderText).toBe("#000000");
    expect(bwPalette.barFill).toBe("#111827");
  });

  it("uses school custom colors when enabled in color mode", () => {
    const customPalette = getReportPalette({
      settings: {
        useCustomTemplateColor: true,
        primaryColor: "#881337",
        accentColor: "#d97706",
      },
      printMode: "color",
      defaultPrimary: "#1e3a8a",
    });

    expect(customPalette.isCustomActive).toBe(true);
    expect(customPalette.primary).toBe("#881337");
    expect(customPalette.accent).toBe("#d97706");
    expect(customPalette.onPrimary).toBe("#ffffff");
    expect(customPalette.bannerBg).toBe("#881337");
    expect(customPalette.bannerText).toBe("#ffffff");
    expect(customPalette.highlightBg).toBe("#881337");
    expect(customPalette.tableHeaderBg).toBe("#881337");
    expect(customPalette.tableHeaderText).toBe("#ffffff");
    expect(customPalette.barFill).toBe("#881337");
  });

  it("provides 10 print-safe school color presets with valid hex values", () => {
    expect(SCHOOL_COLOR_PRESETS).toHaveLength(10);
    for (const preset of SCHOOL_COLOR_PRESETS) {
      expect(isValidHexColor(preset.primary)).toBe(true);
      expect(isValidHexColor(preset.accent)).toBe(true);
      expect(getContrastTextColor(preset.primary)).toBe("#ffffff");
    }
  });
});
