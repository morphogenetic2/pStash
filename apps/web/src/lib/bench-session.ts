/**
 * Open, human-readable JSON Project Bench format (`.pstash-bench.json`).
 *
 * Groups all plasmids, proteins, and scratch sequences for a project so you can
 * clear your Scratchpad between projects and restore an entire working set in 1 click:
 * - Files belonging to a connected Disk Folder Vault are stored by relative path
 *   (`diskPaths`), so reopening always loads the latest copy from disk.
 * - Temporary / unfiled constructs (proteins, quick fragments, unfiled Gibson builds)
 *   are stored inline (`inlineConstructs`).
 */

import type { Construct } from "@pstash/bio-core";

export const BENCH_SCHEMA_VERSION = "pstash.bench.v1" as const;
export const BENCH_FILE_EXT = ".pstash-bench.json" as const;
const SAVED_BENCHES_STORAGE_KEY = "pstash.saved_benches.v1";

export interface BenchActiveTarget {
  kind: "disk" | "inline";
  /** Relative disk path (when kind === "disk") or construct name (when kind === "inline") */
  ref: string;
}

export interface SavedBenchSession {
  schema: typeof BENCH_SCHEMA_VERSION;
  id: string;
  name: string;
  savedAt: string;
  /** Relative paths of disk-backed files in the connected project folder */
  diskPaths: string[];
  /** Self-contained copies of unfiled/temporary constructs */
  inlineConstructs: Construct[];
  /** Which tab was active when the bench was saved */
  activeTarget?: BenchActiveTarget | null;
}

export function isBenchFileName(filename: string): boolean {
  return filename.toLowerCase().endsWith(BENCH_FILE_EXT);
}

/**
 * Builds a clean, serializable `SavedBenchSession` from the current Scratchpad constructs.
 */
export function buildBenchSession(
  name: string,
  constructs: readonly Construct[],
  activeConstructId: string | null,
  diskSourcesByConstructId: Readonly<
    Record<string, { path: string; format: string; recordIndex: number; recordName: string }>
  >,
  existingId?: string,
): SavedBenchSession {
  const cleanName = name.trim() || "Untitled Bench";
  const diskPaths: string[] = [];
  const seenDisk = new Set<string>();
  const inlineConstructs: Construct[] = [];
  let activeTarget: BenchActiveTarget | null = null;

  for (const c of constructs) {
    const src = diskSourcesByConstructId[c.id];
    if (src?.path) {
      if (!seenDisk.has(src.path)) {
        seenDisk.add(src.path);
        diskPaths.push(src.path);
      }
      if (c.id === activeConstructId) {
        activeTarget = { kind: "disk", ref: src.path };
      }
    } else {
      inlineConstructs.push(JSON.parse(JSON.stringify(c)) as Construct);
      if (c.id === activeConstructId) {
        activeTarget = { kind: "inline", ref: c.name };
      }
    }
  }

  return {
    schema: BENCH_SCHEMA_VERSION,
    id: existingId ?? `bench-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    savedAt: new Date().toISOString(),
    diskPaths,
    inlineConstructs,
    activeTarget,
  };
}

export function serializeBenchSession(session: SavedBenchSession): string {
  return `${JSON.stringify(session, null, 2)}\n`;
}

/**
 * Parses and validates a `.pstash-bench.json` text payload.
 */
export function parseBenchSession(rawText: string): SavedBenchSession | null {
  try {
    const parsed = JSON.parse(rawText) as Partial<SavedBenchSession> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.schema !== BENCH_SCHEMA_VERSION) return null;
    if (typeof parsed.name !== "string" || !parsed.name.trim()) return null;
    const diskPaths = Array.isArray(parsed.diskPaths)
      ? parsed.diskPaths.filter((p): p is string => typeof p === "string" && p.trim().length > 0)
      : [];
    const inlineConstructs = Array.isArray(parsed.inlineConstructs)
      ? (parsed.inlineConstructs.filter(
          (c): c is Construct =>
            Boolean(c) && typeof c === "object" && typeof (c as Construct).sequence === "string",
        ) as Construct[])
      : [];
    const activeTarget =
      parsed.activeTarget &&
      (parsed.activeTarget.kind === "disk" || parsed.activeTarget.kind === "inline") &&
      typeof parsed.activeTarget.ref === "string"
        ? parsed.activeTarget
        : null;

    return {
      schema: BENCH_SCHEMA_VERSION,
      id:
        typeof parsed.id === "string" && parsed.id.trim()
          ? parsed.id
          : `bench-${Date.now()}`,
      name: parsed.name.trim(),
      savedAt:
        typeof parsed.savedAt === "string" ? parsed.savedAt : new Date().toISOString(),
      diskPaths,
      inlineConstructs,
      activeTarget,
    };
  } catch {
    return null;
  }
}

export function loadSavedBenchesFromStorage(): SavedBenchSession[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SAVED_BENCHES_STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const out: SavedBenchSession[] = [];
    for (const item of arr) {
      const valid = parseBenchSession(JSON.stringify(item));
      if (valid) out.push(valid);
    }
    return out;
  } catch {
    return [];
  }
}

export function persistSavedBenchesToStorage(benches: readonly SavedBenchSession[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SAVED_BENCHES_STORAGE_KEY, JSON.stringify(benches));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
