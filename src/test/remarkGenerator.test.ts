import { describe, it, expect, vi } from "vitest";
import { GHANA_REGIONS } from "../constants/ghanaRegions";
import {
  CONDUCT_ENTRIES,
  CONDUCT_TRAITS,
  HEADMASTER_BANK,
  INTEREST_ENTRIES,
  INTERESTS,
  MOCK_REMARK_BANK,
  REMARK_BANK,
} from "../constants/remarks";
import { DEFAULT_SETTINGS } from "../constants/defaultSettings";
import {
  assignClassHeadmasterRemarks,
  compactSubjectName,
  extractSbaExamSignal,
  extractSubjectInsights,
  generateHeadmasterRemark,
  generateTeacherRemark,
  getFilteredConductTraits,
  getFilteredInterests,
  getRandomConductTrait,
  getRandomInterest,
  isFinalExamClass,
  resolveRemarkStage,
  resolveReportHeadmasterRemark,
} from "../utils/remarkGenerator";
import { applyAutoRemarksToStudents, applyAutoRemarksWithSummary } from "../utils/remarksBatch";
import type { ProcessedStudent, SchoolSettings, StudentRecord } from "../types";

const mockStudent: ProcessedStudent = {
  id: "1",
  name: "Test Student",
  className: "SHS 3A",
  gender: "Male",
  age: 17,
  classPosition: "1st",
  aggregate: 6,
  totalScore: 190,
  subjects: [
    {
      id: "sub-1",
      name: "Mathematics",
      classScore: 30,
      examScore: 68,
      totalScore: 98,
      grade: "A1",
      remark: "Excellent",
    },
    {
      id: "sub-2",
      name: "English Language",
      classScore: 25,
      examScore: 67,
      totalScore: 92,
      grade: "A1",
      remark: "Excellent",
    },
  ],
  averageScore: 95,
};

describe("Ghana 16-Region, Level & School-Type Interest / Conduct Banks", () => {
  it("covers all 16 regions of Ghana with zero duplicate interests", () => {
    expect(GHANA_REGIONS).toHaveLength(16);
    const uniqueInterests = new Set(INTERESTS);
    expect(uniqueInterests.size).toBe(INTERESTS.length);

    for (const region of GHANA_REGIONS) {
      const regionSpecific = INTEREST_ENTRIES.filter(
        (entry) => entry.regions !== "ALL" && entry.regions.includes(region.id),
      );
      expect(regionSpecific.length).toBeGreaterThanOrEqual(5);
      const kgSafeRegional = regionSpecific.filter((entry) => entry.levels.includes("KG"));
      expect(kgSafeRegional.length).toBeGreaterThanOrEqual(4);
    }

    expect(new Set(CONDUCT_TRAITS).size).toBe(CONDUCT_TRAITS.length);
  });

  it("provides deep unique pools across all levels, school types, and headteacher tiers for multi-stream schools", () => {
    const levels = ["KG", "PRIMARY", "JHS", "SHS"] as const;
    const tiers = ["OUTSTANDING", "VERY_GOOD", "GOOD", "AVERAGE", "NEEDS_SUPPORT"] as const;

    for (const level of levels) {
      for (const tier of tiers) {
        const pool = REMARK_BANK[level][tier];
        expect(pool.length).toBeGreaterThanOrEqual(50);
        expect(new Set(pool).size).toBe(pool.length);
      }

      for (const schoolType of ["STANDARD", "ISLAMIC"] as const) {
        const conductPool = getFilteredConductTraits({ level, schoolType });
        expect(conductPool.length).toBeGreaterThanOrEqual(70);
      }
    }

    for (const tier of ["EXCELLENT", "VERY_GOOD", "GOOD", "AVERAGE", "NEEDS_SUPPORT"] as const) {
      const pool = HEADMASTER_BANK.GENERAL[tier];
      expect(pool.length).toBeGreaterThanOrEqual(50);
      expect(new Set(pool).size).toBe(pool.length);
    }

    for (const tier of ["EXCELLENT", "GOOD", "SATISFACTORY", "ENCOURAGING"] as const) {
      const pool = HEADMASTER_BANK.PROMOTIONAL[tier];
      expect(pool.length).toBeGreaterThanOrEqual(50);
      expect(new Set(pool).size).toBe(pool.length);
    }

    expect(INTEREST_ENTRIES.length).toBeGreaterThanOrEqual(200);
    expect(new Set(INTERESTS).size).toBe(INTEREST_ENTRIES.length);
  });

  it("keeps Punctuality traits visible in manual Browse picker even when attendance is undefined", () => {
    const autoPick = getFilteredConductTraits({ level: "JHS", schoolType: "STANDARD" });
    expect(autoPick.some((e) => e.text === "Always punctual to school and morning assembly.")).toBe(
      false,
    );

    const picker = getFilteredConductTraits({
      level: "JHS",
      schoolType: "STANDARD",
      ignoreAttendanceFilter: true,
    });
    expect(picker.some((e) => e.category === "PUNCTUALITY")).toBe(true);
    expect(picker.some((e) => e.text === "Always punctual to school and morning assembly.")).toBe(
      true,
    );
  });

  it("keeps universal default region-neutral and exposes regional interests only when region is set", () => {
    const universal = getFilteredInterests({ level: "PRIMARY", schoolType: "STANDARD" });
    expect(universal.every((entry) => entry.regions === "ALL")).toBe(true);

    const northern = getFilteredInterests({
      level: "PRIMARY",
      schoolType: "STANDARD",
      region: "NORTHERN",
    });
    expect(northern.some((entry) => entry.text.includes("Damba"))).toBe(true);
    expect(northern.some((entry) => entry.text.includes("Agbadza"))).toBe(false);

    const volta = getFilteredInterests({
      level: "JHS",
      schoolType: "STANDARD",
      region: "VOLTA",
    });
    expect(volta.some((entry) => entry.text.includes("Agbadza"))).toBe(true);
    expect(volta.some((entry) => entry.text.includes("Damba"))).toBe(false);
  });

  it("filters interests & conduct traits strictly by School Level and School Type", () => {
    const kgInterests = getFilteredInterests({ level: "KG", schoolType: "STANDARD" }).map(
      (e) => e.text,
    );
    expect(kgInterests).not.toContain("National Science and Math Quiz (NSMQ) Prep");
    expect(kgInterests).not.toContain("Coding and Programming");

    const islamicInterests = getFilteredInterests({ level: "JHS", schoolType: "ISLAMIC" }).map(
      (e) => e.text,
    );
    expect(islamicInterests).toContain("Ghana Muslim Students Association (GMSA)");
    expect(islamicInterests).not.toContain("Scripture Union (SU)");
    expect(islamicInterests).not.toContain("Catholic Students Union (CASU)");

    const standardInterests = getFilteredInterests({ level: "JHS", schoolType: "STANDARD" }).map(
      (e) => e.text,
    );
    expect(standardInterests).toContain("Scripture Union (SU)");
    expect(standardInterests).not.toContain("Ghana Muslim Students Association (GMSA)");

    const islamicConduct = getFilteredConductTraits({ level: "PRIMARY", schoolType: "ISLAMIC" }).map(
      (e) => e.text,
    );
    expect(islamicConduct.some((text) => text.includes("Islamic prayers"))).toBe(true);
    expect(islamicConduct.some((text) => text.includes("morning devotion"))).toBe(false);
  });

  it("never auto-picks NEEDS_ATTENTION conduct traits unless explicitly requested", () => {
    const attentionSet = new Set(
      CONDUCT_ENTRIES.filter((entry) => entry.tone === "NEEDS_ATTENTION").map((e) => e.text),
    );
    expect(attentionSet.size).toBeGreaterThan(0);

    for (let i = 0; i < 40; i++) {
      const picked = getRandomConductTrait(undefined, {
        level: "JHS",
        schoolType: "STANDARD",
        averageScore: 38,
        attendancePct: 60,
      });
      expect(attentionSet.has(picked)).toBe(false);
    }

    const pickerTraits = getFilteredConductTraits({
      level: "JHS",
      schoolType: "STANDARD",
      allowNeedsAttention: true,
    });
    expect(pickerTraits.some((entry) => entry.tone === "NEEDS_ATTENTION")).toBe(true);
  });

  it("avoids returning excluded current conduct trait and interest", () => {
    const currentConduct = getRandomConductTrait(undefined, { level: "PRIMARY" });
    for (let i = 0; i < 15; i++) {
      expect(getRandomConductTrait(currentConduct, { level: "PRIMARY" })).not.toBe(currentConduct);
    }

    const currentInterest = getRandomInterest(undefined, { level: "PRIMARY" });
    for (let i = 0; i < 15; i++) {
      expect(getRandomInterest(currentInterest, { level: "PRIMARY" })).not.toBe(currentInterest);
    }
  });
});

describe("Elite Hybrid Teacher Remark Engine", () => {
  it("gates BECE / WASSCE exam wording strictly to JHS 3 / Basic 9 / SHS 3 or MOCK", () => {
    expect(isFinalExamClass("JHS 1A", "JHS")).toBe(false);
    expect(isFinalExamClass("Basic 8", "JHS")).toBe(false);
    expect(isFinalExamClass("JHS 3B", "JHS")).toBe(true);
    expect(isFinalExamClass("Basic 9 Gold", "JHS")).toBe(true);
    expect(isFinalExamClass("SHS 2 Science", "SHS")).toBe(false);
    expect(isFinalExamClass("SHS 3 Arts 1", "SHS")).toBe(true);

    for (let i = 0; i < 25; i++) {
      const jhs1Remark = generateTeacherRemark(
        { ...mockStudent, className: "JHS 1A", averageScore: 88 },
        95,
        100,
        "JHS",
        [],
        { className: "JHS 1A", includeSubjectInsights: false },
      );
      expect(jhs1Remark).not.toMatch(/BECE|WASSCE/i);
    }

    const mockRemark = generateTeacherRemark(
      { ...mockStudent, className: "JHS 3A", averageScore: 82 },
      undefined,
      0,
      "JHS",
      [],
      { examType: "MOCK", includeSubjectInsights: false },
    );
    expect(MOCK_REMARK_BANK.JHS.OUTSTANDING).toContain(mockRemark);
  });

  it("extracts concise subject strength & core focus insights when spread warrants it", () => {
    const unevenStudent: ProcessedStudent = {
      ...mockStudent,
      averageScore: 68,
      subjects: [
        {
          id: "1",
          name: "Integrated Science",
          classScore: 34,
          examScore: 52,
          totalScore: 86,
          grade: 1,
          remark: "Highest",
        },
        {
          id: "2",
          name: "Mathematics",
          classScore: 18,
          examScore: 32,
          totalScore: 50,
          grade: 6,
          remark: "Credit",
        },
      ],
    };

    const insight = extractSubjectInsights(unevenStudent);
    expect(insight).toBe("Strong in Integrated Science; focus on Mathematics.");

    const remarkWithInsight = generateTeacherRemark(unevenStudent, 95, 100, "JHS", [], {
      className: "JHS 2A",
      includeSubjectInsights: true,
    });
    expect(remarkWithInsight).toContain("Strong in Integrated Science; focus on Mathematics.");
    expect(remarkWithInsight.length).toBeLessThanOrEqual(175);

    const remarkWithoutInsight = generateTeacherRemark(unevenStudent, 95, 100, "JHS", [], {
      className: "JHS 2A",
      includeSubjectInsights: false,
    });
    expect(remarkWithoutInsight).not.toContain("Strong in Integrated Science");
  });

  it("compacts verbose GES subject names so insights are preserved within single-A4 length limits", () => {
    expect(compactSubjectName("Religious and Moral Education")).toBe("R.M.E.");
    expect(compactSubjectName("Our World Our People")).toBe("OWOP");
    expect(compactSubjectName("Information and Communication Technology")).toBe("ICT");

    const verboseStudent: ProcessedStudent = {
      ...mockStudent,
      className: "Basic 5",
      averageScore: 68,
      subjects: [
        {
          id: "1",
          name: "Religious and Moral Education",
          classScore: 44,
          examScore: 44,
          totalScore: 88,
          grade: 1,
          remark: "Highest",
        },
        {
          id: "2",
          name: "Our World Our People",
          classScore: 22,
          examScore: 26,
          totalScore: 48,
          grade: 4,
          remark: "Pass",
        },
      ],
    };

    expect(extractSubjectInsights(verboseStudent, { compact: true })).toBe(
      "Strong in R.M.E.; focus on OWOP.",
    );
    expect(
      extractSubjectInsights(verboseStudent, { compact: true, singleFocusOnly: true }),
    ).toBe("Focus on OWOP.");

    const ultraVerboseStudent: ProcessedStudent = {
      ...verboseStudent,
      subjects: [
        {
          ...verboseStudent.subjects[0],
          name: "Information and Communication Technology and Practical Applied Digital Systems",
        },
        {
          ...verboseStudent.subjects[1],
          name: "Religious and Moral Education and Contemporary Ghanaian Ethics Studies",
        },
      ],
    };
    const remark = generateTeacherRemark(ultraVerboseStudent, 65, 70, "PRIMARY", [], {
      includeSubjectInsights: true,
    });
    expect(remark.length).toBeLessThanOrEqual(175);
    expect(remark).toMatch(/ICT|R\.M\.E\./);
  });

  it("adds attendance nuance for irregular top scorers and regular struggling learners without penalizing undefined attendance", () => {
    const topLowAttendance = generateTeacherRemark(mockStudent, 50, 100, "SHS", [], {
      className: "SHS 2",
    });
    expect(topLowAttendance).toContain("More regular attendance");

    const lowHighAttendance = generateTeacherRemark(
      { ...mockStudent, averageScore: 42 },
      95,
      100,
      "PRIMARY",
    );
    expect(lowHighAttendance).toContain("Commendable attendance");

    const undefinedAttendance = generateTeacherRemark(mockStudent, undefined, 0, "PRIMARY", [], {
      includeSubjectInsights: false,
    });
    expect(undefinedAttendance).not.toContain("More regular attendance");
  });
});

describe("Fixed & Context-Aware Headmaster Remark Engine", () => {
  it("eliminates SHS Excellent leak from GENERAL.POOR and prevents promotion wording in First/Second Term", () => {
    for (const remark of HEADMASTER_BANK.GENERAL.NEEDS_SUPPORT) {
      expect(remark).not.toMatch(/WASSCE|academic superstar|next class/i);
    }
    for (const remark of HEADMASTER_BANK.GENERAL.POOR) {
      expect(remark).not.toMatch(/WASSCE|academic superstar|next class/i);
    }

    const firstTermFailing = generateHeadmasterRemark(32, "First Term", [], "seed-fail");
    expect(firstTermFailing).not.toMatch(/promoted|next class|vacation|holiday/i);

    const thirdTermFailing = generateHeadmasterRemark(32, "Third Term", [], "seed-fail-3");
    expect(thirdTermFailing).not.toMatch(/made it to the next class|promoted/i);
  });

  it("recognizes Second Semester, MOCK mode, KG level, and promotionStatus overrides", () => {
    const secondSemPromo = generateHeadmasterRemark(85, "Second Semester", [], "sem-2");
    expect(HEADMASTER_BANK.PROMOTIONAL.EXCELLENT).toContain(secondSemPromo);

    const repeatedRemark = generateHeadmasterRemark(45, "Third Term", [], "rep-1", {
      promotionStatus: "Repeated JHS 1",
    });
    expect(HEADMASTER_BANK.PROMOTIONAL.REPEATED).toContain(repeatedRemark);
    expect(repeatedRemark).not.toMatch(/Promoted to/i);

    const probationRemark = generateHeadmasterRemark(49, "Third Term", [], "prob-1", {
      promotionStatus: "Promoted on Probation",
    });
    expect(HEADMASTER_BANK.PROMOTIONAL.PROBATION).toContain(probationRemark);

    const mockHead = generateHeadmasterRemark(84, "First Term", [], "mock-1", {
      examType: "MOCK",
    });
    expect(HEADMASTER_BANK.MOCK.EXCELLENT).toContain(mockHead);

    const kgHead = generateHeadmasterRemark(84, "First Term", [], "kg-1", {
      level: "KG",
    });
    expect(HEADMASTER_BANK.KG_GENERAL.EXCELLENT).toContain(kgHead);
  });

  it("prefers explicit per-student headmasterRemark override in resolveReportHeadmasterRemark", () => {
    const settings: SchoolSettings = { ...DEFAULT_SETTINGS, term: "First Term", level: "PRIMARY" };
    const overridden = resolveReportHeadmasterRemark(
      { ...mockStudent, headmasterRemark: "Special Headteacher commendation for neatness." },
      settings,
    );
    expect(overridden).toBe("Special Headteacher commendation for neatness.");
  });
});

describe("Batch Auto-Remarks Engine (applyAutoRemarksWithSummary & applyAutoRemarksToStudents)", () => {
  const baseSettings: SchoolSettings = {
    ...DEFAULT_SETTINGS,
    level: "JHS",
    className: "JHS 2A",
    region: "ASHANTI",
    totalAttendanceDays: 70,
  };

  it("preserves custom remarks in fill_empty mode, skips unscored students, and deduplicates across classmates", () => {
    const students: StudentRecord[] = [
      {
        id: "s1",
        name: "Ama",
        className: "JHS 2A",
        gender: "Female",
        attendancePresent: 68,
        teacherRemark: "Custom manual remark.",
        conduct: "Very polite.",
        interest: "Adowa Cultural Dance",
        subjects: [
          { id: "m1", name: "Mathematics", classScore: 42, examScore: 44 },
          { id: "e1", name: "English Language", classScore: 40, examScore: 42 },
        ],
      },
      {
        id: "s2",
        name: "Kwame",
        className: "JHS 2A",
        gender: "Male",
        attendancePresent: 66,
        subjects: [
          { id: "m2", name: "Mathematics", classScore: 40, examScore: 42 },
          { id: "e2", name: "English Language", classScore: 39, examScore: 41 },
        ],
      },
      {
        id: "s3",
        name: "Yaw",
        className: "JHS 2A",
        gender: "Male",
        attendancePresent: 65,
        subjects: [
          { id: "m3", name: "Mathematics", classScore: 41, examScore: 43 },
          { id: "e3", name: "English Language", classScore: 40, examScore: 42 },
        ],
      },
      {
        id: "s4",
        name: "Esi Unscored",
        className: "JHS 2A",
        gender: "Female",
        subjects: [
          { id: "m4", name: "Mathematics", classScore: 0, examScore: 0 },
          { id: "e4", name: "English Language", classScore: 0, examScore: 0 },
        ],
      },
    ];

    const onProgress = vi.fn();
    const res = applyAutoRemarksWithSummary(students, baseSettings, onProgress, {
      mode: "fill_empty",
    });

    expect(res.preservedCount).toBe(1);
    expect(res.skippedUnscoredCount).toBe(1);
    expect(res.updatedCount).toBe(2);
    expect(res.students[0].teacherRemark).toBe("Custom manual remark.");
    expect(res.students[0].conduct).toBe("Very polite.");
    expect(res.students[0].interest).toBe("Adowa Cultural Dance");

    expect(res.students[1].teacherRemark).toBeTruthy();
    expect(res.students[2].teacherRemark).toBeTruthy();
    expect(res.students[1].teacherRemark).not.toBe(res.students[2].teacherRemark);
    expect(res.students[1].conduct).not.toBe(res.students[2].conduct);
    expect(res.students[1].interest).not.toBe(res.students[2].interest);
    expect(res.students[1].interest).not.toBe("Adowa Cultural Dance");
    expect(res.students[2].interest).not.toBe("Adowa Cultural Dance");

    expect(res.students[3].teacherRemark).toBeUndefined();
    expect(res.students[3].conduct).toBeUndefined();
    expect(res.students[3].interest).toBeUndefined();

    const overwritten = applyAutoRemarksToStudents(students, baseSettings, undefined, {
      mode: "overwrite_all",
    });
    expect(overwritten[0].teacherRemark).not.toBe("Custom manual remark.");
    expect(overwritten[3].teacherRemark).toBeUndefined();
  });

  it("generates zero duplicate teacher remarks and conduct traits across a 50-student class", () => {
    const scoreBands = [
      { classScore: 44, examScore: 46 }, // OUTSTANDING
      { classScore: 37, examScore: 38 }, // VERY_GOOD
      { classScore: 32, examScore: 33 }, // GOOD
      { classScore: 27, examScore: 28 }, // AVERAGE
      { classScore: 18, examScore: 20 }, // NEEDS_SUPPORT
    ];

    const fiftyStudents: StudentRecord[] = Array.from({ length: 50 }, (_, idx) => {
      const band = scoreBands[idx % scoreBands.length];
      return {
        id: `stu-${idx + 1}`,
        name: `Student ${idx + 1}`,
        className: "JHS 2A",
        gender: idx % 2 === 0 ? "Female" : "Male",
        attendancePresent: 66,
        subjects: [
          { id: `m-${idx}`, name: "Mathematics", classScore: band.classScore, examScore: band.examScore },
          { id: `e-${idx}`, name: "English Language", classScore: band.classScore, examScore: band.examScore },
        ],
      };
    });

    const result = applyAutoRemarksWithSummary(fiftyStudents, baseSettings, undefined, {
      mode: "fill_empty",
      includeSubjectInsights: false,
    });

    expect(result.updatedCount).toBe(50);
    const remarks = result.students.map((s) => s.teacherRemark);
    const conducts = result.students.map((s) => s.conduct);
    expect(new Set(remarks).size).toBe(50);
    expect(new Set(conducts).size).toBe(50);
  });

  it("resolves all 7 Ghanaian developmental stages and detects SBA-vs-Exam score divergence", () => {
    expect(resolveRemarkStage("KG", "KG 1")).toBe("KG");
    expect(resolveRemarkStage("PRIMARY", "Basic 1A")).toBe("LOWER_PRIMARY");
    expect(resolveRemarkStage("PRIMARY", "BS 3")).toBe("LOWER_PRIMARY");
    expect(resolveRemarkStage("PRIMARY", "Basic 5B")).toBe("UPPER_PRIMARY");
    expect(resolveRemarkStage("JHS", "JHS 2A")).toBe("JHS_LOWER");
    expect(resolveRemarkStage("JHS", "Basic 9 Gold")).toBe("JHS_FINAL");
    expect(resolveRemarkStage("SHS", "SHS 3 Science")).toBe("SHS_FINAL");

    const strongSbaWeakExam: ProcessedStudent = {
      ...mockStudent,
      averageScore: 70,
      subjects: [
        { id: "1", name: "Math", classScore: 45, examScore: 25, totalScore: 70, grade: 3, remark: "Good" },
        { id: "2", name: "English", classScore: 45, examScore: 25, totalScore: 70, grade: 3, remark: "Good" },
      ],
    };
    expect(extractSbaExamSignal(strongSbaWeakExam, 50, 50, "TERMLY")).toMatch(/classwork|SBA/i);
    expect(extractSbaExamSignal(strongSbaWeakExam, 50, 50, "MOCK")).toBeNull();

    const weakSbaStrongExam: ProcessedStudent = {
      ...mockStudent,
      averageScore: 70,
      subjects: [
        { id: "1", name: "Math", classScore: 22, examScore: 48, totalScore: 70, grade: 3, remark: "Good" },
        { id: "2", name: "English", classScore: 22, examScore: 48, totalScore: 70, grade: 3, remark: "Good" },
      ],
    };
    expect(extractSbaExamSignal(weakSbaStrongExam, 50, 50, "TERMLY")).toMatch(/exam/i);
  });

  it("delivers zero collisions across a 300-student multi-stream school, Term 1->Term 2 repeats, and 60-student Headteacher print batch", () => {
    const streams = [
      { className: "Basic 2A", level: "PRIMARY" as const },
      { className: "Basic 5A", level: "PRIMARY" as const },
      { className: "JHS 1A", level: "JHS" as const },
      { className: "JHS 1B", level: "JHS" as const },
      { className: "JHS 1C", level: "JHS" as const },
      { className: "JHS 3A", level: "JHS" as const },
    ];
    const scoreBands = [
      { classScore: 44, examScore: 46 },
      { classScore: 37, examScore: 38 },
      { classScore: 32, examScore: 33 },
      { classScore: 27, examScore: 28 },
      { classScore: 18, examScore: 20 },
    ];

    const usedAcrossSchoolRemarks: string[] = [];
    const usedAcrossSchoolConducts: string[] = [];
    const usedAcrossSchoolInterests: string[] = [];
    const priorTermByStudent: Record<string, string[]> = {};

    for (const stream of streams) {
      const streamSettings: SchoolSettings = {
        ...DEFAULT_SETTINGS,
        level: stream.level,
        className: stream.className,
        region: "ASHANTI",
        totalAttendanceDays: 70,
        classScoreMax: 50,
        examScoreMax: 50,
      };
      const students: StudentRecord[] = Array.from({ length: 50 }, (_, idx) => {
        const band = scoreBands[idx % scoreBands.length];
        return {
          id: `${stream.className}-stu-${idx + 1}`,
          name: `${stream.className} Pupil ${idx + 1}`,
          className: stream.className,
          gender: idx % 2 === 0 ? "Female" : "Male",
          attendancePresent: 66,
          subjects: [
            { id: `m-${idx}`, name: "Mathematics", classScore: band.classScore, examScore: band.examScore },
            { id: `e-${idx}`, name: "English Language", classScore: band.classScore, examScore: band.examScore },
          ],
        };
      });

      const term1 = applyAutoRemarksWithSummary(students, streamSettings, undefined, {
        mode: "fill_empty",
        includeSubjectInsights: false,
        externalExclude: {
          teacherRemarks: usedAcrossSchoolRemarks,
          conducts: usedAcrossSchoolConducts,
          interests: usedAcrossSchoolInterests,
        },
      });
      const term1Remarks = term1.students.map((s) => s.teacherRemark!);
      expect(new Set(term1Remarks).size).toBe(50);

      for (const s of term1.students) {
        usedAcrossSchoolRemarks.push(s.teacherRemark!);
        usedAcrossSchoolConducts.push(s.conduct!);
        usedAcrossSchoolInterests.push(s.interest!);
        priorTermByStudent[s.id] = [s.teacherRemark!];
      }

      // Term 2 for JHS 1A must never repeat any student's Term 1 remark
      if (stream.className === "JHS 1A") {
        const term2 = applyAutoRemarksWithSummary(
          students,
          { ...streamSettings, term: "Second Term" },
          undefined,
          {
            mode: "fill_empty",
            includeSubjectInsights: false,
            priorRemarksByStudentId: priorTermByStudent,
          },
        );
        for (let i = 0; i < term2.students.length; i++) {
          expect(term2.students[i].teacherRemark).not.toBe(term1.students[i].teacherRemark);
        }
      }
    }

    // 60-student class with identical tier scores gets 60 unique Headteacher remarks on /print
    const printClass: ProcessedStudent[] = Array.from({ length: 60 }, (_, idx) => ({
      ...mockStudent,
      id: `print-hm-${idx + 1}`,
      name: `Print Pupil ${idx + 1}`,
      className: "JHS 2A",
      averageScore: 84,
      headmasterRemark: undefined,
    }));
    const assigned = assignClassHeadmasterRemarks(printClass, {
      ...DEFAULT_SETTINGS,
      level: "JHS",
      term: "First Term",
      academicYear: "2025/2026",
    });
    const hmRemarks = assigned.map((s) => s.headmasterRemark!);
    expect(new Set(hmRemarks).size).toBe(60);
  });

  it("preserves class-local Conduct & Interest uniqueness across 3 JHS streams and 3 KG streams even when externalExclude exceeds pool size", () => {
    const jhsStreams = ["JHS 1A", "JHS 1B", "JHS 1C"];
    const jhsUsedConducts: string[] = [];
    const jhsUsedInterests: string[] = [];

    for (const className of jhsStreams) {
      const settings: SchoolSettings = {
        ...DEFAULT_SETTINGS,
        level: "JHS",
        className,
        region: "ASHANTI",
        totalAttendanceDays: 70,
      };
      const students: StudentRecord[] = Array.from({ length: 50 }, (_, idx) => ({
        id: `${className}-${idx + 1}`,
        name: `${className} Student ${idx + 1}`,
        className,
        gender: idx % 2 === 0 ? "Female" : "Male",
        attendancePresent: 66,
        subjects: [
          { id: `m-${idx}`, name: "Mathematics", classScore: 30, examScore: 35 },
          { id: `e-${idx}`, name: "English Language", classScore: 30, examScore: 35 },
        ],
      }));
      const res = applyAutoRemarksWithSummary(students, settings, undefined, {
        mode: "fill_empty",
        externalExclude: {
          conducts: jhsUsedConducts,
          interests: jhsUsedInterests,
        },
      });
      const conducts = res.students.map((s) => s.conduct!);
      const interests = res.students.map((s) => s.interest!);
      expect(new Set(conducts).size).toBe(50);
      expect(new Set(interests).size).toBe(50);
      jhsUsedConducts.push(...conducts);
      jhsUsedInterests.push(...interests);
    }

    const kgStreams = ["KG 1A", "KG 1B", "KG 1C"];
    const kgUsedConducts: string[] = [];
    const kgUsedInterests: string[] = [];

    for (const className of kgStreams) {
      const settings: SchoolSettings = {
        ...DEFAULT_SETTINGS,
        level: "KG",
        className,
        region: "ASHANTI",
        totalAttendanceDays: 60,
      };
      const students: StudentRecord[] = Array.from({ length: 40 }, (_, idx) => ({
        id: `${className}-${idx + 1}`,
        name: `${className} Pupil ${idx + 1}`,
        className,
        gender: idx % 2 === 0 ? "Female" : "Male",
        attendancePresent: 56,
        subjects: [
          { id: `l-${idx}`, name: "Literacy", classScore: 35, examScore: 35 },
          { id: `n-${idx}`, name: "Numeracy", classScore: 35, examScore: 35 },
        ],
      }));
      const res = applyAutoRemarksWithSummary(students, settings, undefined, {
        mode: "fill_empty",
        externalExclude: {
          conducts: kgUsedConducts,
          interests: kgUsedInterests,
        },
      });
      expect(new Set(res.students.map((s) => s.conduct!)).size).toBe(40);
      expect(new Set(res.students.map((s) => s.interest!)).size).toBe(40);
      kgUsedConducts.push(...res.students.map((s) => s.conduct!));
      kgUsedInterests.push(...res.students.map((s) => s.interest!));
    }
  });

  it("keeps regional interests available in sibling streams without intra-class duplicates", () => {
    const ashantiRegional = getFilteredInterests({
      level: "JHS",
      schoolType: "STANDARD",
      region: "ASHANTI",
    })
      .filter((entry) => entry.regions !== "ALL")
      .map((entry) => entry.text);

    expect(ashantiRegional.length).toBeGreaterThan(0);

    const students: StudentRecord[] = Array.from({ length: 30 }, (_, idx) => ({
      id: `jhs1b-${idx + 1}`,
      name: `JHS 1B Student ${idx + 1}`,
      className: "JHS 1B",
      gender: idx % 2 === 0 ? "Female" : "Male",
      subjects: [
        { id: `m-${idx}`, name: "Mathematics", classScore: 32, examScore: 34 },
        { id: `e-${idx}`, name: "English Language", classScore: 32, examScore: 34 },
      ],
    }));

    const res = applyAutoRemarksWithSummary(
      students,
      { ...DEFAULT_SETTINGS, level: "JHS", className: "JHS 1B", region: "ASHANTI" },
      undefined,
      {
        mode: "fill_empty",
        externalExclude: { interests: ashantiRegional },
      },
    );
    const assigned = res.students.map((s) => s.interest!);
    expect(new Set(assigned).size).toBe(30);
    expect(assigned.some((val) => ashantiRegional.includes(val))).toBe(true);
  });

  it("prioritizes >=20% SBA-vs-Exam divergence ahead of Subject Insights, keeps 15-19% as fallback, and suppresses MOCK", () => {
    // Strong gap: class 46/50 (92%), exam 22/50 (44%) -> 48% gap, and total 68 -> Math/Science also < 65%
    const strongGapStudent: ProcessedStudent = {
      ...mockStudent,
      id: "gap-strong",
      averageScore: 63,
      subjects: [
        { id: "1", name: "Mathematics", classScore: 46, examScore: 22, totalScore: 68, grade: 4, remark: "Credit" },
        { id: "2", name: "Science", classScore: 46, examScore: 12, totalScore: 58, grade: 5, remark: "Pass" },
      ],
    };
    const strongRemark = generateTeacherRemark(strongGapStudent, undefined, 70, "JHS", [], {
      classScoreMax: 50,
      examScoreMax: 50,
      examType: "TERMLY",
      includeSubjectInsights: true,
    });
    expect(strongRemark).toMatch(/classwork|SBA/i);

    const mockRemark = generateTeacherRemark(strongGapStudent, undefined, 70, "JHS", [], {
      classScoreMax: 50,
      examScoreMax: 50,
      examType: "MOCK",
      includeSubjectInsights: true,
    });
    expect(mockRemark).not.toMatch(/classwork|SBA tasks/i);

    // Moderate gap: class 38/50 (76%), exam 30/50 (60%) -> 16% gap.
    // With a subject < 65%, Subject Insights wins.
    const moderateWithInsight: ProcessedStudent = {
      ...mockStudent,
      id: "gap-mod-insight",
      averageScore: 68,
      subjects: [
        { id: "1", name: "Mathematics", classScore: 40, examScore: 36, totalScore: 76, grade: 2, remark: "Very Good" },
        { id: "2", name: "English Language", classScore: 36, examScore: 24, totalScore: 60, grade: 5, remark: "Pass" },
      ],
    };
    const modInsightRemark = generateTeacherRemark(moderateWithInsight, undefined, 70, "JHS", [], {
      classScoreMax: 50,
      examScoreMax: 50,
      examType: "TERMLY",
      includeSubjectInsights: true,
    });
    expect(modInsightRemark).toContain("Strong in Mathematics; focus on English Language.");

    // Moderate gap with uniformly clustered subjects (65-74%, no insight): SBA-vs-Exam fires as fallback.
    const moderateNoInsight: ProcessedStudent = {
      ...mockStudent,
      id: "gap-mod-fallback",
      averageScore: 68,
      subjects: [
        { id: "1", name: "Mathematics", classScore: 38, examScore: 30, totalScore: 68, grade: 4, remark: "Credit" },
        { id: "2", name: "English Language", classScore: 38, examScore: 30, totalScore: 68, grade: 4, remark: "Credit" },
      ],
    };
    const modFallbackRemark = generateTeacherRemark(moderateNoInsight, undefined, 70, "JHS", [], {
      classScoreMax: 50,
      examScoreMax: 50,
      examType: "TERMLY",
      includeSubjectInsights: true,
    });
    expect(modFallbackRemark).toMatch(/classwork|SBA/i);
  });

  it("excludes prior-term conduct via priorConductsByStudentId while allowing interests to recur across terms", () => {
    const settings: SchoolSettings = {
      ...DEFAULT_SETTINGS,
      level: "JHS",
      className: "JHS 1A",
      totalAttendanceDays: 70,
    };
    const students: StudentRecord[] = [
      {
        id: "stu-repeat-check",
        name: "Kofi Mensah",
        className: "JHS 1A",
        gender: "Male",
        attendancePresent: 66,
        subjects: [
          { id: "m1", name: "Mathematics", classScore: 35, examScore: 35 },
          { id: "e1", name: "English Language", classScore: 35, examScore: 35 },
        ],
      },
    ];

    const term1 = applyAutoRemarksWithSummary(students, settings, undefined, { mode: "fill_empty" });
    const t1Conduct = term1.students[0].conduct!;
    const t1Remark = term1.students[0].teacherRemark!;

    const term2 = applyAutoRemarksWithSummary(
      students,
      { ...settings, term: "Second Term" },
      undefined,
      {
        mode: "fill_empty",
        priorRemarksByStudentId: { "stu-repeat-check": [t1Remark] },
        priorConductsByStudentId: { "stu-repeat-check": [t1Conduct] },
      },
    );
    expect(term2.students[0].conduct).not.toBe(t1Conduct);
    expect(term2.students[0].teacherRemark).not.toBe(t1Remark);
    // Interest has no prior-term exclusion and remains cleanly populated
    expect(term2.students[0].interest).toBeTruthy();
  });
});
