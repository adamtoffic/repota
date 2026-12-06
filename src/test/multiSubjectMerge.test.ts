import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../constants/defaultSettings";
import type { SchoolSettings, StudentRecord } from "../types";
import {
  buildMultiSubjectMergePlan,
  buildSbaScoreTemplateCsv,
  buildSubjectScorePackEntries,
  buildSubjectScorePackZip,
  detectSubjectForScoreCsv,
  evaluateMultiSubjectBatch,
  parseMultiSubjectFile,
  parseSbaScoreImport,
} from "../utils/csvImport";
import { buildZipArchive, computeCrc32, sanitizeZipFilename } from "../utils/zipBuilder";

function extractStoredZipEntries(zipBytes: Uint8Array): Array<{ filename: string; content: string }> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder();
  const entries: Array<{ filename: string; content: string }> = [];
  let offset = 0;

  while (offset + 4 <= zipBytes.length) {
    const signature = view.getUint32(offset, true);
    if (signature !== 0x04034b50) break;
    const method = view.getUint16(offset + 8, true);
    expect(method).toBe(0);
    const crc = view.getUint32(offset + 14, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const uncompressedSize = view.getUint32(offset + 22, true);
    expect(compressedSize).toBe(uncompressedSize);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);

    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const dataEnd = dataStart + uncompressedSize;

    const filename = decoder.decode(zipBytes.subarray(nameStart, nameStart + nameLen));
    const dataBytes = zipBytes.subarray(dataStart, dataEnd);
    expect(computeCrc32(dataBytes)).toBe(crc);

    entries.push({ filename, content: decoder.decode(dataBytes) });
    offset = dataEnd;
  }

  return entries;
}

const baseSettings: SchoolSettings = {
  ...DEFAULT_SETTINGS,
  schoolName: "Accra Ridge JHS",
  className: "JHS 1A",
  level: "JHS",
  examType: "TERMLY",
  classScoreMax: 50,
  examScoreMax: 50,
  defaultSubjects: ["Mathematics", "English Language", "RME", "Social Studies", "Science"],
  subjectComponentMap: {
    Mathematics: [
      { name: "CAT 1", maxScore: 15, category: "CAT" },
      { name: "Group Work", maxScore: 15, category: "GROUP" },
      { name: "Project", maxScore: 20, category: "PROJECT" },
    ],
    "English Language": [
      { name: "Comprehension Quiz", maxScore: 20, category: "CAT" },
      { name: "Essay Writing", maxScore: 30, category: "PROJECT" },
    ],
  },
};

const baseStudents: StudentRecord[] = [
  {
    id: "stu-kwame-1",
    name: "Kwame Mensah",
    admissionNumber: "ADM-101",
    className: "JHS 1A",
    gender: "Male",
    subjects: [
      {
        id: "m-1",
        name: "Mathematics",
        classScore: 0,
        examScore: 0,
        classScoreComponents: [
          { id: "mc1", name: "CAT 1", score: 0, maxScore: 15, category: "CAT" },
          { id: "mc2", name: "Group Work", score: 0, maxScore: 15, category: "GROUP" },
          { id: "mc3", name: "Project", score: 0, maxScore: 20, category: "PROJECT" },
        ],
      },
      {
        id: "e-1",
        name: "English Language",
        classScore: 0,
        examScore: 0,
        classScoreComponents: [
          { id: "ec1", name: "Comprehension Quiz", score: 0, maxScore: 20, category: "CAT" },
          { id: "ec2", name: "Essay Writing", score: 0, maxScore: 30, category: "PROJECT" },
        ],
      },
      { id: "r-1", name: "RME", classScore: 10, examScore: 20 },
      { id: "s-1", name: "Social Studies", classScore: 25, examScore: 35 },
    ],
  },
  {
    id: "stu-kwame-2",
    name: "Kwame Mensah",
    admissionNumber: "ADM-102",
    className: "JHS 1A",
    gender: "Male",
    subjects: [
      {
        id: "m-2",
        name: "Mathematics",
        classScore: 0,
        examScore: 0,
        classScoreComponents: [
          { id: "mc4", name: "CAT 1", score: 0, maxScore: 15, category: "CAT" },
          { id: "mc5", name: "Group Work", score: 0, maxScore: 15, category: "GROUP" },
          { id: "mc6", name: "Project", score: 0, maxScore: 20, category: "PROJECT" },
        ],
      },
      { id: "r-2", name: "RME", classScore: 0, examScore: 0 },
    ],
  },
  {
    id: "stu-ama-1",
    name: "Ama Serwaa",
    admissionNumber: "ADM-103",
    className: "JHS 1A",
    gender: "Female",
    subjects: [
      {
        id: "m-3",
        name: "Mathematics",
        classScore: 40,
        examScore: 40,
        examRawScore: 80,
        classScoreComponents: [
          { id: "mc7", name: "CAT 1", score: 12, maxScore: 15, category: "CAT" },
          { id: "mc8", name: "Group Work", score: 12, maxScore: 15, category: "GROUP" },
          { id: "mc9", name: "Project", score: 16, maxScore: 20, category: "PROJECT" },
        ],
      },
      { id: "s-3", name: "Social Studies", classScore: 30, examScore: 40 },
    ],
  },
];

describe("zipBuilder", () => {
  it("writes valid STORE-mode ZIP headers, sanitizes/deduplicates names, and preserves UTF-8 CSV content", () => {
    expect(sanitizeZipFilename("../../evil\\path/Math:Score?.csv")).toBe("Math_Score.csv");

    const csvA = '"Student Ref","Name","Score"\n"1","Kwame Mensah — JHS 1A","85"';
    const csvB = '"Student Ref","Name","Score"\n"2","Ama Serwaa","91"';
    const bytes = buildZipArchive(
      [
        { filename: "../Math_Sheet.csv", content: csvA },
        { filename: "math_sheet.csv", content: csvB },
      ],
      new Date("2026-03-15T10:30:00Z"),
    );

    const view = new DataView(bytes.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // End of central directory signature sits at the last 22 bytes (comment length 0)
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(bytes.length - 14, true)).toBe(2);

    const extracted = extractStoredZipEntries(bytes);
    expect(extracted).toEqual([
      { filename: "Math_Sheet.csv", content: csvA },
      { filename: "math_sheet_2.csv", content: csvB },
    ]);
  });
});

describe("Subject Score Pack templates", () => {
  it("preserves exact Name-only output when options are omitted and adds Student Ref / Admission No when enabled", () => {
    const legacyCsv = buildSbaScoreTemplateCsv("Mathematics", baseStudents, baseSettings);
    expect(legacyCsv.startsWith("Name,CAT 1 (/15),Group Work (/15),Project (/20),Exam (/100)\n")).toBe(
      true,
    );

    const entries = buildSubjectScorePackEntries(
      ["Mathematics", "RME", "Mathematics"],
      baseStudents,
      baseSettings,
    );
    expect(entries).toHaveLength(2);
    expect(entries[0].filename).toBe("Mathematics_JHS_1A_Score_Sheet.csv");
    expect(entries[0].taskCount).toBe(3);
    expect(entries[0].csvContent).toContain(
      "Student Ref,Admission No,Name,CAT 1 (/15),Group Work (/15),Project (/20),Exam (/100)",
    );
    expect(entries[0].csvContent).toContain('"stu-kwame-1","ADM-101","Kwame Mensah"');
    expect(entries[0].csvContent).toContain('"stu-kwame-2","ADM-102","Kwame Mensah"');

    const pack = buildSubjectScorePackZip(["Mathematics", "RME"], baseStudents, baseSettings);
    expect(pack.filename).toMatch(/^JHS_1A_Subject_Score_Pack_\d{4}-\d{2}-\d{2}\.zip$/);
    expect(pack.blob.type).toBe("application/zip");
    expect(pack.entries.every((e) => e.filename.endsWith(".csv"))).toBe(true);
  });
});

describe("detectSubjectForScoreCsv", () => {
  const tasksBySubject = {
    "Core Mathematics": [{ name: "Algebra Quiz", maxScore: 15, category: "CAT" as const }],
    "Elective Mathematics": [{ name: "Vectors Lab", maxScore: 20, category: "PROJECT" as const }],
    "English Language": [{ name: "Comprehension Quiz", maxScore: 20, category: "CAT" as const }],
    "Literature in English": [{ name: "Poetry Essay", maxScore: 20, category: "PROJECT" as const }],
    Science: [{ name: "Lab Report", maxScore: 20, category: "PROJECT" as const }],
    "Agricultural Science": [{ name: "Soil Practical", maxScore: 20, category: "PROJECT" as const }],
    RME: [{ name: "Moral Essay", maxScore: 20, category: "PROJECT" as const }],
  };
  const subjects = Object.keys(tasksBySubject);

  it("detects exact filenames, GES aliases, lookalike subjects separately, and opaque WhatsApp filenames via SBA headers", () => {
    expect(
      detectSubjectForScoreCsv({
        filename: "Copy of Maths_7A.csv",
        rawText: "Name,Exam (/100)\nAma Serwaa,80",
        availableSubjects: subjects,
        existingTasksBySubject: tasksBySubject,
        schoolLevel: "SHS",
      }),
    ).toEqual({ detectedSubject: "Core Mathematics", source: "filename_alias" });

    expect(
      detectSubjectForScoreCsv({
        filename: "Elective_Maths_SHS2.csv",
        rawText: "Name,Exam (/100)\nAma Serwaa,80",
        availableSubjects: subjects,
        existingTasksBySubject: tasksBySubject,
        schoolLevel: "SHS",
      }),
    ).toEqual({ detectedSubject: "Elective Mathematics", source: "filename_alias" });

    expect(
      detectSubjectForScoreCsv({
        filename: "R.M.E._JHS1A.csv",
        rawText: "Name,Exam (/100)\nAma Serwaa,80",
        availableSubjects: subjects,
        existingTasksBySubject: tasksBySubject,
      }),
    ).toEqual({ detectedSubject: "RME", source: "filename_alias" });

    expect(
      detectSubjectForScoreCsv({
        filename: "Agric_Science_1A.csv",
        rawText: "Name,Exam (/100)\nAma Serwaa,80",
        availableSubjects: subjects,
        existingTasksBySubject: tasksBySubject,
      }),
    ).toEqual({ detectedSubject: "Agricultural Science", source: "filename_alias" });

    expect(
      detectSubjectForScoreCsv({
        filename: "Lit_in_English_SHS1.csv",
        rawText: "Name,Exam (/100)\nAma Serwaa,80",
        availableSubjects: subjects,
        existingTasksBySubject: tasksBySubject,
      }),
    ).toEqual({ source: "unresolved" });

    // Opaque WhatsApp filename falls back to unique SBA task headers
    expect(
      detectSubjectForScoreCsv({
        filename: "DOC-20260315-WA0012.csv",
        rawText: "Name,Comprehension Quiz (/20),Exam (/100)\nAma Serwaa,18,84",
        availableSubjects: subjects,
        existingTasksBySubject: tasksBySubject,
      }),
    ).toEqual({ detectedSubject: "English Language", source: "sba_headers" });
  });
});

describe("parseMultiSubjectFile & buildMultiSubjectMergePlan", () => {
  it("matches homonyms accurately via Student Ref and Admission No, and skips/resolves Name-only homonyms safely", () => {
    const refCsv = [
      "Student Ref,Name,Exam (/100)",
      "stu-kwame-1,Kwame Mensahhh,70", // matches by Student Ref even with typo
      "stu-kwame-2,Kwame Mensah,88",
    ].join("\n");

    const refParsed = parseMultiSubjectFile({
      fileId: "f1",
      filename: "RME_JHS_1A.csv",
      rawText: refCsv,
      targetSubject: "RME",
      existingStudents: baseStudents,
      settings: baseSettings,
    });
    expect(refParsed.matchedStudentCount).toBe(2);
    expect(refParsed.duplicateRowCount).toBe(0);
    expect(refParsed.rows[0].matchedStudentId).toBe("stu-kwame-1");
    expect(refParsed.rows[0].matchMethod).toBe("student_ref");
    expect(refParsed.rows[1].matchedStudentId).toBe("stu-kwame-2");

    // Also verify single-subject parseSbaScoreImport recognizes Student Ref & Admission No without counting them as score columns
    const singleParsed = parseSbaScoreImport({
      rawText: "Student Ref,Admission No,Name,Exam (/100)\nstu-kwame-2,ADM-102,Kwame Mensah,88",
      subjectName: "RME",
      existingStudents: baseStudents,
      settings: baseSettings,
    });
    expect(singleParsed.detectedNewColumns).toHaveLength(0);
    expect(singleParsed.rows[0].matchedStudentId).toBe("stu-kwame-2");

    // Admission No match without Student Ref
    const admParsed = parseMultiSubjectFile({
      fileId: "f2",
      filename: "RME.csv",
      rawText: "Admission No,Name,Exam (/100)\nADM-102,Kwame Mensah,90",
      targetSubject: "RME",
      existingStudents: baseStudents,
      settings: baseSettings,
    });
    expect(admParsed.rows[0].matchedStudentId).toBe("stu-kwame-2");
    expect(admParsed.rows[0].matchMethod).toBe("admission_no");

    // Name-only homonym MUST NOT silently overwrite the first student
    const homonymParsed = parseMultiSubjectFile({
      fileId: "f3",
      filename: "RME.csv",
      rawText: "Name,Exam (/100)\nKwame Mensah,90\nAma Serwaa,80",
      targetSubject: "RME",
      existingStudents: baseStudents,
      settings: baseSettings,
    });
    expect(homonymParsed.ambiguousHomonymCount).toBe(1);
    expect(homonymParsed.rows[0].matchStatus).toBe("ambiguous_homonym");
    expect(homonymParsed.rows[0].hasApplicableChanges).toBe(false);
    expect(homonymParsed.rows[0].ambiguousCandidates).toHaveLength(2);
    expect(homonymParsed.rows[1].matchStatus).toBe("matched");

    // Manual override resolves homonym explicitly
    const resolvedHomonym = parseMultiSubjectFile({
      fileId: "f3",
      filename: "RME.csv",
      rawText: "Name,Exam (/100)\nKwame Mensah,90",
      targetSubject: "RME",
      existingStudents: baseStudents,
      settings: baseSettings,
      manualHomonymOverrides: { 0: "stu-kwame-2" },
    });
    expect(resolvedHomonym.ambiguousHomonymCount).toBe(0);
    expect(resolvedHomonym.rows[0].matchedStudentId).toBe("stu-kwame-2");
    expect(resolvedHomonym.rows[0].matchMethod).toBe("manual");
  });

  it("never auto-creates SBA tasks from renamed Excel headers and supports explicit column remapping", () => {
    const renamedCsv = [
      "Student Ref,Name,Class Test 1 (/15),Group Work (/15),Project (/20),Exam (/100)",
      "stu-kwame-1,Kwame Mensah,12,14,16,80",
    ].join("\n");

    const ignored = parseMultiSubjectFile({
      fileId: "f1",
      filename: "Math.csv",
      rawText: renamedCsv,
      targetSubject: "Mathematics",
      existingStudents: baseStudents,
      settings: baseSettings,
    });
    expect(ignored.unmatchedColumns).toHaveLength(1);
    expect(ignored.unmatchedColumns[0]).toMatchObject({
      colIndex: 2,
      rawHeader: "Class Test 1 (/15)",
      cleanedName: "Class Test 1",
      headerMaxScore: 15,
      hasNumericData: true,
    });
    expect(ignored.unmappedExistingTasks.map((t) => t.name)).toEqual(["CAT 1"]);
    // Class Test 1 was NOT applied or auto-created; only Group Work (14) + Project (16) = 30/50
    expect(ignored.rows[0].componentScores.map((c) => c.name)).toEqual(["Group Work", "Project"]);
    expect(ignored.rows[0].computedClassScore).toBe(30);

    const remapped = parseMultiSubjectFile({
      fileId: "f1",
      filename: "Math.csv",
      rawText: renamedCsv,
      targetSubject: "Mathematics",
      existingStudents: baseStudents,
      settings: baseSettings,
      columnTaskMappings: { 2: "CAT 1" },
    });
    expect(remapped.unmatchedColumns).toHaveLength(0);
    expect(remapped.rows[0].componentScores.map((c) => c.name)).toEqual([
      "CAT 1",
      "Group Work",
      "Project",
    ]);
    // 12 + 14 + 16 = 42/50
    expect(remapped.rows[0].computedClassScore).toBe(42);
  });

  it("blocks flat Class Score from silently wiping SBA components while still allowing Exam (/100), unless explicitly confirmed", () => {
    const flatCsv = [
      "Student Ref,Name,Class Score (/50),Exam (/100)",
      "stu-ama-1,Ama Serwaa,45,89",
      "stu-kwame-1,Kwame Mensah,,70", // blank Class Score should NOT flatten SBA components
    ].join("\n");

    const unconfirmed = parseMultiSubjectFile({
      fileId: "f1",
      filename: "Math.csv",
      rawText: flatCsv,
      targetSubject: "Mathematics",
      existingStudents: baseStudents,
      settings: baseSettings,
      allowFlattenSbaBreakdown: false,
    });
    expect(unconfirmed.sbaFlattenWarning).toMatchObject({
      rawHeader: "Class Score (/50)",
      affectedStudentCount: 1,
      isConfirmed: false,
    });
    expect(unconfirmed.rows[0].directClassScore).toBeUndefined();
    expect(unconfirmed.rows[0].willFlattenSba).toBe(false);
    // Exam (/100) = 89 -> round(89 * 50 / 100) = 45 still applies cleanly!
    expect(unconfirmed.rows[0].examRawScore).toMatchObject({ raw: 89, weighted: 45 });

    const unconfirmedPlan = buildMultiSubjectMergePlan({
      batch: evaluateMultiSubjectBatch([unconfirmed]),
      existingStudents: baseStudents,
      settings: baseSettings,
    });
    const amaUnconfirmed = unconfirmedPlan.updatedRecords
      .get("stu-ama-1")!
      .subjects.find((s) => s.name === "Mathematics")!;
    expect(amaUnconfirmed.classScore).toBe(40);
    expect(amaUnconfirmed.classScoreComponents).toHaveLength(3);
    expect(amaUnconfirmed.examScore).toBe(45);
    expect(amaUnconfirmed.examRawScore).toBe(89);

    // Confirmed flattening replaces Ama's SBA components, while Kwame's blank cell preserves his SBA components
    const confirmed = parseMultiSubjectFile({
      fileId: "f1",
      filename: "Math.csv",
      rawText: flatCsv,
      targetSubject: "Mathematics",
      existingStudents: baseStudents,
      settings: baseSettings,
      allowFlattenSbaBreakdown: true,
    });
    expect(confirmed.sbaFlattenWarning?.isConfirmed).toBe(true);
    expect(confirmed.rows[0].willFlattenSba).toBe(true);
    expect(confirmed.rows[1].willFlattenSba).toBe(false);

    const confirmedPlan = buildMultiSubjectMergePlan({
      batch: evaluateMultiSubjectBatch([confirmed]),
      existingStudents: baseStudents,
      settings: baseSettings,
    });
    const amaConfirmed = confirmedPlan.updatedRecords
      .get("stu-ama-1")!
      .subjects.find((s) => s.name === "Mathematics")!;
    expect(amaConfirmed.classScore).toBe(45);
    expect(amaConfirmed.classScoreComponents).toBeUndefined();
    const kwameConfirmed = confirmedPlan.updatedRecords
      .get("stu-kwame-1")!
      .subjects.find((s) => s.name === "Mathematics")!;
    expect(kwameConfirmed.classScoreComponents).toHaveLength(3);
    expect(kwameConfirmed.examScore).toBe(35);
  });

  it("handles 30/70 and MOCK 0/100 exam weightings, OVERWRITE vs KEEP_EXISTING, clamping, duplicate-subject blocks, and multi-subject merge preservation", () => {
    const shs3070Settings: SchoolSettings = {
      ...baseSettings,
      classScoreMax: 30,
      examScoreMax: 70,
    };

    const mathFile = parseMultiSubjectFile({
      fileId: "f-math",
      filename: "Mathematics.csv",
      rawText: "Student Ref,Name,CAT 1 (/15),Exam (/100)\nstu-ama-1,Ama Serwaa,15,90",
      targetSubject: "Mathematics",
      existingStudents: baseStudents,
      settings: shs3070Settings,
      conflictPolicy: "KEEP_EXISTING",
    });
    // Ama already had CAT 1=12 and examScore=40 under KEEP_EXISTING
    expect(mathFile.rows[0].componentScores[0].isConflict).toBe(true);
    expect(mathFile.rows[0].examRawScore?.isConflict).toBe(true);

    const keepPlan = buildMultiSubjectMergePlan({
      batch: evaluateMultiSubjectBatch([mathFile]),
      existingStudents: baseStudents,
      settings: shs3070Settings,
      conflictPolicy: "KEEP_EXISTING",
    });
    const amaKept = keepPlan.updatedRecords
      .get("stu-ama-1")!
      .subjects.find((s) => s.name === "Mathematics")!;
    expect(amaKept.classScoreComponents?.find((c) => c.name === "CAT 1")?.score).toBe(12);
    expect(amaKept.examScore).toBe(40);

    // Multi-subject merge across 4 subjects (OVERWRITE + 30/70 + clamping)
    const fMath = parseMultiSubjectFile({
      fileId: "1",
      filename: "Math.csv",
      rawText: "Student Ref,Name,CAT 1 (/15),Exam (/100)\nstu-kwame-1,Kwame Mensah,15,89\nstu-ama-1,Ama Serwaa,25,110",
      targetSubject: "Mathematics",
      existingStudents: baseStudents,
      settings: shs3070Settings,
    });
    const fEng = parseMultiSubjectFile({
      fileId: "2",
      filename: "English.csv",
      rawText: "Student Ref,Name,Comprehension Quiz (/20),Exam (/100)\nstu-kwame-1,Kwame Mensah,18,75",
      targetSubject: "English Language",
      existingStudents: baseStudents,
      settings: shs3070Settings,
    });
    const fRme = parseMultiSubjectFile({
      fileId: "3",
      filename: "RME.csv",
      rawText: "Student Ref,Name,Class Score (/30),Exam (/100)\nstu-kwame-1,Kwame Mensah,24,80\nstu-kwame-2,Kwame Mensah,20,70",
      targetSubject: "RME",
      existingStudents: baseStudents,
      settings: shs3070Settings,
    });
    const fSci = parseMultiSubjectFile({
      fileId: "4",
      filename: "Science.csv",
      rawText: "Student Ref,Name,Class Score (/30),Exam (/100)\nstu-kwame-1,Kwame Mensah,21,85",
      targetSubject: "Science",
      existingStudents: baseStudents,
      settings: shs3070Settings,
    });

    // Blocked until over-max scores (25>/15 and 110>/100) are clamped
    const blockedBatch = evaluateMultiSubjectBatch([fMath, fEng, fRme, fSci], false);
    expect(blockedBatch.totalOverMaxCount).toBe(2);
    expect(blockedBatch.canApply).toBe(false);

    // Duplicate subject conflict check
    const dupBatch = evaluateMultiSubjectBatch([fMath, { ...fEng, targetSubject: "Mathematics" }], true);
    expect(dupBatch.duplicateSubjectConflicts).toHaveLength(1);
    expect(dupBatch.canApply).toBe(false);

    const readyBatch = evaluateMultiSubjectBatch([fMath, fEng, fRme, fSci], true);
    expect(readyBatch.canApply).toBe(true);
    expect(readyBatch.readySubjectCount).toBe(4);
    expect(readyBatch.uniqueMatchedStudentCount).toBe(3);

    const plan = buildMultiSubjectMergePlan({
      batch: readyBatch,
      existingStudents: baseStudents,
      settings: shs3070Settings,
    });
    expect(plan.updatedStudentCount).toBe(3);
    expect(plan.mergedSubjects).toEqual(["Mathematics", "English Language", "RME", "Science"]);

    const kwame1 = plan.updatedRecords.get("stu-kwame-1")!;
    // Social Studies was untouched and must remain intact
    expect(kwame1.subjects.find((s) => s.name === "Social Studies")).toMatchObject({
      classScore: 25,
      examScore: 35,
    });
    // 89/100 * 70 = 62.3 -> 62, lossless examRawScore = 89
    expect(kwame1.subjects.find((s) => s.name === "Mathematics")).toMatchObject({
      examScore: 62,
      examRawScore: 89,
    });
    // Science was added for Kwame since it wasn't on his record yet
    expect(kwame1.subjects.find((s) => s.name === "Science")).toMatchObject({
      classScore: 21,
      examScore: 60, // round(85 * 70 / 100)
    });

    // MOCK mode ignores Class Score & never emits sbaFlattenWarning
    const mockSettings: SchoolSettings = {
      ...baseSettings,
      examType: "MOCK",
      classScoreMax: 0,
      examScoreMax: 100,
    };
    const mockFile = parseMultiSubjectFile({
      fileId: "mock-1",
      filename: "Math_Mock.csv",
      rawText: "Student Ref,Name,Class Score (/50),Score (/100)\nstu-kwame-1,Kwame Mensah,30,84",
      targetSubject: "Mathematics",
      existingStudents: baseStudents,
      settings: mockSettings,
    });
    expect(mockFile.sbaFlattenWarning).toBeUndefined();
    expect(mockFile.rows[0].examRawScore).toMatchObject({ raw: 84, weighted: 84 });
  });

  it("enforces strict Student Ref wrong-class guard, renamed Name header resilience, unmatched-row isolation, UTF-8 BOM on packs, and safe single-subject homonym skipping", () => {
    // 1. Non-empty unknown Student Ref NEVER falls back to Name (prevents cross-class overwrites)
    const wrongClassFile = parseMultiSubjectFile({
      fileId: "wrong-class",
      filename: "RME.csv",
      rawText: [
        "Student Ref,Name,Class Score (/50),Exam (/100)",
        "other-class-uuid,Ama Serwaa,30,80",
        ",Ama Serwaa,25,70", // blank Student Ref falls back to Name cleanly
      ].join("\n"),
      targetSubject: "RME",
      existingStudents: baseStudents,
      settings: baseSettings,
    });
    expect(wrongClassFile.unknownStudentRefCount).toBe(1);
    expect(wrongClassFile.unmatchedStudentCount).toBe(0);
    expect(wrongClassFile.rows[0]).toMatchObject({
      matchStatus: "unmatched",
      unmatchedReason: "unknown_student_ref",
      hasApplicableChanges: false,
    });
    expect(wrongClassFile.rows[1]).toMatchObject({
      matchStatus: "matched",
      matchMethod: "name",
      matchedStudentId: "stu-ama-1",
    });

    // 2. Renamed "Name" header ("Pupil") with Student Ref at col 0 must NOT hijack Student Ref
    const renamedNameColFile = parseMultiSubjectFile({
      fileId: "renamed-name",
      filename: "RME.csv",
      rawText: "Student Ref,Pupil,Exam (/100)\nstu-kwame-1,Kwame Mensah,88",
      targetSubject: "RME",
      existingStudents: baseStudents,
      settings: baseSettings,
    });
    expect(renamedNameColFile.matchedStudentCount).toBe(1);
    expect(renamedNameColFile.rows[0]).toMatchObject({
      matchedStudentId: "stu-kwame-1",
      matchMethod: "student_ref",
    });

    // 3. Unmatched / skipped row with out-of-range cell (e.g. Excel footer "Class Average, 999")
    // or flat Class Score on unmatched row must NOT inflate overMaxCount / directClassAffectedCount
    const footerRowFile = parseMultiSubjectFile({
      fileId: "footer-row",
      filename: "Mathematics.csv",
      rawText: [
        "Student Ref,Name,Class Score (/50),Exam (/100)",
        "stu-kwame-1,Kwame Mensah,,80",
        ",Class Average,45,999",
      ].join("\n"),
      targetSubject: "Mathematics",
      existingStudents: baseStudents,
      settings: baseSettings,
    });
    expect(footerRowFile.overMaxCount).toBe(0);
    expect(footerRowFile.sbaFlattenWarning).toBeUndefined();
    expect(evaluateMultiSubjectBatch([footerRowFile], false).canApply).toBe(true);

    // 4. Score Pack entries prepend UTF-8 BOM for Windows Excel while legacy buildSbaScoreTemplateCsv omits BOM
    const packEntries = buildSubjectScorePackEntries(["RME"], baseStudents, baseSettings);
    expect(packEntries[0].csvContent.startsWith("\uFEFF")).toBe(true);
    expect(buildSbaScoreTemplateCsv("RME", baseStudents, baseSettings).startsWith("Name,")).toBe(
      true,
    );

    // 5. Single-subject parseSbaScoreImport marks ambiguous homonyms & unknown Student Refs with isNewStudent: false
    const singleHomonym = parseSbaScoreImport({
      rawText: "Name,Exam (/100)\nKwame Mensah,85",
      subjectName: "RME",
      existingStudents: baseStudents,
      settings: baseSettings,
    });
    expect(singleHomonym.ambiguousHomonymCount).toBe(1);
    expect(singleHomonym.unmatchedStudentCount).toBe(0);
    expect(singleHomonym.rows[0].isAmbiguousHomonym).toBe(true);
    expect(singleHomonym.rows[0].isNewStudent).toBe(false);

    const singleWrongRef = parseSbaScoreImport({
      rawText: "Student Ref,Name,Exam (/100)\nother-class-uuid,Ama Serwaa,85",
      subjectName: "RME",
      existingStudents: baseStudents,
      settings: baseSettings,
    });
    expect(singleWrongRef.unknownStudentRefCount).toBe(1);
    expect(singleWrongRef.rows[0].isUnknownStudentRef).toBe(true);
    expect(singleWrongRef.rows[0].isNewStudent).toBe(false);
  });
});
