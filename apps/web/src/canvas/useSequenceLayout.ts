import { useCallback, useMemo, useRef } from "react";
import {
  type AdaptiveLayoutInputs,
  type RowLayoutTable,
  buildRowLayoutTable,
  computeRowLayoutMetrics,
} from "./adaptive-row-layout";
import { computeBasesPerRow } from "./geometry";
import type { SequenceTrackVisibility } from "./SequenceCanvas";

interface LayoutInputs {
  seqLength: number;
  tracks: SequenceTrackVisibility;
  enzymePillPositions: AdaptiveLayoutInputs["enzymePillPositions"];
  cdsIntervals: AdaptiveLayoutInputs["cdsIntervals"];
  packedFeatures: {
    items: AdaptiveLayoutInputs["packedFeatureItems"];
    laneCount: number;
  };
  precomputedPrimers: {
    items: AdaptiveLayoutInputs["primerItems"];
    forwardLaneCount: number;
    reverseLaneCount: number;
  };
  activeAlignments: AdaptiveLayoutInputs["activeAlignments"];
}

export function useSequenceLayout(inputs: LayoutInputs, basesPerRowProp?: number) {
  const {
    seqLength, tracks, enzymePillPositions, cdsIntervals,
    packedFeatures, precomputedPrimers, activeAlignments,
  } = inputs;
  const config = useMemo(() => ({
    seqLength,
    indices: tracks.indices,
    complement: tracks.complement,
    translationMode: tracks.translation,
    features: tracks.features,
    enzymes: tracks.enzymes,
    primers: tracks.primers,
    alignments: tracks.alignments,
    groupBases: tracks.groupBases,
  }), [seqLength, tracks]);
  const rowMetrics = useMemo(
    () =>
      computeRowLayoutMetrics(config, {
        hasEnzymePill: enzymePillPositions.length > 0,
        forwardPrimerLaneCount: precomputedPrimers.forwardLaneCount,
        hasCdsCodon: cdsIntervals.length > 0,
        featureLaneCount: packedFeatures.laneCount,
        reversePrimerLaneCount: precomputedPrimers.reverseLaneCount,
        alignmentLaneCount: activeAlignments.length,
      }),
    [
      config,
      enzymePillPositions.length,
      cdsIntervals.length,
      packedFeatures.laneCount,
      precomputedPrimers.forwardLaneCount,
      precomputedPrimers.reverseLaneCount,
      activeAlignments.length,
    ]
  );

  // Cache by the inputs that affect row heights and the effective wrap width.
  // Pointer events and the animation loop share the same latest layout.
  const source = useMemo(() => ({
    config,
    adaptive: tracks.adaptiveRowHeight !== false,
    enzymePillPositions,
    cdsIntervals,
    packedFeatures,
    precomputedPrimers,
    activeAlignments,
  }), [
    config,
    tracks.adaptiveRowHeight,
    enzymePillPositions,
    cdsIntervals,
    packedFeatures,
    precomputedPrimers,
    activeAlignments,
  ]);
  const latest = useRef(source);
  latest.current = source;
  const cache = useRef<{ source: typeof source; table: RowLayoutTable } | null>(null);

  const getBasesPerRow = useCallback(
    (viewportWidth: number): number => {
      if (basesPerRowProp && basesPerRowProp >= 10) {
        return Math.round(basesPerRowProp / 10) * 10;
      }
      return computeBasesPerRow(
        viewportWidth,
        rowMetrics.charWidth,
        rowMetrics.gutterWidth,
        28,
        rowMetrics.groupSize,
        rowMetrics.groupGapPx
      );
    },
    [basesPerRowProp, rowMetrics]
  );

  const getRowLayoutTable = useCallback((viewportWidth: number) => {
    const p = latest.current;
    const basesPerRow = getBasesPerRow(viewportWidth);
    const cached = cache.current;
    if (cached?.source === p && cached.table.basesPerRow === basesPerRow) {
      return cached.table;
    }
    const table = buildRowLayoutTable({
      seqLength: p.config.seqLength,
      basesPerRow,
      adaptive: p.adaptive,
      config: p.config,
      enzymePillPositions: p.enzymePillPositions,
      cdsIntervals: p.cdsIntervals,
      packedFeatureItems: p.packedFeatures.items,
      packedFeatureGlobalLaneCount: p.packedFeatures.laneCount,
      primerItems: p.precomputedPrimers.items,
      forwardPrimerGlobalLaneCount: p.precomputedPrimers.forwardLaneCount,
      reversePrimerGlobalLaneCount: p.precomputedPrimers.reverseLaneCount,
      activeAlignments: p.activeAlignments,
    });
    cache.current = { source: p, table };
    return table;
  }, [getBasesPerRow]);

  return { rowMetrics, getRowLayoutTable };
}
