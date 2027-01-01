import {
  getContrastTextColor,
  traceRoundedRect,
  truncateTextWithEllipsis,
  withAlpha,
} from "./theme";
import type { SequenceFrame, SequenceRow } from "./sequence-render-types";

export function drawAlignments(frame: SequenceFrame, layout: SequenceRow) {
  const { ctx, p, table, width, bpToRowX } = frame;
  const { row, rowStartBp, rowEndBp, rowLen, rowTop, rm } = layout;
  const m = table.baseMetrics;
  const t = p.theme;

  // 9. Alignment / Verification Read Tracks (fixed origin-wrapping segments + >=10.5px text + WCAG mismatch fill!)
  if (rm.alignmentLaneCount > 0) {
    const rowAlnIndices = table.rowAlignmentIndices[row];
    const recs = rowAlnIndices
      ? rowAlnIndices.map((idx) => p.activeAlignments[idx])
      : p.activeAlignments.slice(0, rm.alignmentLaneCount);
    recs.forEach((rec, laneIdx) => {
      const segs: Array<[number, number]> = rec.wrapsOrigin
        ? [
            [rec.refStart, p.seqLength],
            [0, rec.refEnd],
          ]
        : [[rec.refStart, rec.refEnd]];

      const y = rowTop + rm.alignmentY + laneIdx * rm.alignmentLaneH;
      const h = rm.alignmentLaneH - 3;

      for (const [segStart, segEnd] of segs) {
        if (segEnd <= rowStartBp || segStart >= rowEndBp) continue;
        const sCol = Math.max(0, segStart - rowStartBp);
        const eCol = Math.min(rowLen, segEnd - rowStartBp);
        if (eCol <= sCol) continue;

        const x1 = bpToRowX(sCol);
        const x2 = bpToRowX(Math.max(sCol, eCol - 1)) + m.charWidth;

        traceRoundedRect(ctx, x1, y, Math.max(6, x2 - x1), h, 3);
        ctx.fillStyle = withAlpha(
          rec.passed ? t.verificationOk : t.verificationWarn,
          t.mode === "dark" ? 0.22 : 0.16
        );
        ctx.fill();
        ctx.strokeStyle = withAlpha(
          rec.passed ? t.verificationOk : t.verificationWarn,
          0.55
        );
        ctx.lineWidth = 0.9;
        ctx.stroke();

        if (laneIdx === 0 || sCol === 0) {
          ctx.font = `500 10.5px ${t.fontMono}`;
          ctx.fillStyle = rec.passed ? t.verificationOk : t.verificationWarn;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          const readText = `${rec.readName} (${rec.identityPercent.toFixed(1)}%)`;
          const avail = Math.max(0, x2 - x1 - 10);
          if (avail >= 24) {
            ctx.fillText(
              truncateTextWithEllipsis(ctx, readText, avail),
              x1 + 5,
              y + h / 2 + 0.5
            );
          }
        }
      }

      // SNP / Indel diffs on this read + translated AA mutation badge when inside a coding feature
      for (const v of rec.variants) {
        if (v.refPos < rowStartBp || v.refPos >= rowEndBp) continue;
        const vx = bpToRowX(v.refPos - rowStartBp);
        const isSilent = v.impact === "silent";
        const vColor =
          isSilent
            ? t.verificationOk
            : v.type === "deletion"
              ? t.verificationWarn
              : v.type === "insertion"
                ? "#7C3AED"
                : t.mismatchFill;
        ctx.fillStyle = vColor;
        ctx.fillRect(vx, y, m.charWidth, h);
        ctx.font = `700 10.5px ${t.fontMono}`;
        ctx.fillStyle = getContrastTextColor(vColor);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const glyph = v.type === "deletion" ? "−" : v.readBase.slice(0, 1) || "*";
        ctx.fillText(glyph, vx + m.charWidth / 2, y + h / 2 + 0.5);

        if (v.aaChange) {
          const aaLabel = v.aaChange;
          ctx.font = `700 10px ${t.fontMono}`;
          const padX = 4;
          const pillW = ctx.measureText(aaLabel).width + padX * 2;
          const pillX = vx + m.charWidth + 2;
          const maxPillRight = width - 16;
          if (pillX + pillW <= maxPillRight) {
            const pillBg = isSilent
              ? withAlpha(t.verificationOk, t.mode === "dark" ? 0.3 : 0.2)
              : withAlpha(vColor, t.mode === "dark" ? 0.85 : 0.9);
            traceRoundedRect(ctx, pillX, y + 0.5, pillW, h - 1, 3);
            ctx.fillStyle = pillBg;
            ctx.fill();
            ctx.fillStyle = isSilent
              ? t.mode === "dark"
                ? "#A7F3D0"
                : "#065F46"
              : getContrastTextColor(vColor);
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillText(aaLabel, pillX + padX, y + h / 2 + 0.5);
          }
        }
      }
    });
  }
}
