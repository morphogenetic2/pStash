import type {
  CloningPart,
  Construct,
  GibsonJunctionOverlapMode,
} from "@pstash/bio-core";
import type { BaseSelection } from "../store/workbench-store";
import {
  cleanDnaInput,
  createCustomDnaConstruct,
  resolveFeatureCloningPart,
  type PartDraft,
} from "../components/wizards/shared";

export const GIBSON_SELECTION_ID = "__selection__";
export const GIBSON_INVERSE_SELECTION_ID = "__inverse_selection__";

/** High-contrast, visually distinct palette for fragment color swatches & schematic bars. */
export const FRAGMENT_COLOR_PALETTE: readonly string[] = [
  "#6366F1", // Indigo
  "#10B981", // Emerald
  "#F59E0B", // Amber
  "#F43F5E", // Rose
  "#06B6D4", // Cyan
  "#A855F7", // Violet
  "#F97316", // Orange
  "#14B8A6", // Teal
  "#EC4899", // Pink
  "#84CC16", // Lime
];

export interface GibsonPartDraft extends PartDraft {
  color: string;
  isVector?: boolean;
}

export interface SelectionSliceInfo {
  start: number;
  end: number;
  length: number;
  wrapsOrigin: boolean;
  /** 1-indexed human-readable coordinate range (e.g. "1,201..1,920") */
  displayRange: string;
}

export interface ConstructSelectionOptions {
  selection: SelectionSliceInfo | null;
  inverse: SelectionSliceInfo | null;
}

export function pickDistinctFragmentColor(
  usedColors: readonly string[],
  randomFn: () => number = Math.random,
): string {
  const used = new Set(usedColors.map((c) => c.toLowerCase()));
  const available = FRAGMENT_COLOR_PALETTE.filter(
    (c) => !used.has(c.toLowerCase()),
  );
  const pool = available.length > 0 ? available : FRAGMENT_COLOR_PALETTE;
  const idx = Math.floor(randomFn() * pool.length) % pool.length;
  return pool[idx];
}

export function cycleFragmentColor(currentColor: string): string {
  const idx = FRAGMENT_COLOR_PALETTE.findIndex(
    (c) => c.toLowerCase() === currentColor.toLowerCase(),
  );
  return FRAGMENT_COLOR_PALETTE[(idx + 1) % FRAGMENT_COLOR_PALETTE.length];
}

export function computeConstructSelectionOptions(
  construct: Construct | undefined,
  selection: BaseSelection | null | undefined,
): ConstructSelectionOptions {
  if (!construct || !selection) {
    return { selection: null, inverse: null };
  }
  const len = construct.sequence.length;
  if (len <= 0) {
    return { selection: null, inverse: null };
  }

  const isCircular = construct.topology === "circular";
  const wraps =
    selection.wrapsOrigin ?? (isCircular && selection.start > selection.end);
  if (wraps && !isCircular) {
    return { selection: null, inverse: null };
  }

  const selLen = wraps
    ? len - selection.start + selection.end
    : selection.end - selection.start;

  if (selLen <= 0 || selLen > len) {
    return { selection: null, inverse: null };
  }

  const displayEnd = selection.end === 0 ? len : selection.end;
  const selInfo: SelectionSliceInfo = {
    start: selection.start,
    end: selection.end,
    length: selLen,
    wrapsOrigin: wraps,
    displayRange: `${(selection.start + 1).toLocaleString()}..${displayEnd.toLocaleString()}`,
  };

  let invInfo: SelectionSliceInfo | null = null;
  if (isCircular && selLen < len) {
    const invStart = selection.end % len;
    const invEnd = selection.start === 0 ? len : selection.start % len;
    const invWraps = invStart > invEnd;
    const invDisplayEnd = invEnd === 0 ? len : invEnd;
    invInfo = {
      start: invStart,
      end: invEnd,
      length: len - selLen,
      wrapsOrigin: invWraps,
      displayRange: `${(invStart + 1).toLocaleString()}..${invDisplayEnd.toLocaleString()}`,
    };
  }

  return { selection: selInfo, inverse: invInfo };
}

export function resolveGibsonPartDraft(
  draft: GibsonPartDraft,
  dnaConstructs: readonly Construct[],
  selectionsByConstructId: Readonly<Record<string, BaseSelection | null>>,
  fallbackLabel: string,
): CloningPart | null {
  if (draft.sourceType === "custom") {
    const clean = cleanDnaInput(draft.customSequence);
    if (clean.length < 15) return null;
    const customConstruct = createCustomDnaConstruct(
      `custom-${draft.uid}`,
      draft.customName.trim() || fallbackLabel,
      clean,
    );
    return {
      construct: customConstruct,
      reverseComplement: draft.reverseComplement,
      label: customConstruct.name,
    };
  }

  const construct = dnaConstructs.find((c) => c.id === draft.constructId);
  if (!construct) return null;

  if (
    draft.featureId === GIBSON_SELECTION_ID ||
    draft.featureId === GIBSON_INVERSE_SELECTION_ID
  ) {
    const selOpts = computeConstructSelectionOptions(
      construct,
      selectionsByConstructId[construct.id],
    );
    const chosen =
      draft.featureId === GIBSON_SELECTION_ID ? selOpts.selection : selOpts.inverse;
    if (!chosen || chosen.length < 15) return null;
    const suffix =
      draft.featureId === GIBSON_INVERSE_SELECTION_ID
        ? draft.isVector
          ? "vector"
          : "inv"
        : "sel";
    return {
      construct,
      start: chosen.start,
      end: chosen.end,
      reverseComplement: draft.reverseComplement,
      label: `${construct.name}_${suffix}`,
    };
  }

  if (draft.featureId) {
    const feat = construct.features.find((f) => f.id === draft.featureId);
    if (feat) {
      return resolveFeatureCloningPart(construct, feat, draft.reverseComplement);
    }
  }

  return {
    construct,
    reverseComplement: draft.reverseComplement,
    label: draft.isVector ? `${construct.name}_vector` : construct.name,
  };
}

/**
 * Cycle a clicked primer at a Gibson junction cleanly through all three states
 * from that primer's perspective: Flush (0%) -> 50% Overlap -> 100% Overlap -> Flush.
 * Guarantees at least one primer at every junction carries an overlap.
 */
export function toggleJunctionPrimer(
  current: GibsonJunctionOverlapMode,
  side: "left" | "right",
): GibsonJunctionOverlapMode {
  if (side === "left") {
    // Left reverse primer states: Flush ("right") -> 50% ("split") -> 100% ("left") -> Flush ("right")
    if (current === "right") return "split";
    if (current === "split") return "left";
    return "right";
  }
  // Right forward primer states: Flush ("left") -> 50% ("split") -> 100% ("right") -> Flush ("left")
  if (current === "left") return "split";
  if (current === "split") return "right";
  return "left";
}

/**
 * Returns true when every junction adjacent to `fragIndex` currently has that
 * fragment's primers set to Flush (0-bp overhang tail).
 */
export function isFragmentFlush(
  numParts: number,
  fragIndex: number,
  outputTopology: "circular" | "linear",
  junctionModes: readonly GibsonJunctionOverlapMode[],
): boolean {
  const junctionCount =
    outputTopology === "circular" ? numParts : Math.max(0, numParts - 1);
  if (fragIndex < 0 || fragIndex >= numParts || junctionCount === 0) {
    return false;
  }

  let checked = 0;
  // Right boundary: fragIndex is LEFT fragment -> flush means mode === "right"
  if (fragIndex < junctionCount) {
    checked++;
    if ((junctionModes[fragIndex] ?? "split") !== "right") return false;
  }
  // Left boundary: fragIndex is RIGHT fragment -> flush means mode === "left"
  const leftJunctionIdx =
    fragIndex > 0
      ? fragIndex - 1
      : outputTopology === "circular"
        ? numParts - 1
        : -1;
  if (leftJunctionIdx >= 0 && leftJunctionIdx < junctionCount) {
    checked++;
    if ((junctionModes[leftJunctionIdx] ?? "split") !== "left") return false;
  }
  return checked > 0;
}

/**
 * Resets a fragment's adjacent junctions back to balanced 50%/50% ("split") overlap.
 */
export function clearVectorFlushModes(
  numParts: number,
  vectorIndex: number,
  outputTopology: "circular" | "linear",
  currentModes: readonly GibsonJunctionOverlapMode[],
): GibsonJunctionOverlapMode[] {
  const junctionCount =
    outputTopology === "circular" ? numParts : Math.max(0, numParts - 1);
  const next: GibsonJunctionOverlapMode[] = Array.from(
    { length: junctionCount },
    (_, j) => currentModes[j] ?? "split",
  );
  if (vectorIndex < 0 || vectorIndex >= numParts || junctionCount === 0) {
    return next;
  }
  if (vectorIndex < junctionCount) {
    next[vectorIndex] = "split";
  }
  const leftJunctionIdx =
    vectorIndex > 0
      ? vectorIndex - 1
      : outputTopology === "circular"
        ? numParts - 1
        : -1;
  if (leftJunctionIdx >= 0 && leftJunctionIdx < junctionCount) {
    next[leftJunctionIdx] = "split";
  }
  return next;
}

/**
 * Compute per-junction overlap modes that make a designated vector fragment's
 * forward and reverse primers flush (tail-free), shifting 100% of each adjacent
 * overlap onto the neighboring insert primer(s).
 */
export function applyVectorFlushModes(
  numParts: number,
  vectorIndex: number,
  outputTopology: "circular" | "linear",
  currentModes: readonly GibsonJunctionOverlapMode[],
): GibsonJunctionOverlapMode[] {
  const junctionCount = outputTopology === "circular" ? numParts : Math.max(0, numParts - 1);
  const next: GibsonJunctionOverlapMode[] = Array.from(
    { length: junctionCount },
    (_, j) => currentModes[j] ?? "split",
  );
  if (vectorIndex < 0 || vectorIndex >= numParts || junctionCount === 0) {
    return next;
  }

  // Right boundary of vector: junction j = vectorIndex (vector is LEFT fragment -> make left flush => "right")
  if (vectorIndex < junctionCount) {
    next[vectorIndex] = "right";
  }

  // Left boundary of vector: junction where vector is RIGHT fragment -> make right flush => "left"
  const leftJunctionIdx =
    vectorIndex > 0
      ? vectorIndex - 1
      : outputTopology === "circular"
        ? numParts - 1
        : -1;
  if (leftJunctionIdx >= 0 && leftJunctionIdx < junctionCount) {
    next[leftJunctionIdx] = "left";
  }

  return next;
}

export interface GibsonSchematicSlot<T> {
  key: string;
  fragment: T;
  fragmentIndex: number;
  /** Flex weight for proportional horizontal width */
  weight: number;
  /** Alternating vertical step for visual junction clarity */
  isLower: boolean;
  /** Outer left jagged circular break (left split arm of circular backbone) */
  brokenLeft: boolean;
  /** Outer right jagged circular break (right split arm of circular backbone) */
  brokenRight: boolean;
  /** Which half of a split circular backbone this slot represents, or "full" */
  arm: "full" | "left-arm" | "right-arm";
}

export interface GibsonSchematicLayout<T> {
  slots: GibsonSchematicSlot<T>[];
  /** Junction indices ordered left-to-right to match `slots` */
  junctionOrder: number[];
}

/**
 * Computes the visual bar slots and matching left-to-right junction order for
 * `GibsonAssemblyDiagram`.
 *
 * - **Linear**: fragments appear sequentially `0..N-1` with clean flat/rounded outer ends.
 * - **Circular**: the designated vector (or fragment 0 if none is marked as vector) is split
 *   into symmetric left & right flanking arms with broken zigzag outer ends, placing all
 *   insert fragments prominently in the middle so every junction is visible on the schematic.
 */
export function buildGibsonSchematicLayout<
  T extends { uid: string; lengthBp: number; isVector: boolean },
>(
  fragments: readonly T[],
  outputTopology: "circular" | "linear",
): GibsonSchematicLayout<T> {
  const n = fragments.length;
  if (n === 0) return { slots: [], junctionOrder: [] };

  if (outputTopology === "linear" || n === 1) {
    const totalBp = Math.max(
      1,
      fragments.reduce((sum, f) => sum + Math.max(1, f.lengthBp), 0),
    );
    const slots: GibsonSchematicSlot<T>[] = fragments.map((frag, idx) => ({
      key: frag.uid,
      fragment: frag,
      fragmentIndex: idx,
      weight: Math.max(12, Math.round((Math.max(1, frag.lengthBp) / totalBp) * 100)),
      isLower: idx % 2 === 1,
      brokenLeft: false,
      brokenRight: false,
      arm: "full",
    }));
    const junctionOrder = Array.from({ length: Math.max(0, n - 1) }, (_, j) => j);
    return { slots, junctionOrder };
  }

  // Circular: split the vector (or fragment 0 if none marked) across left & right outer arms,
  // with all remaining fragments centered between them in circular order.
  const vecIdx = fragments.findIndex((f) => f.isVector);
  const anchorIdx = vecIdx >= 0 ? vecIdx : 0;
  const anchor = fragments[anchorIdx];

  const middleIndices: number[] = [];
  for (let step = 1; step < n; step++) {
    middleIndices.push((anchorIdx + step) % n);
  }

  const middleTotalBp = Math.max(
    1,
    middleIndices.reduce(
      (sum, idx) => sum + Math.max(1, fragments[idx].lengthBp),
      0,
    ),
  );

  // Reserve balanced flanking space for the two split vector arms (24% each = 48% total)
  // and give the centered insert(s) the remaining ~52% shared proportionally so tiny inserts
  // stay clearly centered and readable even inside a 12 kb vector.
  const armWeight = 24;
  const middleBudget = 52;

  const slots: GibsonSchematicSlot<T>[] = [
    {
      key: `${anchor.uid}-left-arm`,
      fragment: anchor,
      fragmentIndex: anchorIdx,
      weight: armWeight,
      isLower: false,
      brokenLeft: true,
      brokenRight: false,
      arm: "left-arm",
    },
    ...middleIndices.map((fragIdx, mIdx) => {
      const frag = fragments[fragIdx];
      const proportional = Math.round(
        (Math.max(1, frag.lengthBp) / middleTotalBp) * middleBudget,
      );
      return {
        key: frag.uid,
        fragment: frag,
        fragmentIndex: fragIdx,
        weight: Math.max(14, proportional),
        isLower: (mIdx + 1) % 2 === 1,
        brokenLeft: false,
        brokenRight: false,
        arm: "full" as const,
      };
    }),
    {
      key: `${anchor.uid}-right-arm`,
      fragment: anchor,
      fragmentIndex: anchorIdx,
      weight: armWeight,
      isLower: (middleIndices.length + 1) % 2 === 1,
      brokenLeft: false,
      brokenRight: true,
      arm: "right-arm",
    },
  ];

  // Junctions ordered left-to-right matching [anchor(L) -> middle[0] -> ... -> anchor(R)]
  const junctionOrder = Array.from({ length: n }, (_, step) => (anchorIdx + step) % n);
  return { slots, junctionOrder };
}
