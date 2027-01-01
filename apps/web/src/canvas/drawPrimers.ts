import {
  getRelativeLuminance,
  snapHairline,
  traceRoundedRect,
  truncateTextWithEllipsis,
  withAlpha,
} from "./theme";
import type { SequenceFrame, SequenceRow } from "./sequence-render-types";

export function drawPrimers(frame: SequenceFrame, layout: SequenceRow) {
  const { ctx, p, table, width, dpr, hover, bpToRowX, primerHits } = frame;
  const { row, rowStartBp, rowEndBp, rowLen, rowTop, rm } = layout;
  const m = table.baseMetrics;
  const t = p.theme;

  // 8. Lane-Packed Base-Aligned Primers (forward above sequence, reverse below with bottom title; elevated mismatches, 5'/3' overhang tails, secondary sites)
  if (rm.forwardPrimerLaneCount > 0 || rm.primerLaneCount > 0) {
    const leftBound = m.gutterWidth + 2;
    const rightBound = width - 16;
    const rowFwdLaneMap = table.rowForwardPrimerLaneMaps[row];
    const rowRevLaneMap = table.rowReversePrimerLaneMaps[row];

    const drawOverhangTail = (
      bases: string,
      anchorX: number,
      dir: -1 | 1,
      lineY: number,
      baseY: number,
      overhangColor: string,
      dashedConnector: boolean,
      isReverse: boolean
    ): { minX: number; maxX: number; clippedAll: boolean } => {
      if (!bases) return { minX: anchorX, maxX: anchorX, clippedAll: false };
      const overhangBaseY = isReverse ? baseY + 5 : baseY - 5;
      const overhangLineY = isReverse ? overhangBaseY - 6 : overhangBaseY + 6;
      const riseDx = 5;
      const startX = anchorX + dir * riseDx;
      const availW = dir === -1 ? startX - leftBound : rightBound - startX;

      ctx.save();
      if (availW < 10) {
        const stubX =
          dir === -1
            ? Math.max(m.gutterWidth - 2, anchorX - 3)
            : Math.min(rightBound, anchorX + 3);
        ctx.strokeStyle = overhangColor;
        ctx.lineWidth = 1.25;
        if (dashedConnector) ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(anchorX, lineY);
        ctx.lineTo(stubX, overhangLineY);
        ctx.stroke();
        ctx.restore();
        return { minX: Math.min(anchorX, stubX), maxX: Math.max(anchorX, stubX), clippedAll: true };
      }

      const baseFont = `italic 500 10.5px ${t.fontMono}`;
      const badgeFont = `italic 500 9.5px ${t.fontMono}`;
      const fullW = bases.length * m.charWidth;

      let fitCount = bases.length;
      let hiddenCount = 0;
      let badge = "";
      let badgeW = 0;

      if (fullW > availW) {
        ctx.font = badgeFont;
        fitCount = Math.max(0, Math.floor(availW / m.charWidth));
        hiddenCount = bases.length - fitCount;
        badge = `…+${hiddenCount}`;
        badgeW = ctx.measureText(badge).width + 3;
        while (fitCount > 0 && fitCount * m.charWidth + badgeW > availW) {
          fitCount--;
          hiddenCount = bases.length - fitCount;
          badge = `…+${hiddenCount}`;
          badgeW = ctx.measureText(badge).width + 3;
        }
        if (fitCount === 0 && badgeW > availW) {
          const stubX =
            dir === -1
              ? Math.max(m.gutterWidth - 2, anchorX - 3)
              : Math.min(rightBound, anchorX + 3);
          ctx.strokeStyle = overhangColor;
          ctx.lineWidth = 1.25;
          if (dashedConnector) ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(anchorX, lineY);
          ctx.lineTo(stubX, overhangLineY);
          ctx.stroke();
          ctx.restore();
          return { minX: Math.min(anchorX, stubX), maxX: Math.max(anchorX, stubX), clippedAll: true };
        }
      }

      const totalSpanW = fitCount * m.charWidth + badgeW;
      const endX =
        dir === -1
          ? Math.max(leftBound, startX - totalSpanW)
          : Math.min(rightBound, startX + totalSpanW);

      // Angled connector rising from the binding bar end to the elevated overhang baseline
      ctx.strokeStyle = overhangColor;
      ctx.lineWidth = 1.25;
      ctx.setLineDash(dashedConnector ? [2, 2] : []);
      ctx.beginPath();
      ctx.moveTo(anchorX, lineY);
      ctx.lineTo(startX, overhangLineY);
      ctx.stroke();

      // Subtle dashed underline beneath the unpaired overhang bases
      ctx.strokeStyle = withAlpha(overhangColor, 0.72);
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(startX, snapHairline(overhangLineY, dpr));
      ctx.lineTo(endX, snapHairline(overhangLineY, dpr));
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw unpaired overhang letters elevated by 5 px
      ctx.font = baseFont;
      ctx.fillStyle = overhangColor;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      if (dir === -1) {
        for (let i = 0; i < fitCount; i++) {
          const ch = bases[bases.length - 1 - i];
          const bx = startX - (i + 0.5) * m.charWidth;
          ctx.fillText(ch, bx, overhangBaseY);
        }
        if (hiddenCount > 0) {
          ctx.font = badgeFont;
          ctx.textAlign = "right";
          ctx.fillText(badge, startX - fitCount * m.charWidth - 1.5, overhangBaseY);
        }
      } else {
        for (let i = 0; i < fitCount; i++) {
          const ch = bases[i];
          const bx = startX + (i + 0.5) * m.charWidth;
          ctx.fillText(ch, bx, overhangBaseY);
        }
        if (hiddenCount > 0) {
          ctx.font = badgeFont;
          ctx.textAlign = "left";
          ctx.fillText(badge, startX + fitCount * m.charWidth + 1.5, overhangBaseY);
        }
      }

      ctx.restore();
      return {
        minX: Math.min(anchorX, endX),
        maxX: Math.max(anchorX, endX),
        clippedAll: false,
      };
    };

    for (const item of p.precomputedPrimers.items) {
      if (item.end <= rowStartBp || item.start >= rowEndBp) continue;
      const isReverse = item.strand === -1;
      const laneMap = isReverse ? rowRevLaneMap : rowFwdLaneMap;
      const lane = laneMap ? laneMap.get(item.lane) : item.lane;
      if (lane === undefined) continue;

      const pr = item.primer;
      const sCol = Math.max(0, item.start - rowStartBp);
      const eCol = Math.min(rowLen, item.end - rowStartBp);
      const x1 = bpToRowX(sCol);
      const x2 = bpToRowX(Math.max(sCol, eCol - 1)) + m.charWidth;
      const laneTop = isReverse
        ? rowTop + rm.primerY + lane * rm.primerLaneH
        : rowTop + rm.forwardPrimerY + lane * rm.primerLaneH;
      // Forward primer sits above DNA: title on top -> bases -> arrow line closest to DNA.
      // Reverse primer sits below features: arrow line on top -> bases -> title below sequence.
      const labelY = isReverse ? laneTop + 30.5 : laneTop + 5.5;
      const baseY = isReverse ? laneTop + 14.5 : laneTop + 23;
      const lineY = isReverse ? laneTop + 5.5 : laneTop + 31;

      const rawColor = pr.color || t.primerDefault;
      const isSecondary = Boolean(item.isSecondarySite);
      const isFivePrimeOnly = item.bindingKind === "5prime_only";
      const isHovered = hover?.primerItem
        ? hover.primerItem.bindingId === item.bindingId
        : hover?.primer?.id === pr.id;

      const strokeColor = isSecondary
        ? withAlpha(rawColor, isHovered ? 0.96 : 0.78)
        : rawColor;
      const rawLum = getRelativeLuminance(rawColor);
      const legibleBaseColor =
        (t.mode === "dark" && rawLum < 0.12) || (t.mode === "light" && rawLum > 0.65)
          ? t.textPrimary
          : rawColor;
      const matchedBaseColor = isSecondary
        ? withAlpha(legibleBaseColor, isHovered ? 0.96 : 0.8)
        : legibleBaseColor;

      let hitX1 = x1;
      let hitX2 = x2;

      ctx.save();

      // 8a. Directional arrow backbone line (solid for 3prime, dashed for 5prime_only)
      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = strokeColor;
      ctx.lineWidth = isHovered ? 2.2 : 1.5;
      ctx.setLineDash(isFivePrimeOnly ? [4, 3] : []);
      ctx.beginPath();
      ctx.moveTo(x1, lineY);
      ctx.lineTo(x2, lineY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Crisp 3' arrowhead
      if (item.strand === 1 && item.isEndSegment && item.end <= rowEndBp) {
        ctx.beginPath();
        ctx.moveTo(x2, lineY);
        ctx.lineTo(x2 - 6, lineY - 3.5);
        ctx.lineTo(x2 - 6, lineY + 3.5);
        ctx.closePath();
        ctx.fill();
      } else if (item.strand === -1 && item.isStartSegment && item.start >= rowStartBp) {
        ctx.beginPath();
        ctx.moveTo(x1, lineY);
        ctx.lineTo(x1 + 6, lineY - 3.5);
        ctx.lineTo(x1 + 6, lineY + 3.5);
        ctx.closePath();
        ctx.fill();
      }

      // 8b. Elevated 5' overhang tail bases (when segment contains the 5' end)
      let overhangClippedHint = "";
      if (item.tailLength > 0 && item.overhangBases.length > 0) {
        const fiveAtStart =
          item.strand === 1 && item.isStartSegment && item.start >= rowStartBp;
        const fiveAtEnd =
          item.strand === -1 && item.isEndSegment && item.end <= rowEndBp;
        if (fiveAtStart) {
          const res = drawOverhangTail(
            item.overhangBases,
            x1,
            -1,
            lineY,
            baseY,
            t.primerFlap,
            false,
            isReverse
          );
          hitX1 = Math.min(hitX1, res.minX);
          if (res.clippedAll) overhangClippedHint = ` (+${item.tailLength}nt 5')`;
        } else if (fiveAtEnd) {
          const res = drawOverhangTail(
            item.overhangBases,
            x2,
            1,
            lineY,
            baseY,
            t.primerFlap,
            false,
            isReverse
          );
          hitX2 = Math.max(hitX2, res.maxX);
          if (res.clippedAll) overhangClippedHint = ` (+${item.tailLength}nt 5')`;
        }
      }

      // 8c. Elevated 3' overhang tail bases (5'-only sites or 3'-tailed oligos)
      if (
        item.threePrimeTailLength > 0 &&
        item.threePrimeOverhangBases &&
        item.threePrimeOverhangBases.length > 0
      ) {
        const threeAtEnd =
          item.strand === 1 && item.isEndSegment && item.end <= rowEndBp;
        const threeAtStart =
          item.strand === -1 && item.isStartSegment && item.start >= rowStartBp;
        const threePrimeColor = withAlpha(t.primerFlap, 0.82);
        if (threeAtEnd) {
          const res = drawOverhangTail(
            item.threePrimeOverhangBases,
            x2,
            1,
            lineY,
            baseY,
            threePrimeColor,
            true,
            isReverse
          );
          hitX2 = Math.max(hitX2, res.maxX);
          if (res.clippedAll && !overhangClippedHint) {
            overhangClippedHint = ` (+${item.threePrimeTailLength}nt 3')`;
          }
        } else if (threeAtStart) {
          const res = drawOverhangTail(
            item.threePrimeOverhangBases,
            x1,
            -1,
            lineY,
            baseY,
            threePrimeColor,
            true,
            isReverse
          );
          hitX1 = Math.min(hitX1, res.minX);
          if (res.clippedAll && !overhangClippedHint) {
            overhangClippedHint = ` (+${item.threePrimeTailLength}nt 3')`;
          }
        }
      }

      // 8d. Every annealed primer base letter aligned to its DNA column
      const overlapStart = Math.max(item.start, rowStartBp);
      const overlapEnd = Math.min(item.end, rowEndBp);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      // Pass 1: matched bases on annealed baseline
      ctx.font = `500 10.5px ${t.fontMono}`;
      ctx.fillStyle = matchedBaseColor;
      for (let bp = overlapStart; bp < overlapEnd; bp++) {
        if (item.mismatchBps.has(bp)) continue;
        const ch = item.displayAnnealBases[bp - item.start];
        if (!ch) continue;
        const cx = bpToRowX(bp - rowStartBp) + m.charWidth / 2;
        ctx.fillText(ch, cx, baseY);
      }

      // Pass 2: mismatched bases offset away from DNA with translucent pill & vertical tick
      if (item.mismatchBps.size > 0) {
        const mismatchY = isReverse ? baseY + 4.5 : baseY - 4.5;
        const pillFill = withAlpha(t.verificationErr, t.mode === "dark" ? 0.24 : 0.16);
        const tickStroke = withAlpha(t.verificationErr, 0.72);
        for (let bp = overlapStart; bp < overlapEnd; bp++) {
          if (!item.mismatchBps.has(bp)) continue;
          const ch = item.displayAnnealBases[bp - item.start];
          if (!ch) continue;
          const cx = bpToRowX(bp - rowStartBp) + m.charWidth / 2;

          traceRoundedRect(
            ctx,
            cx - m.charWidth / 2 + 0.5,
            mismatchY - 5.5,
            m.charWidth - 1,
            11,
            2.5
          );
          ctx.fillStyle = pillFill;
          ctx.fill();

          ctx.strokeStyle = tickStroke;
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (isReverse) {
            ctx.moveTo(snapHairline(cx, dpr), mismatchY - 5.5);
            ctx.lineTo(snapHairline(cx, dpr), lineY + 0.5);
          } else {
            ctx.moveTo(snapHairline(cx, dpr), mismatchY + 5.5);
            ctx.lineTo(snapHairline(cx, dpr), lineY - 0.5);
          }
          ctx.stroke();

          ctx.font = `600 10.5px ${t.fontMono}`;
          ctx.fillStyle = t.verificationErr;
          ctx.fillText(ch, cx, mismatchY);
        }
      }

      // 8e. Subtle primer name + direction + optional 5'-only / Tm tag (top for forward, bottom for reverse)
      ctx.font = `${isHovered ? 600 : 500} 10px ${t.fontMono}`;
      ctx.fillStyle = isSecondary
        ? withAlpha(legibleBaseColor, isHovered ? 0.96 : 0.8)
        : legibleBaseColor;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const nameBudget = Math.max(16, x2 - x1 - 6);
      const dirGlyph = item.strand === 1 ? "→" : "←";
      const kindTag = isFivePrimeOnly ? " 5'-only" : "";
      const tmTag = item.tm !== undefined ? ` · ${item.tm.toFixed(1)}°C` : "";
      const baseLabel = `${dirGlyph} ${pr.name}${kindTag}`;
      const fullLabel = `${baseLabel}${overhangClippedHint}${tmTag}`;
      const medLabel = `${baseLabel}${overhangClippedHint}`;
      let labelText: string;
      if (ctx.measureText(fullLabel).width <= nameBudget) {
        labelText = fullLabel;
      } else if (ctx.measureText(medLabel).width <= nameBudget) {
        labelText = medLabel;
      } else {
        labelText = truncateTextWithEllipsis(ctx, baseLabel, nameBudget);
      }
      ctx.fillText(labelText, x1 + 3, labelY);

      ctx.restore();

      primerHits.push({
        id: item.id,
        x: hitX1,
        y: laneTop,
        width: Math.max(12, hitX2 - hitX1),
        height: rm.primerLaneH,
        data: item,
      });
    }
  }
}
