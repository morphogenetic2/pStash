import { useCallback } from "react";
import { nudgeSelection } from "./sequence-selection-nudge";
import { findRowAtY } from "./adaptive-row-layout";
import type { SequenceInput } from "./sequence-input";

export function useSequenceKeyboard(input: SequenceInput) {
  const {
    refs,
    propsRef,
    getLogicalSize,
    getRowLayoutTable,
    scheduleRender,
    emitThrottledSelection,
    ensureBpVisible,
  } = input;
  const {
    scrollRef,
    activeSelectionRef,
    selectionAnchorRef,
    selectionFocusRef,
    caretBlinkVisibleRef,
  } = refs;

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLCanvasElement>) => {
      const { width, height } = getLogicalSize();
      const table = getRowLayoutTable(width);
      const m = table.baseMetrics;
      const basesPerRow = table.basesPerRow;
      const len = propsRef.current.seqLength;
      const maxScroll = Math.max(0, table.totalHeight - height);
      const sc = scrollRef.current;
      const isDirect = Boolean(propsRef.current.directEditMode);
      const isRna = propsRef.current.construct.moleculeType === "RNA";
      const isProtein = propsRef.current.construct.moleculeType === "protein";

      // Shift+Arrow nudging (1 bp / 1 row) works in both Locked and Direct Edit modes
      if (
        e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        (e.key === "ArrowLeft" ||
          e.key === "ArrowRight" ||
          e.key === "ArrowUp" ||
          e.key === "ArrowDown")
      ) {
        e.preventDefault();
        if (len <= 0) return;
        const step =
          e.key === "ArrowLeft"
            ? -1
            : e.key === "ArrowRight"
              ? 1
              : e.key === "ArrowUp"
                ? -basesPerRow
                : basesPerRow;
        const result = nudgeSelection({
          selection: activeSelectionRef.current,
          anchor: selectionAnchorRef.current,
          focus: selectionFocusRef.current,
          cursorBp: propsRef.current.cursorBp ?? null,
          step,
          seqLength: len,
          circular: propsRef.current.construct.topology === "circular",
          collapseToCaret: isDirect,
        });
        if (!result) return;
        if (result.kind === "caret") {
          selectionAnchorRef.current = result.bp;
          selectionFocusRef.current = result.bp;
          activeSelectionRef.current = null;
          emitThrottledSelection(null, true);
          caretBlinkVisibleRef.current = true;
          propsRef.current.onCursorChange?.(result.bp);
          ensureBpVisible(result.bp);
          scheduleRender();
          return;
        }
        selectionAnchorRef.current = result.anchor;
        selectionFocusRef.current = result.focus;
        activeSelectionRef.current = result.selection;
        emitThrottledSelection(result.selection, true);
        ensureBpVisible(result.revealBp);
        scheduleRender();
        return;
      }

      // Direct Edit mode: caret navigation, base typing (both lower & Shift+uppercase), Backspace & Delete
      if (isDirect && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (
          !e.shiftKey &&
          (e.key === "ArrowLeft" ||
            e.key === "ArrowRight" ||
            e.key === "ArrowUp" ||
            e.key === "ArrowDown")
        ) {
          e.preventDefault();
          const sel = activeSelectionRef.current;
          let nextCaret: number;
          if (sel) {
            nextCaret =
              e.key === "ArrowLeft" || e.key === "ArrowUp" ? sel.start : sel.end;
            activeSelectionRef.current = null;
            emitThrottledSelection(null, true);
          } else {
            const cur = propsRef.current.cursorBp ?? 0;
            const d =
              e.key === "ArrowLeft"
                ? -1
                : e.key === "ArrowRight"
                  ? 1
                  : e.key === "ArrowUp"
                    ? -basesPerRow
                    : basesPerRow;
            nextCaret = Math.max(0, Math.min(len, cur + d));
          }
          caretBlinkVisibleRef.current = true;
          selectionAnchorRef.current = nextCaret;
          selectionFocusRef.current = nextCaret;
          propsRef.current.onCursorChange?.(nextCaret);
          ensureBpVisible(nextCaret);
          scheduleRender();
          return;
        }
        if (propsRef.current.stagedEdit) {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            propsRef.current.onDirectEditKey?.({ kind: "commit" });
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            propsRef.current.onDirectEditKey?.({ kind: "cancel" });
            return;
          }
        }
        if (e.key === "Backspace") {
          e.preventDefault();
          caretBlinkVisibleRef.current = true;
          propsRef.current.onDirectEditKey?.({ kind: "backspace" });
          return;
        }
        if (e.key === "Delete") {
          e.preventDefault();
          caretBlinkVisibleRef.current = true;
          propsRef.current.onDirectEditKey?.({ kind: "delete" });
          return;
        }
        if (!isProtein && e.key.length === 1) {
          const upper = e.key.toUpperCase();
          const valid = isRna ? /^[ACGTU]$/.test(upper) : /^[ACGT]$/.test(upper);
          if (valid) {
            e.preventDefault();
            caretBlinkVisibleRef.current = true;
            propsRef.current.onDirectEditKey?.({
              kind: "type",
              base: isRna && upper === "T" ? "U" : upper,
            });
            return;
          }
        }
      }

      let delta = 0;
      const curTopRow = findRowAtY(table.offsets, sc.targetScrollTop);
      const curRowStep = table.rows[curTopRow]?.rowHeight ?? m.rowHeight;

      if (e.key === "ArrowDown") delta = curRowStep;
      else if (e.key === "ArrowUp") delta = -(table.rows[Math.max(0, curTopRow - 1)]?.rowHeight ?? curRowStep);
      else if (e.key === "PageDown") delta = Math.max(curRowStep, height * 0.85);
      else if (e.key === "PageUp") delta = -Math.max(curRowStep, height * 0.85);
      else if (e.key === "Home") {
        e.preventDefault();
        sc.glideActive = false;
        sc.targetScrollTop = 0;
        scheduleRender();
        return;
      } else if (e.key === "End") {
        e.preventDefault();
        sc.glideActive = false;
        sc.targetScrollTop = maxScroll;
        scheduleRender();
        return;
      } else {
        return;
      }

      e.preventDefault();
      sc.glideActive = false;
      sc.targetScrollTop = Math.max(0, Math.min(maxScroll, sc.targetScrollTop + delta));
      scheduleRender();
    },
    [emitThrottledSelection, ensureBpVisible, getLogicalSize, getRowLayoutTable, scheduleRender]
  );

  return handleKeyDown;
}
