import { useRef } from "react";
import { Check, Type } from "lucide-react";
import { type PolymeraseId } from "@pstash/bio-core";
import { useStrictOffline } from "../../lib/offline";
import { FONT_PRESET_LIST, UI_SCALE_LIST } from "../../canvas";
import { useWorkbenchStore } from "../../store/workbench-store";
import { formatShortcut } from "../common";
import { settingsStyles } from "./settingsStyles";

export function TypographySettings({ isDark }: { isDark: boolean }) {
  const fontPreset = useWorkbenchStore((s) => s.fontPreset);
  const setFontPreset = useWorkbenchStore((s) => s.setFontPreset);
  const uiScale = useWorkbenchStore((s) => s.uiScale);
  const setUiScale = useWorkbenchStore((s) => s.setUiScale);
  const defaultPolymerase = useWorkbenchStore((s) => s.defaultPolymerase);
  const setDefaultPolymerase = useWorkbenchStore((s) => s.setDefaultPolymerase);
  const offline = useStrictOffline();
  const fontRadioRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const { mutedText, sectionHeading } = settingsStyles(isDark);

  return (
    <>
      <div>
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className={`${sectionHeading} flex items-center gap-1.5`}>
            <Type className="w-3.5 h-3.5 opacity-80" />
            <span>Typography</span>
          </h3>
          <span className={`text-[11px] ${mutedText}`}>
            100% offline · UI, Canvas &amp; SVG export
          </span>
        </div>
        <div
          role="radiogroup"
          aria-label="Typography font preset"
          className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
        >
          {FONT_PRESET_LIST.map((preset, idx) => {
            const selected = fontPreset === preset.id;
            return (
              <button
                key={preset.id}
                ref={(el) => {
                  fontRadioRefs.current[idx] = el;
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setFontPreset(preset.id)}
                onKeyDown={(e) => {
                  let nextIdx: number | null = null;
                  if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                    nextIdx = (idx + 1) % FONT_PRESET_LIST.length;
                  } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                    nextIdx =
                      (idx - 1 + FONT_PRESET_LIST.length) %
                      FONT_PRESET_LIST.length;
                  } else if (e.key === "Home") {
                    nextIdx = 0;
                  } else if (e.key === "End") {
                    nextIdx = FONT_PRESET_LIST.length - 1;
                  }
                  if (nextIdx !== null) {
                    e.preventDefault();
                    setFontPreset(FONT_PRESET_LIST[nextIdx].id);
                    fontRadioRefs.current[nextIdx]?.focus();
                  }
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  selected
                    ? isDark
                      ? "border-indigo-400/70 bg-indigo-500/12 ring-1 ring-indigo-400/25"
                      : "border-indigo-600 bg-indigo-50/80 ring-1 ring-indigo-500/20"
                    : isDark
                      ? "border-white/[0.08] bg-[#1A1E2B]/50 hover:border-white/20"
                      : "border-slate-200 bg-slate-50/80 hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="text-xs font-semibold truncate"
                      style={{ fontFamily: preset.sans }}
                    >
                      {preset.name}
                    </span>
                    <span
                      className={`text-[10.5px] px-1.5 py-0.5 rounded font-medium shrink-0 ${
                        selected
                          ? isDark
                            ? "bg-indigo-400/20 text-indigo-200"
                            : "bg-indigo-100 text-indigo-800"
                          : isDark
                            ? "bg-white/[0.06] text-slate-400"
                            : "bg-slate-200/80 text-slate-600"
                      }`}
                    >
                      {preset.tagline}
                    </span>
                  </div>
                  {selected && (
                    <Check
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isDark ? "text-indigo-300" : "text-indigo-600"
                      }`}
                    />
                  )}
                </div>

                {/* Live real-font sans + mono specimen */}
                <div
                  className={`mt-2 px-2.5 py-1.5 rounded-lg border text-[11.5px] flex items-center justify-between gap-2 ${
                    isDark
                      ? "bg-[#0B0D12]/80 border-white/[0.07]"
                      : "bg-white border-slate-200/90"
                  }`}
                >
                  <span
                    className="font-semibold truncate"
                    style={{ fontFamily: preset.sans }}
                  >
                    pET28a-eGFP
                  </span>
                  <span className="opacity-35 shrink-0">·</span>
                  <span
                    className={`tabular-nums tracking-tight shrink-0 ${
                      isDark ? "text-cyan-300" : "text-indigo-700"
                    }`}
                    style={{ fontFamily: preset.mono }}
                  >
                    ATGGTGAGCA
                  </span>
                </div>

                <div className={`text-[10.5px] mt-1.5 flex items-center justify-between gap-2 ${mutedText}`}>
                  <span className="truncate">{preset.sansLabel} + {preset.monoLabel}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* UI Text Size / Density Selector */}
        <div
          className={`mt-3 p-3.5 rounded-xl border ${
            isDark
              ? "bg-[#1A1E2B]/50 border-white/[0.08]"
              : "bg-slate-50 border-slate-200"
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div>
              <div className="text-xs font-semibold">UI Text Size</div>
              <p className={`text-[11px] mt-0.5 ${mutedText}`}>
                Scales panels, inspectors, modals &amp; terminal without distorting canvas coordinates
              </p>
            </div>
            <span className={`font-mono text-[10.5px] shrink-0 ${mutedText}`}>
              {formatShortcut("+", { mod: true })} / {formatShortcut("-", { mod: true })} / {formatShortcut("0", { mod: true })}
            </span>
          </div>
          <div
            role="radiogroup"
            aria-label="UI text size"
            className="grid grid-cols-3 gap-2"
          >
            {UI_SCALE_LIST.map((opt) => {
              const active = uiScale === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setUiScale(opt.id)}
                  className={`px-3 py-2 rounded-lg border text-left transition-all cursor-pointer ${
                    active
                      ? isDark
                        ? "border-indigo-400/70 bg-indigo-500/15 ring-1 ring-indigo-400/25"
                        : "border-indigo-600 bg-indigo-50 ring-1 ring-indigo-500/20"
                      : isDark
                        ? "border-white/[0.08] bg-[#12151E]/70 hover:border-white/20"
                        : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold">{opt.name}</span>
                    <span className={`font-mono text-[10px] ${mutedText}`}>
                      {opt.bodyPx}
                    </span>
                  </div>
                  <div className={`text-[10.5px] mt-0.5 ${mutedText}`}>
                    {opt.tagline}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div>
        <h3 className={`${sectionHeading} mb-3`}>
          Default PCR Polymerase (Tm &amp; Ta Engine)
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {(
            [
              ["q5", "NEB Q5", "Hi-Fi (+1°C Ta)"],
              ["phusion", "Phusion", "HF Buffer"],
              ["superfi2", "SuperFi II", "Thermo Hi-Fi"],
              ["taq", "Standard Taq", "50 mM Na+"],
              ["basic", "Basic", "Salt-adjusted"],
            ] as Array<[PolymeraseId, string, string]>
          ).map(([id, name, desc]) => (
            <button
              key={id}
              type="button"
              aria-pressed={defaultPolymerase === id}
              onClick={() => setDefaultPolymerase(id)}
              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                defaultPolymerase === id
                  ? isDark
                    ? "border-cyan-500 bg-cyan-500/15"
                    : "border-cyan-600 bg-cyan-50"
                  : isDark
                    ? "border-white/[0.08] bg-[#1A1E2B]/50 hover:border-white/20"
                    : "border-slate-200 bg-slate-50 hover:border-slate-300"
              }`}
            >
              <div className="text-xs font-semibold">{name}</div>
              <div className={`text-[11px] mt-0.5 ${mutedText}`}>{desc}</div>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
