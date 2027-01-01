import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  type Construct,
  type VerificationStatus,
  cleanPastedDna,
  searchWorkspace,
} from "@pstash/bio-core";
import {
  ArrowRightLeft,
  Check,
  ChevronDown,
  Copy,
  Download,
  Eraser,
  FileUp,
  FolderOpen,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  type ConstructExportFormat,
  type VaultExplorerProps,
  formatBpLength,
  resolveVerificationStatus,
} from "./types";
import { getRailTheme } from "./themeClasses";
import { DiskFolderTree } from "./DiskFolderTree";
import {
  type BrowserDirectoryHandleLike,
  collectFolderRelPaths,
  loadLastBrowserVaultHandle,
  sanitizeVaultEntryName,
  supportsBrowserDirectoryPicker,
} from "../../lib/disk-vault";
import {
  BENCH_FILE_EXT,
  type SavedBenchSession,
  isBenchFileName,
  parseBenchSession,
  serializeBenchSession,
} from "../../lib/bench-session";
import {
  hasConstructDrag,
  setConstructDragData,
} from "../../lib/internal-dnd";
import { useWorkbenchStore } from "../../store/workbench-store";
import {
  ConfirmModal,
  ContextMenu,
  type ContextMenuItem,
  VerificationStatusIcon,
} from "../common";

export const SUPPORTED_IMPORT_EXTENSIONS = [
  ".dna",
  ".rna",
  ".prot",
  ".gb",
  ".gbk",
  ".gp",
  ".ape",
  ".fa",
  ".fasta",
  ".fna",
  ".fas",
  ".faa",
  ".embl",
  ".emb",
  ".gff",
  ".gff3",
  ".xdna",
  ".geneious",
  ".ma4",
  ".sbol",
  ".pstash-bench.json",
  ".pstash.json",
  ".json",
  ".ab1",
  ".abi",
  ".fsa",
  ".scf",
  ".ztr",
  ".fastq",
  ".fq",
  ".fastq.gz",
  ".fq.gz",
  ".zip",
] as const;

const FILE_INPUT_ACCEPT = [
  ...SUPPORTED_IMPORT_EXTENSIONS,
  ".gbff",
].join(",");

const EXPORT_FORMAT_OPTIONS: ReadonlyArray<{
  format: ConstructExportFormat;
  ext: string;
  label: string;
}> = [
  { format: "dna", ext: ".dna", label: "SnapGene Binary" },
  { format: "gb", ext: ".gb", label: "GenBank" },
  { format: "ape", ext: ".ape", label: "ApE Plasmid" },
  { format: "fasta", ext: ".fa", label: "FASTA" },
  { format: "embl", ext: ".embl", label: "EMBL" },
  { format: "gff3", ext: ".gff3", label: "GFF3" },
  { format: "pstash", ext: ".pstash.json", label: "pStash JSON" },
  { format: "svg", ext: ".svg", label: "Publication SVG" },
];

function TopologyIcon({
  topology,
  isDark,
  isActive,
}: {
  topology: Construct["topology"];
  isDark: boolean;
  isActive: boolean;
}) {
  const colorClass = isActive
    ? isDark
      ? "text-indigo-300"
      : "text-indigo-700"
    : topology === "circular"
      ? isDark
        ? "text-cyan-400/90"
        : "text-cyan-700"
      : isDark
        ? "text-amber-400/90"
        : "text-amber-700";

  if (topology === "circular") {
    return (
      <svg
        viewBox="0 0 16 16"
        className={`h-4 w-4 shrink-0 ${colorClass}`}
        fill="none"
        aria-hidden="true"
      >
        <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" opacity="0.35" />
        <path
          d="M8 2.5A5.5 5.5 0 0 1 13.5 8"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M11.6 12.1A5.5 5.5 0 0 1 3.1 10.6"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.75"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 16 16"
      className={`h-4 w-4 shrink-0 ${colorClass}`}
      fill="none"
      aria-hidden="true"
    >
      <line x1="2" y1="6.5" x2="14" y2="6.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <line x1="2" y1="9.5" x2="14" y2="9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
      <line x1="5" y1="4.5" x2="5" y2="11.5" stroke="currentColor" strokeWidth="1.2" opacity="0.4" />
      <line x1="11" y1="4.5" x2="11" y2="11.5" stroke="currentColor" strokeWidth="1.2" opacity="0.4" />
    </svg>
  );
}

function extractResistanceChips(construct: Construct): string[] {
  const seen = new Set<string>();
  const chips: string[] = [];

  const invRes = construct.metadata.inventory?.resistance ?? [];
  for (const r of invRes) {
    const clean = r.trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      chips.push(clean);
    }
  }

  if (chips.length === 0) {
    for (const f of construct.features) {
      if (f.type === "resistance") {
        const label = (f.label || f.name).trim();
        if (label && !seen.has(label.toLowerCase())) {
          seen.add(label.toLowerCase());
          chips.push(label);
        }
      }
    }
  }

  return chips.slice(0, 3);
}

interface DnaHitSummary {
  count: number;
  firstStart: number;
  firstEnd: number;
  wrapsOrigin?: boolean;
}

export const VaultExplorer: React.FC<VaultExplorerProps> = ({
  constructs,
  activeConstructId,
  theme,
  onSelectConstruct,
  onSelectConstructRange,
  onImportFiles,
  onCreateConstruct,
  onDeleteConstruct,
  onRenameConstruct,
  onDuplicateConstruct,
  onToggleTopology,
  onExportConstruct,
  onOpenMigrationWizard,
  vaultFolderPath,
  diskSourcesByConstructId,
  onOpenVaultFolder,
  onSaveConstructToDisk,
}) => {
  const t = getRailTheme(theme);
  const diskVaultMode = useWorkbenchStore((s) => s.diskVaultMode);
  const diskVaultName = useWorkbenchStore((s) => s.diskVaultName);
  const diskVaultTree = useWorkbenchStore((s) => s.diskVaultTree);
  const diskUnsavedIds = useWorkbenchStore((s) => s.diskUnsavedIds);
  const savedBenches = useWorkbenchStore((s) => s.savedBenches);
  const connectBrowserVaultFolder = useWorkbenchStore(
    (s) => s.connectBrowserVaultFolder,
  );
  const clearScratchpad = useWorkbenchStore((s) => s.clearScratchpad);
  const saveCurrentBench = useWorkbenchStore((s) => s.saveCurrentBench);
  const loadBenchSession = useWorkbenchStore((s) => s.loadBenchSession);
  const deleteSavedBench = useWorkbenchStore((s) => s.deleteSavedBench);
  const addToast = useWorkbenchStore((s) => s.addToast);
  const [vaultViewMode, setVaultViewMode] = useState<"folder" | "scratchpad">(
    diskVaultMode ? "folder" : "scratchpad",
  );
  const [savedHandle, setSavedHandle] =
    useState<BrowserDirectoryHandleLike | null>(null);
  const [benchesOpen, setBenchesOpen] = useState(false);
  const [benchNameDraft, setBenchNameDraft] = useState("");
  const [saveBenchToDisk, setSaveBenchToDisk] = useState(true);
  const [benchFolderRelPath, setBenchFolderRelPath] = useState("");
  const [savingBench, setSavingBench] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [pendingLoadBench, setPendingLoadBench] =
    useState<SavedBenchSession | null>(null);
  const [query, setQuery] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [openExportId, setOpenExportId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | VerificationStatus>("all");
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    construct: Construct;
  } | null>(null);

  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Auto-switch sidebar to Folder tree whenever a disk vault connects (and back when disconnected)
  useEffect(() => {
    if (diskVaultMode) {
      setVaultViewMode("folder");
    } else {
      setVaultViewMode("scratchpad");
    }
  }, [diskVaultMode]);

  // Check IndexedDB for previously opened browser folder handle to offer 1-click Reconnect
  useEffect(() => {
    if (diskVaultMode || !supportsBrowserDirectoryPicker()) return;
    let cancelled = false;
    void loadLastBrowserVaultHandle().then((handle) => {
      if (!cancelled && handle) {
        setSavedHandle(handle);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [diskVaultMode]);

  const canOpenFolder = Boolean(onOpenVaultFolder) || supportsBrowserDirectoryPicker();
  const handleOpenFolderClick = () => {
    if (onOpenVaultFolder) {
      onOpenVaultFolder();
    } else {
      void connectBrowserVaultFolder();
    }
  };

  // Close export popover / delete confirm on outside click or Escape
  useEffect(() => {
    if (!openExportId && !confirmDeleteId) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-vault-popover]")) return;
      setOpenExportId(null);
      setConfirmDeleteId(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenExportId(null);
        setConfirmDeleteId(null);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [openExportId, confirmDeleteId]);

  const enrichedConstructs = useMemo(() => {
    return constructs.map((construct) => ({
      construct,
      status: resolveVerificationStatus(construct),
      resistance: extractResistanceChips(construct),
      tags: construct.metadata.tags ?? [],
    }));
  }, [constructs]);

  // Workspace-wide DNA motif search (>=8 bp) across all constructs in vault, keeping first hit coordinates!
  const dnaHitsByConstruct = useMemo(() => {
    const map = new Map<string, DnaHitSummary>();
    const raw = query.trim();
    if (raw.length < 8) return map;
    const cleaned = cleanPastedDna(raw, true);
    if (cleaned.sequence.length < 8) return map;
    const rawAlpha = raw.replace(/[^a-zA-Z]/g, "");
    if (
      rawAlpha.length > 0 &&
      cleaned.sequence.length / rawAlpha.length < 0.8 &&
      !cleaned.hadFastaHeader
    ) {
      return map;
    }
    const hits = searchWorkspace(constructs, cleaned.sequence, 64);
    for (const h of hits) {
      if (h.kind === "sequence") {
        const existing = map.get(h.constructId);
        if (!existing) {
          map.set(h.constructId, {
            count: 1,
            firstStart: h.start,
            firstEnd: h.end,
            wrapsOrigin: h.wrapsOrigin,
          });
        } else {
          existing.count += 1;
        }
      }
    }
    return map;
  }, [constructs, query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedConstructs.filter(({ construct, status, resistance, tags }) => {
      if (statusFilter !== "all" && status !== statusFilter) return false;
      if (!q) return true;
      if (dnaHitsByConstruct.has(construct.id)) return true;
      if (construct.name.toLowerCase().includes(q)) return true;
      if (construct.description?.toLowerCase().includes(q)) return true;
      if (construct.topology.toLowerCase().includes(q)) return true;
      if (status.includes(q)) return true;
      if (resistance.some((r) => r.toLowerCase().includes(q))) return true;
      if (tags.some((tag) => tag.toLowerCase().includes(q))) return true;
      if (construct.features.some((f) => f.name.toLowerCase().includes(q))) return true;
      return false;
    });
  }, [enrichedConstructs, query, statusFilter, dnaHitsByConstruct]);

  const verifiedCount = useMemo(
    () => enrichedConstructs.filter((c) => c.status === "verified").length,
    [enrichedConstructs],
  );
  const mismatchCount = useMemo(
    () => enrichedConstructs.filter((c) => c.status === "mismatches").length,
    [enrichedConstructs],
  );

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (hasConstructDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    if (e.dataTransfer.types.includes("Files")) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (hasConstructDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (hasConstructDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const diskFolders = useMemo(
    () => collectFolderRelPaths(diskVaultTree),
    [diskVaultTree],
  );

  const unsavedDiskNames = useMemo(() => {
    if (diskUnsavedIds.length === 0) return [];
    const setIds = new Set(diskUnsavedIds);
    return constructs.filter((c) => setIds.has(c.id)).map((c) => c.name);
  }, [constructs, diskUnsavedIds]);

  const requestLoadBench = (bench: SavedBenchSession) => {
    if (diskUnsavedIds.length > 0) {
      setPendingLoadBench(bench);
      return;
    }
    setBenchesOpen(false);
    void loadBenchSession(bench);
  };

  const handleSaveBenchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = benchNameDraft.trim();
    if (!trimmed || constructs.length === 0) return;
    setSavingBench(true);
    try {
      const saved = await saveCurrentBench(trimmed, {
        saveToDiskFolder: Boolean(diskVaultMode && saveBenchToDisk),
        folderRelPath: benchFolderRelPath,
      });
      if (saved) {
        setBenchNameDraft("");
      }
    } finally {
      setSavingBench(false);
    }
  };

  const handleDownloadBenchJson = (bench: SavedBenchSession) => {
    const cleanBase = sanitizeVaultEntryName(bench.name) || "project_bench";
    const filename = cleanBase.toLowerCase().endsWith(BENCH_FILE_EXT)
      ? cleanBase
      : `${cleanBase}${BENCH_FILE_EXT}`;
    const blob = new Blob([serializeBenchSession(bench)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const processIncomingFiles = async (files: FileList) => {
    const list = Array.from(files);
    const benchFile = list.find((f) => isBenchFileName(f.name));
    if (benchFile) {
      try {
        const text = await benchFile.text();
        const parsed = parseBenchSession(text);
        if (parsed) {
          requestLoadBench(parsed);
        } else {
          addToast({
            kind: "error",
            title: `Invalid bench file: ${benchFile.name}`,
            description: "Expected a valid pstash.bench.v1 JSON file.",
          });
        }
      } catch (err) {
        addToast({
          kind: "error",
          title: `Could not read ${benchFile.name}`,
          description: err instanceof Error ? err.message : String(err),
        });
      }
      if (list.length === 1) return;
    }
    onImportFiles(files);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (hasConstructDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      void processIncomingFiles(files);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      void processIncomingFiles(files);
    }
    e.target.value = "";
  };

  const handleSelectCard = (construct: Construct) => {
    const dnaHit = dnaHitsByConstruct.get(construct.id);
    if (dnaHit && onSelectConstructRange) {
      onSelectConstructRange(
        construct.id,
        dnaHit.firstStart,
        dnaHit.firstEnd,
        dnaHit.wrapsOrigin,
      );
    } else {
      onSelectConstruct(construct.id);
    }
  };

  const commitRename = () => {
    if (renamingId && renameDraft.trim() && onRenameConstruct) {
      onRenameConstruct(renamingId, renameDraft.trim());
    }
    setRenamingId(null);
    setRenameDraft("");
  };

  const contextMenuItems: ContextMenuItem[] = contextMenu
    ? [
        ...(onRenameConstruct
          ? [
              {
                id: "rename",
                label: "Rename Construct",
                icon: <Pencil className="w-3.5 h-3.5" />,
                onSelect: () => {
                  setRenamingId(contextMenu.construct.id);
                  setRenameDraft(contextMenu.construct.name);
                },
              },
            ]
          : []),
        ...(onDuplicateConstruct
          ? [
              {
                id: "duplicate",
                label: "Duplicate Construct",
                icon: <Copy className="w-3.5 h-3.5" />,
                onSelect: () => onDuplicateConstruct(contextMenu.construct.id),
              },
            ]
          : []),
        ...(onToggleTopology
          ? [
              {
                id: "topology",
                label:
                  contextMenu.construct.topology === "circular"
                    ? "Convert to Linear"
                    : "Convert to Circular",
                icon: <RefreshCw className="w-3.5 h-3.5" />,
                disabled: contextMenu.construct.moleculeType === "protein",
                onSelect: () => onToggleTopology(contextMenu.construct.id),
              },
            ]
          : []),
        ...(onSaveConstructToDisk &&
        (diskSourcesByConstructId?.[contextMenu.construct.id] || vaultFolderPath)
          ? [
              {
                id: "save-disk",
                label: "Save Back to Vault Disk",
                icon: <Save className="w-3.5 h-3.5" />,
                separatorBefore: true,
                onSelect: () => onSaveConstructToDisk(contextMenu.construct.id),
              },
            ]
          : []),
        {
          id: "export-dna",
          label: "Export SnapGene (.dna)",
          icon: <Download className="w-3.5 h-3.5" />,
          separatorBefore: true,
          onSelect: () => onExportConstruct(contextMenu.construct, "dna"),
        },
        {
          id: "export-gb",
          label: "Export GenBank (.gb)",
          icon: <Download className="w-3.5 h-3.5" />,
          onSelect: () => onExportConstruct(contextMenu.construct, "gb"),
        },
        {
          id: "export-embl",
          label: "Export EMBL (.embl)",
          icon: <Download className="w-3.5 h-3.5" />,
          onSelect: () => onExportConstruct(contextMenu.construct, "embl"),
        },
        {
          id: "export-gff3",
          label: "Export GFF3 (.gff3)",
          icon: <Download className="w-3.5 h-3.5" />,
          onSelect: () => onExportConstruct(contextMenu.construct, "gff3"),
        },
        {
          id: "export-svg",
          label: "Export Vector SVG",
          icon: <Download className="w-3.5 h-3.5" />,
          onSelect: () => onExportConstruct(contextMenu.construct, "svg"),
        },
        {
          id: "delete",
          label: "Delete Construct",
          icon: <Trash2 className="w-3.5 h-3.5" />,
          danger: true,
          separatorBefore: true,
          onSelect: () => onDeleteConstruct(contextMenu.construct.id),
        },
      ]
    : [];

  return (
    <div
      ref={containerRef}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex h-full min-h-0 flex-col"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={FILE_INPUT_ACCEPT}
        onChange={handleFileInputChange}
        className="hidden"
        aria-label="Import sequence files"
      />

      {/* Top Action Controls */}
      <div className={`shrink-0 space-y-2 border-b px-3 py-2.5 ${t.borderSubtle}`}>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCreateConstruct}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${t.buttonPrimary}`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${t.buttonSecondary}`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import File</span>
          </button>
          {canOpenFolder && (
            <button
              type="button"
              onClick={handleOpenFolderClick}
              title={
                diskVaultName
                  ? `Connected folder: ${diskVaultName} (click to switch)`
                  : vaultFolderPath
                    ? `Vault folder: ${vaultFolderPath}`
                    : "Open Plasmid Folder from Disk..."
              }
              aria-label="Open Plasmid Folder from Disk"
              className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                diskVaultMode
                  ? t.isDark
                    ? "bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/30"
                    : "bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100"
                  : t.buttonSecondary
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* 1-Click Reconnect banner for previously opened local browser folder */}
        {!diskVaultMode && savedHandle && (
          <div
            className={`flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-[11px] ${
              t.isDark
                ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-200"
                : "border-emerald-300 bg-emerald-50 text-emerald-900"
            }`}
          >
            <span className="truncate font-medium" title={`Reconnect folder "${savedHandle.name}"`}>
              Folder: {savedHandle.name}
            </span>
            <button
              type="button"
              onClick={() => void connectBrowserVaultFolder(savedHandle)}
              className="shrink-0 rounded px-2 py-0.5 text-[10.5px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
            >
              Reconnect
            </button>
          </div>
        )}

        {/* Switch between Disk Folder Project Tree and Browser Scratchpad */}
        {diskVaultMode && (
          <div
            className={`grid grid-cols-2 gap-1 rounded-lg p-0.5 text-[11px] font-medium ${t.segmentedTrack}`}
          >
            <button
              type="button"
              onClick={() => setVaultViewMode("folder")}
              onDragEnter={(e) => {
                if (hasConstructDrag(e.dataTransfer)) {
                  setVaultViewMode("folder");
                }
              }}
              onDragOver={(e) => {
                if (hasConstructDrag(e.dataTransfer)) {
                  e.preventDefault();
                }
              }}
              className={`rounded-md px-2 py-1 flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                vaultViewMode === "folder" ? t.segmentedActive : t.segmentedInactive
              }`}
            >
              <FolderOpen className="w-3 h-3 shrink-0" />
              <span className="truncate">Folder</span>
            </button>
            <button
              type="button"
              onClick={() => setVaultViewMode("scratchpad")}
              className={`rounded-md px-2 py-1 flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                vaultViewMode === "scratchpad"
                  ? t.segmentedActive
                  : t.segmentedInactive
              }`}
            >
              <span>Scratchpad</span>
              <span className="font-mono text-[10px] opacity-75">
                ({constructs.length})
              </span>
            </button>
          </div>
        )}

        {vaultFolderPath && !diskVaultMode && (
          <div
            className={`flex items-center justify-between gap-1.5 rounded-md border px-2 py-1 text-[10.5px] font-mono ${
              t.isDark
                ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                : "border-emerald-300 bg-emerald-50 text-emerald-800"
            }`}
            title={vaultFolderPath}
          >
            <span className="truncate">Disk Vault: {vaultFolderPath.split(/[/\\]/).pop() || vaultFolderPath}</span>
            {activeConstructId &&
              onSaveConstructToDisk &&
              (diskSourcesByConstructId?.[activeConstructId] || vaultFolderPath) && (
                <button
                  type="button"
                  onClick={() => onSaveConstructToDisk(activeConstructId)}
                  className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-sans font-medium bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                >
                  Save Disk
                </button>
              )}
          </div>
        )}

        {vaultViewMode === "scratchpad" && (
          <>
        {/* Project Bench Switcher & Clear Scratchpad Row */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setBenchesOpen((v) => !v)}
            aria-expanded={benchesOpen}
            title="Save or reopen a named Project Bench (.pstash-bench.json)"
            className={`inline-flex flex-1 items-center justify-between gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              benchesOpen
                ? t.isDark
                  ? "border-amber-400/40 bg-amber-500/15 text-amber-200"
                  : "border-amber-300 bg-amber-50 text-amber-900"
                : t.isDark
                  ? "border-white/[0.10] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            }`}
          >
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
              <Layers
                className={`h-3.5 w-3.5 shrink-0 ${
                  t.isDark ? "text-amber-300" : "text-amber-600"
                }`}
              />
              <span className="truncate">Benches</span>
              {savedBenches.length > 0 && (
                <span className="font-mono text-[10px] opacity-75">
                  ({savedBenches.length})
                </span>
              )}
            </span>
            <ChevronDown
              className={`h-3 w-3 shrink-0 transition-transform ${
                benchesOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          <button
            type="button"
            disabled={constructs.length === 0}
            onClick={() => setConfirmClearOpen(true)}
            title="Close all open tabs in the Scratchpad (does not delete files on disk)"
            className={`inline-flex items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              t.isDark
                ? "border-white/[0.10] bg-white/[0.04] text-slate-300 hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-200"
                : "border-slate-200 bg-white text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
            }`}
          >
            <Eraser className="h-3.5 w-3.5 shrink-0" />
            <span>Clear</span>
          </button>
        </div>

        {/* Collapsible Project Benches Tray */}
        {benchesOpen && (
          <div
            className={`rounded-lg border p-2 space-y-2 text-xs ${
              t.isDark
                ? "border-amber-400/25 bg-amber-500/[0.05]"
                : "border-amber-200 bg-amber-50/60"
            }`}
          >
            <form onSubmit={(e) => void handleSaveBenchSubmit(e)} className="space-y-1.5">
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={benchNameDraft}
                  onChange={(e) => setBenchNameDraft(e.target.value)}
                  placeholder="Project bench name..."
                  aria-label="Project bench name"
                  className={`flex-1 min-w-0 rounded border px-2 py-1 text-[11px] outline-none ${t.inputBg}`}
                />
                <button
                  type="submit"
                  disabled={!benchNameDraft.trim() || constructs.length === 0 || savingBench}
                  title="Save current scratchpad as a reusable bench"
                  className="shrink-0 inline-flex items-center gap-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
                >
                  <Save className="h-3 w-3" />
                  <span>Save</span>
                </button>
              </div>

              {diskVaultMode && (
                <div className="space-y-1">
                  <label
                    className={`flex items-center gap-1.5 text-[10.5px] cursor-pointer select-none ${
                      t.isDark ? "text-slate-300" : "text-slate-700"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={saveBenchToDisk}
                      onChange={(e) => setSaveBenchToDisk(e.target.checked)}
                      className="rounded border-slate-500 accent-indigo-500"
                    />
                    <span>Also write .pstash-bench.json to folder</span>
                  </label>
                  {saveBenchToDisk && (
                    <select
                      value={benchFolderRelPath}
                      onChange={(e) => setBenchFolderRelPath(e.target.value)}
                      aria-label="Target folder for bench file"
                      className={`w-full rounded border px-1.5 py-0.5 text-[10.5px] font-mono outline-none ${t.inputBg}`}
                    >
                      <option value="">
                        {diskVaultName ?? "Folder"} (root)
                      </option>
                      {diskFolders.map((dir) => (
                        <option key={dir} value={dir}>
                          {dir}/
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </form>

            {savedBenches.length === 0 ? (
              <p className={`text-[10.5px] leading-snug ${t.textMuted}`}>
                Group your open plasmids &amp; proteins into a Project Bench to switch projects in 1 click.
              </p>
            ) : (
              <ul className="max-h-40 overflow-y-auto space-y-1 pt-1 border-t border-white/[0.08]">
                {savedBenches.map((bench) => (
                  <li
                    key={bench.id}
                    className={`flex items-center gap-1 rounded-md px-1.5 py-1 transition-colors ${
                      t.isDark
                        ? "bg-white/[0.04] hover:bg-white/[0.08]"
                        : "bg-white/90 hover:bg-white border border-slate-200/80"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => requestLoadBench(bench)}
                      title={`Load "${bench.name}" (${bench.diskPaths.length} folder, ${bench.inlineConstructs.length} scratch)`}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className={`truncate text-[11px] font-semibold ${t.textPrimary}`}>
                        {bench.name}
                      </div>
                      <div className={`text-[10px] font-mono ${t.textMuted}`}>
                        {bench.diskPaths.length > 0 && `${bench.diskPaths.length} folder`}
                        {bench.diskPaths.length > 0 && bench.inlineConstructs.length > 0 && " · "}
                        {bench.inlineConstructs.length > 0 && `${bench.inlineConstructs.length} scratch`}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadBenchJson(bench)}
                      title="Download as open .pstash-bench.json file"
                      aria-label={`Download ${bench.name} JSON`}
                      className={`p-1 rounded cursor-pointer ${
                        t.isDark
                          ? "text-slate-400 hover:bg-white/10 hover:text-indigo-300"
                          : "text-slate-500 hover:bg-slate-100 hover:text-indigo-700"
                      }`}
                    >
                      <Download className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSavedBench(bench.id)}
                      title="Remove from saved benches list"
                      aria-label={`Remove ${bench.name}`}
                      className={`p-1 rounded cursor-pointer ${
                        t.isDark
                          ? "text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                          : "text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                      }`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onOpenMigrationWizard}
          className={`group flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-[11px] font-medium transition-all cursor-pointer ${
            t.isDark
              ? "border-indigo-400/25 bg-gradient-to-r from-indigo-500/15 via-cyan-500/10 to-emerald-500/10 text-indigo-200 hover:border-indigo-400/45 hover:from-indigo-500/25 hover:via-cyan-500/15"
              : "border-indigo-200 bg-gradient-to-r from-indigo-50 via-sky-50 to-emerald-50 text-indigo-800 hover:border-indigo-300 hover:from-indigo-100/70"
          }`}
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <ArrowRightLeft className={`h-3.5 w-3.5 shrink-0 ${t.isDark ? "text-cyan-400" : "text-cyan-700"}`} />
            <span className="truncate">Migrate from SnapGene / Benchling / ApE</span>
          </span>
          <Sparkles className="h-3 w-3 shrink-0 opacity-70 transition-transform group-hover:scale-110" />
        </button>

        {/* Search Input */}
        <div className="relative">
          <Search
            className={`pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 ${t.textMuted}`}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              if (pasted && (pasted.includes("\n") || pasted.trimStart().startsWith(">"))) {
                const cleaned = cleanPastedDna(pasted, true);
                if (cleaned.sequence.length >= 8) {
                  e.preventDefault();
                  setQuery(cleaned.sequence);
                }
              }
            }}
            data-app-undo
            placeholder="Filter constructs, tags, resistance..."
            title="Filter by construct name, feature, tag, resistance, or ≥8 bp DNA motif"
            aria-label="Filter constructs"
            className={`w-full rounded-md border py-1.5 pr-7 pl-8 text-xs transition-colors ${t.inputBg}`}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear filter"
              className={`absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 cursor-pointer ${t.buttonGhost}`}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Compact Status Filter Bar */}
        {constructs.length > 0 && (
          <div className="flex items-center justify-between gap-1 text-[11px]">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "all", label: `All ${constructs.length}` },
                  ...(verifiedCount > 0
                    ? [{ id: "verified" as const, label: `Verified ${verifiedCount}` }]
                    : []),
                  ...(mismatchCount > 0
                    ? [{ id: "mismatches" as const, label: `Issues ${mismatchCount}` }]
                    : []),
                ] as const
              ).map((pill) => {
                const active = statusFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(pill.id)}
                    className={`rounded px-1.5 py-0.5 font-mono tabular-nums transition-colors cursor-pointer ${
                      active
                        ? t.isDark
                          ? "bg-white/12 text-slate-100"
                          : "bg-slate-200 text-slate-900"
                        : t.isDark
                          ? "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200"
                          : "text-slate-600 hover:bg-slate-200/60 hover:text-slate-900"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
            <span className={`font-mono tabular-nums ${t.textMuted}`}>
              {filtered.length}/{constructs.length}
            </span>
          </div>
        )}
          </>
        )}
      </div>

      {diskVaultMode && vaultViewMode === "folder" ? (
        <DiskFolderTree
          theme={theme}
          onOpenOtherFolder={handleOpenFolderClick}
        />
      ) : (
      <>
      {/* Construct List (Valid ARIA list without nested interactive controls inside role="option") */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {constructs.length === 0 ? (
          <div
            className={`mt-4 flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-8 text-center ${
              t.isDark
                ? "border-white/10 bg-white/[0.015]"
                : "border-slate-300 bg-white/60"
            }`}
          >
            <FileUp className={`mb-2.5 h-7 w-7 ${t.textMuted}`} />
            <p className={`text-xs font-medium ${t.textPrimary}`}>Your Vault is empty</p>
            <p className={`mt-1 text-[11px] leading-relaxed ${t.textMuted}`}>
              Drop <span className="font-mono">.dna</span>, <span className="font-mono">.gb</span>,{" "}
              <span className="font-mono">.ape</span>, <span className="font-mono">.fasta</span>, or{" "}
              <span className="font-mono">.zip</span> files anywhere here.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className={`text-xs ${t.textMuted}`}>No constructs match &ldquo;{query}&rdquo;</p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setStatusFilter("all");
              }}
              className={`mt-2 rounded px-2 py-1 text-[11px] font-medium cursor-pointer ${t.buttonSecondary}`}
            >
              Reset filters
            </button>
          </div>
        ) : (
          <ul className="space-y-1" aria-label="Vault constructs">
            {filtered.map(({ construct, status, resistance, tags }) => {
              const isActive = construct.id === activeConstructId;
              const isExportOpen = openExportId === construct.id;
              const isConfirmDelete = confirmDeleteId === construct.id;
              const isRenaming = renamingId === construct.id;
              const dnaHit = dnaHitsByConstruct.get(construct.id);
              const dnaHitCount = dnaHit?.count ?? 0;

              return (
                <li
                  key={construct.id}
                  draggable={!isRenaming}
                  onDragStart={(e) => {
                    if (isRenaming) return;
                    setConstructDragData(e.dataTransfer, construct.id, construct.name);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setContextMenu({ x: e.clientX, y: e.clientY, construct });
                  }}
                  className={`group relative rounded-lg border px-2.5 py-2 transition-all ${
                    isActive
                      ? t.cardBgActive
                      : `${t.cardBg} ${t.cardBgHover}`
                  }`}
                >
                  {/* Top Row: Selectable Construct Button + Sibling Action Buttons */}
                  <div className="flex items-start justify-between gap-1.5">
                    {isRenaming ? (
                      <input
                        type="text"
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={commitRename}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitRename();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setRenamingId(null);
                          }
                        }}
                        aria-label={`Rename ${construct.name}`}
                        className={`flex-1 min-w-0 h-6 px-1.5 rounded border text-xs ${t.inputBg}`}
                      />
                    ) : (
                      <button
                        type="button"
                        aria-current={isActive ? "true" : undefined}
                        onClick={() => handleSelectCard(construct)}
                        className="flex flex-1 min-w-0 items-center gap-1.5 text-left rounded cursor-pointer"
                      >
                        <TopologyIcon
                          topology={construct.topology}
                          isDark={t.isDark}
                          isActive={isActive}
                        />
                        <span
                          title={construct.name}
                          className={`truncate text-xs font-medium ${t.textPrimary}`}
                        >
                          {construct.name}
                        </span>
                      </button>
                    )}

                    <div className="flex shrink-0 items-center gap-1">
                      {/* Hover & Focus-Within Quick Actions */}
                      <div
                        data-vault-popover
                        className={`flex items-center gap-0.5 transition-opacity ${
                          isExportOpen || isConfirmDelete
                            ? "opacity-100"
                            : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                        }`}
                      >
                        {onRenameConstruct && !isConfirmDelete && (
                          <button
                            type="button"
                            title={`Rename ${construct.name}`}
                            aria-label={`Rename ${construct.name}`}
                            onClick={() => {
                              setOpenExportId(null);
                              setRenamingId(construct.id);
                              setRenameDraft(construct.name);
                            }}
                            className={`rounded p-1 transition-colors cursor-pointer ${t.buttonGhost}`}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        )}
                        {onDuplicateConstruct && !isConfirmDelete && (
                          <button
                            type="button"
                            title={`Duplicate ${construct.name}`}
                            aria-label={`Duplicate ${construct.name}`}
                            onClick={() => {
                              setOpenExportId(null);
                              onDuplicateConstruct(construct.id);
                            }}
                            className={`rounded p-1 transition-colors cursor-pointer ${t.buttonGhost}`}
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        )}

                        <button
                          type="button"
                          title="Quick export construct"
                          aria-label={`Export ${construct.name}`}
                          aria-expanded={isExportOpen}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setOpenExportId(isExportOpen ? null : construct.id);
                          }}
                          className={`rounded p-1 transition-colors cursor-pointer ${
                            isExportOpen
                              ? t.isDark
                                ? "bg-indigo-500/25 text-indigo-200"
                                : "bg-indigo-100 text-indigo-800"
                              : t.buttonGhost
                          }`}
                        >
                          <Download className="h-3 w-3" />
                        </button>

                        {isConfirmDelete ? (
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              title="Confirm delete"
                              aria-label={`Confirm delete ${construct.name}`}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                onDeleteConstruct(construct.id);
                              }}
                              className="rounded bg-rose-600 p-1 text-white hover:bg-rose-500 cursor-pointer"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Cancel delete"
                              aria-label="Cancel delete"
                              onClick={() => setConfirmDeleteId(null)}
                              className={`rounded p-1 cursor-pointer ${t.buttonGhost}`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            title="Delete construct"
                            aria-label={`Delete ${construct.name}`}
                            onClick={() => {
                              setOpenExportId(null);
                              setConfirmDeleteId(construct.id);
                            }}
                            className={`rounded p-1 transition-colors cursor-pointer ${
                              t.isDark
                                ? "text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                                : "text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                            }`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>

                      <VerificationStatusIcon status={status} isDark={t.isDark} size="xs" />
                    </div>
                  </div>

                  {/* Clickable Meta + Tags Area */}
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => handleSelectCard(construct)}
                    className="block w-full text-left cursor-pointer"
                  >
                    {/* Meta Row: Length + Feature Count + DNA Hit Badge */}
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-5.5 text-[11px]">
                      <span className={`font-mono tabular-nums ${t.textSecondary}`}>
                        {formatBpLength(construct)}
                      </span>
                      <span className={t.textMuted}>·</span>
                      <span className={`font-mono tabular-nums ${t.textMuted}`}>
                        {construct.features.length} feat
                      </span>
                      {dnaHitCount > 0 && (
                        <span
                          title={`Click to jump to DNA hit at bp ${(dnaHit?.firstStart ?? 0) + 1}`}
                          className={`rounded px-1.5 py-0 text-[11px] font-mono font-semibold tabular-nums ${
                            t.isDark
                              ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-400/30"
                              : "bg-cyan-50 text-cyan-800 ring-1 ring-cyan-300"
                          }`}
                        >
                          {dnaHitCount} DNA {dnaHitCount === 1 ? "hit" : "hits"}
                        </span>
                      )}
                      {construct.moleculeType !== "dsDNA" && (
                        <span
                          className={`rounded px-1 py-0 text-[11px] font-mono uppercase ${
                            t.isDark
                              ? "bg-purple-500/20 text-purple-200"
                              : "bg-purple-100 text-purple-800"
                          }`}
                        >
                          {construct.moleculeType}
                        </span>
                      )}
                    </div>

                    {/* Resistance & Tag Chips */}
                    {(resistance.length > 0 || tags.length > 0) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-5.5">
                        {resistance.map((marker) => (
                          <span
                            key={`res-${marker}`}
                            className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium leading-none ${
                              t.isDark
                                ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/25"
                                : "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-300"
                            }`}
                          >
                            {marker}
                          </span>
                        ))}
                        {tags.slice(0, 3).map((tag) => (
                          <span
                            key={`tag-${tag}`}
                            className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] leading-none ${
                              t.isDark
                                ? "bg-white/[0.06] text-slate-300"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            #{tag}
                          </span>
                        ))}
                        {tags.length > 3 && (
                          <span className={`text-[11px] font-mono ${t.textMuted}`}>
                            +{tags.length - 3}
                          </span>
                        )}
                      </div>
                    )}
                  </button>

                  {/* Quick Export Popover Menu */}
                  {isExportOpen && (
                    <div
                      data-vault-popover
                      role="menu"
                      aria-label={`Export formats for ${construct.name}`}
                      className={`absolute top-9 right-2 z-30 w-48 rounded-lg p-1 ${t.popoverBg}`}
                    >
                      <div
                        className={`px-2 py-1 text-[11px] font-semibold uppercase tracking-wider ${t.textMuted}`}
                      >
                        Quick Export
                      </div>
                      {EXPORT_FORMAT_OPTIONS.map((opt) => (
                        <button
                          key={opt.format}
                          type="button"
                          role="menuitem"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenExportId(null);
                            onExportConstruct(construct, opt.format);
                          }}
                          className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                            t.isDark
                              ? "text-slate-200 hover:bg-indigo-500/20 hover:text-white"
                              : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
                          }`}
                        >
                          <span>{opt.label}</span>
                          <span className={`font-mono text-[11px] ${t.textMuted}`}>
                            {opt.ext}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Subtle Footer Drop Hint */}
      <div
        className={`shrink-0 border-t px-3 py-1.5 text-[11px] flex items-center justify-between ${t.borderSubtle} ${t.textMuted}`}
      >
        <span>Drop .dna, .gb, .ape, .ab1, .zip</span>
        <span className="font-mono tabular-nums">16 formats</span>
      </div>
      </>
      )}

      {/* Full-Panel Multi-Format Drag-and-Drop Overlay */}
      {isDragging && (
        <div
          className={`pointer-events-none absolute inset-1.5 z-40 flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center backdrop-blur-md transition-all ${
            t.isDark
              ? "border-indigo-400 bg-[#0E121D]/90 text-slate-100 shadow-2xl shadow-indigo-950/60"
              : "border-indigo-500 bg-indigo-50/92 text-indigo-950 shadow-xl"
          }`}
        >
          <div
            className={`mb-2.5 flex h-11 w-11 items-center justify-center rounded-full ${
              t.isDark
                ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-400/40"
                : "bg-indigo-100 text-indigo-700 ring-1 ring-indigo-300"
            }`}
          >
            <FileUp className="h-5 w-5" />
          </div>
          <p className="text-xs font-semibold">Drop files to import into Vault</p>
          <p className={`mt-1 text-[11px] ${t.textMuted}`}>
            Constructs, Sanger traces, FASTQ reads, or migration archives
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-1">
            {SUPPORTED_IMPORT_EXTENSIONS.map((ext) => (
              <span
                key={ext}
                className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
                  t.isDark
                    ? "bg-white/[0.08] text-indigo-200"
                    : "bg-white text-indigo-800 ring-1 ring-indigo-200"
                }`}
              >
                {ext}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Right-Click Vault Card Context Menu */}
      <ContextMenu
        isOpen={Boolean(contextMenu)}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        items={contextMenuItems}
        isDark={t.isDark}
        ariaLabel="Vault construct actions"
        onClose={() => setContextMenu(null)}
      />

      {/* Clear Scratchpad Confirmation */}
      <ConfirmModal
        isOpen={confirmClearOpen}
        title="Clear Scratchpad?"
        description={`Closes all ${constructs.length} open construct${constructs.length === 1 ? "" : "s"} in your working bench so you can start fresh. Real files saved on disk will not be deleted.`}
        details={[
          ...(unsavedDiskNames.length > 0
            ? [
                `Unsaved edits to disk files will be discarded: ${unsavedDiskNames.join(", ")}`,
              ]
            : []),
          "Tip: Save a Project Bench first if you want to reopen this set later.",
        ]}
        confirmLabel="Clear Scratchpad"
        danger={unsavedDiskNames.length > 0}
        isDark={t.isDark}
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          setConfirmClearOpen(false);
          clearScratchpad();
        }}
      />

      {/* Unsaved-edits guard before switching to a Saved Bench */}
      <ConfirmModal
        isOpen={Boolean(pendingLoadBench)}
        title={`Load "${pendingLoadBench?.name ?? ""}"?`}
        description="Loading a project bench replaces the current Scratchpad. You have unsaved edits on disk-backed files that have not been saved yet."
        details={
          unsavedDiskNames.length > 0
            ? [`Unsaved disk files: ${unsavedDiskNames.join(", ")}`]
            : undefined
        }
        confirmLabel="Discard Edits & Load Bench"
        danger
        isDark={t.isDark}
        onCancel={() => setPendingLoadBench(null)}
        onConfirm={() => {
          if (!pendingLoadBench) return;
          const target = pendingLoadBench;
          setPendingLoadBench(null);
          setBenchesOpen(false);
          void loadBenchSession(target);
        }}
      />
    </div>
  );
};
