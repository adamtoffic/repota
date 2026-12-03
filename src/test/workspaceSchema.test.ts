import { describe, expect, it } from "vitest";
import {
  DEFAULT_CLASS_ID,
  classWorkspaceMetaSchema,
  createDefaultWorkspaceIndex,
  isValidWorkspaceClassId,
  levelGroupSchema,
  parseWorkspaceIndex,
  workspaceIdSchema,
  workspaceIndexSchema,
} from "../schemas/workspaceSchema";

const ISO_NOW = "2026-12-03T18:00:00.000Z";
const ISO_OFFSET = "2026-12-03T18:00:00+00:00";

describe("workspaceSchema", () => {
  it("validates ClassWorkspaceMeta, LevelGroup, and WorkspaceIndex with valid inputs", () => {
    const validIndex = {
      version: 2 as const,
      activeClassId: DEFAULT_CLASS_ID,
      classes: [
        {
          id: DEFAULT_CLASS_ID,
          name: "JHS 1A",
          level: "JHS" as const,
          academicYear: "2025/2026",
          term: "First Term" as const,
          examType: "TERMLY" as const,
          studentCount: 42,
          isDemo: false,
          createdAt: ISO_NOW,
          updatedAt: ISO_NOW,
        },
        {
          id: "cls-jhs1b",
          name: "JHS 1B",
          level: "JHS" as const,
          academicYear: "2025/2026",
          term: "First Term" as const,
          examType: "MOCK" as const,
          isDemo: true,
          createdAt: ISO_OFFSET,
          updatedAt: ISO_OFFSET,
        },
      ],
      levelGroups: [
        {
          id: "grp-jhs1",
          name: "JHS 1",
          level: "JHS" as const,
          classIds: [DEFAULT_CLASS_ID, "cls-jhs1b"],
          subjectOverrides: { "R.M.E.": "Religious & Moral Education" },
          createdAt: ISO_NOW,
          updatedAt: ISO_OFFSET,
        },
      ],
      updatedAt: ISO_NOW,
    };

    const parsed = parseWorkspaceIndex(validIndex);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.classes).toHaveLength(2);
      expect(parsed.data.levelGroups[0].subjectOverrides).toEqual({
        "R.M.E.": "Religious & Moral Education",
      });
    }
  });

  it("defaults levelGroups to [] when omitted in WorkspaceIndex", () => {
    const parsed = workspaceIndexSchema.parse({
      version: 2,
      activeClassId: DEFAULT_CLASS_ID,
      classes: [
        {
          id: DEFAULT_CLASS_ID,
          name: "Basic 4",
          level: "PRIMARY",
          academicYear: "2025/2026",
          term: "Second Term",
          createdAt: ISO_NOW,
          updatedAt: ISO_NOW,
        },
      ],
      updatedAt: ISO_NOW,
    });

    expect(parsed.levelGroups).toEqual([]);
  });

  it("strictly rejects unknown or PII fields on workspace schemas", () => {
    expect(
      classWorkspaceMetaSchema.safeParse({
        id: "cls-1",
        name: "Basic 4",
        level: "PRIMARY",
        academicYear: "2025/2026",
        term: "First Term",
        createdAt: ISO_NOW,
        updatedAt: ISO_NOW,
        schoolName: "Accra Academy",
      }).success,
    ).toBe(false);

    expect(
      levelGroupSchema.safeParse({
        id: "grp-1",
        name: "Basic 4",
        level: "PRIMARY",
        classIds: ["cls-1"],
        createdAt: ISO_NOW,
        updatedAt: ISO_NOW,
        phoneNumber: "0240000000",
      }).success,
    ).toBe(false);

    expect(
      parseWorkspaceIndex({
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [
          {
            id: DEFAULT_CLASS_ID,
            name: "Basic 4",
            level: "PRIMARY",
            academicYear: "2025/2026",
            term: "First Term",
            createdAt: ISO_NOW,
            updatedAt: ISO_NOW,
          },
        ],
        levelGroups: [],
        updatedAt: ISO_NOW,
        students: [],
      }).success,
    ).toBe(false);
  });

  it("rejects unsafe class IDs containing colons, slashes, whitespace, or empty values", () => {
    for (const badId of ["", "   ", "cls:1", "a/b", "cls 1", " cls-1 ", "x".repeat(81)]) {
      expect(isValidWorkspaceClassId(badId)).toBe(false);
    }

    expect(isValidWorkspaceClassId("default")).toBe(true);
    expect(isValidWorkspaceClassId("cls_1-A")).toBe(true);
    expect(workspaceIdSchema.safeParse(" cls-1 ").success).toBe(false);
    expect(workspaceIdSchema.safeParse("cls:1").success).toBe(false);

    expect(
      classWorkspaceMetaSchema.safeParse({
        id: "cls:1",
        name: "JHS 1A",
        level: "JHS",
        academicYear: "2025/2026",
        term: "First Term",
        createdAt: ISO_NOW,
        updatedAt: ISO_NOW,
      }).success,
    ).toBe(false);
  });

  it("rejects cross-field inconsistencies in WorkspaceIndex and LevelGroup", () => {
    const baseClass = {
      id: DEFAULT_CLASS_ID,
      name: "Basic 5A",
      level: "PRIMARY" as const,
      academicYear: "2025/2026",
      term: "First Term" as const,
      createdAt: ISO_NOW,
      updatedAt: ISO_NOW,
    };
    const jhsClass = {
      id: "cls-jhs1",
      name: "JHS 1A",
      level: "JHS" as const,
      academicYear: "2025/2026",
      term: "First Term" as const,
      createdAt: ISO_NOW,
      updatedAt: ISO_NOW,
    };

    // activeClassId missing from classes
    expect(
      parseWorkspaceIndex({
        version: 2,
        activeClassId: "missing-class",
        classes: [baseClass],
        levelGroups: [],
        updatedAt: ISO_NOW,
      }).success,
    ).toBe(false);

    // Duplicate classes[].id
    expect(
      parseWorkspaceIndex({
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [baseClass, { ...baseClass, name: "Duplicate" }],
        levelGroups: [],
        updatedAt: ISO_NOW,
      }).success,
    ).toBe(false);

    // Duplicate levelGroups[].id
    expect(
      parseWorkspaceIndex({
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [baseClass],
        levelGroups: [
          {
            id: "grp-1",
            name: "Group 1",
            level: "PRIMARY",
            classIds: [DEFAULT_CLASS_ID],
            createdAt: ISO_NOW,
            updatedAt: ISO_NOW,
          },
          {
            id: "grp-1",
            name: "Group 2",
            level: "PRIMARY",
            classIds: [DEFAULT_CLASS_ID],
            createdAt: ISO_NOW,
            updatedAt: ISO_NOW,
          },
        ],
        updatedAt: ISO_NOW,
      }).success,
    ).toBe(false);

    // Duplicate classId inside a LevelGroup
    expect(
      levelGroupSchema.safeParse({
        id: "grp-dup",
        name: "Primary 5",
        level: "PRIMARY",
        classIds: ["cls-a", "cls-a"],
        createdAt: ISO_NOW,
        updatedAt: ISO_NOW,
      }).success,
    ).toBe(false);

    // Dangling classId in LevelGroup
    expect(
      parseWorkspaceIndex({
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [baseClass],
        levelGroups: [
          {
            id: "grp-1",
            name: "Basic 5",
            level: "PRIMARY",
            classIds: [DEFAULT_CLASS_ID, "nonexistent"],
            createdAt: ISO_NOW,
            updatedAt: ISO_NOW,
          },
        ],
        updatedAt: ISO_NOW,
      }).success,
    ).toBe(false);

    // Mixed schoolLevel (PRIMARY + JHS) inside a LevelGroup
    expect(
      parseWorkspaceIndex({
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [baseClass, jhsClass],
        levelGroups: [
          {
            id: "grp-mixed",
            name: "Mixed Group",
            level: "PRIMARY",
            classIds: [DEFAULT_CLASS_ID, "cls-jhs1"],
            createdAt: ISO_NOW,
            updatedAt: ISO_NOW,
          },
        ],
        updatedAt: ISO_NOW,
      }).success,
    ).toBe(false);

    // Same class assigned to multiple LevelGroups is rejected, while disjoint groups pass
    const baseClassB = {
      id: "cls-5b",
      name: "Basic 5B",
      level: "PRIMARY" as const,
      academicYear: "2025/2026",
      term: "First Term" as const,
      createdAt: ISO_NOW,
      updatedAt: ISO_NOW,
    };
    expect(
      parseWorkspaceIndex({
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [baseClass, baseClassB],
        levelGroups: [
          {
            id: "grp-1",
            name: "Primary 5",
            level: "PRIMARY",
            classIds: [DEFAULT_CLASS_ID],
            createdAt: ISO_NOW,
            updatedAt: ISO_NOW,
          },
          {
            id: "grp-2",
            name: "Primary 5 Alt",
            level: "PRIMARY",
            classIds: [DEFAULT_CLASS_ID, "cls-5b"],
            createdAt: ISO_NOW,
            updatedAt: ISO_NOW,
          },
        ],
        updatedAt: ISO_NOW,
      }).success,
    ).toBe(false);

    expect(
      parseWorkspaceIndex({
        version: 2,
        activeClassId: DEFAULT_CLASS_ID,
        classes: [baseClass, baseClassB, jhsClass],
        levelGroups: [
          {
            id: "grp-p5",
            name: "Primary 5",
            level: "PRIMARY",
            classIds: [DEFAULT_CLASS_ID, "cls-5b"],
            createdAt: ISO_NOW,
            updatedAt: ISO_NOW,
          },
          {
            id: "grp-jhs1",
            name: "JHS 1",
            level: "JHS",
            classIds: ["cls-jhs1"],
            createdAt: ISO_NOW,
            updatedAt: ISO_NOW,
          },
        ],
        updatedAt: ISO_NOW,
      }).success,
    ).toBe(true);
  });

  it("createDefaultWorkspaceIndex builds valid default and settings-seeded indexes", () => {
    const emptyDefault = createDefaultWorkspaceIndex(undefined, undefined, ISO_NOW);
    expect(workspaceIndexSchema.safeParse(emptyDefault).success).toBe(true);
    expect(emptyDefault).toEqual({
      version: 2,
      activeClassId: DEFAULT_CLASS_ID,
      classes: [
        {
          id: DEFAULT_CLASS_ID,
          name: "Default Class",
          level: "PRIMARY",
          academicYear: "2025/2026",
          term: "First Term",
          examType: "TERMLY",
          createdAt: ISO_NOW,
          updatedAt: ISO_NOW,
        },
      ],
      levelGroups: [],
      updatedAt: ISO_NOW,
    });

    const seeded = createDefaultWorkspaceIndex(
      {
        className: "  JHS 2 Gold ",
        level: "JHS",
        academicYear: "2026/2027",
        term: "Second Term",
        examType: "MOCK",
      },
      38,
      ISO_NOW,
    );
    expect(workspaceIndexSchema.safeParse(seeded).success).toBe(true);
    expect(seeded.classes[0]).toMatchObject({
      id: DEFAULT_CLASS_ID,
      name: "JHS 2 Gold",
      level: "JHS",
      academicYear: "2026/2027",
      term: "Second Term",
      examType: "MOCK",
      studentCount: 38,
    });
  });
});
