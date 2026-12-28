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
 * Toggle whether the left-reverse primer or right-forward primer at a Gibson junction
 * carries a homology overhang tail. Guarantees at least one primer at every junction
 * carries an overlap (a Gibson junction cannot have both primers flush).
 */
export function toggleJunctionPrimer(
  current: GibsonJunctionOverlapMode,
  side: "left" | "right",
): GibsonJunctionOverlapMode {
  if (side === "left") {
    // Left reverse primer currently overlaps when mode is "split" or "left".
    if (current === "split") return "right"; // Make left flush, keep 100% on right
    if (current === "right") return "split"; // Add overlap back onto left
    // Currently "left" (right is already flush) -> flip overlap to right so left becomes flush
    return "right";
  }
  // Right forward primer currently overlaps when mode is "split" or "right".
  if (current === "split") return "left"; // Make right flush, keep 100% on left
  if (current === "left") return "split"; // Add overlap back onto right
  // Currently "right" (left is already flush) -> flip overlap to left so right becomes flush
  return "left";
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
