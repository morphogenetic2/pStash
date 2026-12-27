import { describe, expect, it } from "vitest";
import { simulateAgaroseGel } from "@pstash/bio-core";
import {
  buildCustomDnaLadder,
  ladderToRowDrafts,
  parseLadderBandBp,
} from "./custom-ladder";

describe("custom DNA ladder builder", () => {
  it("converts kb and bp rows into sorted descending bands", () => {
    const res = buildCustomDnaLadder({
      name: "Lab 1 kb Custom",
      conformation: "linear",
      rows: [
        { id: "1", sizeInput: "500", unit: "bp", isReference: false },
        { id: "2", sizeInput: "1.5", unit: "kb", isReference: true },
        { id: "3", sizeInput: "10", unit: "kb", isReference: false },
      ],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.ladder.name).toBe("Lab 1 kb Custom");
    expect(res.ladder.conformation).toBe("linear");
    expect(res.ladder.bands.map((b) => b.sizeBp)).toEqual([10000, 1500, 500]);
    expect(res.ladder.bands[1].weight).toBeGreaterThanOrEqual(2.0);
  });

  it("supports supercoiled ladders and migrates them faster than linear ladders in simulateAgaroseGel", () => {
    const linearRes = buildCustomDnaLadder({
      name: "Linear Test",
      conformation: "linear",
      rows: [{ id: "1", sizeInput: "5", unit: "kb", isReference: false }],
    });
    const scRes = buildCustomDnaLadder({
      name: "Supercoiled Test",
      conformation: "supercoiled",
      rows: [{ id: "1", sizeInput: "5", unit: "kb", isReference: false }],
    });
    expect(linearRes.ok && scRes.ok).toBe(true);
    if (!linearRes.ok || !scRes.ok) return;

    const linSim = simulateAgaroseGel([], {
      ladderId: linearRes.ladder.id,
      ladders: { [linearRes.ladder.id]: linearRes.ladder },
      includeLadder: true,
    });
    const scSim = simulateAgaroseGel([], {
      ladderId: scRes.ladder.id,
      ladders: { [scRes.ladder.id]: scRes.ladder },
      includeLadder: true,
    });

    const linBand = linSim.lanes[0].bands[0];
    const scBand = scSim.lanes[0].bands[0];
    expect(linBand.conformation).toBe("linear");
    expect(scBand.conformation).toBe("supercoiled");
    expect(scBand.relativeMigration).toBeGreaterThan(linBand.relativeMigration);
  });

  it("validates missing name, empty bands, and invalid numbers", () => {
    expect(
      buildCustomDnaLadder({
        name: "   ",
        conformation: "linear",
        rows: [{ id: "1", sizeInput: "1", unit: "kb", isReference: false }],
      }).ok,
    ).toBe(false);
    expect(
      buildCustomDnaLadder({
        name: "Empty",
        conformation: "linear",
        rows: [{ id: "1", sizeInput: "", unit: "bp", isReference: false }],
      }).ok,
    ).toBe(false);
    expect(parseLadderBandBp("-50", "bp")).toBeNull();
    expect(parseLadderBandBp("abc", "kb")).toBeNull();
  });

  it("round-trips an existing ladder to row drafts and preserves id on edit", () => {
    const initial = buildCustomDnaLadder({
      name: "Original",
      conformation: "supercoiled",
      rows: [
        { id: "1", sizeInput: "2.5", unit: "kb", isReference: true },
        { id: "2", sizeInput: "450", unit: "bp", isReference: false },
      ],
    });
    expect(initial.ok).toBe(true);
    if (!initial.ok) return;

    const drafts = ladderToRowDrafts(initial.ladder);
    expect(drafts).toHaveLength(2);
    expect(drafts[0]).toMatchObject({ sizeInput: "2.5", unit: "kb", isReference: true });
    expect(drafts[1]).toMatchObject({ sizeInput: "450", unit: "bp", isReference: false });

    const edited = buildCustomDnaLadder({
      id: initial.ladder.id,
      name: "Original v2",
      conformation: "linear",
      rows: drafts,
    });
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.ladder.id).toBe(initial.ladder.id);
    expect(edited.ladder.name).toBe("Original v2");
    expect(edited.ladder.conformation).toBe("linear");
  });
});
