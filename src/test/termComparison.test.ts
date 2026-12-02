import { describe, expect, it } from "vitest";
import type { SchoolSettings, StudentRecord } from "../types";
import { buildTermComparisonCSVContent, compareTermDatasets } from "../utils/termComparison";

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
