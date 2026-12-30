import { describe, expect, it } from "vitest";
import { cloneGibsonAssembly, type Construct } from "@pstash/bio-core";
import {
  GIBSON_INVERSE_SELECTION_ID,
  GIBSON_SELECTION_ID,
  applyVectorFlushModes,
  buildConstructBaseSegment,
  buildGibsonSchematicLayout,
  buildJunctionBaseAlignment,
  clearVectorFlushModes,
  computeConstructSelectionOptions,
  computeSlotBaseBudget,
  computeStripBaseBudgets,
  hueDistanceDeg,
  isFragmentFlush,
  pickDistinctFragmentColor,
  resolveGibsonPartDraft,
  resolveJunctionModesFromMap,
  setVectorFlushInMap,
  toggleJunctionPrimer,
  toggleJunctionPrimerInMap,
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

    // Primers 2 & 3 belong to part 1 (Insert): both must carry the full 24 bp overlap tail in wizard output
    const insFwd = result.primers[2];
    const insRev = result.primers[3];
    expect(insFwd.tailLength).toBe(24);
    expect(insRev.tailLength).toBe(24);

    // On the assembled product construct itself, those Gibson primers lie completely flat across the junctions
    const prodInsFwd = result.construct.primers.find((p) => p.name === insFwd.name);
    const prodInsRev = result.construct.primers.find((p) => p.name === insRev.name);
    expect(prodInsFwd?.tailLength).toBe(0);
    expect(prodInsRev?.tailLength).toBe(0);
    // Internal junction: insFwd extends 24 bp into the preceding vector
    expect(
      result.construct.sequence.slice(prodInsFwd!.start, prodInsFwd!.end),
    ).toBe(insFwd.sequence);
    // Origin-wrapping circular junction: insRev wraps past construct end into index 0..24
    expect(prodInsRev!.start).toBeGreaterThan(prodInsRev!.end);
    expect(prodInsRev!.end).toBe(24);
  });

  it("picks maximally distinct complementary/triadic fragment colors", () => {
    const c1 = pickDistinctFragmentColor([], () => 0);
    const c2 = pickDistinctFragmentColor([c1], () => 0);
    const c3 = pickDistinctFragmentColor([c1, c2], () => 0);
    expect(c1).not.toBe(c2);
    expect(hueDistanceDeg(c1, c2)).toBeGreaterThanOrEqual(120);
    expect(hueDistanceDeg(c1, c3)).toBeGreaterThanOrEqual(60);
    expect(hueDistanceDeg(c2, c3)).toBeGreaterThanOrEqual(60);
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

  it("keys junction overlap modes by fragment pair UIDs so reordering/deleting never scrambles junctions", () => {
    const pVec = { uid: "u-vec" };
    const pA = { uid: "u-a" };
    const pB = { uid: "u-b" };

    // Order: [Vec, A, B] circular -> junctions: 0:(Vec->A), 1:(A->B), 2:(B->Vec)
    let map = setVectorFlushInMap([pVec, pA, pB], 0, "circular", {}, true);
    // Also customize A->B (junction 1) so right primer gets 100% ("right")
    map = toggleJunctionPrimerInMap([pVec, pA, pB], "circular", map, 1, "right");
    expect(resolveJunctionModesFromMap([pVec, pA, pB], "circular", map)).toEqual([
      "right", // Vec->A (Vec flush)
      "right", // A->B (custom)
      "left",  // B->Vec (Vec flush)
    ]);

    // Move Vec down to middle: [A, B, Vec] -> A->B is now junction 0 and KEEPS its "right" mode,
    // B->Vec is now junction 1 and KEEPS its "left" mode, Vec->A is now junction 2 and KEEPS "right"!
    expect(resolveJunctionModesFromMap([pA, pB, pVec], "circular", map)).toEqual([
      "right", // A->B preserved
      "left",  // B->Vec preserved
      "right", // Vec->A preserved
    ]);

    // Swap A and B: [Vec, B, A] -> newly formed junctions Vec->B, B->A, A->Vec cleanly default to "split"
    // instead of inheriting stale positional modes!
    expect(resolveJunctionModesFromMap([pVec, pB, pA], "circular", map)).toEqual([
      "split",
      "split",
      "split",
    ]);
  });

  it("aligns junction paired DNA and Fwd/Rev primers column-for-column in View bases mode", () => {
    const vec = makePlasmid("v", "pVector", vecSeq);
    const ins = makePlasmid("i", "Insert", insSeq);

    const result = cloneGibsonAssembly({
      parts: [
        { construct: vec, label: "pVector" },
        { construct: ins, label: "Insert" },
      ],
      overlapLength: 20,
      junctionOverlapModes: ["split", "split"],
      outputTopology: "circular",
    });

    // Junction 0: pVector -> Insert (Left Rev = primers[1], Right Fwd = primers[2])
    const aln = buildJunctionBaseAlignment(
      vecSeq,
      insSeq,
      result.primers[1],
      result.primers[2],
      4,
    );

    // Fwd primer (5'->3') must match assembled top strand across the junction
    expect(aln.dnaLeftTop.endsWith(aln.fwdTailSeq)).toBe(true);
    expect(aln.dnaRightTop.startsWith(aln.fwdAnnealSeq)).toBe(true);
    expect(aln.fwdLeftPad + aln.fwdTailSeq.length).toBe(aln.leftCols);

    // Rev primer displayed 3'<-5' must match assembled bottom complement strand across the junction
    expect(aln.dnaLeftBot.endsWith(aln.revAnnealDisplay)).toBe(true);
    expect(aln.dnaRightBot.startsWith(aln.revTailDisplay)).toBe(true);
    expect(aln.revLeftPad + aln.revAnnealDisplay.length).toBe(aln.leftCols);

    // Construct base strip truncates inserts > 32 bp to 14 bp on each end with hiddenBp in middle
    const truncIns = buildConstructBaseSegment(insSeq, "full", false);
    expect(truncIns.leadingTop).toBe(insSeq.slice(0, 14).toUpperCase());
    expect(truncIns.trailingTop).toBe(insSeq.slice(-14).toUpperCase());
    expect(truncIns.hiddenBp).toBe(insSeq.length - 28);

    // Expanding shows the entire insert cleanly
    const expandedIns = buildConstructBaseSegment(insSeq, "full", true);
    expect(expandedIns.hiddenBp).toBe(0);
    expect(expandedIns.leadingTop).toBe(insSeq.toUpperCase());

    const longArm = buildConstructBaseSegment(vecSeq, "left-arm", false, 32, 14);
    expect(longArm.trailingTop).toBe(vecSeq.slice(-14).toUpperCase());
    expect(longArm.hiddenBp).toBe(vecSeq.length - 14);

    // Dynamic width budget fills wider slots with more junction-adjacent bases
    const narrow = computeSlotBaseBudget(220, "full");
    const wide = computeSlotBaseBudget(540, "full");
    expect(wide.edgeWindow).toBeGreaterThan(narrow.edgeWindow);
    expect(wide.maxFullBp).toBeGreaterThan(narrow.maxFullBp);

    // Strip-wide allocator distributes full container width evenly across 4 inserts + 2 vector arms
    const multiSlots = [
      { lengthBp: 9499, arm: "left-arm" as const },
      { lengthBp: 192, arm: "full" as const },
      { lengthBp: 324, arm: "full" as const },
      { lengthBp: 225, arm: "full" as const },
      { lengthBp: 456, arm: "full" as const },
      { lengthBp: 9499, arm: "right-arm" as const },
    ];
    const multiBudgets = computeStripBaseBudgets(multiSlots, 1740, 7.4);
    expect(multiBudgets).toHaveLength(6);
    // Inserts get generous flanks (>= 15 bp per side = >= 30 bp visible each) instead of being starved
    for (let i = 1; i <= 4; i++) {
      expect(multiBudgets[i].edgeWindow).toBeGreaterThanOrEqual(15);
    }
    // Left and right vector arms remain symmetric
    expect(multiBudgets[0].edgeWindow).toBe(multiBudgets[5].edgeWindow);

    // Short linker fragment fits completely without truncation while flanking arms absorb remaining width
    const withShort = computeStripBaseBudgets(
      [
        { lengthBp: 9000, arm: "left-arm" },
        { lengthBp: 18, arm: "full" },
        { lengthBp: 9000, arm: "right-arm" },
      ],
      1000,
      7.4,
    );
    expect(withShort[1].maxFullBp).toBeGreaterThanOrEqual(18);
  });
});
