import {
  reverseComplement,
  type Construct,
  type Primer,
  type PrimerTemplateSpecificity,
} from "@pstash/bio-core";

/**
 * Attaching assembly primers back onto the parent templates they amplify.
 *
 * A Gibson/HiFi run designs tailed primers in the coordinates of the assembled
 * product, while the wet-lab PCR happens on the parent plasmid. The specificity
 * audit already knows where each primer anneals on its parent template, so the
 * same oligo can be filed on that template for documentation.
 *
 * Primers are attached even when the audit found off-target sites: the
 * mispriming report stays the place where that is judged, and the note records
 * the count so it is visible on the template.
 */

/** One template construct and the primers to be filed on it. */
export interface TemplateAttachmentPlan {
  constructId: string;
  templateName: string;
  /** The template with the new primers appended. */
  updated: Construct;
  added: Primer[];
  /** Primers already filed on this template (same oligo, same binding site). */
  skipped: number;
}

export interface AttachmentPlanResult {
  plans: TemplateAttachmentPlan[];
  attachedCount: number;
  skippedCount: number;
  /** Fragment labels whose primers could not be filed, with the reason. */
  unresolved: UnresolvedFragment[];
}

export interface UnresolvedFragment {
  /** The assembly fragment, e.g. "SpCas9". */
  partLabel: string;
  reason:
    /** A pasted sequence, or a plasmid no longer in the workspace. */
    | "no-template"
    /** The template is known, but the primer does not match it exactly. */
    | "no-binding-site";
}

export interface AttachmentPlanOptions {
  /** Appended to each attached primer's note, e.g. the assembly product name. */
  sourceLabel?: string;
  /**
   * The workspace construct each fragment came from, by fragment label. The
   * wizard knows this from the fragment rows, so it stays right even when the
   * assembly engine amplified a derived copy of the plasmid (a spliced
   * multi-exon feature, say) rather than the plasmid itself.
   */
  templateIdByPartLabel?: Readonly<Record<string, string>>;
}

/** Every exact occurrence of `probe` on the template, origin-wrapping included. */
function findExactSites(template: Construct, probe: string): number[] {
  const seq = template.sequence.toUpperCase();
  if (probe.length === 0 || probe.length > seq.length) return [];
  const haystack =
    template.topology === "circular" ? seq + seq.slice(0, probe.length - 1) : seq;
  const hits: number[] = [];
  let at = haystack.indexOf(probe);
  while (at !== -1 && hits.length < 8) {
    hits.push(at % seq.length);
    at = haystack.indexOf(probe, at + 1);
  }
  return hits;
}

/**
 * Where this primer anneals on a template the assembly engine did not measure
 * against. Used when the fragment was amplified from a derived copy, so the
 * audit's coordinates do not apply to the plasmid in the workspace.
 */
function locateBindingSite(
  template: Construct,
  primer: Primer,
  preferredStrand: 1 | -1,
): { start: number; strand: 1 | -1 } | null {
  const anneal = primer.sequence.slice(Math.max(0, primer.tailLength ?? 0)).toUpperCase();
  if (anneal.length < 10) return null;
  const candidates: Array<{ start: number; strand: 1 | -1 }> = [
    ...findExactSites(template, anneal).map((start) => ({ start, strand: 1 as const })),
    ...findExactSites(template, reverseComplement(anneal)).map((start) => ({
      start,
      strand: -1 as const,
    })),
  ];
  if (candidates.length === 0) return null;
  return candidates.find((c) => c.strand === preferredStrand) ?? candidates[0];
}

/** Annealing length on the template: the oligo minus its non-annealing tails. */
function annealLength(primer: Primer): number {
  const tail5 = Math.max(0, primer.tailLength ?? 0);
  const tail3 = Math.max(0, primer.threePrimeTailLength ?? 0);
  return Math.max(1, primer.sequence.length - tail5 - tail3);
}

function bindingEnd(start: number, length: number, construct: Construct): number {
  const seqLen = construct.sequence.length;
  if (seqLen <= 0) return start;
  if (construct.topology === "circular") {
    const end = start + length;
    // Only a site that runs past the origin wraps, and that is stored as
    // end < start, as the renderer expects. A site ending exactly at the origin
    // stays `seqLen`, so it reads as "...6052" instead of "...0".
    return end <= seqLen ? end : end % seqLen;
  }
  return Math.min(seqLen, start + length);
}

function buildNote(
  primer: Primer,
  spec: PrimerTemplateSpecificity,
  sourceLabel: string | undefined,
  measuredHere: boolean,
): string {
  const parts: string[] = [];
  if (primer.notes) parts.push(primer.notes);
  parts.push(sourceLabel ? `Attached from ${sourceLabel}` : "Attached from assembly");
  // The off-target audit only speaks for the template it ran against.
  const offTargets = measuredHere ? spec.offTargetSites.length : 0;
  if (offTargets > 0) {
    parts.push(
      `⚠ ${offTargets} off-target site${offTargets === 1 ? "" : "s"} on this template`,
    );
  }
  return parts.join(" · ");
}

/** True when this oligo is already filed at this binding site on the template. */
function isAlreadyAttached(existing: Primer[], candidate: Primer): boolean {
  const seq = candidate.sequence.toUpperCase();
  return existing.some(
    (p) =>
      p.sequence.toUpperCase() === seq &&
      p.strand === candidate.strand &&
      p.start === candidate.start,
  );
}

/**
 * Works out which designed primers belong on which parent template, without
 * touching the store. Returns an updated copy of every affected template.
 */
export function planPrimerTemplateAttachments(
  constructs: Construct[],
  primers: Primer[],
  specificity: PrimerTemplateSpecificity[] | undefined,
  options: AttachmentPlanOptions = {},
): AttachmentPlanResult {
  const empty: AttachmentPlanResult = {
    plans: [],
    attachedCount: 0,
    skippedCount: 0,
    unresolved: [],
  };
  if (!specificity || specificity.length === 0 || primers.length === 0) return empty;

  const primersByName = new Map(primers.map((p) => [p.name, p]));
  const constructsById = new Map(constructs.map((c) => [c.id, c]));
  const plans = new Map<string, TemplateAttachmentPlan>();
  const unresolved: UnresolvedFragment[] = [];
  let attachedCount = 0;
  let skippedCount = 0;

  const noteUnresolved = (partLabel: string, reason: UnresolvedFragment["reason"]) => {
    if (!unresolved.some((u) => u.partLabel === partLabel && u.reason === reason)) {
      unresolved.push({ partLabel, reason });
    }
  };

  for (const spec of specificity) {
    const primer = primersByName.get(spec.primerName);
    if (!primer) continue;

    // The fragment row is the authority on which plasmid this amplicon came
    // from; the audit's own template is the fallback.
    const fragmentTemplateId = options.templateIdByPartLabel?.[spec.partLabel];
    const template =
      (fragmentTemplateId ? constructsById.get(fragmentTemplateId) : undefined) ??
      constructsById.get(spec.templateConstructId);
    if (!template) {
      // A pasted fragment has no plasmid in the workspace to file against.
      noteUnresolved(spec.partLabel, "no-template");
      continue;
    }

    // The audit measured against this very template, so its coordinates hold.
    // Otherwise the fragment was amplified from a derived copy: find the site.
    const measuredHere = template.id === spec.templateConstructId;
    const site = measuredHere
      ? { start: spec.intendedStart, strand: spec.intendedStrand }
      : locateBindingSite(template, primer, spec.intendedStrand);
    if (!site) {
      noteUnresolved(spec.partLabel, "no-binding-site");
      continue;
    }

    let plan = plans.get(template.id);
    if (!plan) {
      plan = {
        constructId: template.id,
        templateName: template.name,
        updated: { ...template, primers: [...template.primers] },
        added: [],
        skipped: 0,
      };
      plans.set(template.id, plan);
    }

    const start = Math.max(0, Math.min(site.start, template.sequence.length));
    const candidate: Primer = {
      ...primer,
      id: `${primer.id}@${template.id}`,
      start,
      end: bindingEnd(start, annealLength(primer), template),
      strand: site.strand,
      notes: buildNote(primer, spec, options.sourceLabel, measuredHere),
    };

    if (isAlreadyAttached(plan.updated.primers, candidate)) {
      plan.skipped += 1;
      skippedCount += 1;
      continue;
    }

    plan.updated.primers.push(candidate);
    plan.added.push(candidate);
    attachedCount += 1;
  }

  return {
    plans: Array.from(plans.values()).filter((p) => p.added.length > 0 || p.skipped > 0),
    attachedCount,
    skippedCount,
    unresolved,
  };
}

/** One line for a toast, e.g. "2 → pET28a-eGFP · 2 → pX330-Cas9". */
export function describeAttachmentPlan(result: AttachmentPlanResult): string | null {
  if (result.attachedCount === 0) return null;
  return result.plans
    .filter((p) => p.added.length > 0)
    .map((p) => `${p.added.length} → ${p.templateName}`)
    .join(" · ");
}

/** One line naming the fragments whose primers could not be filed. */
export function describeUnresolvedFragments(
  result: AttachmentPlanResult,
): string | null {
  if (result.unresolved.length === 0) return null;
  return result.unresolved
    .map(
      (u) =>
        `${u.partLabel}: ${
          u.reason === "no-template"
            ? "no plasmid in the workspace"
            : "primer does not match the plasmid exactly"
        }`,
    )
    .join(" · ");
}
