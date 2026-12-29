import { describe, expect, it } from "vitest";
import {
  type RowLayoutConfig,
  buildRowLayoutTable,
  computeRowLayoutMetrics,
  computeScrollTopForAnchorAdaptive,
  computeTopScrollAnchorAdaptive,
  findRowAtY,
  getVisibleRowRange,
} from "./adaptive-row-layout";

const BASE_CONFIG: RowLayoutConfig = {
  seqLength: 400,
  indices: true,
  complement: true,
  translationMode: "cds",
  features: true,
  enzymes: true,
  primers: true,
  alignments: true,
  groupBases: true,
};

describe("adaptive-row-layout", () => {
  it("enforces Top Option A and Bottom Option 2 track hierarchy", () => {
    const m = computeRowLayoutMetrics(BASE_CONFIG, {
      hasEnzymePill: true,
      forwardPrimerLaneCount: 1,
      hasCdsCodon: true,
      featureLaneCount: 2,
      reversePrimerLaneCount: 1,
      alignmentLaneCount: 1,
    });

    // Above DNA: Indices -> Enzymes -> Forward Primers -> Top DNA
    expect(m.rulerY).toBeLessThan(m.enzymeY);
    expect(m.enzymeY).toBeLessThan(m.forwardPrimerY);
    expect(m.forwardPrimerY).toBeLessThan(m.topStrandY);

    // DNA: Top -> Bottom complement
    expect(m.topStrandY).toBeLessThan(m.bottomStrandY);

    // Below DNA: AA Translation -> Features -> Reverse Primers -> Aligned Reads
    expect(m.bottomStrandY).toBeLessThan(m.translationY);
    expect(m.translationY).toBeLessThan(m.featureY);
    expect(m.featureY).toBeLessThan(m.primerY);
    expect(m.primerY).toBeLessThan(m.alignmentY);
    expect(m.alignmentY).toBeLessThan(m.rowHeight);
  });

  it("collapses sparse rows and expands busy rows in adaptive mode", () => {
    const table = buildRowLayoutTable({
      seqLength: 320,
      basesPerRow: 80, // 4 rows: [0..80), [80..160), [160..240), [240..320)
      adaptive: true,
      config: { ...BASE_CONFIG, seqLength: 320 },
      enzymePillPositions: [95], // row 1 only
      cdsIntervals: [{ start: 80, end: 160 }], // row 1 only
      packedFeatureItems: [
        { start: 85, end: 150, lane: 0 }, // row 1
        { start: 90, end: 200, lane: 2 }, // row 1 (compacts to lane 1) & row 2 (compacts to lane 0)
      ],
      packedFeatureGlobalLaneCount: 3,
      primerItems: [
        { start: 100, end: 120, strand: 1, lane: 0 }, // row 1 fwd
        { start: 125, end: 145, strand: -1, lane: 1 }, // row 1 rev (compacts to lane 0)
      ],
      forwardPrimerGlobalLaneCount: 1,
      reversePrimerGlobalLaneCount: 2,
      activeAlignments: [{ refStart: 80, refEnd: 160 }], // row 1 only
    });

    expect(table.totalRows).toBe(4);

    // Row 0 & Row 3 are empty backbone rows -> tightly collapsed
    expect(table.rows[0].rowHeight).toBe(table.rows[3].rowHeight);
    expect(table.rows[0].enzymeHeight).toBe(0);
    expect(table.rows[0].forwardPrimerLaneCount).toBe(0);
    expect(table.rows[0].translationLaneCount).toBe(0);
    expect(table.rows[0].featureLaneCount).toBe(0);
    expect(table.rows[0].primerLaneCount).toBe(0);
    expect(table.rows[0].alignmentLaneCount).toBe(0);

    // Row 1 has every track -> much taller than Row 0
    expect(table.rows[1].rowHeight).toBeGreaterThan(table.rows[0].rowHeight * 2);
    expect(table.rows[1].enzymeHeight).toBe(23);
    expect(table.rows[1].forwardPrimerLaneCount).toBe(1);
    expect(table.rows[1].translationLaneCount).toBe(1);
    expect(table.rows[1].featureLaneCount).toBe(2);
    expect(table.rows[1].primerLaneCount).toBe(1);
    expect(table.rows[1].alignmentLaneCount).toBe(1);

    // Lane compaction on Row 1 (global lanes 0 & 2 -> dense 0 & 1) and Row 2 (global lane 2 -> dense 0)
    expect(table.rowFeatureLaneMaps[1]?.get(0)).toBe(0);
    expect(table.rowFeatureLaneMaps[1]?.get(2)).toBe(1);
    expect(table.rowFeatureLaneMaps[2]?.get(2)).toBe(0);
    expect(table.rows[2].featureLaneCount).toBe(1);
    expect(table.rowReversePrimerLaneMaps[1]?.get(1)).toBe(0);

    // Cumulative offsets match sum of row heights
    expect(table.offsets[0]).toBe(0);
    expect(table.offsets[1]).toBe(table.rows[0].rowHeight);
    expect(table.offsets[2]).toBe(table.rows[0].rowHeight + table.rows[1].rowHeight);
    expect(table.totalHeight).toBe(table.offsets[4]);
  });

  it("keeps uniform global row heights when adaptive is false", () => {
    const table = buildRowLayoutTable({
      seqLength: 320,
      basesPerRow: 80,
      adaptive: false,
      config: { ...BASE_CONFIG, seqLength: 320 },
      enzymePillPositions: [95],
      cdsIntervals: [{ start: 80, end: 160 }],
      packedFeatureItems: [{ start: 85, end: 150, lane: 0 }],
      packedFeatureGlobalLaneCount: 2,
      primerItems: [{ start: 100, end: 120, strand: 1, lane: 0 }],
      forwardPrimerGlobalLaneCount: 1,
      reversePrimerGlobalLaneCount: 0,
      activeAlignments: [],
    });

    expect(table.totalRows).toBe(4);
    const expectedH = table.baseMetrics.rowHeight;
    for (let r = 0; r < 4; r++) {
      expect(table.rows[r].rowHeight).toBe(expectedH);
      expect(table.offsets[r]).toBe(r * expectedH);
    }
    expect(table.totalHeight).toBe(4 * expectedH);
  });

  it("binary-searches rows accurately with findRowAtY and computes visible ranges", () => {
    const table = buildRowLayoutTable({
      seqLength: 400,
      basesPerRow: 80, // 5 rows
      adaptive: true,
      config: BASE_CONFIG,
      enzymePillPositions: [85, 250],
      cdsIntervals: [{ start: 80, end: 160 }],
      packedFeatureItems: [{ start: 80, end: 160, lane: 0 }],
      packedFeatureGlobalLaneCount: 1,
      primerItems: [{ start: 80, end: 100, strand: 1, lane: 0 }],
      forwardPrimerGlobalLaneCount: 1,
      reversePrimerGlobalLaneCount: 0,
      activeAlignments: [],
    });

    for (let r = 0; r < table.totalRows; r++) {
      const top = table.offsets[r];
      const mid = top + table.rows[r].rowHeight * 0.5;
      const bottom = table.offsets[r + 1] - 0.1;
      expect(findRowAtY(table.offsets, top)).toBe(r);
      expect(findRowAtY(table.offsets, mid)).toBe(r);
      expect(findRowAtY(table.offsets, bottom)).toBe(r);
    }
    expect(findRowAtY(table.offsets, -10)).toBe(0);
    expect(findRowAtY(table.offsets, table.totalHeight + 500)).toBe(table.totalRows - 1);

    const vis = getVisibleRowRange(table.offsets, 400, 80, 120, table.offsets[1], 0);
    expect(vis.startRow).toBe(1);
    expect(vis.visibleBpStart).toBe(80);
  });

  it("round-trips scroll anchors across adaptive and uniform layouts", () => {
    const common = {
      seqLength: 800,
      basesPerRow: 80,
      config: { ...BASE_CONFIG, seqLength: 800 },
      enzymePillPositions: [165],
      cdsIntervals: [{ start: 160, end: 320 }],
      packedFeatureItems: [{ start: 160, end: 320, lane: 0 }],
      packedFeatureGlobalLaneCount: 1,
      primerItems: [{ start: 160, end: 185, strand: 1 as const, lane: 0 }],
      forwardPrimerGlobalLaneCount: 1,
      reversePrimerGlobalLaneCount: 0,
      activeAlignments: [],
    };
    const adaptiveTable = buildRowLayoutTable({ ...common, adaptive: true });
    const uniformTable = buildRowLayoutTable({ ...common, adaptive: false });

    // Scroll to halfway through row 2 (bp 160) in adaptive mode
    const scrollTop = adaptiveTable.offsets[2] + adaptiveTable.rows[2].rowHeight * 0.5;
    const anchor = computeTopScrollAnchorAdaptive(scrollTop, adaptiveTable.offsets, 80, 800);
    expect(anchor.topBp).toBe(160);
    expect(anchor.fracRow).toBeCloseTo(0.5, 3);

    // Restore on uniform layout -> should land halfway through row 2
    const restoredUniform = computeScrollTopForAnchorAdaptive(
      anchor,
      uniformTable.offsets,
      80,
      800,
      200,
    );
    expect(restoredUniform).toBeCloseTo(
      uniformTable.offsets[2] + uniformTable.rows[2].rowHeight * 0.5,
      1,
    );
  });
});
