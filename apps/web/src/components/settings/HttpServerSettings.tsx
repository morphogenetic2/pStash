import { useStrictOffline } from "../../lib/offline";
import { Check, Copy, Globe, Loader2, Play, Square } from "lucide-react";
import type { AgentSettingsState } from "./useAgentSettings";
import {
  DEFAULT_HTTP_PORT,
} from "./agentSettingsData";
import { settingsStyles } from "./settingsStyles";

export function HttpServerSettings({ isDark, state }: { isDark: boolean; state: AgentSettingsState }) {
  const offline = useStrictOffline();
  const {
    copiedKey,
    isTauriDesktop,
    httpStatus,
    httpBusy,
    httpError,
    copyWithState,
    handleToggleHttpMcp,
  } = state;
  const { mutedText } = settingsStyles(isDark);

  return (
    <div
      className={`p-4 rounded-xl border space-y-3 ${
        httpStatus.running
          ? isDark
            ? "bg-gradient-to-br from-emerald-500/10 via-[#121826] to-indigo-500/10 border-emerald-500/35"
            : "bg-gradient-to-br from-emerald-50 via-white to-indigo-50 border-emerald-300"
          : isDark
            ? "bg-gradient-to-br from-indigo-500/10 via-[#131724] to-cyan-500/5 border-indigo-500/25"
            : "bg-gradient-to-br from-indigo-50/70 via-white to-cyan-50/60 border-indigo-200"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className={`p-2 rounded-lg shrink-0 ${
              httpStatus.running
                ? isDark
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-emerald-100 text-emerald-800"
                : isDark
                  ? "bg-indigo-500/20 text-indigo-300"
                  : "bg-indigo-100 text-indigo-800"
            }`}
          >
            <Globe className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold">
                ChatGPT Work / Web
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[11px] font-mono ${
                  isDark
                    ? "bg-cyan-500/15 text-cyan-300"
                    : "bg-cyan-100 text-cyan-800"
                }`}
              >
                Streamable HTTP MCP · OpenAPI 3.1
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                  httpStatus.running
                    ? isDark
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                      : "bg-emerald-50 text-emerald-800 border-emerald-300"
                    : isDark
                      ? "bg-white/[0.04] text-slate-300 border-white/[0.1]"
                      : "bg-white text-slate-700 border-slate-300"
                }`}
              >
                {httpStatus.running
                  ? `Running · :${httpStatus.port}`
                  : isTauriDesktop
                    ? "Stopped"
                    : "Ready"}
              </span>
            </div>
            <p className={`text-[11px] mt-0.5 ${mutedText}`}>
              Connect local MCP clients over Streamable HTTP (localhost loopback; enable Bearer auth via <code className="font-mono">--auth</code> before remote use).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleToggleHttpMcp()}
          disabled={httpBusy || (offline && !httpStatus.running)}
          aria-busy={httpBusy}
          className={`h-8 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors text-white ${
            httpStatus.running
              ? "bg-rose-600 hover:bg-rose-500"
              : "bg-emerald-700 hover:bg-emerald-600"
          }`}
        >
          {httpBusy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : httpStatus.running ? (
            <Square className="w-3 h-3 fill-current" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current" />
          )}
          {httpBusy
            ? httpStatus.running
              ? "Stopping…"
              : "Starting…"
            : httpStatus.running
              ? "Stop HTTP Server"
              : isTauriDesktop
                ? "Start HTTP Server"
                : "Copy Start Command"}
        </button>
      </div>

      {/* Endpoints Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div
          className={`px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 ${
            isDark
              ? "bg-black/35 border-white/[0.08]"
              : "bg-white border-slate-200"
          }`}
        >
          <div className="min-w-0">
            <div className={`text-[11px] uppercase tracking-wider font-semibold ${mutedText}`}>
              Streamable HTTP MCP Endpoint
            </div>
            <code
              className={`text-[11px] font-mono truncate block ${
                isDark ? "text-emerald-300" : "text-emerald-800"
              }`}
            >
              {httpStatus.mcpEndpoint}
            </code>
          </div>
          <button
            type="button"
            aria-label="Copy MCP HTTP endpoint"
            onClick={() =>
              void copyWithState(
                "http-mcp-url",
                httpStatus.mcpEndpoint,
                "MCP HTTP endpoint",
              )
            }
            className={`p-1.5 rounded-md shrink-0 cursor-pointer ${
              isDark
                ? "text-slate-400 hover:text-indigo-300 hover:bg-white/[0.06]"
                : "text-slate-600 hover:text-indigo-700 hover:bg-slate-100"
            }`}
            title="Copy MCP endpoint"
          >
            {copiedKey === "http-mcp-url" ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        <div
          className={`px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 ${
            isDark
              ? "bg-black/35 border-white/[0.08]"
              : "bg-white border-slate-200"
          }`}
        >
          <div className="min-w-0">
            <div className={`text-[11px] uppercase tracking-wider font-semibold ${mutedText}`}>
              OpenAPI 3.1 Schema
            </div>
            <code
              className={`text-[11px] font-mono truncate block ${
                isDark ? "text-cyan-300" : "text-cyan-800"
              }`}
            >
              GET /openapi.json ({httpStatus.openApiEndpoint})
            </code>
          </div>
          <button
            type="button"
            aria-label="Copy OpenAPI schema URL"
            onClick={() =>
              void copyWithState(
                "http-openapi-url",
                httpStatus.openApiEndpoint,
                "OpenAPI JSON URL",
              )
            }
            className={`p-1.5 rounded-md shrink-0 cursor-pointer ${
              isDark
                ? "text-slate-400 hover:text-indigo-300 hover:bg-white/[0.06]"
                : "text-slate-600 hover:text-indigo-700 hover:bg-slate-100"
            }`}
            title="Copy OpenAPI URL"
          >
            {copiedKey === "http-openapi-url" ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* CLI Command Row */}
      <div
        className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 ${
          isDark
            ? "bg-black/30 border-white/[0.07]"
            : "bg-white/90 border-slate-200"
        }`}
      >
        <div className="min-w-0 flex items-center gap-2 text-[11px] font-mono">
          <span className={`select-none ${mutedText}`}>$</span>
          <span
            className={`truncate ${
              isDark ? "text-indigo-300" : "text-indigo-800"
            }`}
          >
            pstash mcp --http --port {DEFAULT_HTTP_PORT} --auth
          </span>
        </div>
        <button
          type="button"
          onClick={() =>
            void copyWithState(
              "http-cli-cmd",
              `pstash mcp --http --port ${DEFAULT_HTTP_PORT} --auth`,
              "Authenticated HTTP MCP CLI command",
            )
          }
          className={`text-[11px] font-medium px-2 py-0.5 rounded shrink-0 flex items-center gap-1 cursor-pointer ${
            isDark
              ? "bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/30"
              : "bg-indigo-100 text-indigo-800 hover:bg-indigo-200"
          }`}
        >
          {copiedKey === "http-cli-cmd" ? (
            <Check className="w-3 h-3" />
          ) : (
            <Copy className="w-3 h-3" />
          )}
          {copiedKey === "http-cli-cmd" ? "Copied" : "Copy"}
        </button>
      </div>

      {(httpError || httpStatus.lastError) && (
        <div
          className={`text-[11px] font-mono rounded-lg px-2.5 py-1.5 border ${
            isDark
              ? "text-rose-300 bg-rose-500/10 border-rose-500/25"
              : "text-rose-800 bg-rose-50 border-rose-300"
          }`}
        >
          {httpError ?? httpStatus.lastError}
        </div>
      )}
    </div>
  );
}
