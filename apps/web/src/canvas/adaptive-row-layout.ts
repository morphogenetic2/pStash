/**
 * Adaptive & uniform per-row layout geometry for SequenceCanvas.
 *
 * Track hierarchy (top → bottom):
 *   Above DNA:
 *     1. Indices / coordinate ruler (rulerY)
 *     2. Restriction enzyme pills (enzymeY)
 *     3. Forward (sense) primers (forwardPrimerY)
 *   DNA:
 *     4. Top strand 5'→3' (topStrandY)
 *     5. Bottom complement strand 3'←5' (bottomStrandY)
 *   Below DNA:
 *     6. Amino acid translation (translationY)
 *     7. Features (featureY)
 *     8. Reverse (antisense) primers (primerY)
 *     9. Aligned sequencing reads / traces (alignmentY)
 *
 * When `adaptive` is true, each row only reserves vertical space for the tracks
 * and packed lanes that actually intersect that row's `[rowStartBp, rowEndBp)`
 * interval, collapsing sparse backbone rows tightly while expanding busy regions.
 */

import type { SequenceScrollAnchor } from "./sequence-scroll-memory";

export interface RowLayoutMetrics {
  gutterWidth: number;
  charWidth: number;
  groupSize: number;
  groupGapPx: number;
  rulerY: number;
  enzymeY: number;
  enzymeHeight: number;
  forwardPrimerY: number;
  forwardPrimerLaneCount: number;
  topStrandY: number;
  bottomStrandY: number;
  translationY: number;
  translationLaneCount: number;
  translationLaneH: number;
  featureY: number;
  featureLaneCount: number;
  featureLaneH: number;
  primerY: number;
  primerLaneCount: number;
  primerLaneH: number;
  alignmentY: number;
  alignmentLaneCount: number;
  alignmentLaneH: number;
  rowHeight: number;
}

export interface RowLayoutConfig {
  seqLength: number;
  indices: boolean;
  complement: boolean;
  translationMode: "none" | "cds" | "frames_forward" | "frames_6";
  features: boolean;
  enzymes: boolean;
  primers: boolean;
  alignments: boolean;
  groupBases: boolean;
}

export interface RowTrackPresence {
  hasEnzymePill: boolean;
  forwardPrimerLaneCount: number;
  hasCdsCodon: boolean;
  featureLaneCount: number;
  reversePrimerLaneCount: number;
  alignmentLaneCount: number;
}

export interface AdaptiveLayoutInputs {
  seqLength: number;
  basesPerRow: number;
  adaptive: boolean;
  config: RowLayoutConfig;
  /** Cut site pill positions (0-indexed recognitionStart for entries where showPill is true). */
  enzymePillPositions: readonly number[];
  /** Precomputed CDS intervals (0-indexed [start, end)). */
  cdsIntervals: ReadonlyArray<{ start: number; end: number }>;
  /** Packed linear feature spans with global lane index. */
  packedFeatureItems: ReadonlyArray<{ start: number; end: number; lane: number }>;
  packedFeatureGlobalLaneCount: number;
  /** Precomputed primer spans with strand & global lane index. */
  primerItems: ReadonlyArray<{ start: number; end: number; strand: 1 | -1; lane: number }>;
  forwardPrimerGlobalLaneCount: number;
  reversePrimerGlobalLaneCount: number;
  /** Active alignments to render. */
  activeAlignments: ReadonlyArray<{ refStart: number; refEnd: number; wrapsOrigin?: boolean }>;
}

export interface RowLayoutTable {
  totalRows: number;
  basesPerRow: number;
  adaptive: boolean;
  baseMetrics: RowLayoutMetrics;
  rows: RowLayoutMetrics[];
  /** Cumulative Y offsets of length `totalRows + 1`. `offsets[totalRows] === totalHeight`. */
  offsets: Float64Array;
  totalHeight: number;
  /** Per-row mapping from global feature lane -> dense row lane `0..k-1` (adaptive mode only). */
  rowFeatureLaneMaps: Array<Map<number, number> | null>;
  /** Per-row mapping from global forward primer lane -> dense row lane `0..k-1` (adaptive mode only). */
  rowForwardPrimerLaneMaps: Array<Map<number, number> | null>;
  /** Per-row mapping from global reverse primer lane -> dense row lane `0..k-1` (adaptive mode only). */
  rowReversePrimerLaneMaps: Array<Map<number, number> | null>;
  /** Per-row indices into `activeAlignments` (max 3) intersecting that row (adaptive mode only). */
  rowAlignmentIndices: Array<number[] | null>;
}

export interface AdaptiveVisibleRowRange {
  totalRows: number;
  totalHeight: number;
  startRow: number;
  endRow: number;
  visibleBpStart: number;
  visibleBpEnd: number;
}

const MAX_FEATURE_LANES = 3;
const MAX_ALIGNMENT_LANES = 3;

/**
 * Computes vertical track metrics for a single row given the global track settings
 * and the specific track occupancy for that row (or global occupancy in uniform mode).
 */
export function computeRowLayoutMetrics(
  config: RowLayoutConfig,
  presence: RowTrackPresence,
): RowLayoutMetrics {
  const gutterWidth = config.indices
    ? Math.max(60, String(Math.max(1, config.seqLength)).length * 8 + 28)
    : 32;
  const charWidth = 9.6;
  const groupSize = 10;
  const groupGapPx = config.groupBases ? 8 : 0;

  let cursorY = 8;

  // 1. Indices (ruler) at very top
  const rulerY = cursorY;
  if (config.indices) {
    cursorY += 16;
  }

  // 2. Restriction enzyme pills (below indices, above forward primers / DNA)
  const enzymeHeight = config.enzymes && presence.hasEnzymePill ? 23 : 0;
  const enzymeY = cursorY;
  cursorY += enzymeHeight;

  // 3. Forward (sense) primers directly above the top DNA strand
  const primerLaneH = 36;
  const forwardPrimerY = cursorY + 2;
  const forwardPrimerLaneCount = config.primers ? Math.max(0, presence.forwardPrimerLaneCount) : 0;
  if (forwardPrimerLaneCount > 0) {
    cursorY += 2 + forwardPrimerLaneCount * primerLaneH + 2;
  }

  // 4. Top DNA strand (5' -> 3')
  const topStrandY = cursorY;
  cursorY += 19;

  // 5. Bottom complement strand (3' <- 5')
  const bottomStrandY = cursorY;
  if (config.complement) {
    cursorY += 17;
  }

  // 6. Amino acid translation (directly below DNA)
  const translationY = cursorY + 2;
  let translationLaneCount = 0;
  let translationLaneH = 18;
  if (config.translationMode === "cds") {
    translationLaneCount = presence.hasCdsCodon ? 1 : 0;
  } else if (config.translationMode === "frames_forward") {
    translationLaneCount = 3;
  } else if (config.translationMode === "frames_6") {
    translationLaneCount = 6;
    translationLaneH = 16;
  }
  if (translationLaneCount > 0) {
    cursorY += 2 + translationLaneCount * translationLaneH;
  }

  // 7. Features (below AA translation)
  const featureY = cursorY + 4;
  const featureLaneCount =
    config.features && presence.featureLaneCount > 0
      ? Math.min(MAX_FEATURE_LANES, presence.featureLaneCount)
      : 0;
  const featureLaneH = 18;
  if (featureLaneCount > 0) {
    cursorY += 4 + featureLaneCount * featureLaneH;
  }

  // 8. Reverse (antisense) primers (below features)
  const primerY = cursorY + 3;
  const primerLaneCount = config.primers ? Math.max(0, presence.reversePrimerLaneCount) : 0;
  if (primerLaneCount > 0) {
    cursorY += 3 + primerLaneCount * primerLaneH;
  }

  // 9. Aligned reads / sequencing verification tracks (at bottom)
  const alignmentY = cursorY + 3;
  const alignmentLaneCount =
    config.alignments && presence.alignmentLaneCount > 0
      ? Math.min(MAX_ALIGNMENT_LANES, presence.alignmentLaneCount)
      : 0;
  const alignmentLaneH = 17;
  if (alignmentLaneCount > 0) {
    cursorY += 3 + alignmentLaneCount * alignmentLaneH;
  }

  const rowHeight = cursorY + 14;
  return {
    gutterWidth,
    charWidth,
    groupSize,
    groupGapPx,
    rulerY,
    enzymeY,
    enzymeHeight,
    forwardPrimerY,
    forwardPrimerLaneCount,
    topStrandY,
    bottomStrandY,
    translationY,
    translationLaneCount,
    translationLaneH,
    featureY,
    featureLaneCount,
    featureLaneH,
    primerY,
    primerLaneCount,
    primerLaneH,
    alignmentY,
    alignmentLaneCount,
    alignmentLaneH,
    rowHeight,
  };
}

function buildCompactLaneMap(lanes: Set<number>, maxLanes?: number): Map<number, number> {
  const sorted = Array.from(lanes).sort((a, b) => a - b);
  const limit = maxLanes !== undefined ? Math.min(sorted.length, maxLanes) : sorted.length;
  const map = new Map<number, number>();
  for (let i = 0; i < limit; i++) {
    map.set(sorted[i], i);
  }
  return map;
}

/**
 * Builds the full per-row layout table and cumulative Y-offset array for SequenceCanvas.
 * Runs in O(R + items_spanning_rows) — under 0.2 ms for typical 10 kb–100 kb constructs.
 */
export function buildRowLayoutTable(inputs: AdaptiveLayoutInputs): RowLayoutTable {
  const {
    seqLength,
    basesPerRow: rawBpr,
    adaptive,
    config,
    enzymePillPositions,
    cdsIntervals,
    packedFeatureItems,
    packedFeatureGlobalLaneCount,
    primerItems,
    forwardPrimerGlobalLaneCount,
    reversePrimerGlobalLaneCount,
    activeAlignments,
  } = inputs;

  const basesPerRow = Math.max(1, rawBpr);
  const totalRows = seqLength <= 0 ? 0 : Math.ceil(seqLength / basesPerRow);

  const baseMetrics = computeRowLayoutMetrics(config, {
    hasEnzymePill: enzymePillPositions.length > 0,
    forwardPrimerLaneCount: forwardPrimerGlobalLaneCount,
    hasCdsCodon: cdsIntervals.length > 0,
    featureLaneCount: packedFeatureGlobalLaneCount,
    reversePrimerLaneCount: reversePrimerGlobalLaneCount,
    alignmentLaneCount: activeAlignments.length,
  });

  const offsets = new Float64Array(totalRows + 1);
  if (totalRows === 0) {
    return {
      totalRows: 0,
      basesPerRow,
      adaptive,
      baseMetrics,
      rows: [],
      offsets,
      totalHeight: 0,
      rowFeatureLaneMaps: [],
      rowForwardPrimerLaneMaps: [],
      rowReversePrimerLaneMaps: [],
      rowAlignmentIndices: [],
    };
  }

  if (!adaptive) {
    const rows: RowLayoutMetrics[] = new Array(totalRows);
    const rowFeatureLaneMaps = new Array<Map<number, number> | null>(totalRows).fill(null);
    const rowForwardPrimerLaneMaps = new Array<Map<number, number> | null>(totalRows).fill(null);
    const rowReversePrimerLaneMaps = new Array<Map<number, number> | null>(totalRows).fill(null);
    const rowAlignmentIndices = new Array<number[] | null>(totalRows).fill(null);
    const h = baseMetrics.rowHeight;
    for (let r = 0; r < totalRows; r++) {
      rows[r] = baseMetrics;
      offsets[r] = r * h;
    }
    offsets[totalRows] = totalRows * h;
    return {
      totalRows,
      basesPerRow,
      adaptive: false,
      baseMetrics,
      rows,
      offsets,
      totalHeight: totalRows * h,
      rowFeatureLaneMaps,
      rowForwardPrimerLaneMaps,
      rowReversePrimerLaneMaps,
      rowAlignmentIndices,
    };
  }

  // Per-row presence accumulators
  const rowHasEnzyme = new Uint8Array(totalRows);
  const rowHasCds = new Uint8Array(totalRows);
  const rowFeatureLanes: Array<Set<number> | null> = new Array(totalRows).fill(null);
  const rowFwdPrimerLanes: Array<Set<number> | null> = new Array(totalRows).fill(null);
  const rowRevPrimerLanes: Array<Set<number> | null> = new Array(totalRows).fill(null);
  const rowAlignmentIdxSets: Array<number[] | null> = new Array(totalRows).fill(null);

  // 1. Enzyme pills
  if (config.enzymes) {
    for (let i = 0; i < enzymePillPositions.length; i++) {
      const pos = enzymePillPositions[i];
      if (pos < 0 || pos >= seqLength) continue;
      const r = Math.floor(pos / basesPerRow);
      if (r >= 0 && r < totalRows) {
        rowHasEnzyme[r] = 1;
      }
    }
  }

  // 2. CDS translation intervals (only relevant when translationMode === "cds")
  if (config.translationMode === "cds") {
    for (let i = 0; i < cdsIntervals.length; i++) {
      const iv = cdsIntervals[i];
      const s = Math.max(0, iv.start);
      const e = Math.min(seqLength, iv.end);
      if (e <= s) continue;
      const r0 = Math.floor(s / basesPerRow);
      const r1 = Math.min(totalRows - 1, Math.floor((e - 1) / basesPerRow));
      for (let r = r0; r <= r1; r++) {
        rowHasCds[r] = 1;
      }
    }
  }

  // 3. Packed features (respecting the same 3-lane cap)
  if (config.features) {
    for (let i = 0; i < packedFeatureItems.length; i++) {
      const item = packedFeatureItems[i];
      if (item.lane >= MAX_FEATURE_LANES) continue;
      const s = Math.max(0, item.start);
      const e = Math.min(seqLength, item.end);
      if (e <= s) continue;
      const r0 = Math.floor(s / basesPerRow);
      const r1 = Math.min(totalRows - 1, Math.floor((e - 1) / basesPerRow));
      for (let r = r0; r <= r1; r++) {
        let set = rowFeatureLanes[r];
        if (!set) {
          set = new Set<number>();
          rowFeatureLanes[r] = set;
        }
        set.add(item.lane);
      }
    }
  }

  // 4. Forward & reverse primers
  if (config.primers) {
    for (let i = 0; i < primerItems.length; i++) {
      const item = primerItems[i];
      const s = Math.max(0, item.start);
      const e = Math.min(seqLength, item.end);
      if (e <= s) continue;
      const r0 = Math.floor(s / basesPerRow);
      const r1 = Math.min(totalRows - 1, Math.floor((e - 1) / basesPerRow));
      const targetArr = item.strand === 1 ? rowFwdPrimerLanes : rowRevPrimerLanes;
      for (let r = r0; r <= r1; r++) {
        let set = targetArr[r];
        if (!set) {
          set = new Set<number>();
          targetArr[r] = set;
        }
        set.add(item.lane);
      }
    }
  }

  // 5. Active alignments (up to MAX_ALIGNMENT_LANES intersecting per row)
  if (config.alignments && activeAlignments.length > 0) {
    for (let alnIdx = 0; alnIdx < activeAlignments.length; alnIdx++) {
      const rec = activeAlignments[alnIdx];
      const segs: Array<[number, number]> = rec.wrapsOrigin
        ? [
            [rec.refStart, seqLength],
            [0, rec.refEnd],
          ]
        : [[rec.refStart, rec.refEnd]];

      for (const [rawS, rawE] of segs) {
        const s = Math.max(0, rawS);
        const e = Math.min(seqLength, rawE);
        if (e <= s) continue;
        const r0 = Math.floor(s / basesPerRow);
        const r1 = Math.min(totalRows - 1, Math.floor((e - 1) / basesPerRow));
        for (let r = r0; r <= r1; r++) {
          let list = rowAlignmentIdxSets[r];
          if (!list) {
            list = [];
            rowAlignmentIdxSets[r] = list;
          }
          if (list.length < MAX_ALIGNMENT_LANES && !list.includes(alnIdx)) {
            list.push(alnIdx);
          }
        }
      }
    }
  }

  // Assemble per-row metrics, compact lane maps, and cumulative offsets
  const rows: RowLayoutMetrics[] = new Array(totalRows);
  const rowFeatureLaneMaps: Array<Map<number, number> | null> = new Array(totalRows);
  const rowForwardPrimerLaneMaps: Array<Map<number, number> | null> = new Array(totalRows);
  const rowReversePrimerLaneMaps: Array<Map<number, number> | null> = new Array(totalRows);
  const rowAlignmentIndices: Array<number[] | null> = new Array(totalRows);

  // Small memo cache for identical row presence signatures to reuse RowLayoutMetrics objects
  const metricsCache = new Map<string, RowLayoutMetrics>();

  let yCursor = 0;
  for (let r = 0; r < totalRows; r++) {
    offsets[r] = yCursor;

    const featSet = rowFeatureLanes[r];
    const featMap = featSet ? buildCompactLaneMap(featSet, MAX_FEATURE_LANES) : null;
    rowFeatureLaneMaps[r] = featMap;

    const fwdSet = rowFwdPrimerLanes[r];
    const fwdMap = fwdSet ? buildCompactLaneMap(fwdSet) : null;
    rowForwardPrimerLaneMaps[r] = fwdMap;

    const revSet = rowRevPrimerLanes[r];
    const revMap = revSet ? buildCompactLaneMap(revSet) : null;
    rowReversePrimerLaneMaps[r] = revMap;

    const alnList = rowAlignmentIdxSets[r];
    rowAlignmentIndices[r] = alnList;

    const hasEnzymePill = rowHasEnzyme[r] === 1;
    const forwardPrimerLaneCount = fwdMap ? fwdMap.size : 0;
    const hasCdsCodon = rowHasCds[r] === 1;
    const featureLaneCount = featMap ? featMap.size : 0;
    const reversePrimerLaneCount = revMap ? revMap.size : 0;
    const alignmentLaneCount = alnList ? alnList.length : 0;

    const key = `${hasEnzymePill ? 1 : 0}:${forwardPrimerLaneCount}:${hasCdsCodon ? 1 : 0}:${featureLaneCount}:${reversePrimerLaneCount}:${alignmentLaneCount}`;
    let rm = metricsCache.get(key);
    if (!rm) {
      rm = computeRowLayoutMetrics(config, {
        hasEnzymePill,
        forwardPrimerLaneCount,
        hasCdsCodon,
        featureLaneCount,
        reversePrimerLaneCount,
        alignmentLaneCount,
      });
      metricsCache.set(key, rm);
    }
    rows[r] = rm;
    yCursor += rm.rowHeight;
  }
  offsets[totalRows] = yCursor;

  return {
    totalRows,
    basesPerRow,
    adaptive: true,
    baseMetrics,
    rows,
    offsets,
    totalHeight: yCursor,
    rowFeatureLaneMaps,
    rowForwardPrimerLaneMaps,
    rowReversePrimerLaneMaps,
    rowAlignmentIndices,
  };
}

/**
 * Binary-searches the row index `r` such that `offsets[r] <= y < offsets[r + 1]`.
 * Clamps to `[0, totalRows - 1]` (or returns `0` when `totalRows === 0`).
 */
export function findRowAtY(offsets: Float64Array, y: number): number {
  const totalRows = Math.max(0, offsets.length - 1);
  if (totalRows <= 1 || y <= 0) return 0;
  if (y >= offsets[totalRows]) return totalRows - 1;

  let lo = 0;
  let hi = totalRows - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= y) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

/**
 * Computes the visible row range and visible bp bounds for variable-height rows in O(log R).
 */
export function getVisibleRowRange(
  offsets: Float64Array,
  seqLength: number,
  basesPerRow: number,
  viewportHeight: number,
  scrollTop: number,
  overscanRows = 1,
): AdaptiveVisibleRowRange {
  const safeBpr = Math.max(1, basesPerRow);
  const totalRows = Math.max(0, offsets.length - 1);
  const totalHeight = totalRows > 0 ? offsets[totalRows] : 0;

  if (seqLength <= 0 || totalRows === 0) {
    return {
      totalRows: 0,
      totalHeight: 0,
      startRow: 0,
      endRow: -1,
      visibleBpStart: 0,
      visibleBpEnd: 0,
    };
  }

  const maxScroll = Math.max(0, totalHeight - Math.max(0, viewportHeight));
  const clampedScroll = Math.max(0, Math.min(scrollTop, maxScroll));
  const firstVisible = findRowAtY(offsets, clampedScroll);
  const bottomY = clampedScroll + Math.max(1, viewportHeight) - 0.001;
  const lastVisible = findRowAtY(offsets, bottomY);

  const startRow = Math.max(0, firstVisible - overscanRows);
  const endRow = Math.min(totalRows - 1, lastVisible + overscanRows);
  const visibleBpStart = Math.min(seqLength, firstVisible * safeBpr);
  const visibleBpEnd = Math.min(seqLength, (lastVisible + 1) * safeBpr);

  return {
    totalRows,
    totalHeight,
    startRow,
    endRow,
    visibleBpStart,
    visibleBpEnd,
  };
}

/**
 * Captures a scroll anchor `(topBp, fracRow)` from variable-height cumulative `offsets`.
 */
export function computeTopScrollAnchorAdaptive(
  scrollTop: number,
  offsets: Float64Array,
  basesPerRow: number,
  seqLength: number,
): SequenceScrollAnchor {
  const totalRows = Math.max(0, offsets.length - 1);
  if (seqLength <= 0 || totalRows === 0 || scrollTop <= 0) {
    return { topBp: 0, fracRow: 0 };
  }
  const safeBpr = Math.max(1, basesPerRow);
  const row = findRowAtY(offsets, scrollTop);
  const rowTop = offsets[row];
  const rowH = Math.max(1, offsets[row + 1] - rowTop);
  const fracRow = Math.max(0, Math.min(0.999, (scrollTop - rowTop) / rowH));
  const topBp = Math.min(seqLength - 1, row * safeBpr);
  return { topBp, fracRow };
}

/**
 * Reconstructs a clamped pixel `scrollTop` for a saved `SequenceScrollAnchor`
 * on a variable-height `offsets` table.
 */
export function computeScrollTopForAnchorAdaptive(
  anchor: SequenceScrollAnchor,
  offsets: Float64Array,
  basesPerRow: number,
  seqLength: number,
  viewportHeight: number,
): number {
  const totalRows = Math.max(0, offsets.length - 1);
  if (seqLength <= 0 || totalRows === 0) return 0;
  const clampedBp = Math.max(0, Math.min(seqLength - 1, Math.floor(anchor.topBp)));
  const safeBpr = Math.max(1, basesPerRow);
  const totalHeight = offsets[totalRows];
  const maxScroll = Math.max(0, totalHeight - Math.max(0, viewportHeight));
  const row = Math.min(totalRows - 1, Math.floor(clampedBp / safeBpr));
  const rowTop = offsets[row];
  const rowH = Math.max(0, offsets[row + 1] - rowTop);
  const safeFrac = Math.max(0, Math.min(0.999, anchor.fracRow));
  return Math.max(0, Math.min(maxScroll, rowTop + safeFrac * rowH));
}
