/**
 * Gibson / NEBuilder HiFi / In-Fusion seamless multi-fragment assembly engine.
 *
 * Supports 2-12+ fragment circular or linear assembly, automatic tailed PCR
 * primer design via `designPcrPrimers`, tunable overlap length (15-40 bp) and
 * target overlap Tm (48-60°C), junction hairpin/dimer screening, amplicon
 * verification, feature/primer remapping, and provenance DAG tracking.
 */

import type {
  CloningResult,
  GibsonJunctionOverlapMode,
  GibsonOptions,
  JunctionPreview,
  PrimerOrderEntry,
  PrimerTemplateOffTargetHit,
  PrimerTemplateSpecificity,
} from "../types/cloning";
import type {
  Construct,
  Feature,
  HistorySourceSpan,
  Primer,
} from "../types/construct";
import type { PrimerBindingSite, ThermoParams } from "../types/thermo";
import { gcContent, reverseComplement } from "../sequence/iupac";
import { designPcrPrimers } from "../thermodynamics/primer-design";
import { findPrimerBindingSites } from "../thermodynamics/primer-hybridization";
import { analyzeSecondaryStructure } from "../thermodynamics/secondary-structure";
import { calculateTm } from "../thermodynamics/tm";
import { generateBenchProtocol } from "../export/protocol";
import { createHistoryNode, mergeHistories, pickProvenanceColor } from "./history";
import {
  buildAssembledConstruct,
  buildPrimerOrderEntry,
  extractPart,
  makeUniqueId,
  remapFeaturesFromSpan,
  remapPrimersFromSpan,
} from "./utils";

interface JunctionOverlapSpec {
  leftIdx: number;
  rightIdx: number;
  overlapLength: number;
  leftHalfLen: number;
  rightHalfLen: number;
  leftTail: string; // 5' tail added to rightPart's forward primer
  rightTail: string; // 5' tail added to leftPart's reverse primer (5'->3' on rev strand)
  overlapSeq: string;
  overlapTm: number;
  warnings: string[];
}

function selectOptimalOverlap(
  leftSeq: string,
  rightSeq: string,
  explicitLength: number | undefined,
  targetTm: number,
  thermo: ThermoParams,
  mode: GibsonJunctionOverlapMode = "split",
): Omit<JunctionOverlapSpec, "leftIdx" | "rightIdx"> {
  const maxPossible =
    mode === "right"
      ? Math.min(40, leftSeq.length)
      : mode === "left"
        ? Math.min(40, rightSeq.length)
        : Math.min(40, leftSeq.length + rightSeq.length);
  const minAllowed = Math.min(15, maxPossible);
  const warnings: string[] = [];

  const evaluateLength = (ovLen: number) => {
    const clamped = Math.max(minAllowed, Math.min(maxPossible, ovLen));
    const maxLeft = Math.min(leftSeq.length, clamped);
    const maxRight = Math.min(rightSeq.length, clamped);
    let leftHalfLen: number;
    let rightHalfLen: number;
    if (mode === "right") {
      // 100% of overlap comes from left fragment's 3' end and goes as a 5' tail on right fragment's Forward primer.
      // Left fragment's Reverse primer gets NO overhang tail (flush).
      leftHalfLen = maxLeft;
      rightHalfLen = 0;
    } else if (mode === "left") {
      // 100% of overlap comes from right fragment's 5' end and goes as a 5' tail on left fragment's Reverse primer.
      // Right fragment's Forward primer gets NO overhang tail (flush).
      leftHalfLen = 0;
      rightHalfLen = maxRight;
    } else {
      leftHalfLen = Math.min(maxLeft, Math.floor(clamped / 2));
      rightHalfLen = Math.min(maxRight, clamped - leftHalfLen);
      if (leftHalfLen + rightHalfLen < clamped && leftHalfLen < maxLeft) {
        leftHalfLen = Math.min(maxLeft, clamped - rightHalfLen);
      }
    }

    const leftChunk = leftHalfLen > 0 ? leftSeq.slice(-leftHalfLen) : "";
    const rightChunk = rightHalfLen > 0 ? rightSeq.slice(0, rightHalfLen) : "";
    const overlapSeq = leftChunk + rightChunk;
    const tmRes = calculateTm(overlapSeq, thermo);
    const sec = analyzeSecondaryStructure(overlapSeq, thermo);

    let penalty = Math.abs(tmRes.tm - targetTm) * 3.0;
    if (sec.hairpin.severity === "critical") penalty += 15;
    else if (sec.hairpin.severity === "warning") penalty += 6;
    if (sec.selfDimer.severity === "critical") penalty += 15;
    else if (sec.selfDimer.severity === "warning") penalty += 6;

    return {
      overlapLength: overlapSeq.length,
      leftHalfLen,
      rightHalfLen,
      leftTail: leftChunk,
      rightTail: rightChunk ? reverseComplement(rightChunk, false) : "",
      overlapSeq,
      overlapTm: tmRes.tm,
      sec,
      penalty,
    };
  };

  let chosen: ReturnType<typeof evaluateLength>;

  if (explicitLength !== undefined) {
    const clampedReq = Math.max(15, Math.min(40, Math.round(explicitLength)));
    chosen = evaluateLength(clampedReq);
  } else {
    // Tune overlap length within [15, 40] (preferring 20-30 bp) toward targetOverlapTm
    let best = evaluateLength(Math.min(25, maxPossible));
    for (let len = Math.max(minAllowed, 15); len <= maxPossible; len++) {
      const cand = evaluateLength(len);
      // Slight preference for canonical 20-30 bp Gibson overlap window
      const lenBias = len >= 20 && len <= 30 ? 0 : 1.5;
      if (cand.penalty + lenBias < best.penalty + (best.overlapLength >= 20 && best.overlapLength <= 30 ? 0 : 1.5)) {
        best = cand;
      }
    }
    chosen = best;
  }

  if (chosen.overlapTm < 48) {
    warnings.push(
      `Overlap Tm (${chosen.overlapTm.toFixed(1)}°C) is below 48°C recommended for Gibson/NEBuilder HiFi.`,
    );
  } else if (chosen.overlapTm > 68) {
    warnings.push(
      `Overlap Tm (${chosen.overlapTm.toFixed(1)}°C) is high (>68°C); check for secondary structure.`,
    );
  }
  if (chosen.sec.hairpin.severity === "warning" || chosen.sec.hairpin.severity === "critical") {
    warnings.push(
      `Junction overlap hairpin (${chosen.sec.hairpin.severity}, ΔG = ${chosen.sec.hairpin.deltaG} kcal/mol).`,
    );
  }
  if (chosen.sec.selfDimer.severity === "warning" || chosen.sec.selfDimer.severity === "critical") {
    warnings.push(
      `Junction overlap self-dimer (${chosen.sec.selfDimer.severity}, ΔG = ${chosen.sec.selfDimer.deltaG} kcal/mol).`,
    );
  }

  return {
    overlapLength: chosen.overlapLength,
    leftHalfLen: chosen.leftHalfLen,
    rightHalfLen: chosen.rightHalfLen,
    leftTail: chosen.leftTail,
    rightTail: chosen.rightTail,
    overlapSeq: chosen.overlapSeq,
    overlapTm: chosen.overlapTm,
    warnings,
  };
}

export interface GibsonPrimerCacheEntry {
  fwdSeq: string;
  revSeq: string;
  fwdAnnealLen: number;
  revAnnealLen: number;
  fwdTmVal: number;
  revTmVal: number;
  fwdFullTm: number;
  revFullTm: number;
  pairWarnings: string[];
}

export interface ExtendedGibsonOptions extends GibsonOptions {
  /** Optional primer design memoization cache reused across combinatorial batches. */
  primerCache?: Map<string, GibsonPrimerCacheEntry>;
}

function circularDist(a: number, b: number, len: number): number {
  if (len <= 0) return Math.abs(a - b);
  const d = Math.abs((((a % len) + len) % len) - (((b % len) + len) % len));
  return Math.min(d, len - d);
}

function bindingSiteThreePrimePos(site: PrimerBindingSite, seqLen: number): number {
  if (seqLen <= 0) return 0;
  return site.strand === 1
    ? ((site.end % seqLen) + seqLen) % seqLen
    : ((site.start % seqLen) + seqLen) % seqLen;
}

function computeConvergingAmpliconBp(
  fwdSite: PrimerBindingSite,
  revSite: PrimerBindingSite,
  seqLen: number,
  isCircular: boolean,
): number | null {
  if (fwdSite.strand !== 1 || revSite.strand !== -1 || seqLen <= 0) return null;
  if (isCircular) {
    const dist = ((revSite.end - fwdSite.start) % seqLen + seqLen) % seqLen;
    return dist === 0 ? seqLen : dist;
  }
  const dist = revSite.end - fwdSite.start;
  return dist > 0 ? dist : null;
}

function auditGibsonPairOnParentTemplate(
  parentConstruct: Construct,
  partLabel: string,
  parentStart: number,
  parentEnd: number,
  reversed: boolean,
  fwdPrimer: Primer,
  fwdAnnealLen: number,
  revPrimer: Primer,
  revAnnealLen: number,
  thermo: ThermoParams,
): {
  fwdSpec: PrimerTemplateSpecificity;
  revSpec: PrimerTemplateSpecificity;
  warnings: string[];
} {
  const parentLen = parentConstruct.sequence.length;
  const isCircular = parentConstruct.topology === "circular";
  const scanOpts = {
    min3PrimeMatch: 12,
    allowSingleIsolatedMismatch: true,
    minTmC: 35,
    show5PrimeBindingSites: false,
    polymerase: thermo.polymerase ?? "q5",
  };

  const fwdSites = findPrimerBindingSites(parentConstruct, fwdPrimer.sequence, scanOpts);
  const revSites = findPrimerBindingSites(parentConstruct, revPrimer.sequence, scanOpts);

  const intendedFwdStrand: 1 | -1 = reversed ? -1 : 1;
  const intendedRevStrand: 1 | -1 = reversed ? 1 : -1;

  // Intended 3' anchor coordinate on the parent construct
  const intendedFwd3Prime = !reversed
    ? ((parentStart + fwdAnnealLen) % parentLen + parentLen) % parentLen
    : ((parentEnd - fwdAnnealLen) % parentLen + parentLen) % parentLen;
  const intendedRev3Prime = !reversed
    ? ((parentEnd - revAnnealLen) % parentLen + parentLen) % parentLen
    : ((parentStart + revAnnealLen) % parentLen + parentLen) % parentLen;

  const isIntendedSite = (
    site: PrimerBindingSite,
    intendedStrand: 1 | -1,
    intended3Prime: number,
  ): boolean => {
    if (site.strand !== intendedStrand) return false;
    const site3 = bindingSiteThreePrimePos(site, parentLen);
    return circularDist(site3, intended3Prime, parentLen) <= 2;
  };

  const toHit = (site: PrimerBindingSite): PrimerTemplateOffTargetHit => ({
    start: site.start,
    end: site.end,
    strand: site.strand,
    matchLength: site.annealingSequence.length,
    mismatches: site.mismatches,
    annealingTm: Number(site.annealingTm.toFixed(1)),
  });

  const fwdOffSites = fwdSites.filter(
    (s) => !isIntendedSite(s, intendedFwdStrand, intendedFwd3Prime),
  );
  const revOffSites = revSites.filter(
    (s) => !isIntendedSite(s, intendedRevStrand, intendedRev3Prime),
  );

  // Detect any spurious PCR amplicons (50..15,000 bp) involving an off-target binding site
  const collectSpuriousSizes = (
    offSites: PrimerBindingSite[],
    partnerAllSites: PrimerBindingSite[],
    ownAllSites: PrimerBindingSite[],
  ): number[] => {
    if (offSites.length === 0) return [];
    const sizes = new Set<number>();
    const allPartners = [...partnerAllSites, ...ownAllSites];
    for (const off of offSites) {
      for (const other of allPartners) {
        if (other === off) continue;
        const size =
          off.strand === 1 && other.strand === -1
            ? computeConvergingAmpliconBp(off, other, parentLen, isCircular)
            : other.strand === 1 && off.strand === -1
              ? computeConvergingAmpliconBp(other, off, parentLen, isCircular)
              : null;
        if (size !== null && size >= 50 && size <= 15_000) {
          sizes.add(size);
        }
      }
    }
    return Array.from(sizes).sort((a, b) => a - b).slice(0, 4);
  };

  const fwdSpurious = collectSpuriousSizes(fwdOffSites, revSites, fwdSites);
  const revSpurious = collectSpuriousSizes(revOffSites, fwdSites, revSites);

  const fwdSpec: PrimerTemplateSpecificity = {
    primerName: fwdPrimer.name,
    partLabel,
    templateName: parentConstruct.name,
    templateConstructId: parentConstruct.id,
    totalBindingSites: Math.max(1, 1 + fwdOffSites.length),
    intendedStart: !reversed ? parentStart : ((parentEnd - fwdAnnealLen) % parentLen + parentLen) % parentLen,
    intendedStrand: intendedFwdStrand,
    offTargetSites: fwdOffSites.map(toHit),
    spuriousAmpliconSizesBp: fwdSpurious,
  };

  const revSpec: PrimerTemplateSpecificity = {
    primerName: revPrimer.name,
    partLabel,
    templateName: parentConstruct.name,
    templateConstructId: parentConstruct.id,
    totalBindingSites: Math.max(1, 1 + revOffSites.length),
    intendedStart: !reversed ? ((parentEnd - revAnnealLen) % parentLen + parentLen) % parentLen : parentStart,
    intendedStrand: intendedRevStrand,
    offTargetSites: revOffSites.map(toHit),
    spuriousAmpliconSizesBp: revSpurious,
  };

  const auditWarnings: string[] = [];
  for (const spec of [fwdSpec, revSpec]) {
    if (spec.offTargetSites.length > 0) {
      const top = spec.offTargetSites[0];
      const spuriousNote =
        spec.spuriousAmpliconSizesBp.length > 0
          ? `; risk of ~${spec.spuriousAmpliconSizesBp[0].toLocaleString()} bp spurious PCR product`
          : "";
      auditWarnings.push(
        `[${partLabel}] ${spec.primerName} has ${spec.offTargetSites.length} off-target binding site(s) on template "${parentConstruct.name}" (e.g. ${top.start + 1} bp ${top.strand === 1 ? "+" : "−"}, ${top.matchLength} bp match, Tm ${top.annealingTm.toFixed(1)}°C${spuriousNote}).`,
      );
    }
  }

  return { fwdSpec, revSpec, warnings: auditWarnings };
}

function sliceAssembledSpan(seq: string, start: number, end: number): string {
  if (start <= end) return seq.slice(start, end);
  return seq.slice(start) + seq.slice(0, end);
}

/**
 * Projects a pre-assembly Gibson primer (whose 5' overlap tail is unbound on its parent
 * PCR template) onto the finished assembled product, where the 5' tail is covalently
 * joined and fully base-paired across the junction.
 */
function projectGibsonPrimerOntoProduct(
  primer: Primer,
  assembledSeq: string,
  outputTopology: "circular" | "linear",
): Primer {
  const tailLen = primer.tailLength ?? 0;
  const totalLen = assembledSeq.length;
  if (tailLen <= 0 || totalLen === 0 || primer.sequence.length > totalLen) {
    return primer;
  }

  let prodStart = primer.start;
  let prodEnd = primer.end;

  if (primer.strand === 1) {
    const rawStart = primer.start - tailLen;
    if (rawStart < 0) {
      if (outputTopology !== "circular") return primer;
      prodStart = ((rawStart % totalLen) + totalLen) % totalLen;
    } else {
      prodStart = rawStart;
    }
  } else {
    const rawEnd = primer.end + tailLen;
    if (rawEnd > totalLen) {
      if (outputTopology !== "circular") return primer;
      prodEnd = rawEnd % totalLen;
    } else {
      prodEnd = rawEnd;
    }
  }

  const targetSlice = sliceAssembledSpan(assembledSeq, prodStart, prodEnd).toUpperCase();
  const expectedTopStrand =
    primer.strand === 1
      ? primer.sequence.toUpperCase()
      : reverseComplement(primer.sequence, false).toUpperCase();

  if (targetSlice !== expectedTopStrand) {
    return primer;
  }

  const templateTmNote =
    primer.tm !== undefined ? `; template annealing Tm ${primer.tm.toFixed(1)}°C` : "";
  const updatedNotes = primer.notes
    ? primer.notes.replace(/\)$/, `${templateTmNote})`)
    : `Gibson primer (${tailLen} bp 5' overlap tail${templateTmNote})`;

  return {
    ...primer,
    start: prodStart,
    end: prodEnd,
    tailLength: 0,
    tm: primer.tmFull ?? primer.tm,
    notes: updatedNotes,
  };
}

/**
 * Simulate Gibson / NEBuilder HiFi seamless multi-fragment assembly (2-12+ fragments)
 * and auto-design tailed PCR primers with overlap Tm and secondary-structure QC.
 */
export function cloneGibsonAssembly(options: ExtendedGibsonOptions): CloningResult {
  const { parts, overlapLength, outputTopology = "circular" } = options;

  if (parts.length < 2) {
    throw new Error("Gibson assembly requires at least 2 DNA fragments.");
  }

  const thermo: ThermoParams = {
    polymerase: "q5",
    ...options.thermo,
  };
  const targetOverlapTm = Math.max(48, Math.min(68, options.targetOverlapTm ?? 52));
  const warnings: string[] = [];

  // 1. Extract ordered part sequences
  const extractedParts = parts.map((p, idx) => extractPart(p, `Part_${idx + 1}`));
  for (const ep of extractedParts) {
    if (ep.sequence.length === 0) {
      throw new Error(`Part "${ep.label}" has an empty DNA sequence.`);
    }
  }

  // 2. Compute seamless overlaps at every junction
  const numParts = extractedParts.length;
  const junctionCount = outputTopology === "circular" ? numParts : numParts - 1;
  const overlapSpecs: JunctionOverlapSpec[] = [];

  for (let j = 0; j < junctionCount; j++) {
    const leftIdx = j;
    const rightIdx = (j + 1) % numParts;
    const mode: GibsonJunctionOverlapMode = options.junctionOverlapModes?.[j] ?? "split";
    const spec = selectOptimalOverlap(
      extractedParts[leftIdx].sequence,
      extractedParts[rightIdx].sequence,
      overlapLength,
      targetOverlapTm,
      thermo,
      mode,
    );
    overlapSpecs.push({
      leftIdx,
      rightIdx,
      ...spec,
    });
  }

  // Map forward & reverse 5' tails onto each part
  const fwdTails: string[] = Array<string>(numParts).fill("");
  const revTails: string[] = Array<string>(numParts).fill("");

  for (const ov of overlapSpecs) {
    fwdTails[ov.rightIdx] = ov.leftTail;
    revTails[ov.leftIdx] = ov.rightTail;
  }

  // 3. Design tailed PCR primers for every part & simulate seamless assembly verification
  const assembledPartsOffsets: number[] = [];
  let assembledSeq = "";
  const remappedFeatures: Feature[] = [];
  const remappedPrimers: Primer[] = [];
  const sourceSpans: HistorySourceSpan[] = [];
  const designedPrimers: Primer[] = [];
  const primerOrders: PrimerOrderEntry[] = [];
  const primerSpecificity: PrimerTemplateSpecificity[] = [];
  const ampliconSequences: string[] = [];

  for (let i = 0; i < numParts; i++) {
    const ep = extractedParts[i];
    const offset = assembledSeq.length;
    assembledPartsOffsets.push(offset);
    assembledSeq += ep.sequence;

    const partFeatures = remapFeaturesFromSpan(
      ep.part.construct,
      ep.parentStart,
      ep.parentEnd,
      ep.sequence.length,
      ep.wrapsOrigin,
      ep.reversed,
      offset,
      `p${i + 1}`,
    );

    // When a full circular construct is linearized at coordinate 0 and assembled with other
    // fragments, any feature that wrapped across origin 0 in that parent is physically split
    // by the inserted fragments at coordinate 0 (not spliced across them as an intron).
    const isLinearizedFullCircular =
      numParts > 1 &&
      ep.part.construct.topology === "circular" &&
      !ep.wrapsOrigin &&
      ep.parentStart === 0 &&
      ep.parentEnd === ep.part.construct.sequence.length;

    if (isLinearizedFullCircular) {
      const parentOriginWrapIds = new Set<string>();
      for (const origFeat of ep.part.construct.features) {
        const hasWrapSeg = origFeat.segments.some((s) => s.start > s.end);
        const touchesBothEnds =
          origFeat.segments.length >= 2 &&
          origFeat.segments.some((s) => s.end === ep.part.construct.sequence.length) &&
          origFeat.segments.some((s) => s.start === 0);
        if (hasWrapSeg || touchesBothEnds) {
          parentOriginWrapIds.add(`${origFeat.id}-p${i + 1}`);
        }
      }
      for (const feat of partFeatures) {
        if (parentOriginWrapIds.has(feat.id) && feat.segments.length >= 2) {
          const partEnd = offset + ep.sequence.length;
          const tailSegs = feat.segments.filter((s) => s.end === partEnd || s.start >= offset + Math.floor(ep.sequence.length / 2));
          const headSegs = feat.segments.filter((s) => !tailSegs.includes(s));
          if (tailSegs.length > 0 && headSegs.length > 0) {
            remappedFeatures.push(
              {
                ...feat,
                id: `${feat.id}-frag1`,
                name: `${feat.name} (fragment 1)`,
                segments: tailSegs,
              },
              {
                ...feat,
                id: `${feat.id}-frag2`,
                name: `${feat.name} (fragment 2)`,
                segments: headSegs,
              },
            );
            warnings.push(
              `Origin-wrapping feature "${feat.name}" on "${ep.label}" was split across the assembly junction at coordinate 0.`,
            );
            continue;
          }
        }
        remappedFeatures.push(feat);
      }
    } else {
      remappedFeatures.push(...partFeatures);
    }
    remappedPrimers.push(
      ...remapPrimersFromSpan(
        ep.part.construct,
        ep.parentStart,
        ep.parentEnd,
        ep.sequence.length,
        ep.wrapsOrigin,
        ep.reversed,
        offset,
        `p${i + 1}`,
        undefined,
        numParts === 1,
      ),
    );
    sourceSpans.push({
      parentId: ep.part.construct.id,
      parentName: ep.label,
      parentStart: ep.parentStart,
      parentEnd: ep.parentEnd,
      childStart: offset,
      childEnd: offset + ep.sequence.length,
      inverted: ep.reversed,
      color: ep.part.color ?? pickProvenanceColor(i),
    });

    const fwdTail = fwdTails[i];
    const revTail = revTails[i];
    const minAnneal = Math.min(18, ep.sequence.length);
    const maxAnneal = Math.min(30, ep.sequence.length);

    let fwdSeq: string;
    let revSeq: string;
    let fwdAnnealLen: number;
    let revAnnealLen: number;
    let fwdTmVal: number;
    let revTmVal: number;
    let fwdFullTm: number;
    let revFullTm: number;
    let pairWarnings: string[] = [];

    const parentSeq = ep.part.construct.sequence.toUpperCase();
    const useFullParentTemplate =
      !ep.reversed &&
      !ep.wrapsOrigin &&
      ep.parentStart >= 0 &&
      ep.parentEnd > ep.parentStart &&
      ep.parentEnd <= parentSeq.length &&
      parentSeq.length > ep.sequence.length;

    const cacheKey = options.primerCache
      ? `${useFullParentTemplate ? ep.part.construct.id : ""}|${ep.sequence}|${fwdTail}|${revTail}|${thermo.polymerase ?? "q5"}`
      : undefined;
    const cached = cacheKey ? options.primerCache?.get(cacheKey) : undefined;

    if (cached) {
      fwdSeq = cached.fwdSeq;
      revSeq = cached.revSeq;
      fwdAnnealLen = cached.fwdAnnealLen;
      revAnnealLen = cached.revAnnealLen;
      fwdTmVal = cached.fwdTmVal;
      revTmVal = cached.revTmVal;
      fwdFullTm = cached.fwdFullTm;
      revFullTm = cached.revFullTm;
      pairWarnings = cached.pairWarnings;
    } else if (ep.sequence.length >= 18) {
      // Pass the full parent template whenever possible so `designPcrPrimers` actively
      // penalizes off-target binding sites anywhere on the parent plasmid, not just inside the slice!
      const pairs = useFullParentTemplate
        ? designPcrPrimers(parentSeq, ep.parentStart, ep.parentEnd, {
            topology: ep.part.construct.topology,
            namePrefix: ep.label,
            forwardTail: fwdTail,
            reverseTail: revTail,
            minLength: minAnneal,
            maxLength: maxAnneal,
            thermo,
            maxPairs: 1,
          })
        : designPcrPrimers(ep.sequence, 0, ep.sequence.length, {
            topology: "linear",
            namePrefix: ep.label,
            forwardTail: fwdTail,
            reverseTail: revTail,
            minLength: minAnneal,
            maxLength: maxAnneal,
            thermo,
            maxPairs: 1,
          });

      if (pairs.length > 0) {
        const best = pairs[0];
        fwdSeq = best.forward.sequence;
        revSeq = best.reverse.sequence;
        fwdAnnealLen = best.forward.annealingSequence.length;
        revAnnealLen = best.reverse.annealingSequence.length;
        fwdTmVal = best.forward.annealingTm.tm;
        revTmVal = best.reverse.annealingTm.tm;
        fwdFullTm = best.forward.fullTm.tm;
        revFullTm = best.reverse.fullTm.tm;
        pairWarnings = best.warnings;
      } else {
        const bindLen = Math.min(22, ep.sequence.length);
        const fBind = ep.sequence.slice(0, bindLen);
        const rBind = reverseComplement(ep.sequence.slice(-bindLen), false);
        fwdSeq = fwdTail + fBind;
        revSeq = revTail + rBind;
        fwdAnnealLen = fBind.length;
        revAnnealLen = rBind.length;
        fwdTmVal = calculateTm(fBind, thermo).tm;
        revTmVal = calculateTm(rBind, thermo).tm;
        fwdFullTm = calculateTm(fwdSeq, thermo).tm;
        revFullTm = calculateTm(revSeq, thermo).tm;
      }
      if (cacheKey) {
        options.primerCache?.set(cacheKey, {
          fwdSeq,
          revSeq,
          fwdAnnealLen,
          revAnnealLen,
          fwdTmVal,
          revTmVal,
          fwdFullTm,
          revFullTm,
          pairWarnings,
        });
      }
    } else {
      // Very short fragment (e.g. linker)
      const fBind = ep.sequence;
      const rBind = reverseComplement(ep.sequence, false);
      fwdSeq = fwdTail + fBind;
      revSeq = revTail + rBind;
      fwdAnnealLen = fBind.length;
      revAnnealLen = rBind.length;
      fwdTmVal = calculateTm(fBind, thermo).tm;
      revTmVal = calculateTm(rBind, thermo).tm;
      fwdFullTm = calculateTm(fwdSeq, thermo).tm;
      revFullTm = calculateTm(revSeq, thermo).tm;
      warnings.push(
        `Part "${ep.label}" is shorter than 18 bp (${ep.sequence.length} bp); consider encoding as primer overhang or annealed duplex.`,
      );
    }

    ampliconSequences.push(fwdTail + ep.sequence + reverseComplement(revTail, false));

    const fwdName = `${ep.label}_Gib_F`;
    const revName = `${ep.label}_Gib_R`;

    const fwdPrimer: Primer = {
      id: makeUniqueId("primer-gib-f"),
      name: fwdName,
      sequence: fwdSeq,
      start: offset,
      end: offset + fwdAnnealLen,
      strand: 1,
      tailLength: fwdTail.length,
      tm: Number(fwdTmVal.toFixed(1)),
      tmFull: Number(fwdFullTm.toFixed(1)),
      gcPercent: Number(gcContent(fwdSeq).toFixed(1)),
      color: "#14B8A6",
      notes: `Gibson forward primer for ${ep.label} (${fwdTail.length} bp 5' overlap tail)`,
    };

    const revPrimer: Primer = {
      id: makeUniqueId("primer-gib-r"),
      name: revName,
      sequence: revSeq,
      start: offset + ep.sequence.length - revAnnealLen,
      end: offset + ep.sequence.length,
      strand: -1,
      tailLength: revTail.length,
      tm: Number(revTmVal.toFixed(1)),
      tmFull: Number(revFullTm.toFixed(1)),
      gcPercent: Number(gcContent(revSeq).toFixed(1)),
      color: "#14B8A6",
      notes: `Gibson reverse primer for ${ep.label} (${revTail.length} bp 5' overlap tail)`,
    };

    designedPrimers.push(fwdPrimer, revPrimer);
    primerOrders.push(
      buildPrimerOrderEntry(fwdPrimer, thermo),
      buildPrimerOrderEntry(revPrimer, thermo),
    );

    // Full-template thermodynamic specificity scan against the original parent plasmid
    const specAudit = auditGibsonPairOnParentTemplate(
      ep.part.construct,
      ep.label,
      ep.parentStart,
      ep.parentEnd,
      ep.reversed,
      fwdPrimer,
      fwdAnnealLen,
      revPrimer,
      revAnnealLen,
      thermo,
    );
    primerSpecificity.push(specAudit.fwdSpec, specAudit.revSpec);
    const hasDetailedOffTarget =
      specAudit.fwdSpec.offTargetSites.length > 0 ||
      specAudit.revSpec.offTargetSites.length > 0;
    for (const w of pairWarnings) {
      if (w.includes("critical") || w.includes("hetero-dimer")) {
        warnings.push(`[${ep.label}] ${w}`);
      } else if (w.includes("off-target") && !hasDetailedOffTarget) {
        warnings.push(`[${ep.label}] ${w}`);
      }
    }
    for (const w of specAudit.warnings) {
      warnings.push(w);
    }
  }

  // 4. Verify seamless amplicon overlap recombination matches assembledSeq exactly
  const junctions: JunctionPreview[] = [];
  for (let j = 0; j < overlapSpecs.length; j++) {
    const ov = overlapSpecs[j];
    const leftAmp = ampliconSequences[ov.leftIdx];
    const rightAmp = ampliconSequences[ov.rightIdx];
    const verifiedOverlap =
      leftAmp.endsWith(ov.overlapSeq) && rightAmp.startsWith(ov.overlapSeq);

    const jWarnings = [...ov.warnings];
    if (!verifiedOverlap) {
      jWarnings.push(
        `Overlap verification failed at junction ${j + 1} (${extractedParts[ov.leftIdx].label} -> ${extractedParts[ov.rightIdx].label}).`,
      );
    }
    for (const w of jWarnings) warnings.push(w);

    const junctionPos =
      ov.rightIdx === 0 && outputTopology === "circular"
        ? 0
        : assembledPartsOffsets[ov.rightIdx];

    junctions.push({
      index: j,
      leftPartName: extractedParts[ov.leftIdx].label,
      rightPartName: extractedParts[ov.rightIdx].label,
      position: junctionPos,
      junctionSequence: ov.overlapSeq,
      metricValue: Number(ov.overlapTm.toFixed(1)),
      metricLabel: `Overlap Tm (${ov.overlapLength} bp)`,
      warnings: jWarnings,
    });
  }

  // Screen for cross-junction homology / repeated overlaps that risk mis-assembly or part deletion
  for (let i = 0; i < overlapSpecs.length; i++) {
    const seqI = overlapSpecs[i].overlapSeq.toUpperCase();
    const rcSeqI = reverseComplement(seqI, false);
    for (let j = i + 1; j < overlapSpecs.length; j++) {
      const seqJ = overlapSpecs[j].overlapSeq.toUpperCase();
      const minLen = Math.min(seqI.length, seqJ.length);
      if (minLen < 10) continue;

      let repeatFound = seqI === seqJ || rcSeqI === seqJ;
      if (!repeatFound) {
        const probeLen = Math.min(12, Math.max(10, Math.ceil(minLen * 0.75)));
        for (let k = 0; k <= seqI.length - probeLen; k++) {
          const sub = seqI.slice(k, k + probeLen);
          if (seqJ.includes(sub) || seqJ.includes(reverseComplement(sub, false))) {
            repeatFound = true;
            break;
          }
        }
      }

      if (repeatFound) {
        const msg = `Cross-junction repeat/homology between junction ${i + 1} (${extractedParts[overlapSpecs[i].leftIdx].label} -> ${extractedParts[overlapSpecs[i].rightIdx].label}) and junction ${j + 1} (${extractedParts[overlapSpecs[j].leftIdx].label} -> ${extractedParts[overlapSpecs[j].rightIdx].label}); risk of mis-assembly or part deletion.`;
        warnings.push(msg);
        junctions[i].warnings.push(msg);
        junctions[j].warnings.push(msg);
      }
    }
  }

  const productId = makeUniqueId("construct-gib");
  const productName =
    options.productName ?? extractedParts.map((ep) => ep.label).join("-");
  const parentConstructs = parts.map((p) => p.construct);

  const historyNode = createHistoryNode({
    operation: "gibson_assembly",
    summary: `Gibson/HiFi assembled ${numParts} fragments (${extractedParts.map((e) => e.label).join(" + ")}) into ${outputTopology} construct (${assembledSeq.length} bp)`,
    parents: parentConstructs,
    primersUsed: designedPrimers.map((p) => p.name),
    sourceSpans,
    parameters: {
      productId,
      outputTopology,
      partCount: numParts,
      targetOverlapTm,
      overlaps: overlapSpecs.map((o) => ({
        sequence: o.overlapSeq,
        length: o.overlapLength,
        tm: o.overlapTm,
      })),
    },
  });

  const mergedHistory = mergeHistories(parentConstructs, historyNode);

  const productPrimers = designedPrimers.map((p) =>
    projectGibsonPrimerOntoProduct(p, assembledSeq, outputTopology),
  );

  const product = buildAssembledConstruct({
    id: productId,
    name: productName,
    description: `Gibson/NEBuilder HiFi ${outputTopology} assembly of ${numParts} fragments (${assembledSeq.length} bp).`,
    topology: outputTopology,
    sequence: assembledSeq,
    features: remappedFeatures,
    primers: [...remappedPrimers, ...productPrimers],
    history: mergedHistory,
    tags: ["gibson-assembly", outputTopology],
    methylation: parts[0].construct.metadata.methylation,
  });

  const protocolMarkdown = generateBenchProtocol({
    kind: "gibson",
    productName,
    polymerase: thermo.polymerase,
    parts: extractedParts.map((e) => ({ name: e.label, lengthBp: e.sequence.length })),
    primers: designedPrimers.map((p) => ({ name: p.name, sequence: p.sequence, tm: p.tm })),
    notes: warnings,
  });

  return {
    construct: product,
    primers: designedPrimers,
    primerOrders,
    junctions,
    warnings,
    protocolMarkdown,
    primerSpecificity,
  };
}
