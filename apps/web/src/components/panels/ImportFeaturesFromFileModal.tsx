import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronRight,
  Dna,
  FileUp,
  Folder,
  FolderOpen,
  Layers,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  parseMultipleConstructs,
  type Construct,
} from "@pstash/bio-core";
import {
  type DiskVaultEntry,
  countConstructFilesInTree,
  filterDiskVaultTree,
  getActiveDiskVaultAdapter,
} from "../../lib/disk-vault";
import { useWorkbenchStore } from "../../store/workbench-store";
import { useModalFocusTrap } from "../common";

export interface ImportFeaturesFromFileModalProps {
  isOpen: boolean;
  isDark: boolean;
  targetConstruct: Construct;
  onClose: () => void;
  onSelectSourceConstruct: (source: Construct, minIdentity: number) => void;
}

type SourceTab = "scratchpad" | "folder" | "external";

const ACCEPT_SOURCE_FILES =
  ".dna,.gb,.gbk,.gbff,.ape,.embl,.emb,.gff,.gff3,.xdna,.pstash.json,.json";

/**
 * Keeps only supported construct files (excludes `.pstash-bench.json` and raw sequencing traces)
 * and directories that contain at least one construct file.
 */
function pruneNonConstructNodes(
  entries: readonly DiskVaultEntry[],
): DiskVaultEntry[] {
  const out: DiskVaultEntry[] = [];
  for (const node of entries) {
    if (node.kind === "file") {
      if (node.isConstructFile) out.push(node);
    } else {
      const prunedChildren = pruneNonConstructNodes(node.children ?? []);
      if (prunedChildren.length > 0) {
        out.push({ ...node, children: prunedChildren });
      }
    }
  }
  return out;
}

export const ImportFeaturesFromFileModal: React.FC<
  ImportFeaturesFromFileModalProps
> = ({ isOpen, isDark, targetConstruct, onClose, onSelectSourceConstruct }) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  useModalFocusTrap(isOpen, dialogRef, onClose);

  const constructs = useWorkbenchStore((s) => s.constructs);
  const diskVaultMode = useWorkbenchStore((s) => s.diskVaultMode);
  const diskVaultName = useWorkbenchStore((s) => s.diskVaultName);
  const diskVaultTree = useWorkbenchStore((s) => s.diskVaultTree);

  const [tab, setTab] = useState<SourceTab>("scratchpad");
  const [query, setQuery] = useState("");
  const [minIdentity, setMinIdentity] = useState(0.95);
  const [loadingPath, setLoadingPath] = useState<string | null>(null);
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const scratchpadSources = useMemo(
    () =>
      constructs.filter(
        (c) =>
          c.id !== targetConstruct.id &&
          c.moleculeType !== "protein" &&
          c.features.length > 0,
      ),
    [constructs, targetConstruct.id],
  );

  const constructTree = useMemo(
    () => pruneNonConstructNodes(diskVaultTree),
    [diskVaultTree],
  );
  const totalFolderConstructs = useMemo(
    () => countConstructFilesInTree(constructTree),
    [constructTree],
  );

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    setErrorMsg(null);
    setLoadingPath(null);
    setExpandedDirs({});
    if (scratchpadSources.length > 0) {
      setTab("scratchpad");
    } else if (diskVaultMode && totalFolderConstructs > 0) {
      setTab("folder");
    } else {
      setTab("external");
    }
  }, [isOpen, scratchpadSources.length, diskVaultMode, totalFolderConstructs]);

  const filteredScratchpad = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return scratchpadSources;
    return scratchpadSources.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.features.some((f) => f.name.toLowerCase().includes(q)),
    );
  }, [scratchpadSources, query]);

  const filteredFolderTree = useMemo(
    () => filterDiskVaultTree(constructTree, query),
    [constructTree, query],
  );

  const toggleDir = (relPath: string) => {
    setExpandedDirs((prev) => ({ ...prev, [relPath]: !prev[relPath] }));
  };

  if (!isOpen || typeof document === "undefined") return null;

  const handlePickDiskFile = async (entry: DiskVaultEntry) => {
    const adapter = getActiveDiskVaultAdapter();
    if (!adapter) {
      setErrorMsg("Project folder is not connected.");
      return;
    }
    setErrorMsg(null);
    setLoadingPath(entry.relPath);
    try {
      const bytes = await adapter.readFile(entry.relPath);
      const parsed = parseMultipleConstructs(bytes, entry.name);
      const withFeatures = parsed.find((c) => c.features.length > 0) ?? parsed[0];
      if (!withFeatures) {
        setErrorMsg(`No readable plasmid record found in "${entry.name}".`);
        return;
      }
      if (withFeatures.features.length === 0) {
        setErrorMsg(`"${entry.name}" has no annotated features to transfer.`);
        return;
      }
      onSelectSourceConstruct(withFeatures, minIdentity);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : `Could not read "${entry.name}".`,
      );
    } finally {
      setLoadingPath(null);
    }
  };

  const handleExternalFile = async (file: File) => {
    setErrorMsg(null);
    setLoadingPath(file.name);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const parsed = parseMultipleConstructs(bytes, file.name);
      const withFeatures = parsed.find((c) => c.features.length > 0) ?? parsed[0];
      if (!withFeatures) {
        setErrorMsg(`No readable plasmid record found in "${file.name}".`);
        return;
      }
      if (withFeatures.features.length === 0) {
        setErrorMsg(`"${file.name}" has no annotated features to transfer.`);
        return;
      }
      onSelectSourceConstruct(withFeatures, minIdentity);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : `Failed to parse "${file.name}".`,
      );
    } finally {
      setLoadingPath(null);
    }
  };

  const mutedText = isDark ? "text-slate-400" : "text-slate-600";
  const inputClass = isDark
    ? "bg-[#0B0D12] border border-white/15 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
    : "bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none";

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`w-full max-w-xl h-[min(560px,84vh)] rounded-2xl border shadow-2xl overflow-hidden flex flex-col cg-modal-in ${
          isDark
            ? "bg-[#141824] border-white/15 text-slate-100"
            : "bg-white border-slate-200 text-slate-900"
        }`}
      >
        {/* Header */}
        <div
          className={`shrink-0 flex items-center justify-between px-5 py-3.5 border-b ${
            isDark ? "border-white/10" : "border-slate-200"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                isDark
                  ? "bg-indigo-500/15 text-indigo-300"
                  : "bg-indigo-100 text-indigo-700"
              }`}
            >
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm font-semibold truncate">
                Import Features from File — {targetConstruct.name}
              </h2>
              <p className={`text-[11px] mt-0.5 ${mutedText}`}>
                Pick an annotated plasmid to transfer matching features (circular &amp; rev-comp aware).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import features modal"
            className={`p-1.5 rounded-lg cursor-pointer ${
              isDark
                ? "text-slate-400 hover:bg-white/10 hover:text-slate-100"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source Tabs */}
        <div
          className={`shrink-0 px-5 pt-3 pb-2 border-b space-y-2.5 ${
            isDark ? "border-white/[0.08]" : "border-slate-100"
          }`}
        >
          <div
            className={`grid grid-cols-3 gap-1 rounded-lg p-1 text-xs font-medium ${
              isDark ? "bg-white/[0.05]" : "bg-slate-100"
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setTab("scratchpad");
                setErrorMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 transition-colors cursor-pointer ${
                tab === "scratchpad"
                  ? isDark
                    ? "bg-indigo-500/25 text-indigo-100"
                    : "bg-white text-indigo-700 shadow-xs"
                  : mutedText
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>Scratchpad ({scratchpadSources.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("folder");
                setErrorMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 transition-colors cursor-pointer ${
                tab === "folder"
                  ? isDark
                    ? "bg-indigo-500/25 text-indigo-100"
                    : "bg-white text-indigo-700 shadow-xs"
                  : mutedText
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5 shrink-0" />
              <span>
                Folder{diskVaultMode ? ` (${totalFolderConstructs})` : ""}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("external");
                setErrorMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 transition-colors cursor-pointer ${
                tab === "external"
                  ? isDark
                    ? "bg-indigo-500/25 text-indigo-100"
                    : "bg-white text-indigo-700 shadow-xs"
                  : mutedText
              }`}
            >
              <FileUp className="w-3.5 h-3.5 shrink-0" />
              <span>External File</span>
            </button>
          </div>

          {tab !== "external" && (
            <div className="relative">
              <Search
                className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${mutedText}`}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  tab === "scratchpad"
                    ? "Filter open plasmids or feature names..."
                    : `Filter files in ${diskVaultName ?? "folder"}...`
                }
                className={`w-full h-8 pl-8 pr-2.5 rounded-lg text-xs ${inputClass}`}
              />
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3 space-y-2">
          {errorMsg && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                isDark
                  ? "border-rose-500/35 bg-rose-500/10 text-rose-200"
                  : "border-rose-200 bg-rose-50 text-rose-800"
              }`}
            >
              {errorMsg}
            </div>
          )}

          {tab === "scratchpad" &&
            (filteredScratchpad.length === 0 ? (
              <div className={`py-10 text-center text-xs ${mutedText}`}>
                {scratchpadSources.length === 0
                  ? "No other annotated plasmids are currently open in the Scratchpad. Switch to Folder or External File."
                  : `No open plasmids matching "${query}".`}
              </div>
            ) : (
              <ul className="space-y-1.5">
                {filteredScratchpad.map((src) => (
                  <li key={src.id}>
                    <button
                      type="button"
                      onClick={() => onSelectSourceConstruct(src, minIdentity)}
                      className={`w-full rounded-lg border px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isDark
                          ? "border-white/10 bg-white/[0.03] hover:border-indigo-400/50 hover:bg-indigo-500/10"
                          : "border-slate-200 bg-slate-50/70 hover:border-indigo-400 hover:bg-indigo-50/60"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Dna
                          className={`w-4 h-4 shrink-0 ${
                            isDark ? "text-cyan-400" : "text-cyan-700"
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">
                            {src.name}
                          </div>
                          <div className={`text-[11px] font-mono ${mutedText}`}>
                            {src.sequence.length.toLocaleString()} bp ·{" "}
                            {src.features.length} feature
                            {src.features.length === 1 ? "" : "s"}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-medium ${
                          isDark
                            ? "bg-indigo-500/20 text-indigo-200"
                            : "bg-indigo-100 text-indigo-800"
                        }`}
                      >
                        Scan →
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ))}

          {tab === "folder" &&
            (!diskVaultMode ? (
              <div className={`py-10 text-center text-xs ${mutedText}`}>
                No local project folder is connected. Connect a folder in the left sidebar or use External File.
              </div>
            ) : filteredFolderTree.length === 0 ? (
              <div className={`py-10 text-center text-xs ${mutedText}`}>
                {totalFolderConstructs === 0
                  ? "No supported plasmid files found in your connected folder."
                  : `No folders or plasmid files matching "${query}".`}
              </div>
            ) : (
              <div className="space-y-0.5">
                {(() => {
                  const renderFolderNode = (
                    node: DiskVaultEntry,
                    depth: number,
                  ): React.ReactNode => {
                    const padLeft = 8 + depth * 16;
                    if (node.kind === "directory") {
                      const isExpanded =
                        query.trim().length > 0 ||
                        Boolean(expandedDirs[node.relPath]);
                      const childCount = countConstructFilesInTree(
                        node.children ?? [],
                      );
                      return (
                        <div key={node.relPath}>
                          <button
                            type="button"
                            onClick={() => toggleDir(node.relPath)}
                            style={{ paddingLeft: `${padLeft}px` }}
                            className={`w-full pr-2.5 py-1.5 rounded-md flex items-center gap-1.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                              isDark
                                ? "text-slate-200 hover:bg-white/[0.06]"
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
                                  isDark ? "text-amber-300" : "text-amber-600"
                                }`}
                              />
                            ) : (
                              <Folder
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isDark
                                    ? "text-amber-300/85"
                                    : "text-amber-600/85"
                                }`}
                              />
                            )}
                            <span className="truncate flex-1">{node.name}</span>
                            <span
                              className={`text-[10px] font-mono shrink-0 ${
                                isDark ? "text-slate-500" : "text-slate-400"
                              }`}
                            >
                              {childCount}
                            </span>
                          </button>
                          {isExpanded &&
                            node.children &&
                            node.children.length > 0 && (
                              <div className="space-y-0.5">
                                {node.children.map((child) =>
                                  renderFolderNode(child, depth + 1),
                                )}
                              </div>
                            )}
                        </div>
                      );
                    }

                    const isBusy = loadingPath === node.relPath;
                    const shortExt =
                      node.ext === "pstash.json" ? "pstash" : (node.ext ?? "");
                    return (
                      <button
                        key={node.relPath}
                        type="button"
                        disabled={Boolean(loadingPath)}
                        onClick={() => void handlePickDiskFile(node)}
                        style={{ paddingLeft: `${padLeft + 14}px` }}
                        title={node.relPath}
                        className={`group w-full pr-2.5 py-1.5 rounded-md flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer disabled:opacity-50 ${
                          isDark
                            ? "text-slate-200 hover:bg-indigo-500/15"
                            : "text-slate-800 hover:bg-indigo-50"
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0 flex-1">
                          <Dna
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isDark ? "text-cyan-400/85" : "text-cyan-700"
                            }`}
                          />
                          <span className="truncate">{node.name}</span>
                          {shortExt && (
                            <span
                              className={`px-1 py-0.2 rounded border text-[9.5px] font-mono uppercase shrink-0 ${
                                isDark
                                  ? "bg-white/[0.06] text-slate-300 border-white/10"
                                  : "bg-slate-100 text-slate-600 border-slate-200"
                              }`}
                            >
                              {shortExt}
                            </span>
                          )}
                        </span>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-opacity ${
                            isBusy
                              ? "opacity-100"
                              : "opacity-60 group-hover:opacity-100"
                          } ${
                            isDark
                              ? "bg-indigo-500/20 text-indigo-200"
                              : "bg-indigo-100 text-indigo-800"
                          }`}
                        >
                          {isBusy ? "Reading..." : "Scan →"}
                        </span>
                      </button>
                    );
                  };
                  return filteredFolderTree.map((node) =>
                    renderFolderNode(node, 0),
                  );
                })()}
              </div>
            ))}

          {tab === "external" && (
            <div className="py-4">
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPT_SOURCE_FILES}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleExternalFile(file);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={Boolean(loadingPath)}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleExternalFile(file);
                }}
                className={`w-full rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors cursor-pointer ${
                  isDragging
                    ? "border-indigo-400 bg-indigo-500/15"
                    : isDark
                      ? "border-white/15 bg-white/[0.02] hover:border-indigo-400/50 hover:bg-white/[0.04]"
                      : "border-slate-300 bg-slate-50 hover:border-indigo-400 hover:bg-indigo-50/40"
                }`}
              >
                <FileUp className={`w-6 h-6 mx-auto mb-2 ${mutedText}`} />
                <div className="text-xs font-semibold">
                  {loadingPath
                    ? `Reading ${loadingPath}...`
                    : "Drop or click to choose a plasmid file"}
                </div>
                <p className={`mt-1 text-[11px] ${mutedText}`}>
                  Supports SnapGene (.dna), GenBank (.gb/.gbk), ApE (.ape), EMBL, GFF3, and pStash (.pstash.json)
                </p>
              </button>
            </div>
          )}
        </div>

        {/* Footer: Identity Threshold & Cancel */}
        <div
          className={`shrink-0 flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t ${
            isDark ? "border-white/10 bg-white/[0.02]" : "border-slate-200 bg-slate-50/80"
          }`}
        >
          <div className="flex items-center gap-2 text-xs">
            <span className={mutedText}>Min identity:</span>
            <div className="flex items-center gap-1">
              {[1.0, 0.95, 0.9, 0.85].map((val) => {
                const active = Math.abs(minIdentity - val) < 0.001;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setMinIdentity(val)}
                    className={`rounded px-2 py-0.5 font-mono text-[11px] transition-colors cursor-pointer ${
                      active
                        ? "bg-indigo-600 text-white font-semibold"
                        : isDark
                          ? "bg-white/[0.06] text-slate-300 hover:bg-white/12"
                          : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {Math.round(val * 100)}%
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
              isDark
                ? "text-slate-300 hover:bg-white/10"
                : "text-slate-700 hover:bg-slate-200/70"
            }`}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
