import type { Construct, Feature } from "@pstash/bio-core";
import { getLinearFeatureSpans, reverseComplement, translateCodon } from "./geometry";

export function snapBpToCodonStart(bp: number, phase: number, seqLength: number): number {
  if (seqLength <= 0) return 0;
  const clamped = Math.max(0, Math.min(seqLength - 1, bp));
  const diff = (((clamped - phase) % 3) + 3) % 3;
  const candidate = clamped - diff;
  if (candidate < 0) return phase < seqLength ? phase : 0;
  return candidate;
}

export interface CdsInterval {
  feature: Feature;
  start: number;
  end: number;
  strand: 1 | -1;
  wrapsOrigin?: boolean;
  wrapSegment?: "tail" | "head";
  tailBases?: number;
  headBases?: number;
  tailStart?: number;
  headEnd?: number;
  tailLength?: number;
  headLength?: number;
}

export interface CdsRowCodon {
  startBp: number;
  codonStr: string;
  aminoAcid: ReturnType<typeof translateCodon>;
  codonIndex: number;
  reverse: boolean;
  basesInRow: number;
  isCrossOrigin: boolean;
  /** The feature (or manual selection translation) this codon is read from. */
  feature: Feature;
}

/**
 * Whether the sequence view translates this feature unless told not to:
 * coding types, or any feature carrying a translation table or `/translation`.
 */
export function isTranslatableFeature(f: Feature): boolean {
  const hasTranslationQualifier = Boolean(
    f.qualifiers &&
      Array.isArray(f.qualifiers.translation) &&
      f.qualifiers.translation.length > 0,
  );
  return (
    f.type === "CDS" ||
    f.type === "gene" ||
    f.type === "reporter" ||
    f.type === "resistance" ||
    f.translationTable !== undefined ||
    hasTranslationQualifier
  );
}

/** Whether the sequence view currently draws this feature's translation. */
export function isFeatureTranslationShown(f: Feature): boolean {
  return isTranslatableFeature(f) && f.showTranslation !== false;
}

/**
 * Builds linear CDS intervals (with explicit `tailBases` and `headBases` for
 * circular origin-wrapping features) for CDS-aligned translation tracks.
 * Features whose translation was hidden (`showTranslation: false`) are skipped.
 */
export function buildCdsIntervals(
  features: readonly Feature[],
  topology: Construct["topology"],
  seqLength: number,
): CdsInterval[] {
  const list: CdsInterval[] = [];
  for (const f of features) {
    if (!isFeatureTranslationShown(f)) continue;
    const strand: 1 | -1 = f.strand === -1 ? -1 : 1;
    const spans = getLinearFeatureSpans(f, seqLength);
    const wrapsOrigin =
      topology === "circular" &&
      spans.length === 2 &&
      spans[0].end === seqLength &&
      spans[1].start === 0;
    if (wrapsOrigin) {
      const tailLen = spans[0].end - spans[0].start;
      const headLen = spans[1].end;
      const tailBases =
        strand === 1 ? tailLen % 3 : headLen % 3 > 0 ? 3 - (headLen % 3) : 0;
      const headBases =
        strand === 1 ? (tailBases > 0 ? 3 - tailBases : 0) : headLen % 3;
      const common = {
        feature: f,
        strand,
        wrapsOrigin: true as const,
        tailBases,
        headBases,
        tailStart: spans[0].start,
        headEnd: spans[1].end,
        tailLength: tailLen,
        headLength: headLen,
      };
      list.push({
        ...common,
        start: spans[0].start,
        end: spans[0].end,
        wrapSegment: "tail",
      });
      list.push({
        ...common,
        start: spans[1].start,
        end: spans[1].end,
        wrapSegment: "head",
      });
    } else {
      for (const span of spans) {
        list.push({ feature: f, start: span.start, end: span.end, strand });
      }
    }
  }
  return list;
}

function countCodonBasesInRow(startBp: number, rowStartBp: number, rowEndBp: number): number {
  const rowLen = rowEndBp - rowStartBp;
  if (rowLen <= 0) return 0;
  const rawC0 = startBp - rowStartBp;
  const rawC2 = rawC0 + 2;
  if (rawC2 < 0 || rawC0 >= rowLen) return 0;
  return Math.min(rowLen - 1, rawC2) - Math.max(0, rawC0) + 1;
}

/**
 * Computes all CDS codons intersecting `[rowStartBp, rowEndBp)` in 5'->3' reading frame,
 * handling both `+1` and `-1` circular origin-wrapping CDSs without duplicating
 * cross-origin bridging codons on single-row constructs.
 */
export function computeCdsRowCodons(
  cdsIntervals: readonly CdsInterval[],
  seq: string,
  seqLength: number,
  rowStartBp: number,
  rowEndBp: number,
): CdsRowCodon[] {
  const codons: CdsRowCodon[] = [];
  if (seqLength <= 0 || rowEndBp <= rowStartBp) return codons;

  // Higher-index intervals (including user manual translations appended after construct features)
  // take precedence on overlapping base positions so Sense/Antisense letters never stack on top of each other.
  const occupiedBps = new Set<number>();
  let currentFeature: Feature | null = null;

  const pushCodon = (
    startBp: number,
    codonStr: string,
    codonIndex: number,
    reverse: boolean,
    isCrossOrigin: boolean,
  ) => {
    if (codonStr.length !== 3 || !currentFeature) return;
    const basesInRow = countCodonBasesInRow(startBp, rowStartBp, rowEndBp);
    if (basesInRow <= 0) return;
    for (let k = 0; k < 3; k++) {
      const bp = startBp + k;
      if (bp >= rowStartBp && bp < rowEndBp && occupiedBps.has(bp)) {
        return;
      }
    }
    for (let k = 0; k < 3; k++) {
      const bp = startBp + k;
      if (bp >= rowStartBp && bp < rowEndBp) {
        occupiedBps.add(bp);
      }
    }
    codons.push({
      startBp,
      codonStr,
      aminoAcid: translateCodon(reverse ? reverseComplement(codonStr) : codonStr),
      codonIndex,
      reverse,
      basesInRow,
      isCrossOrigin,
      feature: currentFeature,
    });
  };

  for (let ci = cdsIntervals.length - 1; ci >= 0; ci--) {
    const cds = cdsIntervals[ci];
    currentFeature = cds.feature;
    if (cds.end <= rowStartBp || cds.start >= rowEndBp) continue;
    const overlapStart = Math.max(cds.start, rowStartBp);
    const overlapEnd = Math.min(cds.end, rowEndBp);
    const tailBases = cds.tailBases ?? 0;
    const headBases = cds.headBases ?? 0;
    const isTailSeg = cds.wrapSegment ? cds.wrapSegment === "tail" : cds.end === seqLength;
    const isHeadSeg = cds.wrapSegment ? cds.wrapSegment === "head" : cds.start === 0;

    if (cds.strand === 1) {
      const segPhaseOffset = cds.wrapsOrigin && isHeadSeg ? headBases : 0;
      const anchorStart = cds.start + segPhaseOffset;
      const baseCodonIdx =
        cds.wrapsOrigin && isHeadSeg ? Math.ceil((cds.tailLength ?? 0) / 3) : 0;
      const firstCodonIdx = Math.max(0, Math.floor((overlapStart - anchorStart) / 3));
      const startBpLoop = anchorStart + firstCodonIdx * 3;
      const backBp =
        startBpLoop - 3 >= anchorStart && startBpLoop > rowStartBp
          ? startBpLoop - 3
          : startBpLoop;
      for (let bp = backBp; bp + 3 <= cds.end && bp < overlapEnd; bp += 3) {
        if (bp + 3 <= rowStartBp) continue;
        const idx = baseCodonIdx + Math.floor((bp - anchorStart) / 3);
        pushCodon(bp, seq.slice(bp, bp + 3), idx, false, false);
      }

      if (cds.wrapsOrigin && tailBases > 0 && headBases > 0 && seqLength >= 3) {
        const originStart = seqLength - tailBases;
        if (
          cds.tailStart !== undefined &&
          cds.headEnd !== undefined &&
          originStart >= cds.tailStart &&
          headBases <= cds.headEnd
        ) {
          const crossCodon = seq.slice(originStart) + seq.slice(0, headBases);
          const idx = Math.floor((originStart - cds.tailStart) / 3);
          if (isTailSeg && rowEndBp === seqLength && tailBases >= 2) {
            pushCodon(originStart, crossCodon, idx, false, true);
          } else if (isHeadSeg && rowStartBp === 0 && headBases >= 2) {
            pushCodon(-tailBases, crossCodon, idx, false, true);
          }
        }
      }
    } else {
      const effectiveEnd =
        cds.wrapsOrigin && isTailSeg ? seqLength - tailBases : cds.end;
      const baseCodonIdx =
        cds.wrapsOrigin && isTailSeg ? Math.ceil((cds.headLength ?? 0) / 3) : 0;
      const rem = (((effectiveEnd - overlapStart) % 3) + 3) % 3;
      const alignedStart = overlapStart + rem;
      const backBp =
        alignedStart - 3 >= cds.start && alignedStart > rowStartBp
          ? alignedStart - 3
          : alignedStart;
      for (
        let bp = Math.max(cds.start, backBp);
        bp + 3 <= effectiveEnd && bp < overlapEnd;
        bp += 3
      ) {
        if (bp + 3 <= rowStartBp) continue;
        const idx = baseCodonIdx + Math.floor((effectiveEnd - (bp + 3)) / 3);
        pushCodon(bp, seq.slice(bp, bp + 3), idx, true, false);
      }

      if (cds.wrapsOrigin && tailBases > 0 && headBases > 0 && seqLength >= 3) {
        const originStart = seqLength - tailBases;
        if (
          cds.tailStart !== undefined &&
          cds.headEnd !== undefined &&
          originStart >= cds.tailStart &&
          headBases <= cds.headEnd
        ) {
          const crossCodon = seq.slice(originStart) + seq.slice(0, headBases);
          const idx = Math.floor(cds.headEnd / 3);
          if (isTailSeg && rowEndBp === seqLength && tailBases >= 2) {
            pushCodon(originStart, crossCodon, idx, true, true);
          } else if (isHeadSeg && rowStartBp === 0 && headBases >= 2) {
            pushCodon(-tailBases, crossCodon, idx, true, true);
          }
        }
      }
    }
  }

  return codons;
}
