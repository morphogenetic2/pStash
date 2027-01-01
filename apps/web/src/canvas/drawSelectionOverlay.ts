import { snapHairline } from "./theme";
import type { SequenceFrame, SequenceRow } from "./sequence-render-types";

export function drawSelectionOverlay(frame: SequenceFrame, layout: SequenceRow) {
  const {
    ctx,
    p,
    width,
    dpr,
    hover,
    selIntervals,
    selStartBp,
    selEndBp,
    bpToRowX,
    drag,
    hoveredHandle,
    caretVisible,
    selectionHandleHits,
  } = frame;
  const { row, rowStartBp, rowEndBp, rowLen, rowTop, rm } = layout;
  const m = frame.table.baseMetrics;
  const t = p.theme;
  const totalRows = frame.table.totalRows;

  // 9b. SnapGene/Benchling full-row vertical selection boundary rails & draggable triangle handle caps
  if (selIntervals.length > 0) {
    const railTop = rowTop + 2;
    const railBot = rowTop + rm.rowHeight - 2;
    const railH = Math.max(20, railBot - railTop);
    const drawSelectionEdge = (edgeX: number, kind: "start" | "end") => {
      const sx = snapHairline(edgeX, dpr);
      const activeHandle =
        drag.mode === (kind === "start" ? "resize_start" : "resize_end") ||
        hoveredHandle === kind;
      const railColor =
        t.mode === "dark"
          ? activeHandle
            ? "#FDE047"
            : "#FBBF24"
          : activeHandle
            ? "#D97706"
            : "#0F172A";

      ctx.save();
      ctx.strokeStyle = railColor;
      ctx.lineWidth = activeHandle ? 2.5 : 1.75;
      ctx.beginPath();
      ctx.moveTo(sx, railTop);
      ctx.lineTo(sx, railBot);
      ctx.stroke();

      // Crisp downward triangle cap (▼) at top of boundary rail
      const halfW = activeHandle ? 6 : 5;
      const triH = activeHandle ? 7.5 : 6.5;
      ctx.fillStyle = railColor;
      ctx.beginPath();
      ctx.moveTo(sx - halfW, railTop);
      ctx.lineTo(sx + halfW, railTop);
      ctx.lineTo(sx, railTop + triH);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      selectionHandleHits.push({
        id: `sel-handle-${kind}-${row}`,
        x: sx - 7,
        y: railTop,
        width: 14,
        height: railH,
        data: kind,
      });
    };

    if (selStartBp !== null && selStartBp >= rowStartBp && selStartBp < rowEndBp) {
      drawSelectionEdge(bpToRowX(selStartBp - rowStartBp), "start");
    }
    if (selEndBp !== null && selEndBp > rowStartBp && selEndBp <= rowEndBp) {
      drawSelectionEdge(bpToRowX(selEndBp - rowStartBp - 1) + m.charWidth, "end");
    }
  }

  // 9c. Always-visible tall, thin full-row vertical cursor (hover guide + placed caret + active drag anchor)
  {
    const cursorTop = rowTop + 2;
    const cursorBot = rowTop + rm.rowHeight - 2;
    const boundaryToX = (boundary: number, preferRightEdgeOnRow: boolean): number | null => {
      if (boundary === rowEndBp && rowLen > 0 && (preferRightEdgeOnRow || (boundary === p.seqLength && row === totalRows - 1))) {
        return bpToRowX(rowLen - 1) + m.charWidth;
      }
      if (boundary >= rowStartBp && boundary < rowEndBp) {
        return bpToRowX(boundary - rowStartBp);
      }
      return null;
    };

    // Placed tall thin vertical cursor (steady when browsing, blinking in Direct Edit mode)
    const showPlacedCaret =
      p.cursorBp !== null &&
      !frame.hasSelection &&
      drag.mode !== "select" &&
      (!p.directEditMode || caretVisible);
    if (showPlacedCaret && p.cursorBp !== null) {
      const clamped = Math.max(0, Math.min(p.seqLength, p.cursorBp));
      const cx = boundaryToX(clamped, false);
      if (cx !== null) {
        const sx = snapHairline(cx, dpr);
        ctx.save();
        ctx.strokeStyle = p.directEditMode
          ? t.selectionStroke
          : t.mode === "dark"
            ? "#FBBF24"
            : "#0F172A";
        ctx.lineWidth = p.directEditMode ? 1.75 : 1.5;
        ctx.beginPath();
        ctx.moveTo(sx, cursorTop);
        ctx.lineTo(sx, cursorBot);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Drag anchor tall thin cursor while pressing/dragging before crossing first full base
    if (drag.mode === "select" && selIntervals.length === 0) {
      const clamped = Math.max(0, Math.min(p.seqLength, drag.anchorBp));
      const cx = boundaryToX(clamped, false);
      if (cx !== null) {
        const sx = snapHairline(cx, dpr);
        ctx.save();
        ctx.strokeStyle = t.mode === "dark" ? "#FBBF24" : "#0F172A";
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.moveTo(sx, cursorTop);
        ctx.lineTo(sx, cursorBot);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Live hover tall thin vertical cursor following the mouse across every inter-base gap
    if (hover && drag.mode === "none" && hover.row === row) {
      const clamped = Math.max(0, Math.min(p.seqLength, hover.boundaryBp));
      const cx = boundaryToX(clamped, true);
      if (cx !== null) {
        const sx = snapHairline(cx, dpr);
        ctx.save();
        ctx.strokeStyle =
          t.mode === "dark"
            ? "rgba(226, 232, 240, 0.58)"
            : "rgba(15, 23, 42, 0.52)";
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(sx, cursorTop);
        ctx.lineTo(sx, cursorBot);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
}
