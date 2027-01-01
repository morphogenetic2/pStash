import { describe, expect, it } from "vitest";
import type { SequenceSelection } from "./geometry";
import { type SelectionNudgeInput, nudgeSelection } from "./sequence-selection-nudge";

const LEN = 100;

function base(overrides: Partial<SelectionNudgeInput>): SelectionNudgeInput {
  return {
    selection: null,
    anchor: null,
    focus: null,
    cursorBp: null,
    step: 1,
    seqLength: LEN,
    circular: true,
    collapseToCaret: false,
    ...overrides,
  };
}

/** Applies a sequence of steps the way the keyboard hook does, feeding refs back in. */
function press(start: Partial<SelectionNudgeInput>, steps: number[]) {
  let state = base(start);
  const seen: Array<SequenceSelection | { caret: number }> = [];
  for (const step of steps) {
    const r = nudgeSelection({ ...state, step });
    if (!r) throw new Error("no result");
    if (r.kind === "caret") {
      seen.push({ caret: r.bp });
      state = { ...state, selection: null, anchor: r.bp, focus: r.bp, cursorBp: r.bp };
    } else {
      seen.push(r.selection);
      state = { ...state, selection: r.selection, anchor: r.anchor, focus: r.focus };
    }
  }
  return seen;
}

describe("nudgeSelection on circular constructs", () => {
  it("grows a wrapped selection to the full sequence and stops there", () => {
    // [90, 100) ∪ [0, 88): 98 bp
    const seen = press(
      { selection: { start: 90, end: 88, wrapsOrigin: true }, anchor: 90, focus: 88 },
      [1, 1, 1, 1],
    );
    expect(seen[0]).toEqual({ start: 90, end: 89, wrapsOrigin: true });
    expect(seen[1]).toEqual({ start: 0, end: LEN, wrapsOrigin: false });
    // Previously collapsed to a 1 bp selection [90, 91)
    expect(seen[2]).toEqual({ start: 0, end: LEN, wrapsOrigin: false });
    expect(seen[3]).toEqual({ start: 0, end: LEN, wrapsOrigin: false });
  });

  it("shrinks back from a full-circle selection on the side it grew from", () => {
    const seen = press(
      { selection: { start: 90, end: 89, wrapsOrigin: true }, anchor: 90, focus: 89 },
      [1, -1, -1],
    );
    expect(seen).toEqual([
      { start: 0, end: LEN, wrapsOrigin: false },
      { start: 90, end: 89, wrapsOrigin: true },
      { start: 90, end: 88, wrapsOrigin: true },
    ]);
  });

  it("shrinks a wrapped selection back across the origin and keeps going", () => {
    const seen = press(
      { selection: { start: 90, end: 1, wrapsOrigin: true }, anchor: 90, focus: 1 },
      [-1, -1, -1, 1, 1],
    );
    expect(seen).toEqual([
      { start: 90, end: LEN, wrapsOrigin: false },
      { start: 90, end: 99, wrapsOrigin: false },
      { start: 90, end: 98, wrapsOrigin: false },
      { start: 90, end: 99, wrapsOrigin: false },
      { start: 90, end: LEN, wrapsOrigin: false },
    ]);
  });

  it("extends a selection ending at the last base across the origin", () => {
    const seen = press(
      { selection: { start: 95, end: LEN, wrapsOrigin: false }, anchor: 95, focus: LEN },
      [1, 1],
    );
    expect(seen).toEqual([
      { start: 95, end: 1, wrapsOrigin: true },
      { start: 95, end: 2, wrapsOrigin: true },
    ]);
  });

  it("extends a backward selection leftward across the origin", () => {
    const seen = press(
      { selection: { start: 0, end: 5, wrapsOrigin: false }, anchor: 5, focus: 0 },
      [-1, -1],
    );
    expect(seen).toEqual([
      { start: 99, end: 5, wrapsOrigin: true },
      { start: 98, end: 5, wrapsOrigin: true },
    ]);
  });

  it("moves the end of a wrapped selection by a row instead of selecting its complement", () => {
    const [sel] = press(
      { selection: { start: 90, end: 5, wrapsOrigin: true }, anchor: 90, focus: 5 },
      [20],
    );
    expect(sel).toEqual({ start: 90, end: 25, wrapsOrigin: true });
  });

  it("rebuilds the ends from a wrapped selection whose refs are stale", () => {
    // Refs left over from an earlier, unrelated selection
    const [sel] = press(
      { selection: { start: 90, end: 5, wrapsOrigin: true }, anchor: 40, focus: 50 },
      [1],
    );
    expect(sel).toEqual({ start: 90, end: 6, wrapsOrigin: true });
  });

  it("keeps 1 bp when shrinking to nothing, or leaves a caret in Direct Edit mode", () => {
    const start = {
      selection: { start: 99, end: LEN, wrapsOrigin: false },
      anchor: 99,
      focus: LEN,
    };
    expect(press(start, [-1])).toEqual([{ start: 98, end: 99, wrapsOrigin: false }]);
    expect(press({ ...start, collapseToCaret: true }, [-1])).toEqual([{ caret: 99 }]);
  });

  it("starts a selection from the caret", () => {
    expect(press({ cursorBp: 0 }, [-1])).toEqual([{ start: 99, end: LEN, wrapsOrigin: false }]);
    expect(press({ cursorBp: 10 }, [1])).toEqual([{ start: 10, end: 11, wrapsOrigin: false }]);
  });

  it("reveals the base just inside the moving end", () => {
    const r = nudgeSelection(
      base({ selection: { start: 95, end: LEN, wrapsOrigin: false }, anchor: 95, focus: LEN }),
    );
    expect(r).toMatchObject({ kind: "selection", revealBp: 0 });
  });
});

describe("nudgeSelection on linear constructs", () => {
  it("clamps at both ends", () => {
    expect(
      press(
        { circular: false, selection: { start: 95, end: LEN, wrapsOrigin: false }, anchor: 95, focus: LEN },
        [1],
      ),
    ).toEqual([{ start: 95, end: LEN, wrapsOrigin: false }]);
    expect(press({ circular: false, cursorBp: 0 }, [-1])).toEqual([
      { start: 0, end: 1, wrapsOrigin: false },
    ]);
  });

  it("flips across the anchor when shrinking to nothing", () => {
    expect(
      press(
        { circular: false, selection: { start: 10, end: 11, wrapsOrigin: false }, anchor: 10, focus: 11 },
        [-1],
      ),
    ).toEqual([{ start: 9, end: 10, wrapsOrigin: false }]);
  });

  it("returns null for an empty sequence", () => {
    expect(nudgeSelection(base({ seqLength: 0 }))).toBeNull();
  });
});
