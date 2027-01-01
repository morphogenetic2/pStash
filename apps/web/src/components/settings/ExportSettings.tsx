import { FolderOpen } from "lucide-react";
import {
  clearDefaultExportFolder,
  pickDefaultExportFolder,
  setAskExportDestination,
  useExportPrefs,
} from "../../lib/file-export";
import { useWorkbenchStore } from "../../store/workbench-store";
import { isOsiMobileHost, isTauriEnvironment } from "../common";
import { settingsStyles } from "./settingsStyles";

export function ExportSettings({ isDark }: { isDark: boolean }) {
  const addToast = useWorkbenchStore((s) => s.addToast);
  const exportPrefs = useExportPrefs();
  const osiMobile = isOsiMobileHost();
  const { mutedText } = settingsStyles(isDark);

  return (
    <div
      className={`p-4 rounded-xl border space-y-3 ${
        isDark
          ? "bg-[#1A1E2B]/60 border-white/[0.08]"
          : "bg-slate-50 border-slate-200"
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-xs font-semibold">Exports &amp; Save Location</h3>
          <p id="export-location-description" className={`mt-1 text-[11px] leading-relaxed ${mutedText}`}>
            {osiMobile
              ? "Exported files open in the iOS Share Sheet so you can save to Files, AirDrop, or hand off to another studio."
              : isTauriEnvironment()
                ? "Prompt with the native Save As dialog when exporting plots and files, remembering your last chosen folder. Turn off to save directly into a default folder."
                : "Prompt with your browser's Save As dialog (Chrome / Edge) when exporting plots and files. Other browsers fall back to standard Downloads."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-label="Ask where to save plots and exported files"
          aria-describedby="export-location-description"
          aria-checked={exportPrefs.askDestination}
          onClick={() => setAskExportDestination(!exportPrefs.askDestination)}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            exportPrefs.askDestination
              ? "bg-emerald-600"
              : isDark
                ? "bg-white/15"
                : "bg-slate-300"
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
              exportPrefs.askDestination ? "translate-x-[18px]" : "translate-x-[3px]"
            }`}
          />
        </button>
      </div>

      {isTauriEnvironment() && !osiMobile && (
        <div
          className={`pt-2.5 border-t flex flex-wrap items-center justify-between gap-3 ${
            isDark ? "border-white/[0.07]" : "border-slate-200"
          }`}
        >
          <div className="min-w-0">
            <div className="text-xs font-medium">Default export folder</div>
            <div className={`text-[11px] font-mono truncate max-w-[340px] ${mutedText}`}>
              {exportPrefs.defaultDirectory || "Not set (uses last saved folder)"}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                void pickDefaultExportFolder().catch((err) => {
                  addToast({
                    kind: "error",
                    title: "Could not choose export folder",
                    description: err instanceof Error ? err.message : String(err),
                  });
                });
              }}
              className={`h-8 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                isDark
                  ? "border-white/15 bg-[#12151E] text-slate-200 hover:bg-white/[0.06]"
                  : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Choose Folder…</span>
            </button>
            {exportPrefs.defaultDirectory && (
              <button
                type="button"
                onClick={() => void clearDefaultExportFolder()}
                className={`h-8 px-2.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  isDark
                    ? "border-white/15 text-slate-300 hover:bg-white/[0.06]"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
