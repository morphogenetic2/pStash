/**
 * Pure state transitions & geometry helpers for live inline sequence editing
 * on SequenceCanvas:
 *  - Insert / Replace: stages new bases directly on the DNA strand inside a
 *    highlighted box with OK / Cancel buttons anchored below the leading base.
 *  - Delete: highlights and strikes through the targeted bases directly on the
 *    DNA strand (extending on repeated Backspace / Delete) with OK / Cancel
 *    buttons anchored below the leading base.
 */

import {
  type Construct,
  type CutSite,
  cleanPastedDna,
  insertSequence,
  replaceRange,
} from "@pstash/bio-core";
import type {
  DirectEditKeyAction,
  SequenceCanvasAnchorRect,
  SequenceSelection,
} from "../canvas";

export type InlineSequenceEditMode = "insert" | "replace" | "delete";

export interface StagedSequenceEdit {
  mode: InlineSequenceEditMode;
  /** 0-indexed start coordinate in the ORIGINAL (unmodified) construct */
  start: number;
  /** 0-indexed exclusive end coordinate in the ORIGINAL construct (equals `start` for insert) */
  end: number;
  /** True when a circular selection wraps across the origin (start > end) */
  wrapsOrigin: boolean;
  /** Accumulated staged bases for insert / replace (empty string for delete) */
  sequence: string;
}

export interface StagedPreviewResult {
  construct: Construct;
  cutSites: CutSite[];
  /** Visual highlight range in the RENDERED preview construct */
  visual: {
    mode: InlineSequenceEditMode;
    start: number;
    end: number;
    wrapsOrigin: boolean;
  };
  /** 0-indexed leading base coordinate in the rendered construct for anchoring OK/Cancel */
  leadingBp: number;
  /** Blinking caret coordinate in the rendered construct (null for delete) */
  caretBp: number | null;
}

export interface ActionBarLayout {
  left: number;
  top: number;
  placement: "below" | "above";
  caretLeft: number;
}

/**
 * Computes the number of bases covered by `[start, end)` (origin-wrapping safe).
 */
export function computeSpanLength(
  seqLength: number,
  start: number,
  end: number,
  wrapsOrigin: boolean,
): number {
  if (seqLength <= 0) return 0;
  const s = Math.max(0, Math.min(seqLength, Math.floor(start)));
  const e = Math.max(0, Math.min(seqLength, Math.floor(end)));
  if (wrapsOrigin && s > e) {
    return seqLength - s + e;
  }
  return Math.max(0, e - s);
}

/**
 * Cleans pasted DNA/RNA for appending into a live staged insert/replace.
 */
export function cleanInlineSequenceInput(
  raw: string,
  moleculeType: Construct["moleculeType"],
): { sequence: string; ignoredCount: number } {
  const cleaned = cleanPastedDna(raw, true);
  if (moleculeType === "RNA") {
    return {
      sequence: cleaned.sequence.replace(/T/g, "U"),
      ignoredCount: cleaned.strippedCount,
    };
  }
  return {
    sequence: cleaned.sequence,
    ignoredCount: cleaned.strippedCount,
  };
}

/**
 * Advances the live `StagedSequenceEdit` state on a Direct Edit keystroke.
 *
 * - Starting fresh:
 *   - `type`: starts an inline `insert` at `cursorBp` (or `replace` over `selection`).
 *   - `backspace`: starts a `delete` strikethrough over `selection` or `[cursorBp-1, cursorBp)`.
 *   - `delete`: starts a `delete` strikethrough over `selection` or `[cursorBp, cursorBp+1)`.
 * - While already staging:
 *   - `insert` / `replace`: `type` appends bases; `backspace` removes last typed base
 *     (returning `null` once empty so staging exits cleanly).
 *   - `delete`: `backspace` extends strikethrough 1 bp leftward (if not origin-wrapping);
 *     `delete` extends strikethrough 1 bp rightward; `type` switches to `replace` with that base!
 */
export function applyDirectEditKeyToDraft(
  current: StagedSequenceEdit | null,
  action: DirectEditKeyAction,
  construct: Pick<Construct, "sequence" | "topology" | "moleculeType">,
  selection: SequenceSelection | null,
  cursorBp: number | null,
): StagedSequenceEdit | null {
  if (construct.moleculeType === "protein") return null;
  if (
    action.kind === "commit" ||
    action.kind === "cancel" ||
    action.kind === "click_away"
  ) {
    return current;
  }

  const seqLen = construct.sequence.length;
  const isCircular = construct.topology === "circular";

  if (current) {
    if (current.mode === "insert" || current.mode === "replace") {
      if (action.kind === "type") {
        return {
          ...current,
          sequence: current.sequence + action.base,
        };
      }
      if (action.kind === "backspace") {
        if (current.sequence.length <= 1) {
          return null;
        }
        return {
          ...current,
          sequence: current.sequence.slice(0, -1),
        };
      }
      // Forward Delete while staging insert/replace is a no-op (keep staged bases safe)
      return current;
    }

    // current.mode === "delete"
    if (action.kind === "backspace") {
      if (!current.wrapsOrigin && current.start > 0) {
        return { ...current, start: current.start - 1 };
      }
      return current;
    }
    if (action.kind === "delete") {
      if (!current.wrapsOrigin && current.end < seqLen) {
        return { ...current, end: current.end + 1 };
      }
      return current;
    }
    if (action.kind === "type") {
      // Typing a base while bases are struck through smoothly converts to inline Replace!
      return {
        ...current,
        mode: "replace",
        sequence: action.base,
      };
    }
    return current;
  }

  // No active staged edit yet -> create one
  const hasSelection = Boolean(
    selection &&
      computeSpanLength(
        seqLen,
        selection.start,
        selection.end,
        Boolean(selection.wrapsOrigin && isCircular),
      ) > 0,
  );

  if (action.kind === "type") {
    if (hasSelection && selection) {
      const wraps = Boolean(
        isCircular && (selection.wrapsOrigin || selection.start > selection.end),
      );
      return {
        mode: "replace",
        start: selection.start,
        end: selection.end,
        wrapsOrigin: wraps,
        sequence: action.base,
      };
    }
    const caret = Math.max(0, Math.min(seqLen, cursorBp ?? 0));
    return {
      mode: "insert",
      start: caret,
      end: caret,
      wrapsOrigin: false,
      sequence: action.base,
    };
  }

  if (hasSelection && selection) {
    const wraps = Boolean(
      isCircular && (selection.wrapsOrigin || selection.start > selection.end),
    );
    return {
      mode: "delete",
      start: selection.start,
      end: selection.end,
      wrapsOrigin: wraps,
      sequence: "",
    };
  }

  const caret = Math.max(0, Math.min(seqLen, cursorBp ?? 0));
  if (action.kind === "backspace") {
    if (caret <= 0) return null;
    return {
      mode: "delete",
      start: caret - 1,
      end: caret,
      wrapsOrigin: false,
      sequence: "",
    };
  }

  // action.kind === "delete"
  if (caret >= seqLen) return null;
  return {
    mode: "delete",
    start: caret,
    end: caret + 1,
    wrapsOrigin: false,
    sequence: "",
  };
}

/**
 * Appends pasted DNA/RNA bases directly into an active staged edit instead of
 * letting a global paste handler mutate the underlying construct underneath it.
 * - For `insert` / `replace`: appends cleaned bases to the staged sequence.
 * - For `delete`: converts the struck-through deletion into an inline `replace`
 *   with the pasted bases.
 */
export function applyPasteToDraft(
  current: StagedSequenceEdit | null,
  rawPastedText: string,
  moleculeType: Construct["moleculeType"],
): StagedSequenceEdit | null {
  if (!current || moleculeType === "protein") return current;
  const cleaned = cleanInlineSequenceInput(rawPastedText, moleculeType).sequence;
  if (!cleaned) return current;
  if (current.mode === "delete") {
    return {
      ...current,
      mode: "replace",
      sequence: cleaned,
    };
  }
  return {
    ...current,
    sequence: current.sequence + cleaned,
  };
}

/**
 * Shifts non-overlapping restriction cut sites during live insert/replace preview
 * so enzyme labels move smoothly with downstream DNA without rescanning REBASE on every keystroke.
 */
function shiftCutSitesForPreview(
  cutSites: CutSite[],
  editStart: number,
  editEnd: number,
  insertedLen: number,
  wrapsOrigin: boolean,
): CutSite[] {
  if (wrapsOrigin) return [];
  const delta = insertedLen - (editEnd - editStart);
  if (delta === 0 && editStart === editEnd) return cutSites;

  const shifted: CutSite[] = [];
  for (const s of cutSites) {
    if (s.recognitionEnd <= editStart) {
      shifted.push(s);
    } else if (s.recognitionStart >= editEnd) {
      shifted.push({
        ...s,
        recognitionStart: s.recognitionStart + delta,
        recognitionEnd: s.recognitionEnd + delta,
        topCut: s.topCut + delta,
        bottomCut: s.bottomCut + delta,
      });
    }
    // Cut sites intersecting the edited span are omitted until commit & rescan
  }
  return shifted;
}

/**
 * Builds the live preview construct + visual highlight range for `SequenceCanvas`.
 * - For `delete`: keeps the original construct untouched and marks `[start, end)` for strikethrough.
 * - For `insert` / `replace`: splices the staged bases directly into the rendered construct so
 *   complement bases, AA translations, features, and downstream DNA update live inside the box!
 */
export function buildStagedPreview(
  construct: Construct,
  cutSites: CutSite[],
  staged: StagedSequenceEdit,
): StagedPreviewResult {
  if (staged.mode === "delete") {
    return {
      construct,
      cutSites,
      visual: {
        mode: "delete",
        start: staged.start,
        end: staged.end,
        wrapsOrigin: staged.wrapsOrigin,
      },
      leadingBp: staged.start,
      caretBp: null,
    };
  }

  try {
    if (staged.mode === "insert") {
      const preview = insertSequence(construct, staged.start, staged.sequence);
      const end = staged.start + staged.sequence.length;
      return {
        construct: preview,
        cutSites: shiftCutSitesForPreview(
          cutSites,
          staged.start,
          staged.start,
          staged.sequence.length,
          false,
        ),
        visual: {
          mode: "insert",
          start: staged.start,
          end,
          wrapsOrigin: false,
        },
        leadingBp: staged.start,
        caretBp: end,
      };
    }

    // replace
    const preview = replaceRange(construct, staged.start, staged.end, staged.sequence);
    const insertAt = staged.wrapsOrigin
      ? Math.max(0, Math.min(preview.sequence.length, staged.start - staged.end))
      : Math.min(staged.start, preview.sequence.length);
    const end = Math.min(preview.sequence.length, insertAt + staged.sequence.length);
    return {
      construct: preview,
      cutSites: shiftCutSitesForPreview(
        cutSites,
        staged.start,
        staged.end,
        staged.sequence.length,
        staged.wrapsOrigin,
      ),
      visual: {
        mode: "replace",
        start: insertAt,
        end,
        wrapsOrigin: false,
      },
      leadingBp: insertAt,
      caretBp: end,
    };
  } catch {
    return {
      construct,
      cutSites,
      visual: {
        mode: staged.mode,
        start: staged.start,
        end: staged.end,
        wrapsOrigin: staged.wrapsOrigin,
      },
      leadingBp: staged.start,
      caretBp: staged.start,
    };
  }
}

/**
 * Computes a viewport-clamped position directly below (or flipped above) the leading base.
 */
export function computeActionBarPosition(
  anchor: SequenceCanvasAnchorRect,
  barWidth: number,
  barHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 10,
  gap = 6,
): ActionBarLayout {
  const maxLeft = Math.max(margin, viewportWidth - barWidth - margin);
  const idealLeft = anchor.x - 12;
  const left = Math.max(margin, Math.min(maxLeft, idealLeft));

  const belowTop = anchor.y + anchor.height + gap;
  const fitsBelow = belowTop + barHeight <= viewportHeight - margin;
  const aboveTop = anchor.y - barHeight - gap;

  let top: number;
  let placement: "below" | "above";
  if (fitsBelow || aboveTop < margin) {
    placement = "below";
    top = Math.max(margin, Math.min(Math.max(margin, viewportHeight - barHeight - margin), belowTop));
  } else {
    placement = "above";
    top = Math.max(margin, aboveTop);
  }

  const caretLeft = Math.max(12, Math.min(barWidth - 12, anchor.x - left + 4));
  return { left, top, placement, caretLeft };
}
