import React, { useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  Dna,
  FileUp,
  Folder,
  FolderOpen,
  Layers,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  buildCodonTableFromConstruct,
  buildCodonTableFromGenBankOrFasta,
  formatCodonTableAsKazusa,
  parseCodonUsageTableText,
  type BuiltGenomeCodonTableResult,
  type GenomeCodonTableMode,
  type ParsedCodonTableResult,
} from "@pstash/bio-core";
import {
  type CustomCodonTableProfile,
  makeShortOrganismLabel,
} from "../../lib/custom-codon-tables";
import {
  type DiskVaultEntry,
  filterDiskVaultTree,
  getActiveDiskVaultAdapter,
} from "../../lib/disk-vault";
import { useWorkbenchStore } from "../../store/workbench-store";
import { useModalFocusTrap } from "../common";
import { getPanelPalette, copyToClipboard } from "./panelTheme";

export interface CustomCodonTableModalProps {
  isOpen: boolean;
  theme: "dark" | "light";
  savedProfiles: readonly CustomCodonTableProfile[];
  onSaveProfile: (profile: CustomCodonTableProfile) => void;
  onDeleteProfile: (id: string) => void;
  onClose: () => void;
}

type ModalTab = "paste" | "genome" | "saved";
type FilePickerTab = "disk" | "folder" | "scratchpad";

const GENETIC_CODE_OPTIONS: Array<{ id: number; label: string }> = [
  { id: 11, label: "Table 11 — Bacterial, Archaeal & Plant Plastid" },
  { id: 1, label: "Table 1 — Standard (Eukaryotes)" },
  { id: 4, label: "Table 4 — Mycoplasma / Spiroplasma (TGA=Trp)" },
  { id: 2, label: "Table 2 — Vertebrate Mitochondrial" },
  { id: 3, label: "Table 3 — Yeast Mitochondrial" },
];

export const CustomCodonTableModal: React.FC<CustomCodonTableModalProps> = ({
  isOpen,
  theme,
  savedProfiles,
  onSaveProfile,
  onDeleteProfile,
  onClose,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useModalFocusTrap(isOpen, dialogRef, onClose);

  const constructs = useWorkbenchStore((s) => s.constructs);
  const diskVaultMode = useWorkbenchStore((s) => s.diskVaultMode);
  const diskVaultName = useWorkbenchStore((s) => s.diskVaultName);
  const diskVaultTree = useWorkbenchStore((s) => s.diskVaultTree);

  const [tab, setTab] = useState<ModalTab>("paste");
  const [organismName, setOrganismName] = useState("");
  const [geneticCode, setGeneticCode] = useState<number>(11);

  // Paste tab state
  const [pasteText, setPasteText] = useState("");

  // Genome / HEG-DB tab state
  const [genomeMode, setGenomeMode] = useState<GenomeCodonTableMode>("heg");
  const [iterativeHeg, setIterativeHeg] = useState(true);
  const [filePickerTab, setFilePickerTab] = useState<FilePickerTab>(
    diskVaultMode ? "folder" : "disk",
  );
  const [folderQuery, setFolderQuery] = useState("");
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [sourceFileLabel, setSourceFileLabel] = useState<string>("");
  const [sourceFileText, setSourceFileText] = useState<string>("");
  const [sourceConstructId, setSourceConstructId] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);

  // Saved tab copy feedback
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const p = getPanelPalette(theme);
  const isDark = theme === "dark";

  const parsedPaste = useMemo<
    { ok: true; data: ParsedCodonTableResult } | { ok: false; error: string } | null
  >(() => {
    if (!pasteText.trim()) return null;
    try {
      const data = parseCodonUsageTableText(pasteText, {
        displayName: organismName.trim() || undefined,
        geneticCode,
      });
      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Could not parse codon table.",
      };
    }
  }, [pasteText, organismName, geneticCode]);

  const builtGenome = useMemo<
    { ok: true; data: BuiltGenomeCodonTableResult } | { ok: false; error: string } | null
  >(() => {
    if (!sourceFileText && !sourceConstructId) return null;
    try {
      const displayName =
        organismName.trim() ||
        sourceFileLabel.replace(/\.[^.]+$/, "") ||
        "Custom Bacterium";
      if (sourceConstructId) {
        const c = constructs.find((x) => x.id === sourceConstructId);
        if (!c) return { ok: false, error: "Selected construct is no longer open." };
        const data = buildCodonTableFromConstruct(c, {
          displayName,
          geneticCode,
          mode: genomeMode,
          iterativeHeg,
        });
        return { ok: true, data };
      }
      const data = buildCodonTableFromGenBankOrFasta(sourceFileText, {
        displayName,
        geneticCode,
        mode: genomeMode,
        iterativeHeg,
      });
      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Could not extract CDSs.",
      };
    }
  }, [
    sourceFileText,
    sourceConstructId,
    constructs,
    organismName,
    sourceFileLabel,
    geneticCode,
    genomeMode,
    iterativeHeg,
  ]);

  const filteredTree = useMemo(
    () => filterDiskVaultTree(diskVaultTree, folderQuery),
    [diskVaultTree, folderQuery],
  );

  const dnaConstructs = useMemo(
    () =>
      constructs.filter(
        (c) => c.moleculeType !== "protein" && c.sequence.length >= 90,
      ),
    [constructs],
  );

  if (!isOpen || typeof document === "undefined") return null;

  const handleExternalFile = async (file: File) => {
    setLoadErr(null);
    setBusyMsg(`Reading ${file.name}...`);
    try {
      const text = await file.text();
      setSourceConstructId(null);
      setSourceFileText(text);
      setSourceFileLabel(file.name);
      if (!organismName.trim()) {
        setOrganismName(file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
      }
    } catch (err) {
      setLoadErr(err instanceof Error ? err.message : `Failed to read ${file.name}`);
    } finally {
      setBusyMsg(null);
    }
  };

  const handlePickDiskEntry = async (entry: DiskVaultEntry) => {
    const adapter = getActiveDiskVaultAdapter();
    if (!adapter) return;
    setLoadErr(null);
    setBusyMsg(`Reading ${entry.name}...`);
    try {
      const bytes = await adapter.readFile(entry.relPath);
      const text = new TextDecoder("utf-8").decode(bytes);
      setSourceConstructId(null);
      setSourceFileText(text);
      setSourceFileLabel(entry.name);
      if (!organismName.trim()) {
        setOrganismName(entry.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
      }
    } catch (err) {
      setLoadErr(err instanceof Error ? err.message : `Could not read ${entry.name}`);
    } finally {
      setBusyMsg(null);
    }
  };

  const handleSaveFromPaste = () => {
    if (!parsedPaste || !parsedPaste.ok) return;
    const finalName = organismName.trim() || parsedPaste.data.table.displayName;
    const slug = finalName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 28);
    const id = `custom:${slug || "org"}_${Date.now().toString(36).slice(-4)}`;
    const profile: CustomCodonTableProfile = {
      id,
      name: finalName,
      shortLabel: makeShortOrganismLabel(finalName),
      sourceKind: "kazusa",
      sourceNote: `${parsedPaste.data.formatDetected.toUpperCase()} (${parsedPaste.data.codonsParsed}/64 codons)`,
      table: {
        ...parsedPaste.data.table,
        organism: id,
        displayName: finalName,
        geneticCode,
      },
      stats: parsedPaste.data.stats,
      createdAt: new Date().toISOString(),
    };
    onSaveProfile(profile);
    onClose();
  };

  const handleSaveFromGenome = () => {
    if (!builtGenome || !builtGenome.ok) return;
    const baseName =
      organismName.trim() ||
      sourceFileLabel.replace(/\.[^.]+$/, "") ||
      "Custom Bacterium";
    const suffix = builtGenome.data.modeUsed === "heg" ? " (HEG)" : "";
    const finalName = baseName.endsWith("(HEG)") ? baseName : `${baseName}${suffix}`;
    const slug = finalName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 28);
    const id = `custom:${slug || "org"}_${Date.now().toString(36).slice(-4)}`;
    const profile: CustomCodonTableProfile = {
      id,
      name: finalName,
      shortLabel: makeShortOrganismLabel(baseName),
      sourceKind:
        builtGenome.data.modeUsed === "heg" ? "genome_heg" : "genome_whole",
      sourceNote:
        builtGenome.data.modeUsed === "heg"
          ? `HEG-DB (${builtGenome.data.usedCdsCount}/${builtGenome.data.validCdsCount} CDSs, ${builtGenome.data.ribosomalSeedCount} ribo)`
          : `Whole CDS (${builtGenome.data.usedCdsCount} CDSs)`,
      table: {
        ...builtGenome.data.table,
        organism: id,
        displayName: finalName,
        geneticCode,
      },
      stats: builtGenome.data.stats,
      createdAt: new Date().toISOString(),
    };
    onSaveProfile(profile);
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[96] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`w-full max-w-[680px] max-h-[88vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden cg-modal-in ${
          isDark
            ? "bg-[#111520] border-white/15 text-slate-100"
            : "bg-white border-slate-200 text-slate-900"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".gb,.gbk,.genbank,.fa,.fasta,.fna,.ffn,.txt"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleExternalFile(f);
            e.target.value = "";
          }}
        />

        {/* Header */}
        <div
          className={`shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b ${
            isDark ? "border-white/10 bg-[#161B29]" : "border-slate-200 bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                isDark
                  ? "bg-indigo-500/20 text-indigo-300"
                  : "bg-indigo-100 text-indigo-700"
              }`}
            >
              <Database className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm font-semibold truncate">
                Custom Organism Codon Table (URV / HEG-DB Builder)
              </h2>
              <p className={`text-[11px] truncate ${p.textMuted}`}>
                Import any Kazusa/CoCoPUTs table or compute a ribosomal HEG table from a genome .gbk/.fasta
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close custom organism modal"
            className={`p-1.5 rounded-lg cursor-pointer ${p.buttonGhost}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div
          className={`shrink-0 px-4 pt-3 pb-2 border-b flex flex-wrap items-center gap-1.5 ${
            isDark ? "border-white/10" : "border-slate-200"
          }`}
        >
          {(
            [
              ["paste", "Paste Kazusa / CoCoPUTs"],
              ["genome", "Build from Genome / HEG-DB"],
              ["saved", `Saved Organisms (${savedProfiles.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                tab === id ? p.chipActive : p.chipInactive
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {tab !== "saved" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className={`mb-1 block text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}>
                  Organism Name
                </label>
                <input
                  type="text"
                  value={organismName}
                  onChange={(e) => setOrganismName(e.target.value)}
                  placeholder="e.g. Lacticaseibacillus rhamnosus GG"
                  className={`w-full rounded-md px-2.5 py-1.5 text-xs ${p.input}`}
                />
              </div>
              <div>
                <label className={`mb-1 block text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}>
                  NCBI Genetic Code
                </label>
                <select
                  value={geneticCode}
                  onChange={(e) => setGeneticCode(Number(e.target.value))}
                  className={`w-full rounded-md px-2.5 py-1.5 text-xs ${p.input}`}
                >
                  {GENETIC_CODE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* TAB 1: Paste Kazusa / CoCoPUTs / EMBOSS / URV */}
          {tab === "paste" && (
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className={`text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}>
                    Codon Usage Table Text
                  </label>
                  <span className={`text-[10.5px] ${p.textMuted}`}>
                    Supports Kazusa, CoCoPUTs TSV/CSV, EMBOSS .cut, URV, or CODON FREQ
                  </span>
                </div>
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={8}
                  placeholder={`Paste directly from Kazusa (showcodon.cgi), CoCoPUTs, or EMBOSS:\nUUU F 0.76 36.0 ( 24012)  UCU S 0.26 17.0 ( 11332)  UAU Y 0.79 27.7 ( 18514)  UGU C 0.78  3.5 (  2366)\n...`}
                  className={`w-full rounded-lg p-2.5 font-mono text-[11px] leading-relaxed ${p.input}`}
                />
              </div>

              {parsedPaste && !parsedPaste.ok && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    isDark
                      ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  {parsedPaste.error}
                </div>
              )}

              {parsedPaste && parsedPaste.ok && (
                <div
                  className={`rounded-xl border p-3 space-y-2 ${
                    isDark
                      ? "border-emerald-500/30 bg-emerald-500/[0.07]"
                      : "border-emerald-200 bg-emerald-50/70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                    <span className={isDark ? "text-emerald-300" : "text-emerald-800"}>
                      Parsed {parsedPaste.data.codonsParsed}/64 codons ({parsedPaste.data.formatDetected.toUpperCase()})
                    </span>
                    <span className="font-mono text-[11px]">
                      Suggested GC window: {parsedPaste.data.stats.suggestedMinGc}–{parsedPaste.data.stats.suggestedMaxGc}%
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 font-mono text-[11px]">
                    <div className={`rounded-md px-2 py-1 ${isDark ? "bg-black/25" : "bg-white"}`}>
                      <div className={`text-[10px] ${p.textMuted}`}>Overall GC</div>
                      <div className="font-bold">{parsedPaste.data.stats.gcPercent.toFixed(1)}%</div>
                    </div>
                    <div className={`rounded-md px-2 py-1 ${isDark ? "bg-black/25" : "bg-white"}`}>
                      <div className={`text-[10px] ${p.textMuted}`}>GC1</div>
                      <div className="font-bold">{parsedPaste.data.stats.gc1.toFixed(1)}%</div>
                    </div>
                    <div className={`rounded-md px-2 py-1 ${isDark ? "bg-black/25" : "bg-white"}`}>
                      <div className={`text-[10px] ${p.textMuted}`}>GC2</div>
                      <div className="font-bold">{parsedPaste.data.stats.gc2.toFixed(1)}%</div>
                    </div>
                    <div className={`rounded-md px-2 py-1 ${isDark ? "bg-black/25" : "bg-white"}`}>
                      <div className={`text-[10px] ${p.textMuted}`}>GC3 (wobble)</div>
                      <div className="font-bold">{parsedPaste.data.stats.gc3.toFixed(1)}%</div>
                    </div>
                  </div>
                  {parsedPaste.data.warnings.map((w, i) => (
                    <p key={i} className={`text-[11px] ${p.textMuted}`}>
                      {w}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Build from Genome / CDS File (URV HEG-DB style) */}
          {tab === "genome" && (
            <div className="space-y-3">
              {/* Reference Set Mode: HEG / Ribosomal vs Whole Genome */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setGenomeMode("heg")}
                  className={`rounded-xl border p-2.5 text-left cursor-pointer transition-colors ${
                    genomeMode === "heg"
                      ? isDark
                        ? "border-indigo-400/70 bg-indigo-500/15"
                        : "border-indigo-500 bg-indigo-50"
                      : isDark
                        ? "border-white/10 bg-white/[0.02] hover:bg-white/[0.05]"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                    HEG / Ribosomal Set (URV HEG-DB)
                  </div>
                  <p className={`mt-1 text-[11px] leading-snug ${p.textMuted}`}>
                    Extracts ribosomal proteins (rps/rpl/rpm, EF-Tu) &amp; runs iterative CAI convergence for maximal expression.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setGenomeMode("whole")}
                  className={`rounded-xl border p-2.5 text-left cursor-pointer transition-colors ${
                    genomeMode === "whole"
                      ? isDark
                        ? "border-indigo-400/70 bg-indigo-500/15"
                        : "border-indigo-500 bg-indigo-50"
                      : isDark
                        ? "border-white/10 bg-white/[0.02] hover:bg-white/[0.05]"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <Dna className="w-3.5 h-3.5 text-emerald-400" />
                    All Genome CDSs (Whole Genome)
                  </div>
                  <p className={`mt-1 text-[11px] leading-snug ${p.textMuted}`}>
                    Counts every valid coding sequence in the file. Safer baseline for slow growers or hard-to-fold proteins.
                  </p>
                </button>
              </div>

              {genomeMode === "heg" && (
                <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={iterativeHeg}
                    onChange={(e) => setIterativeHeg(e.target.checked)}
                    className="accent-indigo-600 cursor-pointer"
                  />
                  <span>
                    Run Puigbò iterative CAI refinement (top 5% HEGs when &ge;80 CDSs; uncheck for ribosomal proteins only)
                  </span>
                </label>
              )}

              {/* Source Picker (External Disk / Project Folder / Open Scratchpad) */}
              <div
                className={`rounded-xl border overflow-hidden ${
                  isDark ? "border-white/10 bg-white/[0.02]" : "border-slate-200 bg-slate-50/60"
                }`}
              >
                <div
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 border-b ${
                    isDark ? "border-white/10" : "border-slate-200"
                  }`}
                >
                  <div className="flex items-center gap-1">
                    {(
                      [
                        ["disk", "External File", FileUp],
                        ["folder", "Project Folder", FolderOpen],
                        ["scratchpad", "Scratchpad", Layers],
                      ] as const
                    ).map(([id, label, Icon]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setFilePickerTab(id)}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer ${
                          filePickerTab === id ? p.chipActive : p.chipInactive
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        {label}
                      </button>
                    ))}
                  </div>
                  {sourceFileLabel && (
                    <span className="text-[11px] font-mono truncate max-w-[200px] text-emerald-400">
                      Loaded: {sourceFileLabel}
                    </span>
                  )}
                </div>

                <div className="p-2.5 max-h-44 overflow-y-auto">
                  {filePickerTab === "disk" && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className={`w-full rounded-lg border-2 border-dashed py-5 text-center cursor-pointer transition-colors ${
                        isDark
                          ? "border-white/15 hover:border-indigo-400/50 bg-white/[0.02]"
                          : "border-slate-300 hover:border-indigo-400 bg-white"
                      }`}
                    >
                      <FileUp className={`w-5 h-5 mx-auto mb-1 ${p.textMuted}`} />
                      <div className="text-xs font-medium">
                        Choose a bacterial genome GenBank (.gbk/.gb) or CDS multi-FASTA (.ffn/.fna/.fasta)
                      </div>
                      <div className={`mt-0.5 text-[10.5px] ${p.textMuted}`}>
                        Tip: Download any species&apos; annotated GenBank or `cds_from_genomic.fna` from NCBI RefSeq
                      </div>
                    </button>
                  )}

                  {filePickerTab === "folder" && (
                    !diskVaultMode ? (
                      <p className={`py-4 text-center text-xs ${p.textMuted}`}>
                        No project folder connected. Use External File or connect a folder in the sidebar.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          value={folderQuery}
                          onChange={(e) => setFolderQuery(e.target.value)}
                          placeholder={`Filter ${diskVaultName ?? "folder"} (.gbk, .fasta)...`}
                          className={`w-full rounded-md px-2 py-1 text-xs ${p.input}`}
                        />
                        {filteredTree.length === 0 ? (
                          <p className={`py-3 text-center text-xs ${p.textMuted}`}>
                            No matching files found.
                          </p>
                        ) : (
                          (() => {
                            const renderNode = (
                              node: DiskVaultEntry,
                              depth: number,
                            ): React.ReactNode => {
                              if (node.isBenchFile || node.isTraceFile) return null;
                              const pad = 4 + depth * 12;
                              if (node.kind === "directory") {
                                const exp =
                                  folderQuery.trim().length > 0 ||
                                  Boolean(expandedDirs[node.relPath]);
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
                                      style={{ paddingLeft: `${pad}px` }}
                                      className={`w-full py-1 pr-2 rounded flex items-center gap-1.5 text-left text-xs cursor-pointer ${
                                        isDark
                                          ? "hover:bg-white/[0.06]"
                                          : "hover:bg-slate-200/70"
                                      }`}
                                    >
                                      {exp ? (
                                        <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
                                      ) : (
                                        <ChevronRight className="w-3 h-3 opacity-60 shrink-0" />
                                      )}
                                      <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                      <span className="truncate">{node.name}</span>
                                    </button>
                                    {exp &&
                                      node.children?.map((c) => renderNode(c, depth + 1))}
                                  </div>
                                );
                              }
                              return (
                                <button
                                  key={node.relPath}
                                  type="button"
                                  onClick={() => void handlePickDiskEntry(node)}
                                  style={{ paddingLeft: `${pad + 12}px` }}
                                  className={`w-full py-1 pr-2 rounded flex items-center gap-1.5 text-left text-xs cursor-pointer ${
                                    isDark
                                      ? "hover:bg-indigo-500/20"
                                      : "hover:bg-indigo-50"
                                  }`}
                                >
                                  <Dna className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                                  <span className="truncate">{node.name}</span>
                                </button>
                              );
                            };
                            return filteredTree.map((n) => renderNode(n, 0));
                          })()
                        )}
                      </div>
                    )
                  )}

                  {filePickerTab === "scratchpad" && (
                    dnaConstructs.length === 0 ? (
                      <p className={`py-4 text-center text-xs ${p.textMuted}`}>
                        No DNA constructs open in the Scratchpad.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {dnaConstructs.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setSourceFileText("");
                              setSourceConstructId(c.id);
                              setSourceFileLabel(c.name);
                              if (!organismName.trim()) setOrganismName(c.name);
                            }}
                            className={`w-full rounded-md border px-2.5 py-1.5 text-left flex items-center justify-between gap-2 text-xs cursor-pointer ${
                              sourceConstructId === c.id
                                ? isDark
                                  ? "border-indigo-400 bg-indigo-500/20"
                                  : "border-indigo-500 bg-indigo-50"
                                : isDark
                                  ? "border-white/10 hover:bg-white/[0.05]"
                                  : "border-slate-200 bg-white hover:bg-slate-50"
                            }`}
                          >
                            <span className="truncate font-medium">{c.name}</span>
                            <span className={`font-mono text-[10.5px] shrink-0 ${p.textMuted}`}>
                              {c.features.filter((f) => f.type === "CDS").length} CDS · {c.sequence.length.toLocaleString()} bp
                            </span>
                          </button>
                        ))}
                      </div>
                    )
                  )}
                </div>
              </div>

              {(busyMsg || loadErr) && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    loadErr
                      ? isDark
                        ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                        : "border-rose-200 bg-rose-50 text-rose-700"
                      : isDark
                        ? "border-indigo-500/30 bg-indigo-500/10 text-indigo-200"
                        : "border-indigo-200 bg-indigo-50 text-indigo-700"
                  }`}
                >
                  {loadErr ?? busyMsg}
                </div>
              )}

              {builtGenome && !builtGenome.ok && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    isDark
                      ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  {builtGenome.error}
                </div>
              )}

              {builtGenome && builtGenome.ok && (
                <div
                  className={`rounded-xl border p-3 space-y-2 ${
                    isDark
                      ? "border-emerald-500/30 bg-emerald-500/[0.07]"
                      : "border-emerald-200 bg-emerald-50/70"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                    <span className={isDark ? "text-emerald-300" : "text-emerald-800"}>
                      Built {builtGenome.data.modeUsed === "heg" ? "HEG-DB" : "Whole-CDS"} table from{" "}
                      {builtGenome.data.usedCdsCount.toLocaleString()} / {builtGenome.data.validCdsCount.toLocaleString()} CDSs
                      {builtGenome.data.ribosomalSeedCount > 0
                        ? ` (${builtGenome.data.ribosomalSeedCount} ribosomal seeds)`
                        : ""}
                    </span>
                    <span className="font-mono text-[11px]">
                      {builtGenome.data.stats.totalCodons.toLocaleString()} codons
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 font-mono text-[11px]">
                    <div className={`rounded-md px-2 py-1 ${isDark ? "bg-black/25" : "bg-white"}`}>
                      <div className={`text-[10px] ${p.textMuted}`}>Overall GC</div>
                      <div className="font-bold">{builtGenome.data.stats.gcPercent.toFixed(1)}%</div>
                    </div>
                    <div className={`rounded-md px-2 py-1 ${isDark ? "bg-black/25" : "bg-white"}`}>
                      <div className={`text-[10px] ${p.textMuted}`}>GC1</div>
                      <div className="font-bold">{builtGenome.data.stats.gc1.toFixed(1)}%</div>
                    </div>
                    <div className={`rounded-md px-2 py-1 ${isDark ? "bg-black/25" : "bg-white"}`}>
                      <div className={`text-[10px] ${p.textMuted}`}>GC2</div>
                      <div className="font-bold">{builtGenome.data.stats.gc2.toFixed(1)}%</div>
                    </div>
                    <div className={`rounded-md px-2 py-1 ${isDark ? "bg-black/25" : "bg-white"}`}>
                      <div className={`text-[10px] ${p.textMuted}`}>GC3</div>
                      <div className="font-bold">{builtGenome.data.stats.gc3.toFixed(1)}%</div>
                    </div>
                  </div>
                  {builtGenome.data.warnings.map((w, i) => (
                    <p key={i} className={`text-[11px] ${p.textMuted}`}>
                      {w}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Manage Saved Custom Organisms */}
          {tab === "saved" && (
            savedProfiles.length === 0 ? (
              <div className={`py-8 text-center text-xs ${p.textMuted}`}>
                No custom organisms saved yet. Import a Kazusa/CoCoPUTs table or build one from a genome .gbk/.fasta!
              </div>
            ) : (
              <div className="space-y-2">
                {savedProfiles.map((prof) => (
                  <div
                    key={prof.id}
                    className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                      isDark
                        ? "border-white/10 bg-white/[0.03]"
                        : "border-slate-200 bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold flex items-center gap-1.5">
                        <span className="truncate">{prof.name}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-mono ${p.badgeNeutral}`}
                        >
                          Code {prof.table.geneticCode}
                        </span>
                      </div>
                      <div className={`mt-0.5 text-[11px] font-mono ${p.textMuted}`}>
                        {prof.sourceNote} · GC {prof.stats.gcPercent.toFixed(1)}% (GC3 {prof.stats.gc3.toFixed(1)}%)
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await copyToClipboard(formatCodonTableAsKazusa(prof.table));
                          setCopiedId(prof.id);
                          setTimeout(() => setCopiedId(null), 1500);
                        }}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] cursor-pointer ${p.buttonSecondary}`}
                        title="Copy codon table in Kazusa format"
                      >
                        {copiedId === prof.id ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        {copiedId === prof.id ? "Copied" : "Kazusa"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteProfile(prof.id)}
                        aria-label={`Delete ${prof.name}`}
                        className={`p-1.5 rounded-md cursor-pointer ${
                          isDark
                            ? "text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                            : "text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </div>

        {/* Footer */}
        <div
          className={`shrink-0 px-4 py-3 border-t flex items-center justify-end gap-2 ${
            isDark ? "border-white/10 bg-[#141926]" : "border-slate-200 bg-slate-50"
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${p.buttonSecondary}`}
          >
            {tab === "saved" ? "Done" : "Cancel"}
          </button>
          {tab === "paste" && (
            <button
              type="button"
              disabled={!parsedPaste || !parsedPaste.ok}
              onClick={handleSaveFromPaste}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${p.buttonPrimary}`}
            >
              Save &amp; Use Organism
            </button>
          )}
          {tab === "genome" && (
            <button
              type="button"
              disabled={!builtGenome || !builtGenome.ok}
              onClick={handleSaveFromGenome}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${p.buttonPrimary}`}
            >
              Save &amp; Use Organism
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
