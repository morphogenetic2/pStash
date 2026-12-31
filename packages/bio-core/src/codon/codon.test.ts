import { describe, expect, it } from "vitest";
import { PET28A_EGFP_CONSTRUCT } from "../fixtures/starter-plasmids";
import { findRestrictionSites } from "../enzymes/digest";
import { reverseComplement } from "../sequence/iupac";
import { translateDna, translateFeature } from "../sequence/translation";
import type { Construct } from "../types/construct";
import type { TargetOrganism } from "../types/crispr";
import {
  buildCodonTableFromGenBankOrFasta,
  calculateCai,
  calculateEnc,
  calculateGcPositions,
  findSilentDomesticationCandidates,
  formatCodonTableAsKazusa,
  makeSynthesizable,
  optimizeCodons,
  parseCodonUsageTableText,
} from "./index";

const EGFP_FEATURE = PET28A_EGFP_CONSTRUCT.features.find(
  (f) => f.name === "eGFP",
)!;
const EGFP_START = EGFP_FEATURE.segments[0].start;
const EGFP_END = EGFP_FEATURE.segments[0].end;
const EGFP_CDS = PET28A_EGFP_CONSTRUCT.sequence.slice(EGFP_START, EGFP_END);

function maxHomopolymerRun(seq: string): number {
  let best = 0;
  let cur = 0;
  for (let i = 0; i < seq.length; i++) {
    if (i > 0 && seq[i] === seq[i - 1]) cur++;
    else cur = 1;
    if (cur > best) best = cur;
  }
  return best;
}

describe("Codon Adaptation Index (CAI)", () => {
  it("computes exact geometric mean of relative adaptiveness across coding codons", () => {
    // ATG (M, w=1.0), TGG (W, w=1.0), TAA (stop, excluded) -> CAI = 1.0
    expect(calculateCai("ATGTGGTAATAA", "ecoli")).toBeCloseTo(1.0, 4);

    // Humanized eGFP (U55762.1) naturally has higher CAI in human than in E. coli
    const ecoliCai = calculateCai(EGFP_CDS, "ecoli");
    const humanCai = calculateCai(EGFP_CDS, "human");
    expect(ecoliCai).toBeGreaterThan(0.4);
    expect(ecoliCai).toBeLessThan(0.9);
    expect(humanCai).toBeGreaterThan(ecoliCai);
  });
});

describe("Multi-organism codon optimization on eGFP CDS", () => {
  const FORBIDDEN_ENZYMES = ["BsaI", "BsmBI", "EcoRI", "BamHI"];
  const FORBIDDEN_REGEX = /GGTCTC|GAGACC|CGTCTC|GAGACG|GAATTC|GGATCC/;

  it("optimizes eGFP CDS for E. coli while removing BsaI, BsmBI, EcoRI, BamHI and homopolymers >5", () => {
    const res = optimizeCodons(EGFP_CDS, {
      organism: "ecoli",
      avoidEnzymes: FORBIDDEN_ENZYMES,
      maxHomopolymer: 5,
      minGcPercent: 35,
      maxGcPercent: 65,
      seed: 2026,
    });

    expect(res.proteinIdentityVerified).toBe(true);
    expect(res.optimizedSequence.length).toBe(EGFP_CDS.length);
    expect(res.optimizedSequence.slice(0, 3)).toBe("ATG");
    expect(res.optimizedSequence.slice(-3)).toBe("TAA");
    expect(res.remainingForbiddenSites).toHaveLength(0);
    expect(FORBIDDEN_REGEX.test(res.optimizedSequence)).toBe(false);
    expect(res.optimizedCai).toBeGreaterThan(res.originalCai);
    expect(res.optimizedCai).toBeGreaterThan(0.8);
    expect(res.codonsChanged).toBeGreaterThan(50);
    expect(maxHomopolymerRun(res.optimizedSequence)).toBeLessThanOrEqual(5);
    expect(res.optimizedGcPercent).toBeGreaterThanOrEqual(40);
    expect(res.optimizedGcPercent).toBeLessThanOrEqual(65);
  });

  it("optimizes eGFP CDS for human while eliminating forbidden sites and preserving protein identity", () => {
    const res = optimizeCodons(EGFP_CDS, {
      organism: "human",
      avoidEnzymes: FORBIDDEN_ENZYMES,
      maxHomopolymer: 5,
      minGcPercent: 35,
      maxGcPercent: 68,
      seed: 2026,
    });

    expect(res.proteinIdentityVerified).toBe(true);
    expect(res.remainingForbiddenSites).toHaveLength(0);
    expect(FORBIDDEN_REGEX.test(res.optimizedSequence)).toBe(false);
    expect(res.optimizedCai).toBeGreaterThan(res.originalCai);
    expect(res.optimizedCai).toBeGreaterThan(0.95);
    expect(maxHomopolymerRun(res.optimizedSequence)).toBeLessThanOrEqual(5);
    expect(res.optimizedSequence.slice(0, 3)).toBe("ATG");
    expect(res.optimizedSequence.slice(-3)).toBe("TAA");
  });

  it("is 100% deterministic with a fixed PRNG seed", () => {
    const opts = {
      organism: "ecoli" as const,
      avoidEnzymes: FORBIDDEN_ENZYMES,
      maxHomopolymer: 5,
      seed: 98765,
    };
    const run1 = optimizeCodons(EGFP_CDS, opts);
    const run2 = optimizeCodons(EGFP_CDS, opts);
    expect(run1.optimizedSequence).toBe(run2.optimizedSequence);
    expect(run1.optimizedCai).toBe(run2.optimizedCai);
    expect(run1.codonsChanged).toBe(run2.codonsChanged);
  });

  it("supports all 6 target organisms cleanly", () => {
    const organisms: TargetOrganism[] = [
      "ecoli",
      "human",
      "mouse",
      "yeast",
      "cho",
      "insect",
    ];
    for (const organism of organisms) {
      const res = optimizeCodons(EGFP_CDS, {
        organism,
        avoidEnzymes: ["BsaI", "BsmBI"],
        maxHomopolymer: 5,
        seed: 42,
      });
      expect(res.proteinIdentityVerified, organism).toBe(true);
      expect(res.remainingForbiddenSites, organism).toHaveLength(0);
      expect(res.optimizedCai, organism).toBeGreaterThan(0.75);
      expect(maxHomopolymerRun(res.optimizedSequence), organism).toBeLessThanOrEqual(5);
    }
  });

  it("optimizes a CDS directly inside a Construct and returns a cleanly updated Construct", () => {
    const res = optimizeCodons(PET28A_EGFP_CONSTRUCT, {
      organism: "ecoli",
      cdsStart: EGFP_START,
      cdsEnd: EGFP_END,
      avoidEnzymes: FORBIDDEN_ENZYMES,
      maxHomopolymer: 5,
      seed: 77,
    });

    expect(res.proteinIdentityVerified).toBe(true);
    expect(res.remainingForbiddenSites).toHaveLength(0);
    expect(res.updatedConstruct).toBeDefined();

    const updated = res.updatedConstruct!;
    expect(updated.sequence.length).toBe(PET28A_EGFP_CONSTRUCT.sequence.length);
    // Flanking plasmid backbone outside eGFP CDS is completely untouched
    expect(updated.sequence.slice(0, EGFP_START)).toBe(
      PET28A_EGFP_CONSTRUCT.sequence.slice(0, EGFP_START),
    );
    expect(updated.sequence.slice(EGFP_END)).toBe(
      PET28A_EGFP_CONSTRUCT.sequence.slice(EGFP_END),
    );
    expect(updated.sequence.slice(EGFP_START, EGFP_END)).toBe(res.optimizedSequence);
    expect(updated.history.at(-1)?.operation).toBe("codon_optimization");
  });

  it("reverse-translates and optimizes a raw protein sequence input", () => {
    const peptide = "MVSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTT*";
    const res = optimizeCodons(peptide, {
      organism: "ecoli",
      avoidEnzymes: ["BsaI", "EcoRI"],
      avoidMotifs: ["TTTTTT", "AAAAAA"],
      seed: 101,
    });

    expect(res.proteinIdentityVerified).toBe(true);
    expect(res.proteinSequence).toBe(peptide);
    expect(res.optimizedSequence.length).toBe(peptide.length * 3);
    expect(res.optimizedSequence.slice(0, 3)).toBe("ATG");
    expect(res.remainingForbiddenSites).toHaveLength(0);
    expect(res.optimizedCai).toBeGreaterThan(0.8);
  });
});

describe("Silent restriction-site domestication helper (Golden Gate reuse)", () => {
  it("finds ranked silent mutations eliminating an internal forward BsaI site (GGTCTC)", () => {
    // ATG (M) | AAA (K) | GGT (G) | CTC (L) | GAA (E) | TAA (*) -> GGTCTC at [6..12)
    const cdsWithBsaI = "ATGAAAGGTCTCGAATAA";
    const candidates = findSilentDomesticationCandidates(
      cdsWithBsaI,
      6,
      12,
      ["GGTCTC", "CGTCTC"],
      "ecoli",
    );

    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) {
      expect(c.isSilent).toBe(true);
      expect(c.mutatedSequence).not.toContain("GGTCTC");
      expect(c.mutatedSequence).not.toContain("GAGACC");
      expect(c.mutatedSequence).not.toContain("CGTCTC");
      expect(c.mutatedSequence).not.toContain("GAGACG");
      expect(c.nucleotideChanges.length).toBeGreaterThanOrEqual(1);
    }
    // Top candidate should have highest adaptiveness (e.g., CTC->CTG for Leu in E. coli, w=1.0)
    expect(candidates[0].mutatedAdaptiveness).toBeGreaterThanOrEqual(
      candidates[candidates.length - 1].mutatedAdaptiveness,
    );
  });

  it("eliminates a reverse-strand BsaI site (GAGACC) silently", () => {
    // ATG (M) | GGC (G) | GAG (E) | ACC (T) | CTG (L) | TAA (*) -> GAGACC at [6..12)
    const cdsWithRevBsaI = "ATGGGCGAGACCCTGTAA";
    const candidates = findSilentDomesticationCandidates(
      cdsWithRevBsaI,
      6,
      12,
      ["GGTCTC"], // Passing forward motif must also detect reverse complement GAGACC!
      "ecoli",
    );

    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates[0].mutatedSequence).not.toContain("GAGACC");
    expect(candidates[0].mutatedSequence).not.toContain("GGTCTC");
  });
});

describe("Phase A Fixes H3.2, H3.6, H3.7 — Multi-exon makeSynthesizable, RNA U-preservation & -1 fallback frame", () => {
  function makeTestConstruct(
    overrides: Partial<Construct> & Pick<Construct, "sequence">,
  ): Construct {
    const now = "2026-01-01T00:00:00.000Z";
    return {
      schemaVersion: "1.0.0",
      id: overrides.id ?? "test-codon-c",
      name: overrides.name ?? "TestCodonConstruct",
      topology: overrides.topology ?? "linear",
      moleculeType: overrides.moleculeType ?? "dsDNA",
      sequence: overrides.sequence,
      features: overrides.features ?? [],
      primers: [],
      history: [],
      alignments: [],
      metadata: {
        createdAt: now,
        updatedAt: now,
        sourceFormat: "pstash",
        methylation: { dam: false, dcm: false, cpg: false },
        tags: [],
      },
    };
  }

  it("H3.2: makeSynthesizable removes exon 2+ blockers and preserves -1 multi-exon reading frames when exon 1 length % 3 !== 0", () => {
    // 1. +1 strand 2-exon construct with clean exon 1 and BsaI (GGTCTC) + homopolymer inside exon 2
    const exon1Fwd = "ATGGCTAGCGAATTTCTGAAG"; // 21 bp (MASEFLK)
    const intron = "ATCGATCGATCGATCGATCGATCG"; // 24 bp
    const exon2Fwd = "GGTCTC" + "AAAAAAAAAAAA" + "CCTCTGGCCTCCTAA"; // BsaI (GL) + A12 (KKKK) + PLAS*
    const fwdSeq = "CCC" + exon1Fwd + intron + exon2Fwd + "GGG";
    const fwdConstruct = makeTestConstruct({
      id: "c-multi-fwd",
      sequence: fwdSeq,
      features: [
        {
          id: "f-multi-fwd",
          name: "MultiFwd",
          type: "CDS",
          strand: 1,
          color: "#10B981",
          segments: [
            { start: 3, end: 3 + exon1Fwd.length },
            {
              start: 3 + exon1Fwd.length + intron.length,
              end: 3 + exon1Fwd.length + intron.length + exon2Fwd.length,
            },
          ],
        },
      ],
    });
    const origFwdProt = translateFeature(fwdConstruct, fwdConstruct.features[0]);
    const fwdOpt = makeSynthesizable(fwdConstruct, {
      featureId: "f-multi-fwd",
      organism: "human",
    });
    expect(
      findRestrictionSites(fwdOpt.proposal.afterConstruct, { enzymeNames: ["BsaI"] }),
    ).toHaveLength(0);
    expect(
      translateFeature(fwdOpt.proposal.afterConstruct, fwdConstruct.features[0]),
    ).toBe(origFwdProt);
    expect(fwdOpt.proposal.verification.verdict).toBe("verified");

    // 2. -1 strand 2-exon construct (MultiRev = MGLKP*, 18 bp) where segments[0].length = 7 (% 3 !== 0)
    //    and BsaI site lies inside exon 2 (segments[1] on forward strand, 5' end of -1 CDS)!
    //    CDS (5'->3'): ATG GGT CTC AAA CCC TAA (M G L K P *, contains GGTCTC BsaI at [3..9))
    const revCoding = "ATGGGTCTCAAACCCTAA"; // 18 bp -> MGLKP*
    const fwdJoined = reverseComplement(revCoding, false); // TTAGGGTTTGAGACCCAT
    // Split fwdJoined into seg0 = 7 bp (not mod 3!) and seg1 = 11 bp (contains GAGACC = RC(BsaI))
    const seg0 = fwdJoined.slice(0, 7);
    const seg1 = fwdJoined.slice(7);
    const revSeq = "CCCC" + seg0 + intron + seg1 + "TTTT";
    const seg0Start = 4;
    const seg0End = seg0Start + seg0.length;
    const seg1Start = seg0End + intron.length;
    const seg1End = seg1Start + seg1.length;

    const revConstruct = makeTestConstruct({
      id: "c-multi-rev",
      sequence: revSeq,
      features: [
        {
          id: "f-multi-rev",
          name: "MultiRev",
          type: "CDS",
          strand: -1,
          color: "#EF4444",
          segments: [
            { start: seg0Start, end: seg0End },
            { start: seg1Start, end: seg1End },
          ],
        },
      ],
    });
    expect(translateFeature(revConstruct, revConstruct.features[0])).toBe("MGLKP*");
    expect(findRestrictionSites(revConstruct, { enzymeNames: ["BsaI"] })).toHaveLength(1);

    const revOpt = makeSynthesizable(revConstruct, {
      featureId: "f-multi-rev",
      organism: "human",
    });
    expect(
      findRestrictionSites(revOpt.proposal.afterConstruct, { enzymeNames: ["BsaI"] }),
    ).toHaveLength(0);
    // Intron between exons must be untouched
    expect(revOpt.proposal.afterConstruct.sequence.slice(seg0End, seg1Start)).toBe(intron);
    // Multi-exon -1 reading frame must remain MGLKP* (never MGLKPQ!)
    expect(
      translateFeature(revOpt.proposal.afterConstruct, revConstruct.features[0]),
    ).toBe("MGLKP*");
    expect(revOpt.proposal.verification.verdict).toBe("verified");
  });

  it("H3.6: spliceOptimizedCdsIntoConstruct writes U (never DNA T) back into RNA constructs", () => {
    const rnaSeq = "GGAA" + "AUGGCCAGCGAGUUCCUGAAGCCCUGA" + "AAAA";
    const rnaConstruct = makeTestConstruct({
      id: "c-rna-opt",
      name: "TestRNA",
      moleculeType: "RNA",
      topology: "linear",
      sequence: rnaSeq,
      features: [
        {
          id: "f-rna-cds",
          name: "RnaCDS",
          type: "CDS",
          strand: 1,
          color: "#3B82F6",
          segments: [{ start: 4, end: rnaSeq.length - 4 }],
        },
      ],
    });

    const opt = optimizeCodons(rnaConstruct, {
      organism: "human",
      seed: 42,
    });
    expect(opt.proteinIdentityVerified).toBe(true);
    expect(opt.updatedConstruct).toBeDefined();
    expect(opt.updatedConstruct!.moleculeType).toBe("RNA");
    expect(opt.updatedConstruct!.sequence).not.toContain("T");
    expect(opt.updatedConstruct!.sequence).toContain("U");
    expect(
      translateFeature(opt.updatedConstruct!, rnaConstruct.features[0]),
    ).toBe(translateFeature(rnaConstruct, rnaConstruct.features[0]));

    // Also verify makeSynthesizable on RNA constructs preserves U alphabet
    const synRna = makeSynthesizable(rnaConstruct, {
      featureId: "f-rna-cds",
      organism: "human",
    });
    expect(synRna.proposal.afterConstruct.moleculeType).toBe("RNA");
    expect(synRna.proposal.afterConstruct.sequence).not.toContain("T");
  });

  it("H3.7: extractConstructCds anchors unannotated -1 strand extraction at [n % 3, n) to preserve -1 start codon", () => {
    const revCds = "ATGGCCAGCGAGTTCCTGAAGCCCTGA"; // 27 bp -> MASEFLKP*
    // Prepend 1 extra forward base ('C') so n = 28 (n % 3 === 1), placing -1 ATG start at forward [25..28)
    const seq28 = "C" + reverseComplement(revCds, false);
    const unannotated28 = makeTestConstruct({
      id: "c-unann-28",
      sequence: seq28,
      features: [],
    });

    const opt28 = optimizeCodons(unannotated28, {
      organism: "ecoli",
      cdsStrand: -1,
      seed: 11,
    });
    expect(opt28.proteinIdentityVerified).toBe(true);
    expect(opt28.originalSequence).toBe(revCds);
    expect(opt28.proteinSequence).toBe(translateDna(revCds));
    expect(opt28.optimizedSequence.slice(0, 3)).toBe("ATG");
    // Forward base at index 0 ('C') must stay intact, and -1 translation on [1..28) matches 100%
    expect(opt28.updatedConstruct!.sequence[0]).toBe("C");
    expect(
      translateDna(reverseComplement(opt28.updatedConstruct!.sequence.slice(1), false)),
    ).toBe(translateDna(revCds));

    // Also test n % 3 === 2 (29 bp)
    const seq29 = "GC" + reverseComplement(revCds, false);
    const unannotated29 = makeTestConstruct({
      id: "c-unann-29",
      sequence: seq29,
      features: [],
    });
    const opt29 = optimizeCodons(unannotated29, {
      organism: "human",
      cdsStrand: -1,
      seed: 19,
    });
    expect(opt29.originalSequence).toBe(revCds);
    expect(opt29.optimizedSequence.slice(0, 3)).toBe("ATG");
    expect(opt29.updatedConstruct!.sequence.slice(0, 2)).toBe("GC");
  });
});

describe("URV OPTIMIZER methods, Gram-positive hosts, ENc/GC123 & HEG-DB builders", () => {
  it("supports Bacillus subtilis and lactic acid bacteria with natural low-GC wobble profiles", () => {
    const hosts: TargetOrganism[] = [
      "bsubtilis",
      "llactis",
      "lplantarum",
      "lacidophilus",
    ];
    for (const host of hosts) {
      const res = optimizeCodons(EGFP_CDS, {
        organism: host,
        method: "guided_random",
        minGcPercent: 20,
        maxGcPercent: 60,
        translationTable: 11,
        avoidShineDalgarno: true,
        seed: 42,
      });
      expect(res.proteinIdentityVerified).toBe(true);
      expect(res.method).toBe("guided_random");
      expect(res.optimizedCai).toBeGreaterThan(res.originalCai);
      expect(res.optimizedSequence.includes("AGGAGG")).toBe(false);
      // Guided Random keeps ENc cleanly above extreme 1-AA-1-codon homogenization (~20)
      expect(res.optimizedEnc).toBeGreaterThan(24);
      expect(res.optimizedEnc).toBeLessThanOrEqual(61);
      // Low-GC lactic bacteria dramatically drop GC3 compared to humanized eGFP (~85% GC3)
      if (host === "llactis" || host === "lacidophilus") {
        expect(res.optimizedGcPositions.gc3).toBeLessThan(40);
      }
    }
  });

  it("differentiates URV One-AA-One-Codon, Guided Random (Monte Carlo), and Intermediate modes", () => {
    const oneToOne = optimizeCodons(EGFP_CDS, {
      organism: "bsubtilis",
      method: "one_aa_one_codon",
      minGcPercent: 25,
      maxGcPercent: 65,
      seed: 101,
    });
    const guided = optimizeCodons(EGFP_CDS, {
      organism: "bsubtilis",
      method: "guided_random",
      minGcPercent: 25,
      maxGcPercent: 65,
      seed: 101,
    });
    const intermediate = optimizeCodons(EGFP_CDS, {
      organism: "bsubtilis",
      method: "intermediate",
      minGcPercent: 25,
      maxGcPercent: 65,
      seed: 101,
    });

    expect(oneToOne.proteinIdentityVerified).toBe(true);
    expect(guided.proteinIdentityVerified).toBe(true);
    expect(intermediate.proteinIdentityVerified).toBe(true);

    // One-AA-One-Codon achieves highest CAI and lowest ENc
    expect(oneToOne.optimizedCai).toBeGreaterThan(guided.optimizedCai);
    expect(oneToOne.optimizedEnc).toBeLessThan(guided.optimizedEnc);
    // Guided Random keeps higher codon diversity (ENc) than 1-AA-1-codon
    expect(guided.optimizedEnc).toBeGreaterThan(28);
    // Intermediate changes fewer codons than full One-AA-One-Codon while still raising CAI
    expect(intermediate.codonsChanged).toBeLessThan(oneToOne.codonsChanged);
    expect(intermediate.optimizedCai).toBeGreaterThan(intermediate.originalCai);

    // Different Monte Carlo seeds produce distinct valid synonymous sequences
    const guidedAlt = optimizeCodons(EGFP_CDS, {
      organism: "bsubtilis",
      method: "guided_random",
      minGcPercent: 25,
      maxGcPercent: 65,
      seed: 999,
    });
    expect(guidedAlt.optimizedSequence).not.toBe(guided.optimizedSequence);
    expect(guidedAlt.proteinSequence).toBe(guided.proteinSequence);
  });

  it("computes Wright's ENc (~20 for 1-codon-per-AA) and positional GC1/GC2/GC3 accurately", () => {
    // 1 codon per AA repeated across multiple amino acids -> ENc near 20
    const homogeneous =
      "ATG" +
      "TTT".repeat(8) +
      "CTG".repeat(8) +
      "ATC".repeat(8) +
      "GTG".repeat(8) +
      "CCG".repeat(8) +
      "ACC".repeat(8) +
      "GCG".repeat(8) +
      "AAA".repeat(8) +
      "GAA".repeat(8) +
      "GGC".repeat(8) +
      "TAA";
    expect(calculateEnc(homogeneous, 11)).toBeCloseTo(20, 0);

    // ATG (GC3=G), CCC (3/3), GCC (3/3), GGC (3/3), TAA (0/3)
    // GC1: C,G,G = 3/5 (60%), GC2: C,C,G = 3/5 (60%), GC3: G,C,C,C = 4/5 (80%), overall: 10/15 (66.67%)
    const gcPosHigh = calculateGcPositions("ATGCCCGCCGGCTAA");
    expect(gcPosHigh.gc1).toBeCloseTo(60, 1);
    expect(gcPosHigh.gc2).toBeCloseTo(60, 1);
    expect(gcPosHigh.gc3).toBeCloseTo(80, 1);
    expect(gcPosHigh.overall).toBeCloseTo(66.67, 1);
  });

  it("parses Kazusa codon usage text and round-trips through formatCodonTableAsKazusa + optimizeCodons", () => {
    const kazusaText = `
UUU F 0.76 36.0 ( 24012)  UCU S 0.26 17.0 ( 11332)  UAU Y 0.79 27.7 ( 18514)  UGU C 0.78  3.5 (  2366)
UUC F 0.24 11.5 (  7647)  UCC S 0.04  2.9 (  1948)  UAC Y 0.21  7.6 (  5067)  UGC C 0.22  1.0 (   653)
UUA L 0.33 32.4 ( 21625)  UCA S 0.34 22.3 ( 14870)  UAA * 0.70  2.4 (  1588)  UGA * 0.18  0.6 (   406)
UUG L 0.21 20.7 ( 13851)  UCG S 0.05  3.4 (  2284)  UAG * 0.12  0.4 (   272)  UGG W 1.00 10.0 (  6694)

CUU L 0.26 25.5 ( 17052)  CCU P 0.36 11.7 (  7813)  CAU H 0.75 13.4 (  8941)  CGU R 0.42 15.1 ( 10051)
CUC L 0.08  7.4 (  4952)  CCC P 0.07  2.4 (  1588)  CAC H 0.25  4.5 (  3022)  CGC R 0.11  4.0 (  2676)
CUA L 0.08  7.4 (  4945)  CCA P 0.48 15.5 ( 10331)  CAA Q 0.84 31.1 ( 20750)  CGA R 0.15  5.4 (  3581)
CUG L 0.05  5.2 (  3471)  CCG P 0.08  2.6 (  1755)  CAG Q 0.16  5.7 (  3818)  CGG R 0.06  2.1 (  1418)

AUU I 0.70 53.4 ( 35639)  ACU T 0.37 21.3 ( 14190)  AAU N 0.80 41.3 ( 27558)  AGU S 0.22 14.7 (  9785)
AUC I 0.19 14.8 (  9903)  ACC T 0.12  6.6 (  4411)  AAC N 0.20 10.6 (  7049)  AGC S 0.09  5.8 (  3839)
AUA I 0.11  8.5 (  5669)  ACA T 0.40 22.9 ( 15273)  AAA K 0.84 61.7 ( 41210)  AGA R 0.23  8.2 (  5474)
AUG M 1.00 24.8 ( 16551)  ACG T 0.11  6.3 (  4230)  AAG K 0.16 12.1 (  8075)  AGG R 0.04  1.4 (   935)

GUU V 0.50 33.2 ( 22198)  GCU A 0.42 31.1 ( 20785)  GAU D 0.74 38.8 ( 25906)  GGU G 0.38 24.9 ( 16649)
GUC V 0.17 11.1 (  7402)  GCC A 0.15 10.7 (  7152)  GAC D 0.26 13.9 (  9266)  GGC G 0.12  8.1 (  5434)
GUA V 0.20 13.1 (  8715)  GCA A 0.33 23.9 ( 15982)  GAA E 0.83 57.9 ( 38663)  GGA G 0.38 24.9 ( 16591)
GUG V 0.13  8.5 (  5642)  GCG A 0.10  7.7 (  5109)  GAG E 0.17 11.8 (  7846)  GGG G 0.12  7.8 (  5187)
`;
    const parsed = parseCodonUsageTableText(kazusaText, {
      displayName: "L. lactis custom",
      geneticCode: 11,
    });
    expect(parsed.formatDetected).toBe("kazusa");
    expect(parsed.codonsParsed).toBe(64);
    expect(parsed.stats.gcPercent).toBeGreaterThan(33);
    expect(parsed.stats.gcPercent).toBeLessThan(39);
    expect(parsed.stats.gc3).toBeLessThan(28);
    expect(parsed.table.entries["AAA"].adaptiveness).toBeCloseTo(1, 3);

    const opt = optimizeCodons(
      EGFP_CDS,
      {
        organism: parsed.table.organism,
        method: "guided_random",
        minGcPercent: parsed.stats.suggestedMinGc,
        maxGcPercent: parsed.stats.suggestedMaxGc,
        translationTable: 11,
      },
      { codonTable: parsed.table },
    );
    expect(opt.proteinIdentityVerified).toBe(true);
    expect(opt.optimizedCai).toBeGreaterThan(opt.originalCai);

    // Kazusa export contains all RNA codons
    const exported = formatCodonTableAsKazusa(parsed.table);
    expect(exported).toContain("UUU F");
    expect(exported).toContain("GGG G");
  });

  it("builds a ribosomal HEG-DB codon table from multi-FASTA CDSs and separates ribosomal bias from background", () => {
    // Construct 6 AT-biased ribosomal proteins + 20 GC-biased background genes
    const riboSeq = "ATG" + "TTAGCTGAAATTAAAGATGGTCCAACA".repeat(12) + "TAA";
    const bgSeq = "ATG" + "CTGGCGGAGATCAAAGACGGTCCGACG".repeat(12) + "TAA";
    const fastaLines: string[] = [];
    for (let i = 1; i <= 6; i++) {
      fastaLines.push(`>ribo_${i} [gene=rpl${i}] [protein=50S ribosomal protein L${i}]`);
      fastaLines.push(riboSeq);
    }
    for (let i = 1; i <= 20; i++) {
      fastaLines.push(`>hyp_${i} [gene=yxx${i}] [protein=hypothetical protein]`);
      fastaLines.push(bgSeq);
    }
    const fasta = fastaLines.join("\n");

    const hegRes = buildCodonTableFromGenBankOrFasta(fasta, {
      displayName: "Custom LAB",
      geneticCode: 11,
      mode: "heg",
    });
    const wholeRes = buildCodonTableFromGenBankOrFasta(fasta, {
      displayName: "Custom LAB",
      geneticCode: 11,
      mode: "whole",
    });

    expect(hegRes.modeUsed).toBe("heg");
    expect(hegRes.ribosomalSeedCount).toBe(6);
    expect(hegRes.usedCdsCount).toBe(6);
    expect(wholeRes.usedCdsCount).toBe(26);
    // HEG table reflects ribosomal TTA/GCT/GAA bias, whereas whole table reflects background CTG/GCG/GAG
    expect(hegRes.table.entries["TTA"].adaptiveness).toBe(1);
    expect(wholeRes.table.entries["CTG"].adaptiveness).toBe(1);
  });
});
