import { Copy, RefreshCw, Zap } from "lucide-react";
import type { AgentSettingsState } from "./useAgentSettings";
import { settingsStyles } from "./settingsStyles";

export function AgentDetection({ isDark, state }: { isDark: boolean; state: AgentSettingsState }) {
  const {
    isTauriDesktop,
    detecting,
    refreshAgentDetection,
  } = state;
  const { mutedText, sectionHeading } = settingsStyles(isDark);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className={sectionHeading}>
            1-Click AI Agent Auto-Installer &amp; Live MCP
          </h3>
          <p className={`text-[11px] mt-0.5 ${mutedText}`}>
            Non-destructively merges pStash MCP into your agent configs with timestamped{" "}
            <code className="font-mono">.bak</code> backups.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              isTauriDesktop
                ? isDark
                  ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                  : "bg-emerald-50 text-emerald-800 border-emerald-300"
                : isDark
                  ? "bg-white/[0.04] text-slate-300 border-white/[0.1]"
                  : "bg-slate-100 text-slate-700 border-slate-300"
            }`}
          >
            <Zap className="w-3 h-3" />
            {isTauriDesktop ? "Desktop Native Installer" : "Browser Preview · Copy CLI"}
          </span>
          {isTauriDesktop && (
            <button
              type="button"
              onClick={() => void refreshAgentDetection()}
              disabled={detecting}
              aria-busy={detecting}
              className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                isDark
                  ? "border-white/[0.1] text-slate-200 hover:bg-white/[0.06]"
                  : "border-slate-300 text-slate-700 hover:bg-slate-100"
              }`}
            >
              <RefreshCw
                className={`w-3 h-3 ${detecting ? "animate-spin" : ""}`}
              />
              {detecting ? "Scanning…" : "Scan"}
            </button>
          )}
        </div>
      </div>
    </>
  );
}
