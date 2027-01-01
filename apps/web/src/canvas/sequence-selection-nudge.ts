import { type SequenceSelection, getSelectionLength } from "./geometry";

export interface SelectionNudgeInput {
  selection: SequenceSelection | null;
  /** Fixed end of the selection (`selectionAnchorRef`). */
  anchor: number | null;
  /**
   * Moving end of the selection (`selectionFocusRef`). On circular constructs the
   * keyboard stores it unwrapped (`anchor ± length`) so the direction survives
   * crossing the origin or reaching a full-circle selection.
   */
  focus: number | null;
  cursorBp: number | null;
  /** ±1 for Left/Right, ±basesPerRow for Up/Down. */
  step: number;
  seqLength: number;
  circular: boolean;
  /** Direct Edit mode: shrinking to zero length leaves a caret instead of 1 bp. */
  collapseToCaret: boolean;
}

export type SelectionNudgeResult =
  | {
      kind: "selection";
      selection: SequenceSelection;
      anchor: number;
      focus: number;
      /** Base to scroll into view: the one just inside the moving end. */
      revealBp: number;
    }
  | { kind: "caret"; bp: number };

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/** Maps an anchor and an unwrapped focus on a circular construct to a selection. */
function circularSelectionFromEnds(
  anchor: number,
  focus: number,
  len: number,
): SequenceSelection | null {
  const length = Math.abs(focus - anchor);
  if (length === 0) return null;
  if (length >= len) return { start: 0, end: len, wrapsOrigin: false };
  const start = mod(Math.min(anchor, focus), len);
  const end = start + length;
  return end <= len
    ? { start, end, wrapsOrigin: false }
    : { start, end: end - len, wrapsOrigin: true };
}

function sameSelection(a: SequenceSelection | null, b: SequenceSelection, len: number): boolean {
  if (!a) return false;
  return (
    a.start === b.start &&
    a.end === b.end &&
    getSelectionLength(a, len, true) === getSelectionLength(b, len, true)
  );
}

function nudgeLinear(input: SelectionNudgeInput): SelectionNudgeResult {
  const { selection: sel, step, seqLength: len, collapseToCaret } = input;
  const anchor = input.anchor ?? sel?.start ?? input.cursorBp ?? 0;
  const curFocus = input.focus ?? sel?.end ?? anchor;
  let nextFocus = Math.max(0, Math.min(len, curFocus + step));
  if (nextFocus === anchor) {
    if (collapseToCaret) return { kind: "caret", bp: anchor };
    nextFocus = step < 0 ? Math.max(0, anchor - 1) : Math.min(len, anchor + 1);
    if (nextFocus === anchor) {
      const s = Math.min(anchor, Math.max(0, len - 1));
      nextFocus = Math.min(len, s + 1);
    }
  }
  return {
    kind: "selection",
    selection: {
      start: Math.min(anchor, nextFocus),
      end: Math.max(anchor, nextFocus),
      wrapsOrigin: false,
    },
    anchor,
    focus: nextFocus,
    revealBp: nextFocus > anchor ? Math.max(0, nextFocus - 1) : nextFocus,
  };
}

function nudgeCircular(input: SelectionNudgeInput): SelectionNudgeResult {
  const { selection: sel, step, seqLength: len, collapseToCaret } = input;

  // Recover the anchor and the unwrapped focus. Trust the refs when they still
  // describe the current selection; otherwise (the selection came from a click,
  // drag or the parent) rebuild them from the selection itself.
  let anchor: number;
  let focus: number;
  if (!sel) {
    anchor = input.anchor ?? input.cursorBp ?? 0;
    focus = anchor;
  } else if (
    input.anchor !== null &&
    input.focus !== null &&
    sameSelection(circularSelectionFromEnds(input.anchor, input.focus, len), sel, len)
  ) {
    anchor = input.anchor;
    focus = input.focus;
  } else {
    const length = getSelectionLength(sel, len, true);
    if (input.anchor !== null && input.anchor === sel.end && input.anchor !== sel.start) {
      anchor = sel.end;
      focus = anchor - length;
    } else {
      anchor = sel.start;
      focus = anchor + length;
    }
  }

  let nextFocus = Math.max(anchor - len, Math.min(anchor + len, focus + step));
  if (nextFocus === anchor) {
    if (collapseToCaret) return { kind: "caret", bp: anchor };
    nextFocus = step < 0 ? anchor - 1 : anchor + 1;
  }
  const selection = circularSelectionFromEnds(anchor, nextFocus, len) ?? {
    start: 0,
    end: len,
    wrapsOrigin: false,
  };
  return {
    kind: "selection",
    selection,
    anchor,
    focus: nextFocus,
    revealBp: mod(nextFocus > anchor ? nextFocus - 1 : nextFocus, len),
  };
}

/**
 * Shift+Arrow selection nudging. Moves the focus end by `step`, keeping the anchor
 * fixed. On circular constructs the selection may cross the origin in either
 * direction and grows to at most the whole sequence (`[0, len)`).
 * Returns null when there is no sequence.
 */
export function nudgeSelection(input: SelectionNudgeInput): SelectionNudgeResult | null {
  if (input.seqLength <= 0) return null;
  return input.circular ? nudgeCircular(input) : nudgeLinear(input);
}
