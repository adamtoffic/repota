import { z } from "zod";
import type {
  SchoolSettings,
  TermSnapshotIndex,
  TermSnapshotPayload,
  WorkspaceIndex,
} from "../types";
import { academicPeriodSchema, examTypeSchema, schoolLevelSchema } from "./settingsSchema";

/** Legacy single-class workspace ID bound to `ges_v1_students` and `ges_v1_settings`. */
export const DEFAULT_CLASS_ID = "default";

/** Allowed character set for class/level-group IDs; excludes `:` so `media-blobs` prefixes stay unambiguously scoped. */
export const WORKSPACE_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;

export const workspaceIdSchema = z
  .string()
  .min(1, "Workspace ID required")
  .max(80, "Workspace ID too long")
  .regex(WORKSPACE_ID_REGEX, "Workspace ID may only contain letters, numbers, hyphens, and underscores");

const isoTimestampSchema = z.iso.datetime({ offset: true });

export const classWorkspaceMetaSchema = z
  .object({
    id: workspaceIdSchema,
    name: z.string().trim().min(1, "Class name required").max(80, "Class name too long"),
    level: schoolLevelSchema,
    academicYear: z
      .string()
      .trim()
      .min(1, "Academic year required")
      .max(30, "Academic year too long"),
    term: academicPeriodSchema,
    examType: examTypeSchema.optional(),
    studentCount: z.number().int().min(0).optional(),
    isDemo: z.boolean().optional(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const levelGroupSchema = z
  .object({
    id: workspaceIdSchema,
    name: z.string().trim().min(1, "Level group name required").max(80, "Level group name too long"),
    level: schoolLevelSchema,
    classIds: z
      .array(workspaceIdSchema)
      .min(1, "Level group must include at least one class")
      .refine((ids) => new Set(ids).size === ids.length, "Level group cannot contain duplicate class IDs"),
    subjectOverrides: z
      .record(z.string().trim().min(1).max(100), z.string().trim().min(1).max(100))
      .optional(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const workspaceIndexSchema = z
  .object({
    version: z.literal(2),
    activeClassId: workspaceIdSchema,
    classes: z
      .array(classWorkspaceMetaSchema)
      .min(1, "Workspace must contain at least one class"),
    levelGroups: z.array(levelGroupSchema).default([]),
    updatedAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    const classMap = new Map<string, (typeof data.classes)[number]>();

    data.classes.forEach((cls, index) => {
      if (classMap.has(cls.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["classes", index, "id"],
          message: `Duplicate class ID "${cls.id}"`,
        });
        return;
      }
      classMap.set(cls.id, cls);
    });

    if (!classMap.has(data.activeClassId)) {
      ctx.addIssue({
        code: "custom",
        path: ["activeClassId"],
        message: `Active class "${data.activeClassId}" does not exist in workspace classes`,
      });
    }

    const groupIds = new Set<string>();
    const classToGroupId = new Map<string, string>();
    data.levelGroups.forEach((group, groupIndex) => {
      if (groupIds.has(group.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["levelGroups", groupIndex, "id"],
          message: `Duplicate level group ID "${group.id}"`,
        });
      } else {
        groupIds.add(group.id);
      }

      group.classIds.forEach((classId, classIndex) => {
        const member = classMap.get(classId);
        if (!member) {
          ctx.addIssue({
            code: "custom",
            path: ["levelGroups", groupIndex, "classIds", classIndex],
            message: `Level group references unknown class "${classId}"`,
          });
          return;
        }
        if (member.level !== group.level) {
          ctx.addIssue({
            code: "custom",
            path: ["levelGroups", groupIndex, "classIds", classIndex],
            message: `Class "${classId}" (${member.level}) cannot join ${group.level} level group`,
          });
          return;
        }
        const existingGroupId = classToGroupId.get(classId);
        if (existingGroupId !== undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["levelGroups", groupIndex, "classIds", classIndex],
            message: `Class "${classId}" already belongs to level group "${existingGroupId}"`,
          });
          return;
        }
        classToGroupId.set(classId, group.id);
      });
    });
  });

/** Checks exact string format without trimming so untrimmed storage keys are rejected. */
export function isValidWorkspaceClassId(classId: string): boolean {
  return WORKSPACE_ID_REGEX.test(classId);
}

export function parseWorkspaceIndex(value: unknown) {
  return workspaceIndexSchema.safeParse(value);
}

/**
 * Builds an initial single-class `WorkspaceIndex` anchored on `DEFAULT_CLASS_ID` (`"default"`),
 * validating the result against `workspaceIndexSchema`.
 *
 * @throws {z.ZodError} When `nowIso` or any provided field fails strict workspace validation.
 */
export function createDefaultWorkspaceIndex(
  settings?: Partial<Pick<SchoolSettings, "className" | "level" | "academicYear" | "term" | "examType">>,
  studentCount?: number,
  nowIso: string = new Date().toISOString(),
): WorkspaceIndex {
  const candidate = {
    version: 2 as const,
    activeClassId: DEFAULT_CLASS_ID,
    classes: [
      {
        id: DEFAULT_CLASS_ID,
        name: settings?.className?.trim() || "Default Class",
        level: settings?.level ?? "PRIMARY",
        academicYear: settings?.academicYear?.trim() || "2025/2026",
        term: settings?.term ?? "First Term",
        examType: settings?.examType ?? "TERMLY",
        ...(typeof studentCount === "number" ? { studentCount } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    levelGroups: [],
    updatedAt: nowIso,
  };

  return workspaceIndexSchema.parse(candidate);
}

export const termSnapshotSourceSchema = z.enum(["manual", "import", "rollover", "demo"]);

export const termSnapshotSummarySchema = z
  .object({
    totalStudents: z.number().int().min(0),
    gradedStudents: z.number().int().min(0),
    completeStudents: z.number().int().min(0),
    pendingStudents: z.number().int().min(0),
    averageScore: z.number().min(0).max(100),
    medianScore: z.number().min(0).max(100),
    passRate: z.number().min(0).max(100),
    excellenceRate: z.number().min(0).max(100),
    meanAggregate: z.number().min(0).max(100).nullable(),
    subjectCount: z.number().int().min(0),
  })
  .strict();

export const termSnapshotMetaSchema = z
  .object({
    id: workspaceIdSchema,
    label: z.string().trim().min(1, "Snapshot label required").max(120, "Snapshot label too long"),
    classId: workspaceIdSchema.optional(),
    className: z.string().trim().min(1, "Class name required").max(80, "Class name too long"),
    schoolName: z.string().trim().max(150, "School name too long"),
    level: schoolLevelSchema,
    academicYear: z
      .string()
      .trim()
      .min(1, "Academic year required")
      .max(30, "Academic year too long"),
    term: academicPeriodSchema,
    examType: examTypeSchema,
    source: termSnapshotSourceSchema,
    isDemo: z.boolean().optional(),
    summary: termSnapshotSummarySchema,
    approxBytes: z.number().int().min(0).optional(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const termSnapshotIndexSchema = z
  .object({
    version: z.literal(1),
    snapshots: z.array(termSnapshotMetaSchema),
    updatedAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    data.snapshots.forEach((snapshot, index) => {
      if (seen.has(snapshot.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["snapshots", index, "id"],
          message: `Duplicate snapshot ID "${snapshot.id}"`,
        });
        return;
      }
      seen.add(snapshot.id);
    });
  });

const snapshotSubjectSchema = z
  .object({
    id: z.string().min(1, "Invalid subject ID"),
    name: z.string().min(1, "Subject name required"),
    classScore: z.number(),
    examScore: z.number(),
    examRawScore: z.number().min(0).max(100).optional(),
  })
  .passthrough();

const snapshotStudentSchema = z
  .object({
    id: z.string().min(1, "Invalid student ID"),
    name: z.string().min(1, "Student name required"),
    className: z.string().min(1, "Class name required"),
    gender: z.enum(["Male", "Female"]).optional(),
    subjects: z.array(snapshotSubjectSchema),
  })
  .passthrough();

const snapshotSettingsSchema = z
  .object({
    schoolName: z.string(),
    className: z.string().optional(),
    academicYear: z.string(),
    term: academicPeriodSchema,
    level: schoolLevelSchema,
    schoolType: z.enum(["STANDARD", "ISLAMIC", "PRIVATE"]),
    classScoreMax: z.number(),
    examScoreMax: z.number(),
    defaultSubjects: z.array(z.string()),
    examType: examTypeSchema.optional(),
  })
  .passthrough();

export const termSnapshotPayloadSchema = z
  .object({
    version: z.literal(1),
    id: workspaceIdSchema,
    meta: termSnapshotMetaSchema,
    students: z.array(snapshotStudentSchema),
    settings: snapshotSettingsSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.id !== data.meta.id) {
      ctx.addIssue({
        code: "custom",
        path: ["meta", "id"],
        message: `Snapshot payload id "${data.id}" must match meta.id "${data.meta.id}"`,
      });
    }
  });

export function parseTermSnapshotIndex(value: unknown) {
  return termSnapshotIndexSchema.safeParse(value) as z.ZodSafeParseResult<TermSnapshotIndex>;
}

export function parseTermSnapshotPayload(value: unknown) {
  return termSnapshotPayloadSchema.safeParse(value) as z.ZodSafeParseResult<TermSnapshotPayload>;
}
