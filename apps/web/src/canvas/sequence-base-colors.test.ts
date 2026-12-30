import { describe, expect, it } from "vitest";
import {
  cloneGibsonAssembly,
  deleteRange,
  insertSequence,
  type Construct,
} from "@pstash/bio-core";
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
