import { Check, CheckCircle2, Copy, Download, Loader2, Terminal } from "lucide-react";
import type { AgentSettingsState } from "./useAgentSettings";
import { settingsStyles } from "./settingsStyles";

export function CliInstallation({ isDark, state }: { isDark: boolean; state: AgentSettingsState }) {
  const {
    copiedKey,
    isTauriDesktop,
    installingCli,
    cliResult,
    cliError,
    copyWithState,
    handleInstallCliInPath,
    cliPathStatus,
  } = state;
  const { mutedText } = settingsStyles(isDark);

  return (
    <div
      className={`p-3.5 rounded-xl border ${
        isDark
          ? "bg-[#0B0D12] border-cyan-500/25"
          : "bg-cyan-50/70 border-cyan-300"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold flex-wrap">
            <Terminal className={`w-4 h-4 shrink-0 ${isDark ? "text-cyan-400" : "text-cyan-700"}`} />
            <span>Install `pstash` CLI in PATH</span>
            {cliPathStatus?.installed ? (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                  isDark
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                    : "bg-emerald-50 text-emerald-800 border-emerald-300"
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                {cliPathStatus.onPath ? "Installed" : "Shim Created"}
              </span>
            ) : (
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                  isDark
                    ? "bg-white/[0.04] text-slate-300 border-white/[0.1]"
                    : "bg-white text-slate-700 border-slate-300"
                }`}
              >
                Zero sudo · ~/.local/bin
              </span>
            )}
          </div>
          <p className={`text-[11px] mt-1 font-mono truncate ${mutedText}`}>
            {cliPathStatus?.binPath ?? "~/.local/bin/pstash"}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleInstallCliInPath()}
            disabled={installingCli}
            aria-busy={installingCli}
            className="h-8 px-3 rounded-lg bg-cyan-700 hover:bg-cyan-600 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {installingCli ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isTauriDesktop ? (
              <Download className="w-3.5 h-3.5" />
            ) : copiedKey === "cli-path-fallback" ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {installingCli
              ? "Installing…"
              : isTauriDesktop
                ? cliPathStatus?.installed
                  ? "Reinstall in PATH"
                  : "Install in PATH"
                : copiedKey === "cli-path-fallback"
                  ? "Copied CLI Command"
                  : "Copy CLI Install"}
          </button>
          <button
            type="button"
            onClick={() =>
              void copyWithState(
                "cli-install-all",
                "pstash install-agent all",
                "Install all agents command",
              )
            }
            className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
              isDark
                ? "border-white/[0.1] text-slate-200 hover:bg-white/[0.06]"
                : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
            }`}
            title="Copy `pstash install-agent all`"
          >
            {copiedKey === "cli-install-all" ? (
              <Check className="w-3 h-3 text-emerald-500" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            <span>install-agent all</span>
          </button>
        </div>
      </div>

      {cliResult && (
        <div
          className={`mt-2.5 p-2.5 rounded-lg border text-[11px] space-y-1 ${
            isDark
              ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-200"
              : "bg-emerald-50 border-emerald-300 text-emerald-900"
          }`}
        >
          <div className="flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>
              Installed executable shim at{" "}
              <code className="font-mono">{cliResult.binPath}</code>
              {cliResult.onPath ? " (already on PATH!)" : "."}
            </span>
          </div>
          {!cliResult.onPath && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <code className="font-mono text-[11px] opacity-90 truncate">
                {cliResult.shellHint}
              </code>
              <button
                type="button"
                onClick={() =>
                  void copyWithState(
                    "shell-hint",
                    cliResult.shellHint,
                    "PATH export line",
                  )
                }
                className={`px-2 py-0.5 rounded text-[11px] font-medium shrink-0 cursor-pointer ${
                  isDark
                    ? "bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200"
                    : "bg-emerald-100 hover:bg-emerald-200 text-emerald-900"
                }`}
              >
                {copiedKey === "shell-hint" ? "Copied" : "Copy PATH"}
              </button>
            </div>
          )}
        </div>
      )}

      {cliError && (
        <div
          className={`mt-2 text-[11px] font-mono ${
            isDark ? "text-rose-300" : "text-rose-700"
          }`}
        >
          {cliError}
        </div>
      )}
    </div>
  );
}
