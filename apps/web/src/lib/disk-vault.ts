/**
 * Unified Disk Folder Vault adapter supporting BOTH:
 * - Browser File System Access API (`showDirectoryPicker`) in Chrome / Edge
 * - Native Tauri desktop vault commands (`vault_read_dir`, `vault_read_file`, `vault_write_file`)
 *
 * Provides SnapGene-style local project folder browsing (with nested subfolders),
 * lazy file reading, explicit disk writes (no silent overwrites), and IndexedDB
 * handle caching for 1-click reconnect across browser reloads.
 */

import type { TauriInvokeFn } from "../components/common/platform";

export interface DiskVaultEntry {
  /** Normalized forward-slash relative path from vault root (e.g. "Vectors/pET28a.dna") */
  relPath: string;
  name: string;
  kind: "directory" | "file";
  /** True when the file extension is a supported DNA/RNA/protein/pStash construct format */
  isConstructFile?: boolean;
  /** True when the file is a saved Project Bench (`.pstash-bench.json`) */
  isBenchFile?: boolean;
  /** True when the file is a Sanger/Nanopore sequencing trace/reads file (`.ab1`, `.fastq`, etc.) */
  isTraceFile?: boolean;
  /** File extension without leading dot (lowercase), e.g. "dna", "gb", "pstash.json" */
  ext?: string;
  children?: DiskVaultEntry[];
}

export type DiskSaveFormat = "pstash" | "dna" | "gb" | "ape" | "fasta";

export interface DiskVaultAdapter {
  readonly mode: "browser" | "tauri";
  readonly rootName: string;
  /** Full OS path for Tauri, or folder display name for Browser */
  readonly rootPath: string;
  scanTree: () => Promise<DiskVaultEntry[]>;
  readFile: (relPath: string) => Promise<Uint8Array>;
  writeFile: (relPath: string, payload: string | Uint8Array) => Promise<void>;
  mkdir: (relDirPath: string) => Promise<void>;
  deleteEntry: (relPath: string, recursive?: boolean) => Promise<void>;
  renameEntry: (
    oldRelPath: string,
    newRelPath: string,
    kind: "file" | "directory",
  ) => Promise<void>;
}

const SKIP_DIR_NAMES = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "target",
  "__pycache__",
  ".DS_Store",
  ".Trash",
  "$RECYCLE.BIN",
]);

const MAX_SCAN_ENTRIES = 10_000;

export const TRACE_DISK_VAULT_EXTENSIONS = [
  ".ab1",
  ".abi",
  ".fsa",
  ".scf",
  ".ztr",
  ".fastq.gz",
  ".fq.gz",
  ".fastq",
  ".fq",
] as const;

export const SUPPORTED_DISK_VAULT_EXTENSIONS = [
  ".pstash-bench.json",
  ".pstash.json",
  ".dna",
  ".rna",
  ".prot",
  ".gb",
  ".gbk",
  ".gbff",
  ".ape",
  ".fasta",
  ".fa",
  ".fna",
  ".fas",
  ".faa",
  ".embl",
  ".emb",
  ".gff3",
  ".gff",
  ".xdna",
  ".json",
  ...TRACE_DISK_VAULT_EXTENSIONS,
] as const;

export function isTraceDiskVaultFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  return TRACE_DISK_VAULT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function getVaultFileExtension(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pstash-bench.json")) return "pstash-bench.json";
  if (lower.endsWith(".pstash.json")) return "pstash.json";
  if (lower.endsWith(".fastq.gz")) return "fastq.gz";
  if (lower.endsWith(".fq.gz")) return "fq.gz";
  const dot = lower.lastIndexOf(".");
  return dot >= 0 ? lower.slice(dot + 1) : "";
}

export function isSupportedDiskVaultFile(filename: string): boolean {
  if (!filename || filename.startsWith(".")) return false;
  const lower = filename.toLowerCase();
  return SUPPORTED_DISK_VAULT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function normalizeVaultRelPath(raw: string): string {
  return raw
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "");
}

export function sanitizeVaultEntryName(raw: string): string {
  return raw
    .trim()
    .replace(/[/\\:*?"<>|]+/g, "_")
    .replace(/^\.+/, "")
    .trim();
}

const SAVE_FORMAT_EXT: Record<DiskSaveFormat, string> = {
  pstash: ".pstash.json",
  dna: ".dna",
  gb: ".gb",
  ape: ".ape",
  fasta: ".fa",
};

/**
 * Builds a clean relative vault path for saving a construct into a target folder.
 */
export function buildDiskSavePath(
  folderRelPath: string,
  rawBaseName: string,
  format: DiskSaveFormat,
): string {
  const ext = SAVE_FORMAT_EXT[format];
  let cleanName = sanitizeVaultEntryName(rawBaseName) || "Untitled_Construct";
  const lower = cleanName.toLowerCase();
  // Strip any matching trailing extension to avoid double suffixes like .dna.dna
  const stripCandidates = [
    ".pstash.json",
    ".dna",
    ".rna",
    ".prot",
    ".gbk",
    ".gbff",
    ".gb",
    ".ape",
    ".fasta",
    ".fa",
  ];
  for (const cand of stripCandidates) {
    if (lower.endsWith(cand) && cleanName.length > cand.length) {
      cleanName = cleanName.slice(0, -cand.length);
      break;
    }
  }
  const fileName = `${cleanName}${ext}`;
  const normDir = normalizeVaultRelPath(folderRelPath);
  return normDir ? `${normDir}/${fileName}` : fileName;
}

/**
 * Computes a collision-free duplicate path beside `relPath` (preserving `.pstash.json` or `.dna`).
 */
export function computeDuplicateRelPath(
  relPath: string,
  existingRelPaths: ReadonlySet<string>,
): string {
  const norm = normalizeVaultRelPath(relPath);
  const slashIdx = norm.lastIndexOf("/");
  const dir = slashIdx >= 0 ? norm.slice(0, slashIdx) : "";
  const fileName = slashIdx >= 0 ? norm.slice(slashIdx + 1) : norm;

  const lower = fileName.toLowerCase();
  let stem = fileName;
  let ext = "";
  if (lower.endsWith(".pstash.json")) {
    stem = fileName.slice(0, -".pstash.json".length);
    ext = ".pstash.json";
  } else {
    const dot = fileName.lastIndexOf(".");
    if (dot > 0) {
      stem = fileName.slice(0, dot);
      ext = fileName.slice(dot);
    }
  }

  const lowerExisting = new Set(Array.from(existingRelPaths, (p) => p.toLowerCase()));
  for (let n = 1; n <= 999; n++) {
    const suffix = n === 1 ? "_copy" : `_copy_${n}`;
    const candidate = dir ? `${dir}/${stem}${suffix}${ext}` : `${stem}${suffix}${ext}`;
    if (!lowerExisting.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return dir ? `${dir}/${stem}_copy_${Date.now()}${ext}` : `${stem}_copy_${Date.now()}${ext}`;
}

/**
 * Remaps a construct's stored `relPath` when a file or parent directory is renamed.
 */
export function remapRelPathAfterRename(
  path: string,
  oldRelPath: string,
  newRelPath: string,
  kind: "file" | "directory",
): string {
  const normPath = normalizeVaultRelPath(path);
  const normOld = normalizeVaultRelPath(oldRelPath);
  const normNew = normalizeVaultRelPath(newRelPath);
  if (normPath === normOld) return normNew;
  if (kind === "directory" && normPath.startsWith(`${normOld}/`)) {
    return `${normNew}/${normPath.slice(normOld.length + 1)}`;
  }
  return path;
}

/**
 * Returns every folder relative path in a tree (sorted cleanly for folder dropdown pickers).
 */
export function collectFolderRelPaths(entries: readonly DiskVaultEntry[]): string[] {
  const out: string[] = [];
  const walk = (nodes: readonly DiskVaultEntry[]) => {
    for (const node of nodes) {
      if (node.kind === "directory") {
        out.push(node.relPath);
        if (node.children) walk(node.children);
      }
    }
  };
  walk(entries);
  return out;
}

/**
 * Collects all file relative paths inside a tree.
 */
export function collectFileRelPaths(entries: readonly DiskVaultEntry[]): Set<string> {
  const out = new Set<string>();
  const walk = (nodes: readonly DiskVaultEntry[]) => {
    for (const node of nodes) {
      if (node.kind === "file") {
        out.add(node.relPath);
      } else if (node.children) {
        walk(node.children);
      }
    }
  };
  walk(entries);
  return out;
}

/**
 * Infers the VaultDiskSource format string from a filename so saving back to disk
 * preserves the file's native format (.dna stays .dna, .gb stays .gb, etc.).
 */
export function inferDiskVaultFormat(
  filename: string,
): "pstash" | "snapgene" | "genbank" | "ape" | "fasta" | "embl" | "gff3" {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pstash.json") || lower.endsWith(".json")) return "pstash";
  if (lower.endsWith(".dna") || lower.endsWith(".rna") || lower.endsWith(".prot")) {
    return "snapgene";
  }
  if (lower.endsWith(".ape")) return "ape";
  if (lower.endsWith(".gb") || lower.endsWith(".gbk") || lower.endsWith(".gbff")) {
    return "genbank";
  }
  if (lower.endsWith(".embl") || lower.endsWith(".emb")) return "embl";
  if (lower.endsWith(".gff") || lower.endsWith(".gff3")) return "gff3";
  return "fasta";
}

/**
 * Sorts a tree of DiskVaultEntry items recursively: directories first (alphabetical),
 * then construct files (alphabetical).
 */
export function sortDiskVaultTree(entries: DiskVaultEntry[]): DiskVaultEntry[] {
  const sorted = [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  });
  return sorted.map((entry) =>
    entry.kind === "directory" && entry.children
      ? { ...entry, children: sortDiskVaultTree(entry.children) }
      : entry,
  );
}

/**
 * Counts supported construct files recursively inside a folder tree.
 */
export function countConstructFilesInTree(entries: readonly DiskVaultEntry[]): number {
  let count = 0;
  for (const e of entries) {
    if (e.kind === "file" && e.isConstructFile) {
      count += 1;
    } else if (e.kind === "directory" && e.children) {
      count += countConstructFilesInTree(e.children);
    }
  }
  return count;
}

/**
 * Filters a DiskVaultEntry tree by a case-insensitive substring query,
 * keeping parent directories that match or contain any matching descendant.
 */
export function filterDiskVaultTree(
  entries: readonly DiskVaultEntry[],
  rawQuery: string,
): DiskVaultEntry[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [...entries];

  const out: DiskVaultEntry[] = [];
  for (const entry of entries) {
    const nameMatch = entry.name.toLowerCase().includes(q);
    if (entry.kind === "file") {
      if (nameMatch || entry.relPath.toLowerCase().includes(q)) {
        out.push(entry);
      }
    } else {
      const filteredChildren = filterDiskVaultTree(entry.children ?? [], q);
      if (nameMatch || filteredChildren.length > 0) {
        out.push({
          ...entry,
          children: nameMatch && filteredChildren.length === 0 ? entry.children : filteredChildren,
        });
      }
    }
  }
  return out;
}

/**
 * Builds a nested DiskVaultEntry tree from a flat list of relative paths
 * (used by the Tauri backend and unit tests).
 */
export function buildVaultTreeFromFlatEntries(
  flatEntries: ReadonlyArray<{ relPath: string; isDir: boolean }>,
): DiskVaultEntry[] {
  const rootChildren: DiskVaultEntry[] = [];
  const dirMap = new Map<string, DiskVaultEntry>();

  const ensureDir = (dirRelPath: string): DiskVaultEntry => {
    const norm = normalizeVaultRelPath(dirRelPath);
    const existing = dirMap.get(norm);
    if (existing) return existing;

    const parts = norm.split("/");
    const name = parts[parts.length - 1];
    const node: DiskVaultEntry = {
      relPath: norm,
      name,
      kind: "directory",
      children: [],
    };
    dirMap.set(norm, node);

    if (parts.length === 1) {
      rootChildren.push(node);
    } else {
      const parent = ensureDir(parts.slice(0, -1).join("/"));
      parent.children!.push(node);
    }
    return node;
  };

  for (const item of flatEntries) {
    const norm = normalizeVaultRelPath(item.relPath);
    if (!norm) continue;
    const parts = norm.split("/");
    if (parts.some((p) => !p || p.startsWith(".") || SKIP_DIR_NAMES.has(p))) {
      continue;
    }

    if (item.isDir) {
      ensureDir(norm);
      continue;
    }

    const name = parts[parts.length - 1];
    if (!isSupportedDiskVaultFile(name)) continue;

    const ext = getVaultFileExtension(name);
    const isBench = ext === "pstash-bench.json";
    const isTrace = isTraceDiskVaultFile(name);
    const fileNode: DiskVaultEntry = {
      relPath: norm,
      name,
      kind: "file",
      isConstructFile: !isBench && !isTrace,
      isBenchFile: isBench,
      isTraceFile: isTrace,
      ext,
    };

    if (parts.length === 1) {
      rootChildren.push(fileNode);
    } else {
      const parent = ensureDir(parts.slice(0, -1).join("/"));
      parent.children!.push(fileNode);
    }
  }

  return sortDiskVaultTree(rootChildren);
}

// ---------------------------------------------------------------------------
// Browser File System Access API Types & IndexedDB Handle Persistence
// ---------------------------------------------------------------------------

export interface BrowserDirectoryHandleLike {
  readonly kind: "directory";
  readonly name: string;
  values: () => AsyncIterable<BrowserDirectoryHandleLike | BrowserFileHandleLike>;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean },
  ) => Promise<BrowserDirectoryHandleLike>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean },
  ) => Promise<BrowserFileHandleLike>;
  removeEntry: (name: string, options?: { recursive?: boolean }) => Promise<void>;
  queryPermission?: (desc?: { mode?: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (desc?: { mode?: "read" | "readwrite" }) => Promise<PermissionState>;
}

interface BrowserFileHandleLike {
  readonly kind: "file";
  readonly name: string;
  getFile: () => Promise<File>;
  move?: (destDir: BrowserDirectoryHandleLike, newName: string) => Promise<void>;
  createWritable: () => Promise<{
    write: (data: string | Blob | ArrayBuffer | ArrayBufferView) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

type ShowDirectoryPickerFn = (options?: {
  id?: string;
  mode?: "read" | "readwrite";
}) => Promise<BrowserDirectoryHandleLike>;

export function supportsBrowserDirectoryPicker(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
      "function"
  );
}

const IDB_NAME = "pstash.disk_vault.v1";
const IDB_STORE = "handles";
const IDB_KEY = "lastRoot";

function openHandleDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLastBrowserVaultHandle(
  handle: BrowserDirectoryHandleLike | null,
): Promise<void> {
  const db = await openHandleDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      if (handle) {
        store.put(handle, IDB_KEY);
      } else {
        store.delete(IDB_KEY);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}

export async function loadLastBrowserVaultHandle(): Promise<BrowserDirectoryHandleLike | null> {
  const db = await openHandleDb();
  if (!db) return null;
  const result = await new Promise<BrowserDirectoryHandleLike | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () =>
        resolve((req.result as BrowserDirectoryHandleLike | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  db.close();
  return result;
}

export async function ensureBrowserHandlePermission(
  handle: BrowserDirectoryHandleLike,
  mode: "read" | "readwrite" = "readwrite",
): Promise<boolean> {
  try {
    if (typeof handle.queryPermission === "function") {
      const current = await handle.queryPermission({ mode });
      if (current === "granted") return true;
    }
    if (typeof handle.requestPermission === "function") {
      const next = await handle.requestPermission({ mode });
      return next === "granted";
    }
    return true;
  } catch {
    return false;
  }
}

export async function pickBrowserDirectoryHandle(): Promise<BrowserDirectoryHandleLike | null> {
  if (!supportsBrowserDirectoryPicker()) return null;
  const picker = (
    window as unknown as { showDirectoryPicker: ShowDirectoryPickerFn }
  ).showDirectoryPicker;
  try {
    return await picker({ id: "pstash-vault", mode: "readwrite" });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return null;
    }
    throw err;
  }
}

async function resolveNestedDirHandle(
  root: BrowserDirectoryHandleLike,
  relDirPath: string,
  create: boolean,
): Promise<BrowserDirectoryHandleLike> {
  const norm = normalizeVaultRelPath(relDirPath);
  if (!norm) return root;
  const parts = norm.split("/").filter(Boolean);
  let dir = root;
  for (const part of parts) {
    dir = await dir.getDirectoryHandle(part, { create });
  }
  return dir;
}

async function resolveNestedFileHandle(
  root: BrowserDirectoryHandleLike,
  relPath: string,
  create: boolean,
): Promise<BrowserFileHandleLike> {
  const norm = normalizeVaultRelPath(relPath);
  const parts = norm.split("/").filter(Boolean);
  if (parts.length === 0) {
    throw new Error("Invalid empty file path");
  }
  const dir = await resolveNestedDirHandle(root, parts.slice(0, -1).join("/"), create);
  return dir.getFileHandle(parts[parts.length - 1], { create });
}

async function copyDirectoryRecursive(
  src: BrowserDirectoryHandleLike,
  dest: BrowserDirectoryHandleLike,
): Promise<void> {
  for await (const entry of src.values()) {
    if (entry.kind === "directory") {
      const subDest = await dest.getDirectoryHandle(entry.name, { create: true });
      await copyDirectoryRecursive(entry, subDest);
    } else {
      const file = await entry.getFile();
      const buf = new Uint8Array(await file.arrayBuffer());
      const destFh = await dest.getFileHandle(entry.name, { create: true });
      const writable = await destFh.createWritable();
      try {
        await writable.write(buf);
      } finally {
        await writable.close();
      }
    }
  }
}

export function createBrowserDiskVaultAdapter(
  rootHandle: BrowserDirectoryHandleLike,
): DiskVaultAdapter {
  const scanDir = async (
    dir: BrowserDirectoryHandleLike,
    prefix: string,
    counter: { count: number },
  ): Promise<DiskVaultEntry[]> => {
    const entries: DiskVaultEntry[] = [];
    for await (const handle of dir.values()) {
      if (counter.count >= MAX_SCAN_ENTRIES) break;
      const name = handle.name;
      if (!name || name.startsWith(".") || SKIP_DIR_NAMES.has(name)) continue;
      const relPath = prefix ? `${prefix}/${name}` : name;

      if (handle.kind === "directory") {
        counter.count += 1;
        const children = await scanDir(handle, relPath, counter);
        entries.push({
          relPath,
          name,
          kind: "directory",
          children,
        });
      } else if (handle.kind === "file" && isSupportedDiskVaultFile(name)) {
        counter.count += 1;
        const ext = getVaultFileExtension(name);
        const isBench = ext === "pstash-bench.json";
        const isTrace = isTraceDiskVaultFile(name);
        entries.push({
          relPath,
          name,
          kind: "file",
          isConstructFile: !isBench && !isTrace,
          isBenchFile: isBench,
          isTraceFile: isTrace,
          ext,
        });
      }
    }
    return sortDiskVaultTree(entries);
  };

  return {
    mode: "browser",
    rootName: rootHandle.name,
    rootPath: rootHandle.name,
    scanTree: () => scanDir(rootHandle, "", { count: 0 }),
    readFile: async (relPath: string) => {
      const fh = await resolveNestedFileHandle(rootHandle, relPath, false);
      const file = await fh.getFile();
      const buf = await file.arrayBuffer();
      return new Uint8Array(buf);
    },
    writeFile: async (relPath: string, payload: string | Uint8Array) => {
      const fh = await resolveNestedFileHandle(rootHandle, relPath, true);
      const writable = await fh.createWritable();
      try {
        if (typeof payload === "string") {
          await writable.write(payload);
        } else {
          // Copy into a plain ArrayBuffer-backed Uint8Array for strict DOM Writable compatibility
          const copy = new Uint8Array(payload.byteLength);
          copy.set(payload);
          await writable.write(copy);
        }
      } finally {
        await writable.close();
      }
    },
    mkdir: async (relDirPath: string) => {
      await resolveNestedDirHandle(rootHandle, relDirPath, true);
    },
    deleteEntry: async (relPath: string, recursive = false) => {
      const norm = normalizeVaultRelPath(relPath);
      const parts = norm.split("/").filter(Boolean);
      if (parts.length === 0) {
        throw new Error("Cannot delete vault root");
      }
      const parentDir = await resolveNestedDirHandle(
        rootHandle,
        parts.slice(0, -1).join("/"),
        false,
      );
      await parentDir.removeEntry(parts[parts.length - 1], { recursive });
    },
    renameEntry: async (
      oldRelPath: string,
      newRelPath: string,
      kind: "file" | "directory",
    ) => {
      const normOld = normalizeVaultRelPath(oldRelPath);
      const normNew = normalizeVaultRelPath(newRelPath);
      if (!normOld || !normNew || normOld === normNew) return;

      const oldParts = normOld.split("/").filter(Boolean);
      const newParts = normNew.split("/").filter(Boolean);
      const oldName = oldParts[oldParts.length - 1];
      const newName = newParts[newParts.length - 1];
      const oldParent = await resolveNestedDirHandle(
        rootHandle,
        oldParts.slice(0, -1).join("/"),
        false,
      );
      const newParent = await resolveNestedDirHandle(
        rootHandle,
        newParts.slice(0, -1).join("/"),
        true,
      );

      if (kind === "file") {
        const oldFh = await oldParent.getFileHandle(oldName, { create: false });
        if (typeof oldFh.move === "function") {
          try {
            await oldFh.move(newParent, newName);
            return;
          } catch {
            // Fall through to copy + delete
          }
        }
        const file = await oldFh.getFile();
        const buf = new Uint8Array(await file.arrayBuffer());
        const newFh = await newParent.getFileHandle(newName, { create: true });
        const writable = await newFh.createWritable();
        try {
          await writable.write(buf);
        } finally {
          await writable.close();
        }
        await oldParent.removeEntry(oldName);
      } else {
        if (normNew.startsWith(`${normOld}/`)) {
          throw new Error("Cannot move a folder inside itself");
        }
        const srcDir = await oldParent.getDirectoryHandle(oldName, { create: false });
        const destDir = await newParent.getDirectoryHandle(newName, { create: true });
        await copyDirectoryRecursive(srcDir, destDir);
        await oldParent.removeEntry(oldName, { recursive: true });
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Tauri Desktop Adapter (delegating to apps/desktop/src-tauri/src/fs_vault.rs)
// ---------------------------------------------------------------------------

function bytesToBase64Local(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytesLocal(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function createTauriDiskVaultAdapter(
  rootPath: string,
  invoke: TauriInvokeFn,
): DiskVaultAdapter {
  const cleanRoot = rootPath.replace(/[/\\]+$/, "");
  const rootName = cleanRoot.split(/[/\\]/).pop() || cleanRoot;

  const toAbsolute = (relPath: string): string => {
    const norm = normalizeVaultRelPath(relPath);
    if (!norm) return cleanRoot;
    if (/^[a-zA-Z]:[/\\]/.test(relPath) || relPath.startsWith("/")) {
      return relPath;
    }
    return `${cleanRoot}/${norm}`;
  };

  return {
    mode: "tauri",
    rootName,
    rootPath: cleanRoot,
    scanTree: async () => {
      const entries = await invoke<
        Array<{ relativePath?: string; relative_path?: string; path?: string; isDir?: boolean; is_dir?: boolean }>
      >("vault_read_dir", { rootPath: cleanRoot, recursive: true });
      const flat = (entries ?? []).map((e) => {
        const rel =
          e.relativePath ??
          e.relative_path ??
          (e.path ? e.path.slice(cleanRoot.length).replace(/^[/\\]+/, "") : "");
        return {
          relPath: rel,
          isDir: Boolean(e.isDir ?? e.is_dir),
        };
      });
      return buildVaultTreeFromFlatEntries(flat);
    },
    readFile: async (relPath: string) => {
      const res = await invoke<{ bytesBase64?: string; bytes_base64?: string; text?: string }>(
        "vault_read_file",
        { path: toAbsolute(relPath) },
      );
      const b64 = res.bytesBase64 ?? res.bytes_base64;
      if (b64) return base64ToBytesLocal(b64);
      if (typeof res.text === "string") {
        return new TextEncoder().encode(res.text);
      }
      return new Uint8Array();
    },
    writeFile: async (relPath: string, payload: string | Uint8Array) => {
      const absPath = toAbsolute(relPath);
      if (typeof payload === "string") {
        await invoke("vault_write_file", { path: absPath, text: payload });
      } else {
        await invoke("vault_write_file", {
          path: absPath,
          bytesBase64: bytesToBase64Local(payload),
        });
      }
    },
    mkdir: async (relDirPath: string) => {
      // Create a temporary placeholder or invoke vault_mkdir if exposed
      const cleanRel = normalizeVaultRelPath(relDirPath);
      if (!cleanRel) return;
      try {
        await invoke("vault_mkdir", { path: toAbsolute(cleanRel) });
      } catch {
        // Fallback: create folder implicitly by writing & removing a tiny marker
        const marker = toAbsolute(`${cleanRel}/.pstash_dir_init`);
        await invoke("vault_write_file", { path: marker, text: "" });
        await invoke("vault_delete_file", { path: marker });
      }
    },
    deleteEntry: async (relPath: string) => {
      await invoke("vault_delete_file", { path: toAbsolute(relPath) });
    },
    renameEntry: async (oldRelPath: string, newRelPath: string, kind: "file" | "directory") => {
      if (kind === "directory") {
        throw new Error("Renaming folders in Tauri desktop requires vault_rename support.");
      }
      const res = await invoke<{ bytesBase64?: string; bytes_base64?: string; text?: string }>(
        "vault_read_file",
        { path: toAbsolute(oldRelPath) },
      );
      const b64 = res.bytesBase64 ?? res.bytes_base64;
      if (b64) {
        await invoke("vault_write_file", { path: toAbsolute(newRelPath), bytesBase64: b64 });
      } else {
        await invoke("vault_write_file", { path: toAbsolute(newRelPath), text: res.text ?? "" });
      }
      await invoke("vault_delete_file", { path: toAbsolute(oldRelPath) });
    },
  };
}

// ---------------------------------------------------------------------------
// Active Session Singleton (keeps non-serializable handles out of Zustand JSON)
// ---------------------------------------------------------------------------

let activeDiskVaultAdapter: DiskVaultAdapter | null = null;

export function getActiveDiskVaultAdapter(): DiskVaultAdapter | null {
  return activeDiskVaultAdapter;
}

export function setActiveDiskVaultAdapter(adapter: DiskVaultAdapter | null): void {
  activeDiskVaultAdapter = adapter;
}
