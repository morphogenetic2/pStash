import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "@fontsource/ibm-plex-mono/700.css";
import "@fontsource/source-sans-3/400.css";
import "@fontsource/source-sans-3/500.css";
import "@fontsource/source-sans-3/600.css";
import "@fontsource/source-sans-3/700.css";
import "@fontsource/source-code-pro/400.css";
import "@fontsource/source-code-pro/500.css";
import "@fontsource/source-code-pro/600.css";
import "@fontsource/source-code-pro/700.css";
import "./styles/index.css";
import { initializeWorkspace } from "./store/workspace-db";

async function start(rootEl: HTMLElement) {
  try {
    await initializeWorkspace();
  } catch (error) {
    rootEl.textContent = 'Could not open your workspace. Reload to retry. ' + String(error);
    return;
  }
  const { App } = await import("./App");
  const { ErrorBoundary } = await import("./components/common");
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary variant="root" paneName="pStash">
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
}

const root = document.getElementById("root");
if (root) void start(root);
