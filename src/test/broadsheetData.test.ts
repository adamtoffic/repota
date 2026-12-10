import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProcessedStudent, SchoolSettings, StudentRecord } from "../types";
import { processStudent } from "../utils/gradeCalculator";
import { combineClassDatasets, type CombineStreamInput } from "../utils/levelRanking";
import {
  abbreviateSubjectName,
  buildCombinedBroadsheetModel,
  buildSingleClassBroadsheetModel,
  paginateBroadsheetRows,
  resolveBroadsheetDensity,
  type BroadsheetStudentRow,
} from "../utils/broadsheetData";
import {
  clearPendingCombinedBroadsheet,
  getPendingCombinedBroadsheet,
  setPendingCombinedBroadsheet,
} from "../utils/broadsheetSession";
import { generateLandscapeBroadsheetPdfFile } from "../utils/pdfPrint";

function makeSettings(overrides: Partial<SchoolSettings> = {}): SchoolSettings {
  return {
    schoolName: "Accra Ridge JHS",
    className: "JHS 2A",
    academicYear: "2025/2026",
    term: "First Term",
    level: "JHS",
    schoolType: "STANDARD",
    classScoreMax: 30,
    examScoreMax: 70,
    defaultSubjects: [
      "English Language",
      "Mathematics",
      "Integrated Science",
      "Social Studies",
      "RME",
      "Computing",
    ],
    examType: "TERMLY",
    ...overrides,
  };
}

function makeProcessedStudent(
  id: string,
  name: string,
  scores: Record<string, [number, number]>,
  settings: SchoolSettings,
  gender: "Male" | "Female" = "Female",
): ProcessedStudent {
  const raw: StudentRecord = {
    id,
    name,
    className: settings.className ?? "JHS 2A",
    gender,
    subjects: Object.entries(scores).map(([subjectName, [classScore, examScore]], idx) => ({
      id: `${id}-sub-${idx}`,
      name: subjectName,
      classScore,
      examScore,
    })),
  };
  return processStudent(raw, settings.level);
}

function makeScoreMap(
  subjects: string[],
  perSubjectTotal: number,
  overrides: Record<string, [number, number]> = {},
): Record<string, [number, number]> {
  const cls = Math.min(30, Math.round(perSubjectTotal * 0.3));
  const exm = Math.max(0, perSubjectTotal - cls);
  const result: Record<string, [number, number]> = {};
  for (const name of subjects) {
    result[name] = overrides[name] ?? [cls, exm];
  }
  return result;
}

describe("broadsheetData", () => {
  it("abbreviates known GES subjects and preserves short names when not compacting", () => {
    expect(abbreviateSubjectName("Mathematics", false)).toEqual({
      shortLabel: "Mathematics",
      isAbbreviated: false,
    });
    expect(abbreviateSubjectName("Mathematics", true)).toEqual({
      shortLabel: "MATH",
      isAbbreviated: true,
    });
    expect(abbreviateSubjectName("Religious & Moral Education", false)).toEqual({
      shortLabel: "RME",
      isAbbreviated: true,
    });
    expect(abbreviateSubjectName("Our World, Our People", true)).toEqual({
      shortLabel: "OWOP",
      isAbbreviated: true,
    });
    expect(abbreviateSubjectName("Our World Our People (OWOP)", true)).toEqual({
      shortLabel: "OWOP",
      isAbbreviated: true,
    });
    expect(abbreviateSubjectName("Basic Design & Technology", true)).toEqual({
      shortLabel: "BDT",
      isAbbreviated: true,
    });
  });

  it("disambiguates colliding subject abbreviations cleanly", () => {
    const settings = makeSettings({
      defaultSubjects: [
        "English Language",
        "Literature in English",
        "Literacy",
        "Mathematics",
        "Social Studies",
        "Science",
        "Computing",
      ],
    });
    const students = [
      makeProcessedStudent(
        "s1",
        "Ama Mensah",
        makeScoreMap(settings.defaultSubjects, 75),
        settings,
      ),
    ];

    const model = buildSingleClassBroadsheetModel(students, settings);
    const labels = model.subjectColumns.map((c) => c.shortLabel);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).toContain("LIT");
    expect(labels).toContain("LIT2");
    expect(model.hasAbbreviatedHeaders).toBe(true);
  });

  it("resolves density tiers across 6, 9, 12, and 15 subjects for single and combined scopes", () => {
    expect(resolveBroadsheetDensity(6, false)).toBe("comfortable");
    expect(resolveBroadsheetDensity(9, false)).toBe("compact");
    expect(resolveBroadsheetDensity(12, false)).toBe("compact");
    expect(resolveBroadsheetDensity(15, false)).toBe("dense");

    expect(resolveBroadsheetDensity(6, true)).toBe("comfortable");
    expect(resolveBroadsheetDensity(9, true)).toBe("compact");
    expect(resolveBroadsheetDensity(12, true)).toBe("dense");
    expect(resolveBroadsheetDensity(15, true)).toBe("dense");
  });

  it("builds single-class broadsheet ranked by averageScore, excluding pending students from ranks and averages", () => {
    const settings = makeSettings();
    const s1 = makeProcessedStudent(
      "s1",
      "Kofi Boateng",
      makeScoreMap(settings.defaultSubjects, 85),
      settings,
      "Male",
    );
    const s2 = makeProcessedStudent(
      "s2",
      "Abena Osei",
      makeScoreMap(settings.defaultSubjects, 85),
      settings,
    );
    const s3 = makeProcessedStudent(
      "s3",
      "Yaw Owusu",
      makeScoreMap(settings.defaultSubjects, 60),
      settings,
      "Male",
    );
    const pending = makeProcessedStudent(
      "s4",
      "Pending Pupil",
      {
        ...makeScoreMap(settings.defaultSubjects, 90),
        Computing: [0, 0],
      },
      settings,
    );

    const model = buildSingleClassBroadsheetModel([pending, s3, s1, s2], settings);

    expect(model.scope).toBe("class");
    expect(model.rows.map((r) => [r.name, r.rankLabel, r.rankNumber])).toEqual([
      ["Abena Osei", "1st", 1],
      ["Kofi Boateng", "1st", 1],
      ["Yaw Owusu", "3rd", 3],
      ["Pending Pupil", "Pending", null],
    ]);
    expect(model.rows[3].subjectTotals.Computing).toBeNull();
    expect(model.summary.totalStudents).toBe(4);
    expect(model.summary.gradedStudents).toBe(3);
    expect(model.summary.pendingStudents).toBe(1);
    // Average across the 3 graded students: (85 + 85 + 60) / 3 = 76.7
    expect(model.summary.averageScore).toBe(76.7);
    expect(model.summary.passRate).toBe(100);
    expect(model.summary.excellenceRate).toBe(67);

    const readyOnly = buildSingleClassBroadsheetModel([pending, s3, s1, s2], settings, {
      filter: "ready",
    });
    expect(readyOnly.rows.map((r) => r.name)).toEqual(["Abena Osei", "Kofi Boateng", "Yaw Owusu"]);
  });

  it("supports Aggregate-first ranking (CSSPS tie-break) on JHS/SHS and ignores it on KG/PRIMARY", () => {
    const jhsSettings = makeSettings({ level: "JHS" });
    // Student A: 6 subjects = 90*4 + 80*2 -> agg 6 (all grade 1), avg 86.67, rawTotal 520
    const studentA = makeProcessedStudent(
      "a",
      "Kwame A",
      makeScoreMap(jhsSettings.defaultSubjects, 90, {
        RME: [24, 56], // 80 (grade 2) -> agg = 1*4 + 2 + 1 = 7! Let's make RME 90 and Computing 80 -> 90*5+80=530, wait:
      }),
      jhsSettings,
      "Male",
    );
    // Let's craft explicit scores for clear agg vs average divergence:
    // Student HighAvgButWorseAgg: 4 cores at 68 (grade 4 -> 16) + 2 electives at 100 (grade 1 -> 2) => agg = 18, avg = 78.67
    const highAvgWorseAgg = makeProcessedStudent(
      "s-avg",
      "Akua HighAvg",
      {
        "English Language": [20, 48], // 68 -> 4
        Mathematics: [20, 48], // 68 -> 4
        "Integrated Science": [20, 48], // 68 -> 4
        "Social Studies": [20, 48], // 68 -> 4
        RME: [30, 70], // 100 -> 1
        Computing: [30, 70], // 100 -> 1
      },
      jhsSettings,
    );
    // Student BetterAggLowerAvg: 4 cores at 80 (grade 2 -> 8) + 2 electives at 70 (grade 3 -> 6) => agg = 14, avg = 76.67
    const betterAggLowerAvg = makeProcessedStudent(
      "s-agg",
      "Esi BetterAgg",
      {
        "English Language": [24, 56], // 80 -> 2
        Mathematics: [24, 56], // 80 -> 2
        "Integrated Science": [24, 56], // 80 -> 2
        "Social Studies": [24, 56], // 80 -> 2
        RME: [21, 49], // 70 -> 3
        Computing: [21, 49], // 70 -> 3
      },
      jhsSettings,
    );
    expect(studentA.aggregate).toBe(7);

    const byAverage = buildSingleClassBroadsheetModel(
      [highAvgWorseAgg, betterAggLowerAvg],
      jhsSettings,
      { rankBy: "average" },
    );
    expect(byAverage.effectiveRankBy).toBe("average");
    expect(byAverage.rows.map((r) => r.name)).toEqual(["Akua HighAvg", "Esi BetterAgg"]);

    const byAggregate = buildSingleClassBroadsheetModel(
      [highAvgWorseAgg, betterAggLowerAvg],
      jhsSettings,
      { rankBy: "aggregate" },
    );
    expect(byAggregate.effectiveRankBy).toBe("aggregate");
    expect(byAggregate.rows.map((r) => [r.name, r.rankLabel])).toEqual([
      ["Esi BetterAgg", "1st"],
      ["Akua HighAvg", "2nd"],
    ]);

    const primarySettings = makeSettings({
      level: "PRIMARY",
      defaultSubjects: [
        "English Language",
        "Mathematics",
        "Science",
        "OWOP",
        "RME",
        "Creative Arts",
      ],
    });
    const p1 = makeProcessedStudent(
      "p1",
      "Kofi Primary",
      makeScoreMap(primarySettings.defaultSubjects, 78),
      primarySettings,
    );
    const primaryModel = buildSingleClassBroadsheetModel([p1], primarySettings, {
      rankBy: "aggregate",
    });
    expect(primaryModel.supportsAggregateRanking).toBe(false);
    expect(primaryModel.effectiveRankBy).toBe("average");
    expect(primaryModel.showAggregateColumn).toBe(true);

    const kgSettings = makeSettings({ level: "KG" });
    const kgModel = buildSingleClassBroadsheetModel([], kgSettings, { rankBy: "aggregate" });
    expect(kgModel.showAggregateColumn).toBe(false);
    expect(kgModel.effectiveRankBy).toBe("average");
  });

  it("builds combined broadsheet model with stream columns and live rankBy re-ranking", () => {
    const sA = makeSettings({ className: "JHS 1A" });
    const sB = makeSettings({ className: "JHS 1B" });

    const streams: CombineStreamInput[] = [
      {
        streamId: "1a",
        streamName: "JHS 1A",
        settings: sA,
        source: "file",
        students: [
          {
            id: "a1",
            name: "Akua HighAvg",
            className: "JHS 1A",
            gender: "Female",
            subjects: Object.entries({
              "English Language": [20, 48],
              Mathematics: [20, 48],
              "Integrated Science": [20, 48],
              "Social Studies": [20, 48],
              RME: [30, 70],
              Computing: [30, 70],
            }).map(([name, [classScore, examScore]], i) => ({
              id: `a1-${i}`,
              name,
              classScore,
              examScore,
            })),
          },
        ],
      },
      {
        streamId: "1b",
        streamName: "JHS 1B",
        settings: sB,
        source: "file",
        students: [
          {
            id: "b1",
            name: "Esi BetterAgg",
            className: "JHS 1B",
            gender: "Female",
            subjects: Object.entries({
              "English Language": [24, 56],
              Mathematics: [24, 56],
              "Integrated Science": [24, 56],
              "Social Studies": [24, 56],
              RME: [21, 49],
              Computing: [21, 49],
            }).map(([name, [classScore, examScore]], i) => ({
              id: `b1-${i}`,
              name,
              classScore,
              examScore,
            })),
          },
        ],
      },
    ];

    const combined = combineClassDatasets(streams, { rankBy: "average" });
    const modelAvg = buildCombinedBroadsheetModel(combined, {
      groupLabel: "JHS 1",
      rankBy: "average",
    });
    expect(modelAvg.scope).toBe("combined");
    expect(modelAvg.streamNames).toEqual(["JHS 1A", "JHS 1B"]);
    expect(modelAvg.rows.map((r) => [r.name, r.streamName, r.classPosition, r.rankLabel])).toEqual([
      ["Akua HighAvg", "JHS 1A", "1st", "1st"],
      ["Esi BetterAgg", "JHS 1B", "1st", "2nd"],
    ]);

    const modelAgg = buildCombinedBroadsheetModel(combined, {
      groupLabel: "JHS 1",
      rankBy: "aggregate",
    });
    expect(modelAgg.effectiveRankBy).toBe("aggregate");
    expect(modelAgg.rows.map((r) => [r.name, r.rankLabel])).toEqual([
      ["Esi BetterAgg", "1st"],
      ["Akua HighAvg", "2nd"],
    ]);
  });

  it("paginates 1..100, 150, and 250 rows across all densities without single-page overflow or 1-row tails", () => {
    const makeDummyRows = (count: number): BroadsheetStudentRow[] =>
      Array.from({ length: count }, (_, idx) => ({
        rowKey: `row-${idx + 1}`,
        rankLabel: `${idx + 1}th`,
        rankNumber: idx + 1,
        name: `Student ${idx + 1}`,
        subjectTotals: {},
        totalScore: 500,
        averageScore: 70,
        aggregate: 12,
        isPending: false,
      }));

    const budgets = {
      comfortable: { firstOnly: 17, firstMulti: 23, middle: 26, last: 20 },
      compact: { firstOnly: 19, firstMulti: 25, middle: 28, last: 22 },
      dense: { firstOnly: 21, firstMulti: 27, middle: 30, last: 24 },
    } as const;

    expect(paginateBroadsheetRows([], "comfortable")).toEqual([]);

    const counts = [...Array.from({ length: 100 }, (_, i) => i + 1), 150, 250];
    for (const density of ["comfortable", "compact", "dense"] as const) {
      const b = budgets[density];
      for (const count of counts) {
        const rows = makeDummyRows(count);
        const pages = paginateBroadsheetRows(rows, density);
        const flattened = pages.flatMap((p) => p.rows);

        expect(flattened.map((r) => r.rowKey)).toEqual(rows.map((r) => r.rowKey));
        expect(pages[0].isFirstPage).toBe(true);
        expect(pages[pages.length - 1].isLastPage).toBe(true);

        pages.forEach((p, idx) => {
          expect(p.pageNumber).toBe(idx + 1);
          expect(p.totalPages).toBe(pages.length);
          expect(p.rows.length).toBeGreaterThan(0);
        });

        if (count <= b.firstOnly) {
          expect(pages.length).toBe(1);
        } else {
          // Critical: 18-23 (comfortable), 20-25 (compact), 22-27 (dense) MUST split to >=2 pages!
          expect(pages.length).toBeGreaterThanOrEqual(2);
          expect(pages[0].rows.length).toBeLessThanOrEqual(b.firstMulti);
          for (let i = 1; i < pages.length - 1; i++) {
            expect(pages[i].rows.length).toBeLessThanOrEqual(b.middle);
          }
          const lastRows = pages[pages.length - 1].rows.length;
          expect(lastRows).toBeLessThanOrEqual(b.last);
          expect(lastRows).toBeGreaterThanOrEqual(4);
        }
      }
    }
  });

  it("excludes incomplete TERMLY subject entries from Subject Mean & Pass Rate while keeping completed subjects", () => {
    const settings = makeSettings();
    const completeStudent = makeProcessedStudent(
      "s1",
      "Kofi Complete",
      makeScoreMap(settings.defaultSubjects, 80),
      settings,
      "Male",
    );
    // Pending student has completed English (90) and partial Computing (classScore=20, examScore=0)
    const partialStudent = makeProcessedStudent(
      "s2",
      "Ama Partial",
      {
        ...makeScoreMap(settings.defaultSubjects, 90),
        Computing: [20, 0],
      },
      settings,
      "Female",
    );

    const model = buildSingleClassBroadsheetModel([completeStudent, partialStudent], settings);
    const partialRow = model.rows.find((r) => r.name === "Ama Partial")!;
    expect(partialRow.isPending).toBe(true);
    expect(partialRow.incompleteSubjects?.Computing).toBe(true);
    expect(partialRow.incompleteSubjects?.["English Language"]).toBeUndefined();

    // Computing excludes Ama Partial's 20/0 partial entry -> mean 80, passRate 100%
    expect(model.summary.subjectStats.Computing).toEqual({
      subjectName: "Computing",
      meanScore: 80,
      passRate: 100,
      scoredCount: 1,
    });
    // English Language includes both students' completed scores -> mean (80+90)/2 = 85
    expect(model.summary.subjectStats["English Language"]).toEqual({
      subjectName: "English Language",
      meanScore: 85,
      passRate: 100,
      scoredCount: 2,
    });
  });
});

describe("broadsheetSession", () => {
  afterEach(() => {
    clearPendingCombinedBroadsheet();
  });

  it("stores, reads, and clears in-memory combined broadsheet handoff", () => {
    expect(getPendingCombinedBroadsheet()).toBeNull();
    const settings = makeSettings();
    const combined = combineClassDatasets([]);
    setPendingCombinedBroadsheet({
      groupLabel: "JHS 1",
      result: combined,
      headerSettings: settings,
      initialRankBy: "average",
    });

    expect(getPendingCombinedBroadsheet()?.groupLabel).toBe("JHS 1");
    clearPendingCombinedBroadsheet();
    expect(getPendingCombinedBroadsheet()).toBeNull();
  });
});

describe("generateLandscapeBroadsheetPdfFile", () => {
  const addPageMock = vi.fn();
  const addImageMock = vi.fn();
  const outputMock = vi.fn(() => new Blob(["%PDF-1.4"], { type: "application/pdf" }));
  const jsPdfCtorMock = vi.fn();
  const html2canvasMock = vi.fn();

  afterEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    addPageMock.mockReset();
    addImageMock.mockReset();
    outputMock.mockClear();
    jsPdfCtorMock.mockReset();
    html2canvasMock.mockReset();
  });

  it("throws cleanly when no broadsheet pages exist in the container", async () => {
    const emptyContainer = document.createElement("div");
    await expect(generateLandscapeBroadsheetPdfFile(emptyContainer)).rejects.toThrow(
      "No broadsheet pages found to export.",
    );
  });

  it("renders multi-page A4 landscape PDF and handles progress callbacks", async () => {
    vi.doMock("jspdf", () => ({
      jsPDF: class MockJsPdf {
        constructor(opts: unknown) {
          jsPdfCtorMock(opts);
        }
        addPage = addPageMock;
        addImage = addImageMock;
        output = outputMock;
      },
    }));

    vi.doMock("html2canvas-pro", () => ({
      default: html2canvasMock.mockImplementation(async () => {
        const canvas = document.createElement("canvas");
        canvas.width = 1123;
        canvas.height = 794;
        canvas.toDataURL = () => "data:image/jpeg;base64,AAAA";
        return canvas;
      }),
    }));

    const { generateLandscapeBroadsheetPdfFile: runExport } = await import("../utils/pdfPrint");

    const container = document.createElement("div");
    const page1 = document.createElement("section");
    page1.setAttribute("data-pdf-broadsheet-page", "true");
    const page2 = document.createElement("section");
    page2.setAttribute("data-pdf-broadsheet-page", "true");
    container.append(page1, page2);

    const progressEvents: Array<{ current: number; total: number }> = [];
    const file = await runExport(container, {
      filename: "JHS-1-combined-broadsheet.pdf",
      onProgress: (p) => progressEvents.push(p),
    });

    expect(file.name).toBe("JHS-1-combined-broadsheet.pdf");
    expect(file.type).toBe("application/pdf");
    expect(jsPdfCtorMock).toHaveBeenCalledWith({
      orientation: "landscape",
      unit: "mm",
      format: "a4",
      compress: true,
    });
    expect(addPageMock).toHaveBeenCalledTimes(1);
    expect(addPageMock).toHaveBeenCalledWith("a4", "landscape");
    expect(addImageMock).toHaveBeenCalledTimes(2);
    expect(progressEvents).toEqual([
      { current: 1, total: 2 },
      { current: 2, total: 2 },
    ]);
  });
});
