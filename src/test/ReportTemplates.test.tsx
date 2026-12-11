import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../constants/defaultSettings";
import { ClassicTemplate } from "../templates/ClassicTemplate";
import { ExecutiveTemplate } from "../templates/ExecutiveTemplate";
import { HeritageTemplate } from "../templates/HeritageTemplate";
import { MinimalTemplate } from "../templates/MinimalTemplate";
import { ModernTemplate } from "../templates/ModernTemplate";
import { OriginalTemplate } from "../templates/OriginalTemplate";
import { ScholarTemplate } from "../templates/ScholarTemplate";
import type { ProcessedStudent, SchoolSettings } from "../types";

const baseStudent: ProcessedStudent = {
  id: "stu-1",
  name: "Ama Serwaa",
  className: "Basic 5",
  gender: "Female",
  age: 11,
  attendancePresent: 64,
  conduct: "Respectful",
  interest: "Reading",
  teacherRemark: "Keep up the hard work.",
  promotionStatus: "Promoted to Basic 6",
  admissionNumber: "ADM-101",
  feeStatus: "PART_PAID",
  feeArrears: 150,
  totalScore: 245,
  averageScore: 81.7,
  classPosition: "2nd",
  levelPosition: "7th",
  levelSize: 125,
  levelGroupName: "Primary 5",
  aggregate: 7,
  subjects: [
    {
      id: "sub-1",
      name: "Mathematics",
      classScore: 42,
      examScore: 45,
      totalScore: 87,
      grade: 1,
      remark: "Advance",
      subjectPosition: "1st",
      levelSubjectPosition: "4th",
    },
    {
      id: "sub-2",
      name: "English Language",
      classScore: 38,
      examScore: 40,
      totalScore: 78,
      grade: 2,
      remark: "Proficient",
      subjectPosition: "3rd",
      levelSubjectPosition: "9th",
    },
    {
      id: "sub-3",
      name: "Science",
      classScore: 39,
      examScore: 41,
      totalScore: 80,
      grade: 1,
      remark: "Advance",
      subjectPosition: "2nd",
      levelSubjectPosition: "6th",
    },
  ],
};

const baseSettings: SchoolSettings = {
  ...DEFAULT_SETTINGS,
  schoolName: "Heritage Academy",
  className: "Basic 5",
  schoolType: "PRIVATE",
  level: "PRIMARY",
  term: "Third Term",
  privateFeeItems: [
    { id: "slot-1", label: "Tuition Fee", amount: 650, cycle: "Per Term", enabled: true },
    { id: "slot-2", label: "School Bus", amount: 180, cycle: "Per Month", enabled: false },
    { id: "slot-3", label: "ICT Practical", amount: 75, cycle: "Per Term", enabled: true },
  ],
  showFeeSchedule: true,
  showStudentFeeArrearsOnReport: true,
};

const TEMPLATES = [
  { name: "OriginalTemplate", Component: OriginalTemplate },
  { name: "ClassicTemplate", Component: ClassicTemplate },
  { name: "ModernTemplate", Component: ModernTemplate },
  { name: "MinimalTemplate", Component: MinimalTemplate },
  { name: "ExecutiveTemplate", Component: ExecutiveTemplate },
  { name: "HeritageTemplate", Component: HeritageTemplate },
  { name: "ScholarTemplate", Component: ScholarTemplate },
] as const;

describe("Report Templates — Position Toggles, Private Fee Slots & Custom Colors", () => {
  it.each(TEMPLATES)(
    "$name renders enabled custom fee slots, hides disabled slots, and shows arrears when enabled",
    ({ Component }) => {
      render(<Component student={baseStudent} settings={baseSettings} printMode="color" />);

      expect(screen.getByText(/Tuition Fee/i)).toBeInTheDocument();
      expect(screen.getByText(/ICT Practical/i)).toBeInTheDocument();
      expect(screen.queryByText(/School Bus/i)).not.toBeInTheDocument();
      expect(screen.getByText(/150\.00/)).toBeInTheDocument();
    },
  );

  it.each(TEMPLATES)(
    "$name hides overall class position when showClassPosition is false while preserving subject position",
    ({ Component }) => {
      const settings: SchoolSettings = {
        ...baseSettings,
        showClassPosition: false,
        showSubjectPosition: true,
      };
      render(<Component student={baseStudent} settings={settings} printMode="color" />);

      // Overall classPosition is 2nd; Science subjectPosition is also 2nd, so check explicit position labels/header
      expect(screen.queryByText(/^Position in Class:$/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/^Position:$/i)).not.toBeInTheDocument();
      // Subject positions column should still render 1st and 3rd
      expect(screen.getByText("1st")).toBeInTheDocument();
      expect(screen.getByText("3rd")).toBeInTheDocument();
    },
  );

  it.each(TEMPLATES)(
    "$name hides subject position column when showSubjectPosition is false while keeping class position",
    ({ Component }) => {
      const settings: SchoolSettings = {
        ...baseSettings,
        showClassPosition: true,
        showSubjectPosition: false,
      };
      render(<Component student={baseStudent} settings={settings} printMode="color" />);

      // Subject positions 1st / 3rd should not appear, while overall classPosition 2nd should appear
      expect(screen.queryByText("1st")).not.toBeInTheDocument();
      expect(screen.queryByText("3rd")).not.toBeInTheDocument();
      expect(screen.getAllByText("2nd").length).toBeGreaterThanOrEqual(1);
    },
  );

  it.each(TEMPLATES)(
    "$name hides fee schedule completely when showFeeSchedule is false",
    ({ Component }) => {
      const settings: SchoolSettings = {
        ...baseSettings,
        showFeeSchedule: false,
      };
      render(<Component student={baseStudent} settings={settings} printMode="color" />);

      expect(screen.queryByText(/Tuition Fee/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/ICT Practical/i)).not.toBeInTheDocument();
    },
  );

  it.each(TEMPLATES)(
    "$name applies custom school colors in color mode and switches cleanly to B&W when printMode is bw",
    ({ Component }) => {
      const customSettings: SchoolSettings = {
        ...baseSettings,
        useCustomTemplateColor: true,
        primaryColor: "#881337",
        accentColor: "#d97706",
      };

      const { container: colorContainer } = render(
        <Component student={baseStudent} settings={customSettings} printMode="color" />,
      );
      expect(colorContainer.innerHTML).toMatch(/#881337|#620e28|rgb\(136,\s*19,\s*55\)/i);

      const { container: bwContainer } = render(
        <Component student={baseStudent} settings={customSettings} printMode="bw" />,
      );
      expect(bwContainer.innerHTML).not.toMatch(/#881337|#620e28|rgb\(136,\s*19,\s*55\)/i);
    },
  );

  it.each(TEMPLATES)(
    "$name leaves school logo area blank without placeholder text when logoUrl is empty",
    ({ Component }) => {
      render(
        <Component student={baseStudent} settings={{ ...baseSettings, logoUrl: "" }} printMode="color" />,
      );

      expect(screen.queryByText(/^No Logo$/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/^LOGO$/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/^Crest$/i)).not.toBeInTheDocument();
    },
  );

  it.each([
    { name: "ExecutiveTemplate", Component: ExecutiveTemplate },
    { name: "HeritageTemplate", Component: HeritageTemplate },
    { name: "ScholarTemplate", Component: ScholarTemplate },
  ])(
    "$name balances light B&W headers with crisp #111827 accent badges",
    ({ Component }) => {
      const { container } = render(
        <Component student={baseStudent} settings={baseSettings} printMode="bw" />,
      );

      // Light banner or table-header surface instead of solid black toner slabs
      expect(container.innerHTML).toMatch(/rgb\(243,\s*244,\s*246\)|rgb\(229,\s*231,\s*235\)|#f3f4f6|#e5e7eb/i);
      // High-contrast #111827 ink for compact Position/Aggregate/title badges
      expect(container.innerHTML).toMatch(/rgb\(17,\s*24,\s*39\)|#111827/i);
    },
  );

  it("ScholarTemplate renders proportional mastery bars and hides class/exam columns in MOCK mode", () => {
    render(
      <ScholarTemplate
        student={baseStudent}
        settings={{ ...baseSettings, examType: "MOCK" }}
        printMode="color"
      />,
    );

    expect(screen.getByText(/Mock Assessment/i)).toBeInTheDocument();
    expect(screen.queryByText(/Class \(30\)/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Score & Mastery/i)).toBeInTheDocument();
  });

  it.each(TEMPLATES)(
    "$name renders combined 'both' rank and roll format cleanly in Color and B&W without breaking single-ordinal subject Pos.",
    ({ Component }) => {
      const bothSettings: SchoolSettings = {
        ...baseSettings,
        classSize: 42,
        rankingScope: "both",
        useLevelSubjectPosition: false,
      };

      const { unmount } = render(
        <Component student={baseStudent} settings={bothSettings} printMode="color" />,
      );

      expect(screen.getAllByText("2nd (7th in Primary 5)").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/42 \(125 in Primary 5\)/).length).toBeGreaterThanOrEqual(1);
      // Within-class subject positions remain single ordinals by default under "both"
      expect(screen.getByText("1st")).toBeInTheDocument();
      expect(screen.queryByText("4th")).not.toBeInTheDocument();
      unmount();

      render(
        <Component
          student={baseStudent}
          settings={{ ...bothSettings, useLevelSubjectPosition: true }}
          printMode="bw"
        />,
      );
      expect(screen.getAllByText("2nd (7th in Primary 5)").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("4th")).toBeInTheDocument();
      expect(screen.queryByText("1st")).not.toBeInTheDocument();
    },
  );

  it.each(TEMPLATES)(
    "$name renders 'level' overall rank, roll, and level-wide subject Pos. cleanly",
    ({ Component }) => {
      const levelSettings: SchoolSettings = {
        ...baseSettings,
        classSize: 42,
        rankingScope: "level",
      };

      render(<Component student={baseStudent} settings={levelSettings} printMode="color" />);

      expect(screen.getAllByText("7th (Primary 5)").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/125 \(Primary 5\)/).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("4th")).toBeInTheDocument();
      expect(screen.getByText("9th")).toBeInTheDocument();
      expect(screen.queryByText("1st")).not.toBeInTheDocument();
    },
  );

  it.each(TEMPLATES)(
    "$name falls back to class rank and classSize when level fields are absent",
    ({ Component }) => {
      const ungroupedStudent: ProcessedStudent = {
        ...baseStudent,
        levelPosition: undefined,
        levelSize: undefined,
        levelGroupName: undefined,
        subjects: baseStudent.subjects.map((sub) => ({
          ...sub,
          levelSubjectPosition: undefined,
        })),
      };

      render(
        <Component
          student={ungroupedStudent}
          settings={{ ...baseSettings, classSize: 38, rankingScope: "both" }}
          printMode="color"
        />,
      );

      expect(screen.getAllByText("2nd").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/38/).length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByText(/Primary 5/)).not.toBeInTheDocument();
    },
  );

  it.each([
    { name: "OriginalTemplate", Component: OriginalTemplate, variant: "original" },
    { name: "ClassicTemplate", Component: ClassicTemplate, variant: "classic" },
    { name: "ExecutiveTemplate", Component: ExecutiveTemplate, variant: "executive" },
    { name: "ModernTemplate", Component: ModernTemplate, variant: "modern" },
    { name: "ScholarTemplate", Component: ScholarTemplate, variant: "scholar" },
  ] as const)(
    "$name renders a non-interactive decorative page frame ($variant) that adapts to custom colors and B&W",
    ({ Component, variant }) => {
      const customSettings: SchoolSettings = {
        ...baseSettings,
        useCustomTemplateColor: true,
        primaryColor: "#881337",
        accentColor: "#d97706",
      };

      const { container: colorContainer, unmount } = render(
        <Component student={baseStudent} settings={customSettings} printMode="color" />,
      );
      const colorFrame = colorContainer.querySelector(
        `[data-template-frame="${variant}"]`,
      ) as HTMLElement | null;
      expect(colorFrame).toBeInTheDocument();
      expect(colorFrame).toHaveAttribute("aria-hidden", "true");
      expect(colorFrame).toHaveClass("pointer-events-none");
      expect(colorFrame?.outerHTML).toMatch(
        /#881337|#620e28|#c995a5|rgb\(136,\s*19,\s*55\)|rgb\(98,\s*14,\s*40\)|rgb\(201,\s*149,\s*165\)/i,
      );
      expect(colorFrame?.outerHTML).toMatch(/#d97706|rgb\(217,\s*119,\s*6\)/i);
      unmount();

      const { container: bwContainer } = render(
        <Component student={baseStudent} settings={customSettings} printMode="bw" />,
      );
      const bwFrame = bwContainer.querySelector(
        `[data-template-frame="${variant}"]`,
      ) as HTMLElement | null;
      expect(bwFrame).toBeInTheDocument();
      expect(bwFrame?.outerHTML).not.toMatch(
        /#881337|#620e28|#c995a5|#d97706|rgb\(136,\s*19,\s*55\)|rgb\(98,\s*14,\s*40\)|rgb\(201,\s*149,\s*165\)|rgb\(217,\s*119,\s*6\)/i,
      );
      expect(bwFrame?.outerHTML).not.toContain("text-red-");
    },
  );

  it.each([
    { name: "OriginalTemplate", Component: OriginalTemplate, variant: "original" },
    { name: "ClassicTemplate", Component: ClassicTemplate, variant: "classic" },
    { name: "ModernTemplate", Component: ModernTemplate, variant: "modern" },
  ] as const)(
    "$name preserves default frame hues when useCustomTemplateColor is false even if accentColor is set",
    ({ Component, variant }) => {
      const defaultColorSettings: SchoolSettings = {
        ...baseSettings,
        useCustomTemplateColor: false,
        primaryColor: "#881337",
        accentColor: "#d97706",
      };

      const { container } = render(
        <Component student={baseStudent} settings={defaultColorSettings} printMode="color" />,
      );
      const frame = container.querySelector(
        `[data-template-frame="${variant}"]`,
      ) as HTMLElement | null;
      expect(frame).toBeInTheDocument();
      expect(frame?.outerHTML).not.toMatch(/#881337|#d97706|rgb\(136,\s*19,\s*55\)|rgb\(217,\s*119,\s*6\)/i);
    },
  );

  it("MinimalTemplate keeps an open borderless canvas without a page frame", () => {
    const { container } = render(
      <MinimalTemplate student={baseStudent} settings={baseSettings} printMode="color" />,
    );
    expect(container.querySelector("[data-template-frame]")).not.toBeInTheDocument();
  });
});
