import { recordBackup } from "../../utils/dataProtection";
import { downloadBlob } from "../../utils/fileDownload";
import {
  decryptBackupFile,
  encryptAppSealedBackup,
  encryptBackupFile,
  isEncryptedFile,
  requiresPassword,
} from "../../utils/fileEncryption";
import {
  createBackupPayload,
  createWorkspaceBackupPayload,
  isWorkspaceBackupPayload,
  validateBackup,
  validateWorkspaceBackup,
  type ValidatedWorkspaceBackup,
  type WorkspaceBackupClassData,
  type WorkspaceBackupSnapshots,
} from "../../utils/backupValidation";
import type { WorkspaceIndex } from "../../types";
import { isDemoStudent } from "../../utils/reportAnalytics";

export type ValidatedBackupData = ReturnType<typeof validateBackup>;
export type { ValidatedWorkspaceBackup };

export type ParsedBackupFileResult =
  | { requiresPassword: true; hint: string }
  | { requiresPassword: false; validated: ValidatedBackupData };

export type ParsedAnyBackupFileResult =
  | { requiresPassword: true; hint: string }
  | { requiresPassword: false; kind: "class"; validated: ValidatedBackupData }
  | { requiresPassword: false; kind: "workspace"; validated: ValidatedWorkspaceBackup };

async function unwrapIncomingBackupJson(
  rawText: string,
  password?: string,
): Promise<{ requiresPassword: true; hint: string } | { requiresPassword: false; rawBackup: unknown }> {
  const content = rawText.replace(/^\uFEFF/, "").trim();
  const data = JSON.parse(content);

  let rawBackup: unknown = data;
  if (password !== undefined) {
    rawBackup = await decryptBackupFile(data, password);
  } else if (isEncryptedFile(data)) {
    if (requiresPassword(data)) {
      return { requiresPassword: true, hint: data.hint || "" };
    }
    rawBackup = await decryptBackupFile(data);
  }

  return { requiresPassword: false, rawBackup };
}

/**
 * Strips UTF-8 BOM, parses JSON, unwraps unencrypted or app-sealed `.repota` envelopes,
 * and validates a single-class backup payload (rejects `repota-workspace-v2` envelopes).
 */
export async function parseIncomingBackupContent(
  rawText: string,
  password?: string,
): Promise<ParsedBackupFileResult> {
  const unwrapped = await unwrapIncomingBackupJson(rawText, password);
  if (unwrapped.requiresPassword) {
    return unwrapped;
  }
  return { requiresPassword: false, validated: validateBackup(unwrapped.rawBackup) };
}

/**
 * Strips UTF-8 BOM, parses JSON, unwraps `.repota` envelopes, and validates either a
 * single-class v1 backup (`kind: "class"`) or a full-workspace v2 backup (`kind: "workspace"`).
 */
export async function parseIncomingAnyBackupContent(
  rawText: string,
  password?: string,
): Promise<ParsedAnyBackupFileResult> {
  const unwrapped = await unwrapIncomingBackupJson(rawText, password);
  if (unwrapped.requiresPassword) {
    return unwrapped;
  }
  if (isWorkspaceBackupPayload(unwrapped.rawBackup)) {
    return {
      requiresPassword: false,
      kind: "workspace",
      validated: validateWorkspaceBackup(unwrapped.rawBackup),
    };
  }
  return {
    requiresPassword: false,
    kind: "class",
    validated: validateBackup(unwrapped.rawBackup),
  };
}

/**
 * Builds, encrypts (app-sealed or password-locked), and serializes a `.repota` backup Blob
 * alongside telemetry counts derived without exposing PII.
 */
export async function buildEncryptedBackupArtifact({
  parsedStudents,
  parsedSettings,
  usePassword,
  password,
  passwordHint,
  sourceClassId,
}: {
  parsedStudents: unknown[];
  parsedSettings: Record<string, unknown>;
  usePassword: boolean;
  password: string;
  passwordHint: string;
  sourceClassId?: string;
}): Promise<{
  blob: Blob;
  fileName: string;
  schoolName: string;
  className: string;
  demoCount: number;
  realCount: number;
}> {
  const backup = createBackupPayload(parsedStudents, parsedSettings, sourceClassId);
  const finalData =
    usePassword && password
      ? await encryptBackupFile(backup, password, passwordHint || undefined)
      : await encryptAppSealedBackup(backup);

  const serialized = JSON.stringify(finalData);
  const blob = new Blob([serialized], {
    type: "application/octet-stream",
  });

  const schoolName = (parsedSettings.schoolName as string) || "School";
  const className = (parsedSettings.className as string) || "Class";
  const date = new Date().toISOString().split("T")[0];
  const fileName = `${schoolName}_${className}_${date}.repota`.replace(/\s+/g, "_");

  const demoCount = parsedStudents.filter(
    (item) => Boolean(item && typeof item === "object" && isDemoStudent(item as { id: string })),
  ).length;
  const realCount = parsedStudents.length - demoCount;

  return {
    blob,
    fileName,
    schoolName,
    className,
    demoCount,
    realCount,
  };
}

/**
 * Builds, encrypts (app-sealed or password-locked), and serializes a full-workspace
 * `repota-workspace-v2` `.repota` Blob alongside zero-PII telemetry counts.
 */
export async function buildEncryptedWorkspaceBackupArtifact({
  workspaceIndex,
  classes,
  includeStudentPhotos,
  snapshots,
  usePassword,
  password,
  passwordHint,
}: {
  workspaceIndex: WorkspaceIndex;
  classes: Record<string, WorkspaceBackupClassData>;
  includeStudentPhotos: boolean;
  snapshots?: WorkspaceBackupSnapshots;
  usePassword: boolean;
  password: string;
  passwordHint: string;
}): Promise<{
  blob: Blob;
  fileName: string;
  schoolName: string;
  className: string;
  shareTitle: string;
  totalStudents: number;
  classCount: number;
  levelGroupsCount: number;
  demoCount: number;
  realCount: number;
}> {
  const payload = createWorkspaceBackupPayload({
    workspaceIndex,
    classes,
    includeStudentPhotos,
    snapshots,
  });

  const finalData =
    usePassword && password
      ? await encryptBackupFile(payload, password, passwordHint || undefined)
      : await encryptAppSealedBackup(payload);

  const serialized = JSON.stringify(finalData);
  const blob = new Blob([serialized], {
    type: "application/octet-stream",
  });

  const activeEntry = classes[workspaceIndex.activeClassId] ?? Object.values(classes)[0];
  const schoolName = ((activeEntry?.settings?.schoolName as string) || "").trim() || "School";
  const classCount = workspaceIndex.classes.length;
  const date = new Date().toISOString().split("T")[0];
  const fileName = `${schoolName}_Workspace_${classCount}Classes_${date}.repota`.replace(/\s+/g, "_");

  let totalStudents = 0;
  let demoCount = 0;
  for (const meta of workspaceIndex.classes) {
    const students = classes[meta.id]?.students ?? [];
    totalStudents += students.length;
    for (const item of students) {
      if (item && typeof item === "object" && isDemoStudent(item as { id: string })) {
        demoCount += 1;
      }
    }
  }

  return {
    blob,
    fileName,
    schoolName,
    className: `${classCount} Classes`,
    shareTitle: `${schoolName} Workspace Backup (${classCount} ${classCount === 1 ? "Class" : "Classes"})`,
    totalStudents,
    classCount,
    levelGroupsCount: workspaceIndex.levelGroups.length,
    demoCount,
    realCount: totalStudents - demoCount,
  };
}

/**
 * Delivers an encrypted `.repota` backup via OS Web Share Sheet when supported, falling back
 * to direct download on unsupported hosts or non-abort share errors, then stamps `recordBackup()`.
 */
export async function deliverEncryptedBackupBlob({
  blob,
  fileName,
  schoolName,
  className,
  shareTitle,
}: {
  blob: Blob;
  fileName: string;
  schoolName: string;
  className: string;
  shareTitle?: string;
}): Promise<"shared" | "downloaded" | "canceled"> {
  let sharedViaOs = false;
  const shareFile =
    typeof File !== "undefined" ? new File([blob], fileName, { type: "application/octet-stream" }) : null;
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  if (shareFile && nav && typeof nav.share === "function" && nav.canShare?.({ files: [shareFile] })) {
    try {
      await nav.share({
        files: [shareFile],
        title: shareTitle ?? `${schoolName} (${className}) Class Backup`,
      });
      sharedViaOs = true;
    } catch (shareError) {
      if (shareError instanceof Error && shareError.name === "AbortError") {
        return "canceled";
      }
      // Fall back to direct download if OS share fails or user activation expired after crypto
      downloadBlob(blob, fileName);
    }
  } else {
    downloadBlob(blob, fileName);
  }

  recordBackup();
  return sharedViaOs ? "shared" : "downloaded";
}
