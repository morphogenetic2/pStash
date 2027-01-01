import { describe, expect, it } from "vitest";
import {
  cloneGibsonAssembly,
  deleteRange,
  insertSequence,
  reverseComplementConstruct,
  rotateOrigin,
  type Construct,
} from "@pstash/bio-core";
import { extractAssemblyFragmentsForCloningMix } from "../lib/cloning-mix-extract";
import {
  cycleBaseColorScheme,
  extractConstructFragmentSpans,
  findFragmentSpanAtBp,
  hasAssemblyFragmentSpans,
  resolveEffectiveBaseColorScheme,
} from "./sequence-base-colors";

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

describe("sequence-base-colors", () => {
  const vecSeq =
    "ATGCTAGCTAGCGATCGATCGTAGCTAGCTAACGTTGGCCAATTGGCCAATTGGCCAATTGCGATCGATCGATCGATCGTACGTACGTACGTACGTA" +
    "CGTACGTAGCTAGCTAGCATGCATGCATGCATGCATCGATCGATCGATCGTAGCTAGCTAGCGATCGATCGATCGATCGTACGTACGTAGCTAGCTA";
  const insSeq =
    "GGATCCATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAACGGCCACAAGTTCAGCGTGT";

  it("preserves Gibson wizard fragment colors into assembled construct sourceSpans and remaps them on edits", () => {
    const vec = makePlasmid("v1", "pVector", vecSeq);
    const ins = makePlasmid("i1", "GFP", insSeq);

    const res = cloneGibsonAssembly({
      parts: [
        { construct: vec, label: "pVector", color: "#047857" },
        { construct: ins, label: "GFP", color: "#BE123C" },
      ],
      overlapLength: 20,
      outputTopology: "circular",
    });

    const spans = extractConstructFragmentSpans(res.construct, "light");
    expect(spans).toHaveLength(2);
    expect(spans[0]).toMatchObject({
      start: 0,
      end: vecSeq.length,
      topColor: "#047857",
      parentName: "pVector",
    });
    expect(spans[1]).toMatchObject({
      start: vecSeq.length,
      end: vecSeq.length + insSeq.length,
      topColor: "#BE123C",
      parentName: "GFP",
    });
    expect(hasAssemblyFragmentSpans(res.construct)).toBe(true);
    expect(findFragmentSpanAtBp(spans, 10)?.parentName).toBe("pVector");
    expect(findFragmentSpanAtBp(spans, vecSeq.length + 5)?.parentName).toBe("GFP");

    // Inserting 6 bp inside vector shifts the GFP boundary cleanly by +6
    const afterIns = insertSequence(res.construct, 10, "GAATTC");
    const spansAfterIns = extractConstructFragmentSpans(afterIns, "light");
    expect(spansAfterIns[0].end).toBe(vecSeq.length + 6);
    expect(spansAfterIns[1].start).toBe(vecSeq.length + 6);
    expect(spansAfterIns[1].end).toBe(vecSeq.length + insSeq.length + 6);

    // Deleting 6 bp shifts it right back
    const afterDel = deleteRange(afterIns, 10, 16);
    const spansAfterDel = extractConstructFragmentSpans(afterDel, "light");
    expect(spansAfterDel[0].end).toBe(vecSeq.length);
    expect(spansAfterDel[1].start).toBe(vecSeq.length);
  });

  it("keeps fragment color spans aligned across rotateOrigin (re-indexing) and reverseComplementConstruct", () => {
    const vec = makePlasmid("v1", "pVector", vecSeq);
    const ins = makePlasmid("i1", "GFP", insSeq);

    const res = cloneGibsonAssembly({
      parts: [
        { construct: vec, label: "pVector", color: "#047857" },
        { construct: ins, label: "GFP", color: "#BE123C" },
      ],
      overlapLength: 20,
      outputTopology: "circular",
    });

    const totalLen = vecSeq.length + insSeq.length;
    // Rotate origin inside pVector (at bp 120): pVector splits across origin, GFP shifts to [vecLen - 120, totalLen - 120)
    const rotated = rotateOrigin(res.construct, 120);
    const rotSpans = extractConstructFragmentSpans(rotated, "light");
    expect(rotSpans).toHaveLength(3);
    expect(rotSpans[0]).toMatchObject({
      start: 0,
      end: vecSeq.length - 120,
      parentName: "pVector",
      topColor: "#047857",
    });
    expect(rotSpans[1]).toMatchObject({
      start: vecSeq.length - 120,
      end: totalLen - 120,
      parentName: "GFP",
      topColor: "#BE123C",
    });
    expect(rotSpans[2]).toMatchObject({
      start: totalLen - 120,
      end: totalLen,
      parentName: "pVector",
      topColor: "#047857",
    });
    // The GFP fragment bases in the rotated sequence match insSeq exactly at rotSpans[1]
    expect(rotated.sequence.slice(rotSpans[1].start, rotSpans[1].end)).toBe(insSeq);

    // Cloning Mix extractor merges the wrap-split vector back into 2 total fragments
    const mix = extractAssemblyFragmentsForCloningMix(rotated);
    expect(mix?.totalParts).toBe(2);
    expect(mix?.vector).toMatchObject({ name: "pVector", lengthBp: vecSeq.length });
    expect(mix?.inserts).toHaveLength(1);
    expect(mix?.inserts[0]).toMatchObject({ name: "GFP", lengthBp: insSeq.length });

    // Rotating back to the original origin coalesces the split vector spans cleanly into 2 spans
    const rotatedBack = rotateOrigin(rotated, totalLen - 120);
    const backSpans = extractConstructFragmentSpans(rotatedBack, "light");
    expect(backSpans).toHaveLength(2);
    expect(backSpans[0]).toMatchObject({ start: 0, end: vecSeq.length, parentName: "pVector" });
    expect(backSpans[1]).toMatchObject({ start: vecSeq.length, end: totalLen, parentName: "GFP" });

    // Reverse-complement mirrors fragment spans to match the flipped sequence
    const rc = reverseComplementConstruct(res.construct);
    const rcSpans = extractConstructFragmentSpans(rc, "light");
    expect(rcSpans).toHaveLength(2);
    expect(rcSpans[0]).toMatchObject({ start: 0, end: insSeq.length, parentName: "GFP" });
    expect(rcSpans[1]).toMatchObject({ start: insSeq.length, end: totalLen, parentName: "pVector" });
  });

  it("defaults assembled constructs to fragment coloring while respecting per-construct and global overrides", () => {
    // Assembled construct without override -> defaults to fragment
    expect(resolveEffectiveBaseColorScheme("base", undefined, true)).toBe("fragment");
    expect(resolveEffectiveBaseColorScheme("monochrome", undefined, true)).toBe("fragment");

    // Explicit per-construct override wins
    expect(resolveEffectiveBaseColorScheme("base", "base", true)).toBe("base");
    expect(resolveEffectiveBaseColorScheme("base", "monochrome", true)).toBe("monochrome");

    // Non-assembled construct follows global setting (falling back to base if global is fragment)
    expect(resolveEffectiveBaseColorScheme("base", undefined, false)).toBe("base");
    expect(resolveEffectiveBaseColorScheme("monochrome", undefined, false)).toBe("monochrome");
    expect(resolveEffectiveBaseColorScheme("fragment", undefined, false)).toBe("base");

    // Toolbar cycling
    expect(cycleBaseColorScheme("fragment", true)).toBe("base");
    expect(cycleBaseColorScheme("base", true)).toBe("monochrome");
    expect(cycleBaseColorScheme("monochrome", true)).toBe("fragment");

    expect(cycleBaseColorScheme("base", false)).toBe("monochrome");
    expect(cycleBaseColorScheme("monochrome", false)).toBe("base");
  });
});
