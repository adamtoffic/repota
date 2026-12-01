import { describe, expect, it } from "vitest";
import type { SchoolSettings, StudentRecord } from "../types";
import { assignLevelPositions, combineClassDatasets, type CombineStreamInput } from "../utils/levelRanking";

function makeSettings(overrides: Partial<SchoolSettings> = {}): SchoolSettings {
  return {
    schoolName: "Ghana Model JHS",
    className: "JHS 1A",
    academicYear: "2025/2026",
    term: "First Term",
    level: "JHS",
    schoolType: "STANDARD",
    classScoreMax: 30,
    examScoreMax: 70,
    defaultSubjects: [
      "English Language",
      "Mathematics",
      "Science",
      "Social Studies",
      "RME",
      "Computing",
    ],
    examType: "TERMLY",
    ...overrides,
  };
}

function makeStudent(
  id: string,
  name: string,
  scores: Record<string, [number, number]>,
  overrides: Partial<StudentRecord> = {},
): StudentRecord {
  return {
    id,
    name,
    className: "JHS 1A",
    gender: "Female",
    subjects: Object.entries(scores).map(([subjectName, [classScore, examScore]], idx) => ({
      id: `${id}-sub-${idx}`,
      name: subjectName,
      classScore,
      examScore,
    })),
    ...overrides,
  };
}

function makeFullScores(base: number): Record<string, [number, number]> {
  const cls = Math.min(30, Math.round(base * 0.3));
  const exm = Math.max(0, base - cls);
  return {
    "English Language": [cls, exm],
    Mathematics: [cls, exm],
    Science: [cls, exm],
    "Social Studies": [cls, exm],
    RME: [cls, exm],
    Computing: [cls, exm],
  };
}

describe("combineClassDatasets & assignLevelPositions", () => {
  it("hard-blocks incompatible schoolLevel and mixed examType streams", () => {
    const jhsStream: CombineStreamInput = {
      streamId: "s-jhs",
      streamName: "JHS 1A",
      source: "file",
      settings: makeSettings({ level: "JHS", className: "JHS 1A" }),
      students: [makeStudent("j1", "Ama", makeFullScores(80))],
    };
    const primaryStream: CombineStreamInput = {
      streamId: "s-pri",
      streamName: "Class 6",
      source: "file",
      settings: makeSettings({ level: "PRIMARY", className: "Class 6" }),
      students: [makeStudent("p1", "Kojo", makeFullScores(80), { className: "Class 6" })],
    };

    const mixedLevel = combineClassDatasets([jhsStream, primaryStream], {
      proceedWithWarnings: true,
    });
    expect(mixedLevel.isBlocked).toBe(true);
    expect(mixedLevel.hardBlocks.map((b) => b.code)).toContain("MIXED_SCHOOL_LEVEL");
    expect(mixedLevel.rankedStudents).toEqual([]);

    const mockStream: CombineStreamInput = {
      streamId: "s-mock",
      streamName: "JHS 1B",
      source: "file",
      settings: makeSettings({
        level: "JHS",
        className: "JHS 1B",
        examType: "MOCK",
        classScoreMax: 0,
        examScoreMax: 100,
      }),
      students: [makeStudent("m1", "Yaw", makeFullScores(75), { className: "JHS 1B" })],
    };

    const mixedExam = combineClassDatasets([jhsStream, mockStream], {
      proceedWithWarnings: true,
    });
    expect(mixedExam.isBlocked).toBe(true);
    expect(mixedExam.hardBlocks.map((b) => b.code)).toContain("MIXED_EXAM_TYPE");
  });

  it("gates term, academic year, and grading weight mismatches behind proceedWithWarnings", () => {
    const streamA: CombineStreamInput = {
      streamId: "a",
      streamName: "JHS 1A",
      source: "file",
      settings: makeSettings({
        className: "JHS 1A",
        academicYear: "2025/2026",
        term: "First Term",
        classScoreMax: 30,
        examScoreMax: 70,
      }),
      students: [makeStudent("a1", "Abena", makeFullScores(85))],
    };
    const streamB: CombineStreamInput = {
      streamId: "b",
      streamName: "JHS 1B",
      source: "file",
      settings: makeSettings({
        className: "JHS 1B",
        academicYear: "2024/2025",
        term: "Second Term",
        classScoreMax: 40,
        examScoreMax: 60,
      }),
      students: [makeStudent("b1", "Kwame", makeFullScores(90), { className: "JHS 1B", gender: "Male" })],
    };

    const gated = combineClassDatasets([streamA, streamB]);
    expect(gated.requiresConfirmation).toBe(true);
    expect(gated.isBlocked).toBe(true);
    expect(gated.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["MIXED_ACADEMIC_YEAR", "MIXED_TERM", "MIXED_WEIGHTS"]),
    );
    expect(gated.rankedStudents).toEqual([]);

    const confirmed = combineClassDatasets([streamA, streamB], { proceedWithWarnings: true });
    expect(confirmed.isBlocked).toBe(false);
    expect(confirmed.rankedStudents.map((s) => s.name)).toEqual(["Kwame", "Abena"]);
    expect(confirmed.rankedStudents.map((s) => s.levelPosition)).toEqual(["1st", "2nd"]);
  });

  it("evaluates isStudentPending per source class, handles competition ties, and excludes pending from numbering", () => {
    const streamA: CombineStreamInput = {
      streamId: "a",
      streamName: "JHS 1A",
      source: "workspace",
      settings: makeSettings({
        className: "JHS 1A",
        defaultSubjects: ["English Language", "Maths", "Science", "Social", "R.M.E.", "Computing"],
      }),
      students: [
        makeStudent("a1", "Esi Tie", {
          "English Language": [27, 63],
          Maths: [27, 63],
          Science: [27, 63],
          Social: [27, 63],
          "R.M.E.": [27, 63],
          Computing: [27, 63],
        }),
        makeStudent("a2", "Kofi Pending", {
          "English Language": [25, 60],
          Maths: [25, 60],
          Science: [25, 60],
          Social: [25, 60],
          "R.M.E.": [25, 60],
          // Missing Computing from streamA's 6 defaultSubjects -> pending!
        }),
      ],
    };

    const streamB: CombineStreamInput = {
      streamId: "b",
      streamName: "JHS 1B",
      source: "file",
      settings: makeSettings({
        className: "JHS 1B",
        defaultSubjects: [
          "English Language",
          "Mathematics",
          "Science",
          "Social Studies",
          "RME",
          "Computing",
          "French",
        ],
      }),
      students: [
        makeStudent(
          "b1",
          "Akua Tie",
          {
            "English Language": [27, 63],
            Mathematics: [27, 63],
            Science: [27, 63],
            "Social Studies": [27, 63],
            RME: [27, 63],
            Computing: [27, 63],
            French: [27, 63],
          },
          { className: "JHS 1B" },
        ),
        makeStudent(
          "b2",
          "Yaw Third",
          {
            "English Language": [24, 56],
            Mathematics: [24, 56],
            Science: [24, 56],
            "Social Studies": [24, 56],
            RME: [24, 56],
            Computing: [24, 56],
            French: [24, 56],
          },
          { className: "JHS 1B", gender: "Male" },
        ),
      ],
    };

    const snapshotBefore = JSON.stringify([streamA, streamB]);
    const result = combineClassDatasets([streamA, streamB]);
    // Input immutability
    expect(JSON.stringify([streamA, streamB])).toBe(snapshotBefore);

    const byId = new Map(result.rankedStudents.map((s) => [s.id, s]));
    expect(byId.get("a1")?.levelPosition).toBe("1st");
    expect(byId.get("b1")?.levelPosition).toBe("1st");
    expect(byId.get("b2")?.levelPosition).toBe("3rd");
    expect(byId.get("a2")?.isPending).toBe(true);
    expect(byId.get("a2")?.levelPosition).toBe("Pending...");
    expect(byId.get("a2")?.levelRankNumber).toBeNull();
    expect(result.subjectAlignment.autoMergedCount).toBe(3); // Maths, Social, R.M.E.
  });

  it("supports Aggregate-first ranking for JHS/SHS and ignores it for Primary/KG", () => {
    // Student A: slightly lower average (74) but stronger best-6 core+elective aggregate (12)
    // Student B: slightly higher average (76) but weaker best-6 aggregate (18)
    const jhsA = makeStudent("a", "Strong Core", {
      "English Language": [27, 63], // 90 -> 1
      Mathematics: [27, 63], // 90 -> 1
      Science: [27, 63], // 90 -> 1
      "Social Studies": [24, 56], // 80 -> 2
      RME: [24, 56], // 80 -> 2
      Computing: [24, 56], // 80 -> 2
      French: [5, 5], // 10 -> 9 (7th subject, not in aggregate; avg = 74.29, agg = 9)
    });
    const jhsB = makeStudent("b", "Balanced Avg", {
      "English Language": [23, 52], // 75 -> 3
      Mathematics: [23, 52], // 75 -> 3
      Science: [23, 52], // 75 -> 3
      "Social Studies": [23, 52], // 75 -> 3
      RME: [23, 52], // 75 -> 3
      Computing: [23, 52], // 75 -> 3
      French: [25, 57], // 82 -> 2 (avg = 76.00, agg = 17)
    });

    const jhsStream: CombineStreamInput = {
      streamId: "jhs",
      streamName: "JHS 3A",
      source: "file",
      settings: makeSettings({
        className: "JHS 3A",
        defaultSubjects: [
          "English Language",
          "Mathematics",
          "Science",
          "Social Studies",
          "RME",
          "Computing",
          "French",
        ],
      }),
      students: [jhsA, jhsB],
    };

    const byAverage = combineClassDatasets([jhsStream], { rankBy: "average" });
    expect(byAverage.rankedStudents.map((s) => s.id)).toEqual(["b", "a"]);

    const byAggregate = combineClassDatasets([jhsStream], { rankBy: "aggregate" });
    expect(byAggregate.effectiveRankBy).toBe("aggregate");
    expect(byAggregate.rankedStudents.map((s) => s.id)).toEqual(["a", "b"]);
    expect(byAggregate.rankedStudents.map((s) => s.levelPosition)).toEqual(["1st", "2nd"]);

    // Primary ignores rankBy: "aggregate"
    const primaryStream: CombineStreamInput = {
      streamId: "pri",
      streamName: "Class 6A",
      source: "file",
      settings: makeSettings({ level: "PRIMARY", className: "Class 6A" }),
      students: [jhsA, jhsB],
    };
    const primaryResult = combineClassDatasets([primaryStream], { rankBy: "aggregate" });
    expect(primaryResult.supportsAggregateRanking).toBe(false);
    expect(primaryResult.effectiveRankBy).toBe("average");
    expect(primaryResult.rankedStudents.map((s) => s.id)).toEqual(["b", "a"]);
  });

  it("performs two-tier duplicate detection (Tier-1 pre-excludes less complete; Tier-2 keeps both by default)", () => {
    const partialCopy = makeStudent("dup-1", "Kwame Boateng", {
      "English Language": [20, 40],
      Mathematics: [20, 40],
      Science: [0, 0],
      "Social Studies": [0, 0],
      RME: [0, 0],
      Computing: [0, 0],
    });
    const completeCopy = makeStudent("dup-1", "Kwame Boateng", makeFullScores(84), {
      className: "JHS 1B",
    });

    const homonym1 = makeStudent("h-1", "Ama Mensah", makeFullScores(78), { gender: "Female" });
    const homonym2 = makeStudent("h-2", "Ama Mensah", makeFullScores(72), {
      className: "JHS 1B",
      gender: "Female",
    });

    const streamA: CombineStreamInput = {
      streamId: "s1",
      streamName: "JHS 1A",
      source: "file",
      fileFingerprint: "fp-1",
      settings: makeSettings({ className: "JHS 1A" }),
      students: [partialCopy, homonym1],
    };
    const streamB: CombineStreamInput = {
      streamId: "s2",
      streamName: "JHS 1B",
      source: "file",
      fileFingerprint: "fp-2",
      settings: makeSettings({ className: "JHS 1B" }),
      students: [completeCopy, homonym2],
    };

    const result = combineClassDatasets([streamA, streamB]);
    expect(result.duplicates).toHaveLength(2);

    const exactGroup = result.duplicates.find((d) => d.tier === "exact")!;
    expect(exactGroup.entries.find((e) => e.streamId === "s1")?.defaultExcluded).toBe(true);
    expect(exactGroup.entries.find((e) => e.streamId === "s2")?.defaultExcluded).toBe(false);

    const possibleGroup = result.duplicates.find((d) => d.tier === "possible")!;
    expect(possibleGroup.entries.every((e) => e.defaultExcluded === false)).toBe(true);

    // Ranked pool keeps completeCopy + both Ama Mensah homonyms = 3 students
    expect(result.rankedStudents).toHaveLength(3);
    expect(result.excludedCount).toBe(1);

    // Manual override to exclude one homonym
    const excludedKey = possibleGroup.entries[1].entryKey;
    const overridden = combineClassDatasets([streamA, streamB], {
      excludedEntryKeys: { [excludedKey]: true },
    });
    expect(overridden.rankedStudents).toHaveLength(2);
  });

  it("detects mixed demo + real students and excludes demo records when toggled", () => {
    const streamA: CombineStreamInput = {
      streamId: "s1",
      streamName: "JHS 1A",
      source: "workspace",
      settings: makeSettings({ className: "JHS 1A" }),
      students: [makeStudent("demo-1", "Demo Scholar", makeFullScores(95))],
    };
    const streamB: CombineStreamInput = {
      streamId: "s2",
      streamName: "JHS 1B",
      source: "file",
      settings: makeSettings({ className: "JHS 1B" }),
      students: [makeStudent("real-1", "Real Scholar", makeFullScores(80), { className: "JHS 1B" })],
    };

    const withDemo = combineClassDatasets([streamA, streamB]);
    expect(withDemo.hasMixedDemoAndReal).toBe(true);
    expect(withDemo.demoCount).toBe(1);
    expect(withDemo.realCount).toBe(1);
    expect(withDemo.rankedStudents).toHaveLength(2);

    const withoutDemo = combineClassDatasets([streamA, streamB], { excludeDemoStudents: true });
    expect(withoutDemo.rankedStudents).toHaveLength(1);
    expect(withoutDemo.rankedStudents[0].id).toBe("real-1");
    expect(withoutDemo.rankedStudents[0].levelPosition).toBe("1st");
  });

  it("does not require matching SBA component breakdowns across streams", () => {
    const sbaStudent = makeStudent("sba-1", "Kofi SBA", {
      "English Language": [24, 56],
      Mathematics: [24, 56],
      Science: [24, 56],
      "Social Studies": [24, 56],
      RME: [24, 56],
      Computing: [24, 56],
    });
    sbaStudent.subjects[0].classScoreComponents = [
      { id: "c1", name: "CAT 1", score: 12, maxScore: 15, category: "CAT" },
    ];
    const directStudent = makeStudent("dir-1", "Ama Direct", makeFullScores(85), {
      className: "JHS 1B",
    });

    const result = combineClassDatasets([
      {
        streamId: "s1",
        streamName: "JHS 1A",
        source: "file",
        settings: makeSettings({ className: "JHS 1A" }),
        students: [sbaStudent],
      },
      {
        streamId: "s2",
        streamName: "JHS 1B",
        source: "file",
        settings: makeSettings({ className: "JHS 1B" }),
        students: [directStudent],
      },
    ]);

    expect(result.isBlocked).toBe(false);
    expect(result.rankedStudents.map((s) => s.id)).toEqual(["dir-1", "sba-1"]);
  });

  it("assignLevelPositions handles aggregate ties and null aggregates cleanly", () => {
    const result = assignLevelPositions(
      [
        {
          ...makeStudent("1", "Tie A", {}),
          age: 13,
          subjects: [{ id: "x", name: "Math", classScore: 30, examScore: 50, totalScore: 80, grade: 2, remark: "Higher" }],
          averageScore: 80,
          totalScore: 80,
          classPosition: "1st",
          aggregate: 10,
          entryKey: "k1",
          sourceStreamId: "s1",
          sourceStreamName: "1A",
          isPending: false,
          isDemo: false,
          aggregateRawTotal: 80,
          levelPosition: "",
          levelRankNumber: null,
        },
        {
          ...makeStudent("2", "Tie B", {}),
          age: 13,
          subjects: [{ id: "x", name: "Math", classScore: 30, examScore: 50, totalScore: 80, grade: 2, remark: "Higher" }],
          averageScore: 80,
          totalScore: 80,
          classPosition: "1st",
          aggregate: 10,
          entryKey: "k2",
          sourceStreamId: "s2",
          sourceStreamName: "1B",
          isPending: false,
          isDemo: false,
          aggregateRawTotal: 80,
          levelPosition: "",
          levelRankNumber: null,
        },
        {
          ...makeStudent("3", "Same Agg Lower Avg", {}),
          age: 13,
          subjects: [{ id: "x", name: "Math", classScore: 25, examScore: 50, totalScore: 75, grade: 3, remark: "High" }],
          averageScore: 75,
          totalScore: 75,
          classPosition: "2nd",
          aggregate: 10,
          entryKey: "k3",
          sourceStreamId: "s2",
          sourceStreamName: "1B",
          isPending: false,
          isDemo: false,
          aggregateRawTotal: 75,
          levelPosition: "",
          levelRankNumber: null,
        },
      ],
      { rankBy: "aggregate", schoolLevel: "JHS" },
    );

    expect(result.map((s) => s.levelPosition)).toEqual(["1st", "1st", "3rd"]);
  });

  it("breaks equal JHS aggregates CSSPS-style by 6-subject raw total before overall average", () => {
    // Both students have Aggregate 6 (six Grade 1s) and identical 7-subject average (86.0),
    // but Student A has higher 6-subject raw total (576 vs 552) because 7th subject differs.
    const studentA = makeStudent("cssps-a", "Higher Core Raw", {
      "English Language": [28, 68], // 96 -> 1
      Mathematics: [28, 68], // 96 -> 1
      Science: [28, 68], // 96 -> 1
      "Social Studies": [28, 68], // 96 -> 1
      RME: [28, 68], // 96 -> 1
      Computing: [28, 68], // 96 -> 1 (6-sub raw = 576)
      French: [10, 16], // 26 -> 9 (total = 602, avg = 86)
    });
    const studentB = makeStudent("cssps-b", "Lower Core Raw", {
      "English Language": [28, 64], // 92 -> 1
      Mathematics: [28, 64], // 92 -> 1
      Science: [28, 64], // 92 -> 1
      "Social Studies": [28, 64], // 92 -> 1
      RME: [28, 64], // 92 -> 1
      Computing: [28, 64], // 92 -> 1 (6-sub raw = 552)
      French: [20, 30], // 50 -> 6 (total = 602, avg = 86)
    });

    const combined = combineClassDatasets(
      [
        {
          streamId: "s1",
          streamName: "JHS 3A",
          source: "file",
          settings: makeSettings({
            className: "JHS 3A",
            defaultSubjects: [
              "English Language",
              "Mathematics",
              "Science",
              "Social Studies",
              "RME",
              "Computing",
              "French",
            ],
          }),
          students: [studentB, studentA],
        },
      ],
      { rankBy: "aggregate" },
    );

    expect(combined.rankedStudents.map((s) => s.id)).toEqual(["cssps-a", "cssps-b"]);
    expect(combined.rankedStudents.map((s) => s.levelPosition)).toEqual(["1st", "2nd"]);
    expect(combined.rankedStudents[0].aggregateRawTotal).toBe(576);
    expect(combined.rankedStudents[1].aggregateRawTotal).toBe(552);
  });
});
