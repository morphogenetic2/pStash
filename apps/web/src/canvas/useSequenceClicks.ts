import { useCallback } from "react";
import { type SequenceSelection, hitTestRects } from "./geometry";
import type { SequenceInput } from "./sequence-input";

export function useSequenceClicks(input: SequenceInput) {
  const { refs, propsRef, scheduleRender, emitThrottledSelection, pointToBp } = input;
  const {
    canvasRef,
    zoomScaleRef,
    lastClickTargetRef,
    activeSelectionRef,
    selectionAnchorRef,
    selectionFocusRef,
    featureHitsRef,
    enzymeHitsRef,
    primerHitsRef,
    codonHitsRef,
    scrollbarThumbRef,
  } = refs;

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!propsRef.current.onContextMenuCanvas) return;
      e.preventDefault();
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const zoom = zoomScaleRef.current;
      const x = (e.clientX - rect.left) / zoom;
      const y = (e.clientY - rect.top) / zoom;
      if (x < propsRef.current.rowMetrics.gutterWidth - 4) {
        propsRef.current.onContextMenuCanvas(e, null);
        return;
      }
      const bp = pointToBp(x, y);
      const enz = hitTestRects(x, y, enzymeHitsRef.current, 1);
      const feat = hitTestRects(x, y, featureHitsRef.current, 1);
      const codon = feat ? null : hitTestRects(x, y, codonHitsRef.current, 1);
      const pr = hitTestRects(x, y, primerHitsRef.current, 2);
      propsRef.current.onContextMenuCanvas(e, {
        bp,
        site: enz?.data,
        feature: feat?.data ?? codon?.data.feature,
        primer: pr?.data.primer,
      });
    },
    [pointToBp]
  );

  const handleDoubleClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const last = lastClickTargetRef.current;
    lastClickTargetRef.current = null;
    const now = performance.now();
    const recentTarget =
      last &&
      now - last.time <= 650 &&
      Math.hypot(e.clientX - last.clientX, e.clientY - last.clientY) <= 12
        ? last
        : null;

    if (recentTarget) {
      e.stopPropagation();
      if (recentTarget.kind === "enzyme") {
        propsRef.current.onCutSiteDoubleClick?.(recentTarget.data);
      } else if (recentTarget.kind === "feature") {
        propsRef.current.onFeatureDoubleClick?.(recentTarget.data);
      } else if (recentTarget.kind === "primer") {
        propsRef.current.onPrimerDoubleClick?.(recentTarget.data);
      }
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const zoom = zoomScaleRef.current;
    const x = (e.clientX - rect.left) / zoom;
    const y = (e.clientY - rect.top) / zoom;
    if (x < propsRef.current.rowMetrics.gutterWidth - 4) return;

    const enz = hitTestRects(x, y, enzymeHitsRef.current, 1);
    if (enz) {
      e.stopPropagation();
      propsRef.current.onCutSiteDoubleClick?.(enz.data);
      return;
    }
    const feat = hitTestRects(x, y, featureHitsRef.current, 1);
    if (feat) {
      e.stopPropagation();
      propsRef.current.onFeatureDoubleClick?.(feat.data);
      return;
    }
    const pr = hitTestRects(x, y, primerHitsRef.current, 2);
    if (pr) {
      e.stopPropagation();
      propsRef.current.onPrimerDoubleClick?.(pr.data.primer);
    }
  }, []);

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (e.button !== 0 || e.detail < 3) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const len = propsRef.current.seqLength;
      if (len <= 0) return;

      const rect = canvas.getBoundingClientRect();
      const zoom = zoomScaleRef.current;
      const x = (e.clientX - rect.left) / zoom;
      const thumb = scrollbarThumbRef.current;
      if (thumb && x >= thumb.x && x <= thumb.x + thumb.w) return;

      e.preventDefault();
      e.stopPropagation();
      lastClickTargetRef.current = null;
      const sel: SequenceSelection = {
        start: 0,
        end: len,
        wrapsOrigin: false,
      };
      selectionAnchorRef.current = 0;
      selectionFocusRef.current = len;
      activeSelectionRef.current = sel;
      emitThrottledSelection(sel, true);
      canvas.focus({ preventScroll: true });
      scheduleRender();
    },
    [emitThrottledSelection, scheduleRender]
  );

  return {
    handleContextMenu,
    handleDoubleClick,
    handleClick,
  };
}
