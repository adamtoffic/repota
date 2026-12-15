import { describe, expect, it } from "vitest";
import type { SchoolSettings, StudentRecord } from "../types";
import {
  buildMultiTermTrajectory,
  buildMultiTermTrajectoryCSVContent,
  buildTermComparisonCSVContent,
  compareTermDatasets,
  sortTrajectoryCheckpoints,
  type MultiTermCheckpointInput,
} from "../utils/termComparison";

function makeSettings(overrides: Partial<SchoolSettings> = {}): SchoolSettings {
  return {
    schoolName: "Ghana Model JHS",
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
    className: "JHS 2A",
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

function makeFullScores(total: number): Record<string, [number, number]> {
  const cls = Math.min(30, Math.round(total * 0.3));
  const exm = Math.max(0, total - cls);
  return {
    "English Language": [cls, exm],
    Mathematics: [cls, exm],
    Science: [cls, exm],
    "Social Studies": [cls, exm],
    RME: [cls, exm],
    Computing: [cls, exm],
  };
}

describe("termComparison", () => {
  it("matches students using strict deterministic priority: manual > id > admissionNumber > name+gender > token-sorted reversed names", () => {
    const baseSettings = makeSettings({ term: "First Term" });
    const currSettings = makeSettings({ term: "Second Term" });

    const baselineStudents: StudentRecord[] = [
      // 1. Manual override (would otherwise not match)
      makeStudent("b-manual", "Kofi Adu", makeFullScores(60), { gender: "Male" }),
      // 2. Exact UUID/ID match (even if name spelling changed)
      makeStudent("shared-uuid-1", "Ama Boateng", makeFullScores(70), {
        gender: "Female",
        admissionNumber: "ADM-999",
      }),
      // 3. Normalized admission number match (trimmed + case-insensitive)
      makeStudent("b-adm", "Yaw Appiah", makeFullScores(65), {
        gender: "Male",
        admissionNumber: " jhs-001 ",
      }),
      // 4. Normalized name + gender match (punctuation/casing normalized)
      makeStudent("b-name", "O'Brien, Kwame", makeFullScores(55), { gender: "Male" }),
      // 5. Unique token-sorted reversed name + gender
      makeStudent("b-rev", "Kwame Mensah", makeFullScores(50), { gender: "Male" }),
    ];

    const currentStudents: StudentRecord[] = [
      makeStudent("c-manual", "Kofi Adu-Boahen", makeFullScores(75), { gender: "Male" }),
      makeStudent("shared-uuid-1", "Ama Boateng-Owusu", makeFullScores(82), {
        gender: "Female",
      }),
      makeStudent("c-adm", "Yaw K. Appiah", makeFullScores(72), {
        gender: "Male",
        admissionNumber: "JHS-001",
      }),
      makeStudent("c-name", "obrien kwame", makeFullScores(68), { gender: "Male" }),
      makeStudent("c-rev", "Mensah Kwame", makeFullScores(64), { gender: "Male" }),
    ];

    const result = compareTermDatasets(
      { students: baselineStudents, settings: baseSettings },
      { students: currentStudents, settings: currSettings },
      {
        manualPairs: [{ baselineStudentId: "b-manual", currentStudentId: "c-manual" }],
      },
    );

    expect(result.effectiveMode).toBe("longitudinal");
    expect(result.matchedStudents).toHaveLength(5);
    expect(result.unmatchedBaseline).toHaveLength(0);
    expect(result.unmatchedCurrent).toHaveLength(0);

    const byCurrId = new Map(result.matchedStudents.map((m) => [m.currentStudentId, m]));
    expect(byCurrId.get("c-manual")?.matchMethod).toBe("manual");
    expect(byCurrId.get("shared-uuid-1")?.matchMethod).toBe("id");
    expect(byCurrId.get("c-adm")?.matchMethod).toBe("admission_number");
    expect(byCurrId.get("c-name")?.matchMethod).toBe("name_gender");
    expect(byCurrId.get("c-rev")?.matchMethod).toBe("name_tokens_gender");
    expect(result.cohortSummary?.matchBreakdown).toEqual({
      manual: 1,
      id: 1,
      admission_number: 1,
      name_gender: 1,
      name_tokens: 1,
    });
  });

  it("protects Ghanaian homonyms and prevents auto-matching when dateOfBirth conflicts", () => {
    const baseSettings = makeSettings({ term: "First Term" });
    const currSettings = makeSettings({ term: "Second Term" });

    const baselineStudents: StudentRecord[] = [
      // Homonyms without DOB -> must NOT be paired arbitrarily
      makeStudent("b-h1", "Kwame Mensah", makeFullScores(80), { gender: "Male" }),
      makeStudent("b-h2", "Kwame Mensah", makeFullScores(50), { gender: "Male" }),
      // Homonyms WITH distinct DOB -> paired cleanly via name_gender_dob
      makeStudent("b-d1", "Abena Osei", makeFullScores(70), {
        gender: "Female",
        dateOfBirth: "2012-03-14",
      }),
      makeStudent("b-d2", "Abena Osei", makeFullScores(60), {
        gender: "Female",
        dateOfBirth: "2012-11-02",
      }),
      // Single 1-to-1 name match with conflicting DOB -> must NOT auto-match
      makeStudent("b-conflict", "Kojo Antwi", makeFullScores(65), {
        gender: "Male",
        dateOfBirth: "2012-01-05",
      }),
    ];

    const currentStudents: StudentRecord[] = [
      makeStudent("c-h1", "Kwame Mensah", makeFullScores(82), { gender: "Male" }),
      makeStudent("c-h2", "Kwame Mensah", makeFullScores(54), { gender: "Male" }),
      makeStudent("c-d1", "Abena Osei", makeFullScores(76), {
        gender: "Female",
        dateOfBirth: "2012-03-14",
      }),
      makeStudent("c-d2", "Abena Osei", makeFullScores(66), {
        gender: "Female",
        dateOfBirth: "2012-11-02",
      }),
      makeStudent("c-conflict", "Kojo Antwi", makeFullScores(70), {
        gender: "Male",
        dateOfBirth: "2013-07-19",
      }),
    ];

    const result = compareTermDatasets(
      { students: baselineStudents, settings: baseSettings },
      { students: currentStudents, settings: currSettings },
    );

    expect(result.matchedStudents).toHaveLength(2);
    expect(result.matchedStudents.every((m) => m.matchMethod === "name_gender_dob")).toBe(true);
    expect(result.unmatchedBaseline.map((s) => s.id).sort()).toEqual([
      "b-conflict",
      "b-h1",
      "b-h2",
    ]);
    expect(result.unmatchedCurrent.map((s) => s.id).sort()).toEqual([
      "c-conflict",
      "c-h1",
      "c-h2",
    ]);
  });

  it("keeps ambiguous reversed token-sorted names unmatched and supports manual pairing while ignoring stale pairs", () => {
    const baseSettings = makeSettings({ term: "First Term" });
    const currSettings = makeSettings({ term: "Second Term" });

    const baselineStudents: StudentRecord[] = [
      makeStudent("b1", "Kwame Kofi Mensah", makeFullScores(60), { gender: "Male" }),
      makeStudent("b2", "Kofi Mensah Kwame", makeFullScores(70), { gender: "Male" }),
      makeStudent("b3", "Kofi Kwame Mensah", makeFullScores(65), { gender: "Male" }),
    ];

    const currentStudents: StudentRecord[] = [
      makeStudent("c1", "Mensah Kwame Kofi", makeFullScores(78), { gender: "Male" }),
      makeStudent("c2", "Mensah Kofi Kwame", makeFullScores(68), { gender: "Male" }),
      makeStudent("c3", "Kwame Mensah Kofi", makeFullScores(72), { gender: "Male" }),
    ];

    const autoResult = compareTermDatasets(
      { students: baselineStudents, settings: baseSettings },
      { students: currentStudents, settings: currSettings },
    );
    expect(autoResult.matchedStudents).toHaveLength(0);
    expect(autoResult.unmatchedBaseline).toHaveLength(3);
    expect(autoResult.unmatchedCurrent).toHaveLength(3);

    const pairedResult = compareTermDatasets(
      { students: baselineStudents, settings: baseSettings },
      { students: currentStudents, settings: currSettings },
      {
        manualPairs: [
          { baselineStudentId: "b1", currentStudentId: "c2" },
          { baselineStudentId: "missing-id", currentStudentId: "c1" }, // stale/invalid ignored
        ],
      },
    );

    expect(pairedResult.effectiveMode).toBe("longitudinal");
    expect(pairedResult.matchedStudents).toHaveLength(1);
    expect(pairedResult.matchedStudents[0].baselineStudentId).toBe("b1");
    expect(pairedResult.matchedStudents[0].currentStudentId).toBe("c2");
    expect(pairedResult.matchedStudents[0].deltaAverage).toBe(8);
    expect(pairedResult.cohortSummary?.cohortDeltaAverage).toBe(8);
    expect(pairedResult.unmatchedBaseline.map((s) => s.id)).toEqual(["b2", "b3"]);
    expect(pairedResult.unmatchedCurrent.map((s) => s.id)).toEqual(["c1", "c3"]);
  });

  it("guards against zero-subject, ungraded, and partially scored pending students without skewing averages or deltas", () => {
    const baseSettings = makeSettings({ term: "First Term" });
    const currSettings = makeSettings({ term: "Second Term" });

    const baselineStudents: StudentRecord[] = [
      makeStudent("s-complete", "Akua Mensah", makeFullScores(70)),
      makeStudent("s-pending", "Kofi Boateng", {
        ...makeFullScores(80),
        Computing: [0, 0], // missing Computing -> pending
      }),
      makeStudent("s-ungraded", "Ama Serwaa", {}), // 0 subjects -> ungraded
    ];

    const currentStudents: StudentRecord[] = [
      makeStudent("s-complete", "Akua Mensah", makeFullScores(85)),
      makeStudent("s-pending", "Kofi Boateng", makeFullScores(75)), // became complete, was pending in baseline
      makeStudent("s-ungraded", "Ama Serwaa", makeFullScores(60)), // became graded, was ungraded in baseline
    ];

    const result = compareTermDatasets(
      { students: baselineStudents, settings: baseSettings },
      { students: currentStudents, settings: currSettings },
    );

    // Baseline class metrics only average graded students (70 and 66.7 -> avg 68.4), never 0% from s-ungraded
    expect(result.baseline.totalStudents).toBe(3);
    expect(result.baseline.gradedStudents).toBe(2);
    expect(result.baseline.completeStudents).toBe(1);
    expect(result.baseline.pendingStudents).toBe(1);
    expect(result.baseline.ungradedStudents).toBe(1);

    const byId = new Map(result.matchedStudents.map((m) => [m.currentStudentId, m]));
    expect(byId.get("s-complete")?.comparisonStatus).toBe("comparable");
    expect(byId.get("s-complete")?.deltaAverage).toBe(15);

    expect(byId.get("s-pending")?.comparisonStatus).toBe("pending");
    expect(byId.get("s-pending")?.deltaAverage).toBeNull();

    expect(byId.get("s-ungraded")?.comparisonStatus).toBe("ungraded");
    expect(byId.get("s-ungraded")?.deltaAverage).toBeNull();

    expect(result.mostImproved.map((s) => s.currentStudentId)).toEqual(["s-complete"]);
    expect(result.decliningStudents).toHaveLength(0);
    expect(result.cohortSummary?.excludedPendingCount).toBe(1);
    expect(result.cohortSummary?.excludedUngradedCount).toBe(1);
    expect(result.cohortSummary?.comparableCount).toBe(1);

    // Empty / all-ungraded baseline produces hasComparableMetrics: false and null KPI deltas
    const emptyBaseline = compareTermDatasets(
      { students: [makeStudent("u1", "Zero Student", {})], settings: baseSettings },
      { students: currentStudents, settings: currSettings },
    );
    expect(emptyBaseline.kpiDeltas.hasComparableMetrics).toBe(false);
    expect(emptyBaseline.kpiDeltas.averageScore).toBeNull();
    expect(emptyBaseline.kpiDeltas.passRate).toBeNull();
    expect(emptyBaseline.kpiDeltas.meanAggregate).toBeNull();
  });

  it("supports Aggregate / YoY mode with GES subject alias alignment and unique subjects per period", () => {
    const baseSettings = makeSettings({
      academicYear: "2024/2025",
      term: "First Term",
      defaultSubjects: ["English Language", "Maths", "R.M.E.", "Science", "Social Studies", "French"],
    });
    const currSettings = makeSettings({
      academicYear: "2025/2026",
      term: "First Term",
      defaultSubjects: [
        "English Language",
        "Mathematics",
        "RME",
        "Science",
        "Social Studies",
        "Computing",
      ],
    });

    const baselineStudents: StudentRecord[] = [
      makeStudent("24-1", "Cohort A1", {
        "English Language": [20, 40],
        Maths: [18, 42],
        "R.M.E.": [24, 56],
        Science: [20, 40],
        "Social Studies": [20, 40],
        French: [15, 35],
      }),
    ];

    const currentStudents: StudentRecord[] = [
      makeStudent("25-1", "Cohort B1", {
        "English Language": [24, 56],
        Mathematics: [24, 56],
        RME: [24, 66],
        Science: [21, 49],
        "Social Studies": [21, 49],
        Computing: [24, 56],
      }),
    ];

    const result = compareTermDatasets(
      { students: baselineStudents, settings: baseSettings },
      { students: currentStudents, settings: currSettings },
      { mode: "aggregate" },
    );

    expect(result.effectiveMode).toBe("aggregate");
    expect(result.matchedStudents).toHaveLength(0);
    expect(result.cohortSummary).toBeNull();
    expect(result.kpiDeltas.hasComparableMetrics).toBe(true);
    expect(result.kpiDeltas.averageScore).toBeGreaterThan(0);
    expect(result.gradeDistributionComparison.length).toBeGreaterThan(0);

    const bySubject = new Map(result.subjectComparisons.map((r) => [r.subjectName, r]));
    expect(bySubject.get("Mathematics")?.presence).toBe("both");
    expect(bySubject.get("Mathematics")?.baselineAverage).toBe(60);
    expect(bySubject.get("Mathematics")?.currentAverage).toBe(80);
    expect(bySubject.get("Mathematics")?.deltaAverage).toBe(20);

    expect(bySubject.get("RME")?.presence).toBe("both");
    expect(bySubject.get("RME")?.deltaAverage).toBe(10);

    expect(bySubject.get("Computing")?.presence).toBe("current_only");
    expect(bySubject.get("French")?.presence).toBe("baseline_only");
  });

  it("handles GES aggregate delta polarity, KG null aggregate, and non-blocking compatibility warnings", () => {
    const jhsBase = makeSettings({ level: "JHS", classScoreMax: 30, examScoreMax: 70 });
    const jhsCurr = makeSettings({
      level: "JHS",
      term: "Second Term",
      classScoreMax: 40,
      examScoreMax: 60,
    });

    const jhsResult = compareTermDatasets(
      { students: [makeStudent("s1", "Esi Mensah", makeFullScores(60))], settings: jhsBase },
      { students: [makeStudent("s1", "Esi Mensah", makeFullScores(90))], settings: jhsCurr },
    );

    expect(jhsResult.supportsAggregateDelta).toBe(true);
    // Grade 4 (60%) -> Grade 1 (90%) across 6 subjects: aggregate 24 -> 6, delta = -18 (negative = improvement)
    expect(jhsResult.kpiDeltas.meanAggregate).toBe(-18);
    expect(jhsResult.warnings.some((w) => w.code === "DIFFERENT_WEIGHTS")).toBe(true);

    // KG disables aggregate delta
    const kgResult = compareTermDatasets(
      {
        students: [makeStudent("k1", "Baby Yaw", { Literacy: [25, 60] })],
        settings: makeSettings({ level: "KG", defaultSubjects: ["Literacy"] }),
      },
      {
        students: [makeStudent("k1", "Baby Yaw", { Literacy: [28, 65] })],
        settings: makeSettings({ level: "KG", term: "Second Term", defaultSubjects: ["Literacy"] }),
      },
    );
    expect(kgResult.supportsAggregateDelta).toBe(false);
    expect(kgResult.kpiDeltas.meanAggregate).toBeNull();

    // Mixed schoolLevel & mixed examType emit warnings and disable aggregate delta
    const mixedResult = compareTermDatasets(
      {
        students: [makeStudent("m1", "Ama", makeFullScores(70))],
        settings: makeSettings({ level: "PRIMARY", examType: "TERMLY" }),
      },
      {
        students: [makeStudent("m1", "Ama", makeFullScores(80))],
        settings: makeSettings({ level: "JHS", examType: "MOCK", classScoreMax: 0, examScoreMax: 100 }),
      },
    );
    expect(mixedResult.supportsAggregateDelta).toBe(false);
    expect(mixedResult.kpiDeltas.meanAggregate).toBeNull();
    expect(mixedResult.warnings.map((w) => w.code)).toContain("DIFFERENT_SCHOOL_LEVEL");
    expect(mixedResult.warnings.map((w) => w.code)).toContain("DIFFERENT_EXAM_TYPE");
  });

  it("detects mixed demo- and real students and excludes demo records when requested", () => {
    const baseSettings = makeSettings({ term: "First Term" });
    const currSettings = makeSettings({ term: "Second Term" });

    const baselineStudents: StudentRecord[] = [
      makeStudent("demo-1", "Demo Student", makeFullScores(90)),
      makeStudent("real-1", "Real Student", makeFullScores(60)),
    ];
    const currentStudents: StudentRecord[] = [
      makeStudent("demo-1", "Demo Student", makeFullScores(95)),
      makeStudent("real-1", "Real Student", makeFullScores(75)),
    ];

    const withDemo = compareTermDatasets(
      { students: baselineStudents, settings: baseSettings },
      { students: currentStudents, settings: currSettings },
    );
    expect(withDemo.hasMixedDemoAndReal).toBe(true);
    expect(withDemo.excludedDemoCount).toBe(0);
    expect(withDemo.current.totalStudents).toBe(2);

    const withoutDemo = compareTermDatasets(
      { students: baselineStudents, settings: baseSettings },
      { students: currentStudents, settings: currSettings },
      { excludeDemoStudents: true },
    );
    expect(withoutDemo.hasMixedDemoAndReal).toBe(true);
    expect(withoutDemo.excludedDemoCount).toBe(2);
    expect(withoutDemo.baseline.totalStudents).toBe(1);
    expect(withoutDemo.current.totalStudents).toBe(1);
    expect(withoutDemo.kpiDeltas.averageScore).toBe(15);
  });

  it("escapes CSV formula prefixes on text cells while keeping negative numeric deltas unescaped", () => {
    const baseSettings = makeSettings({ term: "First Term" });
    const currSettings = makeSettings({ term: "Second Term" });

    const baselineStudents: StudentRecord[] = [
      makeStudent("s1", "=CMD('calc')", {
        ...makeFullScores(80),
        "+EvilSubject": [24, 56],
      }),
    ];
    const currentStudents: StudentRecord[] = [
      makeStudent("s1", "=CMD('calc')", {
        ...makeFullScores(65),
        "+EvilSubject": [18, 42],
      }),
    ];

    const result = compareTermDatasets(
      { students: baselineStudents, settings: baseSettings },
      { students: currentStudents, settings: currSettings },
    );

    const csv = buildTermComparisonCSVContent(result);
    expect(csv).toContain(`"'=CMD('calc')"`);
    expect(csv).toContain(`"'+EvilSubject"`);
    // Negative delta remains a numeric cell (not prefixed with apostrophe)
    expect(csv).toContain(`"-15"`);
    expect(csv).not.toContain(`"'-15"`);
  });

  it("counts an ungraded duplicate-ID record accurately without misclassifying it as graded", () => {
    const baseSettings = makeSettings({ term: "First Term" });
    const currSettings = makeSettings({ term: "Second Term" });

    const baselineStudents: StudentRecord[] = [
      makeStudent("dup-id", "Kofi Graded", makeFullScores(70), { gender: "Male" }),
      makeStudent("dup-id", "Kofi Ungraded", {}, { gender: "Male" }),
    ];
    const currentStudents: StudentRecord[] = [
      makeStudent("c1", "Ama Current", makeFullScores(80), { gender: "Female" }),
    ];

    const result = compareTermDatasets(
      { students: baselineStudents, settings: baseSettings },
      { students: currentStudents, settings: currSettings },
      { mode: "aggregate" },
    );

    expect(result.baseline.totalStudents).toBe(2);
    expect(result.baseline.gradedStudents).toBe(1);
    expect(result.baseline.ungradedStudents).toBe(1);
  });

  it("supports opt-in includePendingStudents comparison on shared scored subjects while guarding zero-overlap pending pairs", () => {
    const baseSettings = makeSettings({ term: "First Term" });
    const currSettings = makeSettings({ term: "Second Term" });

    const baselineStudents: StudentRecord[] = [
      // Missing Computing in baseline -> pending; shared scored with current: Math (60), Science (50) -> avg 55
      makeStudent("p-shared", "Yaw Pending", {
        ...makeFullScores(50),
        Mathematics: [18, 42], // 60
        Science: [15, 35], // 50
        Computing: [0, 0],
      }),
      // Only English scored in baseline vs only Mathematics scored in current -> 0 shared scored subjects
      makeStudent("p-disjoint", "Abena Disjoint", {
        ...makeFullScores(0),
        "English Language": [20, 50],
      }),
    ];

    const currentStudents: StudentRecord[] = [
      makeStudent("p-shared", "Yaw Pending", {
        ...makeFullScores(50),
        Mathematics: [24, 56], // 80
        Science: [21, 49], // 70
        Computing: [0, 0], // still pending
      }),
      makeStudent("p-disjoint", "Abena Disjoint", {
        ...makeFullScores(0),
        Mathematics: [25, 55],
      }),
    ];

    // Default (includePendingStudents: false) excludes both pending pairs
    const strictResult = compareTermDatasets(
      { students: baselineStudents, settings: baseSettings },
      { students: currentStudents, settings: currSettings },
    );
    expect(strictResult.cohortSummary?.pendingMatchedCount).toBe(2);
    expect(strictResult.cohortSummary?.excludedPendingCount).toBe(2);
    expect(strictResult.mostImproved).toHaveLength(0);

    // Opt-in (includePendingStudents: true) compares p-shared on its 6 shared scored subjects (incl. Math 60->80, Science 50->70),
    // keeps deltaAggregate null, and keeps p-disjoint excluded due to 0 overlapping scored subjects
    const optInResult = compareTermDatasets(
      { students: baselineStudents, settings: baseSettings },
      { students: currentStudents, settings: currSettings },
      { includePendingStudents: true },
    );

    const byId = new Map(optInResult.matchedStudents.map((m) => [m.currentStudentId, m]));
    const shared = byId.get("p-shared")!;
    expect(shared.comparisonStatus).toBe("comparable");
    expect(shared.isPendingPair).toBe(true);
    expect(shared.comparedOnSharedSubjects).toBe(true);
    // 5 shared subjects: Eng(50->50), Math(60->80), Sci(50->70), Soc(50->50), RME(50->50) => 52.0 -> 60.0 (+8.0)
    expect(shared.baselineAverage).toBe(52);
    expect(shared.currentAverage).toBe(60);
    expect(shared.deltaAverage).toBe(8);
    expect(shared.deltaAggregate).toBeNull();
    expect(optInResult.mostImproved.map((s) => s.currentStudentId)).toEqual(["p-shared"]);

    const disjoint = byId.get("p-disjoint")!;
    expect(disjoint.comparisonStatus).toBe("pending");
    expect(disjoint.comparedOnSharedSubjects).toBe(false);
    expect(disjoint.deltaAverage).toBeNull();

    expect(optInResult.cohortSummary?.pendingMatchedCount).toBe(2);
    expect(optInResult.cohortSummary?.excludedPendingCount).toBe(1);
    expect(optInResult.cohortSummary?.comparableCount).toBe(1);

    const csv = buildTermComparisonCSVContent(optInResult);
    expect(csv).toContain("Matched (Pending - Shared Subjects)");
  });
});

describe("multiTermTrajectory", () => {
  it("sorts checkpoints chronologically across Terms, Semesters, Mocks, Academic Years, and active current term", () => {
    const termlyMixed: MultiTermCheckpointInput[] = [
      {
        id: "t3",
        sourceKind: "current",
        students: [],
        settings: makeSettings({ academicYear: "2025/2026", term: "Third Term" }),
      },
      {
        id: "t1",
        sourceKind: "snapshot",
        students: [],
        settings: makeSettings({ academicYear: "2025/2026", term: "First Term" }),
      },
      {
        id: "t2-prev",
        sourceKind: "snapshot",
        students: [],
        settings: makeSettings({ academicYear: "2024/2025", term: "Third Term" }),
      },
      {
        id: "t2",
        sourceKind: "snapshot",
        students: [],
        settings: makeSettings({ academicYear: "2025/2026", term: "Second Term" }),
      },
    ];
    expect(sortTrajectoryCheckpoints(termlyMixed).map((c) => c.id)).toEqual([
      "t2-prev",
      "t1",
      "t2",
      "t3",
    ]);

    const mocksOutOfOrder: MultiTermCheckpointInput[] = [
      {
        id: "m3",
        label: "Mock 3 • Third Term • 2025/2026",
        sourceKind: "current",
        students: [],
        settings: makeSettings({
          academicYear: "2025/2026",
          term: "Second Term",
          examType: "MOCK",
          classScoreMax: 0,
          examScoreMax: 100,
        }),
      },
      {
        id: "m1",
        label: "Mock 1 • Second Term • 2025/2026",
        sourceKind: "snapshot",
        students: [],
        settings: makeSettings({
          academicYear: "2025/2026",
          term: "Second Term",
          examType: "MOCK",
          classScoreMax: 0,
          examScoreMax: 100,
        }),
      },
      {
        id: "m2",
        label: "2nd Mock • Second Term • 2025/2026",
        sourceKind: "snapshot",
        students: [],
        settings: makeSettings({
          academicYear: "2025/2026",
          term: "Second Term",
          examType: "MOCK",
          classScoreMax: 0,
          examScoreMax: 100,
        }),
      },
    ];
    expect(sortTrajectoryCheckpoints(mocksOutOfOrder).map((c) => c.id)).toEqual([
      "m1",
      "m2",
      "m3",
    ]);

    const semestersSamePeriodCurrent: MultiTermCheckpointInput[] = [
      {
        id: "s1-curr",
        sourceKind: "current",
        students: [],
        settings: makeSettings({ academicYear: "2025/2026", term: "First Semester" }),
      },
      {
        id: "s1-snap",
        sourceKind: "snapshot",
        students: [],
        settings: makeSettings({ academicYear: "2025/2026", term: "First Semester" }),
      },
    ];
    expect(sortTrajectoryCheckpoints(semestersSamePeriodCurrent).map((c) => c.id)).toEqual([
      "s1-snap",
      "s1-curr",
    ]);
  });

  it("computes multi-point class & subject series across 4 checkpoints and emits null (not 0) for ungraded post-rollover terms", () => {
    const s1 = makeStudent("s1", "Ama Serwaa", makeFullScores(60));
    const s2 = makeStudent("s2", "Kofi Mensah", makeFullScores(70));
    const t1 = makeStudent("s1", "Ama Serwaa", makeFullScores(70));
    const t1b = makeStudent("s2", "Kofi Mensah", makeFullScores(70));
    const t2 = makeStudent("s1", "Ama Serwaa", makeFullScores(80));
    const t2b = makeStudent("s2", "Kofi Mensah", makeFullScores(80));

    const result = buildMultiTermTrajectory([
      {
        id: "cp-3",
        sourceKind: "snapshot",
        students: [t2, t2b],
        settings: makeSettings({ academicYear: "2025/2026", term: "Third Term" }),
      },
      {
        id: "cp-1",
        sourceKind: "snapshot",
        students: [s1, s2],
        settings: makeSettings({ academicYear: "2025/2026", term: "First Term" }),
      },
      {
        id: "cp-2",
        sourceKind: "snapshot",
        students: [t1, t1b],
        settings: makeSettings({ academicYear: "2025/2026", term: "Second Term" }),
      },
      {
        id: "cp-4-rollover",
        sourceKind: "current",
        students: [makeStudent("s1", "Ama Serwaa", {}), makeStudent("s2", "Kofi Mensah", {})],
        settings: makeSettings({ academicYear: "2026/2027", term: "First Term" }),
      },
    ]);

    expect(result.checkpoints.map((c) => c.id)).toEqual(["cp-1", "cp-2", "cp-3", "cp-4-rollover"]);
    expect(result.classOverviewSeries.map((p) => p.averageScore)).toEqual([65, 70, 80, null]);
    expect(result.classOverviewSeries[3].meanAggregate).toBeNull();
    expect(result.overallDeltas.hasComparableSpan).toBe(true);
    expect(result.overallDeltas.averageScore).toBe(15);
    expect(result.overallDeltas.fromLabel).toBe("T1 '25/26");
    expect(result.overallDeltas.toLabel).toBe("T3 '25/26");

    expect(result.subjectChartData).toHaveLength(4);
    expect(result.subjectChartData[3].Mathematics).toBeNull();
  });

  it("matches students across 3+ terms deterministically and leaves null gaps for absent checkpoints", () => {
    const result = buildMultiTermTrajectory([
      {
        id: "t1",
        sourceKind: "snapshot",
        settings: makeSettings({ term: "First Term" }),
        students: [
          makeStudent("uuid-ama", "Ama Serwaa", makeFullScores(60), { gender: "Female" }),
          makeStudent("t1-yaw", "Yaw Appiah", makeFullScores(62), {
            gender: "Male",
            admissionNumber: " adm-101 ",
          }),
          makeStudent("t1-rev", "Kwame Mensah", makeFullScores(55), { gender: "Male" }),
          makeStudent("t1-h1", "Abena Osei", makeFullScores(70), {
            gender: "Female",
            dateOfBirth: "2012-03-14",
          }),
          makeStudent("t1-h2", "Abena Osei", makeFullScores(50), {
            gender: "Female",
            dateOfBirth: "2012-11-02",
          }),
          makeStudent("t1-left", "Esi Left", makeFullScores(64), { gender: "Female" }),
        ],
      },
      {
        id: "t2",
        sourceKind: "snapshot",
        settings: makeSettings({ term: "Second Term" }),
        students: [
          // Ama is absent in Term 2!
          makeStudent("t2-yaw", "Yaw K. Appiah", makeFullScores(72), {
            gender: "Male",
            admissionNumber: "ADM-101",
          }),
          makeStudent("t2-rev", "Mensah Kwame", makeFullScores(65), { gender: "Male" }),
          makeStudent("t2-h1", "Abena Osei", makeFullScores(76), {
            gender: "Female",
            dateOfBirth: "2012-03-14",
          }),
          makeStudent("t2-h2", "Abena Osei", makeFullScores(58), {
            gender: "Female",
            dateOfBirth: "2012-11-02",
          }),
        ],
      },
      {
        id: "t3",
        sourceKind: "current",
        settings: makeSettings({ term: "Third Term" }),
        students: [
          makeStudent("uuid-ama", "Ama Serwaa-Boateng", makeFullScores(78), { gender: "Female" }),
          makeStudent("t3-yaw", "Yaw Appiah", makeFullScores(80), {
            gender: "Male",
            admissionNumber: "ADM-101",
          }),
          makeStudent("t3-rev", "Kwame Mensah", makeFullScores(75), { gender: "Male" }),
          makeStudent("t3-h1", "Abena Osei", makeFullScores(84), {
            gender: "Female",
            dateOfBirth: "2012-03-14",
          }),
          makeStudent("t3-h2", "Abena Osei", makeFullScores(62), {
            gender: "Female",
            dateOfBirth: "2012-11-02",
          }),
          makeStudent("t3-new", "Kojo New", makeFullScores(69), { gender: "Male" }),
        ],
      },
    ]);

    expect(result.effectiveMode).toBe("longitudinal");
    expect(result.studentTrajectories).toHaveLength(5);
    expect(result.singleCheckpointStudents.map((s) => s.id).sort()).toEqual(["t1-left", "t3-new"]);

    const ama = result.studentTrajectories.find((s) => s.name.startsWith("Ama Serwaa"))!;
    expect(ama.presentCount).toBe(2);
    expect(ama.hasAttendanceGaps).toBe(true);
    expect(ama.points.map((p) => p.averageScore)).toEqual([60, null, 78]);
    expect(ama.points[1].status).toBe("absent");
    expect(ama.points[1].present).toBe(false);
    expect(ama.netDeltaAverage).toBe(18);
    expect(ama.trendDirection).toBe("improving");
    expect(ama.alternateNames).toContain("Ama Serwaa");

    const yaw = result.studentTrajectories.find((s) => s.admissionNumber === "ADM-101")!;
    expect(yaw.presentCount).toBe(3);
    expect(yaw.points.map((p) => p.averageScore)).toEqual([62, 72, 80]);
    expect(yaw.matchMethods).toEqual(["admission_number", "admission_number"]);

    const kwame = result.studentTrajectories.find((s) => s.name === "Kwame Mensah")!;
    expect(kwame.points.map((p) => p.averageScore)).toEqual([55, 65, 75]);
    expect(kwame.matchMethods).toEqual(["name_tokens_gender", "name_gender"]);

    // Homonyms disambiguated cleanly by DOB across all 3 terms
    const abenas = result.studentTrajectories.filter((s) => s.name === "Abena Osei");
    expect(abenas).toHaveLength(2);
    expect(abenas.map((a) => a.points.map((p) => p.averageScore)).sort()).toEqual([
      [50, 58, 62],
      [70, 76, 84],
    ]);

    expect(result.cohortSummary?.partialAttendanceCount).toBe(1);
    expect(result.cohortSummary?.fullAttendanceCount).toBe(4);
    expect(result.cohortSummary?.singleCheckpointCount).toBe(2);
  });

  it("supports multi-term manual links across non-adjacent terms while ignoring stale links", () => {
    const result = buildMultiTermTrajectory(
      [
        {
          id: "cp-1",
          sourceKind: "snapshot",
          settings: makeSettings({ term: "First Term" }),
          students: [makeStudent("s-a", "Kofi A.", makeFullScores(60), { gender: "Male" })],
        },
        {
          id: "cp-2",
          sourceKind: "snapshot",
          settings: makeSettings({ term: "Second Term" }),
          students: [makeStudent("s-other", "Other Student", makeFullScores(70), { gender: "Female" })],
        },
        {
          id: "cp-3",
          sourceKind: "current",
          settings: makeSettings({ term: "Third Term" }),
          students: [makeStudent("s-b", "Kofi A.-Mensah", makeFullScores(78), { gender: "Male" })],
        },
      ],
      {
        manualLinks: [
          {
            sourceCheckpointId: "cp-1",
            sourceStudentId: "s-a",
            targetCheckpointId: "cp-3",
            targetStudentId: "s-b",
          },
          {
            sourceCheckpointId: "cp-1",
            sourceStudentId: "non-existent",
            targetCheckpointId: "cp-3",
            targetStudentId: "s-b",
          },
        ],
      },
    );

    expect(result.effectiveMode).toBe("longitudinal");
    expect(result.studentTrajectories).toHaveLength(1);
    expect(result.studentTrajectories[0].points.map((p) => p.averageScore)).toEqual([60, null, 78]);
    expect(result.studentTrajectories[0].matchMethods).toEqual(["manual"]);
    expect(result.cohortSummary?.manualLinksAppliedCount).toBe(1);
  });

  it("supports Aggregate / YoY mode across years, aligns GES aliases, and keeps subject gaps null", () => {
    const result = buildMultiTermTrajectory(
      [
        {
          id: "y23",
          sourceKind: "snapshot",
          settings: makeSettings({
            academicYear: "2023/2024",
            term: "First Term",
            defaultSubjects: ["English Language", "Maths", "R.M.E.", "French"],
          }),
          students: [
            makeStudent("y23-1", "Cohort 2023", {
              "English Language": [20, 40],
              Maths: [18, 42],
              "R.M.E.": [24, 56],
              French: [18, 42],
            }),
          ],
        },
        {
          id: "y24",
          sourceKind: "snapshot",
          settings: makeSettings({
            academicYear: "2024/2025",
            term: "First Term",
            defaultSubjects: ["English Language", "Mathematics", "RME"],
          }),
          students: [
            makeStudent("y24-1", "Cohort 2024", {
              "English Language": [21, 49],
              Mathematics: [21, 49],
              RME: [24, 56],
            }),
          ],
        },
        {
          id: "y25",
          sourceKind: "current",
          settings: makeSettings({
            academicYear: "2025/2026",
            term: "First Term",
            defaultSubjects: ["English Language", "Mathematics", "RME", "Computing"],
          }),
          students: [
            makeStudent("y25-1", "Cohort 2025", {
              "English Language": [24, 56],
              Mathematics: [24, 56],
              RME: [27, 63],
              Computing: [24, 56],
            }),
          ],
        },
      ],
      { mode: "aggregate" },
    );

    expect(result.effectiveMode).toBe("aggregate");
    expect(result.cohortSummary).toBeNull();
    expect(result.studentTrajectories).toHaveLength(0);
    expect(result.checkpoints.map((c) => c.shortLabel)).toEqual([
      "2023/2024",
      "2024/2025",
      "2025/2026",
    ]);

    const math = result.subjectTrends.find((s) => s.subjectName === "Mathematics")!;
    expect(math.points.map((p) => p.average)).toEqual([60, 70, 80]);
    expect(math.netDelta).toBe(20);

    const computing = result.subjectTrends.find((s) => s.subjectName === "Computing")!;
    expect(computing.points.map((p) => p.average)).toEqual([null, null, 80]);
    expect(computing.netDelta).toBeNull();
  });

  it("handles pending students cleanly, disables KG/mixed aggregate trends, excludes demo records, and formula-escapes CSV", () => {
    const pendingTerm1 = makeStudent("p1", "=CMD('x')", {
      ...makeFullScores(60),
      Computing: [0, 0], // 5 scored subjects at 60, Computing unscored -> pending
    });
    const completeTerm2 = makeStudent("p1", "=CMD('x')", makeFullScores(75));
    const completeTerm3 = makeStudent("p1", "=CMD('x')", makeFullScores(85));

    const strict = buildMultiTermTrajectory([
      {
        id: "c1",
        sourceKind: "snapshot",
        settings: makeSettings({ term: "First Term" }),
        students: [pendingTerm1, makeStudent("demo-1", "Demo", makeFullScores(99))],
      },
      {
        id: "c2",
        sourceKind: "snapshot",
        settings: makeSettings({ term: "Second Term" }),
        students: [completeTerm2],
      },
      {
        id: "c3",
        sourceKind: "current",
        settings: makeSettings({ term: "Third Term" }),
        students: [completeTerm3],
      },
    ]);

    expect(strict.hasMixedDemoAndReal).toBe(true);
    const strictTrack = strict.studentTrajectories.find((t) => t.name === "=CMD('x')")!;
    expect(strictTrack.points[0].status).toBe("pending");
    expect(strictTrack.points[0].averageScore).toBeNull();
    expect(strictTrack.netDeltaAverage).toBe(10); // 75 -> 85

    const optIn = buildMultiTermTrajectory(
      [
        {
          id: "c1",
          sourceKind: "snapshot",
          settings: makeSettings({ term: "First Term" }),
          students: [pendingTerm1, makeStudent("demo-1", "Demo", makeFullScores(99))],
        },
        {
          id: "c2",
          sourceKind: "snapshot",
          settings: makeSettings({ term: "Second Term" }),
          students: [completeTerm2],
        },
        {
          id: "c3",
          sourceKind: "current",
          settings: makeSettings({ term: "Third Term" }),
          students: [completeTerm3],
        },
      ],
      { excludeDemoStudents: true, includePendingStudents: true },
    );

    expect(optIn.excludedDemoCount).toBe(1);
    const optInTrack = optIn.studentTrajectories.find((t) => t.name === "=CMD('x')")!;
    expect(optInTrack.points[0].averageScore).toBe(60); // strictly over 5 scored subjects
    expect(optInTrack.netDeltaAverage).toBe(25); // 60 -> 85

    const csv = buildMultiTermTrajectoryCSVContent(optIn);
    expect(csv).toContain(`"'=CMD('x')"`);
    expect(csv).toContain("Class Overview Trajectory");
    expect(csv).toContain("Student Longitudinal Trajectory");

    // Mixed levels disable aggregate trend and emit warning
    const mixedLevels = buildMultiTermTrajectory([
      {
        id: "p",
        sourceKind: "snapshot",
        settings: makeSettings({ level: "PRIMARY" }),
        students: [makeStudent("a", "Ama", makeFullScores(70))],
      },
      {
        id: "j",
        sourceKind: "current",
        settings: makeSettings({ level: "JHS" }),
        students: [makeStudent("a", "Ama", makeFullScores(65))],
      },
    ]);
    expect(mixedLevels.supportsAggregateTrend).toBe(false);
    expect(mixedLevels.warnings.some((w) => w.code === "DIFFERENT_SCHOOL_LEVEL")).toBe(true);
    expect(mixedLevels.overallDeltas.meanAggregate).toBeNull();
  });

  it("orders unnamed active MOCK checkpoint after numbered mocks as 'Current Mock' and resolves manual link names across multi-member tracks", () => {
    const mockResult = buildMultiTermTrajectory([
      {
        id: "m-curr",
        sourceKind: "current",
        settings: makeSettings({
          academicYear: "2025/2026",
          term: "First Term",
          examType: "MOCK",
          classScoreMax: 0,
          examScoreMax: 100,
        }),
        students: [makeStudent("s1", "Ama Serwaa", makeFullScores(82))],
      },
      {
        id: "m2",
        label: "Mock 2 • Second Term • 2025/2026",
        sourceKind: "snapshot",
        settings: makeSettings({
          academicYear: "2025/2026",
          term: "Second Term",
          examType: "MOCK",
          classScoreMax: 0,
          examScoreMax: 100,
        }),
        students: [makeStudent("s1", "Ama Serwaa", makeFullScores(74))],
      },
      {
        id: "m1",
        label: "Mock 1 • First Term • 2025/2026",
        sourceKind: "snapshot",
        settings: makeSettings({
          academicYear: "2025/2026",
          term: "First Term",
          examType: "MOCK",
          classScoreMax: 0,
          examScoreMax: 100,
        }),
        students: [makeStudent("s1", "Ama Serwaa", makeFullScores(65))],
      },
    ]);

    expect(mockResult.checkpoints.map((c) => c.id)).toEqual(["m1", "m2", "m-curr"]);
    expect(mockResult.checkpoints.map((c) => c.shortLabel)).toEqual([
      "Mock 1",
      "Mock 2",
      "Current Mock",
    ]);

    // Attaching an unmatched Term 3 student into an existing Term 1-2 track AND matching Term 2-only renamed member
    const linked = buildMultiTermTrajectory(
      [
        {
          id: "t1",
          sourceKind: "snapshot",
          settings: makeSettings({ term: "First Term" }),
          students: [makeStudent("s-1", "Kofi Mensah", makeFullScores(60), { gender: "Male" })],
        },
        {
          id: "t2",
          sourceKind: "snapshot",
          settings: makeSettings({ term: "Second Term" }),
          students: [makeStudent("s-2", "Kofi Mensah-Adu", makeFullScores(70), { gender: "Male" })],
        },
        {
          id: "t3",
          sourceKind: "current",
          settings: makeSettings({ term: "Third Term" }),
          students: [makeStudent("s-3", "Kofi Mensah", makeFullScores(82), { gender: "Male" })],
        },
      ],
      {
        manualLinks: [
          {
            sourceCheckpointId: "t1",
            sourceStudentId: "s-1",
            targetCheckpointId: "t2",
            targetStudentId: "s-2",
          },
        ],
      },
    );

    expect(linked.studentTrajectories).toHaveLength(1);
    expect(linked.studentTrajectories[0].points.map((p) => p.averageScore)).toEqual([60, 70, 82]);
    expect(linked.resolvedManualLinks).toHaveLength(1);
    expect(linked.resolvedManualLinks[0].sourceName).toBe("Kofi Mensah");
    expect(linked.resolvedManualLinks[0].targetName).toBe("Kofi Mensah-Adu");
    expect(linked.resolvedManualLinks[0].applied).toBe(true);
  });
});
