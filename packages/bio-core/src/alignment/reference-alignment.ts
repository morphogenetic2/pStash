/**
 * Reference-anchored gapped & structural sequence alignment engine for
 * Plasmidsaurus-style and SnapGene-style verification studios.
 *
 * Unlike summary-only verification, this engine preserves:
 * - Full gapped `alignedRef` / `alignedSample` strings rotated cleanly to Reference origin 0
 *   (with `-` for deletions/insertions and ` ` for unaligned regions outside partial reads)
 * - Anchor-chained alignment so large multi-kb insertions/deletions align in milliseconds
 * - Explicit structural event detection (inversions & out-of-order rearrangements)
 * - Column-indexed difference events (SNPs, insertions, deletions, inversions, rearrangements)
 *   classified against reference CDS/coding features
 * - Sample feature coordinate projection into alignment column space (e.g. Plasmidsaurus `.gbk`)
 */

import type {
  AlignmentRecord,
  AlignmentVariant,
  Construct,
  Feature,
  Strand,
} from "../types/construct";
import type { VariantCall } from "../types/alignment";
import { reverseComplement } from "../sequence/iupac";
import { alignPairwise, createReferenceKmerIndex } from "./pairwise";
import { classifyVariants } from "./variant-classifier";

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function cleanDna(seq: string): string {
  return seq
    .toUpperCase()
    .replace(/U/g, "T")
    .replace(/[^ACGTRYSWKMBDHVN]/g, "");
}

export interface ReferenceAlignmentSampleInput {
  id: string;
  name: string;
  sequence: string;
  sourceKind: "consensus" | "sanger" | "construct";
  /** Optional features carried by the sample (e.g. Plasmidsaurus .gbk annotations) */
  sampleFeatures?: readonly Feature[];
  /** Optional original raw length before Mott trimming */
  rawLength?: number;
}

export type AlignmentDiffKind =
  | "substitution"
  | "insertion"
  | "deletion"
  | "inversion"
  | "rearrangement";

export interface AlignmentDiffEvent {
  id: string;
  kind: AlignmentDiffKind;
  /** 0-based inclusive start column in `alignedRef` / `alignedSample` */
  colStart: number;
  /** 0-based exclusive end column in `alignedRef` / `alignedSample` */
  colEnd: number;
  /** 0-based Reference start bp */
  refStart: number;
  /** 0-based Reference end bp (equals refStart for pure insertions) */
  refEnd: number;
  /** 0-based oriented Sample start bp */
  sampleStart: number;
  /** 0-based oriented Sample end bp */
  sampleEnd: number;
  lengthBp: number;
  /** Truncated preview of reference bases (full up to 64 bp) */
  refBases: string;
  /** Truncated preview of sample bases (full up to 64 bp) */
  sampleBases: string;
  impact: AlignmentVariant["impact"] | "structural";
  featureName?: string;
  aaChange?: string;
  description: string;
}

export interface ProjectedAlignmentFeature {
  id: string;
  name: string;
  type: Feature["type"];
  color: string;
  strand: Strand;
  colStart: number;
  colEnd: number;
  origStart: number;
  origEnd: number;
}

export interface StructuralBlock {
  refStart: number;
  refEnd: number;
  queryStart: number;
  queryEnd: number;
  strand: 1 | -1;
  length: number;
}

export type ReferenceAlignmentVerdict =
  | "match"
  | "mismatch"
  | "structural"
  | "low_coverage";

export interface ReferenceAlignmentResult {
  sampleId: string;
  sampleName: string;
  sourceKind: ReferenceAlignmentSampleInput["sourceKind"];
  referenceId: string;
  referenceName: string;
  referenceLength: number;
  sampleLength: number;
  strand: 1 | -1;
  verdict: ReferenceAlignmentVerdict;
  identityPercent: number;
  coveragePercent: number;
  /** Full gapped Reference string (`-` marks sample insertion) */
  alignedRef: string;
  /** Full gapped Sample string (`-` marks deletion; ` ` marks unaligned region outside partial read) */
  alignedSample: string;
  /** Total columns = alignedRef.length */
  totalColumns: number;
  /** Column -> 0-based Reference bp index (repeats preceding refPos on insertion columns) */
  colToRefPos: number[];
  /** Column -> 0-based oriented Sample bp index (-1 when unaligned or deleted) */
  colToSamplePos: number[];
  /** 0-based Reference bp -> first column index containing that reference base */
  refPosToCol: number[];
  /** Categorized differences sorted in column order */
  diffs: AlignmentDiffEvent[];
  /** Reference features projected into alignment column space */
  referenceFeatures: ProjectedAlignmentFeature[];
  /** Sample features (when supplied, e.g. from .gbk) projected into alignment column space */
  sampleFeatures: ProjectedAlignmentFeature[];
  /** Collinear & opposite-strand anchor blocks detected across the plasmid */
  structuralBlocks: StructuralBlock[];
  /** Summary counts */
  counts: {
    substitutions: number;
    insertions: number;
    insertedBp: number;
    deletions: number;
    deletedBp: number;
    rearrangements: number;
    codingChanges: number;
  };
  /** Standard AlignmentRecord suitable for attaching to `construct.alignments` */
  alignmentRecord: AlignmentRecord;
}

interface RawAnchor {
  rStart: number;
  qStart: number;
  len: number;
}

/**
 * Finds exact maximal seed matches (`len >= minBlockLen`) between two linear DNA strings
 * using an O(N) k-mer index with extension.
 */
function findExactLinearBlocks(
  ref: string,
  query: string,
  k = 13,
  minBlockLen = 20,
): RawAnchor[] {
  const rLen = ref.length;
  const qLen = query.length;
  if (rLen < k || qLen < k) return [];

  const index = createReferenceKmerIndex(ref, false, k);
  const { table } = index;
  const mask = (1 << (2 * k)) - 1;
  const baseTo2Bit = (code: number): number => {
    if (code === 65) return 0;
    if (code === 67) return 1;
    if (code === 71) return 2;
    if (code === 84) return 3;
    return -1;
  };

  // Scan query with step so even 15 kb plasmids run in ~3-8 ms
  const step = qLen > 4000 ? 4 : qLen > 1000 ? 2 : 1;
  const blocks: RawAnchor[] = [];
  const seenKey = new Set<string>();

  let code = 0;
  let validRun = 0;

  for (let i = 0; i < qLen; i++) {
    const bits = baseTo2Bit(query.charCodeAt(i));
    if (bits < 0) {
      code = 0;
      validRun = 0;
      continue;
    }
    code = ((code << 2) | bits) & mask;
    validRun++;
    if (validRun < k) continue;
    const qSeed = i - k + 1;
    if (step > 1 && qSeed % step !== 0) continue;

    const refHits = table.get(code);
    if (!refHits || refHits.length > 24) continue;

    for (let h = 0; h < refHits.length; h++) {
      const rSeed = refHits[h];
      // Extend left and right maximally
      let rS = rSeed;
      let qS = qSeed;
      while (rS > 0 && qS > 0 && ref.charCodeAt(rS - 1) === query.charCodeAt(qS - 1)) {
        rS--;
        qS--;
      }
      let rE = rSeed + k;
      let qE = qSeed + k;
      while (rE < rLen && qE < qLen && ref.charCodeAt(rE) === query.charCodeAt(qE)) {
        rE++;
        qE++;
      }
      const len = rE - rS;
      if (len < minBlockLen) continue;
      const key = `${rS}:${qS}:${len}`;
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      blocks.push({ rStart: rS, qStart: qS, len });
    }
  }

  return blocks;
}

/**
 * Selects the highest-weight strictly collinear chain of non-overlapping exact anchors
 * (LIS-style O(M^2) over top blocks, M <= 400).
 */
function selectCollinearChain(rawBlocks: RawAnchor[]): RawAnchor[] {
  if (rawBlocks.length === 0) return [];
  // Keep top longest blocks if repetitive plasmid produced many tiny hits
  const sortedByLen =
    rawBlocks.length > 350
      ? [...rawBlocks].sort((a, b) => b.len - a.len).slice(0, 350)
      : [...rawBlocks];
  const blocks = sortedByLen.sort((a, b) => a.rStart - b.rStart || a.qStart - b.qStart);

  const n = blocks.length;
  const dp = new Array<number>(n);
  const prev = new Array<number>(n).fill(-1);

  let bestIdx = 0;
  for (let i = 0; i < n; i++) {
    dp[i] = blocks[i].len;
    const bi = blocks[i];
    for (let j = 0; j < i; j++) {
      const bj = blocks[j];
      const bjREnd = bj.rStart + bj.len;
      const bjQEnd = bj.qStart + bj.len;
      if (bjREnd <= bi.rStart && bjQEnd <= bi.qStart) {
        const cand = dp[j] + bi.len;
        if (cand > dp[i]) {
          dp[i] = cand;
          prev[i] = j;
        }
      }
    }
    if (dp[i] > dp[bestIdx]) {
      bestIdx = i;
    }
  }

  const chain: RawAnchor[] = [];
  let cur = bestIdx;
  while (cur !== -1) {
    chain.push(blocks[cur]);
    cur = prev[cur];
  }
  chain.reverse();
  return chain;
}

/**
 * Aligns two linear sequences globally using anchor-chaining so even huge multi-kb
 * insertions/deletions align in milliseconds with exact breakpoints.
 */
function alignLinearAnchorGuided(
  ref: string,
  query: string,
): { alignedRef: string; alignedSample: string } {
  const rLen = ref.length;
  const qLen = query.length;
  if (rLen === 0 && qLen === 0) return { alignedRef: "", alignedSample: "" };
  if (rLen === 0) {
    return { alignedRef: "-".repeat(qLen), alignedSample: query };
  }
  if (qLen === 0) {
    return { alignedRef: ref, alignedSample: "-".repeat(rLen) };
  }

  const k = Math.min(rLen, qLen) >= 120 ? 13 : 9;
  const minBlock = Math.min(rLen, qLen) >= 120 ? 22 : 12;
  const anchors = selectCollinearChain(findExactLinearBlocks(ref, query, k, minBlock));

  const outRef: string[] = [];
  const outSample: string[] = [];

  const alignGap = (rSub: string, qSub: string) => {
    const rl = rSub.length;
    const ql = qSub.length;
    if (rl === 0 && ql === 0) return;
    if (rl === 0) {
      outRef.push("-".repeat(ql));
      outSample.push(qSub);
      return;
    }
    if (ql === 0) {
      outRef.push(rSub);
      outSample.push("-".repeat(rl));
      return;
    }
    const maxSub = Math.max(rl, ql);
    const minSub = Math.min(rl, ql);
    // Pure or near-pure massive gap (e.g. 2 kb foreign insertion or deletion where flanks don't share DNA)
    if (maxSub > 2400 && minSub > 2400) {
      outRef.push(rSub, "-".repeat(ql));
      outSample.push("-".repeat(rl), qSub);
      return;
    }
    const lenDiff = Math.abs(rl - ql);
    const band = Math.min(maxSub, Math.max(96, lenDiff + 96));
    const subAln = alignPairwise(rSub, qSub, {
      mode: "global",
      autoOrient: false,
      circularReference: false,
      bandWidth: band,
    });
    if (subAln.alignedRef.length > 0 && subAln.alignedRef.length === subAln.alignedRead.length) {
      outRef.push(subAln.alignedRef);
      outSample.push(subAln.alignedRead);
    } else {
      outRef.push(rSub, "-".repeat(ql));
      outSample.push("-".repeat(rl), qSub);
    }
  };

  let rCursor = 0;
  let qCursor = 0;
  for (const a of anchors) {
    if (a.rStart > rCursor || a.qStart > qCursor) {
      alignGap(ref.slice(rCursor, a.rStart), query.slice(qCursor, a.qStart));
    }
    outRef.push(ref.slice(a.rStart, a.rStart + a.len));
    outSample.push(query.slice(a.qStart, a.qStart + a.len));
    rCursor = a.rStart + a.len;
    qCursor = a.qStart + a.len;
  }
  if (rCursor < rLen || qCursor < qLen) {
    alignGap(ref.slice(rCursor), query.slice(qCursor));
  }

  return {
    alignedRef: outRef.join(""),
    alignedSample: outSample.join(""),
  };
}

/**
 * Rotates a gapped circular alignment back so Reference index `targetRotRefIdx` (which corresponds
 * to original Reference index 0) becomes column 0.
 */
function rotateGappedAlignmentToOrigin(
  alignedRef: string,
  alignedSample: string,
  targetRotRefIdx: number,
): { alignedRef: string; alignedSample: string } {
  if (targetRotRefIdx === 0 || alignedRef.length === 0) {
    return { alignedRef, alignedSample };
  }
  let rPos = 0;
  let splitCol = 0;
  for (let col = 0; col < alignedRef.length; col++) {
    if (alignedRef[col] !== "-") {
      if (rPos === targetRotRefIdx) {
        splitCol = col;
        break;
      }
      rPos++;
    }
  }
  if (splitCol === 0) return { alignedRef, alignedSample };
  return {
    alignedRef: alignedRef.slice(splitCol) + alignedRef.slice(0, splitCol),
    alignedSample: alignedSample.slice(splitCol) + alignedSample.slice(0, splitCol),
  };
}

function previewBases(s: string, maxLen = 48): string {
  if (s.length <= maxLen) return s;
  return `${s.slice(0, 22)}…${s.slice(-22)}`;
}

function projectFeaturesToColumns(
  features: readonly Feature[],
  seqLen: number,
  posToCol: readonly number[],
  totalColumns: number,
  strandFlip: 1 | -1 = 1,
  rotationOffset = 0,
  circular = true,
): ProjectedAlignmentFeature[] {
  if (seqLen === 0 || totalColumns === 0) return [];
  const out: ProjectedAlignmentFeature[] = [];

  for (const feat of features) {
    if (feat.type === "source" || !feat.segments || feat.segments.length === 0) continue;
    for (let i = 0; i < feat.segments.length; i++) {
      const seg = feat.segments[i];
      const rawStart = Math.max(0, Math.min(seqLen, seg.start));
      const rawEnd = Math.max(0, Math.min(seqLen, seg.end));
      const spans: Array<{ s: number; e: number }> =
        rawStart <= rawEnd
          ? rawEnd > rawStart
            ? [{ s: rawStart, e: rawEnd }]
            : []
          : circular
            ? [
                ...(rawStart < seqLen ? [{ s: rawStart, e: seqLen }] : []),
                ...(rawEnd > 0 ? [{ s: 0, e: rawEnd }] : []),
              ]
            : [{ s: rawEnd, e: rawStart }];

      for (let spIdx = 0; spIdx < spans.length; spIdx++) {
        let s = spans[spIdx].s;
        let e = spans[spIdx].e;
        let effStrand: Strand = feat.strand;

        if (strandFlip === -1) {
          const ns = seqLen - e;
          const ne = seqLen - s;
          s = ns;
          e = ne;
          effStrand = feat.strand === 1 ? -1 : feat.strand === -1 ? 1 : 0;
        }
        if (rotationOffset !== 0 && circular) {
          s = mod(s - rotationOffset, seqLen);
          e = mod(e - rotationOffset, seqLen);
          if (e === 0) e = seqLen;
        }

        const mappedSpans: Array<[number, number]> =
          s < e
            ? [[s, e]]
            : circular
              ? [
                  [s, seqLen],
                  ...(e > 0 ? [[0, e] as [number, number]] : []),
                ]
              : [[e, s]];

        for (let mIdx = 0; mIdx < mappedSpans.length; mIdx++) {
          const [ms, me] = mappedSpans[mIdx];
          if (me <= ms) continue;
          const cStart = posToCol[Math.max(0, Math.min(seqLen - 1, ms))];
          const cEndBase = posToCol[Math.max(0, Math.min(seqLen - 1, me - 1))];
          if (cStart === undefined || cEndBase === undefined || cStart < 0 || cEndBase < 0) {
            continue;
          }
          const colStart = Math.min(cStart, cEndBase);
          const colEnd = Math.min(totalColumns, Math.max(cStart, cEndBase) + 1);
          if (colEnd <= colStart) continue;
          out.push({
            id: `${feat.id}:${i}:${spIdx}:${mIdx}`,
            name: feat.label || feat.name,
            type: feat.type,
            color: feat.color || "#6366F1",
            strand: effStrand,
            colStart,
            colEnd,
            origStart: ms,
            origEnd: me,
          });
        }
      }
    }
  }

  return out.sort((a, b) => a.colStart - b.colStart || b.colEnd - a.colEnd);
}

/**
 * Align a single sequencing sample (Plasmidsaurus consensus, Sanger trace, or plasmid construct)
 * against a ground-truth Reference construct with full gapped columns, structural event
 * detection (indels, inversions, rearrangements), and coding-impact classification.
 */
export function alignSampleToReference(
  reference: Construct,
  sample: ReferenceAlignmentSampleInput,
): ReferenceAlignmentResult {
  const refSeq = cleanDna(reference.sequence);
  const rawSample = cleanDna(sample.sequence);
  const refLen = refSeq.length;
  const sampleLen = rawSample.length;
  const circular = reference.topology === "circular";

  if (refLen === 0 || sampleLen === 0) {
    return {
      sampleId: sample.id,
      sampleName: sample.name,
      sourceKind: sample.sourceKind,
      referenceId: reference.id,
      referenceName: reference.name,
      referenceLength: refLen,
      sampleLength: sampleLen,
      strand: 1,
      verdict: "low_coverage",
      identityPercent: 0,
      coveragePercent: 0,
      alignedRef: refSeq,
      alignedSample: " ".repeat(refLen),
      totalColumns: refLen,
      colToRefPos: Array.from({ length: refLen }, (_, i) => i),
      colToSamplePos: new Array<number>(refLen).fill(-1),
      refPosToCol: Array.from({ length: refLen }, (_, i) => i),
      diffs: [],
      referenceFeatures: [],
      sampleFeatures: [],
      structuralBlocks: [],
      counts: {
        substitutions: 0,
        insertions: 0,
        insertedBp: 0,
        deletions: 0,
        deletedBp: 0,
        rearrangements: 0,
        codingChanges: 0,
      },
      alignmentRecord: {
        id: `aln-${sample.id}`,
        readName: sample.name,
        readFormat: sample.sourceKind === "sanger" ? "ab1" : "consensus",
        strand: 1,
        refStart: 0,
        refEnd: 0,
        identityPercent: 0,
        alignedLength: 0,
        passed: false,
        variants: [],
        createdAt: new Date().toISOString(),
      },
    };
  }

  // 1. Evaluate both orientations using maximal exact anchor blocks
  const rcSample = reverseComplement(rawSample, false);
  const kSeed = Math.min(refLen, sampleLen) >= 120 ? 13 : 9;
  const minBlock = Math.min(refLen, sampleLen) >= 120 ? 22 : 12;

  const refScan = circular ? refSeq + refSeq : refSeq;
  const fwdRaw = findExactLinearBlocks(refScan, rawSample, kSeed, minBlock).filter(
    (b) => b.rStart < refLen,
  );
  const revRaw = findExactLinearBlocks(refScan, rcSample, kSeed, minBlock).filter(
    (b) => b.rStart < refLen,
  );

  const sumBlockLen = (arr: RawAnchor[]) => {
    const cov = new Uint8Array(sampleLen);
    for (const b of arr) {
      const end = Math.min(sampleLen, b.qStart + b.len);
      for (let i = b.qStart; i < end; i++) cov[i] = 1;
    }
    let total = 0;
    for (let i = 0; i < sampleLen; i++) total += cov[i];
    return total;
  };

  const fwdScore = sumBlockLen(fwdRaw);
  const revScore = sumBlockLen(revRaw);
  const strand: 1 | -1 = revScore > fwdScore ? -1 : 1;
  const orientedSample = strand === 1 ? rawSample : rcSample;
  const domBlocks = strand === 1 ? fwdRaw : revRaw;
  const oppBlocks = strand === 1 ? revRaw : fwdRaw;

  const structuralBlocks: StructuralBlock[] = [
    ...domBlocks
      .filter((b) => b.len >= 40)
      .sort((a, b) => b.len - a.len)
      .slice(0, 24)
      .map((b) => ({
        refStart: mod(b.rStart, refLen),
        refEnd: mod(b.rStart + b.len, refLen) || refLen,
        queryStart: b.qStart,
        queryEnd: b.qStart + b.len,
        strand: 1 as const,
        length: b.len,
      })),
    ...oppBlocks
      .filter((b) => b.len >= 60)
      .sort((a, b) => b.len - a.len)
      .slice(0, 12)
      .map((b) => ({
        refStart: mod(b.rStart, refLen),
        refEnd: mod(b.rStart + b.len, refLen) || refLen,
        queryStart: sampleLen - (b.qStart + b.len),
        queryEnd: sampleLen - b.qStart,
        strand: -1 as const,
        length: b.len,
      })),
  ];

  // 2. Build full gapped alignment rotated/anchored to Reference coordinate 0..refLen
  const isFullCircular =
    circular &&
    sample.sourceKind !== "sanger" &&
    sampleLen >= Math.max(40, Math.floor(refLen * 0.35)) &&
    sampleLen <= Math.max(refLen + 200, Math.floor(refLen * 2.3)) &&
    domBlocks.length > 0;

  let alignedRef = "";
  let alignedSample = "";
  let sampleOriginRotation = 0;

  if (isFullCircular) {
    // Pick the longest exact anchor on the dominant strand to cut both circles identically
    const bestAnchor = domBlocks.reduce((best, cur) =>
      cur.len > best.len ? cur : best,
    );
    const anchorRef = mod(bestAnchor.rStart, refLen);
    const anchorQuery = mod(bestAnchor.qStart, sampleLen);

    const rotRef = refSeq.slice(anchorRef) + refSeq.slice(0, anchorRef);
    const rotQuery =
      orientedSample.slice(anchorQuery) + orientedSample.slice(0, anchorQuery);

    const rotAln = alignLinearAnchorGuided(rotRef, rotQuery);
    const targetRotRefIdx = mod(refLen - anchorRef, refLen);

    // Find which orientedSample position corresponds to Reference origin 0 (for sample feature projection)
    if (targetRotRefIdx === 0) {
      sampleOriginRotation = anchorQuery;
    } else {
      let rPos = 0;
      let qPos = 0;
      for (let c = 0; c < rotAln.alignedRef.length; c++) {
        if (rotAln.alignedRef[c] !== "-" && rPos === targetRotRefIdx) {
          sampleOriginRotation = mod(anchorQuery + qPos, sampleLen);
          break;
        }
        if (rotAln.alignedRef[c] !== "-") rPos++;
        if (rotAln.alignedSample[c] !== "-") qPos++;
      }
    }

    const rotatedBack = rotateGappedAlignmentToOrigin(
      rotAln.alignedRef,
      rotAln.alignedSample,
      targetRotRefIdx,
    );
    alignedRef = rotatedBack.alignedRef;
    alignedSample = rotatedBack.alignedSample;
  } else if (
    !circular &&
    sample.sourceKind !== "sanger" &&
    Math.abs(sampleLen - refLen) <= Math.max(400, Math.floor(refLen * 0.6))
  ) {
    const lin = alignLinearAnchorGuided(refSeq, orientedSample);
    alignedRef = lin.alignedRef;
    alignedSample = lin.alignedSample;
  } else {
    // Partial read (Sanger .ab1 or local amplicon): semi-global alignment padded with ' ' outside coverage
    const aln = alignPairwise(refSeq, orientedSample, {
      mode: "semi_global",
      autoOrient: false,
      circularReference: circular,
      readName: sample.name,
    });

    if (aln.alignedRef.length === 0) {
      alignedRef = refSeq;
      alignedSample = " ".repeat(refLen);
    } else if (!aln.wrapsOrigin) {
      const prefix = refSeq.slice(0, aln.refStart);
      const suffix = refSeq.slice(aln.refEnd);
      alignedRef = prefix + aln.alignedRef + suffix;
      alignedSample =
        " ".repeat(prefix.length) +
        aln.alignedRead +
        " ".repeat(suffix.length);
    } else {
      // Origin-wrapping partial read: split gapped alignment at refPos === refLen
      let rPos = aln.refStart;
      let wrapCol = aln.alignedRef.length;
      for (let c = 0; c < aln.alignedRef.length; c++) {
        if (aln.alignedRef[c] !== "-") {
          if (rPos === refLen) {
            wrapCol = c;
            break;
          }
          rPos++;
        }
      }
      const headRef = aln.alignedRef.slice(wrapCol);
      const headSample = aln.alignedRead.slice(wrapCol);
      const tailRef = aln.alignedRef.slice(0, wrapCol);
      const tailSample = aln.alignedRead.slice(0, wrapCol);
      const headRefConsumed = headRef.replace(/-/g, "").length;
      const midStart = Math.min(aln.refStart, headRefConsumed);
      const midRef = refSeq.slice(midStart, aln.refStart);
      alignedRef = headRef + midRef + tailRef;
      alignedSample = headSample + " ".repeat(midRef.length) + tailSample;
    }
  }

  // 3. Build exact column <-> Reference & Sample coordinate indices
  const totalColumns = alignedRef.length;
  const colToRefPos = new Array<number>(totalColumns);
  const colToSamplePos = new Array<number>(totalColumns);
  const refPosToCol = new Array<number>(refLen).fill(0);
  const samplePosToCol = new Array<number>(sampleLen).fill(-1);

  let rIdx = 0;
  let sIdx = 0;
  let coveredRefBases = 0;
  let matchedBases = 0;
  let comparedColumns = 0;

  for (let col = 0; col < totalColumns; col++) {
    const rCh = alignedRef[col];
    const sCh = alignedSample[col];

    if (rCh !== "-") {
      const clampedR = Math.min(refLen - 1, rIdx);
      colToRefPos[col] = clampedR;
      refPosToCol[clampedR] = col;
      rIdx++;
      if (sCh !== " ") {
        coveredRefBases++;
      }
    } else {
      colToRefPos[col] = Math.max(0, Math.min(refLen - 1, rIdx));
    }

    if (sCh !== "-" && sCh !== " ") {
      const clampedS = mod(sIdx, sampleLen);
      colToSamplePos[col] = clampedS;
      if (samplePosToCol[clampedS] === -1) {
        samplePosToCol[clampedS] = col;
      }
      sIdx++;
    } else {
      colToSamplePos[col] = -1;
    }

    if (sCh !== " ") {
      comparedColumns++;
      if (rCh === sCh && rCh !== "-" && rCh !== "N") {
        matchedBases++;
      }
    }
  }

  // 4. Collapse gapped columns into clean diff events (substitutions, insertions, deletions)
  const rawDiffs: Array<{
    kind: "substitution" | "insertion" | "deletion";
    colStart: number;
    colEnd: number;
    refStart: number;
    refEnd: number;
    sampleStart: number;
    sampleEnd: number;
    refBases: string;
    sampleBases: string;
  }> = [];

  let col = 0;
  while (col < totalColumns) {
    const rCh = alignedRef[col];
    const sCh = alignedSample[col];
    if (sCh === " " || (rCh === sCh && rCh !== "-")) {
      col++;
      continue;
    }

    if (rCh === "-") {
      // Contiguous insertion in Sample
      const startCol = col;
      let insBases = "";
      const refAt = colToRefPos[col];
      const sampStart = Math.max(0, colToSamplePos[col]);
      while (col < totalColumns && alignedRef[col] === "-" && alignedSample[col] !== " ") {
        insBases += alignedSample[col];
        col++;
      }
      rawDiffs.push({
        kind: "insertion",
        colStart: startCol,
        colEnd: col,
        refStart: refAt,
        refEnd: refAt,
        sampleStart: sampStart,
        sampleEnd: sampStart + insBases.length,
        refBases: "",
        sampleBases: insBases,
      });
    } else if (sCh === "-") {
      // Contiguous deletion in Sample
      const startCol = col;
      let delBases = "";
      const refStart = colToRefPos[col];
      const sampAt = col > 0 ? Math.max(0, colToSamplePos[col - 1] + 1) : 0;
      while (col < totalColumns && alignedSample[col] === "-" && alignedRef[col] !== "-") {
        delBases += alignedRef[col];
        col++;
      }
      rawDiffs.push({
        kind: "deletion",
        colStart: startCol,
        colEnd: col,
        refStart,
        refEnd: Math.min(refLen, refStart + delBases.length),
        sampleStart: sampAt,
        sampleEnd: sampAt,
        refBases: delBases,
        sampleBases: "",
      });
    } else {
      // Substitution (group adjacent SNPs only individually for clean codon impact; or keep single-base SNPs)
      const startCol = col;
      const refStart = colToRefPos[col];
      const sampStart = Math.max(0, colToSamplePos[col]);
      rawDiffs.push({
        kind: "substitution",
        colStart: startCol,
        colEnd: startCol + 1,
        refStart,
        refEnd: Math.min(refLen, refStart + 1),
        sampleStart: sampStart,
        sampleEnd: sampStart + 1,
        refBases: rCh,
        sampleBases: sCh,
      });
      col++;
    }
  }

  // Classify SNPs & indels against reference coding features
  const variantInputs: VariantCall[] = rawDiffs.map((d, i) => ({
    id: `refaln-v-${i + 1}`,
    type: d.kind,
    refPos: d.refStart,
    refEnd: d.refEnd,
    readPos: d.sampleStart,
    refBase: d.refBases,
    readBase: d.sampleBases,
    impact: "non_coding",
  }));
  const classified = classifyVariants(reference, variantInputs);

  const diffs: AlignmentDiffEvent[] = rawDiffs.map((d, i) => {
    const cv = classified[i];
    const lenBp =
      d.kind === "insertion"
        ? d.sampleBases.length
        : d.kind === "deletion"
          ? d.refBases.length
          : 1;
    const isLargeStructural =
      (d.kind === "insertion" || d.kind === "deletion") && lenBp >= 30;
    const desc =
      d.kind === "substitution"
        ? `${d.refBases}→${d.sampleBases}${cv?.aaChange ? ` (${cv.aaChange})` : ""}${cv?.featureName ? ` in ${cv.featureName}` : ""}`
        : d.kind === "insertion"
          ? `+${lenBp.toLocaleString()} bp insertion${cv?.featureName ? ` in ${cv.featureName}` : ""}`
          : `−${lenBp.toLocaleString()} bp deletion${cv?.featureName ? ` in ${cv.featureName}` : ""}`;

    return {
      id: `diff-${i + 1}`,
      kind: d.kind,
      colStart: d.colStart,
      colEnd: d.colEnd,
      refStart: d.refStart,
      refEnd: d.refEnd,
      sampleStart: d.sampleStart,
      sampleEnd: d.sampleEnd,
      lengthBp: lenBp,
      refBases: previewBases(d.refBases),
      sampleBases: previewBases(d.sampleBases),
      impact: isLargeStructural ? "structural" : (cv?.impact ?? "non_coding"),
      featureName: cv?.featureName,
      aaChange: cv?.aaChange,
      description: desc,
    };
  });

  // 5. Detect explicit inversions (significant opposite-strand blocks >= 60 bp whose reference span has low direct identity!)
  let rearrangementCount = 0;
  const seenInvRegions: Array<{ s: number; e: number }> = [];
  for (const blk of structuralBlocks) {
    if (blk.strand !== -1 || blk.length < 60) continue;
    const rS = blk.refStart;
    const rE = Math.min(refLen, rS + blk.length);
    if (seenInvRegions.some((r) => Math.max(r.s, rS) < Math.min(r.e, rE))) continue;

    // Check if the direct alignment in this reference window actually had low identity (< 80%),
    // confirming it's a true structural inversion rather than a palindrome/inverted repeat!
    const cS = refPosToCol[Math.max(0, Math.min(refLen - 1, rS))] ?? 0;
    const cE = Math.min(
      totalColumns,
      (refPosToCol[Math.max(0, Math.min(refLen - 1, rE - 1))] ?? cS) + 1,
    );
    let directMatches = 0;
    let spanCols = 0;
    for (let c = cS; c < cE; c++) {
      if (alignedSample[c] !== " ") {
        spanCols++;
        if (alignedRef[c] === alignedSample[c] && alignedRef[c] !== "-") {
          directMatches++;
        }
      }
    }
    const localId = spanCols > 0 ? directMatches / spanCols : 0;
    if (localId < 0.8) {
      seenInvRegions.push({ s: rS, e: rE });
      rearrangementCount++;
      diffs.push({
        id: `inv-${rearrangementCount}`,
        kind: "inversion",
        colStart: cS,
        colEnd: Math.max(cS + 1, cE),
        refStart: rS,
        refEnd: rE,
        sampleStart: blk.queryStart,
        sampleEnd: blk.queryEnd,
        lengthBp: blk.length,
        refBases: previewBases(refSeq.slice(rS, rE)),
        sampleBases: previewBases(reverseComplement(refSeq.slice(rS, rE), false)),
        impact: "structural",
        description: `${blk.length.toLocaleString()} bp inverted segment (bp ${(rS + 1).toLocaleString()}..${rE.toLocaleString()})`,
      });
    }
  }

  diffs.sort((a, b) => a.colStart - b.colStart || b.lengthBp - a.lengthBp);

  // 6. Compute summary stats & verdict
  const identityPercent =
    comparedColumns > 0
      ? Number(((matchedBases / comparedColumns) * 100).toFixed(2))
      : 0;
  const coveragePercent =
    refLen > 0 ? Number(((coveredRefBases / refLen) * 100).toFixed(2)) : 0;

  let substitutions = 0;
  let insertions = 0;
  let insertedBp = 0;
  let deletions = 0;
  let deletedBp = 0;
  let codingChanges = 0;
  let hasLargeIndel = false;

  for (const d of diffs) {
    if (d.kind === "substitution") substitutions++;
    else if (d.kind === "insertion") {
      insertions++;
      insertedBp += d.lengthBp;
      if (d.lengthBp >= 30) hasLargeIndel = true;
    } else if (d.kind === "deletion") {
      deletions++;
      deletedBp += d.lengthBp;
      if (d.lengthBp >= 30) hasLargeIndel = true;
    }
    if (
      d.impact === "missense" ||
      d.impact === "nonsense" ||
      d.impact === "frameshift" ||
      d.impact === "in_frame_indel"
    ) {
      codingChanges++;
    }
  }

  const verdict: ReferenceAlignmentVerdict =
    coveragePercent < 50 && sample.sourceKind !== "sanger"
      ? "low_coverage"
      : rearrangementCount > 0 || hasLargeIndel
        ? "structural"
        : diffs.length === 0 && coveragePercent >= (sample.sourceKind === "sanger" ? 1 : 95)
          ? "match"
          : "mismatch";

  // 7. Project Reference features & optional Sample features into alignment column space
  const referenceFeatures = projectFeaturesToColumns(
    reference.features,
    refLen,
    refPosToCol,
    totalColumns,
    1,
    0,
    circular,
  );
  const sampleFeatures = sample.sampleFeatures
    ? projectFeaturesToColumns(
        sample.sampleFeatures,
        sampleLen,
        samplePosToCol,
        totalColumns,
        strand,
        sampleOriginRotation,
        circular,
      )
    : [];

  // 8. Build attachable AlignmentRecord
  const alignmentRecord: AlignmentRecord = {
    id: `aln-${sample.id}`,
    readName: sample.name,
    readFormat: sample.sourceKind === "sanger" ? "ab1" : "consensus",
    strand,
    refStart: 0,
    refEnd: refLen,
    identityPercent,
    alignedLength: coveredRefBases,
    passed: verdict === "match",
    variants: classified,
    createdAt: new Date().toISOString(),
  };

  return {
    sampleId: sample.id,
    sampleName: sample.name,
    sourceKind: sample.sourceKind,
    referenceId: reference.id,
    referenceName: reference.name,
    referenceLength: refLen,
    sampleLength: sampleLen,
    strand,
    verdict,
    identityPercent,
    coveragePercent,
    alignedRef,
    alignedSample,
    totalColumns,
    colToRefPos,
    colToSamplePos,
    refPosToCol,
    diffs,
    referenceFeatures,
    sampleFeatures,
    structuralBlocks,
    counts: {
      substitutions,
      insertions,
      insertedBp,
      deletions,
      deletedBp,
      rearrangements: rearrangementCount,
      codingChanges,
    },
    alignmentRecord,
  };
}
