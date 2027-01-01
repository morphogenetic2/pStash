import { useRef } from "react";
import { type CutSite, type Feature, type Primer } from "@pstash/bio-core";
import { type RectHitTarget, type SequenceSelection } from "./geometry";
import type { PrecomputedPrimer, CodonHitData, HoverInfo } from "./sequence-render-types";
import type { TouchGestureController } from "./touch-gestures";

interface ScrollState {
  scrollTop: number;
  targetScrollTop: number;
  glideActive: boolean;
  glideStartTs: number;
  glideFrom: number;
  glideTo: number;
  glideDurationMs: number;
}

interface DragState {
  mode: "none" | "select" | "resize_start" | "resize_end" | "scrollbar";
  anchorBp: number;
  wrapsOrigin?: boolean;
  codonAnchor?: CodonHitData;
  startPointerX?: number;
  scrollbarStartY: number;
  scrollbarStartTop: number;
  lastPointerX: number;
  lastPointerY: number;
  moved: boolean;
}


type LastClickTarget =
  | { kind: "feature"; data: Feature; clientX: number; clientY: number; time: number }
  | { kind: "primer"; data: Primer; clientX: number; clientY: number; time: number }
  | { kind: "enzyme"; data: CutSite; clientX: number; clientY: number; time: number };


// Both the renderer and input handlers need live access to the same mutable
// state. Moving a pointer must not trigger a React render for each event.
export function useSequenceCanvasRefs(selection: SequenceSelection | null) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef({ width: 760, height: 520 });
  const scrollRef = useRef<ScrollState>({
    scrollTop: 0,
    targetScrollTop: 0,
    glideActive: false,
    glideStartTs: -1,
    glideFrom: 0,
    glideTo: 0,
    glideDurationMs: 260,
  });
  const dragRef = useRef<DragState>({
    mode: "none",
    anchorBp: 0,
    scrollbarStartY: 0,
    scrollbarStartTop: 0,
    lastPointerX: 0,
    lastPointerY: 0,
    moved: false,
  });
  const hoverRef = useRef<HoverInfo | null>(null);
  const zoomScaleRef = useRef<number>(1);
  const touchControllerRef = useRef<TouchGestureController | null>(null);
  const lastClickTargetRef = useRef<LastClickTarget | null>(null);
  const scrollbarHoveredRef = useRef<boolean>(false);
  const activeSelectionRef = useRef<SequenceSelection | null>(selection);
  const selectionAnchorRef = useRef<number | null>(null);
  const selectionFocusRef = useRef<number | null>(null);
  const caretBlinkVisibleRef = useRef(true);
  const featureHitsRef = useRef<RectHitTarget<Feature>[]>([]);
  const enzymeHitsRef = useRef<RectHitTarget<CutSite>[]>([]);
  const primerHitsRef = useRef<RectHitTarget<PrecomputedPrimer>[]>([]);
  const codonHitsRef = useRef<RectHitTarget<CodonHitData>[]>([]);
  const selectionHandleHitsRef = useRef<RectHitTarget<"start" | "end">[]>([]);
  const hoveredSelectionHandleRef = useRef<"start" | "end" | null>(null);
  const scrollbarThumbRef = useRef<{
    x: number;
    y: number;
    w: number;
    h: number;
    trackY: number;
    trackH: number;
    maxScroll: number;
  } | null>(null);

  return {
    canvasRef,
    sizeRef,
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
  };
}
