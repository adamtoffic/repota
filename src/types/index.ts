import type { GhanaRegion } from "../constants/ghanaRegions";

export type { GhanaRegion };
export type SchoolLevel = "KG" | "PRIMARY" | "JHS" | "SHS";
export type ExamType = "TERMLY" | "MOCK";

export type SHSGrade = "A1" | "B2" | "B3" | "C4" | "C5" | "C6" | "D7" | "E8" | "F9";
export type JHSGrade = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type KGGrade = "GOLD" | "SILVER" | "BRONZE";
export type PRIMARYGrade = 1 | 2 | 3 | 4 | 5;

export type TermSystem = "First Term" | "Second Term" | "Third Term";
export type SemesterSystem = "First Semester" | "Second Semester";
export type AcademicPeriod = TermSystem | SemesterSystem;

export type Grade = KGGrade | PRIMARYGrade | JHSGrade | SHSGrade;

export type PrintMode = "color" | "bw";
export type RankingScope = "class" | "level" | "both";

export interface ClassScoreComponent {
  id: string;
  name: string;
  /** Raw component score on `0..maxScore`; proportionally scaled into `SavedSubject.classScore` by `updateComponentAndRecalculateClassScore`. */
  score: number;
  maxScore: number; // Maximum possible score for this component
  category?: AssessmentCategory;
}

export type AssessmentCategory = "CAT" | "GROUP" | "PROJECT" | "HOMEWORK";

export interface ClassScoreComponentConfig {
  name: string;
  maxScore: number;
  category?: AssessmentCategory;
}

export interface SavedSubject {
  id: string;
  name: string;
  /** Weighted class score on `0..SchoolSettings.classScoreMax` (recomputed from `classScoreComponents` when present). */
  classScore: number;
  /**
   * Stored weighted on `0..SchoolSettings.examScoreMax` (not raw `0..100`).
   * Convert UI/CSV inputs via `convertExamRawToWeighted`, `resolveExamRawScore`, and `getExamRawDisplayValue`.
   */
  examScore: number;
  /**
   * Optional raw `0..100` exam mark preserved alongside weighted `examScore` so rounding
   * (e.g., `89/100` at `50` max -> `45`) and weight changes remain lossless.
   */
  examRawScore?: number;
  /**
   * Direct `classScore` temporarily stashed when entering `MOCK` mode (`classScoreMax === 0`)
   * on subjects without SBA components, and restored on return to `TERMLY`.
   */
  savedDirectClassScore?: number;
  /** Prior `classScoreMax` denominator captured alongside `savedDirectClassScore`. */
  savedDirectClassScoreMax?: number;
  /** Optional subject-specific SBA breakdown; when present, drives `classScore` proportionally. */
  classScoreComponents?: ClassScoreComponent[];
}

export type FeeStatus = "PAID" | "PART_PAID" | "OWING" | "SCHOLARSHIP";

export interface PrivateFeeItem {
  id: string;
  label: string;
  amount: number;
  cycle: string; // e.g. "Per Term", "Daily", "Per Month"
  enabled: boolean;
}

export interface StudentRecord {
  /** UUID for real student records; sample records created by `loadDemoData` use a `demo-` prefix. */
  id: string;
  name: string;
  className: string;
  dateOfBirth?: string;
  gender: "Male" | "Female";
  attendancePresent?: number;
  teacherRemark?: string;
  /** Optional per-student override for the Headteacher's report card remark; auto-generated when omitted. */
  headmasterRemark?: string;
  conduct?: string;
  interest?: string;
  /** Inline data URL in memory and backups; persisted to IndexedDB as an `idb-blob://` reference by `idbStorage.ts`. */
  pictureUrl?: string;
  promotionStatus?: string;

  // Optional Private School / Admin Tracking Fields
  admissionNumber?: string;
  feeStatus?: FeeStatus;
  feeArrears?: number;
  guardianPhone?: string;

  subjects: SavedSubject[];
}

export interface SchoolSettings {
  schoolName: string;
  className?: string;
  schoolMotto?: string;
  phoneNumber?: string;
  address?: string;
  /** Optional Ghana administrative region used to include local cultural interests on report cards. */
  region?: GhanaRegion;
  email?: string;
  /** Inline data URL in memory and backups; offloaded to IndexedDB media-blob storage (`idb-blob://`) on save. */
  logoUrl?: string;

  academicYear: string;
  term: AcademicPeriod;
  level: SchoolLevel;
  schoolType: "STANDARD" | "ISLAMIC" | "PRIVATE";
  nextTermStarts?: string;
  headTeacherName?: string;
  classTeacherName?: string;
  totalAttendanceDays?: number;
  /** GES class-score weighting cap (e.g., 30, 40, or 50); paired with `examScoreMax` to form the 100-point report scale. */
  classScoreMax: number;
  /** GES exam-score weighting cap (e.g., 70, 60, or 50); paired with `classScoreMax` to form the 100-point report scale. */
  examScoreMax: number;
  classSize?: number;

  /** Inline data URL in memory and backups; offloaded to IndexedDB media-blob storage (`idb-blob://`) on save. */
  headTeacherSignature?: string;
  /** Inline data URL in memory and backups; offloaded to IndexedDB media-blob storage (`idb-blob://`) on save. */
  teacherSignature?: string;

  defaultSubjects: string[];

  /** Reusable SBA component templates available for assignment across subjects. */
  componentLibrary?: ClassScoreComponentConfig[];

  /** Active SBA components keyed by subject name; propagated to existing students via `syncSubjectComponentsFromSettings`. */
  subjectComponentMap?: Record<string, ClassScoreComponentConfig[]>;

  /** @deprecated Legacy private-school fee field retained for backup compatibility. Use `privateFeeItems`. */
  schoolGift?: number;
  /** @deprecated Legacy private-school fee field retained for backup compatibility. Use `privateFeeItems`. */
  canteenFees?: number;
  /** @deprecated Legacy private-school fee field retained for backup compatibility. Use `privateFeeItems`. */
  firstAidFees?: number;

  // Customizable 3-slot private school items & toggles
  privateFeeItems?: PrivateFeeItem[];
  showFeeSchedule?: boolean;
  feePaymentNote?: string;
  showStudentFeeArrearsOnReport?: boolean;

  // Report Card Display & Brand Customization
  templateId?: string; // ID of the selected report template
  /** Toggles overall class rank on report cards (defaults to `true` when omitted). */
  showClassPosition?: boolean;
  /** Toggles per-subject rank column on report cards (defaults to `true` when omitted). */
  showSubjectPosition?: boolean;
  /**
   * Controls whether printed report cards show within-class rank (`"class"`, default),
   * overall `LevelGroup` rank (`"level"`), or both (`"both"`), falling back to `"class"`
   * when not in a `LevelGroup` or when level ranking is unavailable.
   */
  rankingScope?: RankingScope;
  /**
   * When `rankingScope === "both"`, switches the per-subject `Pos.` column from within-class
   * ordinals to level-wide ordinals (under `"level"`, subject positions are always level-wide).
   */
  useLevelSubjectPosition?: boolean;
  useCustomTemplateColor?: boolean; // Apply school's custom colors to templates
  primaryColor?: string; // Hex color e.g. #1e3a8a
  accentColor?: string; // Hex accent color e.g. #fcd34d

  examType?: ExamType; // Whether this is a standard termly exam or a mock exam

  /** Inactivity timeout in minutes before PIN lock engages (default: `5`). */
  autoLockTimeout?: number;
}

export interface ProcessedSubject extends SavedSubject {
  /** Weighted sum `classScore + examScore` on the 0–100 report scale. */
  totalScore: number;
  grade: Grade;
  remark: string;
  /** Ordinal rank (e.g., `"1st"`); populated only after `assignSubjectPositions` runs. */
  subjectPosition?: string;
  /** Runtime-derived level-wide ordinal across a `LevelGroup`; stripped by `stripDerivedStudentFields` before storage. */
  levelSubjectPosition?: string;
}

export interface ProcessedStudent extends Omit<StudentRecord, "subjects"> {
  age: number;
  subjects: ProcessedSubject[];

  averageScore: number;
  totalScore: number;
  /** Ordinal rank populated by `assignPositions`; initialized to `"pending..."` by `processStudent`. */
  classPosition: string;
  /** Runtime-derived overall rank across the student's `LevelGroup`; stripped by `stripDerivedStudentFields` before storage. */
  levelPosition?: string;
  /** Runtime-derived total student roll across the student's `LevelGroup`; stripped by `stripDerivedStudentFields` before storage. */
  levelSize?: number;
  /** Runtime-derived display name of the student's `LevelGroup`; stripped by `stripDerivedStudentFields` before storage. */
  levelGroupName?: string;
  teacherRemark?: string;
  headmasterRemark?: string;
  /** GES aggregate score (lower is better); `null` for `KG` or students with no subjects. */
  aggregate: number | null;
}

export interface ReportExtras {
  attendancePresent?: number;
  attendanceTotal?: number;
  conduct?: string;
  teacherRemark?: string;
}

export interface ReportTemplateProps {
  student: ProcessedStudent;
  settings: SchoolSettings;
  printMode?: PrintMode;
}

export interface TemplateDefinition {
  id: string;
  name: string;
  description: string;
  component: React.FC<ReportTemplateProps>;
}

export interface ClassWorkspaceMeta {
  /**
   * `"default"` binds to legacy `ges_v1_students` / `ges_v1_settings`; any other ID binds to
   * `ges_v2_class_students:<id>` / `ges_v2_class_settings:<id>` and must match `/^[a-zA-Z0-9_-]{1,80}$/`.
   */
  id: string;
  name: string;
  level: SchoolLevel;
  academicYear: string;
  term: AcademicPeriod;
  examType?: ExamType;
  studentCount?: number;
  /** Marks demo-seeded classes for one-click `"Clear all demo data"` cleanup. */
  isDemo?: boolean;
  /** ISO-8601 creation timestamp. */
  createdAt: string;
  /** ISO-8601 last-modified timestamp. */
  updatedAt: string;
}

export interface LevelGroup {
  id: string;
  name: string;
  /** Every member in `classIds` must share this `SchoolLevel` (GES grading scales cannot mix across levels). */
  level: SchoolLevel;
  classIds: string[];
  /** Optional manual raw-to-canonical subject-name mappings preserved for combined ranking/analytics. */
  subjectOverrides?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceIndex {
  /** Additive index stored in `app-data` under `ges_v2_workspace_index`; never bumps IndexedDB schema version. */
  version: 2;
  activeClassId: string;
  classes: ClassWorkspaceMeta[];
  /** Each class may belong to at most one level group so report-card rank labels stay unambiguous. */
  levelGroups: LevelGroup[];
  updatedAt: string;
}

export type TermSnapshotSource = "manual" | "import" | "rollover" | "demo";

export interface TermSnapshotSummary {
  totalStudents: number;
  gradedStudents: number;
  completeStudents: number;
  pendingStudents: number;
  averageScore: number;
  medianScore: number;
  passRate: number;
  excellenceRate: number;
  /** Mean 6-subject GES aggregate across graded students; `null` for `KG` or when unavailable. */
  meanAggregate: number | null;
  subjectCount: number;
}

export interface TermSnapshotMeta {
  id: string;
  label: string;
  /** Owning workspace class ID when captured from a workspace class. */
  classId?: string;
  className: string;
  schoolName: string;
  level: SchoolLevel;
  academicYear: string;
  term: AcademicPeriod;
  examType: ExamType;
  source: TermSnapshotSource;
  /** Marks demo-seeded snapshots for one-click `"Clear all demo data"` cleanup. */
  isDemo?: boolean;
  summary: TermSnapshotSummary;
  approxBytes?: number;
  createdAt: string;
  updatedAt: string;
}

export interface TermSnapshotIndex {
  /** Additive index stored in `app-data` under `ges_v2_snapshot_index`; never bumps IndexedDB schema version. */
  version: 1;
  snapshots: TermSnapshotMeta[];
  updatedAt: string;
}

export interface TermSnapshotPayload {
  version: 1;
  id: string;
  meta: TermSnapshotMeta;
  /**
   * Photo-free, SBA-component-free, derived-field-free student records.
   * `SavedSubject.examScore` remains weighted on `0..settings.examScoreMax`.
   */
  students: StudentRecord[];
  /** Media-free and SBA-config-free snapshot settings (`logoUrl`, signatures, and SBA maps stripped). */
  settings: SchoolSettings;
}
