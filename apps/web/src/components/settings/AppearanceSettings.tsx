import { Check, Eye, Moon, Palette, Sun } from "lucide-react";
import { setStrictOffline, useStrictOffline } from "../../lib/offline";
import { useWorkbenchStore } from "../../store/workbench-store";
import { settingsStyles } from "./settingsStyles";

export function AppearanceSettings({ isDark }: { isDark: boolean }) {
  const theme = useWorkbenchStore((s) => s.theme);
  const setTheme = useWorkbenchStore((s) => s.setTheme);
  const colorBlindSafe = useWorkbenchStore((s) => s.colorBlindSafe);
  const setColorBlindSafe = useWorkbenchStore((s) => s.setColorBlindSafe);
  const addToast = useWorkbenchStore((s) => s.addToast);
  const offline = useStrictOffline();
  const { mutedText, sectionHeading } = settingsStyles(isDark);

  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className={sectionHeading}>Strict offline mode</h3>
          <p id="offline-description" className={`mt-1 text-xs leading-relaxed ${mutedText}`}>
            Pause workbench network requests, updates, live sync and external links,
            including local HTTP services. Local editing and file export stay available.
            This does not control terminal commands, other apps or cloud-synced folders.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-label="Strict offline mode"
          aria-describedby="offline-description"
          aria-checked={offline}
          onClick={() => {
            if (!setStrictOffline(!offline)) {
              addToast({
                kind: "warning",
                title: "Offline preference changed for this session only",
                description: "Storage is unavailable. Check the setting again after restarting.",
              });
            }
          }}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            offline ? "bg-emerald-600" : isDark ? "bg-white/15" : "bg-slate-300"
          }`}
        >
          <span
            className={`h-3.5 w-3.5 rounded-full bg-white transition-transform ${
              offline ? "translate-x-[18px]" : "translate-x-[3px]"
            }`}
          />
        </button>
      </div>
      <div>
        <h3 className={`${sectionHeading} mb-3`}>Appearance</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(["dark", "light"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={theme === mode}
              onClick={() => setTheme(mode)}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                theme === mode
                  ? isDark
                    ? "border-indigo-500 bg-indigo-500/15"
                    : "border-indigo-600 bg-indigo-50"
                  : isDark
                    ? "border-white/[0.08] bg-[#1A1E2B]/50 hover:border-white/20"
                    : "border-slate-200 bg-slate-50 hover:border-slate-300"
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                {mode === "dark" ? (
                  <Moon className="w-4 h-4 text-indigo-400" />
                ) : (
                  <Sun className="w-4 h-4 text-amber-600" />
                )}
                <span>{mode === "dark" ? "Obsidian Dark" : "Lab Paper Light"}</span>
              </div>
              <p className={`text-[11px] mt-1 ${mutedText}`}>
                {mode === "dark"
                  ? "Deep obsidian-slate canvas with jewel-toned tracks"
                  : "Crisp pure-white publication canvas"}
              </p>
            </button>
          ))}
        </div>

        {/* Color-Blind Safe Palette (Okabe-Ito) Toggle */}
        <div
          className={`mt-3 p-3.5 rounded-xl border flex items-center justify-between gap-4 ${
            isDark
              ? "bg-[#1A1E2B]/50 border-white/[0.08]"
              : "bg-slate-50 border-slate-200"
          }`}
        >
          <div className="flex items-start gap-2.5">
            <Eye
              className={`w-4 h-4 mt-0.5 shrink-0 ${
                isDark ? "text-cyan-400" : "text-cyan-700"
              }`}
            />
            <div>
              <div className="text-xs font-semibold">
                Color-Blind Safe Palette (Okabe-Ito)
              </div>
              <p className={`text-[11px] mt-0.5 ${mutedText}`}>
                High-separation deuteranopia &amp; protanopia safe colors for DNA nucleotides, 4-dye Sanger chromatograms, circular maps, and Golden Gate fidelity heatmaps.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={colorBlindSafe}
            aria-label="Toggle Color-Blind Safe Palette"
            onClick={() => setColorBlindSafe(!colorBlindSafe)}
            className={`relative w-10 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
              colorBlindSafe
                ? "bg-indigo-600"
                : isDark
                  ? "bg-white/15"
                  : "bg-slate-300"
            }`}
          >
            <span
              className={`block w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
                colorBlindSafe ? "translate-x-5" : "translate-x-1"
              }`}
            />
          </button>
        </div>
      </div>

    </>
  );
}
