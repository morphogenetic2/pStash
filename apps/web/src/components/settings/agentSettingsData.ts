import { detectPlatform } from "../common";

export type AgentTargetId = "claude_code" | "claude_desktop" | "antigravity" | "codex";

export interface AgentClientStatus {
  id: AgentTargetId | string;
  name: string;
  configPath: string;
  displayPath: string;
  configExists: boolean;
  parentExists: boolean;
  installed: boolean;
  detected: boolean;
  format: "json" | "toml" | string;
}

export interface CliPathStatus {
  installed: boolean;
  binPath: string | null;
  localBinPath: string;
  systemBinPath: string;
  onPath: boolean;
  resolvedCliEntrypoint: string | null;
}

export interface HttpMcpStatus {
  running: boolean;
  port: number;
  host: string;
  url: string;
  mcpEndpoint: string;
  openApiEndpoint: string;
  healthEndpoint: string;
  pid: number | null;
  vaultPath: string | null;
  command: string | null;
  lastError: string | null;
}

export interface AgentDetectionReport {
  platform: string;
  clients: AgentClientStatus[];
  cliPath: CliPathStatus;
  httpMcp: HttpMcpStatus;
}

export interface InstallAgentResult {
  ok: boolean;
  target: string;
  configPath: string;
  backupPath: string | null;
  alreadyConfigured: boolean;
  message: string;
}

export interface InstallCliResult {
  ok: boolean;
  binPath: string;
  onPath: boolean;
  shellHint: string;
}

export const DEFAULT_HTTP_PORT = 47822;
export const DEFAULT_HTTP_STATUS: HttpMcpStatus = {
  running: false,
  port: DEFAULT_HTTP_PORT,
  host: "127.0.0.1",
  url: `http://127.0.0.1:${DEFAULT_HTTP_PORT}`,
  mcpEndpoint: `http://127.0.0.1:${DEFAULT_HTTP_PORT}/mcp`,
  openApiEndpoint: `http://127.0.0.1:${DEFAULT_HTTP_PORT}/openapi.json`,
  healthEndpoint: `http://127.0.0.1:${DEFAULT_HTTP_PORT}/health`,
  pid: null,
  vaultPath: null,
  command: null,
  lastError: null,
};

export interface AgentCardMeta {
  id: AgentTargetId;
  snippetId: string;
  name: string;
  subtitle: string;
  badge: string;
  cliTarget: string;
  defaultDisplayPath: string;
  fallbackConfig: string;
}

function claudeDesktopDefaultPath(): string {
  switch (detectPlatform()) {
    case "win32":
      return "%APPDATA%\\Claude\\claude_desktop_config.json";
    case "linux":
      return "~/.config/Claude/claude_desktop_config.json";
    default:
      return "~/Library/Application Support/Claude/claude_desktop_config.json";
  }
}

export const LOCAL_AGENT_CARDS: AgentCardMeta[] = [
  {
    id: "claude_code",
    snippetId: "claude-code",
    name: "Claude Code",
    subtitle: "CLI + MCP · Non-destructive JSON merge",
    badge: "JSON MCP",
    cliTarget: "claude-code",
    defaultDisplayPath: "~/.claude.json",
    fallbackConfig: `{\n  "mcpServers": {\n    "pstash": {\n      "command": "pstash",\n      "args": ["mcp"]\n    }\n  }\n}`,
  },
  {
    id: "claude_desktop",
    snippetId: "claude-desktop",
    name: "Claude Desktop / Cowork",
    subtitle: "Claude Desktop & Cowork · Auto OS config path",
    badge: "JSON MCP",
    cliTarget: "claude-desktop",
    defaultDisplayPath: claudeDesktopDefaultPath(),
    fallbackConfig: `{\n  "mcpServers": {\n    "pstash": {\n      "command": "pstash",\n      "args": ["mcp"]\n    }\n  }\n}`,
  },
  {
    id: "antigravity",
    snippetId: "antigravity",
    name: "Antigravity",
    subtitle: "MCP + SKILL.md · Native workspace sync",
    badge: "JSON MCP",
    cliTarget: "antigravity",
    defaultDisplayPath: "~/.gemini/antigravity/mcp_config.json",
    fallbackConfig: `{\n  "mcpServers": {\n    "pstash": {\n      "command": "pstash",\n      "args": ["mcp"]\n    }\n  }\n}`,
  },
  {
    id: "codex",
    snippetId: "codex",
    name: "OpenAI Codex",
    subtitle: "TOML section merge · Preserves existing servers",
    badge: "TOML MCP",
    cliTarget: "codex",
    defaultDisplayPath: "~/.codex/config.toml",
    fallbackConfig: `[mcp_servers.pstash]\ncommand = "pstash"\nargs = ["mcp"]`,
  },
];

export const AI_AGENT_SNIPPETS: Array<{
  id: string;
  name: string;
  badge: string;
  fileHint: string;
  code: string;
}> = [
  {
    id: "claude-code",
    name: "Claude Code",
    badge: "CLI + MCP",
    fileHint: "~/.claude.json · or run 1-line CLI command",
    code: `claude mcp add pstash -- pstash mcp\n\n# Or auto-merge non-destructively:\npstash install-agent claude-code\n\n# Or add to .mcp.json in your project:\n{\n  "mcpServers": {\n    "pstash": {\n      "command": "pstash",\n      "args": ["mcp"]\n    }\n  }\n}`,
  },
  {
    id: "claude-desktop",
    name: "Claude Desktop / Cowork",
    badge: "MCP JSON",
    fileHint:
      "~/Library/Application Support/Claude/claude_desktop_config.json (macOS) · %APPDATA%\\Claude\\claude_desktop_config.json (Win) · ~/.config/Claude/claude_desktop_config.json (Linux)",
    code: `# Auto-merge with timestamped .bak backup:\npstash install-agent claude-desktop\n\n{\n  "mcpServers": {\n    "pstash": {\n      "command": "pstash",\n      "args": ["mcp"]\n    }\n  }\n}`,
  },
  {
    id: "antigravity",
    name: "Antigravity",
    badge: "MCP + SKILL.md",
    fileHint: "~/.gemini/antigravity/mcp_config.json + skills/pstash/SKILL.md",
    code: `# Auto-merge with timestamped .bak backup:\npstash install-agent antigravity\n\n{\n  "mcpServers": {\n    "pstash": {\n      "command": "pstash",\n      "args": ["mcp"]\n    }\n  }\n}`,
  },
  {
    id: "codex",
    name: "OpenAI Codex",
    badge: "TOML + CLI",
    fileHint: "~/.codex/config.toml",
    code: `# Auto-merge with timestamped .bak backup:\npstash install-agent codex\n\n[mcp_servers.pstash]\ncommand = "pstash"\nargs = ["mcp"]`,
  },
  {
    id: "chatgpt",
    name: "ChatGPT Work / Web",
    badge: "Streamable HTTP MCP",
    fileHint: "http://127.0.0.1:47822/mcp · GET /openapi.json",
    code: `# Start local Streamable HTTP MCP + OpenAPI 3.1 server (loopback only):\npstash mcp --http --port 47822\n\n# For remote connectors, enable Bearer authentication before exposing over HTTPS:\npstash mcp --http --port 47822 --auth`,
  },
];
