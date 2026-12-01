import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCombinedLevelCSVContent, exportCombinedLevelCSV } from "../utils/export";
import type { CombinedStudentRecord } from "../utils/levelRanking";

function makeCombinedStudent(
  overrides: Partial<CombinedStudentRecord> & Pick<CombinedStudentRecord, "id" | "name">,
): CombinedStudentRecord {
  return {
    className: "JHS 1A",
    gender: "Female",
    age: 13,
    subjects: [
      {
        id: "sub-1",
        name: "Mathematics",
        classScore: 24,
        examScore: 56,
        totalScore: 80,
        grade: 2,
        remark: "Higher",
      },
      {
        id: "sub-2",
        name: "English Language",
        classScore: 22,
        examScore: 50,
        totalScore: 72,
        grade: 3,
        remark: "High",
      },
    ],
    totalScore: 152,
    averageScore: 76,
    classPosition: "1st",
    aggregate: 12,
    entryKey: `stream::${overrides.id}::0`,
    sourceStreamId: "stream-a",
    sourceStreamName: "JHS 1A",
    isPending: false,
    isDemo: false,
    aggregateRawTotal: null,
    levelPosition: "1st",
    levelRankNumber: 1,
    ...overrides,
  };
}

describe("exportCombinedLevelCSV", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("throws when students are empty or filename is blank", () => {
    expect(() =>
      buildCombinedLevelCSVContent([], { mode: "summary" }),
    ).toThrow("No students to export");

    expect(() =>
      exportCombinedLevelCSV([makeCombinedStudent({ id: "1", name: "Ama" })], {
        mode: "summary",
        fileName: "   ",
      }),
    ).toThrow("Invalid filename");
  });

  it("sorts by Overall Pos without mutating input and escapes CSV formula prefixes", () => {
    const s3 = makeCombinedStudent({
      id: "3",
      name: "=HYPERLINK(\"http://bad\")",
      sourceStreamName: "JHS 1B",
      classPosition: "2nd",
      levelPosition: "3rd",
      levelRankNumber: 3,
      averageScore: 65,
      totalScore: 130,
      aggregate: 18,
    });
    const s1 = makeCombinedStudent({
      id: "1",
      name: "Mensah, Abena",
      sourceStreamName: "JHS 1A",
      classPosition: "1st",
      levelPosition: "1st",
      levelRankNumber: 1,
      averageScore: 85,
      totalScore: 170,
      aggregate: 9,
    });
    const sPending = makeCombinedStudent({
      id: "4",
      name: "Kofi Pending",
      sourceStreamName: "JHS 1B",
      classPosition: "Pending...",
      levelPosition: "Pending...",
      levelRankNumber: null,
      isPending: true,
      averageScore: 40,
      totalScore: 40,
      aggregate: null,
    });

    const input = [sPending, s3, s1];
    const csv = buildCombinedLevelCSVContent(input, {
      mode: "summary",
      subjectNames: ["Mathematics", "English Language"],
      examType: "TERMLY",
      level: "JHS",
    });

    // Input order untouched
    expect(input.map((s) => s.id)).toEqual(["4", "3", "1"]);

    const lines = csv.split("\n");
    expect(lines[0]).toBe(
      '"Overall Pos","Class","Class Pos","Name","Mathematics","English Language","Total","Average (%)","Aggregate"',
    );
    expect(lines[1]).toBe('"1st","JHS 1A","1st","Mensah, Abena","80","72","170","85","9"');
    expect(lines[2]).toContain('"\'=HYPERLINK(""http://bad"")"');
    expect(lines[3]).toContain('"Pending..."');
  });

  it("supports detailed mode for TERMLY (Class/Exam/Total) and MOCK (Total only) and triggers download", async () => {
    let capturedBlob: Blob | null = null;
    vi.spyOn(URL, "createObjectURL").mockImplementation((obj) => {
      capturedBlob = obj as Blob;
      return "blob:combined-csv";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const student = makeCombinedStudent({ id: "1", name: "Akosua" });

    expect(
      exportCombinedLevelCSV([student], {
        mode: "detailed",
        fileName: "JHS_1_Combined_Detailed",
        subjectNames: ["Mathematics", "English Language"],
        examType: "TERMLY",
        level: "JHS",
      }),
    ).toBe(true);

    expect(clickSpy).toHaveBeenCalledTimes(1);
    const termlyText = await capturedBlob!.text();
    const termlyLines = termlyText.split("\n");
    expect(termlyLines[0]).toBe(
      '"Overall Pos","Class","Class Pos","Name","Gender","Mathematics (Class)","Mathematics (Exam)","Mathematics (Total)","English Language (Class)","English Language (Exam)","English Language (Total)","Total","Average (%)","Aggregate"',
    );
    expect(termlyLines[1]).toBe(
      '"1st","JHS 1A","1st","Akosua","Female","24","56","80","22","50","72","152","76","12"',
    );

    const mockCsv = buildCombinedLevelCSVContent([student], {
      mode: "detailed",
      subjectNames: ["Mathematics"],
      examType: "MOCK",
      level: "JHS",
    });
    expect(mockCsv.split("\n")[0]).toBe(
      '"Overall Pos","Class","Class Pos","Name","Gender","Mathematics (Total)","Total","Average (%)","Aggregate"',
    );
  });
});
