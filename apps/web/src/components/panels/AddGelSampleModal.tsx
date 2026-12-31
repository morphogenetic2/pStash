import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Dna,
  FileUp,
  FlaskConical,
  Folder,
  FolderOpen,
  Layers,
  Plus,
  Search,
  X,
} from "lucide-react";
import {
  parseMultipleConstructs,
  resolveEnzymes,
  type Construct,
} from "@pstash/bio-core";
import { ENZYME_SETS, REBASE_ENZYME_MAP } from "@pstash/bio-data";
import {
  type DiskVaultEntry,
  countConstructFilesInTree,
  filterDiskVaultTree,
  getActiveDiskVaultAdapter,
} from "../../lib/disk-vault";
import { useWorkbenchStore } from "../../store/workbench-store";
import { useModalFocusTrap } from "../common";

export interface AddGelSampleSelection {
  constructs: Construct[];
  kind: "undigested" | "digest";
  enzymes: string[];
}

export interface AddGelSampleModalProps {
  isOpen: boolean;
  isDark: boolean;
  onClose: () => void;
  onAddSamples: (selection: AddGelSampleSelection) => void;
}

type SourceTab = "scratchpad" | "folder" | "external";

const ACCEPT_SAMPLE_FILES =
  ".dna,.gb,.gbk,.gbff,.ape,.fa,.fasta,.fna,.fas,.embl,.emb,.gff,.gff3,.xdna,.pstash.json,.json";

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

function parseEnzymeInputList(raw: string): {
  canonical: string[];
  unknown: string[];
} {
  const parts = raw
    .split(/[+,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const canonical: string[] = [];
  const unknown: string[] = [];
  for (const token of parts) {
    const exact = REBASE_ENZYME_MAP[token];
    const resolved = exact ? [exact] : resolveEnzymes([token]);
    if (resolved.length > 0) {
      if (!canonical.includes(resolved[0].name)) {
        canonical.push(resolved[0].name);
      }
    } else {
      unknown.push(token);
    }
  }
  return { canonical, unknown };
}

export const AddGelSampleModal: React.FC<AddGelSampleModalProps> = ({
  isOpen,
  isDark,
  onClose,
  onAddSamples,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  useModalFocusTrap(isOpen, dialogRef, onClose);

  const constructs = useWorkbenchStore((s) => s.constructs);
  const openTabIds = useWorkbenchStore((s) => s.openTabIds);
  const diskVaultMode = useWorkbenchStore((s) => s.diskVaultMode);
  const diskVaultName = useWorkbenchStore((s) => s.diskVaultName);
  const diskVaultTree = useWorkbenchStore((s) => s.diskVaultTree);

  const [tab, setTab] = useState<SourceTab>("scratchpad");
  const [query, setQuery] = useState("");
  const [selectedConstructIds, setSelectedConstructIds] = useState<Set<string>>(
    new Set(),
  );
  const [selectedDiskPaths, setSelectedDiskPaths] = useState<Set<string>>(
    new Set(),
  );
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [sampleKind, setSampleKind] = useState<"undigested" | "digest">(
    "undigested",
  );
  const [enzymeInput, setEnzymeInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const openTabSet = useMemo(() => new Set(openTabIds), [openTabIds]);

  const dnaConstructs = useMemo(
    () =>
      constructs
        .filter((c) => c.moleculeType !== "protein" && c.sequence.length > 0)
        .sort((a, b) => {
          const aOpen = openTabSet.has(a.id) ? 0 : 1;
          const bOpen = openTabSet.has(b.id) ? 0 : 1;
          if (aOpen !== bOpen) return aOpen - bOpen;
          return a.name.localeCompare(b.name);
        }),
    [constructs, openTabSet],
  );

  const constructTree = useMemo(
    () => pruneNonConstructNodes(diskVaultTree),
    [diskVaultTree],
  );
  const totalFolderFiles = useMemo(
    () => countConstructFilesInTree(constructTree),
    [constructTree],
  );

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    setSelectedConstructIds(new Set());
    setSelectedDiskPaths(new Set());
    setExpandedDirs({});
    setErrorMsg(null);
    setBusy(false);
    if (dnaConstructs.length > 0) {
      setTab("scratchpad");
    } else if (diskVaultMode && totalFolderFiles > 0) {
      setTab("folder");
    } else {
      setTab("external");
    }
  }, [isOpen, dnaConstructs.length, diskVaultMode, totalFolderFiles]);

  const filteredScratchpad = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return dnaConstructs;
    return dnaConstructs.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.topology.toLowerCase().includes(q),
    );
  }, [dnaConstructs, query]);

  const filteredFolderTree = useMemo(
    () => filterDiskVaultTree(constructTree, query),
    [constructTree, query],
  );

  if (!isOpen || typeof document === "undefined") return null;

  const resolveTreatment = (): {
    ok: boolean;
    kind: "undigested" | "digest";
    enzymes: string[];
  } => {
    if (sampleKind === "undigested") {
      return { ok: true, kind: "undigested", enzymes: [] };
    }
    const { canonical, unknown } = parseEnzymeInputList(enzymeInput);
    if (unknown.length > 0) {
      setErrorMsg(`Unrecognized enzyme(s): ${unknown.join(", ")}`);
      return { ok: false, kind: "digest", enzymes: [] };
    }
    if (canonical.length === 0) {
      setErrorMsg("Enter at least one restriction enzyme (or switch to Uncut).");
      return { ok: false, kind: "digest", enzymes: [] };
    }
    return { ok: true, kind: "digest", enzymes: canonical };
  };

  const toggleScratchpadId = (id: string) => {
    setSelectedConstructIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleDiskPath = (relPath: string) => {
    setSelectedDiskPaths((prev) => {
      const next = new Set(prev);
      if (next.has(relPath)) next.delete(relPath);
      else next.add(relPath);
      return next;
    });
  };

  const handleConfirmSelected = async () => {
    setErrorMsg(null);
    const treatment = resolveTreatment();
    if (!treatment.ok) return;

    const chosen: Construct[] = [];

    // 1. Collect checked Scratchpad constructs
    for (const c of dnaConstructs) {
      if (selectedConstructIds.has(c.id)) {
        chosen.push(c);
      }
    }

    // 2. Read checked Folder Tree files
    if (selectedDiskPaths.size > 0) {
      const adapter = getActiveDiskVaultAdapter();
      if (!adapter) {
        setErrorMsg("Project folder is not connected.");
        return;
      }
      setBusy(true);
      try {
        for (const relPath of selectedDiskPaths) {
          const bytes = await adapter.readFile(relPath);
          const fileName = relPath.split("/").pop() || relPath;
          const parsed = parseMultipleConstructs(bytes, fileName).filter(
            (c) => c.moleculeType !== "protein" && c.sequence.length > 0,
          );
          chosen.push(...parsed);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Could not read selected folder file(s).",
        );
        setBusy(false);
        return;
      } finally {
        setBusy(false);
      }
    }

    if (chosen.length === 0) {
      setErrorMsg("Select at least one plasmid or sequence to add as a gel lane.");
      return;
    }

    onAddSamples({
      constructs: chosen,
      kind: treatment.kind,
      enzymes: treatment.enzymes,
    });
    onClose();
  };

  const handleExternalFiles = async (fileList: FileList | File[]) => {
    setErrorMsg(null);
    const treatment = resolveTreatment();
    if (!treatment.ok) return;

    const files = Array.from(fileList);
    if (files.length === 0) return;
    setBusy(true);
    try {
      const parsedAll: Construct[] = [];
      for (const file of files) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const parsed = parseMultipleConstructs(bytes, file.name).filter(
          (c) => c.moleculeType !== "protein" && c.sequence.length > 0,
        );
        parsedAll.push(...parsed);
      }
      if (parsedAll.length === 0) {
        setErrorMsg("No readable DNA sequences found in the selected file(s).");
        return;
      }
      onAddSamples({
        constructs: parsedAll,
        kind: treatment.kind,
        enzymes: treatment.enzymes,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to parse selected file(s).",
      );
    } finally {
      setBusy(false);
    }
  };

  const totalSelected = selectedConstructIds.size + selectedDiskPaths.size;
  const mutedText = isDark ? "text-slate-400" : "text-slate-600";
  const inputClass = isDark
    ? "bg-[#0B0D12] border border-white/15 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
    : "bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none";

  return createPortal(
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`w-full max-w-xl h-[min(600px,86vh)] rounded-2xl border shadow-2xl overflow-hidden flex flex-col cg-modal-in ${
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
                  ? "bg-cyan-500/15 text-cyan-300"
                  : "bg-cyan-100 text-cyan-800"
              }`}
            >
              <FlaskConical className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm font-semibold truncate">
                Load Samples into Gel Lanes
              </h2>
              <p className={`text-[11px] mt-0.5 ${mutedText}`}>
                Compare plasmids, PCR products, or sequencing clones side-by-side (multi-select supported).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add gel sample modal"
            className={`p-1.5 rounded-lg cursor-pointer ${
              isDark
                ? "text-slate-400 hover:bg-white/10 hover:text-slate-100"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Treatment selector (Uncut vs Restriction Digest) */}
        <div
          className={`shrink-0 px-5 py-2.5 border-b flex flex-wrap items-center gap-2 ${
            isDark
              ? "border-white/[0.08] bg-white/[0.02]"
              : "border-slate-100 bg-slate-50/70"
          }`}
        >
          <span className={`text-[11px] font-medium ${mutedText}`}>Run as:</span>
          <div
            className={`inline-flex rounded-lg p-0.5 text-[11px] font-medium ${
              isDark ? "bg-white/[0.06]" : "bg-slate-200/70"
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setSampleKind("undigested");
                setErrorMsg(null);
              }}
              className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${
                sampleKind === "undigested"
                  ? "bg-indigo-600 text-white"
                  : mutedText
              }`}
            >
              Uncut / PCR
            </button>
            <button
              type="button"
              onClick={() => {
                setSampleKind("digest");
                setErrorMsg(null);
              }}
              className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${
                sampleKind === "digest"
                  ? "bg-indigo-600 text-white"
                  : mutedText
              }`}
            >
              Digest with
            </button>
          </div>
          {sampleKind === "digest" && (
            <div className="flex-1 min-w-[160px]">
              <input
                type="text"
                list="pstash-gel-sample-enzymes"
                value={enzymeInput}
                onChange={(e) => {
                  setEnzymeInput(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="e.g. EcoRI + HindIII"
                aria-label="Enzymes to digest selected samples"
                className={`w-full h-7 rounded-md px-2 text-xs ${inputClass}`}
              />
              <datalist id="pstash-gel-sample-enzymes">
                {ENZYME_SETS.common.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
          )}
        </div>

        {/* Source Tabs + Filter */}
        <div
          className={`shrink-0 px-5 pt-3 pb-2 border-b space-y-2 ${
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
              onClick={() => setTab("scratchpad")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 transition-colors cursor-pointer ${
                tab === "scratchpad"
                  ? isDark
                    ? "bg-indigo-500/25 text-indigo-100"
                    : "bg-white text-indigo-700 shadow-xs"
                  : mutedText
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>
                Open / Scratch ({dnaConstructs.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab("folder")}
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
                Folder{diskVaultMode ? ` (${totalFolderFiles})` : ""}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab("external")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 transition-colors cursor-pointer ${
                tab === "external"
                  ? isDark
                    ? "bg-indigo-500/25 text-indigo-100"
                    : "bg-white text-indigo-700 shadow-xs"
                  : mutedText
              }`}
            >
              <FileUp className="w-3.5 h-3.5 shrink-0" />
              <span>External Files</span>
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
                    ? "Filter open tabs & scratchpad constructs..."
                    : `Filter folders & files in ${diskVaultName ?? "folder"}...`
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
              role="alert"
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
                No DNA constructs available in Scratchpad.
              </div>
            ) : (
              <ul className="space-y-1">
                {filteredScratchpad.map((c) => {
                  const checked = selectedConstructIds.has(c.id);
                  const isOpenTab = openTabSet.has(c.id);
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => toggleScratchpadId(c.id)}
                        className={`w-full rounded-lg border px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          checked
                            ? isDark
                              ? "border-indigo-400/60 bg-indigo-500/15"
                              : "border-indigo-400 bg-indigo-50"
                            : isDark
                              ? "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
                              : "border-slate-200 bg-slate-50/60 hover:bg-slate-100"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? "bg-indigo-600 border-indigo-500 text-white"
                                : isDark
                                  ? "border-white/25 bg-black/20"
                                  : "border-slate-300 bg-white"
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <Dna
                            className={`w-3.5 h-3.5 shrink-0 ${
                              c.topology === "circular"
                                ? isDark
                                  ? "text-cyan-400"
                                  : "text-cyan-700"
                                : isDark
                                  ? "text-amber-400"
                                  : "text-amber-700"
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate flex items-center gap-1.5">
                              <span className="truncate">{c.name}</span>
                              {isOpenTab && (
                                <span
                                  className={`px-1 py-0.2 rounded text-[9.5px] font-normal shrink-0 ${
                                    isDark
                                      ? "bg-white/10 text-slate-300"
                                      : "bg-slate-200 text-slate-700"
                                  }`}
                                >
                                  tab
                                </span>
                              )}
                            </div>
                            <div className={`text-[11px] font-mono ${mutedText}`}>
                              {c.sequence.length.toLocaleString()} bp · {c.topology}
                            </div>
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ))}

          {tab === "folder" &&
            (!diskVaultMode ? (
              <div className={`py-10 text-center text-xs ${mutedText}`}>
                No local project folder is connected. Connect a folder in the left sidebar or use External Files.
              </div>
            ) : filteredFolderTree.length === 0 ? (
              <div className={`py-10 text-center text-xs ${mutedText}`}>
                {totalFolderFiles === 0
                  ? "No supported DNA files found in your connected folder."
                  : `No folders or files matching "${query}".`}
              </div>
            ) : (
              <div className="space-y-0.5">
                {(() => {
                  const renderNode = (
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
                            onClick={() =>
                              setExpandedDirs((prev) => ({
                                ...prev,
                                [node.relPath]: !prev[node.relPath],
                              }))
                            }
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
                                  renderNode(child, depth + 1),
                                )}
                              </div>
                            )}
                        </div>
                      );
                    }

                    const checked = selectedDiskPaths.has(node.relPath);
                    const shortExt =
                      node.ext === "pstash.json" ? "pstash" : (node.ext ?? "");
                    return (
                      <button
                        key={node.relPath}
                        type="button"
                        onClick={() => toggleDiskPath(node.relPath)}
                        style={{ paddingLeft: `${padLeft + 14}px` }}
                        title={node.relPath}
                        className={`w-full pr-2.5 py-1.5 rounded-md flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                          checked
                            ? isDark
                              ? "bg-indigo-500/20 text-indigo-100"
                              : "bg-indigo-50 text-indigo-900"
                            : isDark
                              ? "text-slate-200 hover:bg-white/[0.06]"
                              : "text-slate-800 hover:bg-slate-100"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0 flex-1">
                          <span
                            className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? "bg-indigo-600 border-indigo-500 text-white"
                                : isDark
                                  ? "border-white/25 bg-black/20"
                                  : "border-slate-300 bg-white"
                            }`}
                          >
                            {checked && <Check className="w-2.5 h-2.5" />}
                          </span>
                          <Dna
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isDark ? "text-cyan-400/85" : "text-cyan-700"
                            }`}
                          />
                          <span className="truncate">{node.name}</span>
                        </span>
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
                      </button>
                    );
                  };
                  return filteredFolderTree.map((n) => renderNode(n, 0));
                })()}
              </div>
            ))}

          {tab === "external" && (
            <div className="py-4">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPT_SAMPLE_FILES}
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void handleExternalFiles(e.target.files);
                  }
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer.files?.length) {
                    void handleExternalFiles(e.dataTransfer.files);
                  }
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
                  {busy
                    ? "Loading sequences..."
                    : "Drop or browse one or more sequence files"}
                </div>
                <p className={`mt-1 text-[11px] ${mutedText}`}>
                  Supports .dna, .gb/.gbk, .ape, .fasta/.fa, .embl, .gff3, and .pstash.json
                </p>
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={`shrink-0 flex items-center justify-between gap-2 px-5 py-3 border-t ${
            isDark
              ? "border-white/10 bg-white/[0.02]"
              : "border-slate-200 bg-slate-50/80"
          }`}
        >
          <span className={`text-xs font-mono ${mutedText}`}>
            {totalSelected > 0
              ? `${totalSelected} selected`
              : tab === "external"
                ? "Pick files above to add immediately"
                : "Check 1 or more sequences to load"}
          </span>
          <div className="flex items-center gap-2">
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
            {tab !== "external" && (
              <button
                type="button"
                disabled={totalSelected === 0 || busy}
                onClick={() => void handleConfirmSelected()}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {busy
                  ? "Loading..."
                  : `Add ${totalSelected > 0 ? totalSelected : ""} Lane${totalSelected === 1 ? "" : "s"}`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
