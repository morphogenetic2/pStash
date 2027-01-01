import { describe, expect, it } from "vitest";
import {
  createBaseConstruct,
  findPrimerBindingSites,
  reverseComplement,
  type Primer,
  type PrimerBindingSite,
} from "@pstash/bio-core";
import {
  describePrimerSites,
  formatSiteRange,
  isPrimerOwnSite,
  nextPrimerSiteIndex,
  summarizePrimerSites,
} from "./primer-sites";

function makeDeterministicDna(len: number, seed: number): string {
  const bases = ["A", "C", "G", "T"];
  let s = seed >>> 0;
  let out = "";
  for (let i = 0; i < len; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out += bases[(s >>> 24) & 3];
  }
  return out;
}

function site(partial: Partial<PrimerBindingSite>): PrimerBindingSite {
  return {
    sequence: "ACGT",
    annealingSequence: "ACGT",
    strand: 1,
    start: 0,
    end: 20,
    wrapsOrigin: false,
    tailLength: 0,
    threePrimeTailLength: 0,
    mismatches: 0,
    mismatchOffsets: [],
    mismatchConstructBps: [],
    annealingTm: 60,
    fullTm: 60,
    gcPercent: 50,
    bindingKind: "3prime",
    ...partial,
  };
}

function primer(partial: Partial<Primer>): Primer {
  return {
    id: "p1",
    name: "P1",
    sequence: "ACGT",
    start: 100,
    end: 120,
    strand: 1,
    ...partial,
  };
}

describe("isPrimerOwnSite", () => {
  it("matches the site the primer is filed at", () => {
    const p = primer({ start: 100, end: 120, strand: 1 });
    expect(isPrimerOwnSite(p, site({ start: 100, end: 120, strand: 1 }))).toBe(true);
    // Same 3' anchor, a slightly longer anneal: still the filed site.
    expect(isPrimerOwnSite(p, site({ start: 98, end: 120, strand: 1 }))).toBe(true);
  });

  it("does not match a site elsewhere or on the other strand", () => {
    const p = primer({ start: 100, end: 120, strand: 1 });
    expect(isPrimerOwnSite(p, site({ start: 500, end: 520, strand: 1 }))).toBe(false);
    expect(isPrimerOwnSite(p, site({ start: 100, end: 120, strand: -1 }))).toBe(false);
  });

  it("anchors a reverse primer on its start", () => {
    const p = primer({ start: 300, end: 320, strand: -1 });
    expect(isPrimerOwnSite(p, site({ start: 300, end: 325, strand: -1 }))).toBe(true);
    expect(isPrimerOwnSite(p, site({ start: 305, end: 320, strand: -1 }))).toBe(false);
  });
});

describe("summarizePrimerSites", () => {
  it("puts the primer's own site first and the riskiest off-target next", () => {
    const p = primer({ start: 100, end: 120, strand: 1 });
    const cycle = summarizePrimerSites(p, [
      site({ start: 700, end: 720, bindingKind: "5prime_only", annealingTm: 58 }),
      site({ start: 100, end: 120 }),
      site({ start: 400, end: 420, annealingTm: 52 }),
      site({ start: 900, end: 920, annealingTm: 61 }),
    ]);

    expect(cycle.ownIndex).toBe(0);
    expect(cycle.sites.map((s) => s.start)).toEqual([100, 900, 400, 700]);
    expect(cycle.offTargets).toHaveLength(3);
    expect(cycle.productiveOffTargetCount).toBe(2);
  });

  it("reports no own site when the scan does not find one", () => {
    const cycle = summarizePrimerSites(primer({ start: 100, end: 120 }), [
      site({ start: 400, end: 420 }),
    ]);
    expect(cycle.ownIndex).toBe(-1);
    expect(cycle.offTargets).toHaveLength(1);
  });

  it("drops duplicate sites from the scan", () => {
    const cycle = summarizePrimerSites(primer({ start: 100, end: 120 }), [
      site({ start: 100, end: 120 }),
      site({ start: 400, end: 420 }),
      site({ start: 400, end: 420 }),
    ]);
    expect(cycle.sites).toHaveLength(2);
  });
});

describe("nextPrimerSiteIndex", () => {
  it("starts at the primer's own site, then steps through and wraps", () => {
    const cycle = summarizePrimerSites(primer({ start: 100, end: 120 }), [
      site({ start: 100, end: 120 }),
      site({ start: 400, end: 420 }),
      site({ start: 900, end: 920, annealingTm: 50 }),
    ]);

    const first = nextPrimerSiteIndex(cycle, undefined);
    expect(first).toBe(0);
    const second = nextPrimerSiteIndex(cycle, first);
    expect(second).toBe(1);
    const third = nextPrimerSiteIndex(cycle, second);
    expect(third).toBe(2);
    expect(nextPrimerSiteIndex(cycle, third)).toBe(0);
  });

  it("starts at the first site when the primer's own was not found", () => {
    const cycle = summarizePrimerSites(primer({ start: 100, end: 120 }), [
      site({ start: 400, end: 420 }),
    ]);
    expect(nextPrimerSiteIndex(cycle, undefined)).toBe(0);
  });

  it("recovers from an index that is no longer valid", () => {
    const cycle = summarizePrimerSites(primer({ start: 100, end: 120 }), [
      site({ start: 100, end: 120 }),
    ]);
    expect(nextPrimerSiteIndex(cycle, 7)).toBe(0);
    expect(nextPrimerSiteIndex({ ...cycle, sites: [] }, 0)).toBe(-1);
  });
});

describe("a primer that really misprimes", () => {
  it("finds both sites of a repeated motif and cycles between them", () => {
    // The same 24 bp appears at 300 and again at 1,500 on the plasmid.
    const motif = "GCTAGCATGGTGAGCAAGGGCGAG";
    const sequence =
      makeDeterministicDna(300, 5) +
      motif +
      makeDeterministicDna(1200 - motif.length, 11) +
      motif +
      makeDeterministicDna(900, 23);
    const construct = createBaseConstruct({
      id: "c1",
      name: "pRepeat",
      sequence,
      topology: "circular",
    });
    const attached: Primer = {
      id: "primer-1",
      name: "Repeat_F",
      sequence: motif,
      start: 300,
      end: 300 + motif.length,
      strand: 1,
    };

    const cycle = summarizePrimerSites(
      attached,
      findPrimerBindingSites(construct, attached.sequence),
    );

    expect(cycle.ownIndex).toBe(0);
    expect(cycle.sites[0].start).toBe(300);
    expect(cycle.productiveOffTargetCount).toBeGreaterThanOrEqual(1);
    const offTarget = cycle.offTargets.find((s) => s.start === 1500);
    expect(offTarget, "the repeated motif at 1,500 is an off-target site").toBeDefined();

    // Clicking the card walks from the filed site to the off-target and back.
    const first = nextPrimerSiteIndex(cycle, undefined);
    const second = nextPrimerSiteIndex(cycle, first);
    expect(cycle.sites[first].start).toBe(300);
    expect(cycle.sites[second].start).not.toBe(300);
    expect(nextPrimerSiteIndex(cycle, cycle.sites.length - 1)).toBe(0);
  });

  it("finds a reverse-strand off-target", () => {
    const motif = "GGTCTTCGAGAAGACCTGTTAACG";
    const sequence =
      makeDeterministicDna(400, 9) +
      motif +
      makeDeterministicDna(1000, 17) +
      reverseComplement(motif) +
      makeDeterministicDna(700, 29);
    const construct = createBaseConstruct({
      id: "c2",
      name: "pInverted",
      sequence,
      topology: "circular",
    });
    const attached: Primer = {
      id: "primer-2",
      name: "Inv_F",
      sequence: motif,
      start: 400,
      end: 400 + motif.length,
      strand: 1,
    };

    const cycle = summarizePrimerSites(
      attached,
      findPrimerBindingSites(construct, attached.sequence),
    );
    expect(cycle.ownIndex).toBe(0);
    expect(cycle.offTargets.some((s) => s.strand === -1)).toBe(true);
  });

  it("flags nothing for a primer with a single site", () => {
    const sequence = makeDeterministicDna(2400, 41);
    const construct = createBaseConstruct({
      id: "c3",
      name: "pUnique",
      sequence,
      topology: "circular",
    });
    const attached: Primer = {
      id: "primer-3",
      name: "Unique_F",
      sequence: sequence.slice(600, 624),
      start: 600,
      end: 624,
      strand: 1,
    };

    const cycle = summarizePrimerSites(
      attached,
      findPrimerBindingSites(construct, attached.sequence),
    );
    expect(cycle.offTargets).toEqual([]);
    expect(describePrimerSites(cycle)).toBe("One binding site on this construct");
  });
});

describe("labels", () => {
  it("shows 1-based ranges and marks a wrapped site", () => {
    expect(formatSiteRange(site({ start: 1466, end: 1493 }))).toBe("1,467..1,493");
    expect(formatSiteRange(site({ start: 2390, end: 12, wrapsOrigin: true }))).toBe(
      "2,391..12 (wraps)",
    );
  });

  it("says how many off-targets there are and whether they can prime", () => {
    const cycle = summarizePrimerSites(primer({ start: 100, end: 120 }), [
      site({ start: 100, end: 120 }),
      site({ start: 400, end: 420 }),
    ]);
    expect(describePrimerSites(cycle)).toBe(
      "2 binding sites: 1 off-target (1 can prime) · 401..420 +",
    );

    const weak = summarizePrimerSites(primer({ start: 100, end: 120 }), [
      site({ start: 100, end: 120 }),
      site({ start: 800, end: 820, strand: -1, bindingKind: "5prime_only" }),
    ]);
    expect(describePrimerSites(weak)).toBe(
      "2 binding sites: 1 off-target (5′-only, cannot prime) · 801..820 −",
    );
  });
});
