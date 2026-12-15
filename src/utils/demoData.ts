import { DEFAULT_FACTORY_SETTINGS } from "../constants/defaultSettings";
import { DEFAULT_SUBJECTS } from "../constants/defaultSubjects";
import type {
  AcademicPeriod,
  FeeStatus,
  SavedSubject,
  SchoolLevel,
  SchoolSettings,
  StudentRecord,
} from "../types";

/** Prefix shared by sample student IDs created by `loadDemoData`. */
export const DEMO_STUDENT_PREFIX = "demo-";

interface DemoStudentSeed {
  name: string;
  gender: "Male" | "Female";
  classRange: [number, number];
  examRange: [number, number];
  attendancePresent: number;
  birthMonth: string;
  birthDay: string;
  conduct: string;
  interest: string;
  feeStatus: FeeStatus;
  feeArrears: number;
}

/**
 * Three distinct Ghanaian name pools (Streams A, B, C) with realistic score bands:
 * high achievers (82%-96%), average (60%-80%), borderline (48%-56%), and at-risk/failing (28%-45%).
 */
const DEMO_STREAM_POOLS: DemoStudentSeed[][] = [
  // Stream A
  [
    { name: "Kwame Mensah", gender: "Male", classRange: [0.76, 0.92], examRange: [0.74, 0.9], attendancePresent: 66, birthMonth: "02", birthDay: "14", conduct: "Respectful and attentive", interest: "Mathematics & Quiz Club", feeStatus: "PAID", feeArrears: 0 },
    { name: "Ama Asante", gender: "Female", classRange: [0.84, 0.98], examRange: [0.86, 0.98], attendancePresent: 69, birthMonth: "05", birthDay: "09", conduct: "Exemplary leadership", interest: "Science & Debate", feeStatus: "SCHOLARSHIP", feeArrears: 0 },
    { name: "Kofi Owusu", gender: "Male", classRange: [0.5, 0.62], examRange: [0.46, 0.58], attendancePresent: 61, birthMonth: "08", birthDay: "21", conduct: "Polite but needs focus", interest: "Football", feeStatus: "PART_PAID", feeArrears: 180 },
    { name: "Abena Boateng", gender: "Female", classRange: [0.82, 0.96], examRange: [0.84, 0.96], attendancePresent: 70, birthMonth: "01", birthDay: "27", conduct: "Diligent and helpful", interest: "Reading & Drama", feeStatus: "PAID", feeArrears: 0 },
    { name: "Yaw Adomako", gender: "Male", classRange: [0.3, 0.44], examRange: [0.28, 0.42], attendancePresent: 52, birthMonth: "11", birthDay: "03", conduct: "Needs closer supervision", interest: "Athletics", feeStatus: "OWING", feeArrears: 350 },
    { name: "Efua Appiah", gender: "Female", classRange: [0.78, 0.92], examRange: [0.76, 0.9], attendancePresent: 67, birthMonth: "04", birthDay: "18", conduct: "Very cooperative", interest: "Creative Arts", feeStatus: "PAID", feeArrears: 0 },
    { name: "Kwabena Darko", gender: "Male", classRange: [0.62, 0.78], examRange: [0.64, 0.78], attendancePresent: 65, birthMonth: "07", birthDay: "12", conduct: "Calm and steady", interest: "Computing", feeStatus: "PAID", feeArrears: 0 },
    { name: "Akosua Frimpong", gender: "Female", classRange: [0.88, 1], examRange: [0.86, 0.98], attendancePresent: 70, birthMonth: "09", birthDay: "05", conduct: "Disciplined and bright", interest: "STEM & Robotics", feeStatus: "PAID", feeArrears: 0 },
    { name: "Kwesi Osei", gender: "Male", classRange: [0.48, 0.56], examRange: [0.48, 0.56], attendancePresent: 59, birthMonth: "06", birthDay: "29", conduct: "Shows steady effort", interest: "Music & Drums", feeStatus: "PART_PAID", feeArrears: 220 },
    { name: "Adwoa Agyeman", gender: "Female", classRange: [0.68, 0.84], examRange: [0.66, 0.82], attendancePresent: 64, birthMonth: "10", birthDay: "16", conduct: "Respectful", interest: "Cultural Dance", feeStatus: "PAID", feeArrears: 0 },
  ],
  // Stream B
  [
    { name: "Kojo Antwi", gender: "Male", classRange: [0.8, 0.94], examRange: [0.82, 0.95], attendancePresent: 68, birthMonth: "03", birthDay: "11", conduct: "Industrious and polite", interest: "Chess & Maths", feeStatus: "PAID", feeArrears: 0 },
    { name: "Esi Quansah", gender: "Female", classRange: [0.66, 0.8], examRange: [0.64, 0.79], attendancePresent: 65, birthMonth: "06", birthDay: "04", conduct: "Cheerful and cooperative", interest: "Choir", feeStatus: "PAID", feeArrears: 0 },
    { name: "Fiifi Tetteh", gender: "Male", classRange: [0.34, 0.46], examRange: [0.3, 0.44], attendancePresent: 54, birthMonth: "12", birthDay: "19", conduct: "Requires extra coaching", interest: "Table Tennis", feeStatus: "OWING", feeArrears: 420 },
    { name: "Naa Lamiley", gender: "Female", classRange: [0.86, 0.98], examRange: [0.88, 0.98], attendancePresent: 70, birthMonth: "01", birthDay: "08", conduct: "Role model in class", interest: "Journalism Club", feeStatus: "SCHOLARSHIP", feeArrears: 0 },
    { name: "Nii Armah", gender: "Male", classRange: [0.58, 0.74], examRange: [0.6, 0.75], attendancePresent: 63, birthMonth: "08", birthDay: "23", conduct: "Neat and respectful", interest: "Drawing", feeStatus: "PART_PAID", feeArrears: 150 },
    { name: "Dzifa Agbeko", gender: "Female", classRange: [0.78, 0.92], examRange: [0.76, 0.92], attendancePresent: 67, birthMonth: "05", birthDay: "30", conduct: "Focused and neat", interest: "French Club", feeStatus: "PAID", feeArrears: 0 },
    { name: "Edem Kumi", gender: "Male", classRange: [0.49, 0.57], examRange: [0.47, 0.56], attendancePresent: 60, birthMonth: "09", birthDay: "14", conduct: "Improving gradually", interest: "Basketball", feeStatus: "PART_PAID", feeArrears: 250 },
    { name: "Kafui Dogbe", gender: "Female", classRange: [0.72, 0.86], examRange: [0.7, 0.85], attendancePresent: 66, birthMonth: "04", birthDay: "22", conduct: "Always punctual", interest: "Reading", feeStatus: "PAID", feeArrears: 0 },
    { name: "Abdulai Fuseini", gender: "Male", classRange: [0.82, 0.95], examRange: [0.8, 0.94], attendancePresent: 69, birthMonth: "07", birthDay: "07", conduct: "Well behaved", interest: "Science Practicals", feeStatus: "PAID", feeArrears: 0 },
    { name: "Mariama Yakubu", gender: "Female", classRange: [0.54, 0.68], examRange: [0.52, 0.66], attendancePresent: 62, birthMonth: "11", birthDay: "25", conduct: "Gentle and attentive", interest: "Home Economics", feeStatus: "PAID", feeArrears: 0 },
  ],
  // Stream C
  [
    { name: "Nana Yaw Boadi", gender: "Male", classRange: [0.85, 0.98], examRange: [0.86, 0.97], attendancePresent: 70, birthMonth: "02", birthDay: "02", conduct: "Highly disciplined", interest: "Debate & Coding", feeStatus: "PAID", feeArrears: 0 },
    { name: "Gifty Ofori", gender: "Female", classRange: [0.7, 0.84], examRange: [0.68, 0.82], attendancePresent: 66, birthMonth: "03", birthDay: "17", conduct: "Consistent and neat", interest: "Netball", feeStatus: "PAID", feeArrears: 0 },
    { name: "Selorm Amuzu", gender: "Male", classRange: [0.48, 0.56], examRange: [0.46, 0.55], attendancePresent: 58, birthMonth: "10", birthDay: "09", conduct: "Quiet, needs encouragement", interest: "Track & Field", feeStatus: "PART_PAID", feeArrears: 200 },
    { name: "Korkor Quarshie", gender: "Female", classRange: [0.82, 0.96], examRange: [0.84, 0.96], attendancePresent: 69, birthMonth: "05", birthDay: "13", conduct: "Helpful class prefect", interest: "Science Quiz", feeStatus: "SCHOLARSHIP", feeArrears: 0 },
    { name: "Sulemana Alhassan", gender: "Male", classRange: [0.64, 0.78], examRange: [0.62, 0.76], attendancePresent: 64, birthMonth: "06", birthDay: "28", conduct: "Respectful to peers", interest: "History & Reading", feeStatus: "PAID", feeArrears: 0 },
    { name: "Rahinatu Mahama", gender: "Female", classRange: [0.32, 0.45], examRange: [0.29, 0.43], attendancePresent: 51, birthMonth: "12", birthDay: "06", conduct: "Needs remedial support", interest: "Handicrafts", feeStatus: "OWING", feeArrears: 400 },
    { name: "Paapa Essien", gender: "Male", classRange: [0.74, 0.88], examRange: [0.72, 0.88], attendancePresent: 67, birthMonth: "04", birthDay: "01", conduct: "Hardworking", interest: "Music", feeStatus: "PAID", feeArrears: 0 },
    { name: "Serwaa Kyei", gender: "Female", classRange: [0.6, 0.74], examRange: [0.58, 0.74], attendancePresent: 63, birthMonth: "09", birthDay: "20", conduct: "Polite", interest: "Poetry", feeStatus: "PAID", feeArrears: 0 },
    { name: "Elikem Dzakpasu", gender: "Male", classRange: [0.78, 0.9], examRange: [0.8, 0.92], attendancePresent: 68, birthMonth: "07", birthDay: "15", conduct: "Focused and inquisitive", interest: "Robotics", feeStatus: "PAID", feeArrears: 0 },
    { name: "Baaba Sackey", gender: "Female", classRange: [0.68, 0.82], examRange: [0.7, 0.84], attendancePresent: 65, birthMonth: "11", birthDay: "11", conduct: "Dependable", interest: "Environmental Club", feeStatus: "PAID", feeArrears: 0 },
  ],
];

function resolveStreamPoolIndex(className: string, explicitIndex?: number): number {
  if (typeof explicitIndex === "number" && Number.isInteger(explicitIndex) && explicitIndex >= 0) {
    return explicitIndex % DEMO_STREAM_POOLS.length;
  }
  const trimmed = className.trim().toUpperCase();
  if (/(?:^|\s|\d)B$/.test(trimmed)) return 1;
  if (/(?:^|\s|\d)C$/.test(trimmed)) return 2;
  return 0;
}

function getDemoBirthYear(level: SchoolLevel, index: number): number {
  const baseByLevel: Record<SchoolLevel, number> = {
    KG: 2020,
    PRIMARY: 2015,
    JHS: 2012,
    SHS: 2009,
  };
  return baseByLevel[level] - (index % 2);
}

function createDemoSubject(
  subName: string,
  settings: SchoolSettings,
  classScoreRange: [number, number],
  examScoreRange: [number, number],
): SavedSubject {
  const examScore =
    Math.floor(Math.random() * (examScoreRange[1] - examScoreRange[0] + 1)) + examScoreRange[0];
  const examRawScore =
    settings.examScoreMax > 0
      ? Math.min(100, Math.max(0, Math.round((examScore / settings.examScoreMax) * 100)))
      : undefined;

  const subject: SavedSubject = {
    id: crypto.randomUUID(),
    name: subName,
    classScore: 0,
    examScore,
    ...(examRawScore !== undefined ? { examRawScore } : {}),
  };

  const hasComponents =
    settings.subjectComponentMap && Object.keys(settings.subjectComponentMap).length > 0;
  const subjectComponents = settings.subjectComponentMap?.[subName];

  if (
    settings.examType !== "MOCK" &&
    settings.classScoreMax > 0 &&
    hasComponents &&
    subjectComponents &&
    subjectComponents.length > 0
  ) {
    const totalMaxScore = subjectComponents.reduce((sum, c) => sum + c.maxScore, 0);
    if (totalMaxScore > 0) {
      const targetClassScore =
        Math.floor(Math.random() * (classScoreRange[1] - classScoreRange[0] + 1)) +
        classScoreRange[0];
      const targetPercentage = targetClassScore / settings.classScoreMax;
      const targetTotalScore = targetPercentage * totalMaxScore;

      subject.classScoreComponents = subjectComponents.map((config) => {
        const proportion = config.maxScore / totalMaxScore;
        const baseScore = targetTotalScore * proportion;
        const variance = baseScore * 0.15;
        const score = Math.min(
          config.maxScore,
          Math.max(0, Math.floor(baseScore + (Math.random() * variance * 2 - variance))),
        );

        return {
          id: crypto.randomUUID(),
          name: config.name,
          score,
          maxScore: config.maxScore,
          ...(config.category !== undefined ? { category: config.category } : {}),
        };
      });

      const totalActualScore = subject.classScoreComponents.reduce((sum, c) => sum + c.score, 0);
      subject.classScore = Math.round((totalActualScore * settings.classScoreMax) / totalMaxScore);
    } else {
      subject.classScore =
        Math.floor(Math.random() * (classScoreRange[1] - classScoreRange[0] + 1)) +
        classScoreRange[0];
    }
  } else {
    subject.classScore =
      Math.floor(Math.random() * (classScoreRange[1] - classScoreRange[0] + 1)) +
      classScoreRange[0];
  }

  return subject;
}

/**
 * Generates sample `demo-<uuid>` student records shaped to the active grading weights,
 * subjects, class name, and optional SBA component breakdown in `settings`.
 *
 * @param options - Optional `streamIndex` (`0` = Stream A, `1` = Stream B, `2` = Stream C) to guarantee distinct Ghanaian rosters across multi-stream demos.
 */
export function createDemoStudents(
  settings: SchoolSettings,
  options?: { streamIndex?: number },
): StudentRecord[] {
  const className = settings.className?.trim() || "Primary 5A";
  const classMax = settings.classScoreMax;
  const examMax = settings.examScoreMax;
  const subjectsList = settings.defaultSubjects || [];
  const poolIndex = resolveStreamPoolIndex(className, options?.streamIndex);
  const pool = DEMO_STREAM_POOLS[poolIndex];
  const streamTag = String.fromCharCode(65 + poolIndex);
  const totalDays = settings.totalAttendanceDays || 70;

  return pool.map((entry, idx) => {
    const birthYear = getDemoBirthYear(settings.level, idx);
    const attendancePresent = Math.min(totalDays, entry.attendancePresent);

    return {
      id: `${DEMO_STUDENT_PREFIX}${crypto.randomUUID()}`,
      name: entry.name,
      className,
      gender: entry.gender,
      dateOfBirth: `${birthYear}-${entry.birthMonth}-${entry.birthDay}`,
      admissionNumber: `ADM-25-${streamTag}${String(idx + 1).padStart(3, "0")}`,
      conduct: entry.conduct,
      interest: entry.interest,
      feeStatus: entry.feeStatus,
      feeArrears: entry.feeArrears,
      subjects: subjectsList.map((subName) =>
        createDemoSubject(
          subName,
          settings,
          [
            Math.floor(classMax * entry.classRange[0]),
            entry.classRange[1] === 1 ? classMax : Math.floor(classMax * entry.classRange[1]),
          ],
          [
            Math.floor(examMax * entry.examRange[0]),
            entry.examRange[1] === 1 ? examMax : Math.floor(examMax * entry.examRange[1]),
          ],
        ),
      ),
      attendancePresent,
    };
  });
}

export interface MultiClassDemoStreamSpec {
  className: string;
  settings: SchoolSettings;
  students: StudentRecord[];
}

const MULTI_CLASS_DEMO_STREAMS = [
  { className: "JHS 1A", streamIndex: 0, teacherName: "Mr. Kwabena Boateng" },
  { className: "JHS 1B", streamIndex: 1, teacherName: "Ms. Akua Serwaa" },
  { className: "JHS 1C", streamIndex: 2, teacherName: "Mr. Isaac Tetteh" },
] as const;

function shiftAcademicYearBack(academicYear: string): string {
  const match = /^(\d{4})\/(\d{4})$/.exec(academicYear.trim());
  if (!match) return "2024/2025";
  const start = Number(match[1]);
  const end = Number(match[2]);
  return `${start - 1}/${end - 1}`;
}

export function resolvePreviousAcademicPeriod(
  term: AcademicPeriod,
  academicYear: string,
): { term: AcademicPeriod; academicYear: string } {
  const year = academicYear.trim() || "2025/2026";
  if (term === "Second Term") return { term: "First Term", academicYear: year };
  if (term === "Third Term") return { term: "Second Term", academicYear: year };
  if (term === "First Term") {
    return { term: "Third Term", academicYear: shiftAcademicYearBack(year) };
  }
  if (term === "Second Semester") return { term: "First Semester", academicYear: year };
  return { term: "Second Semester", academicYear: shiftAcademicYearBack(year) };
}

export interface DemoPreviousTermSnapshotSeed {
  students: StudentRecord[];
  settings: SchoolSettings;
  label: string;
}

/**
 * Generates a realistic previous-term snapshot seed for Stream A (`JHS 1A`) preserving
 * 9 of 10 `demo-<uuid>` student IDs (with longitudinal gains/drops), omitting 1 new arrival,
 * and including 1 previous-only student so Cohort Tracking & "New / Left" work out of the box.
 */
export function createPreviousTermDemoSnapshotInput(
  stream: MultiClassDemoStreamSpec,
): DemoPreviousTermSnapshotSeed {
  const prevPeriod = resolvePreviousAcademicPeriod(
    stream.settings.term,
    stream.settings.academicYear,
  );
  const classMax = stream.settings.classScoreMax || 50;
  const examMax = stream.settings.examScoreMax || 50;

  const clampClass = (val: number) => Math.max(1, Math.min(classMax, Math.round(val)));
  const clampExam = (val: number) => Math.max(1, Math.min(examMax, Math.round(val)));

  // Deterministic per-student shift in total score points (negative offset = student improved this term)
  const totalPointShifts = [-12, -8, 10, -6, 9, -10, 6, -4, 8];

  const cohortStudents: StudentRecord[] = stream.students.slice(0, 9).map((student, idx) => {
    const shift = totalPointShifts[idx] ?? 0;
    const classDelta = Math.round(shift * 0.45);
    const examDelta = shift - classDelta;

    const subjects: SavedSubject[] = student.subjects.map((sub, subIdx) => {
      const nudge = subIdx % 2 === 0 ? 1 : -1;
      const nextClass = clampClass(sub.classScore + classDelta + nudge);
      const nextExam = clampExam(sub.examScore + examDelta - nudge);
      const examRawScore =
        examMax > 0 ? Math.min(100, Math.max(0, Math.round((nextExam / examMax) * 100))) : undefined;
      return {
        id: crypto.randomUUID(),
        name: sub.name,
        classScore: nextClass,
        examScore: nextExam,
        ...(examRawScore !== undefined ? { examRawScore } : {}),
      };
    });

    return {
      ...student,
      subjects,
      attendancePresent: Math.max(
        40,
        Math.min(
          stream.settings.totalAttendanceDays ?? 70,
          (student.attendancePresent ?? 62) - (shift > 0 ? -3 : 3),
        ),
      ),
    };
  });

  // One student who left before the current term so "New / Left" shows both sides
  const departedStudent: StudentRecord = {
    id: `${DEMO_STUDENT_PREFIX}${crypto.randomUUID()}`,
    name: "Kwaku Bonsu",
    className: stream.className,
    gender: "Male",
    dateOfBirth: "2012-03-15",
    admissionNumber: "ADM-25-A099",
    conduct: "Transferred to another school",
    interest: "Athletics",
    attendancePresent: 58,
    subjects: (stream.settings.defaultSubjects || []).map((subName) => {
      const cls = clampClass(classMax * 0.64);
      const exm = clampExam(examMax * 0.62);
      return {
        id: crypto.randomUUID(),
        name: subName,
        classScore: cls,
        examScore: exm,
        examRawScore: Math.round((exm / examMax) * 100),
      };
    }),
  };

  const prevSettings: SchoolSettings = {
    ...stream.settings,
    academicYear: prevPeriod.academicYear,
    term: prevPeriod.term,
    classSize: cohortStudents.length + 1,
  };

  return {
    students: [...cohortStudents, departedStudent],
    settings: prevSettings,
    label: `${stream.className} • ${prevPeriod.term} • ${prevPeriod.academicYear} (Demo)`,
  };
}

/**
 * Generates the 3-stream JHS 1 Multi-Class Demo preset (`JHS 1A`, `JHS 1B`, `JHS 1C`) with 10
 * distinct Ghanaian `demo-<uuid>` students per stream, a `"JHS 1"` `LevelGroup` label, and a
 * matching previous-term snapshot seed for `JHS 1A` (Locked Decision D15).
 */
export function createMultiClassDemoPreset(baseSettings: SchoolSettings): {
  groupName: string;
  level: SchoolLevel;
  streams: MultiClassDemoStreamSpec[];
  previousTermSnapshot: DemoPreviousTermSnapshotSeed;
} {
  const customSchoolName = baseSettings.schoolName?.trim();
  const schoolName =
    customSchoolName && customSchoolName !== DEFAULT_FACTORY_SETTINGS.schoolName
      ? customSchoolName
      : "Accra Model JHS";

  const streams: MultiClassDemoStreamSpec[] = MULTI_CLASS_DEMO_STREAMS.map((spec) => {
    const streamSettings: SchoolSettings = {
      ...DEFAULT_FACTORY_SETTINGS,
      schoolName,
      schoolMotto: baseSettings.schoolMotto ?? "",
      phoneNumber: baseSettings.phoneNumber ?? "",
      address: baseSettings.address ?? "",
      email: baseSettings.email ?? "",
      schoolType: baseSettings.schoolType ?? "STANDARD",
      academicYear: baseSettings.academicYear?.trim() || "2025/2026",
      term: baseSettings.term ?? "First Term",
      level: "JHS",
      examType: "TERMLY",
      classScoreMax: 50,
      examScoreMax: 50,
      totalAttendanceDays: baseSettings.totalAttendanceDays ?? 70,
      headTeacherName: baseSettings.headTeacherName ?? "",
      classTeacherName: spec.teacherName,
      className: spec.className,
      defaultSubjects: [...DEFAULT_SUBJECTS.JHS],
      componentLibrary: [],
      subjectComponentMap: {},
      templateId: baseSettings.templateId,
      useCustomTemplateColor: baseSettings.useCustomTemplateColor,
      primaryColor: baseSettings.primaryColor,
      accentColor: baseSettings.accentColor,
    };

    const students = createDemoStudents(streamSettings, { streamIndex: spec.streamIndex });
    streamSettings.classSize = students.length;
    return {
      className: spec.className,
      settings: streamSettings,
      students,
    };
  });

  return {
    groupName: "JHS 1",
    level: "JHS",
    streams,
    previousTermSnapshot: createPreviousTermDemoSnapshotInput(streams[0]),
  };
}
