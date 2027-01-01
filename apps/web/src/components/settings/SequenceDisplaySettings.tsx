import { Layers, Palette, Rows3 } from "lucide-react";
import { type SequenceBaseColorScheme } from "../../canvas";
import { useWorkbenchStore } from "../../store/workbench-store";
import { settingsStyles } from "./settingsStyles";

export function SequenceDisplaySettings({ isDark }: { isDark: boolean }) {
  const sequenceGroupBases = useWorkbenchStore((s) => s.sequenceGroupBases);
  const setSequenceGroupBases = useWorkbenchStore((s) => s.setSequenceGroupBases);
  const sequenceAdaptiveRowHeight = useWorkbenchStore((s) => s.sequenceAdaptiveRowHeight);
  const setSequenceAdaptiveRowHeight = useWorkbenchStore((s) => s.setSequenceAdaptiveRowHeight);
  const sequenceBaseColorScheme = useWorkbenchStore((s) => s.sequenceBaseColorScheme);
  const setSequenceBaseColorScheme = useWorkbenchStore((s) => s.setSequenceBaseColorScheme);
  const { mutedText, sectionHeading } = settingsStyles(isDark);

  return (
    <div>
      <h3 className={`${sectionHeading} mb-3`}>Sequence Display</h3>
      <div className="space-y-2.5">
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-4 ${
            isDark
              ? "bg-[#1A1E2B]/50 border-white/[0.08]"
              : "bg-slate-50 border-slate-200"
          }`}
        >
          <div className="flex items-start gap-2.5">
            <Layers
              className={`w-4 h-4 mt-0.5 shrink-0 ${
                isDark ? "text-indigo-400" : "text-indigo-600"
              }`}
            />
            <div>
              <div className="text-xs font-semibold">
                Group bases in blocks of 10
              </div>
              <p className={`text-[11px] mt-0.5 ${mutedText}`}>
                Insert visual gaps every 10 nucleotides in the Sequence viewer. Turn off for a continuous, uninterrupted sequence strip.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={sequenceGroupBases}
            aria-label="Toggle grouping sequence in blocks of 10 bases"
            onClick={() => setSequenceGroupBases(!sequenceGroupBases)}
            className={`relative w-10 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
              sequenceGroupBases
                ? "bg-indigo-600"
                : isDark
                  ? "bg-white/15"
                  : "bg-slate-300"
            }`}
          >
            <span
              className={`block w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
                sequenceGroupBases ? "translate-x-5" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-4 ${
            isDark
              ? "bg-[#1A1E2B]/50 border-white/[0.08]"
              : "bg-slate-50 border-slate-200"
          }`}
        >
          <div className="flex items-start gap-2.5">
            <Rows3
              className={`w-4 h-4 mt-0.5 shrink-0 ${
                isDark ? "text-indigo-400" : "text-indigo-600"
              }`}
            />
            <div>
              <div className="text-xs font-semibold">
                Adaptive row height
              </div>
              <p className={`text-[11px] mt-0.5 ${mutedText}`}>
                Dynamically size each sequence row to fit only the enzymes, primers, translations, features, and reads present on that row. Turn off for uniform row spacing.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={sequenceAdaptiveRowHeight}
            aria-label="Toggle adaptive row height in the Sequence viewer"
            onClick={() => setSequenceAdaptiveRowHeight(!sequenceAdaptiveRowHeight)}
            className={`relative w-10 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
              sequenceAdaptiveRowHeight
                ? "bg-indigo-600"
                : isDark
                  ? "bg-white/15"
                  : "bg-slate-300"
            }`}
          >
            <span
              className={`block w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
                sequenceAdaptiveRowHeight ? "translate-x-5" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        <div
          className={`p-3.5 rounded-xl border space-y-2.5 ${
            isDark
              ? "bg-[#1A1E2B]/50 border-white/[0.08]"
              : "bg-slate-50 border-slate-200"
          }`}
        >
          <div className="flex items-start gap-2.5">
            <Palette
              className={`w-4 h-4 mt-0.5 shrink-0 ${
                isDark ? "text-indigo-400" : "text-indigo-600"
              }`}
            />
            <div>
              <div className="text-xs font-semibold">
                Default base color scheme
              </div>
              <p className={`text-[11px] mt-0.5 ${mutedText}`}>
                Choose how DNA/RNA bases are colored by default. Freshly assembled constructs (Gibson, Golden Gate, etc.) automatically display their source fragment colors until switched in the sequence toolbar.
              </p>
            </div>
          </div>
          <div
            role="radiogroup"
            aria-label="Default sequence base color scheme"
            className="grid grid-cols-3 gap-1.5"
          >
            {(
              [
                { id: "base", label: "By Base (A/T/C/G)" },
                { id: "monochrome", label: "Monochrome" },
                { id: "fragment", label: "By Fragment" },
              ] as Array<{ id: SequenceBaseColorScheme; label: string }>
            ).map((opt) => {
              const active = sequenceBaseColorScheme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setSequenceBaseColorScheme(opt.id)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? isDark
                        ? "bg-indigo-500/20 border-indigo-400/50 text-indigo-200"
                        : "bg-indigo-50 border-indigo-300 text-indigo-800"
                      : isDark
                        ? "bg-white/[0.03] border-white/[0.08] text-slate-300 hover:bg-white/[0.06]"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
