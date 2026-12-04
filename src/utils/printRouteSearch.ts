import { DEFAULT_CLASS_ID } from "../schemas/workspaceSchema";

/**
 * Builds search parameters for `/print` links, pinning `?classId=` whenever multiple
 * classes exist or a non-default class is active while keeping default single-class links clean.
 */
export function getPrintRouteSearch(
  activeClassId?: string,
  classCount = 1,
  studentId?: string,
): { id?: string; classId?: string } {
  const includeClassId =
    Boolean(activeClassId) && (classCount > 1 || activeClassId !== DEFAULT_CLASS_ID);

  return {
    ...(studentId ? { id: studentId } : {}),
    ...(includeClassId ? { classId: activeClassId } : {}),
  };
}
