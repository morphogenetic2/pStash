import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Copy,
  Dna,
  FileCode2,
  Folder,
  FolderOpen,
  FolderPlus,
  Layers,
  Pencil,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Unlink,
  X,
} from "lucide-react";
import {
  type DiskVaultEntry,
  countConstructFilesInTree,
  filterDiskVaultTree,
  getActiveDiskVaultAdapter,
} from "../../lib/disk-vault";
import {
  extractDroppedConstructId,
  hasConstructDrag,
  setDiskFileDragData,
} from "../../lib/internal-dnd";
import { useWorkbenchStore } from "../../store/workbench-store";
import { ConfirmModal, ContextMenu, type ContextMenuItem } from "../common";
import { getRailTheme } from "./themeClasses";
import { SaveToFolderModal } from "./SaveToFolderModal";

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
    case "pstash-bench.json":
      return isDark
        ? "bg-amber-500/15 text-amber-300 border-amber-400/35"
        : "bg-amber-50 text-amber-800 border-amber-300";
    case "ab1":
    case "abi":
    case "fsa":
    case "scf":
    case "ztr":
    case "fastq":
    case "fq":
    case "fastq.gz":
    case "fq.gz":
      return isDark
        ? "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/35"
        : "bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200";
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
  const openDiskBenchFile = useWorkbenchStore((s) => s.openDiskBenchFile);
  const importFiles = useWorkbenchStore((s) => s.importFiles);
  const addToast = useWorkbenchStore((s) => s.addToast);
  const saveConstructToDiskVault = useWorkbenchStore(
    (s) => s.saveConstructToDiskVault,
  );
  const revertConstructFromDisk = useWorkbenchStore(
    (s) => s.revertConstructFromDisk,
  );
  const createDiskVaultFolder = useWorkbenchStore(
    (s) => s.createDiskVaultFolder,
  );
  const renameDiskVaultEntry = useWorkbenchStore((s) => s.renameDiskVaultEntry);
  const duplicateDiskVaultFile = useWorkbenchStore(
    (s) => s.duplicateDiskVaultFile,
  );
  const deleteDiskVaultEntry = useWorkbenchStore((s) => s.deleteDiskVaultEntry);
  const refreshDiskVaultTree = useWorkbenchStore((s) => s.refreshDiskVaultTree);
  const disconnectDiskVault = useWorkbenchStore((s) => s.disconnectDiskVault);

  const [query, setQuery] = useState("");
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [openingPath, setOpeningPath] = useState<string | null>(null);

  // Milestone 2: Folder creation, inline rename, delete confirmation, Save-to-Folder modal, context menu
  const [newFolderParent, setNewFolderParent] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingEntry, setRenamingEntry] = useState<{
    relPath: string;
    kind: "file" | "directory";
  } | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<DiskVaultEntry | null>(null);
  const [pendingBenchPath, setPendingBenchPath] = useState<string | null>(null);
  const [saveModalTarget, setSaveModalTarget] = useState<{
    open: boolean;
    constructId: string | null;
    initialFolder: string;
  }>({ open: false, constructId: null, initialFolder: "" });
  const [dragOverFolderPath, setDragOverFolderPath] = useState<string | null>(null);
  const hoverExpandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    entry: DiskVaultEntry;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (hoverExpandTimerRef.current) clearTimeout(hoverExpandTimerRef.current);
    };
  }, []);

  const clearHoverExpandTimer = () => {
    if (hoverExpandTimerRef.current) {
      clearTimeout(hoverExpandTimerRef.current);
      hoverExpandTimerRef.current = null;
    }
  };

  const scheduleHoverExpand = (dirRelPath: string) => {
    clearHoverExpandTimer();
    if (!dirRelPath || expandedDirs[dirRelPath]) return;
    hoverExpandTimerRef.current = setTimeout(() => {
      setExpandedDirs((prev) => ({ ...prev, [dirRelPath]: true }));
      hoverExpandTimerRef.current = null;
    }, 650);
  };

  const handleDropConstructOnFolder = (
    e: React.DragEvent,
    targetFolderRelPath: string,
  ) => {
    if (!hasConstructDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    clearHoverExpandTimer();
    setDragOverFolderPath(null);
    const constructId = extractDroppedConstructId(e.dataTransfer);
    if (!constructId) return;
    const target = constructs.find((c) => c.id === constructId);
    if (!target) return;
    if (targetFolderRelPath) {
      setExpandedDirs((prev) => ({ ...prev, [targetFolderRelPath]: true }));
    }
    setSaveModalTarget({
      open: true,
      constructId: target.id,
      initialFolder: targetFolderRelPath,
    });
  };

  const activeConstruct = useMemo(
    () => constructs.find((c) => c.id === activeConstructId) ?? null,
    [constructs, activeConstructId],
  );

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

  const activeDiskSource = activeConstructId
    ? diskSourcesByConstructId[activeConstructId]
    : undefined;
  const activeIsDiskUnsaved = Boolean(
    activeConstructId && unsavedSet.has(activeConstructId),
  );
  const activeIsUnfiled = Boolean(activeConstruct && !activeDiskSource);

  const toggleDir = (relPath: string) => {
    setExpandedDirs((prev) => ({ ...prev, [relPath]: !prev[relPath] }));
  };

  const handleOpenFile = async (entry: DiskVaultEntry) => {
    if (entry.isBenchFile) {
      if (diskUnsavedIds.length > 0) {
        setPendingBenchPath(entry.relPath);
        return;
      }
      setOpeningPath(entry.relPath);
      try {
        await openDiskBenchFile(entry.relPath);
      } finally {
        setOpeningPath(null);
      }
      return;
    }
    if (entry.isTraceFile) {
      setOpeningPath(entry.relPath);
      try {
        const adapter = getActiveDiskVaultAdapter();
        if (!adapter) return;
        const bytes = await adapter.readFile(entry.relPath);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        await importFiles([new File([copy], entry.name)]);
      } catch (err) {
        addToast({
          kind: "error",
          title: `Could not read ${entry.name}`,
          description: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setOpeningPath(null);
      }
      return;
    }
    setOpeningPath(entry.relPath);
    try {
      await openDiskVaultFile(entry.relPath);
    } finally {
      setOpeningPath(null);
    }
  };

  const handleCommitNewFolder = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (newFolderParent === null) return;
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      setNewFolderParent(null);
      return;
    }
    const ok = await createDiskVaultFolder(newFolderParent, trimmed);
    if (ok) {
      if (newFolderParent) {
        setExpandedDirs((prev) => ({ ...prev, [newFolderParent]: true }));
      }
      setNewFolderParent(null);
      setNewFolderName("");
    }
  };

  const handleCommitRename = async () => {
    if (!renamingEntry) return;
    const trimmed = renameDraft.trim();
    const target = renamingEntry;
    setRenamingEntry(null);
    setRenameDraft("");
    if (!trimmed) return;
    await renameDiskVaultEntry(target.relPath, trimmed, target.kind);
  };

  const contextMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (!contextMenu) return [];
    const entry = contextMenu.entry;
    if (entry.kind === "directory") {
      const items: ContextMenuItem[] = [
        {
          id: "new-subfolder",
          label: "New Subfolder...",
          icon: <FolderPlus className="w-3.5 h-3.5" />,
          onSelect: () => {
            setExpandedDirs((prev) => ({ ...prev, [entry.relPath]: true }));
            setNewFolderParent(entry.relPath);
            setNewFolderName("");
          },
        },
      ];
      if (activeConstruct) {
        items.push({
          id: "save-active-here",
          label: `Save "${activeConstruct.name}" Here...`,
          icon: <Save className="w-3.5 h-3.5" />,
          onSelect: () => {
            setSaveModalTarget({
              open: true,
              constructId: activeConstruct.id,
              initialFolder: entry.relPath,
            });
          },
        });
      }
      items.push(
        {
          id: "rename-folder",
          label: "Rename Folder",
          icon: <Pencil className="w-3.5 h-3.5" />,
          separatorBefore: true,
          onSelect: () => {
            setRenamingEntry({ relPath: entry.relPath, kind: "directory" });
            setRenameDraft(entry.name);
          },
        },
        {
          id: "delete-folder",
          label: "Delete Folder...",
          icon: <Trash2 className="w-3.5 h-3.5" />,
          danger: true,
          onSelect: () => setDeleteTarget(entry),
        },
      );
      return items;
    }

    // File entry actions
    if (entry.isBenchFile) {
      return [
        {
          id: "open-bench",
          label: "Load Project Bench",
          icon: <Layers className="w-3.5 h-3.5" />,
          onSelect: () => void handleOpenFile(entry),
        },
        {
          id: "duplicate-file",
          label: "Duplicate File",
          icon: <Copy className="w-3.5 h-3.5" />,
          separatorBefore: true,
          onSelect: () => void duplicateDiskVaultFile(entry.relPath),
        },
        {
          id: "rename-file",
          label: "Rename File",
          icon: <Pencil className="w-3.5 h-3.5" />,
          onSelect: () => {
            setRenamingEntry({ relPath: entry.relPath, kind: "file" });
            setRenameDraft(entry.name);
          },
        },
        {
          id: "delete-file",
          label: "Delete File...",
          icon: <Trash2 className="w-3.5 h-3.5" />,
          danger: true,
          separatorBefore: true,
          onSelect: () => setDeleteTarget(entry),
        },
      ];
    }

    if (entry.isTraceFile) {
      return [
        {
          id: "verify-trace",
          label: "Verify Against Active Plasmid",
          icon: <Activity className="w-3.5 h-3.5" />,
          onSelect: () => void handleOpenFile(entry),
        },
        {
          id: "duplicate-file",
          label: "Duplicate File",
          icon: <Copy className="w-3.5 h-3.5" />,
          separatorBefore: true,
          onSelect: () => void duplicateDiskVaultFile(entry.relPath),
        },
        {
          id: "rename-file",
          label: "Rename File",
          icon: <Pencil className="w-3.5 h-3.5" />,
          onSelect: () => {
            setRenamingEntry({ relPath: entry.relPath, kind: "file" });
            setRenameDraft(entry.name);
          },
        },
        {
          id: "delete-file",
          label: "Delete File...",
          icon: <Trash2 className="w-3.5 h-3.5" />,
          danger: true,
          separatorBefore: true,
          onSelect: () => setDeleteTarget(entry),
        },
      ];
    }

    const openCid = openConstructIdByPath.get(entry.relPath);
    const isUnsaved = Boolean(openCid && unsavedSet.has(openCid));
    const items: ContextMenuItem[] = [
      {
        id: "open-file",
        label: openCid ? "Switch to Tab" : "Open Construct",
        icon: <Dna className="w-3.5 h-3.5" />,
        onSelect: () => void handleOpenFile(entry),
      },
    ];
    if (isUnsaved && openCid) {
      items.push(
        {
          id: "save-file",
          label: "Save Changes to Disk",
          icon: <Save className="w-3.5 h-3.5" />,
          shortcut: "Ctrl+S",
          onSelect: () => void saveConstructToDiskVault(openCid),
        },
        {
          id: "revert-file",
          label: "Revert from Disk",
          icon: <RotateCcw className="w-3.5 h-3.5" />,
          onSelect: () => void revertConstructFromDisk(openCid),
        },
      );
    }
    items.push(
      {
        id: "duplicate-file",
        label: "Duplicate File",
        icon: <Copy className="w-3.5 h-3.5" />,
        separatorBefore: true,
        onSelect: () => void duplicateDiskVaultFile(entry.relPath),
      },
      {
        id: "rename-file",
        label: "Rename File",
        icon: <Pencil className="w-3.5 h-3.5" />,
        onSelect: () => {
          setRenamingEntry({ relPath: entry.relPath, kind: "file" });
          setRenameDraft(entry.name);
        },
      },
      {
        id: "delete-file",
        label: "Delete File...",
        icon: <Trash2 className="w-3.5 h-3.5" />,
        danger: true,
        separatorBefore: true,
        onSelect: () => setDeleteTarget(entry),
      },
    );
    return items;
  }, [
    contextMenu,
    activeConstruct,
    openConstructIdByPath,
    unsavedSet,
    saveConstructToDiskVault,
    revertConstructFromDisk,
    duplicateDiskVaultFile,
  ]);

  const renderNode = (node: DiskVaultEntry, depth: number): React.ReactNode => {
    const padLeft = 8 + depth * 14;
    const isRenaming = renamingEntry?.relPath === node.relPath;

    if (node.kind === "directory") {
      const isExpanded =
        query.trim().length > 0 ||
        Boolean(expandedDirs[node.relPath]) ||
        newFolderParent === node.relPath;
      const childCount = countConstructFilesInTree(node.children ?? []);

      const isDropTarget = dragOverFolderPath === node.relPath;

      return (
        <div key={node.relPath}>
          <div
            style={{ paddingLeft: `${padLeft}px` }}
            onDragOver={(e) => {
              if (!hasConstructDrag(e.dataTransfer)) return;
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = "copy";
              if (dragOverFolderPath !== node.relPath) {
                setDragOverFolderPath(node.relPath);
                scheduleHoverExpand(node.relPath);
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                clearHoverExpandTimer();
                setDragOverFolderPath((cur) => (cur === node.relPath ? null : cur));
              }
            }}
            onDrop={(e) => handleDropConstructOnFolder(e, node.relPath)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu({ x: e.clientX, y: e.clientY, entry: node });
            }}
            className={`group pr-1.5 py-1 rounded-md flex items-center gap-1.5 text-xs font-medium transition-colors ${
              isDropTarget
                ? t.isDark
                  ? "bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400"
                  : "bg-emerald-50 text-emerald-900 ring-1 ring-emerald-500"
                : t.isDark
                  ? "text-slate-200 hover:bg-white/[0.05]"
                  : "text-slate-800 hover:bg-slate-100"
            }`}
          >
            {isRenaming ? (
              <div className="flex-1 flex items-center gap-1.5 min-w-0">
                <Folder
                  className={`w-3.5 h-3.5 shrink-0 ${
                    t.isDark ? "text-amber-300" : "text-amber-600"
                  }`}
                />
                <input
                  type="text"
                  autoFocus
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => void handleCommitRename()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleCommitRename();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setRenamingEntry(null);
                    }
                  }}
                  aria-label={`Rename folder ${node.name}`}
                  className={`flex-1 min-w-0 rounded border px-1.5 py-0.5 text-xs outline-none ${t.inputBg}`}
                />
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => toggleDir(node.relPath)}
                  className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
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
                  {isDropTarget ? (
                    <span className="px-1.5 py-0.2 rounded bg-emerald-600 text-white text-[9.5px] font-semibold shrink-0">
                      Save here
                    </span>
                  ) : (
                    <span
                      className={`text-[10px] font-mono shrink-0 ${
                        t.isDark ? "text-slate-500" : "text-slate-400"
                      }`}
                    >
                      {childCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedDirs((prev) => ({ ...prev, [node.relPath]: true }));
                    setNewFolderParent(node.relPath);
                    setNewFolderName("");
                  }}
                  title={`New subfolder inside ${node.name}`}
                  aria-label={`New subfolder inside ${node.name}`}
                  className={`p-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer ${
                    t.isDark
                      ? "text-slate-400 hover:bg-white/10 hover:text-slate-100"
                      : "text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                >
                  <FolderPlus className="w-3 h-3" />
                </button>
              </>
            )}
          </div>

          {isExpanded && newFolderParent === node.relPath && (
            <form
              onSubmit={(e) => void handleCommitNewFolder(e)}
              style={{ paddingLeft: `${padLeft + 18}px` }}
              className="pr-2 py-1 flex items-center gap-1"
            >
              <FolderPlus
                className={`w-3.5 h-3.5 shrink-0 ${
                  t.isDark ? "text-amber-300" : "text-amber-600"
                }`}
              />
              <input
                type="text"
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setNewFolderParent(null);
                  }
                }}
                placeholder="New subfolder name..."
                className={`flex-1 min-w-0 rounded border px-1.5 py-0.5 text-xs outline-none ${t.inputBg}`}
              />
              <button
                type="submit"
                disabled={!newFolderName.trim()}
                className="px-1.5 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-[10px] font-semibold cursor-pointer"
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => setNewFolderParent(null)}
                aria-label="Cancel new subfolder"
                className={`p-0.5 rounded cursor-pointer ${t.textMuted}`}
              >
                <X className="w-3 h-3" />
              </button>
            </form>
          )}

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
      node.ext === "pstash-bench.json"
        ? "bench"
        : node.ext === "pstash.json"
          ? "pstash"
          : (node.ext ?? "");

    const parentFolder = node.relPath.includes("/")
      ? node.relPath.slice(0, node.relPath.lastIndexOf("/"))
      : "";

    return (
      <div
        key={node.relPath}
        draggable={!isRenaming && !node.isBenchFile}
        onDragStart={(e) => {
          if (isRenaming || node.isBenchFile) return;
          setDiskFileDragData(e.dataTransfer, node.relPath, node.name);
        }}
        onDragOver={(e) => {
          if (!hasConstructDrag(e.dataTransfer)) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "copy";
          if (dragOverFolderPath !== parentFolder) {
            clearHoverExpandTimer();
            setDragOverFolderPath(parentFolder);
          }
        }}
        onDrop={(e) => handleDropConstructOnFolder(e, parentFolder)}
        style={{ paddingLeft: `${padLeft + 6}px` }}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY, entry: node });
        }}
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
        {isRenaming ? (
          <div className="flex-1 flex items-center gap-1.5 min-w-0">
            <Dna className="w-3.5 h-3.5 shrink-0 opacity-70" />
            <input
              type="text"
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={() => void handleCommitRename()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleCommitRename();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setRenamingEntry(null);
                }
              }}
              aria-label={`Rename file ${node.name}`}
              className={`flex-1 min-w-0 rounded border px-1.5 py-0.5 text-xs font-mono outline-none ${t.inputBg}`}
            />
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void handleOpenFile(node)}
              disabled={isOpening}
              title={
                node.isBenchFile
                  ? `${node.relPath} · Click to load Project Bench · Right-click for actions`
                  : node.isTraceFile
                    ? `${node.relPath} · Click to verify or drag onto Verify / Make Contig`
                    : `${node.relPath}${
                        isUnsaved ? " · Unsaved changes (Ctrl+S to save)" : ""
                      } · Drag onto Verify to align · Right-click for actions`
              }
              className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
            >
              {node.isBenchFile ? (
                <Layers
                  className={`w-3.5 h-3.5 shrink-0 ${
                    t.isDark ? "text-amber-300" : "text-amber-600"
                  }`}
                />
              ) : node.isTraceFile ? (
                <Activity
                  className={`w-3.5 h-3.5 shrink-0 ${
                    t.isDark ? "text-fuchsia-300" : "text-fuchsia-600"
                  }`}
                />
              ) : node.ext === "dna" ||
              node.ext === "gb" ||
              node.ext === "gbk" ||
              node.ext === "ape" ? (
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
          </>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Connected Folder Header (also a drop target for saving into folder root) */}
      <div
        onDragOver={(e) => {
          if (!hasConstructDrag(e.dataTransfer)) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "copy";
          if (dragOverFolderPath !== "") {
            clearHoverExpandTimer();
            setDragOverFolderPath("");
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragOverFolderPath((cur) => (cur === "" ? null : cur));
          }
        }}
        onDrop={(e) => handleDropConstructOnFolder(e, "")}
        className={`shrink-0 px-3 py-2 border-b space-y-2 transition-colors ${t.borderSubtle} ${
          dragOverFolderPath === ""
            ? t.isDark
              ? "bg-emerald-500/15 ring-1 ring-inset ring-emerald-400/60"
              : "bg-emerald-50 ring-1 ring-inset ring-emerald-400"
            : ""
        }`}
      >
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
              onClick={() => {
                setNewFolderParent("");
                setNewFolderName("");
              }}
              title="New project subfolder at root"
              aria-label="New project subfolder"
              className={`p-1 rounded transition-colors cursor-pointer ${
                t.isDark
                  ? "text-slate-400 hover:bg-white/[0.08] hover:text-amber-300"
                  : "text-slate-500 hover:bg-slate-200/70 hover:text-amber-700"
              }`}
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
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

        {/* Inline New Root Subfolder Form */}
        {newFolderParent === "" && (
          <form
            onSubmit={(e) => void handleCommitNewFolder(e)}
            className="flex items-center gap-1"
          >
            <FolderPlus
              className={`w-3.5 h-3.5 shrink-0 ${
                t.isDark ? "text-amber-300" : "text-amber-600"
              }`}
            />
            <input
              type="text"
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setNewFolderParent(null);
                }
              }}
              placeholder="New project folder name..."
              className={`flex-1 min-w-0 rounded border px-2 py-1 text-xs outline-none ${t.inputBg}`}
            />
            <button
              type="submit"
              disabled={!newFolderName.trim()}
              className="px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-[10.5px] font-semibold cursor-pointer"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setNewFolderParent(null)}
              aria-label="Cancel new folder"
              className={`p-1 rounded cursor-pointer ${t.textMuted}`}
            >
              <X className="w-3 h-3" />
            </button>
          </form>
        )}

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

        {/* Quick Save-to-Folder prompt when active construct is unfiled (e.g. new Gibson assembly) */}
        {activeIsUnfiled && activeConstruct && (
          <button
            type="button"
            onClick={() =>
              setSaveModalTarget({
                open: true,
                constructId: activeConstruct.id,
                initialFolder: "",
              })
            }
            className={`w-full rounded-lg border px-2.5 py-1.5 text-[11px] font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
              t.isDark
                ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20"
                : "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
            }`}
          >
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <Save className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Save &ldquo;{activeConstruct.name}&rdquo; to folder...
              </span>
            </span>
          </button>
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
            data-app-undo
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

      {/* Scrollable Collapsible Project Folder Tree (drop on empty area saves to folder root) */}
      <div
        onDragOver={(e) => {
          if (!hasConstructDrag(e.dataTransfer)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          if (dragOverFolderPath !== "") {
            clearHoverExpandTimer();
            setDragOverFolderPath("");
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            clearHoverExpandTimer();
            setDragOverFolderPath(null);
          }
        }}
        onDrop={(e) => handleDropConstructOnFolder(e, "")}
        className={`flex-1 min-h-0 overflow-y-auto px-2 py-2 space-y-0.5 transition-colors ${
          dragOverFolderPath === ""
            ? t.isDark
              ? "bg-emerald-500/[0.06] ring-1 ring-inset ring-emerald-400/40"
              : "bg-emerald-50/60 ring-1 ring-inset ring-emerald-300"
            : ""
        }`}
      >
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

      {/* Right-Click Context Menu for Folders & Files */}
      <ContextMenu
        isOpen={Boolean(contextMenu)}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        items={contextMenuItems}
        isDark={t.isDark}
        ariaLabel="Folder vault actions"
        onClose={() => setContextMenu(null)}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title={
          deleteTarget?.kind === "directory"
            ? `Delete folder "${deleteTarget.name}"?`
            : `Delete file "${deleteTarget?.name ?? ""}"?`
        }
        description={
          deleteTarget?.kind === "directory"
            ? `This permanently deletes the folder "${deleteTarget.relPath}" and all files inside it from your disk.`
            : `This permanently deletes "${deleteTarget?.relPath ?? ""}" from your disk.`
        }
        details={
          deleteTarget?.kind === "directory"
            ? [
                `Contains ${countConstructFilesInTree(deleteTarget.children ?? [])} plasmid file(s)`,
                "This action cannot be undone by pStash (check OS/cloud trash if using OneDrive/Dropbox).",
              ]
            : undefined
        }
        confirmLabel={deleteTarget?.kind === "directory" ? "Delete Folder" : "Delete File"}
        danger
        isDark={t.isDark}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          const target = deleteTarget;
          setDeleteTarget(null);
          void deleteDiskVaultEntry(target.relPath, target.kind);
        }}
      />

      {/* Unsaved-edits guard before opening a disk Project Bench */}
      <ConfirmModal
        isOpen={Boolean(pendingBenchPath)}
        title={`Load project bench "${pendingBenchPath?.split("/").pop() ?? ""}"?`}
        description="Loading a project bench replaces the current Scratchpad. You have unsaved edits on disk-backed files that will be discarded if you continue."
        confirmLabel="Discard Edits & Load Bench"
        danger
        isDark={t.isDark}
        onCancel={() => setPendingBenchPath(null)}
        onConfirm={() => {
          if (!pendingBenchPath) return;
          const relPath = pendingBenchPath;
          setPendingBenchPath(null);
          setOpeningPath(relPath);
          void openDiskBenchFile(relPath).finally(() => setOpeningPath(null));
        }}
      />

      {/* Save Construct to Project Subfolder Modal */}
      <SaveToFolderModal
        isOpen={saveModalTarget.open}
        construct={
          (saveModalTarget.constructId
            ? constructs.find((c) => c.id === saveModalTarget.constructId)
            : null) ?? activeConstruct
        }
        initialFolderRelPath={saveModalTarget.initialFolder}
        isDark={t.isDark}
        onClose={() =>
          setSaveModalTarget({ open: false, constructId: null, initialFolder: "" })
        }
      />
    </div>
  );
};
