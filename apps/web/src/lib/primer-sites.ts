import type { Primer, PrimerBindingSite } from "@pstash/bio-core";

/**
 * Where a primer binds a construct, beyond the one site it is filed at.
 *
 * A primer that anneals in more than one place misprimes: the PCR can produce
 * a second product. The binding-site scan finds every site; this decides which
 * one is the primer's own, so the rest can be flagged and visited.
 */

/** True when this site is the one the primer is filed at, not an off-target. */
export function isPrimerOwnSite(primer: Primer, site: PrimerBindingSite): boolean {
  if (site.strand !== primer.strand) return false;
  if (site.start === primer.start && site.end === primer.end) return true;
  // Same anchor, slightly different extent: still the filed site, not a second one.
  if (site.bindingKind === "3prime") {
    return primer.strand === 1 ? site.end === primer.end : site.start === primer.start;
  }
  return primer.strand === 1 ? site.start === primer.start : site.end === primer.end;
}

export interface PrimerSiteCycle {
  /** The primer's own site first, then off-targets, worst first. */
  sites: PrimerBindingSite[];
  /** Index of the primer's own site in `sites`, or -1 when the scan missed it. */
  ownIndex: number;
  /** Sites other than the primer's own. */
  offTargets: PrimerBindingSite[];
  /** Off-targets that can actually prime (3'-anchored), the ones that make product. */
  productiveOffTargetCount: number;
}

/** Off-targets worth visiting first: priming sites before 5'-only, hottest first. */
function byRisk(a: PrimerBindingSite, b: PrimerBindingSite): number {
  if (a.bindingKind !== b.bindingKind) return a.bindingKind === "3prime" ? -1 : 1;
  return b.annealingTm - a.annealingTm;
}

export function summarizePrimerSites(
  primer: Primer,
  sites: readonly PrimerBindingSite[],
): PrimerSiteCycle {
  const own: PrimerBindingSite[] = [];
  const offTargets: PrimerBindingSite[] = [];
  const seen = new Set<string>();

  for (const site of sites) {
    const key = `${site.strand}:${site.start}:${site.end}:${site.bindingKind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (own.length === 0 && isPrimerOwnSite(primer, site)) own.push(site);
    else offTargets.push(site);
  }

  offTargets.sort(byRisk);
  return {
    sites: [...own, ...offTargets],
    ownIndex: own.length > 0 ? 0 : -1,
    offTargets,
    productiveOffTargetCount: offTargets.filter((s) => s.bindingKind === "3prime")
      .length,
  };
}

/**
 * The site to show next. The first visit goes to the primer's own site; each
 * one after that steps to the next site and wraps back round.
 */
export function nextPrimerSiteIndex(
  cycle: PrimerSiteCycle,
  current: number | null | undefined,
): number {
  const total = cycle.sites.length;
  if (total === 0) return -1;
  if (current === null || current === undefined || current < 0 || current >= total) {
    return cycle.ownIndex >= 0 ? cycle.ownIndex : 0;
  }
  return (current + 1) % total;
}

/** "2,345..2,367" in the 1-based coordinates the panel shows. */
export function formatSiteRange(site: PrimerBindingSite): string {
  return `${(site.start + 1).toLocaleString()}..${site.end.toLocaleString()}${
    site.wrapsOrigin ? " (wraps)" : ""
  }`;
}

/** What the warning icon says, e.g. "2 binding sites: 1 off-target that can prime". */
export function describePrimerSites(cycle: PrimerSiteCycle): string {
  const offTargets = cycle.offTargets.length;
  if (offTargets === 0) return "One binding site on this construct";
  const productive = cycle.productiveOffTargetCount;
  const kind =
    productive === offTargets
      ? `${productive} can prime`
      : productive === 0
        ? "5′-only, cannot prime"
        : `${productive} can prime`;
  return `${cycle.sites.length} binding sites: ${offTargets} off-target${
    offTargets === 1 ? "" : "s"
  } (${kind}) · ${cycle.offTargets
    .map((s) => `${formatSiteRange(s)} ${s.strand === 1 ? "+" : "−"}`)
    .join(", ")}`;
}
