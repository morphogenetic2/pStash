import { describe, expect, it } from "vitest";
import { cloneGibsonAssembly, type Construct } from "@pstash/bio-core";
import {
  GIBSON_INVERSE_SELECTION_ID,
  GIBSON_SELECTION_ID,
  applyVectorFlushModes,
  buildGibsonSchematicLayout,
  clearVectorFlushModes,
  computeConstructSelectionOptions,
  isFragmentFlush,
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

  it("cycles clicked primer through all 3 states: Flush -> 50% -> 100% -> Flush", () => {
    // Left primer: Flush ("right") -> 50% ("split") -> 100% ("left") -> Flush ("right")
    expect(toggleJunctionPrimer("right", "left")).toBe("split");
    expect(toggleJunctionPrimer("split", "left")).toBe("left");
    expect(toggleJunctionPrimer("left", "left")).toBe("right");

    // Right primer: Flush ("left") -> 50% ("split") -> 100% ("right") -> Flush ("left")
    expect(toggleJunctionPrimer("left", "right")).toBe("split");
    expect(toggleJunctionPrimer("split", "right")).toBe("right");
    expect(toggleJunctionPrimer("right", "right")).toBe("left");
  });

  it("tracks Vector Flush (F) state dynamically and deselects cleanly when a primer is changed manually", () => {
    expect(isFragmentFlush(2, 0, "circular", ["split", "split"])).toBe(false);
    const flushed = applyVectorFlushModes(2, 0, "circular", ["split", "split"]);
    expect(flushed).toEqual(["right", "left"]);
    expect(isFragmentFlush(2, 0, "circular", flushed)).toBe(true);

    // Manually cycling one of the vector's primers deselects F cleanly
    const modified: typeof flushed = [
      toggleJunctionPrimer(flushed[0], "left"),
      flushed[1],
    ];
    expect(isFragmentFlush(2, 0, "circular", modified)).toBe(false);

    // Toggling F off resets adjacent junctions to split
    const cleared = clearVectorFlushModes(2, 0, "circular", flushed);
    expect(cleared).toEqual(["split", "split"]);
    expect(isFragmentFlush(2, 0, "circular", cleared)).toBe(false);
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

  it("centers inserts between split broken-end vector arms for circular assemblies and keeps clean sequential ends for linear", () => {
    const frags = [
      { uid: "v", lengthBp: 11539, isVector: true },
      { uid: "i1", lengthBp: 192, isVector: false },
    ];

    const circ = buildGibsonSchematicLayout(frags, "circular");
    expect(circ.slots.map((s) => `${s.fragment.uid}:${s.arm}`)).toEqual([
      "v:left-arm",
      "i1:full",
      "v:right-arm",
    ]);
    expect(circ.slots[0].brokenLeft).toBe(true);
    expect(circ.slots[0].brokenRight).toBe(false);
    expect(circ.slots[1].brokenLeft).toBe(false);
    expect(circ.slots[1].brokenRight).toBe(false);
    expect(circ.slots[2].brokenLeft).toBe(false);
    expect(circ.slots[2].brokenRight).toBe(true);
    // Both vector arms sit on the same upper plane flanking the lower insert
    expect(circ.slots[0].isLower).toBe(false);
    expect(circ.slots[1].isLower).toBe(true);
    expect(circ.slots[2].isLower).toBe(false);
    expect(circ.junctionOrder).toEqual([0, 1]);

    // When vector is fragment index 1 in a 3-part circular assembly, inserts rotate cleanly into the middle
    const frags3 = [
      { uid: "insA", lengthBp: 500, isVector: false },
      { uid: "vec", lengthBp: 8000, isVector: true },
      { uid: "insB", lengthBp: 700, isVector: false },
    ];
    const circ3 = buildGibsonSchematicLayout(frags3, "circular");
    expect(circ3.slots.map((s) => `${s.fragment.uid}:${s.arm}`)).toEqual([
      "vec:left-arm",
      "insB:full",
      "insA:full",
      "vec:right-arm",
    ]);
    expect(circ3.junctionOrder).toEqual([1, 2, 0]);

    // Linear keeps sequential order with clean ends (no broken zigzag)
    const lin = buildGibsonSchematicLayout(frags, "linear");
    expect(lin.slots.map((s) => `${s.fragment.uid}:${s.arm}`)).toEqual([
      "v:full",
      "i1:full",
    ]);
    expect(lin.slots.every((s) => !s.brokenLeft && !s.brokenRight)).toBe(true);
    expect(lin.junctionOrder).toEqual([0]);
  });
});
