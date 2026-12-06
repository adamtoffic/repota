export interface ZipEntryInput {
  filename: string;
  content: string | Uint8Array;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

const textEncoder = new TextEncoder();

/**
 * Computes standard IEEE 802.3 CRC-32 (`0xEDB88320`) over raw file bytes.
 */
export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Strips directory traversal segments and OS-unsafe characters so archive entries
 * extract safely on Windows, macOS, Android, and iOS Files without path-injection risk.
 */
export function sanitizeZipFilename(name: string): string {
  const leaf = name.split(/[\\/]/).pop() ?? "";
  const noTraversal = leaf.replace(/\.\.+/g, ".");
  // eslint-disable-next-line no-control-regex
  const cleaned = noTraversal.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  const collapsed = cleaned.replace(/\s+/g, "_").replace(/_+/g, "_");
  const stripped = collapsed.replace(/^[._]+|[._]+$/g, "");
  if (!stripped) return "file.csv";

  const dotIdx = stripped.lastIndexOf(".");
  if (dotIdx > 0 && dotIdx < stripped.length - 1) {
    const stem = stripped.slice(0, dotIdx).replace(/^[._]+|[._]+$/g, "") || "file";
    const ext = stripped.slice(dotIdx).replace(/[^a-zA-Z0-9.]/g, "");
    return ext.length > 1 ? `${stem}${ext}` : stem;
  }

  return stripped;
}

function deduplicateFilename(sanitized: string, usedLower: Set<string>): string {
  if (!usedLower.has(sanitized.toLowerCase())) {
    usedLower.add(sanitized.toLowerCase());
    return sanitized;
  }

  const dotIdx = sanitized.lastIndexOf(".");
  const hasExt = dotIdx > 0 && dotIdx < sanitized.length - 1;
  const stem = hasExt ? sanitized.slice(0, dotIdx) : sanitized;
  const ext = hasExt ? sanitized.slice(dotIdx) : "";

  let suffix = 2;
  let candidate = `${stem}_${suffix}${ext}`;
  while (usedLower.has(candidate.toLowerCase())) {
    suffix++;
    candidate = `${stem}_${suffix}${ext}`;
  }
  usedLower.add(candidate.toLowerCase());
  return candidate;
}

function toDosTimeDate(modifiedAt: Date): { dosTime: number; dosDate: number } {
  const year = Math.min(2107, Math.max(1980, modifiedAt.getFullYear()));
  const month = modifiedAt.getMonth() + 1;
  const day = modifiedAt.getDate();
  const hours = modifiedAt.getHours();
  const minutes = modifiedAt.getMinutes();
  const seconds = Math.floor(modifiedAt.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Builds an uncompressed STORE-mode (`method = 0`) ZIP archive in pure TypeScript with UTF-8
 * filenames (`0x0800`), avoiding external compression dependencies while staying readable across
 * all desktop and mobile archive extractors.
 */
export function buildZipArchive(
  entries: ZipEntryInput[],
  modifiedAt: Date = new Date(),
): Uint8Array {
  const { dosTime, dosDate } = toDosTimeDate(modifiedAt);
  const usedNames = new Set<string>();

  const prepared = entries.map((entry) => {
    const filename = deduplicateFilename(sanitizeZipFilename(entry.filename), usedNames);
    const nameBytes = textEncoder.encode(filename);
    const dataBytes =
      typeof entry.content === "string" ? textEncoder.encode(entry.content) : entry.content;
    const crc32 = computeCrc32(dataBytes);
    return { nameBytes, dataBytes, crc32 };
  });

  let localSectionSize = 0;
  let centralDirSize = 0;
  for (const item of prepared) {
    localSectionSize += 30 + item.nameBytes.length + item.dataBytes.length;
    centralDirSize += 46 + item.nameBytes.length;
  }

  const totalSize = localSectionSize + centralDirSize + 22;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  const localOffsets: number[] = [];
  let offset = 0;

  for (const item of prepared) {
    localOffsets.push(offset);
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 0x0800, true);
    view.setUint16(offset + 8, 0, true);
    view.setUint16(offset + 10, dosTime, true);
    view.setUint16(offset + 12, dosDate, true);
    view.setUint32(offset + 14, item.crc32, true);
    view.setUint32(offset + 18, item.dataBytes.length, true);
    view.setUint32(offset + 22, item.dataBytes.length, true);
    view.setUint16(offset + 26, item.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true);
    offset += 30;

    output.set(item.nameBytes, offset);
    offset += item.nameBytes.length;
    output.set(item.dataBytes, offset);
    offset += item.dataBytes.length;
  }

  const centralDirOffset = offset;
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 20, true);
    view.setUint16(offset + 8, 0x0800, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, dosTime, true);
    view.setUint16(offset + 14, dosDate, true);
    view.setUint32(offset + 16, item.crc32, true);
    view.setUint32(offset + 20, item.dataBytes.length, true);
    view.setUint32(offset + 24, item.dataBytes.length, true);
    view.setUint16(offset + 28, item.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true);
    view.setUint16(offset + 32, 0, true);
    view.setUint16(offset + 34, 0, true);
    view.setUint16(offset + 36, 0, true);
    view.setUint32(offset + 38, 0, true);
    view.setUint32(offset + 42, localOffsets[i], true);
    offset += 46;

    output.set(item.nameBytes, offset);
    offset += item.nameBytes.length;
  }

  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, centralDirSize, true);
  view.setUint32(offset + 16, centralDirOffset, true);
  view.setUint16(offset + 20, 0, true);

  return output;
}

/**
 * Wraps `buildZipArchive` output in a `Blob` (`application/zip`) ready for `downloadBlob`.
 */
export function buildZipBlob(entries: ZipEntryInput[], modifiedAt?: Date): Blob {
  const archive = buildZipArchive(entries, modifiedAt);
  const copy = new Uint8Array(archive.byteLength);
  copy.set(archive);
  return new Blob([copy], { type: "application/zip" });
}
