import { describe, expect, it } from "vitest";
import { cloneGibsonAssembly, type Construct } from "@pstash/bio-core";
import {
  GIBSON_INVERSE_SELECTION_ID,
  GIBSON_SELECTION_ID,
  applyVectorFlushModes,
  computeConstructSelectionOptions,
  pickDistinctFragmentColor,
  resolveGibsonPartDraft,
  toggleJunctionPrimer,
} from "./gibson-ui";

function makePlasmid(id: string, name: string, seq: string): Construct {
  return {
    id,
    name,
    sequence: seq,
    topology: "circular",
    moleculeType: "dsDNA",
    features: [],
    primers: [],
    history: [],
    alignments: [],
    metadata: {
      methylation: { dam: false, dcm: false, cpg: false },
      tags: [],
    },
  } as unknown as Construct;
}

describe("Gibson UI helpers & per-junction primer overlap modes", () => {
  const vecSeq =
    "ATGCTAGCTAGCGATCGATCGTAGCTAGCTAACGTTGGCCAATTGGCCAATTGGCCAATTGCGATCGATCGATCGATCGTACGTACGTACGTACGTA" +
    "CGTACGTAGCTAGCTAGCATGCATGCATGCATGCATCGATCGATCGATCGTAGCTAGCTAGCGATCGATCGATCGATCGTACGTACGTAGCTAGCTA";
  const insSeq =
    "GGATCCATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAACGGCCACAAGTTCAGCGTGT";

  it("computes selection and circular inverse selection ranges accurately", () => {
    const c = makePlasmid("c1", "pVec", vecSeq);
    const opts = computeConstructSelectionOptions(c, { start: 20, end: 60 });
    expect(opts.selection?.length).toBe(40);
    expect(opts.selection?.displayRange).toBe("21..60");
    expect(opts.inverse?.length).toBe(vecSeq.length - 40);
    expect(opts.inverse?.start).toBe(60);
    expect(opts.inverse?.end).toBe(20);
    expect(opts.inverse?.wrapsOrigin).toBe(true);
    expect(opts.inverse?.displayRange).toBe("61..20");
  });

  it("resolves __selection__ and __inverse_selection__ drafts into CloningParts", () => {
    const c = makePlasmid("c1", "pVec", vecSeq);
    const selMap = { c1: { start: 20, end: 60 } };
    const selPart = resolveGibsonPartDraft(
      {
        uid: "1",
        sourceType: "construct",
        constructId: "c1",
        featureId: GIBSON_SELECTION_ID,
        customName: "",
        customSequence: "",
        reverseComplement: false,
        color: "#6366F1",
      },
      [c],
      selMap,
      "Part_1",
    );
    expect(selPart?.start).toBe(20);
    expect(selPart?.end).toBe(60);

    const invPart = resolveGibsonPartDraft(
      {
        uid: "2",
        sourceType: "construct",
        constructId: "c1",
        featureId: GIBSON_INVERSE_SELECTION_ID,
        customName: "",
        customSequence: "",
        reverseComplement: false,
        color: "#10B981",
        isVector: true,
      },
      [c],
      selMap,
      "Part_2",
    );
    expect(invPart?.start).toBe(60);
    expect(invPart?.end).toBe(20);
    expect(invPart?.label).toBe("pVec_vector");
  });

  it("toggles junction primers while guaranteeing at least one overlapping primer", () => {
    expect(toggleJunctionPrimer("split", "left")).toBe("right");
    expect(toggleJunctionPrimer("right", "left")).toBe("split");
    expect(toggleJunctionPrimer("right", "right")).toBe("left");
    expect(toggleJunctionPrimer("split", "right")).toBe("left");
    expect(toggleJunctionPrimer("left", "right")).toBe("split");
    expect(toggleJunctionPrimer("left", "left")).toBe("right");
  });

  it("applies vector flush modes so vector primers have 0-bp tails in cloneGibsonAssembly", () => {
    const vec = makePlasmid("v", "pVector", vecSeq);
    const ins = makePlasmid("i", "Insert", insSeq);

    const modes = applyVectorFlushModes(2, 0, "circular", ["split", "split"]);
    expect(modes).toEqual(["right", "left"]);

    const result = cloneGibsonAssembly({
      parts: [
        { construct: vec, label: "pVector" },
        { construct: ins, label: "Insert" },
      ],
      overlapLength: 24,
      junctionOverlapModes: modes,
      outputTopology: "circular",
    });

    // Primers 0 & 1 belong to part 0 (pVector): both must be FLUSH (no 5' tail!)
    const vecFwd = result.primers[0];
    const vecRev = result.primers[1];
    expect(vecFwd.tailLength ?? 0).toBe(0);
    expect(vecRev.tailLength ?? 0).toBe(0);

    // Primers 2 & 3 belong to part 1 (Insert): both must carry the full 24 bp overlap tail!
    const insFwd = result.primers[2];
    const insRev = result.primers[3];
    expect(insFwd.tailLength).toBe(24);
    expect(insRev.tailLength).toBe(24);
  });

  it("picks distinct fragment colors avoiding already-used colors", () => {
    const c1 = pickDistinctFragmentColor([], () => 0);
    const c2 = pickDistinctFragmentColor([c1], () => 0);
    expect(c1).not.toBe(c2);
  });
});
