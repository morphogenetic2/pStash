/**
 * Compact floating OK / Cancel action bar anchored directly below the leading
 * base of a live inline staged edit on SequenceCanvas.
 *
 * - No text input or modal blocking the DNA — bases are edited/struck through
 *   directly on the sequence canvas itself.
 * - Shows a compact delta badge (+N bp / -N bp / M->N bp), an optional CDS
 *   frameshift warning icon with tooltip, and crisp OK (Enter) / Cancel (Esc)
 *   buttons.
 * - Smoothly tracks the leading base's screen position if the user scrolls or
 *   resizes while staging.
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Check, X } from "lucide-react";
import { type Construct, checkEditCdsImpact, reverseComplement } from "@pstash/bio-core";
import type { SequenceCanvasAnchorRect } from "../../canvas";
import {
  type StagedSequenceEdit,
  cleanInlineSequenceInput,
  computeActionBarPosition,
  computeSpanLength,
} from "../../lib/inline-sequence-edit";

interface InlineSequenceEditPopoverProps {
  staged: StagedSequenceEdit;
  construct: Construct;
  theme: "dark" | "light";
  nudgeNonce?: number;
  getAnchorRect: () => SequenceCanvasAnchorRect | null;
  /** Push-based subscription notified whenever SequenceCanvas scrolls or resizes. */
  subscribeViewportChange?: (listener: () => void) => () => void;
  onPasteSequence: (rawText: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export const InlineSequenceEditPopover: React.FC<InlineSequenceEditPopoverProps> = ({
  staged,
  construct,
  theme,
  nudgeNonce = 0,
  getAnchorRect,
  subscribeViewportChange,
  onPasteSequence,
  onConfirm,
  onCancel,
}) => {
  const isDark = theme === "dark";
  const isDelete = staged.mode === "delete";
  const isReplace = staged.mode === "replace";
  const unit = construct.moleculeType === "RNA" ? "nt" : "bp";

  const barRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<SequenceCanvasAnchorRect | null>(() =>
    getAnchorRect(),
  );
  const [barSize, setBarSize] = useState({ width: 204, height: 34 });
  const [nudged, setNudged] = useState(false);

  // Brief visual highlight when the user clicks away on the canvas without confirming/cancelling
  useEffect(() => {
    if (nudgeNonce <= 0) return;
    setNudged(true);
    const id = window.setTimeout(() => setNudged(false), 650);
    return () => window.clearTimeout(id);
  }, [nudgeNonce]);

  const syncAnchor = useCallback(() => {
    const next = getAnchorRect();
    setAnchor((prev) => {
      if (!next && !prev) return prev;
      if (
        prev &&
        next &&
        Math.abs(prev.x - next.x) < 0.5 &&
        Math.abs(prev.y - next.y) < 0.5 &&
        Math.abs(prev.height - next.height) < 0.5
      ) {
        return prev;
      }
      return next;
    });
  }, [getAnchorRect]);

  // Re-sync immediately when staged edit coordinates or construct layout change
  useLayoutEffect(() => {
    syncAnchor();
  }, [syncAnchor, staged, construct]);

  // Push-based anchor tracking via SequenceCanvas scroll/resize callback + window resize/scroll
  useEffect(() => {
    const unsub = subscribeViewportChange?.(syncAnchor);
    window.addEventListener("resize", syncAnchor, { passive: true });
    window.addEventListener("scroll", syncAnchor, { capture: true, passive: true });
    return () => {
      unsub?.();
      window.removeEventListener("resize", syncAnchor);
      window.removeEventListener("scroll", syncAnchor, true);
    };
  }, [subscribeViewportChange, syncAnchor]);

  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (
      rect.width > 0 &&
      rect.height > 0 &&
      (Math.abs(rect.width - barSize.width) > 1 ||
        Math.abs(rect.height - barSize.height) > 1)
    ) {
      setBarSize({ width: rect.width, height: rect.height });
    }
  }, [barSize.width, barSize.height, staged]);

  // Global Enter / Esc / Ctrl+Z / Ctrl+Shift+V & Paste interception while staging
  // (capture phase so App.tsx global handlers never mutate the construct underneath the staged draft)
  useEffect(() => {
    const isEditable = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(
        el &&
          (el.tagName === "INPUT" ||
            el.tagName === "TEXTAREA" ||
            el.isContentEditable),
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      } else if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "v"
      ) {
        // Intercept Ctrl+Shift+V (paste reverse complement) into the staged draft
        e.preventDefault();
        e.stopPropagation();
        if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
          void navigator.clipboard
            .readText()
            .then((text) => {
              const cleaned = cleanInlineSequenceInput(
                text,
                construct.moleculeType,
              ).sequence;
              if (cleaned) {
                const rc = reverseComplement(
                  cleaned,
                  construct.moleculeType === "RNA",
                );
                onPasteSequence(rc);
              }
            })
            .catch(() => {});
        }
      } else if (
        e.key === "Enter" &&
        !e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        e.preventDefault();
        e.stopPropagation();
        onConfirm();
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target)) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!text) return;
      e.preventDefault();
      e.stopPropagation();
      onPasteSequence(text);
    };

    window.addEventListener("pstash:cancel-inline-edit", onCancel);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("paste", onPaste, true);
    return () => {
      window.removeEventListener("pstash:cancel-inline-edit", onCancel);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("paste", onPaste, true);
    };
  }, [construct.moleculeType, onConfirm, onCancel, onPasteSequence]);

  const spanLen = useMemo(
    () =>
      computeSpanLength(
        construct.sequence.length,
        staged.start,
        staged.end,
        staged.wrapsOrigin,
      ),
    [construct.sequence.length, staged.start, staged.end, staged.wrapsOrigin],
  );

  const impact = useMemo(() => {
    if (construct.moleculeType === "protein") return null;
    if (staged.wrapsOrigin && construct.topology !== "circular") return null;
    const end = staged.mode === "insert" ? staged.start : staged.end;
    const rep = isDelete ? "" : staged.sequence;
    if (!isDelete && rep.length === 0) return null;
    try {
      return checkEditCdsImpact(construct, staged.start, end, rep);
    } catch {
      return null;
    }
  }, [construct, staged, isDelete]);

  const layout = useMemo(() => {
    if (!anchor) return null;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    return computeActionBarPosition(
      anchor,
      barSize.width,
      barSize.height,
      vw,
      vh,
    );
  }, [anchor, barSize.width, barSize.height]);

  if (typeof document === "undefined" || !layout) return null;

  const badgeText = isDelete
    ? `−${spanLen.toLocaleString()} ${unit}`
    : isReplace
      ? `${spanLen.toLocaleString()}→${staged.sequence.length.toLocaleString()} ${unit}`
      : `+${staged.sequence.length.toLocaleString()} ${unit}`;

  const badgeClass = isDelete
    ? isDark
      ? "bg-rose-500/20 text-rose-300 border-rose-500/35"
      : "bg-rose-50 text-rose-700 border-rose-200"
    : isReplace
      ? isDark
        ? "bg-amber-500/20 text-amber-300 border-amber-500/35"
        : "bg-amber-50 text-amber-800 border-amber-200"
      : isDark
        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/35"
        : "bg-emerald-50 text-emerald-700 border-emerald-200";

  const okBtnClass = isDelete
    ? "bg-rose-600 hover:bg-rose-500 text-white"
    : isReplace
      ? "bg-amber-600 hover:bg-amber-500 text-white"
      : "bg-emerald-600 hover:bg-emerald-500 text-white";

  const dangerImpact =
    impact && impact.severity === "danger" && impact.affectedFeatures.length > 0
      ? impact.affectedFeatures.find(
          (f) => f.frameshift || f.introducesPrematureStop,
        ) ?? impact.affectedFeatures[0]
      : null;

  const content = (
    <div
      ref={barRef}
      role="toolbar"
      data-inline-staged-edit="true"
      aria-label={
        isDelete
          ? "Confirm inline base deletion"
          : isReplace
            ? "Confirm inline base replacement"
            : "Confirm inline base insertion"
      }
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        position: "fixed",
        left: `${layout.left}px`,
        top: `${layout.top}px`,
        zIndex: 80,
      }}
      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border shadow-xl backdrop-blur-md select-none transition-all ${
        nudged
          ? isDark
            ? "bg-[#141824]/95 border-amber-400 ring-2 ring-amber-400/50 text-slate-100 shadow-black/60 scale-[1.03]"
            : "bg-white/98 border-amber-500 ring-2 ring-amber-400/50 text-slate-900 shadow-slate-900/20 scale-[1.03]"
          : isDark
            ? "bg-[#141824]/95 border-white/15 text-slate-100 shadow-black/60"
            : "bg-white/98 border-slate-300 text-slate-900 shadow-slate-900/20"
      }`}
    >
      {/* Pointer caret toward exact leading base */}
      <div
        aria-hidden="true"
        style={{ left: `${layout.caretLeft}px` }}
        className={`pointer-events-none absolute w-2 h-2 rotate-45 border ${
          layout.placement === "below"
            ? "-top-[4.5px] border-r-0 border-b-0"
            : "-bottom-[4.5px] border-l-0 border-t-0"
        } ${
          isDark
            ? "bg-[#141824] border-white/15"
            : "bg-white border-slate-300"
        }`}
      />

      <span
        className={`px-1.5 py-0.5 rounded border font-mono text-[10.5px] font-semibold leading-none ${badgeClass}`}
      >
        {badgeText}
      </span>

      {dangerImpact && (
        <span
          title={`CDS impact in ${dangerImpact.featureName}: ${dangerImpact.summary}`}
          className={`inline-flex items-center ${
            isDark ? "text-amber-300" : "text-amber-600"
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
        </span>
      )}

      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onConfirm();
        }}
        title={isDelete ? "Confirm deletion (Enter)" : "Apply edit (Enter)"}
        className={`px-2 py-0.5 rounded text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${okBtnClass}`}
      >
        <Check className="w-3 h-3" />
        <span>OK</span>
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }}
        title="Discard changes (Esc)"
        className={`px-1.5 py-0.5 rounded text-[11px] font-medium inline-flex items-center gap-0.5 transition-colors cursor-pointer ${
          isDark
            ? "text-slate-300 hover:bg-white/10 hover:text-slate-100"
            : "text-slate-600 hover:bg-slate-200/80 hover:text-slate-900"
        }`}
      >
        <X className="w-3 h-3" />
        <span>Cancel</span>
      </button>
    </div>
  );

  return createPortal(content, document.body);
};
