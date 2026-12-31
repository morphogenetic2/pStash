import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Dna,
  FileUp,
  Folder,
  FolderOpen,
  Layers,
  Link2,
  Maximize2,
  Minimize2,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  alignSampleToReference,
  reverseComplement,
  translateDna,
  type AlignmentDiffEvent,
  type Construct,
  type ProjectedAlignmentFeature,
  type ReferenceAlignmentResult,
  type ReferenceAlignmentSampleInput,
} from "@pstash/bio-core";
import {
  type DiskVaultEntry,
  filterDiskVaultTree,
  getActiveDiskVaultAdapter,
} from "../../lib/disk-vault";
import {
  extractDroppedSequenceFiles,
  hasInternalSequenceDrag,
} from "../../lib/internal-dnd";
import {
  constructToAlignmentSample,
  parseFilesToAlignmentSamples,
} from "../../lib/alignment-samples";
import { useWorkbenchStore } from "../../store/workbench-store";
import { useModalFocusTrap } from "../common";
import { getFeatureBarStyle, getPanelPalette } from "./panelTheme";

export interface AlignmentStudioModalProps {
  isOpen: boolean;
  theme: "dark" | "light";
  /** Ground-truth reference plasmid (already includes manual translations in `features`) */
  reference: Construct;
  /** Optional initial samples pre-loaded from Verify panel */
  initialSamples?: readonly ReferenceAlignmentSampleInput[];
  onAttachAlignments?: (results: ReferenceAlignmentResult[]) => void;
  onSelectRangeOnPlasmid?: (start: number, end: number) => void;
  onClose: () => void;
}

type DiffFilter = "all" | "substitution" | "indel" | "structural" | "coding";
type PickerTab = "scratchpad" | "folder" | "external";

const COL_WIDTH_PX = 14;
const OVERSCAN_COLS = 24;
const ACCEPT_ALIGN_FILES =
  ".ab1,.abi,.fsa,.scf,.ztr,.fastq,.fq,.fastq.gz,.fq.gz,.fasta,.fa,.fna,.fas,.gbk,.gb,.gbff,.dna,.ape,.pstash.json";

const AA_PILL_COLORS: Readonly<Record<string, { bg: string; fg: string }>> = {
  M: { bg: "#10B981", fg: "#FFFFFF" },
  "*": { bg: "#E11D48", fg: "#FFFFFF" },
  A: { bg: "#64748B", fg: "#FFFFFF" },
  V: { bg: "#64748B", fg: "#FFFFFF" },
  I: { bg: "#64748B", fg: "#FFFFFF" },
  L: { bg: "#64748B", fg: "#FFFFFF" },
  F: { bg: "#475569", fg: "#FFFFFF" },
  W: { bg: "#475569", fg: "#FFFFFF" },
  P: { bg: "#0EA5E9", fg: "#FFFFFF" },
  G: { bg: "#94A3B8", fg: "#0F172A" },
  S: { bg: "#14B8A6", fg: "#FFFFFF" },
  T: { bg: "#14B8A6", fg: "#FFFFFF" },
  C: { bg: "#EAB308", fg: "#0F172A" },
  Y: { bg: "#0D9488", fg: "#FFFFFF" },
  N: { bg: "#06B6D4", fg: "#FFFFFF" },
  Q: { bg: "#06B6D4", fg: "#FFFFFF" },
  D: { bg: "#F43F5E", fg: "#FFFFFF" },
  E: { bg: "#F43F5E", fg: "#FFFFFF" },
  K: { bg: "#3B82F6", fg: "#FFFFFF" },
  R: { bg: "#3B82F6", fg: "#FFFFFF" },
  H: { bg: "#6366F1", fg: "#FFFFFF" },
};

interface CodonPill {
  key: string;
  colStart: number;
  colSpan: number;
  aa: string;
  aaIndex: number;
  changed?: boolean;
  isStop?: boolean;
}

interface MultiSampleGrid {
  totalColumns: number;
  refRow: string;
  colToRefPos: number[];
  refPosToCol: number[];
  sampleRows: Array<{
    sampleId: string;
    sampleName: string;
    verdict: ReferenceAlignmentResult["verdict"];
    strand: 1 | -1;
    row: string;
  }>;
}

/**
 * Projects 2+ pairwise Reference-anchored alignments into a single unified gapped
 * multi-column grid so all samples stay in exact base lockstep under one top Reference row.
 */
function buildMultiSampleGrid(
  reference: Construct,
  results: readonly ReferenceAlignmentResult[],
): MultiSampleGrid {
  const refSeq = reference.sequence.toUpperCase().replace(/U/g, "T");
  const refLen = refSeq.length;
  if (refLen === 0 || results.length === 0) {
    return {
      totalColumns: 0,
      refRow: "",
      colToRefPos: [],
      refPosToCol: [],
      sampleRows: [],
    };
  }

  // Extract per-sample base at each refPos and insertions before each refPos (0..refLen)
  const extracted = results.map((r) => {
    const baseAtRef = new Array<string>(refLen).fill(" ");
    const insBefore: string[][] = Array.from({ length: refLen + 1 }, () => []);
    let rIdx = 0;
    for (let c = 0; c < r.totalColumns; c++) {
      const rCh = r.alignedRef[c];
      const sCh = r.alignedSample[c];
      if (rCh === "-") {
        if (sCh !== " ") {
          insBefore[Math.min(refLen, rIdx)].push(sCh);
        }
      } else {
        if (rIdx < refLen) {
          baseAtRef[rIdx] = sCh;
        }
        rIdx++;
      }
    }
    return { result: r, baseAtRef, insBefore };
  });

  const maxIns = new Array<number>(refLen + 1).fill(0);
  for (let i = 0; i <= refLen; i++) {
    let m = 0;
    for (const ex of extracted) {
      if (ex.insBefore[i].length > m) m = ex.insBefore[i].length;
    }
    maxIns[i] = m;
  }

  const refChars: string[] = [];
  const colToRefPos: number[] = [];
  const refPosToCol = new Array<number>(refLen).fill(0);
  const sampleBuffers: string[][] = extracted.map(() => []);

  for (let i = 0; i <= refLen; i++) {
    const insSlots = maxIns[i];
    for (let k = 0; k < insSlots; k++) {
      refChars.push("-");
      colToRefPos.push(Math.min(refLen - 1, i));
      for (let s = 0; s < extracted.length; s++) {
        const ins = extracted[s].insBefore[i];
        if (k < ins.length) {
          sampleBuffers[s].push(ins[k]);
        } else {
          const leftCov = i > 0 && extracted[s].baseAtRef[i - 1] !== " ";
          const rightCov = i < refLen && extracted[s].baseAtRef[i] !== " ";
          sampleBuffers[s].push(leftCov || rightCov ? "-" : " ");
        }
      }
    }
    if (i < refLen) {
      refPosToCol[i] = refChars.length;
      refChars.push(refSeq[i]);
      colToRefPos.push(i);
      for (let s = 0; s < extracted.length; s++) {
        sampleBuffers[s].push(extracted[s].baseAtRef[i]);
      }
    }
  }

  return {
    totalColumns: refChars.length,
    refRow: refChars.join(""),
    colToRefPos,
    refPosToCol,
    sampleRows: extracted.map((ex, s) => ({
      sampleId: ex.result.sampleId,
      sampleName: ex.result.sampleName,
      verdict: ex.result.verdict,
      strand: ex.result.strand,
      row: sampleBuffers[s].join(""),
    })),
  };
}

function packProjectedFeatureLanes(
  features: readonly ProjectedAlignmentFeature[],
  maxLanes = 3,
): Array<ProjectedAlignmentFeature & { lane: number }> {
  const laneEnds: number[] = [];
  const out: Array<ProjectedAlignmentFeature & { lane: number }> = [];
  for (const f of features) {
    let assigned = -1;
    for (let i = 0; i < laneEnds.length; i++) {
      if (laneEnds[i] <= f.colStart) {
        assigned = i;
        break;
      }
    }
    if (assigned === -1) {
      if (laneEnds.length < maxLanes) {
        assigned = laneEnds.length;
        laneEnds.push(f.colEnd);
      } else {
        continue;
      }
    } else {
      laneEnds[assigned] = f.colEnd;
    }
    out.push({ ...f, lane: assigned });
  }
  return out;
}

/**
 * Resolves a triplet's 3 alignment columns into a display pill span `[colStart, colSpan]`.
 * - Normal contiguous codons (cMax - cMin <= 12) span `[cMin, cMax]`.
 * - Codons split across an exon-intron boundary or circular origin wrap (cMax - cMin > 12)
 *   anchor cleanly on whichever contiguous pair of bases sits together (majority 2-base side)
 *   so pills never stretch across thousands of bases.
 */
function resolveTripletPillSpan(
  c0: number,
  c1: number,
  c2: number,
): { colStart: number; colSpan: number } | null {
  const cols = [c0, c1, c2].sort((a, b) => a - b);
  if (cols[2] - cols[0] <= 12) {
    return { colStart: cols[0], colSpan: Math.max(3, cols[2] - cols[0] + 1) };
  }
  if (cols[1] - cols[0] <= 6) {
    return { colStart: cols[0], colSpan: Math.max(2, cols[1] - cols[0] + 1) };
  }
  if (cols[2] - cols[1] <= 6) {
    return { colStart: cols[1], colSpan: Math.max(2, cols[2] - cols[1] + 1) };
  }
  return null;
}

/**
 * Computes Reference & Sample amino-acid codon pills for visible columns across all coding features,
 * including multi-exon spliced CDSs and circular origin-wrapping CDSs (`seg.start > seg.end`).
 * Sample codons are translated in-frame with each reference CDS starting from its first aligned base,
 * so both missense SNPs and frameshift indels show exact downstream AA divergence.
 */
export function buildVisibleCodonPills(
  reference: Construct,
  aln: ReferenceAlignmentResult,
  visStartCol: number,
  visEndCol: number,
): { refPills: CodonPill[]; samplePills: CodonPill[] } {
  const refPills: CodonPill[] = [];
  const samplePills: CodonPill[] = [];
  const refLen = reference.sequence.length;
  if (refLen === 0 || aln.totalColumns === 0) return { refPills, samplePills };

  const codingFeats = reference.features.filter(
    (f) =>
      (f.type === "CDS" || f.type === "reporter") &&
      f.segments &&
      f.segments.length > 0,
  );
  if (codingFeats.length === 0) return { refPills, samplePills };

  const isCircular = reference.topology === "circular";
  const seenRefCol = new Set<number>();

  for (const feat of codingFeats) {
    // Expand all feature segments into ordered linear genomic intervals [start, end)
    // (splitting circular origin-wrapping segments `start > end` into tail [start, refLen) + head [0, end)).
    const linearSpans: Array<{ start: number; end: number }> = [];
    for (const seg of feat.segments) {
      if (!seg) continue;
      if (seg.start < seg.end) {
        const s = Math.max(0, Math.min(refLen, seg.start));
        const e = Math.max(0, Math.min(refLen, seg.end));
        if (e > s) linearSpans.push({ start: s, end: e });
      } else if (seg.start > seg.end && isCircular) {
        const s = Math.max(0, Math.min(refLen, seg.start));
        const e = Math.max(0, Math.min(refLen, seg.end));
        if (refLen > s) linearSpans.push({ start: s, end: refLen });
        if (e > 0) linearSpans.push({ start: 0, end: e });
      }
    }
    if (linearSpans.length === 0) continue;

    // Fast visibility culling: skip feature only if NONE of its exon column spans intersect [visStartCol, visEndCol)
    const spanColRanges: Array<{ colStart: number; colEnd: number }> = [];
    let anySpanVisible = false;
    let totalBases = 0;
    for (const sp of linearSpans) {
      totalBases += sp.end - sp.start;
      const cStart = aln.refPosToCol[sp.start] ?? 0;
      const cEnd = (aln.refPosToCol[Math.max(sp.start, sp.end - 1)] ?? cStart) + 1;
      spanColRanges.push({ colStart: cStart, colEnd: cEnd });
      if (cEnd > visStartCol && cStart < visEndCol) {
        anySpanVisible = true;
      }
    }
    if (totalBases < 3 || !anySpanVisible) continue;

    const isRev = feat.strand === -1;
    const translTable = feat.translationTable ?? 1;

    // Build exact 5'->3' coding reference bp indices across all exons / origin wrap
    const fwdRefPositions: number[] = [];
    for (const sp of linearSpans) {
      for (let bp = sp.start; bp < sp.end; bp++) {
        fwdRefPositions.push(bp);
      }
    }
    const codingRefPositions = isRev ? fwdRefPositions.reverse() : fwdRefPositions;

    // 1. Reference codons in visible range (exact 3-base mapping onto gapped columns)
    const refTriplets: Array<{ aaIndex: number; colStart: number; colSpan: number; aa: string }> = [];
    const totalCodons = Math.floor(codingRefPositions.length / 3);
    for (let ci = 0; ci < totalCodons; ci++) {
      const bp0 = codingRefPositions[ci * 3];
      const bp1 = codingRefPositions[ci * 3 + 1];
      const bp2 = codingRefPositions[ci * 3 + 2];
      const c0 = aln.refPosToCol[bp0];
      const c1 = aln.refPosToCol[bp1];
      const c2 = aln.refPosToCol[bp2];
      if (c0 === undefined || c1 === undefined || c2 === undefined) continue;

      const pillSpan = resolveTripletPillSpan(c0, c1, c2);
      if (!pillSpan) continue;
      if (pillSpan.colStart + pillSpan.colSpan < visStartCol || pillSpan.colStart > visEndCol) {
        continue;
      }
      if (seenRefCol.has(pillSpan.colStart)) continue;
      seenRefCol.add(pillSpan.colStart);

      const readRefBase = (col: number, bp: number): string => {
        const ch = aln.alignedRef[col];
        return ch && ch !== "-"
          ? ch.toUpperCase()
          : (reference.sequence[bp] ?? "N").toUpperCase();
      };
      const b0 = readRefBase(c0, bp0);
      const b1 = readRefBase(c1, bp1);
      const b2 = readRefBase(c2, bp2);
      // Forward strand: b0+b1+b2 is 5'->3'. Reverse strand: bp0>bp1>bp2 so b2+b1+b0 is top-strand 5'->3', whose RC is 5'->3' coding!
      const codingTriplet = isRev
        ? reverseComplement(b2 + b1 + b0, false)
        : b0 + b1 + b2;
      const aa = translateDna(codingTriplet, { table: translTable })[0] ?? "?";
      refTriplets.push({
        aaIndex: ci + 1,
        colStart: pillSpan.colStart,
        colSpan: pillSpan.colSpan,
        aa,
      });
    }

    // 2. Sample codons across all exon / wrapped column spans (gapped-aware so frameshifts visibly scramble AA!)
    const sampleBasesWithCol: Array<{ base: string; col: number }> = [];
    for (const range of spanColRanges) {
      for (let c = range.colStart; c < range.colEnd && c < aln.totalColumns; c++) {
        const ch = aln.alignedSample[c];
        if (ch !== "-" && ch !== " ") {
          sampleBasesWithCol.push({ base: ch, col: c });
        }
      }
    }

    const orderedSample = isRev
      ? [...sampleBasesWithCol].reverse()
      : sampleBasesWithCol;
    const refAaByCol = new Map<number, string>();
    for (const rt of refTriplets) {
      refPills.push({
        key: `r-${feat.id}-${rt.aaIndex}`,
        colStart: rt.colStart,
        colSpan: rt.colSpan,
        aa: rt.aa,
        aaIndex: rt.aaIndex,
        isStop: rt.aa === "*",
      });
      for (let k = rt.colStart; k < rt.colStart + rt.colSpan; k++) {
        refAaByCol.set(k, rt.aa);
      }
    }

    const sampleCodonCount = Math.floor(orderedSample.length / 3);
    for (let ci = 0; ci < sampleCodonCount; ci++) {
      const s0 = orderedSample[ci * 3];
      const s1 = orderedSample[ci * 3 + 1];
      const s2 = orderedSample[ci * 3 + 2];
      const pillSpan = resolveTripletPillSpan(s0.col, s1.col, s2.col);
      if (!pillSpan) continue;
      if (pillSpan.colStart + pillSpan.colSpan < visStartCol || pillSpan.colStart > visEndCol) {
        continue;
      }

      const triplet = isRev
        ? reverseComplement(s2.base + s1.base + s0.base, false)
        : s0.base + s1.base + s2.base;
      const aa = translateDna(triplet, { table: translTable })[0] ?? "?";
      const refAa = refAaByCol.get(pillSpan.colStart);
      const changed = refAa !== undefined && refAa !== aa;

      samplePills.push({
        key: `s-${feat.id}-${ci}`,
        colStart: pillSpan.colStart,
        colSpan: pillSpan.colSpan,
        aa,
        aaIndex: ci + 1,
        changed,
        isStop: aa === "*",
      });
    }
  }

  return { refPills, samplePills };
}

function verdictBadge(
  verdict: ReferenceAlignmentResult["verdict"],
  isDark: boolean,
): { label: string; className: string } {
  switch (verdict) {
    case "match":
      return {
        label: "Exact Match",
        className: isDark
          ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
          : "bg-emerald-50 text-emerald-800 border-emerald-300",
      };
    case "structural":
      return {
        label: "Structural Diff",
        className: isDark
          ? "bg-rose-500/20 text-rose-200 border-rose-500/45"
          : "bg-rose-50 text-rose-800 border-rose-300",
      };
    case "low_coverage":
      return {
        label: "Low Coverage",
        className: isDark
          ? "bg-slate-500/20 text-slate-300 border-slate-500/40"
          : "bg-slate-100 text-slate-700 border-slate-300",
      };
    default:
      return {
        label: "Mismatch",
        className: isDark
          ? "bg-amber-500/20 text-amber-200 border-amber-500/40"
          : "bg-amber-50 text-amber-800 border-amber-300",
      };
  }
}

function diffKindBadge(
  kind: AlignmentDiffEvent["kind"],
  isDark: boolean,
): { label: string; className: string } {
  switch (kind) {
    case "substitution":
      return {
        label: "SNP",
        className: isDark
          ? "bg-red-500/25 text-red-200 border-red-500/50"
          : "bg-red-50 text-red-700 border-red-300",
      };
    case "insertion":
      return {
        label: "Insertion",
        className: isDark
          ? "bg-violet-500/20 text-violet-200 border-violet-500/40"
          : "bg-violet-50 text-violet-800 border-violet-300",
      };
    case "deletion":
      return {
        label: "Deletion",
        className: isDark
          ? "bg-rose-500/20 text-rose-200 border-rose-500/40"
          : "bg-rose-50 text-rose-800 border-rose-300",
      };
    case "inversion":
      return {
        label: "Inversion",
        className: isDark
          ? "bg-orange-500/25 text-orange-200 border-orange-500/50"
          : "bg-orange-50 text-orange-800 border-orange-300",
      };
    default:
      return {
        label: "Rearrangement",
        className: isDark
          ? "bg-orange-500/25 text-orange-200 border-orange-500/50"
          : "bg-orange-50 text-orange-800 border-orange-300",
      };
  }
}

export const AlignmentStudioModal: React.FC<AlignmentStudioModalProps> = ({
  isOpen,
  theme,
  reference,
  initialSamples = [],
  onAttachAlignments,
  onSelectRangeOnPlasmid,
  onClose,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const overviewSvgRef = useRef<SVGSVGElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);

  useModalFocusTrap(isOpen, dialogRef, onClose);

  const constructs = useWorkbenchStore((s) => s.constructs);
  const diskVaultMode = useWorkbenchStore((s) => s.diskVaultMode);
  const diskVaultName = useWorkbenchStore((s) => s.diskVaultName);
  const diskVaultTree = useWorkbenchStore((s) => s.diskVaultTree);

  const [isMaximized, setIsMaximized] = useState(false);
  const [samples, setSamples] = useState<ReferenceAlignmentSampleInput[]>([]);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [attachedNotice, setAttachedNotice] = useState(false);

  // Sample picker left sidebar
  const [pickerOpen, setPickerOpen] = useState(true);
  const [pickerTab, setPickerTab] = useState<PickerTab>("folder");
  const [pickerQuery, setPickerQuery] = useState("");
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});

  // View toggles
  const [viewMode, setViewMode] = useState<"single" | "multi">("single");
  const [showRefFeatures, setShowRefFeatures] = useState(true);
  const [showSampleFeatures, setShowSampleFeatures] = useState(true);
  const [showTranslations, setShowTranslations] = useState(true);
  const [showDiffTable, setShowDiffTable] = useState(true);
  const [diffFilter, setDiffFilter] = useState<DiffFilter>("all");
  const [focusedDiffIdx, setFocusedDiffIdx] = useState<number>(0);

  // Virtualized horizontal scroll, grab-pan, diff-drawer resize & overview scrub state
  const [scrollLeft, setScrollLeft] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(900);
  const [isScrubbingOverview, setIsScrubbingOverview] = useState(false);
  const [isPanningSeq, setIsPanningSeq] = useState(false);
  const panStartRef = useRef<{
    x: number;
    y: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const [diffDrawerHeight, setDiffDrawerHeight] = useState(176);
  const [isResizingDiffDrawer, setIsResizingDiffDrawer] = useState(false);
  const diffResizeStartRef = useRef<{ y: number; height: number } | null>(null);

  // Sync initialSamples when modal opens or reference changes
  const prevOpenRef = useRef(false);
  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      setErrorMsg(null);
      setAttachedNotice(false);
      if (initialSamples.length > 0 && samples.length === 0) {
        setSamples([...initialSamples]);
        setActiveSampleId(initialSamples[0].id);
        setPickerOpen(false);
      } else if (samples.length === 0 && initialSamples.length === 0) {
        setPickerOpen(true);
      }
      if (diskVaultMode) setPickerTab("folder");
      else if (constructs.length > 1) setPickerTab("scratchpad");
      else setPickerTab("external");
    }
    prevOpenRef.current = isOpen;
  }, [isOpen, initialSamples, samples.length, diskVaultMode, constructs.length]);

  // Reset samples if reference plasmid switches
  const prevRefIdRef = useRef(reference.id);
  useEffect(() => {
    if (prevRefIdRef.current !== reference.id) {
      prevRefIdRef.current = reference.id;
      setSamples([]);
      setActiveSampleId(null);
      setFocusedDiffIdx(0);
      setAttachedNotice(false);
    }
  }, [reference.id]);

  // Measure horizontal scroll viewport cleanly on resize/maximize
  useEffect(() => {
    if (!isOpen) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    const measure = () => setViewportWidth(Math.max(300, el.clientWidth - 112));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen, isMaximized, activeSampleId, pickerOpen, viewMode]);

  // Fast, crisp horizontal mouse-wheel scrolling anywhere over the sequence area (Shift = turbo)
  // Set WHEEL_VERTICAL_SIGN to 1 for wheel-down = forward (right), or -1 for wheel-up = forward.
  useEffect(() => {
    if (!isOpen) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    const WHEEL_VERTICAL_SIGN = 1;
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      if (el.scrollWidth <= el.clientWidth) return;
      const isHorizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      const delta = isHorizontal ? e.deltaX : e.deltaY * WHEEL_VERTICAL_SIGN;
      if (delta === 0) return;
      e.preventDefault();
      const speed = e.shiftKey ? 8.0 : 3.8;
      el.scrollLeft += delta * speed;
      setScrollLeft(el.scrollLeft);
    };
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [isOpen, activeSampleId, viewMode, samples.length]);

  // Left-mouse click-and-drag panning on the sequence viewer
  useEffect(() => {
    if (!isPanningSeq) return;
    const handleMouseMove = (e: MouseEvent) => {
      const start = panStartRef.current;
      const el = scrollContainerRef.current;
      if (!start || !el) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      el.scrollLeft = start.scrollLeft - dx;
      el.scrollTop = start.scrollTop - dy;
      setScrollLeft(el.scrollLeft);
    };
    const handleMouseUp = () => {
      panStartRef.current = null;
      setIsPanningSeq(false);
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    window.addEventListener("blur", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("blur", handleMouseUp);
    };
  }, [isPanningSeq]);

  // Vertical drag-resize for the bottom Differences drawer
  useEffect(() => {
    if (!isResizingDiffDrawer) return;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";

    const handleMouseMove = (e: MouseEvent) => {
      const start = diffResizeStartRef.current;
      if (!start) return;
      const modalH = dialogRef.current?.clientHeight ?? 760;
      const maxH = Math.max(220, Math.floor(modalH * 0.62));
      const next = Math.max(76, Math.min(maxH, start.height + (start.y - e.clientY)));
      setDiffDrawerHeight(next);
    };
    const handleMouseUp = () => {
      diffResizeStartRef.current = null;
      setIsResizingDiffDrawer(false);
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    window.addEventListener("blur", handleMouseUp);
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("blur", handleMouseUp);
    };
  }, [isResizingDiffDrawer]);

  // Per-sample alignment cache: adding/removing 1 clone never recomputes already-aligned samples
  const alignmentCacheRef = useRef<{
    reference: Construct | null;
    bySampleId: Map<
      string,
      { sample: ReferenceAlignmentSampleInput; result: ReferenceAlignmentResult }
    >;
  }>({ reference: null, bySampleId: new Map() });

  const results = useMemo<ReferenceAlignmentResult[]>(() => {
    const cache = alignmentCacheRef.current;
    if (cache.reference !== reference) {
      cache.bySampleId.clear();
      cache.reference = reference;
    }
    const activeIds = new Set(samples.map((s) => s.id));
    for (const id of cache.bySampleId.keys()) {
      if (!activeIds.has(id)) {
        cache.bySampleId.delete(id);
      }
    }
    return samples.map((s) => {
      const hit = cache.bySampleId.get(s.id);
      if (hit && hit.sample === s) {
        return hit.result;
      }
      const computed = alignSampleToReference(reference, s);
      cache.bySampleId.set(s.id, { sample: s, result: computed });
      return computed;
    });
  }, [reference, samples]);

  const activeResult = useMemo<ReferenceAlignmentResult | null>(() => {
    if (results.length === 0) return null;
    return results.find((r) => r.sampleId === activeSampleId) ?? results[0];
  }, [results, activeSampleId]);

  // Automatically enable multi-sample exploratory view when adding a 2nd sample; return to single when <= 1
  const prevSampleCountRef = useRef(0);
  useEffect(() => {
    if (results.length <= 1) {
      setViewMode("single");
    } else if (prevSampleCountRef.current <= 1 && results.length >= 2) {
      setViewMode("multi");
    }
    prevSampleCountRef.current = results.length;
  }, [results.length]);

  const isMultiView = viewMode === "multi" && results.length > 1;

  const multiGrid = useMemo<MultiSampleGrid | null>(() => {
    if (!isMultiView) return null;
    return buildMultiSampleGrid(reference, results);
  }, [isMultiView, reference, results]);

  // Reset focus when switching active sample
  useEffect(() => {
    setFocusedDiffIdx(0);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollLeft = 0;
      setScrollLeft(0);
    }
  }, [activeResult?.sampleId]);

  const filteredDiffs = useMemo<AlignmentDiffEvent[]>(() => {
    if (!activeResult) return [];
    return activeResult.diffs.filter((d) => {
      if (diffFilter === "all") return true;
      if (diffFilter === "substitution") return d.kind === "substitution";
      if (diffFilter === "indel")
        return d.kind === "insertion" || d.kind === "deletion";
      if (diffFilter === "structural")
        return (
          d.kind === "inversion" ||
          d.kind === "rearrangement" ||
          d.impact === "structural"
        );
      return (
        d.impact === "missense" ||
        d.impact === "nonsense" ||
        d.impact === "frameshift" ||
        d.impact === "in_frame_indel"
      );
    });
  }, [activeResult, diffFilter]);

  useEffect(() => {
    if (focusedDiffIdx >= filteredDiffs.length) {
      setFocusedDiffIdx(0);
    }
  }, [filteredDiffs.length, focusedDiffIdx]);

  const packedRefFeatures = useMemo(
    () =>
      activeResult
        ? packProjectedFeatureLanes(activeResult.referenceFeatures, 3)
        : [],
    [activeResult],
  );

  const packedSampleFeatures = useMemo(
    () =>
      activeResult
        ? packProjectedFeatureLanes(activeResult.sampleFeatures, 3)
        : [],
    [activeResult],
  );

  const refFeatureLaneCount = useMemo(
    () =>
      packedRefFeatures.length > 0
        ? Math.max(...packedRefFeatures.map((f) => f.lane)) + 1
        : 0,
    [packedRefFeatures],
  );

  const sampleFeatureLaneCount = useMemo(
    () =>
      packedSampleFeatures.length > 0
        ? Math.max(...packedSampleFeatures.map((f) => f.lane)) + 1
        : 0,
    [packedSampleFeatures],
  );

  const totalColumns = isMultiView
    ? (multiGrid?.totalColumns ?? 0)
    : (activeResult?.totalColumns ?? 0);
  const visStartCol = Math.max(
    0,
    Math.floor(scrollLeft / COL_WIDTH_PX) - OVERSCAN_COLS,
  );
  const visEndCol = Math.min(
    totalColumns,
    Math.ceil((scrollLeft + viewportWidth) / COL_WIDTH_PX) + OVERSCAN_COLS,
  );

  // Build visible column diff lookup (inversion accents, etc.)
  const inversionColSet = useMemo(() => {
    const set = new Set<number>();
    if (!activeResult || isMultiView) return set;
    for (const d of activeResult.diffs) {
      if (d.kind === "inversion" || d.kind === "rearrangement") {
        const s = Math.max(visStartCol, d.colStart);
        const e = Math.min(visEndCol, d.colEnd);
        for (let c = s; c < e; c++) set.add(c);
      }
    }
    return set;
  }, [activeResult, isMultiView, visStartCol, visEndCol]);

  const { refPills, samplePills } = useMemo(() => {
    if (!activeResult || !showTranslations || isMultiView) {
      return { refPills: [] as CodonPill[], samplePills: [] as CodonPill[] };
    }
    return buildVisibleCodonPills(reference, activeResult, visStartCol, visEndCol);
  }, [reference, activeResult, showTranslations, isMultiView, visStartCol, visEndCol]);

  const filteredFolderTree = useMemo(
    () => filterDiskVaultTree(diskVaultTree, pickerQuery),
    [diskVaultTree, pickerQuery],
  );

  const scratchpadCandidates = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return constructs.filter((c) => {
      if (c.id === reference.id || c.moleculeType === "protein" || c.sequence.length === 0) {
        return false;
      }
      if (!q) return true;
      return c.name.toLowerCase().includes(q);
    });
  }, [constructs, reference.id, pickerQuery]);

  if (!isOpen || typeof document === "undefined") return null;

  const p = getPanelPalette(theme);
  const isDark = theme === "dark";

  const scrollToColumn = (col: number) => {
    const el = scrollContainerRef.current;
    if (!el || totalColumns === 0) return;
    const clamped = Math.max(0, Math.min(totalColumns - 1, col));
    const targetLeft = Math.max(
      0,
      clamped * COL_WIDTH_PX - Math.floor(viewportWidth * 0.42),
    );
    el.scrollLeft = targetLeft;
    setScrollLeft(targetLeft);
  };

  const diffToDisplayCol = (d: AlignmentDiffEvent): number => {
    if (isMultiView && multiGrid) {
      return (
        multiGrid.refPosToCol[
          Math.max(0, Math.min(multiGrid.refPosToCol.length - 1, d.refStart))
        ] ?? 0
      );
    }
    return d.colStart;
  };

  const jumpToDiff = (idx: number) => {
    if (filteredDiffs.length === 0) return;
    const wrapped =
      ((idx % filteredDiffs.length) + filteredDiffs.length) %
      filteredDiffs.length;
    setFocusedDiffIdx(wrapped);
    scrollToColumn(diffToDisplayCol(filteredDiffs[wrapped]));
  };

  const appendSamples = (incoming: ReferenceAlignmentSampleInput[]) => {
    if (incoming.length === 0) return;
    setSamples((prev) => [...prev, ...incoming]);
    setActiveSampleId(incoming[0].id);
    setAttachedNotice(false);
    setErrorMsg(null);
  };

  const handleLoadFiles = async (files: FileList | File[]) => {
    setErrorMsg(null);
    setBusyMsg("Aligning sequencing file(s)...");
    try {
      const parsed = await parseFilesToAlignmentSamples(files);
      if (parsed.length === 0) {
        setErrorMsg("No readable DNA sequences or traces found in dropped file(s).");
        return;
      }
      appendSamples(parsed);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to parse sequencing file(s).",
      );
    } finally {
      setBusyMsg(null);
    }
  };

  const handlePickDiskEntry = async (entry: DiskVaultEntry) => {
    const adapter = getActiveDiskVaultAdapter();
    if (!adapter) return;
    setBusyMsg(`Loading ${entry.name}...`);
    setErrorMsg(null);
    try {
      const bytes = await adapter.readFile(entry.relPath);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      await handleLoadFiles([new File([copy], entry.name)]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : `Could not read ${entry.name}`,
      );
    } finally {
      setBusyMsg(null);
    }
  };

  const handleStudioDragEnter = (e: React.DragEvent) => {
    if (!hasInternalSequenceDrag(e.dataTransfer)) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleStudioDragOver = (e: React.DragEvent) => {
    if (!hasInternalSequenceDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!isDragging) setIsDragging(true);
  };

  const handleStudioDragLeave = (e: React.DragEvent) => {
    if (!hasInternalSequenceDrag(e.dataTransfer)) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragging(false);
  };

  const handleStudioDrop = async (e: React.DragEvent) => {
    if (!hasInternalSequenceDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    try {
      const dropped = await extractDroppedSequenceFiles(
        e.dataTransfer,
        useWorkbenchStore.getState().constructs,
      );
      if (dropped.length > 0) {
        await handleLoadFiles(dropped);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not read dropped sample.",
      );
    }
  };

  // Overview full-plasmid click-and-scrub navigation
  const ovSpan = Math.max(1, totalColumns);

  const clientXToFrac = (clientX: number): number => {
    const svg = overviewSvgRef.current;
    if (!svg) return 0;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const handleOverviewMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!activeResult || totalColumns === 0) return;
    setIsScrubbingOverview(true);
    scrollToColumn(Math.round(clientXToFrac(e.clientX) * totalColumns));
  };

  const handleOverviewMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!isScrubbingOverview || totalColumns === 0) return;
    scrollToColumn(Math.round(clientXToFrac(e.clientX) * totalColumns));
  };

  const handleOverviewMouseUp = () => {
    setIsScrubbingOverview(false);
  };

  const focusedDiff = filteredDiffs[focusedDiffIdx] ?? null;

  return createPortal(
    <div
      className={`fixed inset-0 z-[95] flex items-center justify-center bg-black/65 backdrop-blur-xs ${
        isMaximized ? "p-0" : "p-3 sm:p-5"
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onDragEnter={handleStudioDragEnter}
        onDragOver={handleStudioDragOver}
        onDragLeave={handleStudioDragLeave}
        onDrop={(e) => void handleStudioDrop(e)}
        className={`relative flex flex-col border shadow-2xl overflow-hidden cg-modal-in ${
          isMaximized
            ? "w-full h-full max-w-none rounded-none"
            : "w-full max-w-[1280px] h-[min(860px,92vh)] rounded-2xl"
        } ${
          isDark
            ? "bg-[#111520] border-white/15 text-slate-100"
            : "bg-white border-slate-200 text-slate-900"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPT_ALIGN_FILES}
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void handleLoadFiles(e.target.files);
            e.target.value = "";
          }}
        />

        {/* Top Studio Bar */}
        <div
          className={`shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b ${
            isDark ? "border-white/10 bg-[#161B29]" : "border-slate-200 bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                isDark
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-emerald-100 text-emerald-800"
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm font-semibold truncate">
                Sequence Alignment Studio — {reference.name}
              </h2>
              <div className={`text-[11px] font-mono ${p.textMuted}`}>
                Reference: {reference.sequence.length.toLocaleString()} bp ·{" "}
                {reference.topology} · {samples.length} sample
                {samples.length === 1 ? "" : "s"} loaded
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                pickerOpen ? p.buttonSecondary : p.buttonPrimary
              }`}
              title={pickerOpen ? "Hide sample browser sidebar" : "Show sample browser sidebar"}
            >
              <Plus className="w-3.5 h-3.5" />
              {pickerOpen ? "Hide Browser" : "Add Sample"}
            </button>
            {results.length > 0 && onAttachAlignments && (
              <button
                type="button"
                onClick={() => {
                  onAttachAlignments(results);
                  setAttachedNotice(true);
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                  attachedNotice
                    ? "bg-emerald-600 text-white"
                    : p.buttonSecondary
                }`}
                title="Stamp verification status & alignments onto the active plasmid"
              >
                {attachedNotice ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" />
                )}
                {attachedNotice ? "Attached" : "Attach Status"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsMaximized((v) => !v)}
              aria-label={isMaximized ? "Restore modal size" : "Maximize alignment studio"}
              title={isMaximized ? "Restore size" : "Maximize fullscreen"}
              className={`p-1.5 rounded-lg cursor-pointer ${p.buttonGhost}`}
            >
              {isMaximized ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close alignment studio"
              className={`p-1.5 rounded-lg cursor-pointer ${p.buttonGhost}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Horizontal Split: Collapsible Left Sample Browser + Right Alignment Workspace */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {pickerOpen && (
            <aside
              className={`w-72 shrink-0 border-r flex flex-col min-h-0 overflow-hidden ${
                isDark
                  ? "border-white/10 bg-[#0D1019]"
                  : "border-slate-200 bg-slate-50/90"
              }`}
            >
              {/* Sidebar Header + Source Switcher */}
              <div
                className={`shrink-0 p-2.5 border-b space-y-2 ${
                  isDark ? "border-white/10" : "border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}>
                    Sample Sources
                  </span>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(false)}
                    aria-label="Hide sample browser"
                    title="Hide sidebar"
                    className={`p-1 rounded cursor-pointer ${p.buttonGhost}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div
                  className={`grid grid-cols-3 gap-0.5 rounded-lg p-0.5 text-[11px] font-medium ${
                    isDark ? "bg-white/[0.06]" : "bg-slate-200/70"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setPickerTab("folder")}
                    className={`inline-flex items-center justify-center gap-1 rounded-md px-1.5 py-1 cursor-pointer truncate ${
                      pickerTab === "folder"
                        ? isDark
                          ? "bg-indigo-500/30 text-indigo-100"
                          : "bg-white text-indigo-700 shadow-xs"
                        : p.textMuted
                    }`}
                  >
                    <FolderOpen className="w-3 h-3 shrink-0" />
                    <span className="truncate">Folder</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerTab("scratchpad")}
                    className={`inline-flex items-center justify-center gap-1 rounded-md px-1.5 py-1 cursor-pointer truncate ${
                      pickerTab === "scratchpad"
                        ? isDark
                          ? "bg-indigo-500/30 text-indigo-100"
                          : "bg-white text-indigo-700 shadow-xs"
                        : p.textMuted
                    }`}
                  >
                    <Layers className="w-3 h-3 shrink-0" />
                    <span className="truncate">Scratch</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerTab("external")}
                    className={`inline-flex items-center justify-center gap-1 rounded-md px-1.5 py-1 cursor-pointer truncate ${
                      pickerTab === "external"
                        ? isDark
                          ? "bg-indigo-500/30 text-indigo-100"
                          : "bg-white text-indigo-700 shadow-xs"
                        : p.textMuted
                    }`}
                  >
                    <FileUp className="w-3 h-3 shrink-0" />
                    <span className="truncate">Disk</span>
                  </button>
                </div>

                {pickerTab !== "external" && (
                  <div className="relative">
                    <Search
                      className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${p.textMuted}`}
                    />
                    <input
                      type="text"
                      value={pickerQuery}
                      onChange={(e) => setPickerQuery(e.target.value)}
                      placeholder={
                        pickerTab === "folder"
                          ? `Filter ${diskVaultName ?? "folder"}...`
                          : "Filter open constructs..."
                      }
                      className={`w-full h-7 pl-8 pr-2 rounded-md text-xs ${p.input}`}
                    />
                  </div>
                )}
              </div>

              {/* Scrollable Vertical Tree / List */}
              <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-0.5">
                {pickerTab === "folder" && (
                  !diskVaultMode ? (
                    <p className={`p-3 text-center text-xs ${p.textMuted}`}>
                      No project folder connected. Connect a folder in the left sidebar or use Disk.
                    </p>
                  ) : filteredFolderTree.length === 0 ? (
                    <p className={`p-3 text-center text-xs ${p.textMuted}`}>
                      No matching sequencing or plasmid files found.
                    </p>
                  ) : (
                    (() => {
                      const renderNode = (
                        node: DiskVaultEntry,
                        depth: number,
                      ): React.ReactNode => {
                        if (node.isBenchFile) return null;
                        const padLeft = 6 + depth * 13;
                        if (node.kind === "directory") {
                          const isExp =
                            pickerQuery.trim().length > 0 ||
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
                                style={{ paddingLeft: `${padLeft}px` }}
                                className={`w-full py-1 pr-2 rounded flex items-center gap-1.5 text-left text-xs font-medium cursor-pointer ${
                                  isDark
                                    ? "text-slate-200 hover:bg-white/[0.06]"
                                    : "text-slate-800 hover:bg-slate-200/70"
                                }`}
                              >
                                {isExp ? (
                                  <ChevronDown className="w-3.5 h-3.5 opacity-60 shrink-0" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                                )}
                                <Folder
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isDark ? "text-amber-300" : "text-amber-600"
                                  }`}
                                />
                                <span className="truncate">{node.name}</span>
                              </button>
                              {isExp &&
                                node.children?.map((ch) =>
                                  renderNode(ch, depth + 1),
                                )}
                            </div>
                          );
                        }
                        return (
                          <button
                            key={node.relPath}
                            type="button"
                            onClick={() => void handlePickDiskEntry(node)}
                            style={{ paddingLeft: `${padLeft + 12}px` }}
                            title={`Click to align ${node.relPath}`}
                            className={`group w-full py-1 pr-2 rounded flex items-center justify-between gap-1.5 text-left text-xs cursor-pointer ${
                              isDark
                                ? "text-slate-200 hover:bg-indigo-500/20"
                                : "text-slate-800 hover:bg-indigo-50"
                            }`}
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              {node.isTraceFile ? (
                                <Activity className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
                              ) : (
                                <Dna className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              )}
                              <span className="truncate">{node.name}</span>
                            </span>
                            <span className="text-[10px] font-semibold text-indigo-400 opacity-60 group-hover:opacity-100 shrink-0">
                              +
                            </span>
                          </button>
                        );
                      };
                      return filteredFolderTree.map((n) => renderNode(n, 0));
                    })()
                  )
                )}

                {pickerTab === "scratchpad" && (
                  scratchpadCandidates.length === 0 ? (
                    <p className={`p-3 text-center text-xs ${p.textMuted}`}>
                      No other DNA constructs open in the Scratchpad.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {scratchpadCandidates.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => appendSamples([constructToAlignmentSample(c)])}
                          className={`group w-full rounded-lg border px-2.5 py-1.5 text-left flex items-center justify-between gap-2 cursor-pointer ${
                            isDark
                              ? "border-white/10 bg-white/[0.03] hover:bg-indigo-500/15"
                              : "border-slate-200 bg-white hover:bg-indigo-50"
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block text-xs font-medium truncate">
                              {c.name}
                            </span>
                            <span className={`block text-[10.5px] font-mono ${p.textMuted}`}>
                              {c.sequence.length.toLocaleString()} bp · {c.topology}
                            </span>
                          </span>
                          <span className="text-[11px] font-semibold text-indigo-400 opacity-70 group-hover:opacity-100 shrink-0">
                            +
                          </span>
                        </button>
                      ))}
                    </div>
                  )
                )}

                {pickerTab === "external" && (
                  <div className="p-1">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className={`w-full rounded-xl border-2 border-dashed px-3 py-8 text-center cursor-pointer transition-colors ${
                        isDark
                          ? "border-white/15 hover:border-indigo-400/50 bg-white/[0.02]"
                          : "border-slate-300 hover:border-indigo-400 bg-white"
                      }`}
                    >
                      <FileUp className={`w-5 h-5 mx-auto mb-1.5 ${p.textMuted}`} />
                      <div className="text-xs font-medium">
                        Browse sequencing files
                      </div>
                      <div className={`mt-1 text-[10.5px] ${p.textMuted}`}>
                        .gbk, .fasta, .fastq, .ab1, .dna
                      </div>
                    </button>
                  </div>
                )}
              </div>
            </aside>
          )}

          {/* Right Main Alignment Pane */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">

        {/* Error / Busy Strip */}
        {(errorMsg || busyMsg) && (
          <div
            className={`shrink-0 px-4 py-2 text-xs border-b flex items-center justify-between gap-2 ${
              errorMsg
                ? isDark
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                  : "border-rose-200 bg-rose-50 text-rose-800"
                : isDark
                  ? "border-indigo-500/30 bg-indigo-500/10 text-indigo-200"
                  : "border-indigo-200 bg-indigo-50 text-indigo-800"
            }`}
          >
            <span>{errorMsg ?? busyMsg}</span>
            {errorMsg && (
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="p-0.5 rounded cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Sample Switcher Strip ("Results by sample") */}
        {results.length > 0 && (
          <div
            className={`shrink-0 px-4 py-2 border-b flex items-center gap-2 overflow-x-auto ${
              isDark ? "border-white/10 bg-[#131824]" : "border-slate-200 bg-slate-50/50"
            }`}
          >
            {results.map((r) => {
              const selected = activeResult?.sampleId === r.sampleId;
              const badge = verdictBadge(r.verdict, isDark);
              return (
                <div
                  key={r.sampleId}
                  className={`shrink-0 rounded-lg border px-2.5 py-1.5 flex items-center gap-2 transition-colors ${
                    selected
                      ? isDark
                        ? "border-indigo-400/60 bg-indigo-500/15"
                        : "border-indigo-400 bg-indigo-50"
                      : isDark
                        ? "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveSampleId(r.sampleId)}
                    className="flex items-center gap-2 text-left cursor-pointer"
                  >
                    {r.verdict === "match" ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : r.verdict === "structural" ? (
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    )}
                    <div>
                      <div className="text-xs font-semibold leading-tight flex items-center gap-1.5">
                        <span className="max-w-[180px] truncate">{r.sampleName}</span>
                        <span
                          className={`rounded border px-1.5 py-0.2 text-[10px] font-medium ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <div className={`text-[10.5px] font-mono ${p.textMuted}`}>
                        {r.sampleLength.toLocaleString()} bp · {r.identityPercent.toFixed(1)}% id
                        {r.strand === -1 ? " · RC" : ""} ·{" "}
                        {r.diffs.length === 0
                          ? "0 diffs"
                          : `${r.diffs.length} diff${r.diffs.length === 1 ? "" : "s"}`}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSamples((prev) =>
                        prev.filter((s) => s.id !== r.sampleId),
                      );
                    }}
                    title={`Remove ${r.sampleName}`}
                    aria-label={`Remove ${r.sampleName}`}
                    className="p-0.5 rounded opacity-60 hover:opacity-100 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Main Workspace Body */}
        {!activeResult ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div
              className={`max-w-lg w-full rounded-2xl border-2 border-dashed p-8 space-y-3 ${
                isDragging
                  ? "border-indigo-400 bg-indigo-500/10"
                  : isDark
                    ? "border-white/15 bg-white/[0.02]"
                    : "border-slate-300 bg-slate-50"
              }`}
            >
              <ShieldCheck
                className={`w-10 h-10 mx-auto ${
                  isDark ? "text-emerald-400" : "text-emerald-700"
                }`}
              />
              <h3 className="text-base font-semibold">
                Drop Plasmidsaurus or Sanger Files to Align
              </h3>
              <p className={`text-xs leading-relaxed ${p.textMuted}`}>
                Your in-silico plasmid <strong>{reference.name}</strong> acts as
                the ground-truth reference. Load 1 or more sequenced clones
                (.gbk, .fasta, .fastq, .ab1) to inspect SNPs, insertions,
                deletions, frameshifts, and structural inversions in a
                Plasmidsaurus-style horizontal view.
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${p.buttonPrimary}`}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Choose from Folder / Scratchpad
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer ${p.buttonSecondary}`}
                >
                  <FileUp className="w-3.5 h-3.5" />
                  Browse External Files
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* 1. Plasmidsaurus-Style Interactive Zoomable Overview Chart */}
            <div
              className={`shrink-0 px-4 py-2.5 border-b space-y-1.5 ${
                isDark ? "border-white/10 bg-[#0F131D]" : "border-slate-200 bg-slate-50/70"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-3 font-mono">
                  <span className="font-sans font-semibold text-xs">
                    Alignment Overview
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-red-500" />
                    SNPs: <strong>{activeResult.counts.substitutions}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-violet-400" />
                    Ins:{" "}
                    <strong>
                      {activeResult.counts.insertions}
                      {activeResult.counts.insertedBp > 0
                        ? ` (+${activeResult.counts.insertedBp.toLocaleString()} bp)`
                        : ""}
                    </strong>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-rose-500" />
                    Del:{" "}
                    <strong>
                      {activeResult.counts.deletions}
                      {activeResult.counts.deletedBp > 0
                        ? ` (−${activeResult.counts.deletedBp.toLocaleString()} bp)`
                        : ""}
                    </strong>
                  </span>
                  {activeResult.counts.rearrangements > 0 && (
                    <span className="inline-flex items-center gap-1 text-orange-400 font-semibold">
                      <span className="w-2 h-2 rounded-full bg-orange-500" />
                      Inversions: {activeResult.counts.rearrangements}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className={`hidden sm:inline text-[10.5px] ${p.textMuted}`}>
                    Click/drag overview · Drag sequence or wheel up/down to pan
                  </span>
                </div>
              </div>

              {/* Minimap: Always-labeled Feature Ribbon + Click/Scrub Issue Track */}
              <div
                className={`rounded-lg border overflow-hidden select-none ${
                  isDark
                    ? "border-white/10 bg-[#0A0D14]"
                    : "border-slate-200 bg-white"
                }`}
              >
                {/* Crisp HTML feature label ribbon (never stretched, always labeled!) */}
                {activeResult.referenceFeatures.length > 0 && (
                  <div
                    className={`relative h-[22px] border-b overflow-hidden ${
                      isDark ? "border-white/[0.06] bg-white/[0.02]" : "border-slate-100 bg-slate-50/70"
                    }`}
                  >
                    {activeResult.referenceFeatures.map((feat) => {
                      const fStart =
                        isMultiView && multiGrid
                          ? (multiGrid.refPosToCol[Math.max(0, Math.min(multiGrid.refPosToCol.length - 1, feat.origStart))] ?? feat.colStart)
                          : feat.colStart;
                      const fEnd =
                        isMultiView && multiGrid
                          ? (multiGrid.refPosToCol[Math.max(0, Math.min(multiGrid.refPosToCol.length - 1, Math.max(feat.origStart, feat.origEnd - 1)))] ?? feat.colEnd) + 1
                          : feat.colEnd;
                      const leftPct = (fStart / ovSpan) * 100;
                      const widthPct = Math.max(
                        0.4,
                        ((fEnd - fStart) / ovSpan) * 100,
                      );
                      const barStyle = getFeatureBarStyle(feat.color, theme);
                      return (
                        <button
                          key={feat.id}
                          type="button"
                          onClick={() => scrollToColumn(fStart)}
                          title={`${feat.name} (${feat.type}, bp ${feat.origStart + 1}..${feat.origEnd})`}
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            ...barStyle,
                          }}
                          className="absolute top-[2px] h-[17px] rounded-[3px] border px-1 flex items-center overflow-hidden text-[9.5px] font-sans font-semibold cursor-pointer hover:brightness-110"
                        >
                          <span
                            className="truncate"
                            style={{ color: isDark ? "#F1F5F9" : "#0F172A" }}
                          >
                            {feat.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <svg
                  ref={overviewSvgRef}
                  viewBox="0 0 1000 38"
                  preserveAspectRatio="none"
                  className="w-full h-[38px] block cursor-pointer"
                  onMouseDown={handleOverviewMouseDown}
                  onMouseMove={handleOverviewMouseMove}
                  onMouseUp={handleOverviewMouseUp}
                  onMouseLeave={handleOverviewMouseUp}
                >
                  {/* Main alignment backbone */}
                  <rect
                    x={0}
                    y={11}
                    width={1000}
                    height={16}
                    rx={3}
                    fill={isDark ? "#1E293B" : "#E2E8F0"}
                  />
                  {/* Covered aligned track (emerald baseline) */}
                  <rect
                    x={0}
                    y={13}
                    width={1000}
                    height={12}
                    rx={2}
                    fill={isDark ? "#059669" : "#10B981"}
                    opacity={activeResult.coveragePercent > 0 ? 0.55 : 0.15}
                  />

                  {/* Diff event markers (Bright Red SNPs, Violet Insertions, Rose Deletions, Orange Inversions) */}
                  {activeResult.diffs.map((d) => {
                    const dStart = diffToDisplayCol(d);
                    const dEnd = isMultiView ? dStart + Math.max(1, d.lengthBp) : d.colEnd;
                    const x1 = (dStart / ovSpan) * 1000;
                    const x2 = (dEnd / ovSpan) * 1000;
                    const w = Math.max(d.kind === "substitution" ? 3 : 3.5, x2 - x1);
                    const isFocused = focusedDiff?.id === d.id;
                    const fill =
                      d.kind === "substitution"
                        ? "#EF4444"
                        : d.kind === "insertion"
                          ? "#8B5CF6"
                          : d.kind === "deletion"
                            ? "#F43F5E"
                            : "#F97316";
                    return (
                      <g key={d.id}>
                        <rect
                          x={x1}
                          y={d.kind === "insertion" ? 5 : 9}
                          width={w}
                          height={d.kind === "inversion" ? 24 : 20}
                          rx={1}
                          fill={fill}
                          opacity={isFocused ? 1 : 0.95}
                        >
                          <title>{d.description}</title>
                        </rect>
                        {isFocused && (
                          <rect
                            x={x1 - 2}
                            y={3}
                            width={w + 4}
                            height={30}
                            fill="none"
                            stroke={isDark ? "#FFFFFF" : "#0F172A"}
                            strokeWidth={1.6}
                            rx={2}
                          />
                        )}
                      </g>
                    );
                  })}

                  {/* Active scroll viewport lens */}
                  {totalColumns > 0 && (() => {
                    const vpStart = scrollLeft / COL_WIDTH_PX;
                    const vpEnd = (scrollLeft + viewportWidth) / COL_WIDTH_PX;
                    const lx1 = (vpStart / ovSpan) * 1000;
                    const lx2 = (vpEnd / ovSpan) * 1000;
                    return (
                      <rect
                        x={lx1}
                        y={1}
                        width={Math.max(6, lx2 - lx1)}
                        height={36}
                        fill={isDark ? "rgba(99,102,241,0.16)" : "rgba(79,70,229,0.12)"}
                        stroke="#6366F1"
                        strokeWidth={1.5}
                        rx={3}
                        pointerEvents="none"
                      />
                    );
                  })()}
                </svg>

                {/* Crisp HTML coordinate ticks (never stretched on maximize!) */}
                <div
                  className={`flex items-center justify-between px-1.5 py-0.5 border-t font-mono text-[10px] tabular-nums ${
                    isDark
                      ? "border-white/[0.06] text-slate-400"
                      : "border-slate-100 text-slate-500"
                  }`}
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                    const col = Math.min(
                      Math.max(0, totalColumns - 1),
                      Math.round(frac * ovSpan),
                    );
                    const bp =
                      ((isMultiView && multiGrid
                        ? multiGrid.colToRefPos[col]
                        : activeResult.colToRefPos[col]) ?? 0) + 1;
                    return <span key={frac}>{bp.toLocaleString()} bp</span>;
                  })}
                </div>
              </div>
            </div>

            {/* 2. Difference Navigator & Track Toggles Bar */}
            <div
              className={`shrink-0 px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${
                isDark ? "border-white/10 bg-[#141926]" : "border-slate-200 bg-white"
              }`}
            >
              {/* Prev / Next Diff Controls + Filters */}
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    disabled={filteredDiffs.length === 0}
                    onClick={() => jumpToDiff(focusedDiffIdx - 1)}
                    className={`inline-flex items-center gap-0.5 rounded-md px-2 py-1 text-xs font-medium cursor-pointer disabled:opacity-40 ${p.buttonSecondary}`}
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </button>
                  <span className="font-mono text-[11px] px-1.5 tabular-nums">
                    {filteredDiffs.length === 0
                      ? "0 diffs"
                      : `${focusedDiffIdx + 1} / ${filteredDiffs.length}`}
                  </span>
                  <button
                    type="button"
                    disabled={filteredDiffs.length === 0}
                    onClick={() => jumpToDiff(focusedDiffIdx + 1)}
                    className={`inline-flex items-center gap-0.5 rounded-md px-2 py-1 text-xs font-medium cursor-pointer disabled:opacity-40 ${p.buttonSecondary}`}
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="h-4 w-px bg-slate-500/25 mx-1" />

                {(
                  [
                    ["all", "All"],
                    ["substitution", "SNPs"],
                    ["indel", "Indels"],
                    ["structural", "Structural"],
                    ["coding", "Coding"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDiffFilter(id)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                      diffFilter === id ? p.chipActive : p.chipInactive
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Multi-Sample Switcher & Feature/Translation Toggles */}
              <div className="flex flex-wrap items-center gap-1.5">
                {results.length > 1 && (
                  <div
                    className={`inline-flex rounded-md p-0.5 text-[11px] font-medium ${
                      isDark ? "bg-white/[0.06]" : "bg-slate-200/70"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setViewMode("multi")}
                      className={`rounded px-2 py-0.5 cursor-pointer ${
                        isMultiView
                          ? "bg-indigo-600 text-white"
                          : p.textMuted
                      }`}
                      title="Stack all loaded samples under the Reference (compact exploratory mode)"
                    >
                      All ({results.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("single")}
                      className={`rounded px-2 py-0.5 cursor-pointer ${
                        !isMultiView
                          ? "bg-indigo-600 text-white"
                          : p.textMuted
                      }`}
                      title="Inspect active sample with features and amino acid translations"
                    >
                      Single
                    </button>
                  </div>
                )}
                {!isMultiView && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowRefFeatures((v) => !v)}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                        showRefFeatures ? p.chipActive : p.chipInactive
                      }`}
                    >
                      Ref Features
                    </button>
                    {activeResult.sampleFeatures.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowSampleFeatures((v) => !v)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                          showSampleFeatures ? p.chipActive : p.chipInactive
                        }`}
                      >
                        Sample Features
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowTranslations((v) => !v)}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                        showTranslations ? p.chipActive : p.chipInactive
                      }`}
                    >
                      Translations
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowDiffTable((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                    showDiffTable ? p.chipActive : p.chipInactive
                  }`}
                >
                  Diffs ({filteredDiffs.length})
                  {showDiffTable ? (
                    <ChevronDown className="w-3 h-3" />
                  ) : (
                    <ChevronUp className="w-3 h-3" />
                  )}
                </button>
              </div>
            </div>

            {/* 3. Virtualized Horizontal Gapped Base-Level Viewer (Reference on TOP, wheel + grab-drag scrollable!) */}
            <div
              ref={scrollContainerRef}
              onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                if ((e.target as HTMLElement).closest("button")) return;
                const el = scrollContainerRef.current;
                if (!el) return;
                const rect = el.getBoundingClientRect();
                if (
                  e.clientX - rect.left >= el.clientWidth ||
                  e.clientY - rect.top >= el.clientHeight
                ) {
                  return;
                }
                e.preventDefault();
                panStartRef.current = {
                  x: e.clientX,
                  y: e.clientY,
                  scrollLeft: el.scrollLeft,
                  scrollTop: el.scrollTop,
                };
                setIsPanningSeq(true);
              }}
              className={`flex-1 min-h-[140px] overflow-x-auto overflow-y-auto relative font-mono select-none ${
                isPanningSeq ? "cursor-grabbing" : "cursor-grab"
              } ${isDark ? "bg-[#0B0E16]" : "bg-white"}`}
            >
              <div
                className="relative py-3"
                style={{
                  width: `${112 + totalColumns * COL_WIDTH_PX + 40}px`,
                }}
              >
                {isMultiView && multiGrid ? (
                  <>
                    {/* MULTI-SAMPLE EXPLORATORY MODE: Reference on top + all samples stacked underneath (features/translations hidden to save space) */}
                    <div className="flex items-stretch mb-1">
                      <div
                        className={`sticky left-0 z-20 w-28 h-[24px] shrink-0 px-2.5 flex items-center text-[11px] font-sans font-bold border-r truncate ${
                          isDark
                            ? "bg-[#0B0E16]/95 border-white/10 text-emerald-300"
                            : "bg-white/95 border-slate-200 text-emerald-700"
                        }`}
                        title={`Reference: ${reference.name}`}
                      >
                        <span className="truncate">Reference</span>
                      </div>
                      <div
                        className={`relative h-[24px] shrink-0 border-b ${
                          isDark ? "border-white/10" : "border-slate-200"
                        }`}
                        style={{ width: `${totalColumns * COL_WIDTH_PX}px` }}
                      >
                        {Array.from(
                          { length: Math.max(0, visEndCol - visStartCol) },
                          (_, i) => {
                            const col = visStartCol + i;
                            const rCh = multiGrid.refRow[col];
                            const isInsSlot = rCh === "-";
                            return (
                              <span
                                key={col}
                                style={{
                                  left: `${col * COL_WIDTH_PX}px`,
                                  width: `${COL_WIDTH_PX}px`,
                                }}
                                className={`absolute top-0 h-[24px] flex items-center justify-center text-[12.5px] leading-none font-semibold ${
                                  isInsSlot
                                    ? isDark
                                      ? "bg-violet-500/20 text-violet-300"
                                      : "bg-violet-50 text-violet-700"
                                    : isDark
                                      ? "text-emerald-200"
                                      : "text-emerald-900"
                                }`}
                              >
                                {rCh}
                              </span>
                            );
                          },
                        )}
                      </div>
                    </div>

                    {multiGrid.sampleRows.map((sRow) => {
                      const isActiveSample = activeResult.sampleId === sRow.sampleId;
                      return (
                        <div
                          key={sRow.sampleId}
                          className={`flex items-stretch ${
                            isActiveSample
                              ? isDark
                                ? "bg-indigo-500/[0.06]"
                                : "bg-indigo-50/50"
                              : ""
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveSampleId(sRow.sampleId);
                              setViewMode("single");
                            }}
                            title={`${sRow.sampleName} — click to inspect with features & translations`}
                            className={`sticky left-0 z-20 w-28 h-[22px] shrink-0 px-2.5 flex items-center text-left text-[11px] font-sans font-medium border-r truncate cursor-pointer ${
                              isActiveSample
                                ? isDark
                                  ? "bg-[#141A2B] border-white/15 text-indigo-200 font-semibold"
                                  : "bg-indigo-50 border-slate-200 text-indigo-800 font-semibold"
                                : isDark
                                  ? "bg-[#0B0E16]/95 border-white/10 text-slate-300 hover:text-white"
                                  : "bg-white/95 border-slate-200 text-slate-700 hover:text-slate-950"
                            }`}
                          >
                            <span className="truncate">{sRow.sampleName}</span>
                          </button>
                          <div
                            className="relative h-[22px] shrink-0"
                            style={{ width: `${totalColumns * COL_WIDTH_PX}px` }}
                          >
                            {Array.from(
                              { length: Math.max(0, visEndCol - visStartCol) },
                              (_, i) => {
                                const col = visStartCol + i;
                                const rCh = multiGrid.refRow[col];
                                const sCh = sRow.row[col];
                                const isUnaligned = sCh === " ";
                                const isIns = rCh === "-" && sCh !== "-" && !isUnaligned;
                                const isSharedInsGap = rCh === "-" && sCh === "-";
                                const isDel = rCh !== "-" && sCh === "-";
                                const isSub =
                                  !isUnaligned &&
                                  !isIns &&
                                  !isSharedInsGap &&
                                  !isDel &&
                                  rCh !== sCh;

                                let cellClass = isDark
                                  ? "text-slate-400"
                                  : "text-slate-600";
                                if (isSub) {
                                  cellClass = "bg-red-600 text-white font-bold";
                                } else if (isIns) {
                                  cellClass = isDark
                                    ? "bg-violet-500/40 text-violet-100 font-bold"
                                    : "bg-violet-100 text-violet-900 font-bold";
                                } else if (isDel) {
                                  cellClass = isDark
                                    ? "bg-rose-500/35 text-rose-200 font-bold"
                                    : "bg-rose-100 text-rose-800 font-bold";
                                } else if (isSharedInsGap || isUnaligned) {
                                  cellClass = isDark
                                    ? "text-slate-700"
                                    : "text-slate-300";
                                }

                                return (
                                  <span
                                    key={col}
                                    style={{
                                      left: `${col * COL_WIDTH_PX}px`,
                                      width: `${COL_WIDTH_PX}px`,
                                    }}
                                    className={`absolute top-0 h-[22px] flex items-center justify-center text-[12px] leading-none ${cellClass}`}
                                  >
                                    {isUnaligned ? "·" : sCh}
                                  </span>
                                );
                              },
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </>
                ) : (
                  <>
                    {/* SINGLE-SAMPLE DETAILED MODE: Reference on TOP, Sample below, always-labeled features, bright red mismatches */}
                    {/* Row 1: Reference Features (always labeled!) */}
                    {showRefFeatures && refFeatureLaneCount > 0 && (
                      <div className="flex items-stretch mb-1.5">
                        <div
                          className={`sticky left-0 z-20 w-28 shrink-0 self-stretch px-2.5 pt-0.5 text-[10.5px] font-sans font-semibold border-r ${
                            isDark
                              ? "bg-[#0B0E16]/95 border-white/10 text-emerald-300/80"
                              : "bg-white/95 border-slate-200 text-emerald-700"
                          }`}
                        >
                          Ref Feat
                        </div>
                        <div
                          className="relative shrink-0"
                          style={{
                            width: `${totalColumns * COL_WIDTH_PX}px`,
                            height: `${refFeatureLaneCount * 22}px`,
                          }}
                        >
                          {packedRefFeatures.map((feat) => {
                            if (feat.colEnd < visStartCol || feat.colStart > visEndCol) {
                              return null;
                            }
                            const left = feat.colStart * COL_WIDTH_PX;
                            const width = Math.max(
                              COL_WIDTH_PX,
                              (feat.colEnd - feat.colStart) * COL_WIDTH_PX - 2,
                            );
                            const right = left + width;
                            const isNarrow = width < 96;
                            const visBarStart = Math.max(left, scrollLeft);
                            const visBarEnd = Math.min(right, scrollLeft + viewportWidth);
                            const labelCenterPx =
                              visBarEnd > visBarStart
                                ? Math.max(
                                    Math.min(width / 2, 44),
                                    Math.min(
                                      Math.max(width / 2, width - 44),
                                      (visBarStart + visBarEnd) / 2 - left,
                                    ),
                                  )
                                : width / 2;
                            const barStyle = getFeatureBarStyle(feat.color, theme);
                            return (
                              <div
                                key={feat.id}
                                title={`${feat.name} (${feat.type}, bp ${feat.origStart + 1}..${feat.origEnd})`}
                                style={{
                                  left: `${left}px`,
                                  top: `${feat.lane * 22}px`,
                                  width: `${width}px`,
                                  ...barStyle,
                                }}
                                className={`absolute h-[19px] rounded border flex items-center font-sans text-[10.5px] font-semibold ${
                                  isNarrow ? "overflow-visible z-10 px-1" : "overflow-hidden"
                                }`}
                              >
                                <span
                                  className={
                                    isNarrow
                                      ? "whitespace-nowrap px-1 rounded shadow-xs"
                                      : "absolute top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap truncate px-1.5"
                                  }
                                  style={{
                                    left: isNarrow ? undefined : `${labelCenterPx}px`,
                                    maxWidth: isNarrow ? undefined : `${Math.max(48, width - 8)}px`,
                                    color: isDark ? "#F8FAFC" : "#0F172A",
                                    backgroundColor: isNarrow
                                      ? isDark
                                        ? "rgba(15,23,42,0.88)"
                                        : "rgba(255,255,255,0.92)"
                                      : undefined,
                                  }}
                                >
                                  {feat.strand === -1 ? "‹ " : "› "}
                                  {feat.name}
                                  {feat.strand === -1 ? " ‹" : " ›"}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Row 2: Reference Translations */}
                    {showTranslations && refPills.length > 0 && (
                      <div className="flex items-stretch mb-1">
                        <div
                          className={`sticky left-0 z-20 w-28 h-[20px] shrink-0 px-2.5 flex items-center text-[10.5px] font-sans font-medium border-r ${
                            isDark
                              ? "bg-[#0B0E16]/95 border-white/10 text-slate-400"
                              : "bg-white/95 border-slate-200 text-slate-500"
                          }`}
                        >
                          Ref AA
                        </div>
                        <div
                          className="relative h-[20px] shrink-0"
                          style={{ width: `${totalColumns * COL_WIDTH_PX}px` }}
                        >
                          {refPills.map((pill) => {
                            const baseCol = AA_PILL_COLORS[pill.aa] ?? {
                              bg: "#64748B",
                              fg: "#FFFFFF",
                            };
                            return (
                              <div
                                key={pill.key}
                                title={`Reference codon #${pill.aaIndex}: ${pill.aa}`}
                                style={{
                                  left: `${pill.colStart * COL_WIDTH_PX + 1}px`,
                                  width: `${pill.colSpan * COL_WIDTH_PX - 2}px`,
                                  backgroundColor: baseCol.bg,
                                  color: baseCol.fg,
                                }}
                                className="absolute top-[1px] h-[18px] rounded-[4px] flex items-center justify-center text-[10.5px] font-bold leading-none opacity-90"
                              >
                                {pill.aa}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Row 3: Reference DNA (ON TOP!) */}
                    <div className="flex items-stretch">
                      <div
                        className={`sticky left-0 z-20 w-28 h-[24px] shrink-0 px-2.5 flex items-center text-[11px] font-sans font-bold border-r truncate ${
                          isDark
                            ? "bg-[#0B0E16]/95 border-white/10 text-emerald-300"
                            : "bg-white/95 border-slate-200 text-emerald-700"
                        }`}
                        title={reference.name}
                      >
                        <span className="truncate">Reference</span>
                      </div>
                      <div
                        className="relative h-[24px] shrink-0"
                        style={{ width: `${totalColumns * COL_WIDTH_PX}px` }}
                      >
                        {Array.from(
                          { length: Math.max(0, visEndCol - visStartCol) },
                          (_, i) => {
                            const col = visStartCol + i;
                            const rCh = activeResult.alignedRef[col];
                            const sCh = activeResult.alignedSample[col];
                            const isIns = rCh === "-";
                            const isDel = sCh === "-";
                            const isSub = !isIns && !isDel && sCh !== " " && rCh !== sCh;
                            const isInv = inversionColSet.has(col);

                            let cellClass = isDark
                              ? "text-slate-200"
                              : "text-slate-800";
                            if (isIns) {
                              cellClass = isDark
                                ? "bg-violet-500/25 text-violet-300 font-bold"
                                : "bg-violet-50 text-violet-700 font-bold";
                            } else if (isDel) {
                              cellClass = isDark
                                ? "bg-rose-500/25 text-rose-100 font-bold"
                                : "bg-rose-50 text-rose-900 font-bold";
                            } else if (isSub) {
                              cellClass = isDark
                                ? "bg-red-500/25 text-red-200 font-bold"
                                : "bg-red-100 text-red-900 font-bold";
                            }

                            return (
                              <span
                                key={col}
                                style={{
                                  left: `${col * COL_WIDTH_PX}px`,
                                  width: `${COL_WIDTH_PX}px`,
                                }}
                                className={`absolute top-0 h-[24px] flex items-center justify-center text-[12.5px] leading-none ${cellClass} ${
                                  isInv ? "border-t-2 border-orange-500" : ""
                                }`}
                              >
                                {rCh}
                              </span>
                            );
                          },
                        )}
                        {focusedDiff &&
                          focusedDiff.colEnd > visStartCol &&
                          focusedDiff.colStart < visEndCol && (
                            <div
                              aria-hidden="true"
                              style={{
                                left: `${focusedDiff.colStart * COL_WIDTH_PX}px`,
                                width: `${Math.max(1, focusedDiff.colEnd - focusedDiff.colStart) * COL_WIDTH_PX}px`,
                              }}
                              className="pointer-events-none absolute top-0 h-[24px] rounded-[3px] border border-indigo-500 z-10"
                            />
                          )}
                      </div>
                    </div>

                    {/* Row 4: Sample DNA (directly below Reference, BRIGHT RED mismatches!) */}
                    <div className="flex items-stretch mt-0.5">
                      <div
                        className={`sticky left-0 z-20 w-28 h-[24px] shrink-0 px-2.5 flex items-center text-[11px] font-sans font-semibold border-r truncate ${
                          isDark
                            ? "bg-[#0B0E16]/95 border-white/10 text-indigo-300"
                            : "bg-white/95 border-slate-200 text-indigo-700"
                        }`}
                        title={activeResult.sampleName}
                      >
                        <span className="truncate">{activeResult.sampleName}</span>
                      </div>
                      <div
                        className="relative h-[24px] shrink-0"
                        style={{ width: `${totalColumns * COL_WIDTH_PX}px` }}
                      >
                        {Array.from(
                          { length: Math.max(0, visEndCol - visStartCol) },
                          (_, i) => {
                            const col = visStartCol + i;
                            const rCh = activeResult.alignedRef[col];
                            const sCh = activeResult.alignedSample[col];
                            const isIns = rCh === "-";
                            const isDel = sCh === "-";
                            const isUnaligned = sCh === " ";
                            const isSub = !isIns && !isDel && !isUnaligned && rCh !== sCh;
                            const isInv = inversionColSet.has(col);

                            let cellClass = isDark
                              ? "text-slate-300"
                              : "text-slate-700";
                            if (isSub) {
                              cellClass = "bg-red-600 text-white font-bold";
                            } else if (isIns) {
                              cellClass = isDark
                                ? "bg-violet-500/40 text-violet-100 font-bold"
                                : "bg-violet-100 text-violet-900 font-bold";
                            } else if (isDel) {
                              cellClass = isDark
                                ? "bg-rose-500/35 text-rose-200 font-bold"
                                : "bg-rose-100 text-rose-800 font-bold";
                            } else if (isUnaligned) {
                              cellClass = isDark ? "text-slate-700" : "text-slate-300";
                            }

                            return (
                              <span
                                key={col}
                                style={{
                                  left: `${col * COL_WIDTH_PX}px`,
                                  width: `${COL_WIDTH_PX}px`,
                                }}
                                className={`absolute top-0 h-[24px] flex items-center justify-center text-[12.5px] leading-none ${cellClass} ${
                                  isInv ? "border-b-2 border-orange-500" : ""
                                }`}
                              >
                                {isUnaligned ? "·" : sCh}
                              </span>
                            );
                          },
                        )}
                        {focusedDiff &&
                          focusedDiff.colEnd > visStartCol &&
                          focusedDiff.colStart < visEndCol && (
                            <div
                              aria-hidden="true"
                              style={{
                                left: `${focusedDiff.colStart * COL_WIDTH_PX}px`,
                                width: `${Math.max(1, focusedDiff.colEnd - focusedDiff.colStart) * COL_WIDTH_PX}px`,
                              }}
                              className="pointer-events-none absolute top-0 h-[24px] rounded-[3px] border border-indigo-500 z-10"
                            />
                          )}
                      </div>
                    </div>

                    {/* Row 6: Sample Translations */}
                    {showTranslations && samplePills.length > 0 && (
                      <div className="flex items-stretch mt-1">
                        <div
                          className={`sticky left-0 z-20 w-28 h-[20px] shrink-0 px-2.5 flex items-center text-[10.5px] font-sans font-medium border-r ${
                            isDark
                              ? "bg-[#0B0E16]/95 border-white/10 text-slate-400"
                              : "bg-white/95 border-slate-200 text-slate-500"
                          }`}
                        >
                          Sample AA
                        </div>
                        <div
                          className="relative h-[20px] shrink-0"
                          style={{ width: `${totalColumns * COL_WIDTH_PX}px` }}
                        >
                          {samplePills.map((pill) => {
                            const baseCol = AA_PILL_COLORS[pill.aa] ?? {
                              bg: "#64748B",
                              fg: "#FFFFFF",
                            };
                            return (
                              <div
                                key={pill.key}
                                title={`Sample codon #${pill.aaIndex}: ${pill.aa}${pill.changed ? " (CHANGED)" : ""}`}
                                style={{
                                  left: `${pill.colStart * COL_WIDTH_PX + 1}px`,
                                  width: `${pill.colSpan * COL_WIDTH_PX - 2}px`,
                                  backgroundColor: pill.changed
                                    ? "#DC2626"
                                    : baseCol.bg,
                                  color: pill.changed ? "#FFFFFF" : baseCol.fg,
                                }}
                                className={`absolute top-[1px] h-[18px] rounded-[4px] flex items-center justify-center text-[10.5px] font-bold leading-none ${
                                  pill.changed ? "ring-1 ring-red-300" : "opacity-85"
                                }`}
                              >
                                {pill.aa}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Row 7: Sample Features (if sample carried .gbk/.dna annotations, always labeled!) */}
                    {showSampleFeatures && sampleFeatureLaneCount > 0 && (
                      <div className="flex items-stretch mt-1.5">
                        <div
                          className={`sticky left-0 z-20 w-28 shrink-0 self-stretch px-2.5 pt-0.5 text-[10.5px] font-sans font-semibold border-r ${
                            isDark
                              ? "bg-[#0B0E16]/95 border-white/10 text-indigo-300/80"
                              : "bg-white/95 border-slate-200 text-indigo-700"
                          }`}
                        >
                          Sample Feat
                        </div>
                        <div
                          className="relative shrink-0"
                          style={{
                            width: `${totalColumns * COL_WIDTH_PX}px`,
                            height: `${sampleFeatureLaneCount * 22}px`,
                          }}
                        >
                          {packedSampleFeatures.map((feat) => {
                            if (feat.colEnd < visStartCol || feat.colStart > visEndCol) {
                              return null;
                            }
                            const left = feat.colStart * COL_WIDTH_PX;
                            const width = Math.max(
                              COL_WIDTH_PX,
                              (feat.colEnd - feat.colStart) * COL_WIDTH_PX - 2,
                            );
                            const right = left + width;
                            const isNarrow = width < 96;
                            const visBarStart = Math.max(left, scrollLeft);
                            const visBarEnd = Math.min(right, scrollLeft + viewportWidth);
                            const labelCenterPx =
                              visBarEnd > visBarStart
                                ? Math.max(
                                    Math.min(width / 2, 44),
                                    Math.min(
                                      Math.max(width / 2, width - 44),
                                      (visBarStart + visBarEnd) / 2 - left,
                                    ),
                                  )
                                : width / 2;
                            const barStyle = getFeatureBarStyle(feat.color, theme);
                            return (
                              <div
                                key={feat.id}
                                title={`${feat.name} (${feat.type})`}
                                style={{
                                  left: `${left}px`,
                                  top: `${feat.lane * 22}px`,
                                  width: `${width}px`,
                                  ...barStyle,
                                }}
                                className={`absolute h-[19px] rounded border flex items-center font-sans text-[10.5px] font-semibold ${
                                  isNarrow ? "overflow-visible z-10 px-1" : "overflow-hidden"
                                }`}
                              >
                                <span
                                  className={
                                    isNarrow
                                      ? "whitespace-nowrap px-1 rounded shadow-xs"
                                      : "absolute top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap truncate px-1.5"
                                  }
                                  style={{
                                    left: isNarrow ? undefined : `${labelCenterPx}px`,
                                    maxWidth: isNarrow ? undefined : `${Math.max(48, width - 8)}px`,
                                    color: isDark ? "#F8FAFC" : "#0F172A",
                                    backgroundColor: isNarrow
                                      ? isDark
                                        ? "rgba(15,23,42,0.88)"
                                        : "rgba(255,255,255,0.92)"
                                      : undefined,
                                  }}
                                >
                                  {feat.strand === -1 ? "‹ " : "› "}
                                  {feat.name}
                                  {feat.strand === -1 ? " ‹" : " ›"}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}

                {/* Bottom Reference Coordinate Ruler */}
                <div className="flex items-stretch mt-2">
                  <div
                    className={`sticky left-0 z-20 w-28 h-[18px] shrink-0 px-2.5 flex items-center text-[10px] font-sans border-r border-t ${
                      isDark
                        ? "bg-[#0B0E16]/95 border-white/10 text-slate-500"
                        : "bg-white/95 border-slate-200 text-slate-400"
                    }`}
                  >
                    Ref bp
                  </div>
                  <div
                    className={`relative h-[18px] shrink-0 border-t ${
                      isDark ? "border-white/10" : "border-slate-200"
                    }`}
                    style={{ width: `${totalColumns * COL_WIDTH_PX}px` }}
                  >
                    {Array.from(
                      { length: Math.max(0, visEndCol - visStartCol) },
                      (_, i) => {
                        const col = visStartCol + i;
                        const rCh =
                          isMultiView && multiGrid
                            ? multiGrid.refRow[col]
                            : activeResult.alignedRef[col];
                        if (rCh === "-") return null;
                        const bp1 =
                          ((isMultiView && multiGrid
                            ? multiGrid.colToRefPos[col]
                            : activeResult.colToRefPos[col]) ?? 0) + 1;
                        if (bp1 !== 1 && bp1 % 10 !== 0) return null;
                        return (
                          <span
                            key={col}
                            style={{ left: `${col * COL_WIDTH_PX}px` }}
                            className={`absolute top-0.5 text-[10px] tabular-nums whitespace-nowrap ${
                              isDark ? "text-slate-500" : "text-slate-400"
                            }`}
                          >
                            {bp1.toLocaleString()}
                          </span>
                        );
                      },
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* 4. Categorized Differences Table (Resizable Collapsible Bottom Drawer) */}
            {showDiffTable && (
              <>
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Resize differences panel"
                  title="Drag to resize differences panel · Double-click to reset height"
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    diffResizeStartRef.current = {
                      y: e.clientY,
                      height: diffDrawerHeight,
                    };
                    setIsResizingDiffDrawer(true);
                  }}
                  onDoubleClick={() => setDiffDrawerHeight(176)}
                  className={`shrink-0 h-2.5 border-t flex items-center justify-center cursor-row-resize select-none group transition-colors ${
                    isResizingDiffDrawer
                      ? isDark
                        ? "border-indigo-400/60 bg-indigo-500/20"
                        : "border-indigo-400 bg-indigo-100"
                      : isDark
                        ? "border-white/10 bg-[#131824] hover:bg-indigo-500/15"
                        : "border-slate-200 bg-slate-100/80 hover:bg-indigo-50"
                  }`}
                >
                  <span
                    className={`w-10 h-1 rounded-full transition-colors ${
                      isResizingDiffDrawer
                        ? "bg-indigo-400"
                        : isDark
                          ? "bg-white/20 group-hover:bg-indigo-400"
                          : "bg-slate-300 group-hover:bg-indigo-500"
                    }`}
                  />
                </div>
                <div
                  style={{ height: `${diffDrawerHeight}px` }}
                  className={`shrink-0 overflow-y-auto ${
                    isDark
                      ? "bg-[#0E121C]"
                      : "bg-slate-50/70"
                  }`}
                >
                {filteredDiffs.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-emerald-500 font-medium gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    No differences in this filter category.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead
                      className={`sticky top-0 z-10 text-[10.5px] uppercase tracking-wider border-b ${
                        isDark
                          ? "bg-[#151A28] border-white/10 text-slate-400"
                          : "bg-slate-100 border-slate-200 text-slate-600"
                      }`}
                    >
                      <tr>
                        <th className="py-1.5 px-3 w-10">#</th>
                        <th className="py-1.5 px-2 w-24">Type</th>
                        <th className="py-1.5 px-2 w-28">Ref Pos</th>
                        <th className="py-1.5 px-2">Change / Size</th>
                        <th className="py-1.5 px-2 w-32">Impact</th>
                        <th className="py-1.5 px-3">Feature</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] font-mono text-[11px]">
                      {filteredDiffs.map((d, idx) => {
                        const isFocused = idx === focusedDiffIdx;
                        const kBadge = diffKindBadge(d.kind, isDark);
                        return (
                          <tr
                            key={d.id}
                            onClick={() => {
                              setFocusedDiffIdx(idx);
                              scrollToColumn(diffToDisplayCol(d));
                              if (onSelectRangeOnPlasmid) {
                                onSelectRangeOnPlasmid(
                                  d.refStart,
                                  Math.max(d.refStart + 1, d.refEnd),
                                );
                              }
                            }}
                            className={`cursor-pointer transition-colors ${
                              isFocused
                                ? isDark
                                  ? "bg-indigo-500/20"
                                  : "bg-indigo-50"
                                : isDark
                                  ? "hover:bg-white/[0.04]"
                                  : "hover:bg-white"
                            }`}
                          >
                            <td className={`py-1.5 px-3 ${p.textMuted}`}>
                              {idx + 1}
                            </td>
                            <td className="py-1.5 px-2 font-sans">
                              <span
                                className={`inline-block rounded border px-1.5 py-0.2 text-[10px] font-semibold ${kBadge.className}`}
                              >
                                {kBadge.label}
                              </span>
                            </td>
                            <td className="py-1.5 px-2 tabular-nums">
                              {(d.refStart + 1).toLocaleString()}
                              {d.refEnd > d.refStart + 1
                                ? `..${d.refEnd.toLocaleString()}`
                                : ""}
                            </td>
                            <td className="py-1.5 px-2">
                              {d.kind === "substitution"
                                ? `${d.refBases} → ${d.sampleBases}`
                                : d.kind === "insertion"
                                  ? `+${d.lengthBp.toLocaleString()} bp (${d.sampleBases})`
                                  : d.kind === "deletion"
                                    ? `−${d.lengthBp.toLocaleString()} bp (${d.refBases})`
                                    : `${d.lengthBp.toLocaleString()} bp inverted`}
                            </td>
                            <td className="py-1.5 px-2 font-sans">
                              <span
                                className={
                                  d.impact === "missense" ||
                                  d.impact === "nonsense" ||
                                  d.impact === "frameshift" ||
                                  d.impact === "structural"
                                    ? isDark
                                      ? "text-rose-300 font-semibold"
                                      : "text-rose-700 font-semibold"
                                    : p.textMuted
                                }
                              >
                                {d.aaChange
                                  ? `${d.impact} (${d.aaChange})`
                                  : d.impact.replace("_", " ")}
                              </span>
                            </td>
                            <td className={`py-1.5 px-3 font-sans truncate max-w-[200px] ${p.textMuted}`}>
                              {d.featureName ?? "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                </div>
              </>
            )}
          </div>
        )}
          </div>
        </div>

        {/* Drag overlay */}
        {isDragging && (
          <div className="pointer-events-none absolute inset-2 z-50 rounded-xl border-2 border-dashed border-indigo-400 bg-indigo-950/75 backdrop-blur-xs flex flex-col items-center justify-center text-white">
            <FileUp className="w-8 h-8 mb-2 text-indigo-300" />
            <div className="text-sm font-semibold">
              Drop sequencing file or plasmid to align against {reference.name}
            </div>
            <div className="text-xs text-indigo-200 mt-1">
              Supports .gbk, .fasta, .fastq, .ab1, .dna from disk, Folder Tree, or Scratchpad
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};
