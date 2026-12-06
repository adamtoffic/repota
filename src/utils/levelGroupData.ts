import { DEFAULT_FACTORY_SETTINGS } from "../constants/defaultSettings";
import {
  parseHydratedSettingsValue,
  parseHydratedStudentsValue,
  resolveClassSettingsStorageKey,
  resolveClassStudentsStorageKey,
} from "../context/school/schoolStorageHelpers";
import type {
  ClassWorkspaceMeta,
  LevelGroup,
  SchoolSettings,
  StudentRecord,
  WorkspaceIndex,
} from "../types";
import * as idbStorageApi from "./idbStorage";
import type { ClassReadOnlyLoadResult } from "./idbStorage";
import type { CombineStreamInput } from "./levelRanking";
import { stripDerivedStudentFields } from "./studentSanitizer";

export function findLevelGroupForClass(
  workspaceIndex: WorkspaceIndex | undefined,
  classId: string | undefined,
): LevelGroup | null {
  if (!workspaceIndex || !classId) return null;
  return workspaceIndex.levelGroups.find((group) => group.classIds.includes(classId)) ?? null;
}

export function formatLevelGroupStreamShortLabel(
  groupName: string,
  classNames: string[],
): string {
  if (classNames.length === 0) return "";
  const normalizedGroup = groupName.trim().toLowerCase();
  const suffixes = classNames.map((name) => {
    const trimmed = name.trim();
    if (normalizedGroup && trimmed.toLowerCase().startsWith(normalizedGroup)) {
      const rest = trimmed.slice(normalizedGroup.length).replace(/^[\s\-–—:]+/, "").trim();
      if (rest.length > 0 && rest.length <= 12) {
        return rest;
      }
    }
    return trimmed;
  });
  return suffixes.join(", ");
}

/**
 * Loads member streams for a `LevelGroup` in `classIds` order.
 * Uses live in-memory state for `activeClassId` and `loadClassesDataReadOnly` for sibling
 * classes so `media-blobs` photos and crests are never hydrated during combined analytics or ranking.
 */
export async function loadWorkspaceStreamsReadOnly(params: {
  classIds: string[];
  activeClassId: string;
  activeStudents: StudentRecord[];
  activeSettings: SchoolSettings;
  classesMeta: ClassWorkspaceMeta[];
}): Promise<{ streams: CombineStreamInput[]; failedClassNames: string[] }> {
  const { classIds, activeClassId, activeStudents, activeSettings, classesMeta } = params;
  const uniqueIds = Array.from(new Set(classIds));
  const metaById = new Map(classesMeta.map((cls) => [cls.id, cls]));
  const siblingIds = uniqueIds.filter((id) => id !== activeClassId);

  const readOnlyResultsById = new Map<
    string,
    ClassReadOnlyLoadResult<StudentRecord[], SchoolSettings>
  >();

  if (siblingIds.length > 0) {
    let loadedResults: Array<ClassReadOnlyLoadResult<StudentRecord[], SchoolSettings>>;
    if (
      Object.prototype.hasOwnProperty.call(idbStorageApi, "loadClassesDataReadOnly") &&
      typeof idbStorageApi.loadClassesDataReadOnly === "function"
    ) {
      loadedResults = await idbStorageApi.loadClassesDataReadOnly<StudentRecord[], SchoolSettings>(
        siblingIds,
      );
    } else {
      // Fallback for partial unit-test mocks that omit `loadClassesDataReadOnly`
      loadedResults = await Promise.all(
        siblingIds.map(async (classId) => ({
          classId,
          students: await idbStorageApi.loadFromStorageResult<StudentRecord[]>(
            resolveClassStudentsStorageKey(classId),
          ),
          settings: await idbStorageApi.loadFromStorageResult<SchoolSettings>(
            resolveClassSettingsStorageKey(classId),
          ),
        })),
      );
    }

    for (const item of loadedResults) {
      readOnlyResultsById.set(item.classId, item);
    }
  }

  const streams: CombineStreamInput[] = [];
  const failedClassNames: string[] = [];

  for (const classId of uniqueIds) {
    const meta = metaById.get(classId);
    const fallbackName = meta?.name || classId;

    if (classId === activeClassId) {
      streams.push({
        streamId: classId,
        streamName: activeSettings.className?.trim() || fallbackName,
        students: activeStudents.map(stripDerivedStudentFields),
        settings: activeSettings,
        source: "workspace",
        included: true,
      });
      continue;
    }

    const res = readOnlyResultsById.get(classId);
    if (!res || res.students.status === "error" || res.settings.status === "error") {
      failedClassNames.push(fallbackName);
      continue;
    }

    const parsedStudents =
      res.students.status === "found"
        ? parseHydratedStudentsValue(res.students.value, true)
        : [];
    const parsedSettings =
      res.settings.status === "found"
        ? parseHydratedSettingsValue(res.settings.value, `level group (${fallbackName})`)
        : {
            ...DEFAULT_FACTORY_SETTINGS,
            className: fallbackName,
            ...(meta
              ? {
                  level: meta.level,
                  academicYear: meta.academicYear,
                  term: meta.term,
                  examType: meta.examType ?? "TERMLY",
                }
              : {}),
          };

    if (!parsedStudents || !parsedSettings) {
      failedClassNames.push(fallbackName);
      continue;
    }

    streams.push({
      streamId: classId,
      streamName: parsedSettings.className?.trim() || fallbackName,
      students: parsedStudents,
      settings: parsedSettings,
      source: "workspace",
      included: true,
    });
  }

  return { streams, failedClassNames };
}
