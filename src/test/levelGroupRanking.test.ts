import { describe, expect, it } from "vitest";
import { DEFAULT_FACTORY_SETTINGS } from "../constants/defaultSettings";
import type { ClassWorkspaceMeta, LevelGroup, SchoolSettings, StudentRecord } from "../types";
import { createMultiClassDemoPreset, DEMO_STUDENT_PREFIX } from "../utils/demoData";
import {
  buildStreamSubjectComparison,
  combineClassDatasets,
  suggestLevelGroupsFromWorkspace,
  validateLevelGroupCandidate,
  type CombineStreamInput,
} from "../utils/levelRanking";

function makeClassMeta(overrides: Partial<ClassWorkspaceMeta> & { id: string; name: string }): ClassWorkspaceMeta {
  const now = "2026-01-10T00:00:00.000Z";
  return {
    level: "JHS",
    academicYear: "2025/2026",
    term: "First Term",
    examType: "TERMLY",
    studentCount: 10,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeSettings(overrides: Partial<SchoolSettings> = {}): SchoolSettings {
  return {
    ...DEFAULT_FACTORY_SETTINGS,
    schoolName: "Ghana Model JHS",
    className: "JHS 1A",
    academicYear: "2025/2026",
    term: "First Term",
    level: "JHS",
    schoolType: "STANDARD",
    classScoreMax: 50,
    examScoreMax: 50,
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

function makeUniformScores(scoreTotal: number): Record<string, [number, number]> {
  const cls = Math.round(scoreTotal * 0.5);
  const exm = scoreTotal - cls;
  return {
    "English Language": [cls, exm],
    Mathematics: [cls, exm],
    Science: [cls, exm],
    "Social Studies": [cls, exm],
    RME: [cls, exm],
    Computing: [cls, exm],
  };
}

describe("suggestLevelGroupsFromWorkspace", () => {
  it("groups Ghanaian Basic/JHS aliases into editable suggestions, skips grouped/singletons, and separates levels and examTypes", () => {
    const classes: ClassWorkspaceMeta[] = [
      makeClassMeta({ id: "c1", name: "JHS 1A", level: "JHS" }),
      makeClassMeta({ id: "c2", name: "BS 7B", level: "JHS" }),
      makeClassMeta({ id: "c3", name: "Basic 7 C", level: "JHS" }),
      makeClassMeta({ id: "c4", name: "JHS 2A", level: "JHS" }), // singleton
      makeClassMeta({ id: "c5", name: "JHS 3A", level: "JHS", examType: "TERMLY" }),
      makeClassMeta({ id: "c6", name: "JHS 3B", level: "JHS", examType: "MOCK" }),
      makeClassMeta({ id: "c7", name: "Basic 5A", level: "PRIMARY" }),
      makeClassMeta({ id: "c8", name: "Class 5B", level: "PRIMARY" }),
      makeClassMeta({ id: "c9", name: "P4A", level: "PRIMARY" }),
      makeClassMeta({ id: "c10", name: "P4B", level: "PRIMARY" }),
    ];

    const existingGroups: LevelGroup[] = [
      {
        id: "grp-p4",
        name: "Primary 4",
        level: "PRIMARY",
        classIds: ["c9", "c10"],
        createdAt: "2026-01-10T00:00:00.000Z",
        updatedAt: "2026-01-10T00:00:00.000Z",
      },
    ];

    const suggestions = suggestLevelGroupsFromWorkspace(classes, existingGroups);
    expect(suggestions).toHaveLength(2);

    const basic7 = suggestions.find((s) => s.level === "JHS");
    expect(basic7).toBeDefined();
    expect(basic7?.suggestedName).toBe("Basic 7");
    expect(basic7?.classIds).toEqual(["c1", "c2", "c3"]);

    const pri5 = suggestions.find((s) => s.level === "PRIMARY");
    expect(pri5).toBeDefined();
    expect(pri5?.suggestedName).toBe("Basic 5");
    expect(pri5?.classIds).toEqual(["c7", "c8"]);
  });
});

describe("validateLevelGroupCandidate", () => {
  const classes: ClassWorkspaceMeta[] = [
    makeClassMeta({ id: "j1a", name: "JHS 1A", level: "JHS", term: "First Term", academicYear: "2025/2026" }),
    makeClassMeta({ id: "j1b", name: "JHS 1B", level: "JHS", term: "First Term", academicYear: "2025/2026" }),
    makeClassMeta({ id: "j1c", name: "JHS 1C", level: "JHS", term: "Second Term", academicYear: "2024/2025", isDemo: true }),
    makeClassMeta({ id: "j1mock", name: "JHS 1 Mock", level: "JHS", examType: "MOCK" }),
    makeClassMeta({ id: "p6a", name: "Class 6A", level: "PRIMARY" }),
  ];

  const existingGroups: LevelGroup[] = [
    {
      id: "grp-1",
      name: "JHS 1",
      level: "JHS",
      classIds: ["j1a", "j1b"],
      createdAt: "2026-01-10T00:00:00.000Z",
      updatedAt: "2026-01-10T00:00:00.000Z",
    },
  ];

  it("hard-blocks empty name, < 2 classes, duplicate group membership, mixed schoolLevel, and mixed examType", () => {
    const emptyAndSingle = validateLevelGroupCandidate({
      name: "   ",
      classIds: ["j1a"],
      classes,
      existingGroups: [],
    });
    expect(emptyAndSingle.isValid).toBe(false);
    expect(emptyAndSingle.hardBlocks.map((b) => b.code)).toEqual([
      "EMPTY_NAME",
      "INSUFFICIENT_CLASSES",
    ]);

    const duplicateMembership = validateLevelGroupCandidate({
      name: "Another JHS 1",
      classIds: ["j1a", "j1c"],
      classes,
      existingGroups,
    });
    expect(duplicateMembership.isValid).toBe(false);
    expect(duplicateMembership.hardBlocks.map((b) => b.code)).toContain("CLASS_ALREADY_IN_GROUP");

    const mixedLevelAndExam = validateLevelGroupCandidate({
      name: "Invalid Group",
      classIds: ["j1a", "j1mock", "p6a"],
      classes,
      existingGroups: [],
    });
    expect(mixedLevelAndExam.isValid).toBe(false);
    expect(mixedLevelAndExam.hardBlocks.map((b) => b.code)).toEqual(
      expect.arrayContaining(["MIXED_SCHOOL_LEVEL", "MIXED_EXAM_TYPE"]),
    );
  });

  it("allows editing an existing group without flagging its own classes and flags term/year/weight warnings + mixed demo notice", () => {
    const result = validateLevelGroupCandidate({
      id: "grp-1",
      name: "JHS 1",
      classIds: ["j1a", "j1b", "j1c"],
      classes,
      existingGroups,
      classSettingsById: {
        j1a: makeSettings({ className: "JHS 1A", classScoreMax: 50, examScoreMax: 50 }),
        j1b: makeSettings({ className: "JHS 1B", classScoreMax: 30, examScoreMax: 70 }),
        j1c: makeSettings({ className: "JHS 1C", classScoreMax: 50, examScoreMax: 50 }),
      },
    });

    expect(result.isValid).toBe(true);
    expect(result.requiresConfirmation).toBe(true);
    expect(result.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["MIXED_ACADEMIC_YEAR", "MIXED_TERM", "MIXED_WEIGHTS"]),
    );
    expect(result.hasMixedDemoClasses).toBe(true);
    expect(result.infoNotices.map((n) => n.code)).toContain("MIXED_DEMO_CLASSES");
  });
});

describe("combineClassDatasets mixed-demo auto-exclusion", () => {
  it("auto-excludes demo- students when mixed with real students while keeping all-demo pools ranked", () => {
    const realStream: CombineStreamInput = {
      streamId: "real-a",
      streamName: "JHS 1A",
      source: "workspace",
      settings: makeSettings({ className: "JHS 1A" }),
      students: [
        makeStudent("real-1", "Ama Mensah", makeUniformScores(80)),
        makeStudent("real-2", "Kojo Boateng", makeUniformScores(70), { gender: "Male" }),
      ],
    };
    const demoStream: CombineStreamInput = {
      streamId: "demo-b",
      streamName: "JHS 1B",
      source: "workspace",
      settings: makeSettings({ className: "JHS 1B" }),
      students: [
        makeStudent(`${DEMO_STUDENT_PREFIX}abc1`, "Demo High Scorer", makeUniformScores(98)),
      ],
    };

    const mixedResult = combineClassDatasets([realStream, demoStream], {
      autoExcludeDemoWhenMixed: true,
    });
    expect(mixedResult.hasMixedDemoAndReal).toBe(true);
    expect(mixedResult.autoExcludedDemoCount).toBe(1);
    expect(mixedResult.rankedStudents.map((s) => s.id)).toEqual(["real-1", "real-2"]);
    expect(mixedResult.rankedStudents[0].levelPosition).toBe("1st");

    const allDemoResult = combineClassDatasets([demoStream], {
      autoExcludeDemoWhenMixed: true,
    });
    expect(allDemoResult.hasMixedDemoAndReal).toBe(false);
    expect(allDemoResult.autoExcludedDemoCount).toBe(0);
    expect(allDemoResult.rankedStudents).toHaveLength(1);
    expect(allDemoResult.rankedStudents[0].levelPosition).toBe("1st");
  });
});

describe("buildStreamSubjectComparison", () => {
  it("computes per-stream subject averages, pass rates, highest/lowest streams, and handles partial subjects", () => {
    const streamA: CombineStreamInput = {
      streamId: "s-a",
      streamName: "JHS 1A",
      source: "workspace",
      settings: makeSettings({
        className: "JHS 1A",
        defaultSubjects: ["English Language", "Mathematics", "Science", "Social Studies", "RME", "Computing"],
      }),
      students: [
        makeStudent("a1", "Student A1", { ...makeUniformScores(80), Mathematics: [45, 45] }),
        makeStudent("a2", "Student A2", { ...makeUniformScores(60), Mathematics: [35, 35] }),
      ],
    };
    const streamB: CombineStreamInput = {
      streamId: "s-b",
      streamName: "JHS 1B",
      source: "workspace",
      settings: makeSettings({
        className: "JHS 1B",
        defaultSubjects: ["English Language", "Mathematics", "Science", "Social Studies", "RME", "Computing", "French"],
      }),
      students: [
        makeStudent("b1", "Student B1", {
          ...makeUniformScores(70),
          Mathematics: [20, 20],
          French: [40, 40],
        }),
      ],
    };

    const combined = combineClassDatasets([streamA, streamB]);
    const comparison = buildStreamSubjectComparison(combined);

    const mathRow = comparison.find((r) => r.subjectName === "Mathematics");
    expect(mathRow).toBeDefined();
    expect(mathRow?.byStream["s-a"]).toEqual({ average: 80, passRate: 100, scoredCount: 2 });
    expect(mathRow?.byStream["s-b"]).toEqual({ average: 40, passRate: 0, scoredCount: 1 });
    expect(mathRow?.highestStreamId).toBe("s-a");
    expect(mathRow?.lowestStreamId).toBe("s-b");
    expect(mathRow?.spread).toBe(40);
    expect(mathRow?.overallAverage).toBe(66.7);
    expect(mathRow?.overallPassRate).toBe(67);

    const frenchRow = comparison.find((r) => r.subjectName === "French");
    expect(frenchRow).toBeDefined();
    expect(frenchRow?.byStream["s-a"]).toEqual({ average: null, passRate: null, scoredCount: 0 });
    expect(frenchRow?.byStream["s-b"]).toEqual({ average: 80, passRate: 100, scoredCount: 1 });
    expect(frenchRow?.highestStreamId).toBeNull();
    expect(frenchRow?.spread).toBe(0);
  });

  it("includes complete subject scores from overall-pending students while excluding partial and 0/0 scores", () => {
    const streamA: CombineStreamInput = {
      streamId: "s-a",
      streamName: "JHS 1A",
      source: "workspace",
      settings: makeSettings({
        className: "JHS 1A",
        defaultSubjects: ["English Language", "Mathematics"],
      }),
      students: [
        makeStudent("a1", "Complete Student", {
          "English Language": [40, 40],
          Mathematics: [40, 40],
        }),
        makeStudent("a2", "Overall Pending Student", {
          "English Language": [30, 30], // complete (60) -> included
          Mathematics: [25, 0], // partial in TERMLY -> excluded
        }),
        makeStudent("a3", "Zero Student", {
          "English Language": [0, 0], // unscored -> excluded
          Mathematics: [0, 0],
        }),
      ],
    };

    const combined = combineClassDatasets([streamA]);
    const comparison = buildStreamSubjectComparison(combined);

    const eng = comparison.find((r) => r.subjectName === "English Language");
    expect(eng?.byStream["s-a"]).toEqual({ average: 70, passRate: 100, scoredCount: 2 });

    const math = comparison.find((r) => r.subjectName === "Mathematics");
    expect(math?.byStream["s-a"]).toEqual({ average: 80, passRate: 100, scoredCount: 1 });
  });
});

describe("createMultiClassDemoPreset", () => {
  it("generates 3 distinct JHS 1 streams with 10 unique demo-<uuid> students each", () => {
    const preset = createMultiClassDemoPreset(DEFAULT_FACTORY_SETTINGS);
    expect(preset.groupName).toBe("JHS 1");
    expect(preset.level).toBe("JHS");
    expect(preset.streams.map((s) => s.className)).toEqual(["JHS 1A", "JHS 1B", "JHS 1C"]);

    const allIds = new Set<string>();
    const allNames = new Set<string>();
    for (const stream of preset.streams) {
      expect(stream.settings.level).toBe("JHS");
      expect(stream.settings.examType).toBe("TERMLY");
      expect(stream.students).toHaveLength(10);
      for (const student of stream.students) {
        expect(student.id.startsWith(DEMO_STUDENT_PREFIX)).toBe(true);
        expect(student.dateOfBirth).toBeTruthy();
        expect(student.admissionNumber).toBeTruthy();
        expect(student.feeStatus).toBeTruthy();
        expect(typeof student.feeArrears).toBe("number");
        allIds.add(student.id);
        allNames.add(student.name);
      }
    }

    expect(allIds.size).toBe(30);
    expect(allNames.size).toBe(30);
  });
});
