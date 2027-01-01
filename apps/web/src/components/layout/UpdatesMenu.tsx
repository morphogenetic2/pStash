import { Download, ExternalLink, X } from "lucide-react";
import { useWorkbenchStore } from "../../store/workbench-store";
import { formatPlatformLabel, openReleaseDownload } from "../../lib/update-checker";
import { useTitleBarMenu } from "./useTitleBarMenu";

export function UpdatesMenu({ isDark, offline }: { isDark: boolean; offline: boolean }) {
  const updateInfo = useWorkbenchStore((s) => s.updateInfo);
  const updateSkippedVersion = useWorkbenchStore((s) => s.updateSkippedVersion);
  const skipUpdateVersion = useWorkbenchStore((s) => s.skipUpdateVersion);
  const [updateMenuOpen, setUpdateMenuOpen, updateMenuRef] = useTitleBarMenu();

  if (offline || !updateInfo?.updateAvailable || updateInfo.latestVersion === updateSkippedVersion) {
    return null;
  }

  return (
    <div ref={updateMenuRef} className="relative">
      <button
        type="button"
        onClick={() => setUpdateMenuOpen((v) => !v)}
        aria-expanded={updateMenuOpen}
        aria-haspopup="dialog"
        title={`pStash v${updateInfo.latestVersion} is available — click to download`}
        className={`h-7 px-2 rounded-full border text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
          isDark
            ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/25"
            : "bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100"
        }`}
      >
        <Download className="w-3 h-3" />
        <span>Update v{updateInfo.latestVersion}</span>
      </button>

      {updateMenuOpen && (
        <div
          role="dialog"
          aria-label="Update available"
          className={`absolute right-0 top-full mt-1.5 z-50 w-72 rounded-xl border p-3 shadow-2xl backdrop-blur-xl cg-modal-in ${
            isDark
              ? "bg-[#161A26]/98 border-white/15 text-slate-100"
              : "bg-white border-slate-200 text-slate-900"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold">
                pStash v{updateInfo.latestVersion} available
              </div>
              <div
                className={`text-[11px] mt-0.5 ${
                  isDark ? "text-slate-400" : "text-slate-500"
                }`}
              >
                Current: v{updateInfo.currentVersion}
              </div>
            </div>
            <button
              type="button"
              aria-label="Close update notice"
              onClick={() => setUpdateMenuOpen(false)}
              className={`p-1 rounded cursor-pointer ${
                isDark
                  ? "text-slate-400 hover:bg-white/[0.08] hover:text-slate-200"
                  : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              }`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {updateInfo.downloadAssetName && (
            <div
              className={`mt-2 px-2 py-1 rounded-md border font-mono text-[10.5px] truncate ${
                isDark
                  ? "bg-[#0B0D12] border-white/[0.08] text-slate-300"
                  : "bg-slate-50 border-slate-200 text-slate-700"
              }`}
            >
              {updateInfo.downloadAssetName}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setUpdateMenuOpen(false);
              void openReleaseDownload(updateInfo.downloadUrl);
            }}
            className="mt-2.5 w-full h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download for {formatPlatformLabel(updateInfo.platform)}</span>
          </button>

          <div className="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setUpdateMenuOpen(false);
                void openReleaseDownload(updateInfo.releaseUrl);
              }}
              className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                isDark
                  ? "text-cyan-300 hover:bg-white/[0.06]"
                  : "text-indigo-700 hover:bg-slate-100"
              }`}
            >
              <ExternalLink className="w-3 h-3" />
              <span>Release Notes</span>
            </button>
            <button
              type="button"
              onClick={() => {
                skipUpdateVersion(updateInfo.latestVersion);
                setUpdateMenuOpen(false);
              }}
              className={`px-2 py-1 rounded-md text-[11px] cursor-pointer ${
                isDark
                  ? "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200"
                  : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              }`}
            >
              Skip v{updateInfo.latestVersion}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
