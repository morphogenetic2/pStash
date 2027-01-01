import React, { useEffect, useId, useRef, useState } from "react";
import { Bot, FileUp, Globe, Layers, Settings, X } from "lucide-react";
import { useWorkbenchStore } from "../../store/workbench-store";
import { ConfirmModal, isOsiMobileHost, useModalFocusTrap } from "../common";
import { IntegrationsSettingsTab } from "./IntegrationsSettingsTab";
import { settingsStyles } from "./settingsStyles";
import { GeneralSettingsTab } from "./GeneralSettingsTab";
import { useLibrarySettings } from "./useLibrarySettings";
import { EnzymeSetSettings } from "./EnzymeSetSettings";
import { CustomFeatureSettings } from "./CustomFeatureSettings";
import { useAgentSettings } from "./useAgentSettings";
import { AgentDetection } from "./AgentDetection";
import { CliInstallation } from "./CliInstallation";
import { LocalAgentClients } from "./LocalAgentClients";
import { HttpServerSettings } from "./HttpServerSettings";
import { AgentReference } from "./AgentReference";

type SettingsTab = "general" | "libraries" | "agents" | "integrations";
export const SettingsModal: React.FC = () => {
  const isOpen = useWorkbenchStore((s) => s.settingsOpen);
  const setOpen = useWorkbenchStore((s) => s.setSettingsOpen);
  const theme = useWorkbenchStore((s) => s.theme);
  const constructs = useWorkbenchStore((s) => s.constructs);
  const oligos = useWorkbenchStore((s) => s.oligos);
  const notes = useWorkbenchStore((s) => s.notes);
  const customFeatures = useWorkbenchStore((s) => s.customFeatures);
  const customEnzymeSets = useWorkbenchStore((s) => s.customEnzymeSets);
  const setMigrationWizardOpen = useWorkbenchStore((s) => s.setMigrationWizardOpen);
  const resetStarterVault = useWorkbenchStore((s) => s.resetStarterVault);
  const osiMobile = isOsiMobileHost();
  const [tab, setTab] = useState<SettingsTab>("general");
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useModalFocusTrap(isOpen, dialogRef, () => setOpen(false), { paused: confirmResetOpen });

  useEffect(() => {
    if (osiMobile && tab === "agents") {
      setTab("general");
    }
  }, [osiMobile, tab]);

  // Keep drafts and in-flight setup operations alive across tab switches and reopenings.
  const libraries = useLibrarySettings();
  const agents = useAgentSettings(isOpen && !osiMobile && tab === "agents");

  if (!isOpen) return null;

  const isDark = theme === "dark";
  const { mutedText } = settingsStyles(isDark);

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs cg-backdrop-in"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) setOpen(false);
        }}
      >
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className={`w-full max-w-4xl max-h-[88vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden cg-modal-in ${
            isDark
              ? "bg-[#12151E] border-white/[0.12] text-slate-100"
              : "bg-white border-slate-200 text-slate-900"
          }`}
        >
          {/* Header */}
          <div
            className={`h-13 px-5 flex items-center justify-between border-b shrink-0 ${
              isDark ? "border-white/[0.08]" : "border-slate-200"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Settings className={`w-4 h-4 ${isDark ? "text-indigo-400" : "text-indigo-700"}`} />
              <h2 id={titleId} className="text-sm font-semibold">
                {osiMobile ? "Workbench Settings" : "Workbench Settings & Agent Setup"}
              </h2>
            </div>
            <button
              type="button"
              aria-label="Close settings"
              onClick={() => setOpen(false)}
              className={`p-1.5 rounded-lg cursor-pointer ${
                isDark
                  ? "text-slate-400 hover:text-slate-100 hover:bg-white/10"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Responsive Body: Horizontal top tab bar below md, sidebar rail md+ */}
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
            {/* Navigation Rail */}
            <nav
              aria-label="Settings sections"
              className={`md:w-48 shrink-0 border-b md:border-b-0 md:border-r p-2.5 md:p-3 flex md:flex-col items-center md:items-stretch gap-1 overflow-x-auto no-scrollbar ${
                isDark
                  ? "bg-[#0E1118] border-white/[0.07]"
                  : "bg-slate-50 border-slate-200"
              }`}
            >
              <div
                role="tablist"
                aria-label="Settings tabs"
                className="flex md:flex-col gap-1 flex-1 md:flex-initial"
              >
                {(
                  [
                    ["general", "General", <Settings key="g" className="w-3.5 h-3.5" />],
                    ["libraries", "Enzymes & Features", <Layers key="l" className="w-3.5 h-3.5" />],
                    ...(!osiMobile
                      ? ([["agents", "CLI & AI Agents", <Bot key="a" className="w-3.5 h-3.5" />]] as const)
                      : []),
                    ["integrations", "AI & Integrations", <Globe key="i" className="w-3.5 h-3.5" />],
                  ] as const
                ).map(([id, label, icon]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    onClick={() => setTab(id)}
                    className={`md:w-full px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-2 shrink-0 transition-colors cursor-pointer ${
                      tab === id
                        ? isDark
                          ? "bg-indigo-500/20 text-indigo-200"
                          : "bg-indigo-100 text-indigo-800"
                        : isDark
                          ? "text-slate-400 hover:bg-white/[0.05] hover:text-slate-200"
                          : "text-slate-700 hover:bg-slate-200/60"
                    }`}
                  >
                    {icon}
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              <div
                className={`md:pt-4 md:mt-4 md:border-t shrink-0 ${
                  isDark ? "border-white/[0.07]" : "border-slate-200"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setMigrationWizardOpen(true);
                  }}
                  className={`md:w-full px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer ${
                    isDark
                      ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                      : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200"
                  }`}
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>Migrate Library…</span>
                </button>
              </div>
            </nav>

            {/* Content Area */}
            <div role="tabpanel" className="flex-1 overflow-y-auto p-5 space-y-5">
              {tab === "general" && (
                <GeneralSettingsTab isDark={isDark} onReset={() => setConfirmResetOpen(true)} />
              )}

              {tab === "libraries" && (
                <>
                  <EnzymeSetSettings isDark={isDark} state={libraries} />
                  <CustomFeatureSettings isDark={isDark} state={libraries} />
                </>
              )}

              {!osiMobile && tab === "agents" && (
                <div className="space-y-4">
                  <AgentDetection isDark={isDark} state={agents} />
                  <CliInstallation isDark={isDark} state={agents} />
                  <LocalAgentClients isDark={isDark} state={agents} />
                  <HttpServerSettings isDark={isDark} state={agents} />
                  <AgentReference isDark={isDark} state={agents} />
                </div>
              )}

              {tab === "integrations" && <IntegrationsSettingsTab isDark={isDark} />}
            </div>
          </div>
        </div>
      </div>

      {/* Explicit Typed Confirmation Modal for Reset Starter Vault */}
      <ConfirmModal
        isOpen={confirmResetOpen}
        title="Reset Starter Vault?"
        description="This will replace your current workspace with the 3 starter plasmids, starter oligos, and starter lab notes. A pre-reset recovery snapshot will be saved in local storage first."
        details={[
          `${constructs.length} construct(s) will be replaced`,
          `${oligos.length} oligo(s) and ${notes.length} lab note(s) will be replaced`,
          `${customFeatures.length} custom feature(s) and ${customEnzymeSets.length} custom enzyme set(s) will be cleared`,
        ]}
        requireTypedPhrase="RESET"
        confirmLabel="Reset Workspace"
        cancelLabel="Keep My Data"
        danger
        isDark={isDark}
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={() => {
          setConfirmResetOpen(false);
          resetStarterVault();
        }}
      />
    </>
  );
};
