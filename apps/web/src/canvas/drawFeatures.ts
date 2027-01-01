import { type Feature } from "@pstash/bio-core";
import {
  getContrastTextColor,
  getFeatureColor,
  getFeatureDefaultStroke,
  getRelativeLuminance,
  traceRoundedRect,
  truncateTextWithEllipsis,
  withAlpha,
} from "./theme";
import type { SequenceFrame, SequenceRow } from "./sequence-render-types";

export function drawFeatures(frame: SequenceFrame, layout: SequenceRow) {
  const { ctx, p, table, width, hover, bpToRowX, featureHits } = frame;
  const { row, rowStartBp, rowEndBp, rowLen, rowTop, rm } = layout;
  const m = table.baseMetrics;
  const t = p.theme;

  // 7. Feature Bars & Directional Arrows (with hover highlight + WCAG contrast text + ellipsis!)
  if (rm.featureLaneCount > 0) {
    const rowFeatLaneMap = table.rowFeatureLaneMaps[row];
    for (const item of p.packedFeatures.items) {
      if (item.end <= rowStartBp || item.start >= rowEndBp) continue;
      const lane = rowFeatLaneMap ? rowFeatLaneMap.get(item.lane) : item.lane;
      if (lane === undefined || lane >= rm.featureLaneCount) continue;

      const feat = item.data;
      const sCol = Math.max(0, item.start - rowStartBp);
      const eCol = Math.min(rowLen, item.end - rowStartBp);
      const rawX1 = bpToRowX(sCol);
      const rawX2 = bpToRowX(Math.max(sCol, eCol - 1)) + m.charWidth;
      const rawW = rawX2 - rawX1;
      // Crisp 0.5px boundary inset on true start/end edges so touching features on the same lane stay visually distinct
      const insetLeft = item.start >= rowStartBp && rawW > 6 ? 0.5 : 0;
      const insetRight = item.end <= rowEndBp && rawW > 6 ? 0.5 : 0;
      const x1 = rawX1 + insetLeft;
      const w = Math.max(4, rawW - insetLeft - insetRight);
      const y = rowTop + rm.featureY + lane * rm.featureLaneH;
      const h = rm.featureLaneH - 3;
      const color = getFeatureColor(feat, t);
      const isSelected = p.selectedFeatureId === feat.id;
      const isHovered = hover?.feature?.id === feat.id;

      const hasLeftTip = feat.strand === -1 && item.start >= rowStartBp;
      const hasRightTip = feat.strand === 1 && item.end <= rowEndBp;
      const head = Math.min(8, w * 0.35);

      ctx.save();
      ctx.beginPath();
      if (hasRightTip) {
        ctx.moveTo(x1, y);
        ctx.lineTo(x1 + w - head, y);
        ctx.lineTo(x1 + w, y + h / 2);
        ctx.lineTo(x1 + w - head, y + h);
        ctx.lineTo(x1, y + h);
        ctx.closePath();
      } else if (hasLeftTip) {
        ctx.moveTo(x1 + head, y);
        ctx.lineTo(x1 + w, y);
        ctx.lineTo(x1 + w, y + h);
        ctx.lineTo(x1 + head, y + h);
        ctx.lineTo(x1, y + h / 2);
        ctx.closePath();
      } else {
        traceRoundedRect(ctx, x1, y, w, h, 3);
      }

      ctx.fillStyle = withAlpha(
        color,
        isSelected ? 0.98 : isHovered ? 0.95 : t.mode === "dark" ? 0.84 : 0.9
      );
      ctx.fill();
      if (isSelected || isHovered) {
        ctx.strokeStyle = isSelected
          ? t.mode === "dark"
            ? "#FFFFFF"
            : "#0F172A"
          : t.hoverGlow;
        ctx.lineWidth = isSelected ? 1.6 : 1.25;
        ctx.stroke();
      } else if (t.mode === "light" || getRelativeLuminance(color) < 0.05) {
        ctx.strokeStyle = getFeatureDefaultStroke(color, t.mode);
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      if (w >= 28) {
        ctx.font = `600 10.5px ${t.fontSans}`;
        ctx.fillStyle = getContrastTextColor(color);
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const textStartX = x1 + (hasLeftTip ? head + 4 : 6);
        const textBudget = Math.max(0, w - (hasLeftTip ? head : 0) - (hasRightTip ? head : 0) - 10);
        if (textBudget >= 14) {
          ctx.fillText(
            truncateTextWithEllipsis(ctx, feat.label || feat.name, textBudget),
            textStartX,
            y + h / 2 + 0.5
          );
        }
      }
      ctx.restore();

      featureHits.push({ id: feat.id, x: x1, y, width: w, height: h, data: feat });
    }
  }
}
