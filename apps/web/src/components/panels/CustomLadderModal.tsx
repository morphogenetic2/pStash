import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Sparkles, Trash2, X } from "lucide-react";
import type { DnaLadder } from "@pstash/bio-core";
import { useModalFocusTrap } from "../common";
import {
  type CustomLadderRowDraft,
  type LadderConformation,
  type LadderSizeUnit,
  buildCustomDnaLadder,
  ladderToRowDrafts,
  parseLadderBandBp,
} from "../../lib/custom-ladder";

export interface CustomLadderModalProps {
  isOpen: boolean;
  isDark: boolean;
  initialLadder?: DnaLadder | null;
  onClose: () => void;
  onSave: (ladder: DnaLadder) => void;
}

function makeRow(
  unit: LadderSizeUnit = "kb",
  sizeInput = "",
  isReference = false,
): CustomLadderRowDraft {
  return {
    id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    sizeInput,
    unit,
    isReference,
  };
}

function makeInitialRows(): CustomLadderRowDraft[] {
  return [
    makeRow("kb", "10", false),
    makeRow("kb", "5", false),
    makeRow("kb", "3", true),
    makeRow("kb", "1", true),
    makeRow("bp", "500", false),
  ];
}

export const CustomLadderModal: React.FC<CustomLadderModalProps> = ({
  isOpen,
  isDark,
  initialLadder = null,
  onClose,
  onSave,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  useModalFocusTrap(isOpen, dialogRef, onClose);

  const [name, setName] = useState("");
  const [conformation, setConformation] = useState<LadderConformation>("linear");
  const [defaultUnit, setDefaultUnit] = useState<LadderSizeUnit>("kb");
  const [rows, setRows] = useState<CustomLadderRowDraft[]>(makeInitialRows);
  const [error, setError] = useState<string | null>(null);

  const isEditing = Boolean(initialLadder);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (initialLadder) {
      setName(initialLadder.name);
      setConformation(initialLadder.conformation ?? "linear");
      const drafts = ladderToRowDrafts(initialLadder);
      setRows(drafts.length > 0 ? drafts : [makeRow("kb")]);
      const kbCount = drafts.filter((d) => d.unit === "kb").length;
      setDefaultUnit(kbCount >= drafts.length / 2 ? "kb" : "bp");
    } else {
      setName("");
      setConformation("linear");
      setDefaultUnit("kb");
      setRows(makeInitialRows());
    }
  }, [isOpen, initialLadder]);

  const validBandCount = useMemo(() => {
    const sizes = new Set<number>();
    for (const r of rows) {
      const bp = parseLadderBandBp(r.sizeInput, r.unit);
      if (bp !== null) sizes.add(bp);
    }
    return sizes.size;
  }, [rows]);

  if (!isOpen || typeof document === "undefined") return null;

  const handleAddRow = () => {
    setRows((prev) => [...prev, makeRow(defaultUnit)]);
    setError(null);
    requestAnimationFrame(() => {
      if (tableScrollRef.current) {
        tableScrollRef.current.scrollTop = tableScrollRef.current.scrollHeight;
      }
    });
  };

  const handleRemoveRow = (id: string) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.id !== id)));
    setError(null);
  };

  const handleUpdateRow = (
    id: string,
    patch: Partial<Omit<CustomLadderRowDraft, "id">>,
  ) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setError(null);
  };

  const handleApplyUnitToAll = (unit: LadderSizeUnit) => {
    setDefaultUnit(unit);
    setRows((prev) => prev.map((r) => ({ ...r, unit })));
    setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = buildCustomDnaLadder({
      id: initialLadder?.id,
      name,
      conformation,
      rows,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onSave(res.ladder);
    onClose();
  };

  const inputClass = isDark
    ? "bg-[#0B0D12] border border-white/15 text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
    : "bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none";

  const mutedText = isDark ? "text-slate-400" : "text-slate-600";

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
        className={`w-full max-w-xl h-[min(680px,85vh)] rounded-2xl border shadow-2xl overflow-hidden flex flex-col cg-modal-in ${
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
          <div>
            <h2 id={titleId} className="text-sm font-semibold">
              {isEditing ? "Edit Custom DNA Ladder" : "Add Custom DNA Ladder"}
            </h2>
            <p className={`text-[11px] mt-0.5 ${mutedText}`}>
              Define band sizes and topology for virtual agarose gel comparison.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close custom ladder modal"
            className={`p-1.5 rounded-lg cursor-pointer ${
              isDark
                ? "text-slate-400 hover:bg-white/10 hover:text-slate-100"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form with pinned metadata + scrollable band table + pinned footer */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          {/* Pinned Top Controls */}
          <div className="shrink-0 px-5 pt-4 pb-3 space-y-3">
            {/* Ladder Name */}
            <div>
              <label
                htmlFor="custom-ladder-name"
                className="block text-xs font-medium mb-1"
              >
                Ladder Name
              </label>
              <input
                id="custom-ladder-name"
                type="text"
                autoFocus
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                placeholder="e.g. Thermo 1 kb Plus / NEB Supercoiled"
                className={`w-full h-8 px-2.5 rounded-lg text-xs ${inputClass}`}
              />
            </div>

            {/* Conformation Toggle (Linear / Supercoiled) + Quick Unit Switcher */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span className="block text-xs font-medium mb-1">
                  Conformation
                </span>
                <div
                  role="group"
                  aria-label="Ladder DNA conformation"
                  className={`grid grid-cols-2 rounded-lg border overflow-hidden text-xs ${
                    isDark ? "border-white/15" : "border-slate-300"
                  }`}
                >
                  {(
                    [
                      ["linear", "Linear"],
                      ["supercoiled", "Supercoiled"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={conformation === val}
                      onClick={() => setConformation(val)}
                      className={`h-8 font-medium transition-colors cursor-pointer ${
                        conformation === val
                          ? "bg-indigo-600 text-white"
                          : isDark
                            ? "bg-[#0B0D12] text-slate-300 hover:bg-white/5"
                            : "bg-slate-50 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className={`text-[10.5px] mt-1 ${mutedText}`}>
                  {conformation === "supercoiled"
                    ? "Migrates faster (0.72× apparent size) like uncut plasmids."
                    : "Standard dsDNA linear fragment mobility."}
                </p>
              </div>

              <div>
                <span className="block text-xs font-medium mb-1">
                  Default Size Unit
                </span>
                <div
                  role="group"
                  aria-label="Default band size unit"
                  className={`grid grid-cols-2 rounded-lg border overflow-hidden text-xs ${
                    isDark ? "border-white/15" : "border-slate-300"
                  }`}
                >
                  {(["bp", "kb"] as const).map((unit) => (
                    <button
                      key={unit}
                      type="button"
                      aria-pressed={defaultUnit === unit}
                      onClick={() => handleApplyUnitToAll(unit)}
                      className={`h-8 font-mono font-semibold transition-colors cursor-pointer ${
                        defaultUnit === unit
                          ? "bg-indigo-600 text-white"
                          : isDark
                            ? "bg-[#0B0D12] text-slate-300 hover:bg-white/5"
                            : "bg-slate-50 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {unit}
                    </button>
                  ))}
                </div>
                <p className={`text-[10.5px] mt-1 ${mutedText}`}>
                  Applies to all rows (you can still mix bp &amp; kb per row).
                </p>
              </div>
            </div>

            {/* Band Table Header Bar */}
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs font-medium">
                Bands{" "}
                <span className={`font-normal ${mutedText}`}>
                  ({validBandCount} valid · sorted on save)
                </span>
              </span>
              <button
                type="button"
                onClick={handleAddRow}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  isDark
                    ? "bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30"
                    : "bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200"
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Row
              </button>
            </div>
          </div>

          {/* Dedicated Scrollable Band Table */}
          <div className="flex-1 min-h-0 px-5 pb-3 flex flex-col">
            <div
              ref={tableScrollRef}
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
                    <th className="py-2 px-3 font-medium w-10">#</th>
                    <th className="py-2 px-2 font-medium">Size</th>
                    <th className="py-2 px-2 font-medium w-24">Unit</th>
                    <th
                      className="py-2 px-2 font-medium w-24 text-center"
                      title="Brighter reference band on gel"
                    >
                      Ref Band
                    </th>
                    <th className="py-2 px-3 font-medium w-12 text-right">
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, idx) => (
                    <tr
                      key={row.id}
                      className={`border-b last:border-b-0 ${
                        isDark ? "border-white/[0.06]" : "border-slate-100"
                      }`}
                    >
                      <td className={`py-1.5 px-3 font-mono text-[11px] ${mutedText}`}>
                        {idx + 1}
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          aria-label={`Band ${idx + 1} size`}
                          value={row.sizeInput}
                          onChange={(e) =>
                            handleUpdateRow(row.id, { sizeInput: e.target.value })
                          }
                          placeholder={row.unit === "kb" ? "e.g. 1.5" : "e.g. 500"}
                          className={`w-full h-8 px-2.5 rounded-md font-mono text-xs ${inputClass}`}
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <select
                          aria-label={`Band ${idx + 1} unit`}
                          value={row.unit}
                          onChange={(e) =>
                            handleUpdateRow(row.id, {
                              unit: e.target.value as LadderSizeUnit,
                            })
                          }
                          className={`w-full h-8 px-2 rounded-md font-mono text-xs ${inputClass}`}
                        >
                          <option value="bp">bp</option>
                          <option value="kb">kb</option>
                        </select>
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        <button
                          type="button"
                          aria-pressed={row.isReference}
                          aria-label={`Mark band ${idx + 1} as bright reference band`}
                          onClick={() =>
                            handleUpdateRow(row.id, {
                              isReference: !row.isReference,
                            })
                          }
                          title="Bright reference band"
                          className={`inline-flex items-center justify-center w-8 h-8 rounded-md border transition-colors cursor-pointer ${
                            row.isReference
                              ? "bg-amber-500/20 border-amber-400/50 text-amber-400"
                              : isDark
                                ? "border-white/10 text-slate-500 hover:text-slate-300"
                                : "border-slate-200 text-slate-400 hover:text-slate-700"
                          }`}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                        </button>
                      </td>
                      <td className="py-1.5 px-3 text-right">
                        <button
                          type="button"
                          disabled={rows.length <= 1}
                          onClick={() => handleRemoveRow(row.id)}
                          aria-label={`Remove band row ${idx + 1}`}
                          title="Remove row"
                          className={`p-1.5 rounded-md cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                            isDark
                              ? "text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                              : "text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {error && (
              <div
                role="alert"
                className={`mt-2.5 shrink-0 rounded-lg border px-3 py-2 text-xs ${
                  isDark
                    ? "bg-rose-500/15 border-rose-500/30 text-rose-200"
                    : "bg-rose-50 border-rose-200 text-rose-800"
                }`}
              >
                {error}
              </div>
            )}
          </div>

          {/* Always-Visible Pinned Footer */}
          <div
            className={`shrink-0 flex items-center justify-end gap-2 px-5 py-3 border-t ${
              isDark ? "border-white/10 bg-white/[0.02]" : "border-slate-200 bg-slate-50"
            }`}
          >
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
              type="submit"
              className="h-8 px-4 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
            >
              {isEditing ? "Save Changes" : "Save Ladder"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
};
