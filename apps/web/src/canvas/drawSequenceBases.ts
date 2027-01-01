import { snapHairline, traceRoundedRect, withAlpha } from "./theme";
import { complementBase } from "./geometry";
import type { SequenceFrame, SequenceRow } from "./sequence-render-types";

export function drawSequenceBases(frame: SequenceFrame, layout: SequenceRow) {
  const {
    ctx,
    p,
    dpr,
    hover,
    selIntervals,
    searchIntervals,
    stagedIntervals,
    bpToRowX,
  } = frame;
  const { row, rowStartBp, rowEndBp, rowLen, rowTop, rm } = layout;
  const m = frame.table.baseMetrics;
  const t = p.theme;

  // 0b. SnapGene/Benchling-style full-row high-contrast selection highlight band
  // Drawn behind rulers, enzymes, primers, DNA, AA translation, features, and reads
  if (selIntervals.length > 0) {
    const bandTop = rowTop + 2;
    const bandH = Math.max(20, rm.rowHeight - 4);
    const bandFill =
      t.mode === "dark"
        ? "rgba(251, 191, 36, 0.22)"
        : "rgba(251, 191, 36, 0.34)";
    const bandEdge =
      t.mode === "dark"
        ? "rgba(251, 191, 36, 0.45)"
        : "rgba(217, 119, 6, 0.45)";
    for (const [is, ie] of selIntervals) {
      const os = Math.max(rowStartBp, is);
      const oe = Math.min(rowEndBp, ie);
      if (oe <= os) continue;
      const x1 = bpToRowX(os - rowStartBp);
      const x2 = bpToRowX(oe - rowStartBp - 1) + m.charWidth;
      ctx.fillStyle = bandFill;
      ctx.fillRect(x1, bandTop, x2 - x1, bandH);
      ctx.fillStyle = bandEdge;
      ctx.fillRect(x1, bandTop, x2 - x1, 1.5);
    }
  }

  // 1. Coordinate ruler ticks every 10 bp
  if (p.tracks.indices) {
    ctx.font = `400 10.5px ${t.fontMono}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = t.textMuted;
    ctx.strokeStyle = t.ringTick;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let col = 0; col < rowLen; col += 10) {
      const x = bpToRowX(col);
      ctx.fillText(String(rowStartBp + col + 1), x, rowTop + rm.rulerY + 12);
      const tx = snapHairline(x, dpr);
      ctx.moveTo(tx, rowTop + rm.rulerY + 13);
      ctx.lineTo(tx, rowTop + rm.rulerY + 16);
    }
    ctx.stroke();
  }

  // 1b. Search match highlights across bases in this row
  if (searchIntervals.length > 0) {
    const bandTop = rowTop + rm.topStrandY - 1;
    const bandH = p.tracks.complement ? 36 : 19;
    for (const sh of searchIntervals) {
      const os = Math.max(rowStartBp, sh.start);
      const oe = Math.min(rowEndBp, sh.end);
      if (oe <= os) continue;
      const x1 = bpToRowX(os - rowStartBp);
      const x2 = bpToRowX(oe - rowStartBp - 1) + m.charWidth;
      ctx.fillStyle =
        t.mode === "dark"
          ? sh.active
            ? "rgba(245, 158, 11, 0.34)"
            : "rgba(245, 158, 11, 0.22)"
          : sh.active
            ? "rgba(245, 158, 11, 0.38)"
            : "rgba(245, 158, 11, 0.26)";
      ctx.fillRect(x1, bandTop, x2 - x1, bandH);
      ctx.fillStyle = "#F59E0B";
      ctx.fillRect(x1, bandTop + bandH - 1.5, x2 - x1, 1.5);
    }
  }

  // 2b. Inline staged-edit background tint (emerald/amber box for insert/replace, rose tint for delete)
  if (stagedIntervals.length > 0 && p.stagedEdit) {
    const bandTop = rowTop + rm.topStrandY - 2;
    const bandH = p.tracks.complement ? 38 : 21;
    const mode = p.stagedEdit.mode;
    const fillColor =
      mode === "delete"
        ? t.mode === "dark"
          ? "rgba(244, 63, 94, 0.18)"
          : "rgba(244, 63, 94, 0.12)"
        : mode === "replace"
          ? t.mode === "dark"
            ? "rgba(245, 158, 11, 0.20)"
            : "rgba(245, 158, 11, 0.14)"
          : t.mode === "dark"
            ? "rgba(16, 185, 129, 0.20)"
            : "rgba(16, 185, 129, 0.14)";
    for (const [is, ie] of stagedIntervals) {
      const os = Math.max(rowStartBp, is);
      const oe = Math.min(rowEndBp, ie);
      if (oe <= os) continue;
      const x1 = bpToRowX(os - rowStartBp) - 1;
      const x2 = bpToRowX(oe - rowStartBp - 1) + m.charWidth + 1;
      traceRoundedRect(ctx, x1, bandTop, x2 - x1, bandH, 4);
      ctx.fillStyle = fillColor;
      ctx.fill();
    }
  }

  // 3. Hover column crosshair highlight
  if (hover && hover.bp >= rowStartBp && hover.bp < rowEndBp) {
    const hx = bpToRowX(hover.bp - rowStartBp);
    ctx.fillStyle =
      t.mode === "dark" ? "rgba(255, 255, 255, 0.06)" : "rgba(15, 23, 42, 0.05)";
    ctx.fillRect(
      hx,
      rowTop + rm.topStrandY - 1,
      m.charWidth,
      p.tracks.complement ? 36 : 19
    );
  }

  // 4. Top Strand (5' -> 3') & Bottom Strand (3' -> 5') in crisp 13px monospace
  // Supports per-base (A/T/C/G), monochrome, and assembly-fragment provenance coloring
  // with precomputed complement colors — zero per-frame withAlpha() allocations!
  ctx.font = `600 13px ${t.fontMono}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const topBaseMidY = rowTop + rm.topStrandY + 9.5;
  const botBaseMidY = rowTop + rm.bottomStrandY + 8.5;
  const useFragmentColors =
    p.tracks.baseColorScheme === "fragment" && p.fragmentColorSpans.length > 0;
  const useMonochrome = p.tracks.baseColorScheme === "monochrome";

  // First pass: variant background cells + top strand bases
  let topSpanIdx = 0;
  if (useFragmentColors) {
    while (
      topSpanIdx < p.fragmentColorSpans.length &&
      p.fragmentColorSpans[topSpanIdx].end <= rowStartBp
    ) {
      topSpanIdx++;
    }
  }
  for (let col = 0; col < rowLen; col++) {
    const bp = rowStartBp + col;
    const base = p.seq[bp].toUpperCase();
    const cx = bpToRowX(col) + m.charWidth / 2;

    const variant = p.tracks.alignments ? p.variantByPos.get(bp) : undefined;
    if (variant) {
      ctx.fillStyle = withAlpha(t.verificationErr, 0.25);
      ctx.fillRect(cx - m.charWidth / 2, rowTop + rm.topStrandY, m.charWidth, 18);
    }

    if (useMonochrome) {
      ctx.fillStyle = t.textPrimary;
    } else if (useFragmentColors) {
      while (
        topSpanIdx < p.fragmentColorSpans.length &&
        p.fragmentColorSpans[topSpanIdx].end <= bp
      ) {
        topSpanIdx++;
      }
      const sp = p.fragmentColorSpans[topSpanIdx];
      ctx.fillStyle =
        sp && bp >= sp.start && bp < sp.end
          ? sp.topColor
          : t.bases[base as keyof typeof t.bases] ?? t.bases.N;
    } else {
      ctx.fillStyle = t.bases[base as keyof typeof t.bases] ?? t.bases.N;
    }
    ctx.fillText(base, cx, topBaseMidY);
  }

  // Second pass: complement strand (clean precomputed colors, no fillStyle ping-pong)
  if (p.tracks.complement) {
    ctx.font = `500 13px ${t.fontMono}`;
    let botSpanIdx = 0;
    if (useFragmentColors) {
      while (
        botSpanIdx < p.fragmentColorSpans.length &&
        p.fragmentColorSpans[botSpanIdx].end <= rowStartBp
      ) {
        botSpanIdx++;
      }
    } else if (useMonochrome) {
      ctx.fillStyle = p.monoComplementColor;
    }
    for (let col = 0; col < rowLen; col++) {
      const bp = rowStartBp + col;
      const comp = complementBase(p.seq[bp]);
      const cx = bpToRowX(col) + m.charWidth / 2;
      if (useFragmentColors) {
        while (
          botSpanIdx < p.fragmentColorSpans.length &&
          p.fragmentColorSpans[botSpanIdx].end <= bp
        ) {
          botSpanIdx++;
        }
        const sp = p.fragmentColorSpans[botSpanIdx];
        ctx.fillStyle =
          sp && bp >= sp.start && bp < sp.end
            ? sp.bottomColor
            : t.basesComplement[comp as keyof typeof t.basesComplement] ??
              t.basesComplement.N;
      } else if (!useMonochrome) {
        ctx.fillStyle =
          t.basesComplement[comp as keyof typeof t.basesComplement] ??
          t.basesComplement.N;
      }
      ctx.fillText(comp, cx, botBaseMidY);
    }
  }

  // 4b. Inline staged-edit foreground frame (crisp box for insert/replace, horizontal strikethrough for delete)
  if (stagedIntervals.length > 0 && p.stagedEdit) {
    const bandTop = rowTop + rm.topStrandY - 2;
    const bandH = p.tracks.complement ? 38 : 21;
    const mode = p.stagedEdit.mode;
    ctx.save();
    for (const [is, ie] of stagedIntervals) {
      const os = Math.max(rowStartBp, is);
      const oe = Math.min(rowEndBp, ie);
      if (oe <= os) continue;
      const x1 = bpToRowX(os - rowStartBp) - 1;
      const x2 = bpToRowX(oe - rowStartBp - 1) + m.charWidth + 1;

      if (mode === "delete") {
        const delStroke = t.mode === "dark" ? "#FB7185" : "#E11D48";
        // Subtle dashed rose outline around targeted span
        traceRoundedRect(ctx, x1, bandTop, x2 - x1, bandH, 4);
        ctx.strokeStyle = withAlpha(delStroke, 0.7);
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 2]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Crisp horizontal strikethrough through top & complement strand bases
        ctx.strokeStyle = delStroke;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        const topStrikeY = snapHairline(topBaseMidY, dpr);
        ctx.moveTo(x1 + 1, topStrikeY);
        ctx.lineTo(x2 - 1, topStrikeY);
        if (p.tracks.complement) {
          const botStrikeY = snapHairline(botBaseMidY, dpr);
          ctx.moveTo(x1 + 1, botStrikeY);
          ctx.lineTo(x2 - 1, botStrikeY);
        }
        ctx.stroke();
      } else {
        const boxStroke =
          mode === "replace"
            ? t.mode === "dark"
              ? "#FBBF24"
              : "#D97706"
            : t.mode === "dark"
              ? "#34D399"
              : "#059669";
        traceRoundedRect(ctx, x1, bandTop, x2 - x1, bandH, 4);
        ctx.strokeStyle = boxStroke;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}
