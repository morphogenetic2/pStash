import { Check, Download, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { useStrictOffline } from "../../lib/offline";
import { APP_VERSION, formatPlatformLabel, openReleaseDownload } from "../../lib/update-checker";
import { useWorkbenchStore } from "../../store/workbench-store";
import { isOsiMobileHost } from "../common";
import { settingsStyles } from "./settingsStyles";

export function UpdateSettings({ isDark }: { isDark: boolean }) {
  const updateInfo = useWorkbenchStore((s) => s.updateInfo);
  const offline = useStrictOffline();
  const updateAutoCheck = useWorkbenchStore((s) => s.updateAutoCheck);
  const updateChecking = useWorkbenchStore((s) => s.updateChecking);
  const updateError = useWorkbenchStore((s) => s.updateError);
  const updateLastCheckedAt = useWorkbenchStore((s) => s.updateLastCheckedAt);
  const updateSkippedVersion = useWorkbenchStore((s) => s.updateSkippedVersion);
  const checkForUpdates = useWorkbenchStore((s) => s.checkForUpdates);
  const setUpdateAutoCheck = useWorkbenchStore((s) => s.setUpdateAutoCheck);
  const skipUpdateVersion = useWorkbenchStore((s) => s.skipUpdateVersion);
  const osiMobile = isOsiMobileHost();
  const { mutedText } = settingsStyles(isDark);

  return (
    <>
      {!osiMobile && (
        <div
          className={`p-4 rounded-xl border space-y-3 ${
            isDark
              ? "bg-[#1A1E2B]/60 border-white/[0.08]"
              : "bg-slate-50 border-slate-200"
          }`}
        >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">App Updates</span>
              <span
                className={`px-1.5 py-0.5 rounded font-mono text-[10.5px] ${
                  isDark
                    ? "bg-white/[0.07] text-slate-300"
                    : "bg-slate-200/80 text-slate-700"
                }`}
              >
                pStash v{APP_VERSION}
              </span>
              {updateInfo?.updateAvailable ? (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-medium ${
                    isDark
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-emerald-100 text-emerald-800"
                  }`}
                >
                  Update available: v{updateInfo.latestVersion}
                </span>
              ) : updateInfo ? (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-medium ${
                    isDark
                      ? "bg-cyan-500/15 text-cyan-300"
                      : "bg-cyan-50 text-cyan-800"
                  }`}
                >
                  Up to date
                </span>
              ) : null}
            </div>
            <p className={`text-[11px] mt-0.5 ${mutedText}`}>
              {updateLastCheckedAt
                ? `Last checked ${new Date(updateLastCheckedAt).toLocaleString()}`
                : "Not checked yet"}
            </p>
          </div>

          <button
            type="button"
            disabled={offline || updateChecking}
            onClick={() => void checkForUpdates({ force: true, silent: false })}
            className={`h-8 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
              isDark
                ? "border-white/15 bg-[#12151E] text-slate-200 hover:bg-white/[0.06]"
                : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
            }`}
          >
            {updateChecking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>{updateChecking ? "Checking…" : "Check for Updates"}</span>
          </button>
        </div>

        {updateError && (
          <div
            className={`px-3 py-2 rounded-lg border text-[11px] ${
              isDark
                ? "bg-amber-500/10 border-amber-400/30 text-amber-200"
                : "bg-amber-50 border-amber-300 text-amber-900"
            }`}
          >
            {updateError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div>
            <div className="text-xs font-medium">
              Automatically check for updates daily
            </div>
            <div className={`text-[11px] ${mutedText}`}>
              {offline
                ? "Paused while strict offline mode is on"
                : "Queries GitHub Releases at most once every 24 hours on desktop startup"}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            disabled={offline}
            aria-checked={updateAutoCheck}
            aria-label="Automatically check for updates daily"
            onClick={() => setUpdateAutoCheck(!updateAutoCheck)}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              updateAutoCheck
                ? "bg-emerald-600"
                : isDark
                  ? "bg-white/15"
                  : "bg-slate-300"
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                updateAutoCheck ? "translate-x-[18px]" : "translate-x-[3px]"
              }`}
            />
          </button>
        </div>

        {!offline && updateInfo?.updateAvailable && (
          <div
            className={`pt-2 border-t flex flex-wrap items-center gap-2 ${
              isDark ? "border-white/[0.07]" : "border-slate-200"
            }`}
          >
            <button
              type="button"
              onClick={() => void openReleaseDownload(updateInfo.downloadUrl)}
              className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download for {formatPlatformLabel(updateInfo.platform)}</span>
            </button>
            <button
              type="button"
              onClick={() => void openReleaseDownload(updateInfo.releaseUrl)}
              className={`h-8 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                isDark
                  ? "border-white/15 text-slate-200 hover:bg-white/[0.06]"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Release Notes</span>
            </button>
            {updateSkippedVersion === updateInfo.latestVersion && (
              <button
                type="button"
                onClick={() => skipUpdateVersion(null)}
                className={`h-8 px-2.5 rounded-lg text-[11px] font-medium cursor-pointer ${
                  isDark
                    ? "text-cyan-300 hover:bg-white/[0.06]"
                    : "text-indigo-700 hover:bg-slate-100"
                }`}
              >
                Show top-bar notice
              </button>
            )}
          </div>
        )}
        </div>
      )}
    </>
  );
}
