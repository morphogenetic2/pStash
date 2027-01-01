import { useCallback, useEffect, useRef } from "react";
import {
  type SequenceSelection,
  getFeatureCircularSpan,
  getLinearFeatureSpans,
  hitTestRects,
} from "./geometry";
import { findRowAtY } from "./adaptive-row-layout";
import { snapBpToCodonStart } from "./sequence-codons";
import type { SequenceInput } from "./sequence-input";
import { useSequencePointerDown } from "./useSequencePointerDown";

export function useSequencePointer(input: SequenceInput) {
  const {
    refs,
    propsRef,
    getLogicalSize,
    getRowLayoutTable,
    scheduleRender,
    emitThrottledSelection,
    pointToBp,
    pointToCaretBp,
    pointToDragBoundary,
  } = input;
  const {
    canvasRef,
    scrollRef,
    dragRef,
    hoverRef,
    zoomScaleRef,
    touchControllerRef,
    lastClickTargetRef,
    scrollbarHoveredRef,
    activeSelectionRef,
    selectionAnchorRef,
    selectionFocusRef,
    caretBlinkVisibleRef,
    featureHitsRef,
    enzymeHitsRef,
    primerHitsRef,
    codonHitsRef,
    selectionHandleHitsRef,
    hoveredSelectionHandleRef,
    scrollbarThumbRef,
  } = refs;
  const handlePointerDown = useSequencePointerDown(input);
  const lastHoverBpRef = useRef<number | null>(null);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const rawX = e.clientX - rect.left;
      const rawY = e.clientY - rect.top;

      const touchRes = touchControllerRef.current?.handlePointerMove({
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        x: rawX,
        y: rawY,
        clientX: e.clientX,
        clientY: e.clientY,
      });
      if (touchRes?.consumed) {
        return;
      }

      const zoom = zoomScaleRef.current;
      const x = rawX / zoom;
      const y = rawY / zoom;
      const drag = dragRef.current;
      drag.lastPointerX = x;
      drag.lastPointerY = y;

      if (drag.mode === "scrollbar") {
        const thumb = scrollbarThumbRef.current;
        if (thumb) {
          const dy = y - drag.scrollbarStartY;
          const scrollDelta = (dy / Math.max(1, thumb.trackH - thumb.h)) * thumb.maxScroll;
          const clamped = Math.max(0, Math.min(thumb.maxScroll, drag.scrollbarStartTop + scrollDelta));
          scrollRef.current.targetScrollTop = clamped;
          scrollRef.current.scrollTop = clamped;
          scheduleRender();
        }
        return;
      }

      if (drag.mode === "resize_start" || drag.mode === "resize_end") {
        const seqLenVal = propsRef.current.seqLength;
        if (seqLenVal <= 0) return;
        const boundBp = pointToCaretBp(x, y);
        let nextSel: SequenceSelection | null = null;
        if (drag.wrapsOrigin) {
          if (drag.mode === "resize_start") {
            const s = Math.max(0, Math.min(seqLenVal - 1, boundBp));
            const en = drag.anchorBp;
            if (s !== en) nextSel = { start: s, end: en, wrapsOrigin: s > en };
          } else {
            const s = drag.anchorBp;
            const en = Math.max(1, Math.min(seqLenVal, boundBp));
            if (s !== en) nextSel = { start: s, end: en, wrapsOrigin: s > en };
          }
        } else if (boundBp !== drag.anchorBp) {
          nextSel = {
            start: Math.min(drag.anchorBp, boundBp),
            end: Math.max(drag.anchorBp, boundBp),
            wrapsOrigin: false,
          };
        }
        if (nextSel) {
          selectionAnchorRef.current = drag.anchorBp;
          selectionFocusRef.current = boundBp;
          activeSelectionRef.current = nextSel;
          emitThrottledSelection(nextSel, false);
          scheduleRender();
        }
        canvas.style.cursor = "ew-resize";
        return;
      }

      if (drag.mode === "select") {
        const bp = pointToBp(x, y);
        if (drag.codonAnchor) {
          const cAnchor = drag.codonAnchor;
          const hitCodon = hitTestRects(x, y, codonHitsRef.current, 1);
          const targetStart =
            hitCodon && hitCodon.data.laneIndex === cAnchor.laneIndex
              ? hitCodon.data.startBp
              : snapBpToCodonStart(bp, cAnchor.phase, propsRef.current.seqLength);
          const targetEnd = Math.min(propsRef.current.seqLength, targetStart + 3);
          if (targetStart !== cAnchor.startBp) {
            drag.moved = true;
          }
          const s = Math.min(cAnchor.startBp, targetStart);
          const en = Math.min(propsRef.current.seqLength, Math.max(cAnchor.endBp, targetEnd));
          const nextSel: SequenceSelection = {
            start: s,
            end: en,
            wrapsOrigin: false,
          };
          selectionAnchorRef.current = targetStart >= cAnchor.startBp ? nextSel.start : nextSel.end;
          selectionFocusRef.current = targetStart >= cAnchor.startBp ? nextSel.end : nextSel.start;
          activeSelectionRef.current = nextSel;
          emitThrottledSelection(nextSel, false);
          scheduleRender();
          return;
        }

        const curBoundary = pointToDragBoundary(x, y, drag.anchorBp);
        if (
          curBoundary !== drag.anchorBp ||
          Math.abs(x - (drag.startPointerX ?? x)) > 3 ||
          Math.abs(y - drag.scrollbarStartY) > 3
        ) {
          drag.moved = true;
        }
        if (drag.moved) {
          const s = Math.min(drag.anchorBp, curBoundary);
          const en = Math.min(propsRef.current.seqLength, Math.max(drag.anchorBp, curBoundary));
          const nextSel: SequenceSelection | null =
            en > s ? { start: s, end: en, wrapsOrigin: false } : null;
          selectionAnchorRef.current = drag.anchorBp;
          selectionFocusRef.current = curBoundary;
          activeSelectionRef.current = nextSel;
          emitThrottledSelection(nextSel, false);
          scheduleRender();
        }
        return;
      }

      // Scrollbar hover check
      const thumb = scrollbarThumbRef.current;
      const overScrollbar = Boolean(thumb && x >= thumb.x && x <= thumb.x + thumb.w);
      if (overScrollbar !== scrollbarHoveredRef.current) {
        scrollbarHoveredRef.current = overScrollbar;
        scheduleRender();
      }
      if (overScrollbar) {
        canvas.style.cursor = "pointer";
        if (hoverRef.current !== null) {
          hoverRef.current = null;
          if (lastHoverBpRef.current !== null) {
            lastHoverBpRef.current = null;
            propsRef.current.onHoverPositionChange?.(null);
          }
          scheduleRender();
        }
        return;
      }

      // Prevent gutter hover false-positives (cursor left of sequence column)
      if (x < propsRef.current.rowMetrics.gutterWidth - 4) {
        canvas.style.cursor = "default";
        if (hoverRef.current !== null) {
          hoverRef.current = null;
          if (lastHoverBpRef.current !== null) {
            lastHoverBpRef.current = null;
            propsRef.current.onHoverPositionChange?.(null);
          }
          scheduleRender();
        }
        return;
      }

      // Check draggable selection boundary handles before track hover
      const handleHit = hitTestRects(x, y, selectionHandleHitsRef.current, 0);
      const nextHoveredHandle = handleHit?.data ?? null;
      if (nextHoveredHandle !== hoveredSelectionHandleRef.current) {
        hoveredSelectionHandleRef.current = nextHoveredHandle;
        scheduleRender();
      }
      if (handleHit) {
        canvas.style.cursor = "ew-resize";
        if (hoverRef.current !== null) {
          hoverRef.current = null;
          scheduleRender();
        }
        return;
      }

      // Idle hover over sequence / tracks
      const bp = pointToBp(x, y);
      const boundaryBp = pointToCaretBp(x, y);
      const hoverRow = findRowAtY(
        getRowLayoutTable(getLogicalSize().width).offsets,
        y + scrollRef.current.scrollTop,
      );
      const enz = hitTestRects(x, y, enzymeHitsRef.current, 1);
      const feat = hitTestRects(x, y, featureHitsRef.current, 1);
      const pr = hitTestRects(x, y, primerHitsRef.current, 2);
      const codon = hitTestRects(x, y, codonHitsRef.current, 1);
      const variant = propsRef.current.variantByPos.get(bp);

      hoverRef.current = {
        bp,
        boundaryBp,
        row: hoverRow,
        x,
        y,
        site: enz?.data,
        feature: feat?.data,
        primer: pr?.data.primer,
        primerItem: pr?.data,
        variant,
      };

      if (bp !== lastHoverBpRef.current) {
        lastHoverBpRef.current = bp;
        propsRef.current.onHoverPositionChange?.(bp);
      }

      canvas.style.cursor = enz || feat || pr || codon ? "pointer" : "text";
      scheduleRender();
    },
    [emitThrottledSelection, getLogicalSize, getRowLayoutTable, pointToBp, pointToCaretBp, pointToDragBoundary, scheduleRender]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const touchRes = touchControllerRef.current?.handlePointerUp({
        pointerId: e.pointerId,
        pointerType: e.pointerType,
      });
      if (touchRes?.consumed) {
        if (canvas.hasPointerCapture(e.pointerId)) {
          try {
            canvas.releasePointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const zoom = zoomScaleRef.current;
      const x = (e.clientX - rect.left) / zoom;
      const y = (e.clientY - rect.top) / zoom;
      const drag = dragRef.current;

      if (drag.mode === "resize_start" || drag.mode === "resize_end") {
        lastClickTargetRef.current = null;
        emitThrottledSelection(activeSelectionRef.current, true);
      } else if (drag.mode === "select" && drag.moved) {
        lastClickTargetRef.current = null;
        emitThrottledSelection(activeSelectionRef.current, true);
      } else if (drag.mode === "select" && !drag.moved && drag.codonAnchor) {
        lastClickTargetRef.current = null;
        const sel: SequenceSelection = {
          start: drag.codonAnchor.startBp,
          end: drag.codonAnchor.endBp,
          wrapsOrigin: false,
        };
        activeSelectionRef.current = sel;
        emitThrottledSelection(sel, true);
        canvas.focus({ preventScroll: true });
      } else if (drag.mode === "select" && !drag.moved) {
        const prevTarget = lastClickTargetRef.current;
        const nowTs = performance.now();
        const isSecondClickOfDblClick =
          prevTarget !== null &&
          nowTs - prevTarget.time <= 650 &&
          Math.hypot(e.clientX - prevTarget.clientX, e.clientY - prevTarget.clientY) <= 12;
        if (!isSecondClickOfDblClick) {
          const enz = hitTestRects(x, y, enzymeHitsRef.current, 1);
          const feat = hitTestRects(x, y, featureHitsRef.current, 1);
          const pr = hitTestRects(x, y, primerHitsRef.current, 2);

          if (enz) {
            lastClickTargetRef.current = {
              kind: "enzyme",
              data: enz.data,
              clientX: e.clientX,
              clientY: e.clientY,
              time: nowTs,
            };
            propsRef.current.onCutSiteClick?.(enz.data);
          } else if (feat) {
            lastClickTargetRef.current = {
              kind: "feature",
              data: feat.data,
              clientX: e.clientX,
              clientY: e.clientY,
              time: nowTs,
            };
            propsRef.current.onFeatureClick?.(feat.data);
            const len = propsRef.current.seqLength;
            if (propsRef.current.construct.topology === "circular") {
              const span = getFeatureCircularSpan(feat.data, len);
              if (span.length > 0) {
                const sel: SequenceSelection = {
                  start: span.start,
                  end: span.end,
                  wrapsOrigin: span.wrapsOrigin,
                };
                activeSelectionRef.current = sel;
                emitThrottledSelection(sel, true);
              }
            } else {
              const spans = getLinearFeatureSpans(feat.data, len);
              if (spans.length > 0) {
                const sel: SequenceSelection = {
                  start: spans[0].start,
                  end: spans[spans.length - 1].end,
                  wrapsOrigin: false,
                };
                activeSelectionRef.current = sel;
                emitThrottledSelection(sel, true);
              }
            }
          } else if (pr) {
            lastClickTargetRef.current = {
              kind: "primer",
              data: pr.data.primer,
              clientX: e.clientX,
              clientY: e.clientY,
              time: nowTs,
            };
            propsRef.current.onPrimerClick?.(pr.data.primer);
          } else {
            lastClickTargetRef.current = null;
            if (activeSelectionRef.current) {
              activeSelectionRef.current = null;
              emitThrottledSelection(null, true);
            }
            const caretBp = pointToCaretBp(x, y);
            selectionAnchorRef.current = caretBp;
            selectionFocusRef.current = caretBp;
            caretBlinkVisibleRef.current = true;
            propsRef.current.onCursorChange?.(caretBp);
          }
        }
        canvas.focus({ preventScroll: true });
      } else {
        lastClickTargetRef.current = null;
      }

      drag.mode = "none";
      drag.moved = false;
      drag.wrapsOrigin = undefined;
      drag.codonAnchor = undefined;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      scheduleRender();
    },
    [emitThrottledSelection, pointToCaretBp, scheduleRender]
  );

  // Shared drag cancellation recovery across pointercancel, lostpointercapture, and blur (H4)
  const cancelActiveDrag = useCallback(
    (e?: React.PointerEvent<HTMLCanvasElement> | FocusEvent) => {
      const drag = dragRef.current;
      if (drag.mode === "none") return;
      const wasSelecting =
        (drag.mode === "select" && drag.moved) ||
        drag.mode === "resize_start" ||
        drag.mode === "resize_end";
      drag.mode = "none";
      drag.moved = false;
      drag.wrapsOrigin = undefined;
      drag.codonAnchor = undefined;
      const canvas = canvasRef.current;
      if (
        canvas &&
        e &&
        "pointerId" in e &&
        typeof e.pointerId === "number" &&
        canvas.hasPointerCapture(e.pointerId)
      ) {
        try {
          canvas.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      if (wasSelecting) {
        emitThrottledSelection(activeSelectionRef.current, true);
      }
      scheduleRender();
    },
    [emitThrottledSelection, scheduleRender]
  );

  const handlePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      touchControllerRef.current?.handlePointerCancel({
        pointerId: e.pointerId,
        pointerType: e.pointerType,
      });
      cancelActiveDrag(e);
    },
    [cancelActiveDrag]
  );
  useEffect(() => {
    const onBlur = () => {
      touchControllerRef.current?.reset();
      cancelActiveDrag();
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [cancelActiveDrag]);

  const handlePointerLeave = useCallback(() => {
    if (dragRef.current.mode === "none") {
      const needsUpdate =
        hoverRef.current !== null ||
        scrollbarHoveredRef.current ||
        hoveredSelectionHandleRef.current !== null;
      hoverRef.current = null;
      scrollbarHoveredRef.current = false;
      hoveredSelectionHandleRef.current = null;
      if (lastHoverBpRef.current !== null) {
        lastHoverBpRef.current = null;
        propsRef.current.onHoverPositionChange?.(null);
      }
      if (needsUpdate) {
        scheduleRender();
      }
    }
  }, [scheduleRender]);

  return {
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    cancelActiveDrag,
    handlePointerLeave,
  };
}
