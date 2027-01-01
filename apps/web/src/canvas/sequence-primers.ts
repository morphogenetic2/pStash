import {
  type Construct,
  type Primer,
  type PrimerBindingKind,
  type PrimerHybridizationParams,
  complement,
  findPrimerBindingSites,
  iupacMatchesBase,
} from "@pstash/bio-core";
import { packIntervalsIntoLanes } from "./geometry";
import type { PrecomputedPrimer } from "./sequence-render-types";

export interface PrecomputedPrimerSet {
  items: PrecomputedPrimer[];
  forwardLaneCount: number;
  reverseLaneCount: number;
}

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

function reverseStr(s: string): string {
  return s.split("").reverse().join("");
}

/**
 * Precomputes lane-packed primers, aligned base strings, IUPAC-aware mismatches,
 * 5'/3' overhangs, and optional secondary binding sites (splitting origin-wrapping
 * primers cleanly across circular boundaries).
 */
export function precomputeSequencePrimers(params: {
  construct: Construct;
  seq: string;
  seqLength: number;
  showPrimers: boolean;
  primerHybridization?: PrimerHybridizationParams;
  isStaging: boolean;
}): PrecomputedPrimerSet {
  const { construct, seq, seqLength, showPrimers, primerHybridization, isStaging } = params;
  if (!showPrimers || construct.primers.length === 0 || seqLength <= 0) {
    return { items: [], forwardLaneCount: 0, reverseLaneCount: 0 };
  }

  const upperSeq = seq.toUpperCase();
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
}
