import { Check, Copy } from "lucide-react";
import type { AgentSettingsState } from "./useAgentSettings";
import {
  AI_AGENT_SNIPPETS,
} from "./agentSettingsData";
import { settingsStyles } from "./settingsStyles";

export function AgentReference({ isDark, state }: { isDark: boolean; state: AgentSettingsState }) {
  const {
    selectedAgent,
    setSelectedAgent,
    copiedKey,
    copyWithState,
    activeSnippet,
  } = state;
  const { sectionHeading } = settingsStyles(isDark);

  return (
    <div>
      <h3 className={`${sectionHeading} mb-2`}>
        Manual Config &amp; CLI Reference
      </h3>
      <div className="flex flex-wrap gap-1.5 mb-2.5">
        {AI_AGENT_SNIPPETS.map((agent) => (
          <button
            key={agent.id}
            type="button"
            aria-pressed={selectedAgent === agent.id}
            onClick={() => setSelectedAgent(agent.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              selectedAgent === agent.id
                ? isDark
                  ? "bg-indigo-500/20 border-indigo-500/60 text-indigo-200"
                  : "bg-indigo-100 border-indigo-400 text-indigo-900"
                : isDark
                  ? "bg-[#1A1E2B]/60 border-white/[0.08] text-slate-300 hover:text-slate-100"
                  : "bg-slate-50 border-slate-200 text-slate-700 hover:text-slate-900"
            }`}
          >
            {agent.name}
          </button>
        ))}
      </div>

      <div
        className={`rounded-xl border overflow-hidden ${
          isDark
            ? "bg-[#0B0D12] border-white/[0.09]"
            : "bg-slate-900 text-slate-100 border-slate-700"
        }`}
      >
        <div className="px-3.5 py-2 border-b border-white/[0.08] flex items-center justify-between gap-2 text-[11px]">
          <div className="min-w-0">
            <span className="font-semibold text-slate-100">
              {activeSnippet.name}
            </span>
            <span className="ml-2 px-1.5 py-0.5 rounded bg-indigo-500/25 text-indigo-200 text-[11px]">
              {activeSnippet.badge}
            </span>
            <div className="text-[11px] font-mono text-slate-300 truncate mt-0.5">
              {activeSnippet.fileHint}
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              void copyWithState(
                activeSnippet.id,
                activeSnippet.code,
                `${activeSnippet.name} config`,
              )
            }
            className="h-7 px-2.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium flex items-center gap-1 shrink-0 cursor-pointer"
          >
            {copiedKey === activeSnippet.id ? (
              <Check className="w-3 h-3" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            {copiedKey === activeSnippet.id ? "Copied" : "Copy Config"}
          </button>
        </div>
        <pre className="p-3.5 text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed">
          {activeSnippet.code}
        </pre>
      </div>
    </div>
  );
}
