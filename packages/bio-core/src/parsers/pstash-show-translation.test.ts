import { describe, expect, it } from "vitest";
import { parsePstash, writePstash } from "./pstash";

function doc(showTranslation: unknown) {
  return JSON.stringify({
    schemaVersion: "1.0.0",
    id: "c1",
    name: "HiddenTranslation",
    topology: "linear",
    moleculeType: "dsDNA",
    sequence: "ATGGCCTAA",
    features: [
      {
        id: "f1",
        name: "ORF",
        type: "CDS",
        segments: [{ start: 0, end: 9 }],
        strand: 1,
        color: "#6366F1",
        ...(showTranslation !== undefined ? { showTranslation } : {}),
      },
    ],
    primers: [],
    history: [],
    alignments: [],
    metadata: {
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      methylation: { dam: false, dcm: false, cpg: false },
      tags: [],
    },
  });
}

describe(".pstash.json feature showTranslation", () => {
  it("keeps a hidden translation through write and read", () => {
    const parsed = parsePstash(doc(false));
    expect(parsed.features[0].showTranslation).toBe(false);
    expect(parsePstash(writePstash(parsed)).features[0].showTranslation).toBe(false);
  });

  it("drops anything other than false, so the default applies", () => {
    expect(parsePstash(doc(undefined)).features[0]).not.toHaveProperty("showTranslation");
    expect(parsePstash(doc(true)).features[0]).not.toHaveProperty("showTranslation");
    expect(parsePstash(doc("no")).features[0]).not.toHaveProperty("showTranslation");
  });
});
