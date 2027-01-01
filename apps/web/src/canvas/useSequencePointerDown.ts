import { useCallback } from "react";
import {
  type SequenceSelection,
  extendSelectionWithFeatureSpan,
  getFeatureCircularSpan,
  getLinearFeatureSpans,
  hitTestRects,
  normalizeCircularRange,
} from "./geometry";
import { snapBpToCodonStart } from "./sequence-codons";
import type { SequenceInput } from "./sequence-input";

export function useSequencePointerDown(input: SequenceInput) {
  const {
    refs,
    propsRef,
    scheduleRender,
    emitThrottledSelection,
    pointToCaretBp,
  } = input;
  const {
    canvasRef,
    scrollRef,
    dragRef,
    zoomScaleRef,
    touchControllerRef,
    activeSelectionRef,
    selectionAnchorRef,
    selectionFocusRef,
    featureHitsRef,
    codonHitsRef,
    selectionHandleHitsRef,
    scrollbarThumbRef,
  } = refs;

  return useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button === 2) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const rawX = e.clientX - rect.left;
      const rawY = e.clientY - rect.top;

      const touchRes = touchControllerRef.current?.handlePointerDown({
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        x: rawX,
        y: rawY,
        clientX: e.clientX,
        clientY: e.clientY,
      });
      if (touchRes?.consumed) {
        if (touchRes.isPinching) {
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }
        return;
      }

      const zoom = zoomScaleRef.current;
      const x = rawX / zoom;
      const y = rawY / zoom;
      canvas.setPointerCapture(e.pointerId);

      // Scrollbar thumb drag OR track-click jump!
      const thumb = scrollbarThumbRef.current;
      if (thumb && x >= thumb.x && x <= thumb.x + thumb.w) {
        scrollRef.current.glideActive = false;
        if (y >= thumb.y && y <= thumb.y + thumb.h) {
          dragRef.current = {
            mode: "scrollbar",
            anchorBp: 0,
            scrollbarStartY: y,
            scrollbarStartTop: scrollRef.current.scrollTop,
            lastPointerX: x,
            lastPointerY: y,
            moved: true,
          };
        } else {
          // Jump directly to clicked position along scrollbar track and start dragging
          const frac = Math.max(
            0,
            Math.min(1, (y - thumb.trackY - thumb.h / 2) / Math.max(1, thumb.trackH - thumb.h))
          );
          const nextTop = frac * thumb.maxScroll;
          scrollRef.current.scrollTop = nextTop;
          scrollRef.current.targetScrollTop = nextTop;
          dragRef.current = {
            mode: "scrollbar",
            anchorBp: 0,
            scrollbarStartY: y,
            scrollbarStartTop: nextTop,
            lastPointerX: x,
            lastPointerY: y,
            moved: true,
          };
          scheduleRender();
        }
        return;
      }

      canvas.focus({ preventScroll: true });

      // Ignore selection start inside left coordinate gutter
      if (x < propsRef.current.rowMetrics.gutterWidth - 4) {
        return;
      }

      // Guard active inline staged edit: keep scroll & hover active, but never silently
      // discard staged bases on an accidental canvas click — nudge the OK/Cancel bar instead.
      if (propsRef.current.stagedEdit) {
        propsRef.current.onDirectEditKey?.({ kind: "click_away" });
        return;
      }

      // Draggable selection start/end edge handles (Benchling / SnapGene style)
      const seqLenVal = propsRef.current.seqLength;
      const handleHit = hitTestRects(x, y, selectionHandleHitsRef.current, 0);
      if (handleHit && activeSelectionRef.current && seqLenVal > 0) {
        const isCircular = propsRef.current.construct.topology === "circular";
        const norm = normalizeCircularRange(
          activeSelectionRef.current.start,
          activeSelectionRef.current.end,
          seqLenVal,
          isCircular,
          activeSelectionRef.current.wrapsOrigin,
        );
        if (norm.length > 0) {
          const isStart = handleHit.data === "start";
          const fixedAnchor = isStart ? norm.end : norm.start;
          selectionAnchorRef.current = fixedAnchor;
          selectionFocusRef.current = isStart ? norm.start : norm.end;
          dragRef.current = {
            mode: isStart ? "resize_start" : "resize_end",
            anchorBp: fixedAnchor,
            wrapsOrigin: norm.wrapsOrigin,
            scrollbarStartY: y,
            scrollbarStartTop: scrollRef.current.scrollTop,
            lastPointerX: x,
            lastPointerY: y,
            moved: true,
          };
          canvas.style.cursor = "ew-resize";
          scheduleRender();
          return;
        }
      }

      const codonHit = hitTestRects(x, y, codonHitsRef.current, 1);
      if (codonHit && seqLenVal > 0) {
        const cData = codonHit.data;
        if (e.shiftKey) {
          const anchor =
            selectionAnchorRef.current ??
            activeSelectionRef.current?.start ??
            cData.startBp;
          const anchorCodonStart = snapBpToCodonStart(anchor, cData.phase, seqLenVal);
          const anchorCodonEnd = Math.min(seqLenVal, anchorCodonStart + 3);
          const s = Math.min(anchorCodonStart, cData.startBp);
          const en = Math.min(seqLenVal, Math.max(anchorCodonEnd, cData.endBp));
          const nextSel: SequenceSelection = {
            start: s,
            end: en,
            wrapsOrigin: false,
          };
          selectionAnchorRef.current = cData.startBp >= anchorCodonStart ? s : en;
          selectionFocusRef.current = cData.startBp >= anchorCodonStart ? en : s;
          activeSelectionRef.current = nextSel;
          emitThrottledSelection(nextSel, true);
          dragRef.current = {
            mode: "select",
            anchorBp: anchorCodonStart,
            codonAnchor: {
              startBp: anchorCodonStart,
              endBp: anchorCodonEnd,
              phase: cData.phase,
              laneIndex: cData.laneIndex,
            },
            scrollbarStartY: y,
            scrollbarStartTop: scrollRef.current.scrollTop,
            lastPointerX: x,
            lastPointerY: y,
            moved: true,
          };
          scheduleRender();
          return;
        }

        const nextSel: SequenceSelection = {
          start: cData.startBp,
          end: cData.endBp,
          wrapsOrigin: false,
        };
        selectionAnchorRef.current = cData.startBp;
        selectionFocusRef.current = cData.endBp;
        activeSelectionRef.current = nextSel;
        emitThrottledSelection(nextSel, false);
        dragRef.current = {
          mode: "select",
          anchorBp: cData.startBp,
          codonAnchor: cData,
          scrollbarStartY: y,
          scrollbarStartTop: scrollRef.current.scrollTop,
          lastPointerX: x,
          lastPointerY: y,
          moved: false,
        };
        scheduleRender();
        return;
      }

      if (e.shiftKey && seqLenVal > 0) {
        // Shift+Click on a feature selects the full feature (or extends the current selection to include it)
        const featHit = hitTestRects(x, y, featureHitsRef.current, 1);
        if (featHit) {
          const isCircular = propsRef.current.construct.topology === "circular";
          const featSpan = isCircular
            ? getFeatureCircularSpan(featHit.data, seqLenVal)
            : (() => {
                const spans = getLinearFeatureSpans(featHit.data, seqLenVal);
                return spans.length > 0
                  ? {
                      start: spans[0].start,
                      end: spans[spans.length - 1].end,
                      wrapsOrigin: false,
                      length: spans[spans.length - 1].end - spans[0].start,
                    }
                  : { start: 0, end: 0, wrapsOrigin: false, length: 0 };
              })();
          if (featSpan.length > 0) {
            const nextSel = extendSelectionWithFeatureSpan(
              activeSelectionRef.current,
              featSpan,
              seqLenVal,
              isCircular,
            );
            selectionAnchorRef.current = nextSel.start;
            selectionFocusRef.current = nextSel.end;
            activeSelectionRef.current = nextSel;
            emitThrottledSelection(nextSel, true);
            scheduleRender();
            return;
          }
        }

        const anchor =
          selectionAnchorRef.current ??
          activeSelectionRef.current?.start ??
          propsRef.current.cursorBp ??
          pointToCaretBp(x, y);
        const targetBoundary = pointToCaretBp(x, y);
        selectionAnchorRef.current = anchor;
        const s = Math.min(anchor, targetBoundary);
        const en = Math.min(seqLenVal, Math.max(anchor, targetBoundary));
        const nextSel: SequenceSelection | null =
          en > s ? { start: s, end: en, wrapsOrigin: false } : null;
        selectionAnchorRef.current = anchor;
        selectionFocusRef.current = targetBoundary;
        activeSelectionRef.current = nextSel;
        emitThrottledSelection(nextSel, true);
        dragRef.current = {
          mode: "select",
          anchorBp: anchor,
          startPointerX: x,
          scrollbarStartY: y,
          scrollbarStartTop: scrollRef.current.scrollTop,
          lastPointerX: x,
          lastPointerY: y,
          moved: true,
        };
        scheduleRender();
        return;
      }

      const anchorBoundary = pointToCaretBp(x, y);
      selectionAnchorRef.current = anchorBoundary;
      selectionFocusRef.current = anchorBoundary;
      dragRef.current = {
        mode: "select",
        anchorBp: anchorBoundary,
        startPointerX: x,
        scrollbarStartY: y,
        scrollbarStartTop: scrollRef.current.scrollTop,
        lastPointerX: x,
        lastPointerY: y,
        moved: false,
      };
    },
    [emitThrottledSelection, pointToCaretBp, scheduleRender]
  );
}
