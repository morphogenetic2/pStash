import { describe, expect, it } from "vitest";
import { PET28A_EGFP_CONSTRUCT } from "../fixtures/starter-plasmids";
import { reverseComplement } from "../sequence/iupac";
import { alignSampleToReference } from "./reference-alignment";

describe("alignSampleToReference (gapped & structural alignment engine)", () => {
  it("aligns a rotated, reverse-complemented Plasmidsaurus consensus cleanly to Reference 1..N", () => {
    const seq = PET28A_EGFP_CONSTRUCT.sequence;
    const rotated = seq.slice(1800) + seq.slice(0, 1800);
    const rc = reverseComplement(rotated, false);

    const res = alignSampleToReference(PET28A_EGFP_CONSTRUCT, {
      id: "s1",
      name: "Tube1_perfect",
      sequence: rc,
      sourceKind: "consensus",
    });

    expect(res.verdict).toBe("match");
    expect(res.strand).toBe(-1);
    expect(res.identityPercent).toBe(100);
    expect(res.coveragePercent).toBe(100);
    expect(res.diffs).toHaveLength(0);
    expect(res.alignedRef).toBe(seq.toUpperCase());
    expect(res.alignedSample).toBe(seq.toUpperCase());
  });

  it("captures SNPs, 1-bp deletion frameshift, and small insertions with explicit gapped columns", () => {
    const seq = PET28A_EGFP_CONSTRUCT.sequence.toUpperCase();
    // Introduce: 1 SNP at pos 1200, 4-bp insertion at pos 2400, 2-bp deletion at pos 3600
    const mutated =
      seq.slice(0, 1200) +
      (seq[1200] === "A" ? "G" : "A") +
      seq.slice(1201, 2400) +
      "TTAA" +
      seq.slice(2400, 3600) +
      seq.slice(3602);

    const res = alignSampleToReference(PET28A_EGFP_CONSTRUCT, {
      id: "s2",
      name: "Tube2_indels",
      sequence: mutated,
      sourceKind: "consensus",
    });

    expect(res.verdict).toBe("mismatch");
    expect(res.counts.substitutions).toBe(1);
    expect(res.counts.insertions).toBe(1);
    expect(res.counts.insertedBp).toBe(4);
    expect(res.counts.deletions).toBe(1);
    expect(res.counts.deletedBp).toBe(2);
    expect(res.alignedRef).toContain("----");
    expect(res.alignedSample).toContain("--");
    expect(res.alignedRef.replace(/-/g, "")).toBe(seq);
    expect(res.alignedSample.replace(/-/g, "")).toBe(mutated);
  });

  it("captures large multi-hundred-bp structural deletions and insertions accurately and fast", () => {
    const seq = PET28A_EGFP_CONSTRUCT.sequence.toUpperCase();
    // Delete a 1,100 bp cassette in the middle + rotate plasmid!
    const deleted = seq.slice(0, 2000) + seq.slice(3100);
    const rotatedDeleted = deleted.slice(900) + deleted.slice(0, 900);

    const t0 = performance.now();
    const resDel = alignSampleToReference(PET28A_EGFP_CONSTRUCT, {
      id: "s3",
      name: "Tube3_big_del",
      sequence: rotatedDeleted,
      sourceKind: "consensus",
    });
    const elapsedDel = performance.now() - t0;

    expect(resDel.verdict).toBe("structural");
    expect(resDel.counts.deletions).toBe(1);
    expect(resDel.counts.deletedBp).toBe(1100);
    expect(elapsedDel).toBeLessThan(1000);

    // Insert a 650 bp foreign DNA block (pseudo-random deterministic sequence)
    const foreign = Array.from({ length: 650 }, (_, i) => "ACGT"[(i * 7 + (i >> 2)) % 4]).join("");
    const inserted = seq.slice(0, 2500) + foreign + seq.slice(2500);
    const resIns = alignSampleToReference(PET28A_EGFP_CONSTRUCT, {
      id: "s4",
      name: "Tube4_big_ins",
      sequence: inserted,
      sourceKind: "consensus",
    });

    expect(resIns.verdict).toBe("structural");
    expect(resIns.counts.insertions).toBe(1);
    expect(resIns.counts.insertedBp).toBe(650);
  });

  it("explicitly detects a structural inversion inside the plasmid", () => {
    const seq = PET28A_EGFP_CONSTRUCT.sequence.toUpperCase();
    const invStart = 2000;
    const invEnd = 2600;
    const inverted =
      seq.slice(0, invStart) +
      reverseComplement(seq.slice(invStart, invEnd), false) +
      seq.slice(invEnd);

    const res = alignSampleToReference(PET28A_EGFP_CONSTRUCT, {
      id: "s5",
      name: "Tube5_inversion",
      sequence: inverted,
      sourceKind: "consensus",
    });

    expect(res.verdict).toBe("structural");
    expect(res.counts.rearrangements).toBeGreaterThanOrEqual(1);
    expect(res.diffs.some((d) => d.kind === "inversion" && d.lengthBp >= 550)).toBe(true);
  });

  it("handles partial Sanger reads with space-padded unaligned flanks", () => {
    const seq = PET28A_EGFP_CONSTRUCT.sequence.toUpperCase();
    const slice = seq.slice(1500, 2100);
    const sangerWithSnp =
      slice.slice(0, 250) + (slice[250] === "C" ? "T" : "C") + slice.slice(251);

    const res = alignSampleToReference(PET28A_EGFP_CONSTRUCT, {
      id: "sanger1",
      name: "EF1a_F.ab1",
      sequence: sangerWithSnp,
      sourceKind: "sanger",
    });

    expect(res.counts.substitutions).toBe(1);
    expect(res.alignedSample.startsWith("   ")).toBe(true);
    expect(res.alignedSample.endsWith("   ")).toBe(true);
    expect(res.diffs[0]?.refStart).toBe(1750);
  });

  it("preserves IUPAC ambiguity codes without shifting downstream CDS coordinates or translations", () => {
    const base = PET28A_EGFP_CONSTRUCT.sequence.toUpperCase();
    // Inject 9 IUPAC ambiguity bases upstream of a synthetic CDS at index 600
    const prefix = base.slice(0, 200) + "RYSWKMBDH" + base.slice(209, 600);
    const cdsSeq = "ATGAACAGCCTGATCAAAGAAAACATGCGGATGAAG";
    const fullSeq = prefix + cdsSeq + base.slice(600 + cdsSeq.length);

    const refWithIupac = {
      ...PET28A_EGFP_CONSTRUCT,
      sequence: fullSeq,
      features: [
        {
          id: "mruby-test",
          name: "mRuby",
          type: "CDS" as const,
          strand: 1 as const,
          color: "#F43F5E",
          segments: [{ start: 600, end: 600 + cdsSeq.length }],
        },
      ],
    };

    const res = alignSampleToReference(refWithIupac, {
      id: "identical-iupac",
      name: "PB-Blast-Dest",
      sequence: fullSeq,
      sourceKind: "consensus",
    });

    expect(res.verdict).toBe("match");
    expect(res.diffs).toHaveLength(0);
    expect(res.referenceLength).toBe(fullSeq.length);
    expect(res.alignedRef.length).toBe(fullSeq.length);
    const cdsCol = res.refPosToCol[600];
    expect(cdsCol).toBe(600);
    expect(res.alignedRef.slice(cdsCol, cdsCol + 9)).toBe("ATGAACAGC");
    expect(res.alignedSample.slice(cdsCol, cdsCol + 9)).toBe("ATGAACAGC");
  });
});
