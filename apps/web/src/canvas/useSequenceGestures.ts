import { useEffect, useRef } from "react";
import { hitTestRects } from "./geometry";
import { createWheelGestureClassifier, prefersReducedMotion } from "./motion";
import { TouchGestureController, createSyntheticContextMenuEvent } from "./touch-gestures";
import type { SequenceInput } from "./sequence-input";

export function useSequenceGestures(input: SequenceInput) {
  const {
    refs,
    propsRef,
    getLogicalSize,
    getRowLayoutTable,
    scheduleRender,
    pointToBp,
    syncAnchoredScroll,
  } = input;
  const {
    canvasRef,
    sizeRef,
    scrollRef,
    dragRef,
    zoomScaleRef,
    touchControllerRef,
    featureHitsRef,
    enzymeHitsRef,
    primerHitsRef,
    codonHitsRef,
  } = refs;
  const wheelClassifierRef = useRef(createWheelGestureClassifier());

  // Zero-lag macOS trackpad wheel scrolling + damped discrete mouse-wheel scrolling
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const sc = scrollRef.current;
      sc.glideActive = false;

      const { width, height } = getLogicalSize();
      const table = getRowLayoutTable(width);
      const maxScroll = Math.max(0, table.totalHeight - height);

      const w = wheelClassifierRef.current.classify(e);
      const zoom = zoomScaleRef.current;
      if (w.mode === "trackpad" || prefersReducedMotion()) {
        const next = Math.max(0, Math.min(maxScroll, sc.scrollTop + w.dy / zoom));
        sc.scrollTop = next;
        sc.targetScrollTop = next;
      } else {
        const deltaPx = (e.deltaMode === 1 ? e.deltaY * 32 : w.dy) / zoom;
        sc.targetScrollTop = Math.max(0, Math.min(maxScroll, sc.targetScrollTop + deltaPx));
      }
      scheduleRender();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [getLogicalSize, getRowLayoutTable, scheduleRender]);


  // Wire Touch & Apple Pencil gesture controller (2-finger pinch zoom & scroll pan, 500ms long-press, palm rejection)
  useEffect(() => {
    const controller = new TouchGestureController({
      canLongPress: () => Boolean(propsRef.current.onContextMenuCanvas),
      onCancelSinglePointer: () => {
        dragRef.current.mode = "none";
        dragRef.current.moved = false;
      },
      onPinchMove: (delta) => {
        const prevZoom = zoomScaleRef.current;
        const nextZoom = Math.max(0.75, Math.min(1.75, prevZoom * delta.scaleFactor));
        zoomScaleRef.current = nextZoom;

        const logicalW = sizeRef.current.width / nextZoom;
        const logicalH = sizeRef.current.height / nextZoom;
        if (Math.abs(nextZoom - prevZoom) > 1e-4) {
          syncAnchoredScroll(logicalW, logicalH);
        }

        const table = getRowLayoutTable(logicalW);
        const maxScroll = Math.max(0, table.totalHeight - logicalH);
        const sc = scrollRef.current;
        sc.glideActive = false;
        const nextScroll = Math.max(
          0,
          Math.min(maxScroll, sc.scrollTop - delta.dy / nextZoom)
        );
        sc.scrollTop = nextScroll;
        sc.targetScrollTop = nextScroll;
        scheduleRender();
      },
      onLongPress: (evt) => {
        const canvas = canvasRef.current;
        const cb = propsRef.current.onContextMenuCanvas;
        if (!canvas || !cb) return;
        const synthetic = createSyntheticContextMenuEvent(canvas, evt.clientX, evt.clientY);
        const zoom = zoomScaleRef.current;
        const lx = evt.x / zoom;
        const ly = evt.y / zoom;
        if (lx < propsRef.current.rowMetrics.gutterWidth - 4) {
          cb(synthetic, null);
          return;
        }
        const bp = pointToBp(lx, ly);
        const enz = hitTestRects(lx, ly, enzymeHitsRef.current, 1);
        const feat = hitTestRects(lx, ly, featureHitsRef.current, 1);
        const codon = feat ? null : hitTestRects(lx, ly, codonHitsRef.current, 1);
        const pr = hitTestRects(lx, ly, primerHitsRef.current, 2);
        cb(synthetic, {
          bp,
          site: enz?.data,
          feature: feat?.data ?? codon?.data.feature,
          primer: pr?.data.primer,
        });
      },
    });
    touchControllerRef.current = controller;
    return () => {
      controller.dispose();
      if (touchControllerRef.current === controller) {
        touchControllerRef.current = null;
      }
    };
  }, [getRowLayoutTable, pointToBp, scheduleRender, syncAnchoredScroll]);
}
