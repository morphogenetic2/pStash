import {
  type Construct,
  type PolymeraseId,
  type Primer,
  calculateTm,
  gcContent,
  reverseComplement,
  sliceCircular,
} from "@pstash/bio-core";
import type { BaseSelection } from "../store/workbench-store";

export const MIN_QUICK_PRIMER_BP = 6;
export const MAX_QUICK_PRIMER_BP = 200;

export type BuildSelectionPrimerResult =
  | {
      ok: true;
      primer: Primer;
      bpLen: number;
    }
  | {
      ok: false;
      title: string;
      description: string;
    };

function nextUniquePrimerName(construct: Construct, strand: 1 | -1): string {
  const prefix = strand === 1 ? "F" : "R";
  const existing = new Set(construct.primers.map((p) => p.name));
  let idx = construct.primers.filter((p) => p.strand === strand).length + 1;
  let candidate = `${construct.name}_${prefix}${idx}`;
  while (existing.has(candidate)) {
    idx += 1;
    candidate = `${construct.name}_${prefix}${idx}`;
  }
  return candidate;
}

export function buildPrimerFromSelection(
  construct: Construct,
  selection: BaseSelection,
  strand: 1 | -1,
  polymerase: PolymeraseId,
): BuildSelectionPrimerResult {
  if (construct.moleculeType === "protein") {
    return {
      ok: false,
      title: "Primers require a DNA or RNA sequence",
      description: "Switch to a nucleic acid construct to add primers.",
    };
  }

  const isCircular = construct.topology === "circular";
  const isRna = construct.moleculeType === "RNA";
  const wraps =
    selection.wrapsOrigin ?? (isCircular && selection.start > selection.end);
  const selectedSeq = wraps
    ? sliceCircular(construct.sequence, selection.start, selection.end)
    : selection.start <= selection.end
      ? construct.sequence.slice(selection.start, selection.end)
      : "";

  const bpLen = selectedSeq.length;
  if (bpLen < MIN_QUICK_PRIMER_BP) {
    return {
      ok: false,
      title: `Selection is shorter than ${MIN_QUICK_PRIMER_BP} bp`,
      description: `Select at least ${MIN_QUICK_PRIMER_BP} bp to add a primer.`,
    };
  }
  if (bpLen > MAX_QUICK_PRIMER_BP) {
    return {
      ok: false,
      title: `Selection is longer than ${MAX_QUICK_PRIMER_BP} bp`,
      description:
        "Select a shorter primer region (typically 15–60 bp), or use Design Primers.",
    };
  }

  const primerSeq = (
    strand === 1 ? selectedSeq : reverseComplement(selectedSeq, isRna)
  ).toUpperCase();
  const tmRes = calculateTm(primerSeq, { polymerase });
  const tm = Number.isFinite(tmRes.tm) ? Number(tmRes.tm.toFixed(1)) : undefined;
  const gcPercent = Number(gcContent(primerSeq).toFixed(1));
  const name = nextUniquePrimerName(construct, strand);

  const primer: Primer = {
    id: `primer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    sequence: primerSeq,
    start: selection.start,
    end: selection.end,
    strand,
    tm,
    tmFull: tm,
    gcPercent,
    color: strand === 1 ? "#14B8A6" : "#8B5CF6",
  };

  return { ok: true, primer, bpLen };
}

export function resolvePrimerForRemoval(
  primers: readonly Primer[],
  opts: {
    hitPrimer?: Primer | null;
    selectedPrimerId?: string | null;
    selection?: BaseSelection | null;
  },
): Primer | null {
  if (opts.hitPrimer) {
    const byHit = primers.find((p) => p.id === opts.hitPrimer?.id);
    if (byHit) return byHit;
  }

  if (opts.selectedPrimerId) {
    const bySelected = primers.find((p) => p.id === opts.selectedPrimerId);
    if (
      bySelected &&
      (!opts.selection ||
        (bySelected.start === opts.selection.start &&
          bySelected.end === opts.selection.end))
    ) {
      return bySelected;
    }
  }

  if (opts.selection) {
    const byRange = primers.find(
      (p) => p.start === opts.selection!.start && p.end === opts.selection!.end,
    );
    if (byRange) return byRange;
  }

  return null;
}
