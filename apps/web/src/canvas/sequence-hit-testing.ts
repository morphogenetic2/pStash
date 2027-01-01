import { findRowAtY, type RowLayoutTable } from "./adaptive-row-layout";
import { colToPixelX, pixelXToCol, pixelXToFullCoverBoundary, rowColToBp } from "./geometry";

// x and y are logical canvas pixels, with vertical scrolling already applied.
export function pointToBp(
  table: RowLayoutTable,
  len: number,
  x: number,
  y: number,
): number {
  const m = table.baseMetrics;
  const basesPerRow = table.basesPerRow;
  const row = findRowAtY(table.offsets, y);
  const col = pixelXToCol(
    x,
    m.gutterWidth,
    m.charWidth,
    basesPerRow,
    m.groupSize,
    m.groupGapPx
  );
  return rowColToBp(row, col, basesPerRow, len);
}

export function pointToCaretBp(
  table: RowLayoutTable,
  len: number,
  x: number,
  y: number,
): number {
  if (len <= 0) return 0;
  const m = table.baseMetrics;
  const basesPerRow = table.basesPerRow;
  const row = findRowAtY(table.offsets, y);
  const rowStart = row * basesPerRow;
  if (rowStart >= len) return len;
  const rowLen = Math.min(basesPerRow, len - rowStart);
  const lastRightX =
    colToPixelX(rowLen - 1, m.gutterWidth, m.charWidth, m.groupSize, m.groupGapPx) +
    m.charWidth;
  if (x >= lastRightX - m.charWidth * 0.5) {
    return rowStart + rowLen;
  }
  const col = pixelXToCol(
    x,
    m.gutterWidth,
    m.charWidth,
    basesPerRow,
    m.groupSize,
    m.groupGapPx
  );
  const baseX = colToPixelX(col, m.gutterWidth, m.charWidth, m.groupSize, m.groupGapPx);
  const offset = x >= baseX + m.charWidth * 0.5 ? col + 1 : col;
  return Math.max(0, Math.min(len, rowStart + Math.min(rowLen, offset)));
}

export function pointToDragBoundary(
  table: RowLayoutTable,
  len: number,
  x: number,
  y: number,
  anchorBoundary: number,
): number {
  if (len <= 0) return 0;
  const m = table.baseMetrics;
  const basesPerRow = table.basesPerRow;
  const row = findRowAtY(table.offsets, y);
  const rowStart = row * basesPerRow;
  if (rowStart >= len) return len;
  const rowLen = Math.min(basesPerRow, len - rowStart);
  return pixelXToFullCoverBoundary(
    x,
    rowStart,
    rowLen,
    anchorBoundary,
    m.gutterWidth,
    m.charWidth,
    basesPerRow,
    m.groupSize,
    m.groupGapPx
  );
}
