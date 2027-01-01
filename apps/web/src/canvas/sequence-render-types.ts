import type {
  AlignmentRecord,
  AlignmentVariant,
  Construct,
  CutSite,
  Feature,
  Primer,
  PrimerBindingKind,
} from "@pstash/bio-core";
import type { RowLayoutTable } from "./adaptive-row-layout";
import type { RectHitTarget, LanePackingResult } from "./geometry";
import type { FragmentColorSpan, SequenceBaseColorScheme } from "./sequence-base-colors";
import type { IndexedCutSite } from "./sequence-cut-sites";
import type { CdsInterval } from "./sequence-codons";
import type { getCanvasTheme } from "./theme";

export type TranslationTrackMode = "none" | "cds" | "frames_forward" | "frames_6";
export type AminoAcidFormat = "1-letter" | "3-letter";

export interface SequenceTrackVisibility {
  indices: boolean;
  complement: boolean;
  translation: TranslationTrackMode;
  aminoAcidFormat: AminoAcidFormat;
  features: boolean;
  enzymes: boolean;
  uniqueCuttersOnly: boolean;
  primers: boolean;
  alignments: boolean;
  groupBases: boolean;
  adaptiveRowHeight: boolean;
  baseColorScheme: SequenceBaseColorScheme;
}

export interface StagedSequenceEditVisual {
  mode: "insert" | "replace" | "delete";
  start: number;
  end: number;
  wrapsOrigin?: boolean;
}

export interface CodonHitData {
  startBp: number;
  endBp: number;
  phase: number;
  laneIndex: number;
  /** Feature whose translation drew this codon (CDS-aligned mode only). */
  feature?: Feature;
}

export interface HoverInfo {
  bp: number;
  boundaryBp: number;
  row: number;
  x: number;
  y: number;
  feature?: Feature;
  site?: CutSite;
  primer?: Primer;
  primerItem?: PrecomputedPrimer;
  variant?: AlignmentVariant;
}

export interface PrecomputedPrimer {
  id: string;
  bindingId: string;
  primer: Primer;
  start: number;
  end: number;
  lane: number;
  strand: 1 | -1;
  isStartSegment: boolean;
  isEndSegment: boolean;
  /** Annealed primer nucleotide letters oriented left-to-right across [start, end). */
  displayAnnealBases: string;
  /** 0-indexed construct bp coordinates within [start, end) that mismatch the template. */
  mismatchBps: Set<number>;
  /** Total mismatches across all segments of this binding site. */
  totalMismatches: number;
  /** Total annealed length in bp across all segments of this binding site. */
  annealingLength: number;
  /** Non-annealing 5' overhang length in nt. */
  tailLength: number;
  /** 5' overhang letters oriented left-to-right for rendering at the 5' end. */
  overhangBases: string;
  /** Non-annealing 3' overhang length in nt (for 5'-only secondary binding sites). */
  threePrimeTailLength: number;
  /** 3' overhang letters oriented left-to-right for rendering at the 3' end. */
  threePrimeOverhangBases?: string;
  bindingKind: PrimerBindingKind;
  isSecondarySite?: boolean;
  /** Full binding site coordinates (may wrap origin when bindingStart > bindingEnd). */
  bindingStart: number;
  bindingEnd: number;
  /** Effective annealing melting temperature (°C) if available. */
  tm?: number;
}

export interface SequenceRenderProps {
  construct: Construct;
  seq: string;
  seqLength: number;
  theme: ReturnType<typeof getCanvasTheme>;
  tracks: SequenceTrackVisibility;
  cdsIntervals: readonly CdsInterval[];
  packedFeatures: LanePackingResult<Feature>;
  precomputedPrimers: { items: PrecomputedPrimer[] };
  indexedCutSites: readonly IndexedCutSite[];
  activeAlignments: readonly AlignmentRecord[];
  variantByPos: ReadonlyMap<number, AlignmentVariant>;
  fragmentColorSpans: readonly FragmentColorSpan[];
  monoComplementColor: string;
  selectedFeatureId: string | null;
  cursorBp: number | null;
  directEditMode: boolean;
  stagedEdit: StagedSequenceEditVisual | null;
}

// Shared across the visible rows of a single frame. Drawing passes append hit
// targets in paint order; the canvas publishes the completed arrays after drawing.
export interface SequenceFrame {
  ctx: CanvasRenderingContext2D;
  p: SequenceRenderProps;
  table: RowLayoutTable;
  width: number;
  dpr: number;
  hover: HoverInfo | null;
  hasSelection: boolean;
  selIntervals: Array<[number, number]>;
  searchIntervals: Array<{ start: number; end: number; active: boolean }>;
  stagedIntervals: Array<[number, number]>;
  selStartBp: number | null;
  selEndBp: number | null;
  codonFont: string;
  bpToRowX: (col: number) => number;
  drag: {
    mode: "none" | "select" | "resize_start" | "resize_end" | "scrollbar";
    anchorBp: number;
  };
  hoveredHandle: "start" | "end" | null;
  caretVisible: boolean;
  featureHits: RectHitTarget<Feature>[];
  enzymeHits: RectHitTarget<CutSite>[];
  primerHits: RectHitTarget<PrecomputedPrimer>[];
  codonHits: RectHitTarget<CodonHitData>[];
  selectionHandleHits: RectHitTarget<"start" | "end">[];
}

export interface SequenceRow {
  row: number;
  rowStartBp: number;
  rowEndBp: number;
  rowLen: number;
  rowTop: number;
  rm: RowLayoutTable["baseMetrics"];
}
