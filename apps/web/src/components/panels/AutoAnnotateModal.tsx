import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Search, Sparkles, X } from "lucide-react";
import type { AnnotationHit, Feature } from "@pstash/bio-core";
import { useModalFocusTrap } from "../common";
import {
  getFeatureSpan,
  getFeatureSwatchStyle,
  resolveFeatureColor,
} from "./panelTheme";

export interface AutoAnnotateModalProps {
  isOpen: boolean;
  isDark: boolean;
  constructName: string;
  seqLength: number;
  candidates: readonly Feature[];
  hits: readonly AnnotationHit[];
  modalTitle?: string;
  sourceSubtitle?: string;
  onPreviewRange?: (start: number, end: number) => void;
  onClose: () => void;
  onApply: (selectedFeatures: Feature[]) => void;
}

function matchHitForFeature(
  feature: Feature,
  hits: readonly AnnotationHit[],
  seqLength: number,
): AnnotationHit | undefined {
  const span = getFeatureSpan(feature, seqLength);
  return hits.find(
    (h) =>
      h.name === feature.name &&
      h.strand === feature.strand &&
      h.start === span.start &&
      h.end === span.end,
  );
}

export const AutoAnnotateModal: React.FC<AutoAnnotateModalProps> = ({
  isOpen,
  isDark,
  constructName,
  seqLength,
  candidates,
  hits,
  modalTitle,
  sourceSubtitle,
  onPreviewRange,
  onClose,
  onApply,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocusTrap(isOpen, dialogRef, onClose);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [filterQuery, setFilterQuery] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIds(new Set(candidates.map((f) => f.id)));
    setFilterQuery("");
  }, [isOpen, candidates]);

  const rows = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return candidates
      .map((feature) => {
        const span = getFeatureSpan(feature, seqLength);
        const hit = matchHitForFeature(feature, hits, seqLength);
        return { feature, span, hit };
      })
      .filter(({ feature }) => {
        if (!q) return true;
        return (
          feature.name.toLowerCase().includes(q) ||
          feature.type.toLowerCase().includes(q) ||
          (feature.notes?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => a.span.start - b.span.start);
  }, [candidates, hits, seqLength, filterQuery]);

  if (!isOpen || typeof document === "undefined") return null;

  const selectedCount = candidates.filter((f) => selectedIds.has(f.id)).length;
  const allVisibleSelected =
    rows.length > 0 && rows.every((r) => selectedIds.has(r.feature.id));

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const r of rows) next.add(r.feature.id);
      return next;
    });
  };

  const deselectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const r of rows) next.delete(r.feature.id);
      return next;
    });
  };

  const handleConfirm = () => {
    const chosen = candidates.filter((f) => selectedIds.has(f.id));
    if (chosen.length === 0) return;
    onApply(chosen);
    onClose();
  };

  const mutedText = isDark ? "text-slate-400" : "text-slate-600";
  const inputClass = isDark
    ? "bg-[#0B0D12] border border-white/15 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
    : "bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none";

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`w-full max-w-2xl h-[min(660px,85vh)] rounded-2xl border shadow-2xl overflow-hidden flex flex-col cg-modal-in ${
          isDark
            ? "bg-[#141824] border-white/15 text-slate-100"
            : "bg-white border-slate-200 text-slate-900"
        }`}
      >
        {/* Pinned Header */}
        <div
          className={`shrink-0 flex items-center justify-between px-5 py-3.5 border-b ${
            isDark ? "border-white/10" : "border-slate-200"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                isDark
                  ? "bg-amber-500/15 text-amber-300"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm font-semibold truncate">
                {modalTitle ?? `Detect Common Features — ${constructName}`}
              </h2>
              <p className={`text-[11px] mt-0.5 ${mutedText}`}>
                {sourceSubtitle ? `${sourceSubtitle} · ` : ""}
                Found {candidates.length} new feature
                {candidates.length === 1 ? "" : "s"}. Select which ones to add.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close auto-annotate review modal"
            className={`p-1.5 rounded-lg cursor-pointer ${
              isDark
                ? "text-slate-400 hover:bg-white/10 hover:text-slate-100"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pinned Filter & Select Controls */}
        <div
          className={`shrink-0 px-5 py-3 flex flex-wrap items-center justify-between gap-2 border-b ${
            isDark ? "border-white/[0.08]" : "border-slate-100"
          }`}
        >
          <div className="relative flex-1 min-w-[180px]">
            <Search
              className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${mutedText}`}
            />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter detected features by name or type..."
              aria-label="Filter detected features"
              className={`w-full h-8 pl-8 pr-2.5 rounded-lg text-xs ${inputClass}`}
            />
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={selectAllVisible}
              disabled={allVisibleSelected}
              className={`h-7 px-2.5 rounded-md text-[11px] font-medium cursor-pointer disabled:opacity-40 ${
                isDark
                  ? "bg-white/[0.07] hover:bg-white/[0.13] text-slate-200"
                  : "bg-slate-100 hover:bg-slate-200 text-slate-800"
              }`}
            >
              Select All
            </button>
            <button
              type="button"
              onClick={deselectAllVisible}
              disabled={selectedCount === 0}
              className={`h-7 px-2.5 rounded-md text-[11px] font-medium cursor-pointer disabled:opacity-40 ${
                isDark
                  ? "bg-white/[0.07] hover:bg-white/[0.13] text-slate-200"
                  : "bg-slate-100 hover:bg-slate-200 text-slate-800"
              }`}
            >
              Deselect All
            </button>
            <span
              className={`font-mono text-[11px] px-2 py-0.5 rounded-md ${
                isDark
                  ? "bg-indigo-500/20 text-indigo-200"
                  : "bg-indigo-50 text-indigo-800"
              }`}
            >
              {selectedCount} / {candidates.length}
            </span>
          </div>
        </div>

        {/* Dedicated Scrollable Features Table */}
        <div className="flex-1 min-h-0 px-5 py-3 flex flex-col">
          <div
            className={`flex-1 min-h-0 overflow-y-auto rounded-xl border ${
              isDark ? "border-white/10" : "border-slate-200"
            }`}
          >
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 z-10">
                <tr
                  className={`text-[11px] text-left border-b ${
                    isDark
                      ? "bg-[#1B2030] border-white/10 text-slate-300"
                      : "bg-slate-50 border-slate-200 text-slate-600"
                  }`}
                >
                  <th className="py-2 px-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Toggle all visible detected features"
                      checked={allVisibleSelected}
                      onChange={() =>
                        allVisibleSelected
                          ? deselectAllVisible()
                          : selectAllVisible()
                      }
                      className="accent-indigo-600 cursor-pointer"
                    />
                  </th>
                  <th className="py-2 px-2 font-medium">Feature</th>
                  <th className="py-2 px-2 font-medium w-28">Type</th>
                  <th className="py-2 px-2 font-medium w-44">Location</th>
                  <th className="py-2 px-3 font-medium w-28 text-right">Match</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className={`py-8 text-center text-xs ${mutedText}`}
                    >
                      No detected features match &ldquo;{filterQuery}&rdquo;.
                    </td>
                  </tr>
                ) : (
                  rows.map(({ feature, span, hit }) => {
                    const checked = selectedIds.has(feature.id);
                    const color = resolveFeatureColor(feature);
                    const displayEnd = span.end === 0 ? seqLength : span.end;
                    return (
                      <tr
                        key={feature.id}
                        onClick={() => toggleOne(feature.id)}
                        className={`border-b last:border-b-0 transition-colors cursor-pointer ${
                          isDark
                            ? checked
                              ? "border-white/[0.06] bg-indigo-500/[0.07] hover:bg-indigo-500/[0.12]"
                              : "border-white/[0.06] hover:bg-white/[0.04]"
                            : checked
                              ? "border-slate-100 bg-indigo-50/50 hover:bg-indigo-50"
                              : "border-slate-100 hover:bg-slate-50"
                        }`}
                      >
                        <td
                          className="py-2 px-3"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            aria-label={`Select ${feature.name}`}
                            onChange={() => toggleOne(feature.id)}
                            className="accent-indigo-600 cursor-pointer"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={getFeatureSwatchStyle(
                                color,
                                isDark ? "dark" : "light",
                              )}
                            />
                            <span className="font-semibold truncate">
                              {feature.name}
                            </span>
                            {hit?.matchMode === "protein_6frame" && (
                              <span
                                className={`text-[10px] px-1.5 py-0.2 rounded font-mono shrink-0 ${
                                  isDark
                                    ? "bg-violet-500/20 text-violet-200"
                                    : "bg-violet-100 text-violet-800"
                                }`}
                              >
                                6-frame
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded font-mono text-[10.5px] ${
                              isDark
                                ? "bg-white/[0.07] text-slate-300"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {feature.type}
                          </span>
                        </td>
                        <td className="py-2 px-2 font-mono text-[11px] tabular-nums">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPreviewRange?.(span.start, span.end);
                            }}
                            title="Highlight this region on the plasmid"
                            className={`hover:underline cursor-pointer ${
                              isDark ? "text-cyan-300" : "text-cyan-800"
                            }`}
                          >
                            {(span.start + 1).toLocaleString()}..
                            {displayEnd.toLocaleString()}
                          </button>
                          <span className={`ml-1.5 ${mutedText}`}>
                            ({span.length.toLocaleString()} bp,{" "}
                            {feature.strand === -1 ? "−" : "+"})
                          </span>
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono text-[11px] tabular-nums ${mutedText}`}
                        >
                          {hit
                            ? `${Math.round(hit.identity * 100)}% id`
                            : "—"}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Always-Visible Pinned Footer */}
        <div
          className={`shrink-0 flex items-center justify-between gap-2 px-5 py-3 border-t ${
            isDark
              ? "border-white/10 bg-white/[0.02]"
              : "border-slate-200 bg-slate-50"
          }`}
        >
          <span className={`text-[11px] ${mutedText}`}>
            Click any location to highlight it on the sequence view.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className={`h-8 px-3.5 rounded-lg text-xs font-medium cursor-pointer ${
                isDark
                  ? "bg-white/[0.07] hover:bg-white/[0.12] text-slate-200"
                  : "bg-white hover:bg-slate-100 text-slate-700 border border-slate-300"
              }`}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={handleConfirm}
              className="h-8 px-4 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Add Selected ({selectedCount})
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
