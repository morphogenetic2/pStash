import { Check, CheckCircle2, Copy, Loader2, Terminal, Zap } from "lucide-react";
import type { AgentSettingsState } from "./useAgentSettings";
import {
  type AgentClientStatus,
  LOCAL_AGENT_CARDS,
} from "./agentSettingsData";
import { settingsStyles } from "./settingsStyles";

export function LocalAgentClients({ isDark, state }: { isDark: boolean; state: AgentSettingsState }) {
  const {
    copiedKey,
    isTauriDesktop,
    installingTarget,
    installResults,
    copyWithState,
    handleInstallAgent,
    getClientStatus,
  } = state;
  const renderClientBadge = (status?: AgentClientStatus) => {
    if (status?.installed) {
      return (
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
            isDark
              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
              : "bg-emerald-50 text-emerald-800 border-emerald-300"
          }`}
        >
          <CheckCircle2 className="w-3 h-3" />
          Installed
        </span>
      );
    }
    if (status?.detected) {
      return (
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
            isDark
              ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
              : "bg-cyan-50 text-cyan-800 border-cyan-300"
          }`}
        >
          Detected
        </span>
      );
    }
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
          isDark
            ? "bg-white/[0.04] text-slate-300 border-white/[0.1]"
            : "bg-slate-100 text-slate-700 border-slate-300"
        }`}
      >
        Ready
      </span>
    );
  };
  const { mutedText } = settingsStyles(isDark);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {LOCAL_AGENT_CARDS.map((card) => {
        const status = getClientStatus(card.id);
        const result = installResults[card.id];
        const busy = installingTarget === card.id;
        const cliCmd = `pstash install-agent ${card.cliTarget}`;

        return (
          <div
            key={card.id}
            className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 transition-colors ${
              status?.installed
                ? isDark
                  ? "bg-[#151B28] border-emerald-500/30"
                  : "bg-emerald-50/50 border-emerald-300"
                : isDark
                  ? "bg-[#161A26]/70 border-white/[0.09] hover:border-white/[0.16]"
                  : "bg-slate-50 border-slate-200 hover:border-slate-300"
            }`}
          >
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold flex items-center gap-1.5 flex-wrap">
                    <span>{card.name}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${
                        isDark
                          ? "bg-indigo-500/15 text-indigo-300"
                          : "bg-indigo-100 text-indigo-800"
                      }`}
                    >
                      {card.badge}
                    </span>
                  </div>
                  <p className={`text-[11px] mt-0.5 ${mutedText}`}>
                    {card.subtitle}
                  </p>
                </div>
                {renderClientBadge(status)}
              </div>

              <div
                className={`text-[11px] font-mono px-2 py-1 rounded truncate ${
                  isDark
                    ? "bg-black/30 text-slate-300"
                    : "bg-white text-slate-700 border border-slate-200"
                }`}
                title={status?.configPath ?? card.defaultDisplayPath}
              >
                {status?.displayPath ?? card.defaultDisplayPath}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                {isTauriDesktop ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleInstallAgent(card)}
                      disabled={busy}
                      aria-busy={busy}
                      className={`flex-1 h-8 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        status?.installed
                          ? "bg-emerald-700 hover:bg-emerald-600 text-white"
                          : "bg-indigo-600 hover:bg-indigo-500 text-white"
                      }`}
                    >
                      {busy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : status?.installed ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Zap className="w-3.5 h-3.5" />
                      )}
                      {busy
                        ? "Installing…"
                        : status?.installed
                          ? "Update Config"
                          : "Install Now"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void copyWithState(
                          `cli-${card.id}`,
                          cliCmd,
                          `${card.name} CLI command`,
                        )
                      }
                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                        isDark
                          ? "border-white/[0.1] text-slate-200 hover:bg-white/[0.06]"
                          : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                      }`}
                      title={cliCmd}
                    >
                      {copiedKey === `cli-${card.id}` ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Terminal className="w-3 h-3" />
                      )}
                      CLI
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void copyWithState(
                          `cli-${card.id}`,
                          cliCmd,
                          `${card.name} CLI installer`,
                        )
                      }
                      className="flex-1 h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      title={cliCmd}
                    >
                      {copiedKey === `cli-${card.id}` ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Terminal className="w-3.5 h-3.5" />
                      )}
                      {copiedKey === `cli-${card.id}`
                        ? "Copied CLI"
                        : "Copy CLI"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void copyWithState(
                          `cfg-${card.id}`,
                          card.fallbackConfig,
                          `${card.name} MCP config`,
                        )
                      }
                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                        isDark
                          ? "border-white/[0.1] text-slate-200 hover:bg-white/[0.06]"
                          : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                      }`}
                    >
                      {copiedKey === `cfg-${card.id}` ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      Config
                    </button>
                  </>
                )}
              </div>

              {result && (
                <div
                  className={`text-[11px] px-2 py-1.5 rounded-lg border leading-snug ${
                    result.ok
                      ? isDark
                        ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-200"
                        : "bg-emerald-50 border-emerald-300 text-emerald-900"
                      : isDark
                        ? "bg-rose-500/10 border-rose-500/25 text-rose-200"
                        : "bg-rose-50 border-rose-300 text-rose-800"
                  }`}
                >
                  {result.message}
                  {result.backupPath && (
                    <div className="font-mono opacity-85 truncate mt-0.5">
                      Backup: {result.backupPath}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
