import { describe, expect, it } from "vitest";
import type { Construct, Primer } from "@pstash/bio-core";
import {
  colToPixelX,
  computeBasesPerRow,
  pixelXToCol,
} from "../canvas/geometry";
import {
  buildPrimerFromSelection,
  resolvePrimerForRemoval,
} from "./quick-primer";

function makeConstruct(sequence: string, topology: "circular" | "linear" = "circular"): Construct {
  return {
    id: "test-1",
    name: "pTest",
    sequence,
    topology,
    moleculeType: "DNA",
    features: [],
    primers: [],
    alignments: [],
    notes: [],
    metadata: {
      methylation: { dam: false, dcm: false, cpg: false },
    },
  } as unknown as Construct;
}

describe("buildPrimerFromSelection", () => {
  const seq = "ATGCGTACGTAGCTAGCTAGCTAACGTTGGCCAATT";

  it("creates a sense (+1) primer matching the selected top strand", () => {
    const c = makeConstruct(seq);
    const res = buildPrimerFromSelection(c, { start: 0, end: 20 }, 1, "q5");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.primer.strand).toBe(1);
    expect(res.primer.sequence).toBe(seq.slice(0, 20));
    expect(res.primer.start).toBe(0);
    expect(res.primer.end).toBe(20);
    expect(res.primer.name).toBe("pTest_F1");
    expect(res.primer.tm).toBeTypeOf("number");
  });

  it("creates an antisense (-1) primer using the 5'->3' reverse complement", () => {
    const c = makeConstruct(seq);
    const res = buildPrimerFromSelection(c, { start: 0, end: 20 }, -1, "q5");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.primer.strand).toBe(-1);
    expect(res.primer.sequence).toBe("CTAGCTAGCTACGTACGCAT");
    expect(res.primer.start).toBe(0);
    expect(res.primer.end).toBe(20);
    expect(res.primer.name).toBe("pTest_R1");
  });

  it("handles circular origin-wrapping selections cleanly", () => {
    const c = makeConstruct(seq, "circular");
    // Last 8 bp ("GCCAATT" -> wait: seq.slice(28) = "GGCCAATT") + first 6 bp ("ATGCGT") = 14 bp
    const res = buildPrimerFromSelection(
      c,
      { start: 28, end: 6, wrapsOrigin: true },
      -1,
      "q5",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.bpLen).toBe(14);
    expect(res.primer.start).toBe(28);
    expect(res.primer.end).toBe(6);
    // "GGCCAATTATGCGT" revcomp -> "ACGCATAATTGGCC"
    expect(res.primer.sequence).toBe("ACGCATAATTGGCC");
  });

  it("rejects too-short and too-long selections", () => {
    const c = makeConstruct(seq.repeat(10));
    const tooShort = buildPrimerFromSelection(c, { start: 0, end: 4 }, 1, "q5");
    expect(tooShort.ok).toBe(false);
    const tooLong = buildPrimerFromSelection(c, { start: 0, end: 250 }, 1, "q5");
    expect(tooLong.ok).toBe(false);
  });
});

describe("resolvePrimerForRemoval", () => {
  const primers: Primer[] = [
    {
      id: "p1",
      name: "pTest_F1",
      sequence: "ATGCGTACGTAGCTAGCTAG",
      start: 0,
      end: 20,
      strand: 1,
    },
    {
      id: "p2",
      name: "pTest_R1",
      sequence: "CTAGCTAGCTACGTACGCAT",
      start: 0,
      end: 20,
      strand: -1,
    },
  ];

  it("prefers a directly right-clicked primer over selectedPrimerId", () => {
    const res = resolvePrimerForRemoval(primers, {
      hitPrimer: primers[1],
      selectedPrimerId: "p1",
      selection: { start: 0, end: 20 },
    });
    expect(res?.id).toBe("p2");
  });

  it("uses selectedPrimerId when its range matches the active selection", () => {
    const res = resolvePrimerForRemoval(primers, {
      selectedPrimerId: "p2",
      selection: { start: 0, end: 20 },
    });
    expect(res?.id).toBe("p2");
  });

  it("falls back to matching selection coordinates and returns null when none match", () => {
    expect(
      resolvePrimerForRemoval(primers, { selection: { start: 0, end: 20 } })?.id,
    ).toBe("p1");
    expect(
      resolvePrimerForRemoval(primers, { selection: { start: 5, end: 25 } }),
    ).toBeNull();
  });
});

describe("continuous (ungrouped) sequence geometry", () => {
  it("maps columns continuously with zero gap when groupGapPx is 0", () => {
    const gutter = 64;
    const charW = 9.6;
    const bpr = computeBasesPerRow(800, charW, gutter, 28, 10, 0);
    expect(bpr % 10).toBe(0);
    expect(colToPixelX(10, gutter, charW, 10, 0)).toBeCloseTo(gutter + 10 * charW, 6);
    expect(colToPixelX(10, gutter, charW, 10, 8)).toBeCloseTo(gutter + 10 * charW + 8, 6);
    for (let col = 0; col < bpr; col += 1) {
      const x = colToPixelX(col, gutter, charW, 10, 0) + charW * 0.5;
      expect(pixelXToCol(x, gutter, charW, bpr, 10, 0)).toBe(col);
    }
  });
});
