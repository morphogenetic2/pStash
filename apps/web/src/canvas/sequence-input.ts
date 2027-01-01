import type { RefObject } from "react";
import type { AlignmentVariant } from "@pstash/bio-core";
import type { SequenceCanvasProps } from "./SequenceCanvas";
import type { SequenceSelection } from "./geometry";
import type { RowLayoutTable } from "./adaptive-row-layout";
import type { useSequenceCanvasRefs } from "./useSequenceCanvasRefs";

type InputProps = Pick<
  SequenceCanvasProps,
  | "construct"
  | "cursorBp"
  | "directEditMode"
  | "stagedEdit"
  | "onContextMenuCanvas"
  | "onCursorChange"
  | "onDirectEditKey"
  | "onCutSiteClick"
  | "onCutSiteDoubleClick"
  | "onFeatureClick"
  | "onFeatureDoubleClick"
  | "onPrimerClick"
  | "onPrimerDoubleClick"
  | "onHoverPositionChange"
> & {
  seqLength: number;
  rowMetrics: RowLayoutTable["baseMetrics"];
  variantByPos: ReadonlyMap<number, AlignmentVariant>;
};

export interface SequenceInput {
  refs: ReturnType<typeof useSequenceCanvasRefs>;
  propsRef: RefObject<InputProps>;
  getLogicalSize: () => { width: number; height: number };
  getRowLayoutTable: (width: number) => RowLayoutTable;
  scheduleRender: () => void;
  emitThrottledSelection: (selection: SequenceSelection | null, immediate?: boolean) => void;
  pointToBp: (x: number, y: number) => number;
  pointToCaretBp: (x: number, y: number) => number;
  pointToDragBoundary: (x: number, y: number, anchor: number) => number;
  syncAnchoredScroll: (width: number, height: number) => void;
  ensureBpVisible: (bp: number) => void;
}
