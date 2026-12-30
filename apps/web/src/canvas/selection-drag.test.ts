import { describe, expect, it } from "vitest";
import {
  colToPixelX,
  extendSelectionWithFeatureSpan,
  pixelXToFullCoverBoundary,
} from "./geometry";

describe("pixelXToFullCoverBoundary (full-base-coverage drag selection)", () => {
  const gutter = 60;
  const charW = 10;
  const basesPerRow = 20;
  const groupSize = 10;
  const groupGap = 8;

  const baseCenter = (col: number) =>
    colToPixelX(col, gutter, charW, groupSize, groupGap) + charW * 0.5;

  it("excludes the base currently under the cursor when dragging rightward until crossed completely", () => {
    const anchor = 2; // boundary between col 1 and col 2

    // Cursor still over col 2 -> col 2 NOT selected yet
    expect(
      pixelXToFullCoverBoundary(
        baseCenter(2),
        0,
        basesPerRow,
        anchor,
        gutter,
        charW,
        basesPerRow,
        groupSize,
        groupGap,
      ),
    ).toBe(2);

    // Cursor enters col 3 -> col 2 IS selected [2, 3), col 3 NOT selected yet
    expect(
      pixelXToFullCoverBoundary(
        baseCenter(3),
        0,
        basesPerRow,
        anchor,
        gutter,
        charW,
        basesPerRow,
        groupSize,
        groupGap,
      ),
    ).toBe(3);

    // Cursor enters inter-group gap after col 9 -> col 9 IS completely crossed -> boundary 10
    const gapAfter9 =
      colToPixelX(9, gutter, charW, groupSize, groupGap) + charW + 2;
    expect(
      pixelXToFullCoverBoundary(
        gapAfter9,
        0,
        basesPerRow,
        anchor,
        gutter,
        charW,
        basesPerRow,
        groupSize,
        groupGap,
      ),
    ).toBe(10);

    // Cursor passes far-right edge of last base (col 19) -> boundary 20
    const pastEnd =
      colToPixelX(19, gutter, charW, groupSize, groupGap) + charW + 1;
    expect(
      pixelXToFullCoverBoundary(
        pastEnd,
        0,
        basesPerRow,
        anchor,
        gutter,
        charW,
        basesPerRow,
        groupSize,
        groupGap,
      ),
    ).toBe(20);
  });

  it("excludes the base currently under the cursor when dragging leftward until crossed completely", () => {
    const anchor = 5; // boundary between col 4 and col 5

    // Cursor over col 4 -> col 4 NOT selected yet
    expect(
      pixelXToFullCoverBoundary(
        baseCenter(4),
        0,
        basesPerRow,
        anchor,
        gutter,
        charW,
        basesPerRow,
        groupSize,
        groupGap,
      ),
    ).toBe(5);

    // Cursor enters col 3 -> col 4 IS selected [4, 5), col 3 NOT selected yet
    expect(
      pixelXToFullCoverBoundary(
        baseCenter(3),
        0,
        basesPerRow,
        anchor,
        gutter,
        charW,
        basesPerRow,
        groupSize,
        groupGap,
      ),
    ).toBe(4);

    // Cursor passes far-left edge of col 0 -> boundary 0
    expect(
      pixelXToFullCoverBoundary(
        gutter - 1,
        0,
        basesPerRow,
        anchor,
        gutter,
        charW,
        basesPerRow,
        groupSize,
        groupGap,
      ),
    ).toBe(0);
  });
});

describe("extendSelectionWithFeatureSpan (Shift+Click multi-feature selection)", () => {
  it("selects the full feature when nothing is selected, then extends across subsequent Shift+Clicked features", () => {
    // 1. Shift+Click Feature 1 (500..1200) with no selection -> selects Feature 1
    const sel1 = extendSelectionWithFeatureSpan(
      null,
      { start: 500, end: 1200, wrapsOrigin: false },
      10000,
      true,
    );
    expect(sel1).toEqual({ start: 500, end: 1200, wrapsOrigin: false });

    // 2. Shift+Click Feature 2 (1500..2200) -> extends to 500..2200
    const sel2 = extendSelectionWithFeatureSpan(
      sel1,
      { start: 1500, end: 2200, wrapsOrigin: false },
      10000,
      true,
    );
    expect(sel2).toEqual({ start: 500, end: 2200, wrapsOrigin: false });

    // 3. Shift+Click Feature 0 (200..450) upstream -> extends to 200..2200
    const sel3 = extendSelectionWithFeatureSpan(
      sel2,
      { start: 200, end: 450, wrapsOrigin: false },
      10000,
      true,
    );
    expect(sel3).toEqual({ start: 200, end: 2200, wrapsOrigin: false });
  });

  it("picks the shorter origin-wrapping arc when Shift+Clicking features across origin 0 on circular plasmids", () => {
    const sel = extendSelectionWithFeatureSpan(
      { start: 9200, end: 9800, wrapsOrigin: false },
      { start: 100, end: 600, wrapsOrigin: false },
      10000,
      true,
    );
    expect(sel).toEqual({ start: 9200, end: 600, wrapsOrigin: true });

    // Linear construct never wraps across origin
    const linSel = extendSelectionWithFeatureSpan(
      { start: 9200, end: 9800, wrapsOrigin: false },
      { start: 100, end: 600, wrapsOrigin: false },
      10000,
      false,
    );
    expect(linSel).toEqual({ start: 100, end: 9800, wrapsOrigin: false });
  });
});
