import { describe, expect, it } from "vitest";
import type { Construct } from "@pstash/bio-core";
import {
  BENCH_SCHEMA_VERSION,
  buildBenchSession,
  isBenchFileName,
  parseBenchSession,
  serializeBenchSession,
} from "./bench-session";

function makeConstruct(id: string, name: string, seq: string): Construct {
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

describe("bench-session (.pstash-bench.json)", () => {
  it("separates disk-backed files by relative path and embeds unfiled scratch constructs inline", () => {
    const diskVec = makeConstruct("c1", "pT1NX", "ATGCGTACGT");
    const scratchProt = makeConstruct("c2", "eMags_protein", "MKLAVS");
    const diskSources = {
      c1: {
        path: "Vectors/pT1NX.dna",
        format: "dna",
        recordIndex: 0,
        recordName: "pT1NX",
      },
    };

    const session = buildBenchSession(
      "eMags Project",
      [diskVec, scratchProt],
      "c2",
      diskSources,
    );

    expect(session.schema).toBe(BENCH_SCHEMA_VERSION);
    expect(session.diskPaths).toEqual(["Vectors/pT1NX.dna"]);
    expect(session.inlineConstructs).toHaveLength(1);
    expect(session.inlineConstructs[0].name).toBe("eMags_protein");
    expect(session.activeTarget).toEqual({ kind: "inline", ref: "eMags_protein" });

    // Round-trip through pretty open JSON
    const jsonText = serializeBenchSession(session);
    const parsed = parseBenchSession(jsonText);
    expect(parsed).not.toBeNull();
    expect(parsed?.name).toBe("eMags Project");
    expect(parsed?.diskPaths).toEqual(["Vectors/pT1NX.dna"]);
    expect(parsed?.inlineConstructs[0].sequence).toBe("MKLAVS");
    expect(parsed?.activeTarget).toEqual({ kind: "inline", ref: "eMags_protein" });
  });

  it("rejects non-bench JSON and detects .pstash-bench.json filenames", () => {
    expect(isBenchFileName("my_project.pstash-bench.json")).toBe(true);
    expect(isBenchFileName("pET28a.pstash.json")).toBe(false);
    expect(parseBenchSession('{"hello":"world"}')).toBeNull();
    expect(parseBenchSession("not json")).toBeNull();
  });
});
