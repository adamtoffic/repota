import type {
  ClassScoreComponent,
  ClassScoreComponentConfig,
  SchoolSettings,
  StudentRecord,
} from "../../types";
import { calculateGrade } from "../gradeCalculator";
import { calculateSbaPaceStats, normalizeTaskKey } from "../sbaReconciliation";
import { getExamRawDisplayValue } from "../scoreConversion";
import { buildZipBlob } from "../zipBuilder";
import {
  escapeCsvCell,
  formatTemplateHeaderCell,
  normalizeComponentNameKey,
  normalizeHeader,
} from "./tabularParser";

export interface SbaTemplateCsvOptions {
  /** Include a Repota `Student Ref` (`student.id`) column so homonyms match unambiguously on merge. */
  includeStudentRef?: boolean;
  /** Include an `Admission No` column for school-register matching and human readability. */
  includeAdmissionNo?: boolean;
  /** Prepend a UTF-8 BOM (`\uFEFF`) so Windows Excel renders Ghanaian characters cleanly. */
  includeUtf8Bom?: boolean;
}

export interface SubjectScorePackEntry {
  subjectName: string;
  filename: string;
  csvContent: string;
  taskCount: number;
}

/**
 * Generates a clean 2-column CSV template for a single SBA component (e.g. "English Summary Group Work").
 */
export function buildSingleComponentTemplateCsv(
  subjectName: string,
  task: Pick<ClassScoreComponentConfig, "name" | "maxScore">,
  students: Pick<StudentRecord, "name" | "subjects">[],
): string {
  const headers = ["Name", `${task.name} (/${task.maxScore})`];
  const rows =
    students.length > 0
      ? students.map((student) => {
          const subject = student.subjects.find((s) => s.name === subjectName);
          const comp = subject?.classScoreComponents?.find(
            (c) => normalizeHeader(c.name) === normalizeHeader(task.name),
          );
          return [
            escapeCsvCell(student.name),
            escapeCsvCell(comp && comp.score > 0 ? comp.score : ""),
          ];
        })
      : [
          [
            escapeCsvCell("Kwame Mensah"),
            escapeCsvCell(Math.round(task.maxScore * 0.8)),
          ],
        ];

  return [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.join(","))].join("\n");
}

/**
 * Exports recorded scores for a single SBA component (Excel-ready with % and Class Score total).
 */
export function buildSingleComponentExportCsv(
  subjectName: string,
  task: Pick<ClassScoreComponentConfig, "name" | "maxScore">,
  students: Pick<StudentRecord, "name" | "subjects">[],
  settings: Pick<SchoolSettings, "classScoreMax">,
): string {
  const headers = [
    "Name",
    `${task.name} (/${task.maxScore})`,
    "Task Score (%)",
    `Subject Class Score (/${settings.classScoreMax})`,
  ];

  const rows = students.map((student) => {
    const subject = student.subjects.find((s) => s.name === subjectName);
    const comp = subject?.classScoreComponents?.find(
      (c) => normalizeHeader(c.name) === normalizeHeader(task.name),
    );
    const score = comp?.score ?? 0;
    const pct = task.maxScore > 0 ? Math.round((score / task.maxScore) * 100) : 0;
    return [
      escapeCsvCell(student.name),
      escapeCsvCell(comp ? score : ""),
      escapeCsvCell(comp ? `${pct}%` : ""),
      escapeCsvCell(subject ? subject.classScore : ""),
    ];
  });

  return [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.join(","))].join("\n");
}

/**
 * Generates a clean 2-column CSV template for end-of-term Final Exam scores (/100) only.
 */
export function buildExamOnlyTemplateCsv(
  subjectName: string,
  students: Pick<StudentRecord, "name" | "subjects">[],
  settings: Pick<SchoolSettings, "examType" | "examScoreMax">,
): string {
  const isMock = settings.examType === "MOCK";
  const headers = ["Name", isMock ? "Score (/100)" : "Exam (/100)"];
  const rows =
    students.length > 0
      ? students.map((student) => {
          const subject = student.subjects.find((s) => s.name === subjectName);
          return [
            escapeCsvCell(student.name),
            escapeCsvCell(
              subject ? getExamRawDisplayValue(subject, settings.examScoreMax) : "",
            ),
          ];
        })
      : [[escapeCsvCell("Kwame Mensah"), escapeCsvCell(78)]];

  return [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.join(","))].join("\n");
}

/**
 * Exports a subject's Class & Exam view from Quick Gradebook to CSV.
 */
export function buildSubjectQuickExportCsv(
  subjectName: string,
  students: Pick<StudentRecord, "name" | "subjects">[],
  settings: Pick<SchoolSettings, "level" | "examType" | "classScoreMax" | "examScoreMax">,
): string {
  const isMock = settings.examType === "MOCK";
  const headers = isMock
    ? ["Name", "Score (/100)", "Grade"]
    : [
        "Name",
        `Class (/${settings.classScoreMax})`,
        "Exam (/100)",
        `Weighted Exam (/${settings.examScoreMax})`,
        "Total (/100)",
        "Grade",
      ];

  const rows = students.map((student) => {
    const subject = student.subjects.find((s) => s.name === subjectName);
    if (!subject) {
      return [escapeCsvCell(student.name), ...headers.slice(1).map(() => "")];
    }
    const total = (subject.classScore || 0) + (subject.examScore || 0);
    const { grade } = calculateGrade(total, settings.level);
    if (isMock) {
      return [escapeCsvCell(student.name), escapeCsvCell(total), escapeCsvCell(grade)];
    }
    return [
      escapeCsvCell(student.name),
      escapeCsvCell(subject.classScore),
      escapeCsvCell(getExamRawDisplayValue(subject, settings.examScoreMax)),
      escapeCsvCell(subject.examScore),
      escapeCsvCell(total),
      escapeCsvCell(grade),
    ];
  });

  return [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.join(","))].join("\n");
}

/**
 * Resolves the active SBA component definitions for a subject from Settings or existing students.
 */
export function resolveSubjectSbaTasks(
  subjectName: string,
  students: Pick<StudentRecord, "subjects">[],
  settings: Pick<SchoolSettings, "examType" | "subjectComponentMap">,
): ClassScoreComponentConfig[] {
  if (settings.examType === "MOCK") return [];

  const configured = settings.subjectComponentMap?.[subjectName];
  if (configured && configured.length > 0) return configured;

  const discovered = new Map<string, ClassScoreComponentConfig>();
  students.forEach((student) => {
    const sub = student.subjects.find((s) => s.name === subjectName);
    sub?.classScoreComponents?.forEach((comp) => {
      const key = normalizeTaskKey(comp.name);
      if (key && !discovered.has(key)) {
        discovered.set(key, {
          name: comp.name,
          maxScore: comp.maxScore,
          category: comp.category,
        });
      }
    });
  });

  return Array.from(discovered.values());
}

/**
 * Exports a subject's full SBA markbook CSV (`Name`, each SBA task, `Raw Total`, `SBA Pace`,
 * `Class Score`, `Exam`, `Weighted Exam`, `Total`, `Grade`). Falls back to `buildSubjectQuickExportCsv`
 * when no SBA tasks are configured for `subjectName` (or in `MOCK` mode).
 */
export function buildSubjectSbaExportCsv(
  subjectName: string,
  students: Pick<StudentRecord, "name" | "subjects">[],
  settings: Pick<
    SchoolSettings,
    "level" | "examType" | "classScoreMax" | "examScoreMax" | "subjectComponentMap"
  >,
): string {
  const tasks = resolveSubjectSbaTasks(subjectName, students, settings);
  if (tasks.length === 0) {
    return buildSubjectQuickExportCsv(subjectName, students, settings);
  }

  const rawMax = tasks.reduce((sum, task) => sum + task.maxScore, 0);
  const headers = [
    "Name",
    ...tasks.map((task) => `${task.name} (/${task.maxScore})`),
    `Raw Total (/${rawMax})`,
    "SBA Pace (%)",
    `Class Score (/${settings.classScoreMax})`,
    "Exam (/100)",
    `Weighted Exam (/${settings.examScoreMax})`,
    "Total (/100)",
    "Grade",
  ];

  const rows = students.map((student) => {
    const subject = student.subjects.find((s) => s.name === subjectName);
    if (!subject) {
      return [escapeCsvCell(student.name), ...headers.slice(1).map(() => escapeCsvCell(""))];
    }

    const matchedComponents: ClassScoreComponent[] = tasks.map((task) => {
      const comp = subject.classScoreComponents?.find(
        (c) => normalizeComponentNameKey(c.name) === normalizeComponentNameKey(task.name),
      );
      return {
        id: comp?.id ?? task.name,
        name: task.name,
        score: comp?.score ?? 0,
        maxScore: task.maxScore,
        category: task.category ?? comp?.category,
      };
    });

    const pace = calculateSbaPaceStats(matchedComponents, settings.classScoreMax);
    const total = (subject.classScore || 0) + (subject.examScore || 0);
    const { grade } = calculateGrade(total, settings.level);

    return [
      escapeCsvCell(student.name),
      ...matchedComponents.map((comp) => escapeCsvCell(comp.score > 0 ? comp.score : "")),
      escapeCsvCell(pace.gradedTasks > 0 ? pace.rawSum : ""),
      escapeCsvCell(pace.pacePercent !== null ? `${pace.pacePercent}%` : ""),
      escapeCsvCell(subject.classScore),
      escapeCsvCell(getExamRawDisplayValue(subject, settings.examScoreMax)),
      escapeCsvCell(subject.examScore),
      escapeCsvCell(total),
      escapeCsvCell(grade),
    ];
  });

  return [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.join(","))].join("\n");
}

/**
 * Generates a pre-filled downloadable CSV template for entering SBA components & Exam scores
 * for a specific subject. Preserves `Name`-only headers when `options` omits identity columns.
 */
export function buildSbaScoreTemplateCsv(
  subjectName: string,
  students: Array<
    Pick<StudentRecord, "name" | "subjects"> & Partial<Pick<StudentRecord, "id" | "admissionNumber">>
  >,
  settings: Pick<
    SchoolSettings,
    "examType" | "classScoreMax" | "examScoreMax" | "subjectComponentMap"
  >,
  options?: SbaTemplateCsvOptions,
): string {
  const isMock = settings.examType === "MOCK";
  const tasks = resolveSubjectSbaTasks(subjectName, students, settings);
  const includeStudentRef = Boolean(options?.includeStudentRef);
  const includeAdmissionNo = Boolean(options?.includeAdmissionNo);

  const headers: string[] = [];
  if (includeStudentRef) headers.push("Student Ref");
  if (includeAdmissionNo) headers.push("Admission No");
  headers.push("Name");

  if (!isMock) {
    if (tasks.length > 0) {
      tasks.forEach((t) => headers.push(`${t.name} (/${t.maxScore})`));
    } else {
      headers.push(`Class Score (/${settings.classScoreMax})`);
    }
  }
  headers.push(isMock ? "Score (/100)" : "Exam (/100)");

  const normalizedSubject = subjectName.trim().toLowerCase();

  const rows =
    students.length > 0
      ? students.map((student) => {
          const subject = student.subjects.find(
            (s) => s.name === subjectName || s.name.trim().toLowerCase() === normalizedSubject,
          );
          const cells: string[] = [];
          if (includeStudentRef) cells.push(escapeCsvCell(student.id ?? ""));
          if (includeAdmissionNo) cells.push(escapeCsvCell(student.admissionNumber ?? ""));
          cells.push(escapeCsvCell(student.name));

          if (!isMock) {
            if (tasks.length > 0) {
              tasks.forEach((task) => {
                const comp = subject?.classScoreComponents?.find(
                  (c) => normalizeComponentNameKey(c.name) === normalizeComponentNameKey(task.name),
                );
                cells.push(escapeCsvCell(comp && comp.score > 0 ? comp.score : ""));
              });
            } else {
              cells.push(escapeCsvCell(subject && subject.classScore > 0 ? subject.classScore : ""));
            }
          }
          cells.push(
            escapeCsvCell(
              subject ? getExamRawDisplayValue(subject, settings.examScoreMax) : "",
            ),
          );
          return cells;
        })
      : [
          [
            ...(includeStudentRef ? [escapeCsvCell("stu-sample-1")] : []),
            ...(includeAdmissionNo ? [escapeCsvCell("ADM-001")] : []),
            escapeCsvCell("Kwame Mensah"),
            ...(!isMock
              ? tasks.length > 0
                ? tasks.map((t) => escapeCsvCell(Math.round(t.maxScore * 0.8)))
                : [escapeCsvCell(Math.round(settings.classScoreMax * 0.8))]
              : []),
            escapeCsvCell(78),
          ],
        ];

  const csvBody = [
    headers.map(formatTemplateHeaderCell).join(","),
    ...rows.map((r) => r.join(",")),
  ].join("\n");
  return options?.includeUtf8Bom ? `\uFEFF${csvBody}` : csvBody;
}

function toFilenameSlug(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Formats a subject-first CSV filename for Subject Score Packs so alphabetized file lists and
 * multi-file auto-detection identify the target subject immediately.
 */
export function buildSubjectScorePackFilename(subjectName: string, className?: string): string {
  const subjectSlug = toFilenameSlug(subjectName) || "Subject";
  const classSlug = className ? toFilenameSlug(className) : "";
  return classSlug
    ? `${subjectSlug}_${classSlug}_Score_Sheet.csv`
    : `${subjectSlug}_Score_Sheet.csv`;
}

/**
 * Generates pre-filled per-subject CSV templates for distribution to subject teachers.
 * Defaults to including `Student Ref` for homonym safety and `Admission No` when populated.
 */
export function buildSubjectScorePackEntries(
  subjects: string[],
  students: Array<
    Pick<StudentRecord, "name" | "subjects"> & Partial<Pick<StudentRecord, "id" | "admissionNumber">>
  >,
  settings: Pick<
    SchoolSettings,
    "examType" | "classScoreMax" | "examScoreMax" | "subjectComponentMap" | "className"
  >,
  options?: SbaTemplateCsvOptions,
): SubjectScorePackEntry[] {
  const uniqueSubjects: string[] = [];
  const seen = new Set<string>();
  for (const raw of subjects) {
    const trimmed = raw.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    uniqueSubjects.push(trimmed);
  }

  const effectiveOptions: SbaTemplateCsvOptions = {
    includeStudentRef: options?.includeStudentRef ?? true,
    includeAdmissionNo:
      options?.includeAdmissionNo ?? students.some((s) => Boolean(s.admissionNumber?.trim())),
    includeUtf8Bom: options?.includeUtf8Bom ?? true,
  };

  return uniqueSubjects.map((subjectName) => ({
    subjectName,
    filename: buildSubjectScorePackFilename(subjectName, settings.className),
    csvContent: buildSbaScoreTemplateCsv(subjectName, students, settings, effectiveOptions),
    taskCount: resolveSubjectSbaTasks(subjectName, students, settings).length,
  }));
}

/**
 * Packages selected Subject Score Pack CSVs (CSV files only, no extra README files) into an
 * uncompressed `.zip` archive ready for download or sharing.
 */
export function buildSubjectScorePackZip(
  subjects: string[],
  students: Array<
    Pick<StudentRecord, "name" | "subjects"> & Partial<Pick<StudentRecord, "id" | "admissionNumber">>
  >,
  settings: Pick<
    SchoolSettings,
    "examType" | "classScoreMax" | "examScoreMax" | "subjectComponentMap" | "className"
  >,
  options?: SbaTemplateCsvOptions,
): { blob: Blob; filename: string; entries: SubjectScorePackEntry[] } {
  const entries = buildSubjectScorePackEntries(subjects, students, settings, options);
  const dateStamp = new Date().toISOString().split("T")[0];
  const classSlug = toFilenameSlug(settings.className || "") || "Class";
  const filename = `${classSlug}_Subject_Score_Pack_${dateStamp}.zip`;
  const blob = buildZipBlob(
    entries.map((entry) => ({
      filename: entry.filename,
      content: entry.csvContent,
    })),
  );
  return { blob, filename, entries };
}
