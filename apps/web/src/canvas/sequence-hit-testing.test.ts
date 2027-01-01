import { describe, expect, it } from "vitest";
import { buildRowLayoutTable } from "./adaptive-row-layout";
import { colToPixelX } from "./geometry";
import { pointToBp, pointToCaretBp, pointToDragBoundary } from "./sequence-hit-testing";

const length = 23;
const table = buildRowLayoutTable({
  seqLength: length,
  basesPerRow: 20,
  adaptive: true,
  config: {
    seqLength: length, indices: true, complement: true, translationMode: "none",
    features: true, enzymes: true, primers: false, alignments: false, groupBases: true,
  },
  enzymePillPositions: [5],
  cdsIntervals: [],
  packedFeatureItems: [],
  packedFeatureGlobalLaneCount: 0,
  primerItems: [],
  forwardPrimerGlobalLaneCount: 0,
  reversePrimerGlobalLaneCount: 0,
  activeAlignments: [],
});
const m = table.baseMetrics;
const left = (col: number) =>
  colToPixelX(col, m.gutterWidth, m.charWidth, m.groupSize, m.groupGapPx);
const wrap = table.offsets[1];

describe("sequence hit testing", () => {
  it("uses the actual row offset at a wrap", () => {
    expect(pointToBp(table, length, left(0), wrap - 1)).toBe(0);
    expect(pointToBp(table, length, left(0), wrap)).toBe(20);
    expect(pointToCaretBp(table, length, left(19) + m.charWidth, wrap - 1)).toBe(20);
  });

  it("distinguishes a base from the caret on its right half after a group gap", () => {
    const x = left(10) + m.charWidth / 2;
    expect(pointToBp(table, length, x, 0)).toBe(10);
    expect(pointToCaretBp(table, length, x - 0.1, 0)).toBe(10);
    expect(pointToCaretBp(table, length, x, 0)).toBe(11);
  });

  it("includes only fully covered bases in either drag direction", () => {
    const x = left(1) + m.charWidth / 2;
    expect(pointToDragBoundary(table, length, x, wrap, 0)).toBe(21);
    expect(pointToDragBoundary(table, length, x, wrap, 23)).toBe(22);
  });

  it("clamps the short last row and empty documents", () => {
    expect(pointToCaretBp(table, length, left(18), wrap)).toBe(length);
    expect(pointToDragBoundary(table, length, left(18), wrap, 0)).toBe(length);
    expect(pointToCaretBp(table, 0, left(1), 0)).toBe(0);
    expect(pointToDragBoundary(table, 0, left(1), 0, 0)).toBe(0);
  });
});
