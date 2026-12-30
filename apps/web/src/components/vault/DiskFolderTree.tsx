import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Dna,
  FileCode2,
  Folder,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Unlink,
  X,
} from "lucide-react";
import {
  type DiskVaultEntry,
  countConstructFilesInTree,
  filterDiskVaultTree,
} from "../../lib/disk-vault";
import { useWorkbenchStore } from "../../store/workbench-store";
import { getRailTheme } from "./themeClasses";

interface DiskFolderTreeProps {
  theme: "dark" | "light";
  onOpenOtherFolder: () => void;
}

function getExtBadgeClass(ext: string | undefined, isDark: boolean): string {
  switch (ext) {
    case "dna":
    case "rna":
    case "prot":
      return isDark
        ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
        : "bg-cyan-50 text-cyan-800 border-cyan-200";
    case "pstash.json":
      return isDark
        ? "bg-indigo-500/20 text-indigo-300 border-indigo-400/35"
        : "bg-indigo-50 text-indigo-800 border-indigo-200";
    case "gb":
    case "gbk":
    case "gbff":
    case "ape":
      return isDark
        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
        : "bg-emerald-50 text-emerald-800 border-emerald-200";
    default:
      return isDark
        ? "bg-white/[0.06] text-slate-300 border-white/10"
        : "bg-slate-100 text-slate-700 border-slate-200";
  }
}

export const DiskFolderTree: React.FC<DiskFolderTreeProps> = ({
  theme,
  onOpenOtherFolder,
}) => {
  const t = getRailTheme(theme);
  const diskVaultName = useWorkbenchStore((s) => s.diskVaultName);
  const diskVaultTree = useWorkbenchStore((s) => s.diskVaultTree);
  const diskVaultLoading = useWorkbenchStore((s) => s.diskVaultLoading);
  const diskSourcesByConstructId = useWorkbenchStore(
    (s) => s.diskSourcesByConstructId,
  );
  const diskUnsavedIds = useWorkbenchStore((s) => s.diskUnsavedIds);
  const activeConstructId = useWorkbenchStore((s) => s.activeConstructId);
  const constructs = useWorkbenchStore((s) => s.constructs);
  const openDiskVaultFile = useWorkbenchStore((s) => s.openDiskVaultFile);
  const saveConstructToDiskVault = useWorkbenchStore(
    (s) => s.saveConstructToDiskVault,
  );
  const revertConstructFromDisk = useWorkbenchStore(
    (s) => s.revertConstructFromDisk,
  );
  const refreshDiskVaultTree = useWorkbenchStore((s) => s.refreshDiskVaultTree);
  const disconnectDiskVault = useWorkbenchStore((s) => s.disconnectDiskVault);

  const [query, setQuery] = useState("");
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [openingPath, setOpeningPath] = useState<string | null>(null);

  // Map relPath -> open constructId (so tree highlights open, active, and unsaved files!)
  const openConstructIdByPath = useMemo(() => {
    const map = new Map<string, string>();
    const existingIds = new Set(constructs.map((c) => c.id));
    for (const [cid, src] of Object.entries(diskSourcesByConstructId)) {
      if (existingIds.has(cid)) {
        map.set(src.path, cid);
      }
    }
    return map;
  }, [constructs, diskSourcesByConstructId]);

  const unsavedSet = useMemo(() => new Set(diskUnsavedIds), [diskUnsavedIds]);
  const totalFiles = useMemo(
    () => countConstructFilesInTree(diskVaultTree),
    [diskVaultTree],
  );
  const filteredTree = useMemo(
    () => filterDiskVaultTree(diskVaultTree, query),
    [diskVaultTree, query],
  );

  const activeIsDiskUnsaved = Boolean(
    activeConstructId && unsavedSet.has(activeConstructId),
  );
  const activeDiskSource = activeConstructId
    ? diskSourcesByConstructId[activeConstructId]
    : undefined;

  const toggleDir = (relPath: string) => {
    setExpandedDirs((prev) => ({ ...prev, [relPath]: !prev[relPath] }));
  };

  const handleOpenFile = async (relPath: string) => {
    setOpeningPath(relPath);
    try {
      await openDiskVaultFile(relPath);
    } finally {
      setOpeningPath(null);
    }
  };

  const renderNode = (node: DiskVaultEntry, depth: number): React.ReactNode => {
    const padLeft = 8 + depth * 14;

    if (node.kind === "directory") {
      const isExpanded = query.trim().length > 0 || Boolean(expandedDirs[node.relPath]);
      const childCount = countConstructFilesInTree(node.children ?? []);

      return (
        <div key={node.relPath}>
          <button
            type="button"
            onClick={() => toggleDir(node.relPath)}
            style={{ paddingLeft: `${padLeft}px` }}
            className={`w-full pr-2 py-1 rounded-md flex items-center gap-1.5 text-left text-xs font-medium transition-colors cursor-pointer ${
              t.isDark
                ? "text-slate-200 hover:bg-white/[0.05]"
                : "text-slate-800 hover:bg-slate-100"
            }`}
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-65" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-65" />
            )}
            {isExpanded ? (
              <FolderOpen
                className={`w-3.5 h-3.5 shrink-0 ${
                  t.isDark ? "text-amber-300" : "text-amber-600"
                }`}
              />
            ) : (
              <Folder
                className={`w-3.5 h-3.5 shrink-0 ${
                  t.isDark ? "text-amber-300/85" : "text-amber-600/85"
                }`}
              />
            )}
            <span className="truncate flex-1">{node.name}</span>
            <span
              className={`text-[10px] font-mono shrink-0 ${
                t.isDark ? "text-slate-500" : "text-slate-400"
              }`}
            >
              {childCount}
            </span>
          </button>

          {isExpanded && node.children && node.children.length > 0 && (
            <div className="space-y-0.5">
              {node.children.map((child) => renderNode(child, depth + 1))}
            </div>
          )}
        </div>
      );
    }

    const openCid = openConstructIdByPath.get(node.relPath);
    const isActive = Boolean(openCid && openCid === activeConstructId);
    const isUnsaved = Boolean(openCid && unsavedSet.has(openCid));
    const isOpening = openingPath === node.relPath;
    const shortExt =
      node.ext === "pstash.json" ? "pstash" : node.ext ?? "";

    return (
      <div
        key={node.relPath}
        style={{ paddingLeft: `${padLeft + 6}px` }}
        className={`group pr-1.5 py-1 rounded-md flex items-center gap-1.5 text-xs transition-colors ${
          isActive
            ? t.isDark
              ? "bg-indigo-500/20 text-indigo-100 border border-indigo-400/35"
              : "bg-indigo-50 text-indigo-900 border border-indigo-300"
            : openCid
              ? t.isDark
                ? "text-slate-100 hover:bg-white/[0.06]"
                : "text-slate-900 hover:bg-slate-100"
              : t.isDark
                ? "text-slate-300 hover:bg-white/[0.05]"
                : "text-slate-700 hover:bg-slate-100"
        }`}
      >
        <button
          type="button"
          onClick={() => void handleOpenFile(node.relPath)}
          disabled={isOpening}
          title={`${node.relPath}${isUnsaved ? " · Unsaved changes (Ctrl+S to save)" : ""}`}
          className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
        >
          {node.ext === "dna" || node.ext === "gb" || node.ext === "gbk" || node.ext === "ape" ? (
            <Dna
              className={`w-3.5 h-3.5 shrink-0 ${
                isActive
                  ? t.isDark
                    ? "text-cyan-300"
                    : "text-indigo-600"
                  : t.isDark
                    ? "text-cyan-400/75"
                    : "text-cyan-700/80"
              }`}
            />
          ) : (
            <FileCode2
              className={`w-3.5 h-3.5 shrink-0 ${
                t.isDark ? "text-slate-400" : "text-slate-500"
              }`}
            />
          )}
          <span className="truncate flex-1">{node.name}</span>
          {isUnsaved && (
            <span
              title="Unsaved edits — click Save or press Ctrl+S"
              className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
            />
          )}
          {shortExt && !isUnsaved && (
            <span
              className={`px-1 py-0.2 rounded border text-[9.5px] font-mono uppercase shrink-0 ${getExtBadgeClass(
                node.ext,
                t.isDark,
              )}`}
            >
              {shortExt}
            </span>
          )}
        </button>

        {isUnsaved && openCid && (
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void saveConstructToDiskVault(openCid);
              }}
              title="Save changes back to disk (Ctrl+S)"
              aria-label={`Save ${node.name} to disk`}
              className="p-0.5 rounded bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
            >
              <Save className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void revertConstructFromDisk(openCid);
              }}
              title="Discard edits and reload from disk"
              aria-label={`Revert ${node.name} from disk`}
              className={`p-0.5 rounded cursor-pointer ${
                t.isDark
                  ? "text-amber-300 hover:bg-amber-500/20"
                  : "text-amber-700 hover:bg-amber-100"
              }`}
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Connected Folder Header */}
      <div className={`shrink-0 px-3 py-2 border-b space-y-2 ${t.borderSubtle}`}>
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <FolderOpen
              className={`w-3.5 h-3.5 shrink-0 ${
                t.isDark ? "text-emerald-400" : "text-emerald-700"
              }`}
            />
            <span
              className={`text-xs font-semibold truncate ${t.textPrimary}`}
              title={diskVaultName ?? "Local Folder"}
            >
              {diskVaultName}
            </span>
            <span className={`text-[10px] font-mono shrink-0 ${t.textMuted}`}>
              ({totalFiles})
            </span>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => void refreshDiskVaultTree()}
              disabled={diskVaultLoading}
              title="Refresh folder tree from disk"
              aria-label="Refresh folder tree"
              className={`p-1 rounded transition-colors cursor-pointer disabled:opacity-40 ${
                t.isDark
                  ? "text-slate-400 hover:bg-white/[0.08] hover:text-slate-100"
                  : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
              }`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${diskVaultLoading ? "animate-spin" : ""}`}
              />
            </button>
            <button
              type="button"
              onClick={onOpenOtherFolder}
              title="Switch to a different folder"
              aria-label="Switch folder"
              className={`p-1 rounded transition-colors cursor-pointer ${
                t.isDark
                  ? "text-slate-400 hover:bg-white/[0.08] hover:text-slate-100"
                  : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
              }`}
            >
              <Folder className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={disconnectDiskVault}
              title="Close folder view"
              aria-label="Disconnect folder"
              className={`p-1 rounded transition-colors cursor-pointer ${
                t.isDark
                  ? "text-slate-400 hover:bg-white/[0.08] hover:text-rose-300"
                  : "text-slate-500 hover:bg-slate-200/70 hover:text-rose-700"
              }`}
            >
              <Unlink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Active Unsaved Disk File Bar: Explicit Save or Revert */}
        {activeIsDiskUnsaved && activeConstructId && activeDiskSource && (
          <div
            className={`rounded-lg border px-2 py-1.5 flex items-center justify-between gap-2 ${
              t.isDark
                ? "bg-amber-500/10 border-amber-400/30 text-amber-200"
                : "bg-amber-50 border-amber-300 text-amber-900"
            }`}
          >
            <div className="min-w-0">
              <div className="text-[10.5px] font-semibold truncate">
                Unsaved edits
              </div>
              <div className="text-[10px] font-mono opacity-80 truncate">
                {activeDiskSource.path}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void saveConstructToDiskVault(activeConstructId)}
                className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                title="Save edits back to disk file (Ctrl+S)"
              >
                <Save className="w-3 h-3" />
                Save
              </button>
              <button
                type="button"
                onClick={() => void revertConstructFromDisk(activeConstructId)}
                className={`px-1.5 py-0.5 rounded border text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                  t.isDark
                    ? "border-amber-400/35 text-amber-200 hover:bg-amber-500/20"
                    : "border-amber-300 text-amber-900 hover:bg-amber-100"
                }`}
                title="Discard edits and reload clean file from disk"
              >
                <RotateCcw className="w-3 h-3" />
                Revert
              </button>
            </div>
          </div>
        )}

        {/* Folder Search Filter */}
        <div className="relative">
          <Search
            className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${t.textMuted}`}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter folders & plasmids..."
            aria-label="Filter folder tree"
            className={`w-full rounded-md border pl-8 pr-7 py-1 text-xs outline-none ${t.inputBg}`}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear filter"
              className={`absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded cursor-pointer ${t.textMuted}`}
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Collapsible Project Folder Tree */}
      <div className="flex-1 min-h-0 overflow-y-auto px-2 py-2 space-y-0.5">
        {filteredTree.length === 0 ? (
          <div className={`px-3 py-6 text-center text-xs ${t.textMuted}`}>
            {query
              ? `No folders or plasmid files matching "${query}".`
              : "No supported plasmid files (.dna, .gb, .ape, .fasta, .pstash.json) found in this folder."}
          </div>
        ) : (
          filteredTree.map((node) => renderNode(node, 0))
        )}
      </div>
    </div>
  );
};
