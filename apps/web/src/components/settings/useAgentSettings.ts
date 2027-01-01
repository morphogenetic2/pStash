import { useCallback, useEffect, useState } from "react";
import { useWorkbenchStore } from "../../store/workbench-store";
import { getTauriInvoke } from "../common";
import {
  type AgentTargetId,
  type AgentClientStatus,
  type HttpMcpStatus,
  type AgentDetectionReport,
  type InstallAgentResult,
  type InstallCliResult,
  DEFAULT_HTTP_PORT,
  DEFAULT_HTTP_STATUS,
  type AgentCardMeta,
  AI_AGENT_SNIPPETS,
} from "./agentSettingsData";

export function useAgentSettings(active: boolean) {
  const copyToClipboard = useWorkbenchStore((s) => s.copyToClipboard);
  const addToast = useWorkbenchStore((s) => s.addToast);
  const [selectedAgent, setSelectedAgent] = useState(AI_AGENT_SNIPPETS[0].id);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  // Tauri native 1-click installer & HTTP MCP state
  const [isTauriDesktop, setIsTauriDesktop] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [detection, setDetection] = useState<AgentDetectionReport | null>(null);
  const [httpStatus, setHttpStatus] = useState<HttpMcpStatus>(DEFAULT_HTTP_STATUS);
  const [installingTarget, setInstallingTarget] = useState<string | null>(null);
  const [installResults, setInstallResults] = useState<
    Record<string, { ok: boolean; message: string; backupPath?: string | null }>
  >({});
  const [installingCli, setInstallingCli] = useState(false);
  const [cliResult, setCliResult] = useState<InstallCliResult | null>(null);
  const [cliError, setCliError] = useState<string | null>(null);
  const [httpBusy, setHttpBusy] = useState(false);
  const [httpError, setHttpError] = useState<string | null>(null);

  const refreshAgentDetection = useCallback(async () => {
    const invoke = getTauriInvoke();
    setIsTauriDesktop(Boolean(invoke));
    if (!invoke) return;

    setDetecting(true);
    try {
      const report = await invoke<AgentDetectionReport>("detect_agent_clients");
      setDetection(report);
      if (report.httpMcp) {
        setHttpStatus(report.httpMcp);
      }
    } catch {
      // Fallback gracefully if backend command unavailable
    } finally {
      setDetecting(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void refreshAgentDetection();
  }, [active, refreshAgentDetection]);

  const copyWithState = async (key: string, text: string, label: string) => {
    const ok = await copyToClipboard(text, label);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600);
    }
  };

  const handleInstallAgent = async (meta: AgentCardMeta) => {
    const invoke = getTauriInvoke();
    if (!invoke) {
      void copyWithState(
        `cli-${meta.id}`,
        `pstash install-agent ${meta.cliTarget}`,
        `${meta.name} install command`,
      );
      return;
    }

    setInstallingTarget(meta.id);
    try {
      const res = await invoke<InstallAgentResult>("install_agent_mcp", {
        target: meta.id,
        vaultPath: null,
      });
      setInstallResults((prev) => ({
        ...prev,
        [meta.id]: {
          ok: res.ok,
          message: res.message,
          backupPath: res.backupPath,
        },
      }));
      addToast({
        kind: "success",
        title: `${meta.name} MCP ${res.alreadyConfigured ? "updated" : "installed"}`,
        description: res.backupPath
          ? `Saved to ${res.configPath} (backup created)`
          : `Saved to ${res.configPath}`,
      });
      await refreshAgentDetection();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setInstallResults((prev) => ({
        ...prev,
        [meta.id]: { ok: false, message },
      }));
      addToast({
        kind: "error",
        title: `Failed installing ${meta.name} MCP`,
        description: message,
      });
    } finally {
      setInstallingTarget(null);
    }
  };

  const handleInstallCliInPath = async () => {
    const invoke = getTauriInvoke();
    if (!invoke) {
      void copyWithState(
        "cli-path-fallback",
        "npm install -g @pstash/cli && pstash install-agent all",
        "CLI PATH install command",
      );
      return;
    }

    setInstallingCli(true);
    setCliError(null);
    try {
      const res = await invoke<InstallCliResult>("install_cli_in_path");
      setCliResult(res);
      addToast({
        kind: "success",
        title: "Installed `pstash` CLI shim",
        description: res.onPath
          ? `${res.binPath} is ready on your PATH.`
          : `Created ${res.binPath} — add ~/.local/bin to PATH to invoke globally.`,
      });
      await refreshAgentDetection();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setCliError(message);
      addToast({
        kind: "error",
        title: "CLI PATH install failed",
        description: message,
      });
    } finally {
      setInstallingCli(false);
    }
  };

  const handleToggleHttpMcp = async () => {
    const invoke = getTauriInvoke();
    if (!invoke) {
      void copyWithState(
        "http-start-cmd",
        `pstash mcp --http --port ${DEFAULT_HTTP_PORT}`,
        "Streamable HTTP MCP command",
      );
      return;
    }

    setHttpBusy(true);
    setHttpError(null);
    try {
      if (httpStatus.running) {
        const stopped = await invoke<HttpMcpStatus>("stop_http_mcp_server");
        setHttpStatus(stopped);
        addToast({
          kind: "info",
          title: "HTTP MCP Server stopped",
          description: `Released ${stopped.url}`,
        });
      } else {
        const started = await invoke<HttpMcpStatus>("start_http_mcp_server", {
          port: DEFAULT_HTTP_PORT,
          vaultPath: null,
        });
        setHttpStatus(started);
        addToast({
          kind: "success",
          title: "ChatGPT Work HTTP MCP Server started",
          description: `Listening on ${started.mcpEndpoint}`,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setHttpError(message);
      addToast({
        kind: "error",
        title: httpStatus.running
          ? "Failed to stop HTTP MCP server"
          : "Failed to start HTTP MCP server",
        description: message,
      });
    } finally {
      setHttpBusy(false);
    }
  };

  const activeSnippet =
    AI_AGENT_SNIPPETS.find((a) => a.id === selectedAgent) ?? AI_AGENT_SNIPPETS[0];

  const getClientStatus = (id: AgentTargetId): AgentClientStatus | undefined =>
    detection?.clients.find((c) => c.id === id);

  const cliPathStatus = detection?.cliPath;

  return {
    selectedAgent,
    setSelectedAgent,
    copiedKey,
    isTauriDesktop,
    detecting,
    httpStatus,
    installingTarget,
    installResults,
    installingCli,
    cliResult,
    cliError,
    httpBusy,
    httpError,
    refreshAgentDetection,
    copyWithState,
    handleInstallAgent,
    handleInstallCliInPath,
    handleToggleHttpMcp,
    activeSnippet,
    getClientStatus,
    cliPathStatus,
  };
}

export type AgentSettingsState = ReturnType<typeof useAgentSettings>;
