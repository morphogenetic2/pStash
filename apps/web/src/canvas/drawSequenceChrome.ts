/**
 * Viewport-level "chrome" painted on top of the sequence rows: the custom
 * vertical scrollbar and the hover tooltip. Both draw in logical (zoomed) canvas
 * coordinates, after all row passes have run.
 */

import { getLinearFeatureSpans, formatBp } from "./geometry";
import {
  type getCanvasTheme,
  drawCanvasTooltip,
  getFeatureColor,
  traceRoundedRect,
  withAlpha,
} from "./theme";
import type { HoverInfo } from "./sequence-render-types";

type CanvasTheme = ReturnType<typeof getCanvasTheme>;

/** Thumb hit rect + track geometry consumed by pointer handlers for scrollbar drags. */
export interface SequenceScrollbarThumb {
  x: number;
  y: number;
  w: number;
  h: number;
  trackY: number;
  trackH: number;
  maxScroll: number;
}

export interface SequenceScrollbarParams {
  width: number;
  height: number;
  totalHeight: number;
  scrollTop: number;
  maxScroll: number;
  dragging: boolean;
  hovered: boolean;
}

/**
 * Paints the interactive custom vertical scrollbar (hover highlight + drag state).
 * Returns the thumb hit rect, or null when the content fits and no scrollbar is drawn.
 */
export function drawSequenceScrollbar(
  ctx: CanvasRenderingContext2D,
  t: CanvasTheme,
  { width, height, totalHeight, scrollTop, maxScroll, dragging, hovered }: SequenceScrollbarParams
): SequenceScrollbarThumb | null {
  if (maxScroll <= 0) return null;

  const trackX = width - 10;
  const trackY = 6;
  const trackH = Math.max(24, height - 12);
  const thumbH = Math.max(28, (height / totalHeight) * trackH);
  const thumbY = trackY + (scrollTop / maxScroll) * (trackH - thumbH);
  const sbActive = dragging || hovered;

  traceRoundedRect(ctx, trackX, trackY, 6, trackH, 3);
  ctx.fillStyle =
    t.mode === "dark"
      ? sbActive
        ? "rgba(148, 163, 184, 0.18)"
        : "rgba(148, 163, 184, 0.10)"
      : sbActive
        ? "rgba(15, 23, 42, 0.14)"
        : "rgba(15, 23, 42, 0.08)";
  ctx.fill();

  traceRoundedRect(ctx, trackX, thumbY, 6, thumbH, 3);
  ctx.fillStyle = dragging
    ? t.selectionStroke
    : hovered
      ? withAlpha(t.selectionStroke, 0.78)
      : t.mode === "dark"
        ? "rgba(148, 163, 184, 0.44)"
        : "rgba(15, 23, 42, 0.32)";
  ctx.fill();

  return {
    x: trackX - 4,
    y: thumbY,
    w: 14,
    h: thumbH,
    trackY,
    trackH,
    maxScroll,
  };
}

/** Paints the hover tooltip for the hovered cut site, feature, primer, or read variant. */
export function drawSequenceHoverTooltip(
  ctx: CanvasRenderingContext2D,
  t: CanvasTheme,
  width: number,
  height: number,
  hover: HoverInfo,
  seq: string,
  seqLength: number
): void {
  if (hover.site) {
    const s = hover.site;
    const lines = [
      `${s.recognitionSeq} · cut ${s.topCut + 1}/${s.bottomCut + 1}`,
      `${s.overhang.type.replace("_", "' ")}${s.overhang.sequence ? ` overhang: ${s.overhang.sequence}` : " (blunt)"}`,
    ];
    if (s.methylationBlocked) {
      lines.push(`⚠ Blocked (${s.methylationWarnings.join(", ").toUpperCase()})`);
    }
    drawCanvasTooltip(
      ctx,
      t,
      width,
      height,
      hover.x,
      hover.y,
      s.methylationBlocked ? `${s.enzymeName}*` : s.enzymeName,
      lines,
      s.methylationBlocked ? t.enzymeBlocked : t.selectionStroke
    );
  } else if (hover.feature) {
    const f = hover.feature;
    const spans = getLinearFeatureSpans(f, seqLength);
    const totalLen = spans.reduce((acc, s) => acc + (s.end - s.start), 0);
    drawCanvasTooltip(
      ctx,
      t,
      width,
      height,
      hover.x,
      hover.y,
      f.name,
      [
        `${f.type} · ${f.strand === 1 ? "5'→3'" : f.strand === -1 ? "3'←5'" : "·"} · ${formatBp(totalLen)}`,
        `Pos ${(hover.bp + 1).toLocaleString()} (${seq[hover.bp]?.toUpperCase() ?? ""})`,
      ],
      getFeatureColor(f, t)
    );
  } else if (hover.primer) {
    const pr = hover.primer;
    const pi = hover.primerItem;
    const strand = pi?.strand ?? pr.strand;
    const bStart = pi?.bindingStart ?? pr.start;
    const bEnd = pi?.bindingEnd ?? pr.end;
    const annealLen =
      pi?.annealingLength ?? (bEnd >= bStart ? bEnd - bStart : seqLength - bStart + bEnd);
    const tailLen = pi?.tailLength ?? pr.tailLength ?? 0;
    const threePrimeTailLen = pi?.threePrimeTailLength ?? 0;
    const mismatches = pi?.totalMismatches ?? 0;
    const tm = pi?.tm ?? pr.tm;
    const title =
      pi?.bindingKind === "5prime_only"
        ? `${pr.name} (5'-only site)`
        : pi?.isSecondarySite
          ? `${pr.name} (secondary site)`
          : pr.name;
    const lines: string[] = [
      `${strand === 1 ? "Fwd (+)" : "Rev (−)"} · ${(bStart + 1).toLocaleString()}..${bEnd.toLocaleString()} · ${annealLen} bp annealed`,
    ];
    const detailParts: string[] = [];
    if (tailLen > 0) detailParts.push(`5' overhang: ${tailLen} nt`);
    if (threePrimeTailLen > 0) detailParts.push(`3' overhang: ${threePrimeTailLen} nt`);
    if (mismatches > 0) detailParts.push(`mismatches: ${mismatches}`);
    if (detailParts.length > 0) {
      lines.push(detailParts.join(" · "));
    }
    lines.push(
      tm !== undefined
        ? `Tm ${tm.toFixed(1)}°C · ${pr.sequence.length} nt`
        : `${pr.sequence.length} nt`
    );
    lines.push("Double-click to edit in Primers panel");
    drawCanvasTooltip(
      ctx,
      t,
      width,
      height,
      hover.x,
      hover.y,
      title,
      lines,
      pr.color || t.primerDefault
    );
  } else if (hover.variant) {
    const v = hover.variant;
    drawCanvasTooltip(
      ctx,
      t,
      width,
      height,
      hover.x,
      hover.y,
      `${v.type.toUpperCase()} at bp ${v.refPos + 1}`,
      [
        `${v.refBase} → ${v.readBase} · ${v.impact}${v.aaChange ? ` (${v.aaChange})` : ""}`,
        v.quality !== undefined ? `Phred Q${v.quality}` : v.featureName ?? "Reference diff",
      ],
      t.verificationErr
    );
  }
}
