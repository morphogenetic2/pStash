import { useMemo } from "react";
import type {
  AlignmentRecord,
  AlignmentResult,
  AlignmentVariant,
  Construct,
  CutSite,
  Feature,
  PrimerHybridizationParams,
} from "@pstash/bio-core";
import { type CanvasTheme, withAlpha } from "./theme";
import { getLinearFeatureSpans, packIntervalsIntoLanes } from "./geometry";
import { type CdsInterval, buildCdsIntervals } from "./sequence-codons";
import { indexCutSites } from "./sequence-cut-sites";
import {
  type FragmentColorSpan,
  extractConstructFragmentSpans,
} from "./sequence-base-colors";
import { precomputeSequencePrimers } from "./sequence-primers";
import type { SequenceTrackVisibility } from "./sequence-render-types";

export interface UseSequenceTrackDataParams {
  construct: Construct;
  cutSites: CutSite[];
  alignments?: AlignmentRecord[];
  alignedReads: AlignmentResult[];
  extraTranslationFeatures?: readonly Feature[];
  tracks: SequenceTrackVisibility;
  theme: CanvasTheme;
  primerHybridization?: PrimerHybridizationParams;
  isStaging: boolean;
}

export function useSequenceTrackData({
  construct,
  cutSites,
  alignments,
  alignedReads,
  extraTranslationFeatures,
  tracks,
  theme,
  primerHybridization,
  isStaging,
}: UseSequenceTrackDataParams) {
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

  const cdsIntervals = useMemo<CdsInterval[]>(
    () =>
      buildCdsIntervals(
        extraTranslationFeatures && extraTranslationFeatures.length > 0
          ? [...construct.features, ...extraTranslationFeatures]
          : construct.features,
        construct.topology,
        seqLength,
      ),
    [construct.features, extraTranslationFeatures, construct.topology, seqLength],
  );

  const packedFeatures = useMemo(() => {
    const items: Array<{ id: string; start: number; end: number; priority: number; data: Feature }> =
      [];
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

  const precomputedPrimers = useMemo(
    () =>
      precomputeSequencePrimers({
        construct,
        seq,
        seqLength,
        showPrimers: tracks.primers,
        primerHybridization,
        isStaging,
      }),
    [construct, seq, seqLength, tracks.primers, primerHybridization, isStaging],
  );

  const indexedCutSites = useMemo(
    () => (tracks.enzymes ? indexCutSites(cutSites, seqLength, tracks.uniqueCuttersOnly) : []),
    [cutSites, seqLength, tracks.enzymes, tracks.uniqueCuttersOnly],
  );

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

  return {
    seq,
    seqLength,
    activeAlignments,
    fragmentColorSpans,
    monoComplementColor,
    cdsIntervals,
    packedFeatures,
    precomputedPrimers,
    indexedCutSites,
    variantByPos,
    enzymePillPositions,
  };
}
