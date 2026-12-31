/**
 * Internal drag-and-drop payload helpers so files from the Disk Folder Tree
 * and constructs from the Scratchpad can be dragged straight into Verify,
 * Make Contig, or other workspace dropzones without touching the OS file picker.
 */

import type { Construct } from "@pstash/bio-core";
import { getActiveDiskVaultAdapter, sanitizeVaultEntryName } from "./disk-vault";

export const PSTASH_DISK_FILE_MIME = "application/x-pstash-disk-file" as const;
export const PSTASH_CONSTRUCT_MIME = "application/x-pstash-construct" as const;

export interface DiskFileDragPayload {
  relPath: string;
  name: string;
}

export interface ConstructDragPayload {
  constructId: string;
  name: string;
}

export function setDiskFileDragData(
  dt: DataTransfer,
  relPath: string,
  name: string,
): void {
  const payload: DiskFileDragPayload = { relPath, name };
  dt.setData(PSTASH_DISK_FILE_MIME, JSON.stringify(payload));
  dt.setData("text/plain", relPath);
  dt.effectAllowed = "copy";
}

export function setConstructDragData(
  dt: DataTransfer,
  constructId: string,
  name: string,
): void {
  const payload: ConstructDragPayload = { constructId, name };
  dt.setData(PSTASH_CONSTRUCT_MIME, JSON.stringify(payload));
  dt.setData("text/plain", name);
  dt.effectAllowed = "copy";
}

export function hasInternalSequenceDrag(dt: DataTransfer | null): boolean {
  if (!dt) return false;
  const types = Array.from(dt.types ?? []);
  return (
    types.includes(PSTASH_DISK_FILE_MIME) ||
    types.includes(PSTASH_CONSTRUCT_MIME) ||
    types.includes("Files")
  );
}

export function hasConstructDrag(dt: DataTransfer | null): boolean {
  if (!dt) return false;
  return Array.from(dt.types ?? []).includes(PSTASH_CONSTRUCT_MIME);
}

export function extractDroppedConstructId(dt: DataTransfer | null): string | null {
  if (!dt) return null;
  const raw = dt.getData(PSTASH_CONSTRUCT_MIME);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ConstructDragPayload>;
    return typeof parsed.constructId === "string" && parsed.constructId.length > 0
      ? parsed.constructId
      : null;
  } catch {
    return null;
  }
}

/**
 * Resolves a drop event's DataTransfer into standard `File[]`, supporting:
 * 1. Disk Folder Tree file drags (`PSTASH_DISK_FILE_MIME` -> reads raw bytes via active DiskVaultAdapter)
 * 2. Scratchpad construct card drags (`PSTASH_CONSTRUCT_MIME` -> wraps construct sequence as FASTA File)
 * 3. Native OS file explorer drops (`dt.files`)
 */
export async function extractDroppedSequenceFiles(
  dt: DataTransfer,
  constructs: readonly Construct[],
): Promise<File[]> {
  const diskRaw = dt.getData(PSTASH_DISK_FILE_MIME);
  if (diskRaw) {
    try {
      const parsed = JSON.parse(diskRaw) as Partial<DiskFileDragPayload>;
      if (parsed.relPath) {
        const adapter = getActiveDiskVaultAdapter();
        if (!adapter) {
          throw new Error("Project folder is not connected.");
        }
        const bytes = await adapter.readFile(parsed.relPath);
        const fileName =
          parsed.name || parsed.relPath.split("/").pop() || "sequence.fasta";
        // Copy into a standalone ArrayBuffer-backed Uint8Array so File constructor accepts it cleanly
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return [new File([copy], fileName)];
      }
    } catch (err) {
      throw err instanceof Error
        ? err
        : new Error("Failed to read file from connected project folder.");
    }
  }

  const constructRaw = dt.getData(PSTASH_CONSTRUCT_MIME);
  if (constructRaw) {
    try {
      const parsed = JSON.parse(constructRaw) as Partial<ConstructDragPayload>;
      if (parsed.constructId) {
        const match = constructs.find((c) => c.id === parsed.constructId);
        if (!match) {
          throw new Error("Dropped construct is no longer in the Scratchpad.");
        }
        const safeName = sanitizeVaultEntryName(match.name) || "construct";
        const fasta = `>${match.name}\n${match.sequence}\n`;
        return [
          new File([fasta], `${safeName}.fasta`, { type: "text/plain" }),
        ];
      }
    } catch (err) {
      throw err instanceof Error
        ? err
        : new Error("Failed to read dropped construct from Scratchpad.");
    }
  }

  return Array.from(dt.files ?? []);
}
