import { snapHairline, traceRoundedRect, withAlpha } from "./theme";
import { lowerBoundCutSites } from "./sequence-cut-sites";
import type { SequenceFrame, SequenceRow } from "./sequence-render-types";

export function drawCutSites(frame: SequenceFrame, layout: SequenceRow) {
  const { ctx, p, table, width, dpr, hover, bpToRowX, enzymeHits } = frame;
  const { row, rowStartBp, rowEndBp, rowLen, rowTop, rm } = layout;
  const m = frame.table.baseMetrics;
  const t = p.theme;

  // 5. Restriction Enzyme Cleavage Glyphs (binary-searched + row-wrapping split brackets + deduplicated pills!)
  if (p.tracks.enzymes && p.indexedCutSites.length > 0) {
    const placedPills: Array<{ x1: number; x2: number; y: number }> = [];
    const rowFwdPrimerBounds: Array<{ x1: number; x2: number; topY: number }> = [];
    if (rm.forwardPrimerLaneCount > 0 && rm.enzymeHeight > 0) {
      const rowFwdLaneMap = table.rowForwardPrimerLaneMaps[row];
      for (const item of p.precomputedPrimers.items) {
        if (item.strand !== 1) continue;
        if (item.end <= rowStartBp || item.start >= rowEndBp) continue;
        const lane = rowFwdLaneMap ? rowFwdLaneMap.get(item.lane) : item.lane;
        if (lane === undefined || lane >= rm.forwardPrimerLaneCount) continue;
        const psCol = Math.max(0, item.start - rowStartBp);
        const peCol = Math.min(rowLen, item.end - rowStartBp);
        let fx1 = bpToRowX(psCol);
        let fx2 = bpToRowX(Math.max(psCol, peCol - 1)) + m.charWidth;
        if (item.tailLength > 0 && item.isStartSegment && item.start >= rowStartBp) {
          fx1 = Math.max(m.gutterWidth, fx1 - item.tailLength * m.charWidth - 10);
        }
        if (item.threePrimeTailLength > 0 && item.isEndSegment && item.end <= rowEndBp) {
          fx2 = Math.min(width - 16, fx2 + item.threePrimeTailLength * m.charWidth + 10);
        }
        const titlePadW = (item.primer.name.length + 4) * 6.5;
        fx2 = Math.max(fx2, fx1 + titlePadW);
        const laneTop = rowTop + rm.forwardPrimerY + lane * rm.primerLaneH;
        rowFwdPrimerBounds.push({ x1: fx1 - 4, x2: fx2 + 4, topY: laneTop });
      }
    }
    const defaultPillY = rowTop + rm.topStrandY - 21;
    const resolvePillY = (x1: number, x2: number) => {
      let y = defaultPillY;
      for (const fp of rowFwdPrimerBounds) {
        if (x2 > fp.x1 && x1 < fp.x2) {
          y = Math.min(y, Math.max(rowTop + rm.enzymeY + 2, fp.topY - 20));
        }
      }
      return y;
    };
    const startIdx = lowerBoundCutSites(p.indexedCutSites, rowStartBp);
    for (let idx = startIdx; idx < p.indexedCutSites.length; idx++) {
      const entry = p.indexedCutSites[idx];
      if (entry.minPos > rowEndBp) break;
      if (entry.maxPos < rowStartBp) continue;

      const site = entry.site;
      const isUnique = (site.totalCutsForEnzyme ?? 1) === 1;
      const isBlocked = site.methylationBlocked;
      const isHovered =
        hover?.site?.enzymeName === site.enzymeName &&
        hover?.site?.topCut === site.topCut;
      const strokeColor = isBlocked
        ? t.enzymeBlocked
        : isHovered
          ? t.selectionStroke
          : isUnique
            ? t.selectionStroke
            : t.enzymeMulti;

      // Subtle recognition motif box tint (clamped to this row & segment!)
      const recOverlapStart = Math.max(rowStartBp, entry.segStart);
      const recOverlapEnd = Math.min(rowEndBp, entry.segEnd);
      const sCol = Math.max(0, recOverlapStart - rowStartBp);
      const eCol = Math.min(rowLen, recOverlapEnd - rowStartBp);
      const recX1 = bpToRowX(sCol);
      const recX2 =
        eCol > sCol ? bpToRowX(eCol - 1) + m.charWidth : recX1 + m.charWidth;

      if (recOverlapEnd > recOverlapStart) {
        ctx.fillStyle = withAlpha(
          strokeColor,
          isHovered ? 0.24 : t.mode === "dark" ? 0.14 : 0.1
        );
        ctx.fillRect(
          recX1,
          rowTop + rm.topStrandY,
          recX2 - recX1,
          p.tracks.complement ? 35 : 18
        );
      }

      // Staggered top/bottom cleavage bracket (supports BOTH same-row AND row/origin-wrapping cut sites!)
      const topInSegment =
        site.topCut >= entry.segStart &&
        (site.topCut < entry.segEnd ||
          (site.topCut === entry.segEnd && entry.segEnd === p.seqLength));
      const botInSegment =
        site.bottomCut >= entry.segStart &&
        (site.bottomCut < entry.segEnd ||
          (site.bottomCut === entry.segEnd && entry.segEnd === p.seqLength));
      const topInRow =
        topInSegment &&
        site.topCut >= rowStartBp &&
        (site.topCut < rowEndBp ||
          (site.topCut === rowEndBp && rowEndBp === p.seqLength));
      const botInRow =
        botInSegment &&
        site.bottomCut >= rowStartBp &&
        (site.bottomCut < rowEndBp ||
          (site.bottomCut === rowEndBp && rowEndBp === p.seqLength));

      if (topInRow || botInRow) {
        const rowLeftX = bpToRowX(0);
        const rowRightX = bpToRowX(rowLen - 1) + m.charWidth;
        const cutPosToX = (bpPos: number) => {
          const col = bpPos - rowStartBp;
          return col < rowLen ? bpToRowX(col) : rowRightX;
        };
        const yTop = rowTop + rm.topStrandY - 2;
        const yMid = rowTop + rm.topStrandY + 18;
        const yBot = p.tracks.complement ? rowTop + rm.bottomStrandY + 17 : yMid + 4;

        ctx.save();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = isHovered ? 2.2 : isUnique ? 1.8 : 1.25;
        if (isBlocked) ctx.setLineDash([2, 2]);

        if (topInRow && botInRow) {
          const topCutX = cutPosToX(site.topCut);
          const botCutX = cutPosToX(site.bottomCut);
          ctx.beginPath();
          ctx.moveTo(topCutX, yTop);
          ctx.lineTo(topCutX, yMid);
          ctx.lineTo(botCutX, yMid);
          ctx.lineTo(botCutX, yBot);
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.fillStyle = strokeColor;
          ctx.beginPath();
          ctx.moveTo(topCutX, yTop + 4);
          ctx.lineTo(topCutX - 3, yTop - 1);
          ctx.lineTo(topCutX + 3, yTop - 1);
          ctx.closePath();
          ctx.fill();
          if (p.tracks.complement) {
            ctx.beginPath();
            ctx.moveTo(botCutX, yBot - 4);
            ctx.lineTo(botCutX - 3, yBot + 1);
            ctx.lineTo(botCutX + 3, yBot + 1);
            ctx.closePath();
            ctx.fill();
          }
        } else if (topInRow) {
          // Top cut on this row, bottom cut wraps to next (or previous) row / origin
          const topCutX = cutPosToX(site.topCut);
          const goesRight = entry.wrapsOrigin
            ? site.bottomCut < site.topCut
            : site.bottomCut > site.topCut;
          const edgeX = goesRight ? rowRightX : rowLeftX;
          ctx.beginPath();
          ctx.moveTo(topCutX, yTop);
          ctx.lineTo(topCutX, yMid);
          ctx.lineTo(edgeX, yMid);
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.fillStyle = strokeColor;
          ctx.beginPath();
          ctx.moveTo(topCutX, yTop + 4);
          ctx.lineTo(topCutX - 3, yTop - 1);
          ctx.lineTo(topCutX + 3, yTop - 1);
          ctx.closePath();
          ctx.fill();
        } else if (botInRow) {
          // Bottom cut on this row, top cut came from previous (or next) row / origin
          const botCutX = cutPosToX(site.bottomCut);
          const comesFromLeft = entry.wrapsOrigin
            ? site.bottomCut < site.topCut
            : site.bottomCut > site.topCut;
          const edgeX = comesFromLeft ? rowLeftX : rowRightX;
          ctx.beginPath();
          ctx.moveTo(edgeX, yMid);
          ctx.lineTo(botCutX, yMid);
          ctx.lineTo(botCutX, yBot);
          ctx.stroke();

          if (p.tracks.complement) {
            ctx.setLineDash([]);
            ctx.fillStyle = strokeColor;
            ctx.beginPath();
            ctx.moveTo(botCutX, yBot - 4);
            ctx.lineTo(botCutX - 3, yBot + 1);
            ctx.lineTo(botCutX + 3, yBot + 1);
            ctx.closePath();
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // Draw enzyme label pill ONLY on the row where recognitionStart sits (zero duplicate pills!)
      const isPillRow =
        entry.showPill &&
        site.recognitionStart >= rowStartBp &&
        site.recognitionStart < rowEndBp;
      if (isPillRow && rm.enzymeHeight > 0) {
        const label = isBlocked ? `${site.enzymeName}*` : site.enzymeName;
        ctx.font = `${isUnique ? 600 : 500} 10.5px ${t.fontMono}`;
        const pillW = ctx.measureText(label).width + 10;
        let pillX = Math.max(m.gutterWidth, recX1);
        let pillY = resolvePillY(pillX, pillX + pillW);
        for (let iter = 0; iter < 6; iter++) {
          let bumped = false;
          for (const prev of placedPills) {
            if (
              Math.abs(prev.y - pillY) < 16 &&
              pillX < prev.x2 + 4 &&
              pillX + pillW > prev.x1
            ) {
              pillX = prev.x2 + 4;
              bumped = true;
            }
          }
          const nextY = resolvePillY(pillX, pillX + pillW);
          if (nextY !== pillY) {
            pillY = nextY;
            bumped = true;
          }
          if (!bumped) break;
        }

        if (pillX + pillW <= width - 16) {
          // Subtle vertical dotted stem when lifted above a forward primer
          if (pillY + 16 < rowTop + rm.topStrandY - 7) {
            const rowRightX = bpToRowX(rowLen - 1) + m.charWidth;
            const cutAnchorX = topInRow
              ? site.topCut - rowStartBp < rowLen
                ? bpToRowX(site.topCut - rowStartBp)
                : rowRightX
              : recX1 + Math.min(m.charWidth * 0.5, (recX2 - recX1) * 0.5);
            const stemX = snapHairline(
              Math.max(pillX + 3, Math.min(pillX + pillW - 3, cutAnchorX)),
              dpr,
            );
            ctx.save();
            ctx.strokeStyle = withAlpha(strokeColor, isHovered ? 0.85 : 0.42);
            ctx.lineWidth = isHovered ? 1.4 : 1;
            ctx.setLineDash([2, 2]);
            ctx.beginPath();
            ctx.moveTo(stemX, pillY + 16);
            ctx.lineTo(stemX, rowTop + rm.topStrandY - 3);
            ctx.stroke();
            ctx.restore();
          }

          traceRoundedRect(ctx, pillX, pillY, pillW, 16, 4);
          ctx.fillStyle = withAlpha(
            strokeColor,
            isHovered ? 0.3 : t.mode === "dark" ? 0.18 : 0.12
          );
          ctx.fill();
          ctx.strokeStyle = withAlpha(strokeColor, isHovered ? 0.95 : 0.55);
          ctx.lineWidth = isHovered ? 1.3 : 0.9;
          ctx.stroke();

          ctx.fillStyle = isBlocked
            ? t.enzymeBlocked
            : isUnique
              ? t.enzymeUnique
              : t.enzymeMulti;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(label, pillX + 5, pillY + 8);
          placedPills.push({ x1: pillX, x2: pillX + pillW, y: pillY });

          enzymeHits.push({
            id: `${site.enzymeName}@${site.topCut}`,
            x: pillX,
            y: pillY,
            width: pillW,
            height: 16,
            data: site,
          });
        }
      }
    }
  }
}
