/**
 * SequenceCanvas — 120fps Virtualized Retina HTML5 Canvas 2D double-stranded DNA viewer.
 *
 * Handles 100 kb–200 kb+ constructs with zero lag via O(1) viewport row virtualization,
 * binary-searched cut sites, precomputed complement colors & primer mismatches, and
 * ref-backed zero-lag trackpad scrolling + distance-clamped smooth jump glide.
 *
 * Tracks:
 * - 5'->3' top strand & 3'->5' complementary bottom strand in crisp 13px monospace
 * - Coordinate ruler every 10 bp + tabular-nums left gutter
 * - CDS-aligned, 3-frame, or 6-frame amino acid translation (handles row-wrapped codons)
 * - Restriction enzyme cleavage glyphs with split row-wrapping brackets & deduplicated pills
 * - Feature bars/arrows packed into non-overlapping lanes (origin-wrapping safe)
 * - Lane-packed primer binding arrows with 5' flap & precomputed base mismatch markers
 * - Alignment / sequencing verification read tracks with origin-wrapping & SNP/indel diffs
 */

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type AlignmentRecord,
  type AlignmentResult,
  type AlignmentVariant,
  type Construct,
  type CutSite,
  type Feature,
  type Primer,
  type PrimerBindingKind,
  type PrimerHybridizationParams,
  complement,
  findPrimerBindingSites,
  iupacMatchesBase,
} from "@pstash/bio-core";
import {
  type CanvasThemeMode,
  type FontPreset,
  drawCanvasTooltip,
  getCanvasTheme,
  getFeatureColor,
  setupRetinaCanvas,
  snapHairline,
  traceRoundedRect,
  useCanvasFontPreset,
  useCanvasFontReady,
  useDevicePixelRatio,
  withAlpha,
} from "./theme";
import {
  type RectHitTarget,
  type SequenceSelection,
  bpToRowCol,
  clampBp,
  colToPixelX,
  formatBp,
  getLinearFeatureSpans,
  normalizeCircularRange,
  packIntervalsIntoLanes,
} from "./geometry";
import {
  type RowLayoutTable,
  computeScrollTopForAnchorAdaptive,
  computeTopScrollAnchorAdaptive,
  findRowAtY,
  getVisibleRowRange,
} from "./adaptive-row-layout";
import { drawSequenceBases } from "./drawSequenceBases";
import { drawCutSites } from "./drawCutSites";
import { drawTranslation } from "./drawTranslation";
import { drawFeatures } from "./drawFeatures";
import { drawPrimers } from "./drawPrimers";
import { drawAlignments } from "./drawAlignments";
import { drawSelectionOverlay } from "./drawSelectionOverlay";
import type {
  SequenceFrame,
  SequenceTrackVisibility,
  StagedSequenceEditVisual,
  PrecomputedPrimer,
  CodonHitData,
} from "./sequence-render-types";
import { useSequenceGestures } from "./useSequenceGestures";
import { useSequencePointer } from "./useSequencePointer";
import { useSequenceClicks } from "./useSequenceClicks";
import { useSequenceKeyboard } from "./useSequenceKeyboard";
import { useSequenceCanvasRefs } from "./useSequenceCanvasRefs";
import type { SequenceInput } from "./sequence-input";
import { useSequenceLayout } from "./useSequenceLayout";
import * as hitTest from "./sequence-hit-testing";
import {
  getSequenceScrollPosition,
  saveSequenceScrollPosition,
} from "./sequence-scroll-memory";
import {
  computeFrameDtSec,
  damp,
  easeOutQuart,
  prefersReducedMotion,
} from "./motion";
import {
  type FragmentColorSpan,
  extractConstructFragmentSpans,
} from "./sequence-base-colors";

import {
  type CdsInterval,
  buildCdsIntervals,
} from "./sequence-codons";
import { type IndexedCutSite, indexCutSites } from "./sequence-cut-sites";

export { buildCdsIntervals, computeCdsRowCodons } from "./sequence-codons";
export type { CdsInterval, CdsRowCodon } from "./sequence-codons";

export type {
  AminoAcidFormat,
  SequenceTrackVisibility,
  StagedSequenceEditVisual,
  TranslationTrackMode,
} from "./sequence-render-types";

export const DEFAULT_SEQUENCE_TRACKS: SequenceTrackVisibility = {
  indices: true,
  complement: true,
  translation: "cds",
  aminoAcidFormat: "1-letter",
  features: true,
  enzymes: true,
  uniqueCuttersOnly: false,
  primers: true,
  alignments: true,
  groupBases: true,
  adaptiveRowHeight: true,
  baseColorScheme: "base",
};

export interface SequenceCanvasContextHit {
  bp: number;
  feature?: Feature;
  site?: CutSite;
  primer?: Primer;
}

export interface SequenceSearchHighlight {
  start: number;
  end: number;
  wrapsOrigin?: boolean;
}

export type DirectEditKeyAction =
  | { kind: "type"; base: string }
  | { kind: "backspace" }
  | { kind: "delete" }
  | { kind: "commit" }
  | { kind: "cancel" }
  | { kind: "click_away" };

export interface SequenceCanvasProps {
  construct: Construct;
  cutSites?: CutSite[];
  alignments?: AlignmentRecord[];
  alignedReads?: AlignmentResult[];
  extraTranslationFeatures?: readonly Feature[];
  selection?: SequenceSelection | null;
  selectedFeatureId?: string | null;
  searchHighlights?: SequenceSearchHighlight[];
  activeSearchIndex?: number;
  directEditMode?: boolean;
  cursorBp?: number | null;
  stagedEdit?: StagedSequenceEditVisual | null;
  theme?: CanvasThemeMode;
  fontPreset?: FontPreset;
  colorBlindSafe?: boolean;
  tracks?: Partial<SequenceTrackVisibility>;
  basesPerRow?: number;
  primerHybridization?: PrimerHybridizationParams;
  className?: string;
  onSelectionChange?: (selection: SequenceSelection | null) => void;
  onCursorChange?: (bp: number | null) => void;
  onDirectEditKey?: (action: DirectEditKeyAction) => void;
  onFeatureClick?: (feature: Feature) => void;
  onFeatureDoubleClick?: (feature: Feature) => void;
  onCutSiteClick?: (site: CutSite) => void;
  onCutSiteDoubleClick?: (site: CutSite) => void;
  onPrimerClick?: (primer: Primer) => void;
  onPrimerDoubleClick?: (primer: Primer) => void;
  onHoverPositionChange?: (bp: number | null) => void;
  /** Push-based notification fired whenever scrollTop, canvas size, or total layout height changes. */
  onViewportChange?: () => void;
  onContextMenuCanvas?: (
    e: React.MouseEvent<HTMLCanvasElement>,
    hit: SequenceCanvasContextHit | null
  ) => void;
}

export interface SequenceCanvasAnchorRect {
  /** Viewport client X coordinate of the base/caret left edge. */
  x: number;
  /** Viewport client Y coordinate of the top DNA strand at that row. */
  y: number;
  /** Height of the DNA strand band (top strand + optional complement) in viewport px. */
  height: number;
}

export interface SequenceCanvasHandle {
  scrollToPosition: (bp: number, behavior?: "smooth" | "instant") => void;
  scrollToSelection: () => void;
  getVisibleRange: () => { start: number; end: number };
  getAnchorScreenRect: (bp: number) => SequenceCanvasAnchorRect | null;
  focus: () => void;
}

export const SequenceCanvas = forwardRef<SequenceCanvasHandle, SequenceCanvasProps>(
  function SequenceCanvas(
    {
      construct,
      cutSites = [],
      alignments,
      alignedReads = [],
      extraTranslationFeatures,
      selection = null,
      selectedFeatureId = null,
      searchHighlights,
      activeSearchIndex = 0,
      directEditMode = false,
      cursorBp = null,
      stagedEdit = null,
      theme: themeMode = "dark",
      fontPreset,
      colorBlindSafe = false,
      tracks: tracksProp,
      basesPerRow: basesPerRowProp,
      primerHybridization,
      className = "",
      onSelectionChange,
      onCursorChange,
      onDirectEditKey,
      onFeatureClick,
      onFeatureDoubleClick,
      onCutSiteClick,
      onCutSiteDoubleClick,
      onPrimerClick,
      onPrimerDoubleClick,
      onHoverPositionChange,
      onViewportChange,
      onContextMenuCanvas,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRefs = useSequenceCanvasRefs(selection);
    const {
      canvasRef,
      sizeRef,
      scrollRef,
      dragRef,
      hoverRef,
      zoomScaleRef,
      lastClickTargetRef,
      scrollbarHoveredRef,
      activeSelectionRef,
      selectionAnchorRef,
      selectionFocusRef,
      caretBlinkVisibleRef,
      featureHitsRef,
      enzymeHitsRef,
      primerHitsRef,
      codonHitsRef,
      selectionHandleHitsRef,
      hoveredSelectionHandleRef,
      scrollbarThumbRef,
    } = canvasRefs;
    const rafIdRef = useRef<number | null>(null);
    const lastFrameTsRef = useRef<number>(0);

    const pulseTargetRef = useRef<{ bp: number; startTs: number } | null>(null);

    const canvasFocusedRef = useRef(false);
    const [caretFocused, setCaretFocused] = useState(false);
    const prevDirectEditRef = useRef(directEditMode);
    const pendingSelectionRef = useRef<{ hasPending: boolean; sel: SequenceSelection | null }>({
      hasPending: false,
      sel: null,
    });
    const selectionEmitRafRef = useRef<number | null>(null);
    const lastLayoutRef = useRef<{
      constructId: string;
      basesPerRow: number;
      table: RowLayoutTable;
      seqLength: number;
    } | null>(null);
    const lastDatasetRangeRef = useRef<string>("");
    const lastViewportSigRef = useRef<string>("");

    const getLogicalSize = useCallback(() => {
      const zoom = zoomScaleRef.current;
      return {
        width: sizeRef.current.width / zoom,
        height: sizeRef.current.height / zoom,
      };
    }, []);

    const measureContainerSize = useCallback(() => {
      const container = containerRef.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          sizeRef.current = { width: rect.width, height: rect.height };
        }
      }
      return getLogicalSize();
    }, [getLogicalSize]);

    useEffect(() => {
      if (
        dragRef.current.mode !== "select" &&
        dragRef.current.mode !== "resize_start" &&
        dragRef.current.mode !== "resize_end"
      ) {
        const prev = activeSelectionRef.current;
        activeSelectionRef.current = selection;
        if (!selection) {
          selectionAnchorRef.current = null;
          selectionFocusRef.current = null;
        } else if (!prev || prev.start !== selection.start || prev.end !== selection.end) {
          selectionAnchorRef.current = selection.start;
          selectionFocusRef.current = selection.end;
        }
      }
    }, [selection]);

    const tracks: SequenceTrackVisibility = useMemo(
      () => ({ ...DEFAULT_SEQUENCE_TRACKS, ...tracksProp }),
      [tracksProp]
    );

    const activeFontPreset = useCanvasFontPreset(fontPreset);
    const theme = useMemo(
      () => getCanvasTheme(themeMode, { colorBlindSafe, fontPreset: activeFontPreset }),
      [themeMode, colorBlindSafe, activeFontPreset]
    );
    const seq = construct.sequence;
    const seqLength = seq.length;
    const activeAlignments = alignments ?? construct.alignments ?? [];
    const fragmentColorSpans = useMemo<FragmentColorSpan[]>(
      () => extractConstructFragmentSpans(construct, theme.mode),
      [construct, theme.mode],
    );
    const monoComplementColor = useMemo(
      () => withAlpha(theme.textPrimary, 0.72),
      [theme.textPrimary],
    );

    // Precompute CDS intervals for CDS-aligned translation mode (including circular origin boundary metadata!)
    const cdsIntervals = useMemo<CdsInterval[]>(
      () =>
        buildCdsIntervals(
          extraTranslationFeatures && extraTranslationFeatures.length > 0
            ? [...construct.features, ...extraTranslationFeatures]
            : construct.features,
          construct.topology,
          seqLength,
        ),
      [construct.features, extraTranslationFeatures, construct.topology, seqLength]
    );

    // Precompute lane-packed features
    const packedFeatures = useMemo(() => {
      const items: Array<{ id: string; start: number; end: number; priority: number; data: Feature }> = [];
      for (const f of construct.features) {
        const prio = f.type === "CDS" || f.type === "resistance" ? 3 : 1;
        getLinearFeatureSpans(f, seqLength).forEach((sp, i) => {
          items.push({ id: `${f.id}:${i}`, start: sp.start, end: sp.end, priority: prio, data: f });
        });
      }
      return packIntervalsIntoLanes(items, Math.max(1, seqLength), {
        circular: false,
        minGapBp: 0,
        maxLanes: 4,
      });
    }, [construct.features, seqLength]);

    // Precompute lane-packed primers, aligned base strings, IUPAC-aware mismatches, overhangs,
    // and optional secondary binding sites (splits origin-wrapping primers cleanly!)
    const precomputedPrimers = useMemo<{
      items: PrecomputedPrimer[];
      forwardLaneCount: number;
      reverseLaneCount: number;
    }>(() => {
      if (!tracks.primers || construct.primers.length === 0 || seqLength <= 0) {
        return { items: [], forwardLaneCount: 0, reverseLaneCount: 0 };
      }

      const upperSeq = seq.toUpperCase();
      const reverseStr = (s: string) => s.split("").reverse().join("");

      interface PrimerSpanData {
        bindingId: string;
        primer: Primer;
        strand: 1 | -1;
        isStartSegment: boolean;
        isEndSegment: boolean;
        displayAnnealBases: string;
        mismatchBps: Set<number>;
        totalMismatches: number;
        annealingLength: number;
        tailLength: number;
        overhangBases: string;
        threePrimeTailLength: number;
        threePrimeOverhangBases?: string;
        bindingKind: PrimerBindingKind;
        isSecondarySite?: boolean;
        bindingStart: number;
        bindingEnd: number;
        tm?: number;
      }

      const primerSpans: Array<{
        id: string;
        start: number;
        end: number;
        priority: number;
        data: PrimerSpanData;
      }> = [];

      const pushBindingInstance = (opts: {
        bindingId: string;
        primer: Primer;
        strand: 1 | -1;
        bindingStart: number;
        bindingEnd: number;
        rawAnneal5To3: string;
        raw5Overhang5To3: string;
        raw3Overhang5To3: string;
        bindingKind: PrimerBindingKind;
        isSecondarySite: boolean;
        priority: number;
        tm?: number;
      }) => {
        const {
          bindingId,
          primer: pr,
          strand,
          bindingStart,
          bindingEnd,
          rawAnneal5To3,
          raw5Overhang5To3,
          raw3Overhang5To3,
          bindingKind,
          isSecondarySite,
          priority,
          tm,
        } = opts;

        const wraps =
          construct.topology === "circular" && bindingStart > bindingEnd && seqLength > 0;
        const segments: Array<{
          segId: string;
          start: number;
          end: number;
          annealOffset: number;
          isStartSegment: boolean;
          isEndSegment: boolean;
        }> = [];

        if (wraps) {
          const tailSegLen = seqLength - bindingStart;
          const hasHeadSeg = bindingEnd > 0;
          if (tailSegLen > 0) {
            segments.push({
              segId: `${bindingId}:0`,
              start: bindingStart,
              end: seqLength,
              annealOffset: 0,
              isStartSegment: true,
              isEndSegment: !hasHeadSeg,
            });
          }
          if (hasHeadSeg) {
            segments.push({
              segId: `${bindingId}:1`,
              start: 0,
              end: Math.min(seqLength, bindingEnd),
              annealOffset: tailSegLen,
              isStartSegment: false,
              isEndSegment: true,
            });
          }
        } else {
          const s = Math.max(0, Math.min(seqLength, Math.min(bindingStart, bindingEnd)));
          const e = Math.max(0, Math.min(seqLength, Math.max(bindingStart, bindingEnd)));
          if (e > s) {
            segments.push({
              segId: bindingId,
              start: s,
              end: e,
              annealOffset: 0,
              isStartSegment: true,
              isEndSegment: true,
            });
          }
        }

        if (segments.length === 0) return;

        // Orient sequences left-to-right along the forward construct strand:
        // +1: 5'->3' left-to-right (matches top strand)
        // -1: 3'<-5' left-to-right = reversed 5'->3' sequence (matches bottom complement strand)
        const fullDisplayAnneal =
          strand === 1 ? rawAnneal5To3.toUpperCase() : reverseStr(rawAnneal5To3.toUpperCase());
        const overhangBases =
          strand === 1
            ? raw5Overhang5To3.toUpperCase()
            : reverseStr(raw5Overhang5To3.toUpperCase());
        const threePrimeOverhangBases =
          raw3Overhang5To3.length > 0
            ? strand === 1
              ? raw3Overhang5To3.toUpperCase()
              : reverseStr(raw3Overhang5To3.toUpperCase())
            : undefined;

        const segmentResults = segments.map((seg) => {
          const segLen = seg.end - seg.start;
          const displayAnnealBases = fullDisplayAnneal.slice(
            seg.annealOffset,
            seg.annealOffset + segLen
          );
          const mismatchBps = new Set<number>();
          for (let offset = 0; offset < displayAnnealBases.length; offset++) {
            const bp = seg.start + offset;
            if (bp < 0 || bp >= seqLength) continue;
            const primerBase = displayAnnealBases[offset];
            const topBase = upperSeq[bp];
            const expectedBase = strand === 1 ? topBase : complement(topBase);
            if (!iupacMatchesBase(primerBase, expectedBase)) {
              mismatchBps.add(bp);
            }
          }
          return { seg, displayAnnealBases, mismatchBps };
        });

        const totalMismatches = segmentResults.reduce((acc, r) => acc + r.mismatchBps.size, 0);
        const annealingLength = segments.reduce((acc, seg) => acc + (seg.end - seg.start), 0);

        for (const { seg, displayAnnealBases, mismatchBps } of segmentResults) {
          primerSpans.push({
            id: seg.segId,
            start: seg.start,
            end: seg.end,
            priority,
            data: {
              bindingId,
              primer: pr,
              strand,
              isStartSegment: seg.isStartSegment,
              isEndSegment: seg.isEndSegment,
              displayAnnealBases,
              mismatchBps,
              totalMismatches,
              annealingLength,
              tailLength: raw5Overhang5To3.length,
              overhangBases,
              threePrimeTailLength: raw3Overhang5To3.length,
              threePrimeOverhangBases,
              bindingKind,
              isSecondarySite,
              bindingStart,
              bindingEnd,
              tm,
            },
          });
        }
      };

      // 1. Primary attached primers
      for (const pr of construct.primers) {
        const cleanSeq = pr.sequence.trim().toUpperCase();
        const tail = Math.max(0, Math.min(cleanSeq.length, pr.tailLength ?? 0));
        const threePrimeTail = Math.max(
          0,
          Math.min(cleanSeq.length - tail, pr.threePrimeTailLength ?? 0)
        );
        const annealEndIdx =
          threePrimeTail > 0 ? Math.max(tail, cleanSeq.length - threePrimeTail) : cleanSeq.length;
        const bindingKind: PrimerBindingKind = pr.bindingKind ?? "3prime";
        pushBindingInstance({
          bindingId: pr.id,
          primer: pr,
          strand: pr.strand,
          bindingStart: pr.start,
          bindingEnd: pr.end,
          rawAnneal5To3: cleanSeq.slice(tail, threePrimeTail > 0 ? annealEndIdx : undefined),
          raw5Overhang5To3: cleanSeq.slice(0, tail),
          raw3Overhang5To3: threePrimeTail > 0 ? cleanSeq.slice(annealEndIdx) : "",
          bindingKind,
          isSecondarySite: false,
          priority: 1,
          tm: pr.tm,
        });
      }

      // 2. Optional secondary binding sites (5'-only or alternate 3' sites)
      // Skip expensive whole-sequence primer re-scanning while an inline staged edit is active;
      // primary attached primers stay live and secondary sites re-scan cleanly on commit.
      const isStaging = Boolean(stagedEdit);
      if (
        !isStaging &&
        primerHybridization &&
        construct.primers.length > 0 &&
        construct.primers.length <= 40
      ) {
        const MAX_SECONDARY_SITES = 6;
        const secondaryCandidates: Array<{
          primer: Primer;
          site: ReturnType<typeof findPrimerBindingSites>[number];
          key: string;
        }> = [];
        const seenKeys = new Set<string>();

        for (const pr of construct.primers) {
          const cleanSeq = pr.sequence.trim();
          if (cleanSeq.length < 8) continue;
          const sites = findPrimerBindingSites(construct, cleanSeq, primerHybridization);
          for (const site of sites) {
            if (site.bindingKind === "5prime_only" && !primerHybridization.show5PrimeBindingSites) {
              continue;
            }
            // Skip sites already represented by the attached primary primer coordinates
            if (site.strand === pr.strand) {
              const exactSame = site.start === pr.start && site.end === pr.end;
              const same3Anchor =
                site.bindingKind === "3prime" &&
                ((pr.strand === 1 && site.end === pr.end) ||
                  (pr.strand === -1 && site.start === pr.start));
              const same5Anchor =
                site.bindingKind === "5prime_only" &&
                ((pr.strand === 1 && site.start === pr.start) ||
                  (pr.strand === -1 && site.end === pr.end));
              if (exactSame || same3Anchor || same5Anchor) continue;
            }
            const key = `${pr.id}:${site.strand}:${site.start}:${site.end}:${site.bindingKind}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            secondaryCandidates.push({ primer: pr, site, key });
          }
        }

        // Prioritize alternate 3' binding sites before 5'-only sites, then higher annealing Tm
        secondaryCandidates.sort((a, b) => {
          if (a.site.bindingKind !== b.site.bindingKind) {
            return a.site.bindingKind === "3prime" ? -1 : 1;
          }
          return b.site.annealingTm - a.site.annealingTm;
        });

        for (const { primer: pr, site, key } of secondaryCandidates.slice(0, MAX_SECONDARY_SITES)) {
          const fullSeq = site.sequence.toUpperCase();
          const tail5 = Math.max(0, Math.min(fullSeq.length, site.tailLength));
          const tail3 = Math.max(0, Math.min(fullSeq.length - tail5, site.threePrimeTailLength));
          pushBindingInstance({
            bindingId: `sec:${key}`,
            primer: pr,
            strand: site.strand,
            bindingStart: site.start,
            bindingEnd: site.end,
            rawAnneal5To3: site.annealingSequence.toUpperCase(),
            raw5Overhang5To3: tail5 > 0 ? fullSeq.slice(0, tail5) : "",
            raw3Overhang5To3: tail3 > 0 ? fullSeq.slice(fullSeq.length - tail3) : "",
            bindingKind: site.bindingKind,
            isSecondarySite: true,
            priority: 0,
            tm: site.annealingTm,
          });
        }
      }

      const forwardSpans = primerSpans.filter((s) => s.data.strand === 1);
      const reverseSpans = primerSpans.filter((s) => s.data.strand === -1);

      const packedForward = packIntervalsIntoLanes(forwardSpans, Math.max(1, seqLength), {
        circular: false,
        minGapBp: 2,
        maxLanes: 4,
      });
      const packedReverse = packIntervalsIntoLanes(reverseSpans, Math.max(1, seqLength), {
        circular: false,
        minGapBp: 2,
        maxLanes: 4,
      });

      const items: PrecomputedPrimer[] = [
        ...packedForward.items.map((item) => ({
          id: item.id,
          ...item.data,
          start: item.start,
          end: item.end,
          lane: item.lane,
        })),
        ...packedReverse.items.map((item) => ({
          id: item.id,
          ...item.data,
          start: item.start,
          end: item.end,
          lane: item.lane,
        })),
      ];

      return {
        items,
        forwardLaneCount: packedForward.laneCount,
        reverseLaneCount: packedReverse.laneCount,
      };
    }, [construct, seq, seqLength, tracks.primers, primerHybridization, Boolean(stagedEdit)]);

    // Precompute sorted visible cut sites indexed for binary search per row (splits origin-wrapping recognition motifs!)
    const indexedCutSites = useMemo(
      () => (tracks.enzymes ? indexCutSites(cutSites, seqLength, tracks.uniqueCuttersOnly) : []),
      [cutSites, seqLength, tracks.enzymes, tracks.uniqueCuttersOnly],
    );

    // Precompute variant lookup map for O(1) per-base verification highlight
    const variantByPos = useMemo(() => {
      const map = new Map<number, AlignmentVariant>();
      for (const rec of activeAlignments) {
        for (const v of rec.variants) {
          map.set(v.refPos, v);
        }
      }
      for (const res of alignedReads) {
        for (const v of res.variants) {
          map.set(v.refPos, v);
        }
      }
      return map;
    }, [activeAlignments, alignedReads]);

    const enzymePillPositions = useMemo<number[]>(() => {
      if (!tracks.enzymes || indexedCutSites.length === 0) return [];
      const positions: number[] = [];
      for (const entry of indexedCutSites) {
        if (entry.showPill) {
          positions.push(entry.site.recognitionStart);
        }
      }
      return positions;
    }, [indexedCutSites, tracks.enzymes]);

    const { rowMetrics, getRowLayoutTable } = useSequenceLayout(
      {
        seqLength,
        tracks,
        enzymePillPositions,
        cdsIntervals,
        packedFeatures,
        precomputedPrimers,
        activeAlignments,
      },
      basesPerRowProp,
    );

    const propsRef = useRef({
      construct,
      seq,
      seqLength,
      theme,
      tracks,
      rowMetrics,
      cdsIntervals,
      packedFeatures,
      precomputedPrimers,
      indexedCutSites,
      enzymePillPositions,
      activeAlignments,
      variantByPos,
      fragmentColorSpans,
      monoComplementColor,
      selectedFeatureId,
      searchHighlights,
      activeSearchIndex,
      directEditMode,
      cursorBp,
      stagedEdit,
      primerHybridization,
      onSelectionChange,
      onCursorChange,
      onDirectEditKey,
      onFeatureClick,
      onFeatureDoubleClick,
      onCutSiteClick,
      onCutSiteDoubleClick,
      onPrimerClick,
      onPrimerDoubleClick,
      onHoverPositionChange,
      onViewportChange,
      onContextMenuCanvas,
    });

    propsRef.current = {
      construct,
      seq,
      seqLength,
      theme,
      tracks,
      rowMetrics,
      cdsIntervals,
      packedFeatures,
      precomputedPrimers,
      indexedCutSites,
      enzymePillPositions,
      activeAlignments,
      variantByPos,
      fragmentColorSpans,
      monoComplementColor,
      selectedFeatureId,
      searchHighlights,
      activeSearchIndex,
      directEditMode,
      cursorBp,
      stagedEdit,
      primerHybridization,
      onSelectionChange,
      onCursorChange,
      onDirectEditKey,
      onFeatureClick,
      onFeatureDoubleClick,
      onCutSiteClick,
      onCutSiteDoubleClick,
      onPrimerClick,
      onPrimerDoubleClick,
      onHoverPositionChange,
      onViewportChange,
      onContextMenuCanvas,
    };

    const emitThrottledSelection = useCallback((sel: SequenceSelection | null, immediate = false) => {
      if (immediate) {
        if (selectionEmitRafRef.current !== null) {
          cancelAnimationFrame(selectionEmitRafRef.current);
          selectionEmitRafRef.current = null;
        }
        pendingSelectionRef.current = { hasPending: false, sel: null };
        propsRef.current.onSelectionChange?.(sel);
        return;
      }
      pendingSelectionRef.current = { hasPending: true, sel };
      if (selectionEmitRafRef.current === null) {
        selectionEmitRafRef.current = requestAnimationFrame(() => {
          selectionEmitRafRef.current = null;
          if (pendingSelectionRef.current.hasPending) {
            const next = pendingSelectionRef.current.sel;
            pendingSelectionRef.current = { hasPending: false, sel: null };
            propsRef.current.onSelectionChange?.(next);
          }
        });
      }
    }, []);

    const pointToBp = useCallback(
      (x: number, y: number) =>
        hitTest.pointToBp(
          getRowLayoutTable(getLogicalSize().width),
          propsRef.current.seqLength,
          x,
          y + scrollRef.current.scrollTop,
        ),
      [getLogicalSize, getRowLayoutTable]
    );

    const pointToCaretBp = useCallback(
      (x: number, y: number) =>
        hitTest.pointToCaretBp(
          getRowLayoutTable(getLogicalSize().width),
          propsRef.current.seqLength,
          x,
          y + scrollRef.current.scrollTop,
        ),
      [getLogicalSize, getRowLayoutTable]
    );

    const pointToDragBoundary = useCallback(
      (x: number, y: number, anchorBoundary: number) =>
        hitTest.pointToDragBoundary(
          getRowLayoutTable(getLogicalSize().width),
          propsRef.current.seqLength,
          x,
          y + scrollRef.current.scrollTop,
          anchorBoundary,
        ),
      [getLogicalSize, getRowLayoutTable]
    );

    const ensureBpVisible = useCallback(
      (bp: number) => {
        const { width, height } = getLogicalSize();
        const table = getRowLayoutTable(width);
        const basesPerRow = table.basesPerRow;
        const len = propsRef.current.seqLength;
        if (len <= 0 || table.totalRows === 0) return;
        const targetBp = Math.max(0, Math.min(len - 1, bp));
        const { row } = bpToRowCol(targetBp, basesPerRow);
        const clampedRow = Math.max(0, Math.min(table.totalRows - 1, row));
        const maxScroll = Math.max(0, table.totalHeight - height);
        const sc = scrollRef.current;
        const rowTop = table.offsets[clampedRow];
        const rowBottom = table.offsets[clampedRow + 1];
        if (rowTop < sc.targetScrollTop) {
          sc.glideActive = false;
          sc.targetScrollTop = Math.max(0, rowTop);
        } else if (rowBottom > sc.targetScrollTop + height) {
          sc.glideActive = false;
          sc.targetScrollTop = Math.min(maxScroll, rowBottom - height);
        }
      },
      [getLogicalSize, getRowLayoutTable]
    );

    const drawFrame = useCallback(
      (nowTs?: number) => {
        rafIdRef.current = null;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const { width: rawWidth, height: rawHeight } = sizeRef.current;
        if (rawWidth <= 0 || rawHeight <= 0) return;

        const dpr =
          typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 3) : 1;
        const ctx = setupRetinaCanvas(canvas, rawWidth, rawHeight, { dpr, alpha: false });
        if (!ctx) return;

        const zoom = zoomScaleRef.current;
        if (zoom !== 1) {
          ctx.scale(zoom, zoom);
        }
        const width = rawWidth / zoom;
        const height = rawHeight / zoom;

        const frameNow = typeof nowTs === "number" ? nowTs : performance.now();
        const dt = computeFrameDtSec(frameNow, lastFrameTsRef.current);
        lastFrameTsRef.current = frameNow;

        const p = propsRef.current;
        const t = p.theme;
        const table = getRowLayoutTable(width);
        const m = table.baseMetrics;
        const basesPerRow = table.basesPerRow;
        const totalHeight = table.totalHeight;
        const maxScroll = Math.max(0, totalHeight - height);

        const sc = scrollRef.current;
        let needsAnotherFrame = false;

        // Drag-selection / selection-handle resize edge auto-scroll
        const drag = dragRef.current;
        const isSelectionDrag =
          (drag.mode === "select" && drag.moved) ||
          drag.mode === "resize_start" ||
          drag.mode === "resize_end";
        if (isSelectionDrag && maxScroll > 0) {
          const edgeZone = 30;
          let autoVel = 0;
          if (drag.lastPointerY < edgeZone) {
            autoVel = -((edgeZone - Math.max(0, drag.lastPointerY)) / edgeZone) * 620;
          } else if (drag.lastPointerY > height - edgeZone) {
            autoVel =
              ((Math.min(height, drag.lastPointerY) - (height - edgeZone)) / edgeZone) * 620;
          }
          if (autoVel !== 0) {
            sc.glideActive = false;
            const prevTop = sc.scrollTop;
            const nextTop = Math.max(0, Math.min(maxScroll, sc.scrollTop + autoVel * dt));
            sc.scrollTop = nextTop;
            sc.targetScrollTop = nextTop;
            const prevSel = activeSelectionRef.current;
            let nextSel: SequenceSelection | null = null;
            if (drag.mode === "resize_start" || drag.mode === "resize_end") {
              const boundBp = pointToCaretBp(drag.lastPointerX, drag.lastPointerY);
              if (drag.wrapsOrigin) {
                if (drag.mode === "resize_start") {
                  const s = Math.max(0, Math.min(p.seqLength - 1, boundBp));
                  const en = drag.anchorBp;
                  if (s !== en) nextSel = { start: s, end: en, wrapsOrigin: s > en };
                } else {
                  const s = drag.anchorBp;
                  const en = Math.max(1, Math.min(p.seqLength, boundBp));
                  if (s !== en) nextSel = { start: s, end: en, wrapsOrigin: s > en };
                }
              } else if (boundBp !== drag.anchorBp) {
                nextSel = {
                  start: Math.min(drag.anchorBp, boundBp),
                  end: Math.max(drag.anchorBp, boundBp),
                  wrapsOrigin: false,
                };
              }
            } else {
              const curBoundary = pointToDragBoundary(
                drag.lastPointerX,
                drag.lastPointerY,
                drag.anchorBp,
              );
              if (curBoundary !== drag.anchorBp) {
                nextSel = {
                  start: Math.min(drag.anchorBp, curBoundary),
                  end: Math.max(drag.anchorBp, curBoundary),
                  wrapsOrigin: false,
                };
              }
            }
            const selChanged =
              nextSel !== null &&
              (!prevSel ||
                prevSel.start !== nextSel.start ||
                prevSel.end !== nextSel.end ||
                Boolean(prevSel.wrapsOrigin) !== Boolean(nextSel.wrapsOrigin));
            if (selChanged && nextSel) {
              activeSelectionRef.current = nextSel;
              emitThrottledSelection(nextSel, false);
            }
            if (Math.abs(nextTop - prevTop) > 0.01 || selChanged) {
              needsAnotherFrame = true;
            }
          }
        }

        // Distance-clamped easeOutQuart glide OR standard frame-rate-independent smooth damping
        sc.targetScrollTop = Math.max(0, Math.min(maxScroll, sc.targetScrollTop));
        if (sc.glideActive) {
          if (prefersReducedMotion()) {
            sc.scrollTop = sc.targetScrollTop;
            sc.glideActive = false;
          } else {
            if (sc.glideStartTs < 0) sc.glideStartTs = frameNow;
            const elapsed = Math.max(0, frameNow - sc.glideStartTs);
            const rawT = Math.min(1, elapsed / sc.glideDurationMs);
            const eased = easeOutQuart(rawT);
            sc.scrollTop = sc.glideFrom + (sc.glideTo - sc.glideFrom) * eased;
            if (rawT < 1) {
              needsAnotherFrame = true;
            } else {
              sc.scrollTop = sc.glideTo;
              sc.targetScrollTop = sc.glideTo;
              sc.glideActive = false;
            }
          }
        } else {
          const dScroll = sc.targetScrollTop - sc.scrollTop;
          if (Math.abs(dScroll) > 0.35) {
            sc.scrollTop = damp(sc.scrollTop, sc.targetScrollTop, 16, dt);
            if (Math.abs(sc.targetScrollTop - sc.scrollTop) > 0.35) {
              needsAnotherFrame = true;
            } else {
              sc.scrollTop = sc.targetScrollTop;
            }
          } else {
            sc.scrollTop = sc.targetScrollTop;
          }
        }

        // Push-based viewport change notification (scroll, zoom, resize, or row-layout shift)
        const viewportSig = `${Math.round(sc.scrollTop * 2)}:${Math.round(width)}:${Math.round(height)}:${Math.round(totalHeight)}`;
        if (viewportSig !== lastViewportSigRef.current) {
          lastViewportSigRef.current = viewportSig;
          p.onViewportChange?.();
        }

        // 600ms target row/base highlight pulse after scrollToPosition jump
        let pulseBp: number | null = null;
        let pulseAlpha = 0;
        if (pulseTargetRef.current) {
          if (prefersReducedMotion()) {
            pulseTargetRef.current = null;
          } else {
            if (pulseTargetRef.current.startTs < 0) {
              pulseTargetRef.current.startTs = frameNow;
            }
            const elapsed = Math.max(0, frameNow - pulseTargetRef.current.startTs);
            if (elapsed < 600) {
              pulseBp = pulseTargetRef.current.bp;
              pulseAlpha = 1 - easeOutQuart(elapsed / 600);
              needsAnotherFrame = true;
            } else {
              pulseTargetRef.current = null;
            }
          }
        }

        // Clear background
        ctx.fillStyle = t.bg;
        ctx.fillRect(0, 0, width, height);

        // Left gutter background band (snapped 1px hairline on 1x displays)
        const gutterLineX = snapHairline(m.gutterWidth - 8, dpr);
        ctx.fillStyle = t.bgElevated;
        ctx.fillRect(0, 0, m.gutterWidth - 8, height);
        ctx.strokeStyle = t.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(gutterLineX, 0);
        ctx.lineTo(gutterLineX, height);
        ctx.stroke();

        if (p.seqLength === 0) {
          if (lastDatasetRangeRef.current !== "0:0") {
            lastDatasetRangeRef.current = "0:0";
            canvas.dataset.visibleBpStart = "0";
            canvas.dataset.visibleBpEnd = "0";
          }
          ctx.font = `500 13px ${t.fontSans}`;
          ctx.fillStyle = t.textMuted;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(
            p.directEditMode ? "Type A, C, G, or T to start editing…" : "No sequence data loaded",
            width / 2,
            height / 2
          );
          if (p.directEditMode && p.cursorBp !== null && caretBlinkVisibleRef.current) {
            ctx.fillStyle = t.selectionStroke;
            ctx.fillRect(
              m.gutterWidth,
              m.topStrandY - 2,
              2,
              p.tracks.complement ? 38 : 20
            );
          }
          return;
        }

        const metrics = getVisibleRowRange(
          table.offsets,
          p.seqLength,
          basesPerRow,
          height,
          sc.scrollTop,
          1
        );
        const exactVisible = getVisibleRowRange(
          table.offsets,
          p.seqLength,
          basesPerRow,
          height,
          sc.scrollTop,
          0
        );
        const rangeKey = `${exactVisible.visibleBpStart}:${exactVisible.visibleBpEnd}`;
        if (rangeKey !== lastDatasetRangeRef.current) {
          lastDatasetRangeRef.current = rangeKey;
          canvas.dataset.visibleBpStart = String(exactVisible.visibleBpStart);
          canvas.dataset.visibleBpEnd = String(exactVisible.visibleBpEnd);
        }

        // Hoist normalizeCircularRange OUTSIDE row loop -> O(1) intersection per row!
        const sel = activeSelectionRef.current;
        const isCircular = p.construct.topology === "circular";
        const searchIntervals: Array<{ start: number; end: number; active: boolean }> = [];
        if (p.searchHighlights && p.searchHighlights.length > 0) {
          p.searchHighlights.forEach((hit, idx) => {
            const norm = normalizeCircularRange(
              hit.start,
              hit.end,
              p.seqLength,
              isCircular,
              hit.wrapsOrigin
            );
            if (norm.length <= 0) return;
            const active = idx === p.activeSearchIndex;
            if (norm.wrapsOrigin) {
              searchIntervals.push({ start: norm.start, end: p.seqLength, active });
              searchIntervals.push({ start: 0, end: norm.end, active });
            } else {
              searchIntervals.push({ start: norm.start, end: norm.end, active });
            }
          });
        }
        const selIntervals: Array<[number, number]> = [];
        let selStartBp: number | null = null;
        let selEndBp: number | null = null;
        if (sel) {
          const norm = normalizeCircularRange(
            sel.start,
            sel.end,
            p.seqLength,
            isCircular,
            sel.wrapsOrigin
          );
          if (norm.length > 0) {
            selStartBp = norm.start;
            selEndBp = norm.end;
            if (norm.wrapsOrigin) {
              selIntervals.push([norm.start, p.seqLength], [0, norm.end]);
            } else {
              selIntervals.push([norm.start, norm.end]);
            }
          }
        }
        const stagedIntervals: Array<[number, number]> = [];
        if (p.stagedEdit) {
          const norm = normalizeCircularRange(
            p.stagedEdit.start,
            p.stagedEdit.end,
            p.seqLength,
            isCircular,
            p.stagedEdit.wrapsOrigin
          );
          if (norm.length > 0) {
            if (norm.wrapsOrigin) {
              stagedIntervals.push([norm.start, p.seqLength], [0, norm.end]);
            } else {
              stagedIntervals.push([norm.start, norm.end]);
            }
          }
        }

        const hover = hoverRef.current;
        const featureHits: RectHitTarget<Feature>[] = [];
        const enzymeHits: RectHitTarget<CutSite>[] = [];
        const primerHits: RectHitTarget<PrecomputedPrimer>[] = [];
        const codonHits: RectHitTarget<CodonHitData>[] = [];
        const selectionHandleHits: RectHitTarget<"start" | "end">[] = [];

        const bpToRowX = (col: number) =>
          colToPixelX(col, m.gutterWidth, m.charWidth, m.groupSize, m.groupGapPx);

        const codonFont = `600 10.5px ${t.fontMono}`;

        const frame: SequenceFrame = {
          ctx,
          p,
          table,
          width,
          dpr,
          hover,
          selIntervals,
          searchIntervals,
          stagedIntervals,
          selStartBp,
          selEndBp,
          codonFont,
          bpToRowX,
          hasSelection: Boolean(sel),
          drag: dragRef.current,
          hoveredHandle: hoveredSelectionHandleRef.current,
          caretVisible: caretBlinkVisibleRef.current,
          featureHits,
          enzymeHits,
          primerHits,
          codonHits,
          selectionHandleHits,
        };

        // Render ONLY the visible virtual rows!
        for (let row = metrics.startRow; row <= metrics.endRow; row++) {
          const rowStartBp = row * basesPerRow;
          const rowEndBp = Math.min(p.seqLength, rowStartBp + basesPerRow);
          const rowLen = rowEndBp - rowStartBp;
          const rm = table.rows[row];
          const rowTop = table.offsets[row] - sc.scrollTop;

          // Subtle row separator hairline
          const sepY = snapHairline(rowTop + rm.rowHeight - 2, dpr);
          ctx.strokeStyle = t.border;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(m.gutterWidth - 8, sepY);
          ctx.lineTo(width - 14, sepY);
          ctx.stroke();

          // Landing pulse highlight on target row & target base after scrollToPosition
          if (pulseBp !== null && pulseBp >= rowStartBp && pulseBp < rowEndBp && pulseAlpha > 0.01) {
            const pulseColor = t.mode === "dark" ? "#22D3EE" : "#4F46E5";
            ctx.fillStyle = withAlpha(pulseColor, 0.14 * pulseAlpha);
            ctx.fillRect(m.gutterWidth - 7, rowTop + 2, width - m.gutterWidth - 7, rm.rowHeight - 6);
            const px = bpToRowX(pulseBp - rowStartBp);
            ctx.fillStyle = withAlpha(pulseColor, 0.35 * pulseAlpha);
            ctx.fillRect(
              px - 1,
              rowTop + rm.topStrandY - 2,
              m.charWidth + 2,
              p.tracks.complement ? 38 : 21
            );
          }

          // Left gutter 1-indexed coordinate (tabular-nums) + 5'/3' strand markers
          ctx.textAlign = "right";
          ctx.textBaseline = "middle";
          ctx.fillStyle = t.textMuted;
          if (p.tracks.indices) {
            ctx.font = `500 11px ${t.fontMono}`;
            ctx.fillText(
              (rowStartBp + 1).toLocaleString("en-US"),
              m.gutterWidth - 16,
              rowTop + rm.topStrandY + 9
            );
            ctx.font = `600 10.5px ${t.fontMono}`;
            ctx.fillText("5'", m.gutterWidth - 16, rowTop + rm.topStrandY - 8);
          } else {
            ctx.font = `600 10.5px ${t.fontMono}`;
            ctx.fillText("5'", m.gutterWidth - 10, rowTop + rm.topStrandY + 9);
          }
          if (p.tracks.complement) {
            ctx.font = `600 10.5px ${t.fontMono}`;
            ctx.fillText(
              "3'",
              m.gutterWidth - (p.tracks.indices ? 16 : 10),
              rowTop + rm.bottomStrandY + 8
            );
          }

          // Paint backgrounds before annotations, then draw the selection controls on top.
          const layout = { row, rowStartBp, rowEndBp, rowLen, rowTop, rm };
          drawSequenceBases(frame, layout);
          drawCutSites(frame, layout);
          drawTranslation(frame, layout);
          drawFeatures(frame, layout);
          drawPrimers(frame, layout);
          drawAlignments(frame, layout);
          drawSelectionOverlay(frame, layout);
        }

        featureHitsRef.current = featureHits;
        enzymeHitsRef.current = enzymeHits;
        primerHitsRef.current = primerHits;
        codonHitsRef.current = codonHits;
        selectionHandleHitsRef.current = selectionHandleHits;

        // 10. Interactive Custom Vertical Scrollbar (hover highlight + track-click support!)
        if (maxScroll > 0) {
          const trackX = width - 10;
          const trackY = 6;
          const trackH = Math.max(24, height - 12);
          const thumbH = Math.max(28, (height / totalHeight) * trackH);
          const thumbY = trackY + (sc.scrollTop / maxScroll) * (trackH - thumbH);
          const sbActive = dragRef.current.mode === "scrollbar" || scrollbarHoveredRef.current;

          traceRoundedRect(ctx, trackX, trackY, 6, trackH, 3);
          ctx.fillStyle =
            t.mode === "dark"
              ? sbActive
                ? "rgba(148, 163, 184, 0.18)"
                : "rgba(148, 163, 184, 0.10)"
              : sbActive
                ? "rgba(15, 23, 42, 0.14)"
                : "rgba(15, 23, 42, 0.08)";
          ctx.fill();

          traceRoundedRect(ctx, trackX, thumbY, 6, thumbH, 3);
          ctx.fillStyle =
            dragRef.current.mode === "scrollbar"
              ? t.selectionStroke
              : scrollbarHoveredRef.current
                ? withAlpha(t.selectionStroke, 0.78)
                : t.mode === "dark"
                  ? "rgba(148, 163, 184, 0.44)"
                  : "rgba(15, 23, 42, 0.32)";
          ctx.fill();

          scrollbarThumbRef.current = {
            x: trackX - 4,
            y: thumbY,
            w: 14,
            h: thumbH,
            trackY,
            trackH,
            maxScroll,
          };
        } else {
          scrollbarThumbRef.current = null;
        }

        // 11. Hover Tooltip
        if (hover && dragRef.current.mode === "none") {
          if (hover.site) {
            const s = hover.site;
            const lines = [
              `${s.recognitionSeq} · cut ${s.topCut + 1}/${s.bottomCut + 1}`,
              `${s.overhang.type.replace("_", "' ")}${s.overhang.sequence ? ` overhang: ${s.overhang.sequence}` : " (blunt)"}`,
            ];
            if (s.methylationBlocked) {
              lines.push(`⚠ Blocked (${s.methylationWarnings.join(", ").toUpperCase()})`);
            }
            drawCanvasTooltip(
              ctx,
              t,
              width,
              height,
              hover.x,
              hover.y,
              s.methylationBlocked ? `${s.enzymeName}*` : s.enzymeName,
              lines,
              s.methylationBlocked ? t.enzymeBlocked : t.selectionStroke
            );
          } else if (hover.feature) {
            const f = hover.feature;
            const spans = getLinearFeatureSpans(f, p.seqLength);
            const totalLen = spans.reduce((acc, s) => acc + (s.end - s.start), 0);
            drawCanvasTooltip(
              ctx,
              t,
              width,
              height,
              hover.x,
              hover.y,
              f.name,
              [
                `${f.type} · ${f.strand === 1 ? "5'→3'" : f.strand === -1 ? "3'←5'" : "·"} · ${formatBp(totalLen)}`,
                `Pos ${(hover.bp + 1).toLocaleString()} (${p.seq[hover.bp]?.toUpperCase() ?? ""})`,
              ],
              getFeatureColor(f, t)
            );
          } else if (hover.primer) {
            const pr = hover.primer;
            const pi = hover.primerItem;
            const strand = pi?.strand ?? pr.strand;
            const bStart = pi?.bindingStart ?? pr.start;
            const bEnd = pi?.bindingEnd ?? pr.end;
            const annealLen =
              pi?.annealingLength ??
              (bEnd >= bStart ? bEnd - bStart : p.seqLength - bStart + bEnd);
            const tailLen = pi?.tailLength ?? pr.tailLength ?? 0;
            const threePrimeTailLen = pi?.threePrimeTailLength ?? 0;
            const mismatches = pi?.totalMismatches ?? 0;
            const tm = pi?.tm ?? pr.tm;
            const title =
              pi?.bindingKind === "5prime_only"
                ? `${pr.name} (5'-only site)`
                : pi?.isSecondarySite
                  ? `${pr.name} (secondary site)`
                  : pr.name;
            const lines: string[] = [
              `${strand === 1 ? "Fwd (+)" : "Rev (−)"} · ${(bStart + 1).toLocaleString()}..${bEnd.toLocaleString()} · ${annealLen} bp annealed`,
            ];
            const detailParts: string[] = [];
            if (tailLen > 0) detailParts.push(`5' overhang: ${tailLen} nt`);
            if (threePrimeTailLen > 0) detailParts.push(`3' overhang: ${threePrimeTailLen} nt`);
            if (mismatches > 0) detailParts.push(`mismatches: ${mismatches}`);
            if (detailParts.length > 0) {
              lines.push(detailParts.join(" · "));
            }
            lines.push(
              tm !== undefined
                ? `Tm ${tm.toFixed(1)}°C · ${pr.sequence.length} nt`
                : `${pr.sequence.length} nt`
            );
            lines.push("Double-click to edit in Primers panel");
            drawCanvasTooltip(
              ctx,
              t,
              width,
              height,
              hover.x,
              hover.y,
              title,
              lines,
              pr.color || t.primerDefault
            );
          } else if (hover.variant) {
            const v = hover.variant;
            drawCanvasTooltip(
              ctx,
              t,
              width,
              height,
              hover.x,
              hover.y,
              `${v.type.toUpperCase()} at bp ${v.refPos + 1}`,
              [
                `${v.refBase} → ${v.readBase} · ${v.impact}${v.aaChange ? ` (${v.aaChange})` : ""}`,
                v.quality !== undefined ? `Phred Q${v.quality}` : v.featureName ?? "Reference diff",
              ],
              t.verificationErr
            );
          }
        }

        if (needsAnotherFrame) {
          rafIdRef.current = requestAnimationFrame(drawFrame);
        } else {
          lastFrameTsRef.current = 0;
        }
      },
      [emitThrottledSelection, getRowLayoutTable, pointToCaretBp, pointToDragBoundary]
    );

    const scheduleRender = useCallback(() => {
      if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(drawFrame);
      }
    }, [drawFrame]);

    useDevicePixelRatio(scheduleRender);
    useCanvasFontReady(scheduleRender);

    const getRowLayoutTableRef = useRef(getRowLayoutTable);
    getRowLayoutTableRef.current = getRowLayoutTable;
    const scheduleRenderRef = useRef(scheduleRender);
    scheduleRenderRef.current = scheduleRender;

    // Preserve and restore per-construct scroll anchor across construct switches and unmounts
    useEffect(() => {
      const activeConstructId = construct.id;
      const { width, height } = measureContainerSize();
      const table = getRowLayoutTableRef.current(width);
      const len = propsRef.current.seqLength;
      const saved = getSequenceScrollPosition(activeConstructId);
      const restoredTop = saved
        ? computeScrollTopForAnchorAdaptive(saved, table.offsets, table.basesPerRow, len, height)
        : 0;

      scrollRef.current = {
        scrollTop: restoredTop,
        targetScrollTop: restoredTop,
        glideActive: false,
        glideStartTs: -1,
        glideFrom: restoredTop,
        glideTo: restoredTop,
        glideDurationMs: 260,
      };
      lastLayoutRef.current = {
        constructId: activeConstructId,
        basesPerRow: table.basesPerRow,
        table,
        seqLength: len,
      };
      pulseTargetRef.current = null;
      hoverRef.current = null;
      lastClickTargetRef.current = null;
      scheduleRenderRef.current();

      return () => {
        const prevLayout = lastLayoutRef.current;
        if (prevLayout && prevLayout.constructId === activeConstructId) {
          const anchor = computeTopScrollAnchorAdaptive(
            Math.max(0, scrollRef.current.targetScrollTop),
            prevLayout.table.offsets,
            prevLayout.basesPerRow,
            prevLayout.seqLength,
          );
          saveSequenceScrollPosition(activeConstructId, anchor);
        }
      };
    }, [construct.id, measureContainerSize]);

    // Preserve top visible base coordinate across pane width, track & adaptive layout changes (H3)
    const syncAnchoredScroll = useCallback(
      (nextWidth: number, nextHeight: number) => {
        if (nextWidth <= 0 || nextHeight <= 0) return;
        const nextTable = getRowLayoutTable(nextWidth);
        const constructId = propsRef.current.construct.id;
        const prev = lastLayoutRef.current;
        if (
          prev &&
          prev.constructId === constructId &&
          (prev.basesPerRow !== nextTable.basesPerRow || prev.table !== nextTable)
        ) {
          const sc = scrollRef.current;
          const anchor = computeTopScrollAnchorAdaptive(
            sc.scrollTop,
            prev.table.offsets,
            prev.basesPerRow,
            prev.seqLength
          );
          const anchored = computeScrollTopForAnchorAdaptive(
            anchor,
            nextTable.offsets,
            nextTable.basesPerRow,
            propsRef.current.seqLength,
            nextHeight
          );
          sc.scrollTop = anchored;
          sc.targetScrollTop = anchored;
          sc.glideActive = false;
        }
        lastLayoutRef.current = {
          constructId,
          basesPerRow: nextTable.basesPerRow,
          table: nextTable,
          seqLength: propsRef.current.seqLength,
        };
      },
      [getRowLayoutTable]
    );

    useEffect(() => {
      const { width, height } = getLogicalSize();
      syncAnchoredScroll(width, height);
      scheduleRender();
    }, [
      construct,
      cutSites,
      alignments,
      alignedReads,
      extraTranslationFeatures,
      selection,
      selectedFeatureId,
      searchHighlights,
      activeSearchIndex,
      directEditMode,
      cursorBp,
      stagedEdit,
      themeMode,
      activeFontPreset,
      colorBlindSafe,
      tracks,
      basesPerRowProp,
      primerHybridization,
      rowMetrics.rowHeight,
      getLogicalSize,
      syncAnchoredScroll,
      scheduleRender,
    ]);

    // Auto-focus SequenceCanvas and show caret immediately when Direct Edit turns on
    useEffect(() => {
      const wasDirect = prevDirectEditRef.current;
      prevDirectEditRef.current = directEditMode;
      if (!wasDirect && directEditMode) {
        caretBlinkVisibleRef.current = true;
        canvasRef.current?.focus({ preventScroll: true });
        scheduleRender();
      }
    }, [directEditMode, scheduleRender]);

    // Reset blink phase when caret moves & run 530ms blink timer only while active + focused
    useEffect(() => {
      caretBlinkVisibleRef.current = true;
      scheduleRender();
      if (!directEditMode || cursorBp === null || !caretFocused || prefersReducedMotion()) {
        return;
      }
      const id = window.setInterval(() => {
        caretBlinkVisibleRef.current = !caretBlinkVisibleRef.current;
        scheduleRenderRef.current();
      }, 530);
      return () => {
        window.clearInterval(id);
        caretBlinkVisibleRef.current = true;
      };
    }, [directEditMode, cursorBp, caretFocused, scheduleRender]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;
      const update = () => {
        const rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          sizeRef.current = { width: rect.width, height: rect.height };
          const { width, height } = getLogicalSize();
          syncAnchoredScroll(width, height);
          scheduleRender();
        }
      };
      update();
      const observer = new ResizeObserver(update);
      observer.observe(container);
      return () => {
        observer.disconnect();
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
        if (selectionEmitRafRef.current !== null) {
          cancelAnimationFrame(selectionEmitRafRef.current);
          selectionEmitRafRef.current = null;
        }
      };
    }, [getLogicalSize, scheduleRender, syncAnchoredScroll]);

    // Distance-clamped smooth scrollToPosition glide + 600ms target row/base highlight pulse
    const scrollToPosition = useCallback(
      (bp: number, behavior: "smooth" | "instant" = "smooth") => {
        const { width, height } = measureContainerSize();
        const table = getRowLayoutTable(width);
        const basesPerRow = table.basesPerRow;
        const maxScroll = Math.max(0, table.totalHeight - height);
        const clamped = clampBp(bp, Math.max(1, propsRef.current.seqLength));
        const { row } = bpToRowCol(clamped, basesPerRow);
        const clampedRow = Math.max(0, Math.min(Math.max(0, table.totalRows - 1), row));
        const rowTop = table.totalRows > 0 ? table.offsets[clampedRow] : 0;
        const targetTop = Math.max(0, Math.min(maxScroll, rowTop - height * 0.25));

        lastLayoutRef.current = {
          constructId: propsRef.current.construct.id,
          basesPerRow,
          table,
          seqLength: propsRef.current.seqLength,
        };

        const sc = scrollRef.current;
        if (behavior === "instant" || prefersReducedMotion()) {
          sc.scrollTop = targetTop;
          sc.targetScrollTop = targetTop;
          sc.glideActive = false;
        } else {
          const delta = targetTop - sc.scrollTop;
          const warpThreshold = height * 2.5;
          let glideFrom = sc.scrollTop;
          if (Math.abs(delta) > warpThreshold) {
            glideFrom = Math.max(
              0,
              Math.min(maxScroll, targetTop - Math.sign(delta) * height * 2.2)
            );
            sc.scrollTop = glideFrom;
          }
          sc.targetScrollTop = targetTop;
          sc.glideActive = true;
          sc.glideStartTs = -1;
          sc.glideFrom = glideFrom;
          sc.glideTo = targetTop;
          sc.glideDurationMs = 260;
        }

        if (!prefersReducedMotion()) {
          pulseTargetRef.current = { bp: clamped, startTs: -1 };
        }
        scheduleRender();
      },
      [getRowLayoutTable, measureContainerSize, scheduleRender]
    );

    useImperativeHandle(
      ref,
      () => ({
        scrollToPosition,
        scrollToSelection: () => {
          const sel = activeSelectionRef.current;
          if (sel) scrollToPosition(sel.start, "smooth");
        },
        getVisibleRange: () => {
          const { width, height } = getLogicalSize();
          const table = getRowLayoutTable(width);
          const v = getVisibleRowRange(
            table.offsets,
            propsRef.current.seqLength,
            table.basesPerRow,
            height,
            scrollRef.current.scrollTop,
            0
          );
          return { start: v.visibleBpStart, end: v.visibleBpEnd };
        },
        getAnchorScreenRect: (bp: number) => {
          const canvas = canvasRef.current;
          if (!canvas) return null;
          const rect = canvas.getBoundingClientRect();
          const zoom = zoomScaleRef.current;
          const { width } = getLogicalSize();
          const table = getRowLayoutTable(width);
          const m = table.baseMetrics;
          const len = propsRef.current.seqLength;
          const bandH = propsRef.current.tracks.complement ? 36 : 19;

          if (len <= 0 || table.totalRows === 0) {
            return {
              x: rect.left + m.gutterWidth * zoom,
              y: rect.top + m.topStrandY * zoom,
              height: bandH * zoom,
            };
          }

          const clamped = Math.max(0, Math.min(len, Math.floor(bp)));
          let row: number;
          let localX: number;
          if (clamped >= len) {
            row = table.totalRows - 1;
            const rowStart = row * table.basesPerRow;
            const rowLen = Math.max(1, len - rowStart);
            localX =
              colToPixelX(rowLen - 1, m.gutterWidth, m.charWidth, m.groupSize, m.groupGapPx) +
              m.charWidth;
          } else {
            const rc = bpToRowCol(clamped, table.basesPerRow);
            row = Math.max(0, Math.min(table.totalRows - 1, rc.row));
            localX = colToPixelX(rc.col, m.gutterWidth, m.charWidth, m.groupSize, m.groupGapPx);
          }

          const rm = table.rows[row];
          const localY = table.offsets[row] - scrollRef.current.scrollTop + rm.topStrandY;
          return {
            x: rect.left + localX * zoom,
            y: rect.top + localY * zoom,
            height: bandH * zoom,
          };
        },
        focus: () => {
          canvasRef.current?.focus({ preventScroll: true });
        },
      }),
      [getLogicalSize, getRowLayoutTable, scrollToPosition]
    );

    const input: SequenceInput = {
      refs: canvasRefs,
      propsRef,
      getLogicalSize,
      getRowLayoutTable,
      scheduleRender,
      emitThrottledSelection,
      pointToBp,
      pointToCaretBp,
      pointToDragBoundary,
      syncAnchoredScroll,
      ensureBpVisible,
    };
    useSequenceGestures(input);
    const {
      handlePointerDown,
      handlePointerMove,
      handlePointerUp,
      handlePointerCancel,
      cancelActiveDrag,
      handlePointerLeave,
    } = useSequencePointer(input);
    const {
      handleContextMenu,
      handleDoubleClick,
      handleClick,
    } = useSequenceClicks(input);
    const handleKeyDown = useSequenceKeyboard(input);

    return (
      <div
        ref={containerRef}
        className={`relative h-full w-full overflow-hidden select-none ${className}`}
        style={{ backgroundColor: theme.bg }}
      >
        <canvas
          ref={canvasRef}
          role="application"
          tabIndex={0}
          className="block h-full w-full touch-none"
          style={{ touchAction: "none" }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onLostPointerCapture={cancelActiveDrag}
          onPointerLeave={handlePointerLeave}
          onClick={handleClick}
          onDoubleClick={handleDoubleClick}
          onContextMenu={handleContextMenu}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            canvasFocusedRef.current = true;
            caretBlinkVisibleRef.current = true;
            setCaretFocused(true);
            scheduleRender();
          }}
          onBlur={() => {
            canvasFocusedRef.current = false;
            setCaretFocused(false);
            scheduleRender();
          }}
          aria-label={`Double-stranded DNA sequence viewer for ${construct.name}, ${construct.sequence.length.toLocaleString()} bp. Use arrow keys or Page Up and Page Down to scroll.`}
        />
      </div>
    );
  }
);
