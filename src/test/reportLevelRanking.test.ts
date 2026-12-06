import { describe, expect, it } from "vitest";
import { DEFAULT_FACTORY_SETTINGS } from "../constants/defaultSettings";
import { schoolSettingsSchema } from "../schemas/settingsSchema";
import type { LevelGroup, ProcessedStudent, SchoolSettings, StudentRecord } from "../types";
import { createBackupPayload, validateBackup } from "../utils/backupValidation";
import { createMultiClassDemoPreset } from "../utils/demoData";
import { assignPositions, assignSubjectPositions, processStudent } from "../utils/gradeCalculator";
import { enrichStudentsWithLevelRanking, type CombineStreamInput } from "../utils/levelRanking";
import { stripDerivedStudentFields } from "../utils/studentSanitizer";

function makeJhsSettings(
  className: string,
  subjects: string[],
  overrides: Partial<SchoolSettings> = {},
): SchoolSettings {
  return {
    ...DEFAULT_FACTORY_SETTINGS,
    schoolName: "Accra Ridge JHS",
    className,
    level: "JHS",
    academicYear: "2025/2026",
    term: "First Term",
    examType: "TERMLY",
    classScoreMax: 50,
    examScoreMax: 50,
    defaultSubjects: subjects,
    ...overrides,
  };
}

function makeStudentRecord(
  id: string,
  name: string,
  className: string,
  scores: Array<{ name: string; classScore: number; examScore: number }>,
): StudentRecord {
  return {
    id,
    name,
    className,
    gender: "Female",
    subjects: scores.map((item, idx) => ({
      id: `${id}-sub-${idx}`,
      name: item.name,
      classScore: item.classScore,
      examScore: item.examScore,
    })),
  };
}

describe("Batch 3B core level ranking & sanitization", () => {
  it("strips runtime-derived level ranking fields before storage", () => {
    const processed: ProcessedStudent = {
      id: "stu-1",
      name: "Ama Mensah",
      className: "JHS 1A",
      gender: "Female",
      age: 13,
      totalScore: 170,
      averageScore: 85,
      classPosition: "1st",
      levelPosition: "3rd",
      levelSize: 45,
      levelGroupName: "JHS 1",
      aggregate: 7,
      subjects: [
        {
          id: "sub-1",
          name: "Mathematics",
          classScore: 42,
          examScore: 45,
          totalScore: 87,
          grade: 1,
          remark: "Highest",
          subjectPosition: "1st",
          levelSubjectPosition: "2nd",
        },
      ],
    };

    const stripped = stripDerivedStudentFields(processed) as StudentRecord & Record<string, unknown>;

    expect(stripped.levelPosition).toBeUndefined();
    expect(stripped.levelSize).toBeUndefined();
    expect(stripped.levelGroupName).toBeUndefined();
    expect(stripped.classPosition).toBeUndefined();
    expect((stripped.subjects[0] as unknown as Record<string, unknown>).levelSubjectPosition).toBeUndefined();
    expect((stripped.subjects[0] as unknown as Record<string, unknown>).subjectPosition).toBeUndefined();
    expect(stripped.subjects[0]).toEqual({
      id: "sub-1",
      name: "Mathematics",
      classScore: 42,
      examScore: 45,
    });
  });

  it("enriches active class students with overall and aligned level-wide subject positions", () => {
    const settingsA = makeJhsSettings("JHS 1A", ["Maths", "R.M.E."]);
    const settingsB = makeJhsSettings("JHS 1B", ["Mathematics", "RME"]);

    const rawA1 = makeStudentRecord("a1", "Ama", "JHS 1A", [
      { name: "Maths", classScore: 40, examScore: 40 }, // 80
      { name: "R.M.E.", classScore: 35, examScore: 35 }, // 70
    ]);
    const rawA2 = makeStudentRecord("a2", "Kofi", "JHS 1A", [
      { name: "Maths", classScore: 45, examScore: 45 }, // 90
      { name: "R.M.E.", classScore: 45, examScore: 45 }, // 90
    ]);
    const rawA3Pending = makeStudentRecord("a3", "Yaw", "JHS 1A", [
      { name: "Maths", classScore: 0, examScore: 0 },
      { name: "R.M.E.", classScore: 30, examScore: 30 },
    ]);

    const rawB1 = makeStudentRecord("b1", "Esi", "JHS 1B", [
      { name: "Mathematics", classScore: 44, examScore: 44 }, // 88
      { name: "RME", classScore: 45, examScore: 45 }, // 90 (tie 1st in RME!)
    ]);
    const rawB2 = makeStudentRecord("b2", "Kojo", "JHS 1B", [
      { name: "Mathematics", classScore: 40, examScore: 40 }, // 80 (tie 3rd in Maths!)
      { name: "RME", classScore: 30, examScore: 30 }, // 60
    ]);

    const classAProcessed = assignPositions(
      assignSubjectPositions([rawA1, rawA2, rawA3Pending].map((s) => processStudent(s, "JHS"))),
      settingsA,
    );

    const streams: CombineStreamInput[] = [
      {
        streamId: "cls-a",
        streamName: "JHS 1A",
        students: [rawA1, rawA2, rawA3Pending],
        settings: settingsA,
        source: "workspace",
      },
      {
        streamId: "cls-b",
        streamName: "JHS 1B",
        students: [rawB1, rawB2],
        settings: settingsB,
        source: "workspace",
      },
    ];

    const group: LevelGroup = {
      id: "grp-1",
      name: "JHS 1",
      level: "JHS",
      classIds: ["cls-a", "cls-b"],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const result = enrichStudentsWithLevelRanking({
      classId: "cls-a",
      classStudents: classAProcessed,
      streams,
      levelGroup: group,
    });

    expect(result.isBlocked).toBe(false);
    expect(result.levelSize).toBe(5);
    expect(result.levelGroupName).toBe("JHS 1");

    const [ama, kofi, yaw] = result.students;

    // Overall rank across 5 students: Kofi (90) 1st, Esi (89) 2nd, Ama (75) 3rd, Kojo (70) 4th, Yaw Pending...
    expect(kofi.classPosition).toBe("1st");
    expect(kofi.levelPosition).toBe("1st");
    expect(ama.classPosition).toBe("2nd");
    expect(ama.levelPosition).toBe("3rd");
    expect(ama.levelSize).toBe(5);
    expect(ama.levelGroupName).toBe("JHS 1");
    expect(yaw.levelPosition).toBe("Pending...");

    // Original stream subject names are preserved (never overwritten by canonical alias)
    expect(ama.subjects.map((s) => s.name)).toEqual(["Maths", "R.M.E."]);

    // Subject ranks:
    // Maths: Kofi 90 (1st), Esi 88 (2nd), Ama 80 & Kojo 80 (3rd), Yaw 0 (undefined)
    expect(kofi.subjects[0].levelSubjectPosition).toBe("1st");
    expect(ama.subjects[0].subjectPosition).toBe("2nd");
    expect(ama.subjects[0].levelSubjectPosition).toBe("3rd");
    expect(yaw.subjects[0].levelSubjectPosition).toBeUndefined();

    // RME: Kofi 90 & Esi 90 (1st), Ama 70 (3rd), Kojo 60 & Yaw 60 (4th)
    expect(kofi.subjects[1].levelSubjectPosition).toBe("1st");
    expect(ama.subjects[1].levelSubjectPosition).toBe("3rd");
    expect(yaw.subjects[1].levelSubjectPosition).toBe("4th");
  });

  it("auto-excludes mixed demo students and leaves them without level rank metadata", () => {
    const settingsA = makeJhsSettings("JHS 1A", ["Mathematics"]);
    const settingsB = makeJhsSettings("JHS 1B", ["Mathematics"]);

    const realA = makeStudentRecord("real-a1", "Real Ama", "JHS 1A", [
      { name: "Mathematics", classScore: 35, examScore: 35 },
    ]);
    const demoA = makeStudentRecord("demo-a2", "Demo Kwame", "JHS 1A", [
      { name: "Mathematics", classScore: 50, examScore: 50 },
    ]);
    const realB = makeStudentRecord("real-b1", "Real Esi", "JHS 1B", [
      { name: "Mathematics", classScore: 40, examScore: 40 },
    ]);

    const classAProcessed = assignPositions(
      assignSubjectPositions([realA, demoA].map((s) => processStudent(s, "JHS"))),
      settingsA,
    );

    const result = enrichStudentsWithLevelRanking({
      classId: "cls-a",
      classStudents: classAProcessed,
      streams: [
        {
          streamId: "cls-a",
          streamName: "JHS 1A",
          students: [realA, demoA],
          settings: settingsA,
          source: "workspace",
        },
        {
          streamId: "cls-b",
          streamName: "JHS 1B",
          students: [realB],
          settings: settingsB,
          source: "workspace",
        },
      ],
      levelGroup: {
        id: "grp-demo",
        name: "JHS 1",
        level: "JHS",
        classIds: ["cls-a", "cls-b"],
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    });

    expect(result.isBlocked).toBe(false);
    expect(result.autoExcludedDemoCount).toBe(1);
    expect(result.levelSize).toBe(2);
    expect(result.students[0].levelPosition).toBe("2nd");
    expect(result.students[1].levelPosition).toBeUndefined();
    expect(result.students[1].levelSize).toBeUndefined();
  });

  it("blocks and falls back safely when member streams have incompatible school levels", () => {
    const settingsA = makeJhsSettings("JHS 1A", ["Mathematics"]);
    const settingsB: SchoolSettings = {
      ...makeJhsSettings("Basic 6", ["Mathematics"]),
      level: "PRIMARY",
    };

    const stuA = makeStudentRecord("a1", "Ama", "JHS 1A", [
      { name: "Mathematics", classScore: 40, examScore: 40 },
    ]);
    const stuB = makeStudentRecord("b1", "Esi", "Basic 6", [
      { name: "Mathematics", classScore: 42, examScore: 42 },
    ]);

    const processedA = assignPositions(
      assignSubjectPositions([processStudent(stuA, "JHS")]),
      settingsA,
    );

    const result = enrichStudentsWithLevelRanking({
      classId: "cls-a",
      classStudents: processedA,
      streams: [
        {
          streamId: "cls-a",
          streamName: "JHS 1A",
          students: [stuA],
          settings: settingsA,
          source: "workspace",
        },
        {
          streamId: "cls-b",
          streamName: "Basic 6",
          students: [stuB],
          settings: settingsB,
          source: "workspace",
        },
      ],
      levelGroup: {
        id: "grp-bad",
        name: "Mixed",
        level: "JHS",
        classIds: ["cls-a", "cls-b"],
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    });

    expect(result.isBlocked).toBe(true);
    expect(result.hardBlocks.some((b) => b.code === "MIXED_SCHOOL_LEVEL")).toBe(true);
    expect(result.students).toBe(processedA);
  });

  it("validates rankingScope and useLevelSubjectPosition in settingsSchema and backupValidation", () => {
    const legacyBackup = createBackupPayload([], {
      ...DEFAULT_FACTORY_SETTINGS,
      schoolName: "Legacy School",
    });
    const validatedLegacy = validateBackup(legacyBackup);
    expect(validatedLegacy.settings.rankingScope).toBeUndefined();

    const parsedStrict = schoolSettingsSchema.parse({
      ...DEFAULT_FACTORY_SETTINGS,
      schoolName: "Test School",
      className: "JHS 1A",
      logoUrl: undefined,
      rankingScope: "both",
      useLevelSubjectPosition: true,
    });
    expect(parsedStrict.rankingScope).toBe("both");
    expect(parsedStrict.useLevelSubjectPosition).toBe(true);

    const backupWithRanking = createBackupPayload([], parsedStrict as Record<string, unknown>);
    const validatedWithRanking = validateBackup(backupWithRanking);
    expect(validatedWithRanking.settings.rankingScope).toBe("both");
    expect(validatedWithRanking.settings.useLevelSubjectPosition).toBe(true);
    expect(validatedWithRanking.warningCount).toBe(0);
  });

  it("blocks soft term/year/weight mismatches until proceedWithWarnings is confirmed", () => {
    const settingsA = makeJhsSettings("JHS 1A", ["Mathematics"], { term: "First Term" });
    const settingsB = makeJhsSettings("JHS 1B", ["Mathematics"], { term: "Second Term" });

    const stuA = makeStudentRecord("a1", "Ama", "JHS 1A", [
      { name: "Mathematics", classScore: 40, examScore: 40 },
    ]);
    const stuB = makeStudentRecord("b1", "Esi", "JHS 1B", [
      { name: "Mathematics", classScore: 42, examScore: 42 },
    ]);

    const processedA = assignPositions(
      assignSubjectPositions([processStudent(stuA, "JHS")]),
      settingsA,
    );

    const group: LevelGroup = {
      id: "grp-warn",
      name: "JHS 1",
      level: "JHS",
      classIds: ["cls-a", "cls-b"],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const streams: CombineStreamInput[] = [
      {
        streamId: "cls-a",
        streamName: "JHS 1A",
        students: [stuA],
        settings: settingsA,
        source: "workspace",
      },
      {
        streamId: "cls-b",
        streamName: "JHS 1B",
        students: [stuB],
        settings: settingsB,
        source: "workspace",
      },
    ];

    const unconfirmed = enrichStudentsWithLevelRanking({
      classId: "cls-a",
      classStudents: processedA,
      streams,
      levelGroup: group,
      proceedWithWarnings: false,
    });

    expect(unconfirmed.isBlocked).toBe(true);
    expect(unconfirmed.requiresConfirmation).toBe(true);
    expect(unconfirmed.warnings.some((w) => w.code === "MIXED_TERM")).toBe(true);
    expect(unconfirmed.students).toBe(processedA);

    const confirmed = enrichStudentsWithLevelRanking({
      classId: "cls-a",
      classStudents: processedA,
      streams,
      levelGroup: group,
      proceedWithWarnings: true,
    });

    expect(confirmed.isBlocked).toBe(false);
    expect(confirmed.levelSize).toBe(2);
    expect(confirmed.students[0].levelPosition).toBe("2nd");
  });

  it("sets Multi-Class Demo stream classSize to match each stream's student count (10)", () => {
    const preset = createMultiClassDemoPreset(DEFAULT_FACTORY_SETTINGS);
    expect(preset.streams).toHaveLength(3);
    for (const stream of preset.streams) {
      expect(stream.students).toHaveLength(10);
      expect(stream.settings.classSize).toBe(10);
    }
  });
});
