/**
 * Extracts constituent Vector + Insert fragments from an assembled Construct's
 * cloning history (`gibson_assembly`, `golden_gate`, `restriction_ligation`)
 * so the Cloning Mix calculator can auto-populate fragment names, lengths,
 * assembly method, and NEB-recommended molar ratios in one click.
 */

import type { CloningMixInsertInput, Construct } from "@pstash/bio-core";

export type CloningMixMethod = "gibson" | "golden_gate" | "ligation";

export interface ExtractedAssemblyMix {
  sourceConstructId: string;
  sourceConstructName: string;
  method: CloningMixMethod;
  methodLabel: string;
  vector: {
    name: string;
    lengthBp: number;
  };
  inserts: CloningMixInsertInput[];
  totalParts: number;
}

/**
 * Computes NEBuilder HiFi / Gibson (and Golden Gate / T4 Ligation) recommended
 * insert:vector molar ratio:
 * - Gibson / HiFi:
 *   - Inserts < 200 bp -> 5× molar excess (prevents exonuclease chew-back loss)
 *   - 4+ total fragments (1 vector + 3+ inserts) -> 1× (equimolar)
 *   - 2–3 total fragments (1 vector + 1–2 inserts) -> 2× molar excess
 * - Golden Gate: 2× (1× for 5+ fragments; 5× for < 200 bp)
 * - T4 Ligation: 3× (5× for < 200 bp)
 */
export function computeRecommendedMolarRatio(
  method: CloningMixMethod,
  totalFragments: number,
  insertLengthBp: number,
): number {
  if (insertLengthBp > 0 && insertLengthBp < 200) {
    return 5;
  }
  if (method === "ligation") {
    return 3;
  }
  if (method === "golden_gate") {
    return totalFragments >= 5 ? 1 : 2;
  }
  // Gibson / NEBuilder HiFi
  return totalFragments >= 4 ? 1 : 2;
}

/** Recomputes recommended molar ratios for a list of inserts (with 1 vector). */
export function applyAutoMolarRatios(
  inserts: readonly CloningMixInsertInput[],
  method: CloningMixMethod,
): CloningMixInsertInput[] {
  const totalFragments = 1 + inserts.length;
  return inserts.map((ins) => ({
    ...ins,
    molarRatio: computeRecommendedMolarRatio(method, totalFragments, ins.lengthBp),
  }));
}

const ASSEMBLY_OP_MAP: Record<
  string,
  { method: "gibson" | "golden_gate" | "ligation"; label: string }
> = {
  gibson_assembly: { method: "gibson", label: "Gibson / HiFi" },
  golden_gate: { method: "golden_gate", label: "Golden Gate" },
  restriction_ligation: { method: "ligation", label: "Ligation" },
};

/**
 * Inspects a Construct's `history` (newest first) for an assembly node with
 * >= 2 `sourceSpans` belonging to this construct. Picks the longest fragment
 * as the default Vector backbone (user can swap with 1 click in the UI) and
 * returns all remaining fragments as Inserts with sensible default ratios.
 */
export function extractAssemblyFragmentsForCloningMix(
  construct: Construct | null | undefined,
  defaultInsertConcNgUl = 25,
): ExtractedAssemblyMix | null {
  if (!construct || !Array.isArray(construct.history) || construct.history.length === 0) {
    return null;
  }
  const seqLen = construct.sequence.length;
  if (seqLen <= 0) return null;

  for (let i = construct.history.length - 1; i >= 0; i--) {
    const node = construct.history[i];
    const mapped = ASSEMBLY_OP_MAP[node.operation];
    if (!mapped) continue;

    const spans = node.sourceSpans;
    if (!Array.isArray(spans) || spans.length < 2) continue;

    // Merge a circular fragment that was split across origin 0 by `rotateOrigin`
    // (i.e. first span starts at 0, last span ends at seqLen, same provenance metadata).
    const mergedSpans = spans
      .filter((s) => s.childEnd > s.childStart)
      .map((s) => ({
        parentId: s.parentId,
        name: s.parentName?.trim() || "",
        color: s.color,
        inverted: Boolean(s.inverted),
        childStart: s.childStart,
        childEnd: s.childEnd,
        lengthBp: Math.max(0, Math.round(s.childEnd - s.childStart)),
      }));
    if (mergedSpans.length >= 3) {
      const first = mergedSpans[0];
      const last = mergedSpans[mergedSpans.length - 1];
      if (
        first.childStart === 0 &&
        last.childEnd === seqLen &&
        first.parentId === last.parentId &&
        first.name === last.name &&
        first.color === last.color &&
        first.inverted === last.inverted
      ) {
        first.lengthBp += last.lengthBp;
        mergedSpans.pop();
      }
    }

    const rawParts = mergedSpans
      .map((s, idx) => ({
        name: s.name || `Fragment_${idx + 1}`,
        lengthBp: s.lengthBp,
      }))
      .filter((p) => p.lengthBp > 0);

    if (rawParts.length < 2) continue;

    // Guard against stale ancestor assembly nodes inherited from a parent plasmid:
    // require either an explicit productId match OR total span length within 20% of current construct length.
    const nodeProductId =
      node.parameters && typeof node.parameters.productId === "string"
        ? node.parameters.productId
        : null;
    const sumLen = rawParts.reduce((acc, p) => acc + p.lengthBp, 0);
    const lengthMatches =
      Math.abs(sumLen - seqLen) / Math.max(1, seqLen) <= 0.2;
    if (nodeProductId !== construct.id && !lengthMatches) {
      continue;
    }

    // Longest fragment defaults to Vector (ties keep earliest index, matching backbone-first conventions)
    let vectorIdx = 0;
    for (let k = 1; k < rawParts.length; k++) {
      if (rawParts[k].lengthBp > rawParts[vectorIdx].lengthBp) {
        vectorIdx = k;
      }
    }

    const vector = rawParts[vectorIdx];
    const insertParts = rawParts.filter((_, idx) => idx !== vectorIdx);

    const totalFragments = rawParts.length;
    const inserts: CloningMixInsertInput[] = insertParts.map((part) => ({
      name: part.name,
      lengthBp: part.lengthBp,
      concentrationNgUl: defaultInsertConcNgUl,
      molarRatio: computeRecommendedMolarRatio(
        mapped.method,
        totalFragments,
        part.lengthBp,
      ),
    }));

    return {
      sourceConstructId: construct.id,
      sourceConstructName: construct.name,
      method: mapped.method,
      methodLabel: mapped.label,
      vector,
      inserts,
      totalParts: rawParts.length,
    };
  }

  return null;
}
