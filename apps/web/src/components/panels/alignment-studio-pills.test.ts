import { describe, expect, it } from "vitest";
import {
  alignSampleToReference,
  createBaseConstruct,
  type Construct,
} from "@pstash/bio-core";
import { buildVisibleCodonPills } from "./AlignmentStudioModal";

describe("AlignmentStudioModal buildVisibleCodonPills (origin-wrapping & multi-exon CDS)", () => {
  it("translates multi-exon spliced CDS across introns and highlights missense mutations on exon 2", () => {
    // Exon 1 [6..11) = ATG GC (5 bp: M + first 2 bases of Ala GCC)
    // Intron [11..35) = 24 bp spacer
    // Exon 2 [35..42) = C AAA TAA (7 bp: 3rd base of Ala + K + *)
    const exon1 = "ATGGC";
    const intron = "TTTTTCCCCCAAAAAGGGGGTTTT";
    const exon2 = "CAAATAA";
    const refSeq = "AAAAAA" + exon1 + intron + exon2 + "GGGGGG";
    // Sample mutates AAA (K) -> GAA (E) on exon 2
    const sampleSeq = "AAAAAA" + exon1 + intron + "CGAATAA" + "GGGGGG";

    const reference: Construct = {
      ...createBaseConstruct({
        id: "ref-spliced",
        name: "SplicedRef",
        sequence: refSeq,
        topology: "linear",
      }),
      features: [
        {
          id: "cds-spliced",
          name: "SplicedGene",
          type: "CDS",
          strand: 1,
          color: "#6366F1",
          segments: [
            { start: 6, end: 11 },
            { start: 35, end: 42 },
          ],
        },
      ],
    };

    const aln = alignSampleToReference(reference, {
      id: "s-1",
      name: "Clone1",
      sequence: sampleSeq,
      sourceKind: "consensus",
    });

    const { refPills, samplePills } = buildVisibleCodonPills(
      reference,
      aln,
      0,
      aln.totalColumns,
    );

    // M (ATG), A (GCC split across intron -> anchored on exon1 GC), K (AAA), * (TAA)
    expect(refPills.map((p) => p.aa)).toEqual(["M", "A", "K", "*"]);
    // None of the pills stretch across the 24-bp intron
    expect(refPills.every((p) => p.colSpan <= 4)).toBe(true);

    expect(samplePills.map((p) => p.aa)).toEqual(["M", "A", "E", "*"]);
    expect(samplePills.map((p) => Boolean(p.changed))).toEqual([
      false,
      false,
      true,
      false,
    ]);
  });

  it("translates circular origin-wrapping CDS (seg.start > seg.end) without dropping or stretching pills", () => {
    // 60-bp circular plasmid with +1 CDS wrapping origin [55..60) + [0..7):
    //   [55..60) = ATG TT (5 bp: M + first 2 bases of Phe TTC)
    //   [0..7)   = C GCT TAA (7 bp: 3rd base of Phe + A + *)
    const head = "CGCTTAA"; // 7 bp
    const mid = "G".repeat(48);
    const tail = "ATGTT"; // 5 bp
    const refSeq = head + mid + tail;
    expect(refSeq).toHaveLength(60);

    const reference: Construct = {
      ...createBaseConstruct({
        id: "ref-wrap",
        name: "WrapRef",
        sequence: refSeq,
        topology: "circular",
      }),
      features: [
        {
          id: "cds-wrap",
          name: "OriginCDS",
          type: "CDS",
          strand: 1,
          color: "#10B981",
          segments: [{ start: 55, end: 7 }],
        },
      ],
    };

    const aln = alignSampleToReference(reference, {
      id: "s-wrap",
      name: "WrapClone",
      sequence: refSeq,
      sourceKind: "consensus",
    });

    const { refPills, samplePills } = buildVisibleCodonPills(
      reference,
      aln,
      0,
      aln.totalColumns,
    );

    expect(refPills.map((p) => p.aa)).toEqual(["M", "F", "A", "*"]);
    expect(samplePills.map((p) => p.aa)).toEqual(["M", "F", "A", "*"]);
    expect(samplePills.every((p) => !p.changed)).toBe(true);
    // Split Phe codon anchors cleanly on the 2-bp tail side (colSpan = 2), never 55 columns wide!
    expect(refPills.every((p) => p.colSpan <= 4)).toBe(true);
  });
});
