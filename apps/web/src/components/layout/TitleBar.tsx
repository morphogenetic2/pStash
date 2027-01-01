import React from "react";
import {
  BookOpen,
  CircleDot,
  Columns2,
  Command,
  Database,
  FileSpreadsheet,
  FolderOpen,
  GitMerge,
  Moon,
  PanelLeft,
  PanelRight,
  Radio,
  Redo2,
  RotateCcw,
  Save,
  Settings,
  Sparkles,
  Sun,
  Terminal,
  Undo2,
} from "lucide-react";
import { type MapMode, type ViewMode, useWorkbenchStore } from "../../store/workbench-store";
import {
  formatShortcut,
  isMacPlatform,
  isOsiMobileHost,
  isTauriEnvironment,
} from "../common";
import { useStrictOffline } from "../../lib/offline";
import { OsiMobileTitleBar } from "./OsiMobileTitleBar";
import { SaveToFolderModal } from "../vault/SaveToFolderModal";
import { LinearDnaIcon } from "./title-bar-shared";
import { ConstructTabStrip } from "./ConstructTabStrip";
import { ConstructExportMenu } from "./ConstructExportMenu";
import { StudiosMenu } from "./StudiosMenu";
import { UpdatesMenu } from "./UpdatesMenu";
import { HelpMenu } from "./HelpMenu";

export const TitleBar: React.FC<{ diagnosticsRef?: React.Ref<HTMLSpanElement> }> = ({ diagnosticsRef }) => {
  const constructs = useWorkbenchStore((s) => s.constructs);
  const activeConstructId = useWorkbenchStore((s) => s.activeConstructId);
  const diskUnsavedIds = useWorkbenchStore((s) => s.diskUnsavedIds);
  const diskSourcesByConstructId = useWorkbenchStore(
    (s) => s.diskSourcesByConstructId,
  );
  const diskVaultMode = useWorkbenchStore((s) => s.diskVaultMode);
  const saveConstructToDiskVault = useWorkbenchStore(
    (s) => s.saveConstructToDiskVault,
  );
  const revertConstructFromDisk = useWorkbenchStore(
    (s) => s.revertConstructFromDisk,
  );
  const viewMode = useWorkbenchStore((s) => s.viewMode);
  const mapMode = useWorkbenchStore((s) => s.mapMode);
  const theme = useWorkbenchStore((s) => s.theme);
  const leftSidebarOpen = useWorkbenchStore((s) => s.leftSidebarOpen);
  const rightInspectorOpen = useWorkbenchStore((s) => s.rightInspectorOpen);
  const terminalOpen = useWorkbenchStore((s) => s.terminalOpen);
  const wsBridgeStatus = useWorkbenchStore((s) => s.wsBridgeStatus);
  const undoStack = useWorkbenchStore((s) => s.undoStack);
  const redoStack = useWorkbenchStore((s) => s.redoStack);

  const setViewMode = useWorkbenchStore((s) => s.setViewMode);
  const setMapMode = useWorkbenchStore((s) => s.setMapMode);
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme);
  const setLeftSidebarOpen = useWorkbenchStore((s) => s.setLeftSidebarOpen);
  const setRightInspectorOpen = useWorkbenchStore((s) => s.setRightInspectorOpen);
  const setTerminalOpen = useWorkbenchStore((s) => s.setTerminalOpen);
  const setCommandPaletteOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen);
  const setSettingsOpen = useWorkbenchStore((s) => s.setSettingsOpen);
  const setLimsOpen = useWorkbenchStore((s) => s.setLimsOpen);
  const aiSidebarOpen = useWorkbenchStore((s) => s.aiSidebarOpen);
  const setAiSidebarOpen = useWorkbenchStore((s) => s.setAiSidebarOpen);
  const bioProposalsCount = useWorkbenchStore((s) => s.bioProposals.length);
  const setOrderPlannerOpen = useWorkbenchStore((s) => s.setOrderPlannerOpen);
  const openWizard = useWorkbenchStore((s) => s.openWizard);
  const undo = useWorkbenchStore((s) => s.undo);
  const redo = useWorkbenchStore((s) => s.redo);
  const offline = useStrictOffline();
  const saveToFolderConstructId = useWorkbenchStore((s) => s.saveToFolderConstructId);
  const openSaveToFolderModal = useWorkbenchStore((s) => s.openSaveToFolderModal);
  const closeSaveToFolderModal = useWorkbenchStore((s) => s.closeSaveToFolderModal);
  const isDark = theme === "dark";
  const osiMobile = isOsiMobileHost();
  const isMacTauri = isTauriEnvironment() && isMacPlatform() && !osiMobile;
  const activeConstruct =
    constructs.find((c) => c.id === activeConstructId) ?? null;

  const canUndo = undoStack.length > 0;
  const canRedo = redoStack.length > 0;
  const lastUndoSummary = undoStack[undoStack.length - 1]?.summary;
  const lastRedoSummary = redoStack[redoStack.length - 1]?.summary;
  const undoTooltip = canUndo
    ? `Undo: ${lastUndoSummary} (${formatShortcut("Z", { mod: true })})`
    : `Undo (${formatShortcut("Z", { mod: true })})`;
  const redoTooltip = canRedo
    ? `Redo: ${lastRedoSummary} (${formatShortcut("Z", { mod: true, shift: true })})`
    : `Redo (${formatShortcut("Z", { mod: true, shift: true })})`;

  const isLinearActive = activeConstruct?.topology === "linear";
  const displayedMapMode: MapMode = isLinearActive ? "linear" : mapMode;

  const viewOptions: Array<{ id: ViewMode; label: string; shortcut: string }> = [
    { id: "map", label: "Map", shortcut: formatShortcut("1", { alt: true, shift: true }) },
    { id: "split", label: "Split", shortcut: formatShortcut("2", { alt: true, shift: true }) },
    { id: "sequence", label: "Sequence", shortcut: formatShortcut("3", { alt: true, shift: true }) },
    { id: "notebook", label: "Notebook", shortcut: formatShortcut("N", { mod: true, shift: true }) },
  ];

  const mapOptions: Array<{ id: MapMode; label: string; icon: React.ReactNode }> = [
    { id: "circular", label: "Circular", icon: <CircleDot className="w-3.5 h-3.5" /> },
    { id: "linear", label: "Linear", icon: <LinearDnaIcon className="w-3.5 h-3.5" /> },
  ];

  // The hosted iOS/iPadOS chrome is touch-first and never has room for this toolbar
  if (osiMobile) return <OsiMobileTitleBar />;

  return (
    <header
      data-tauri-drag-region
      className="shrink-0 flex flex-col select-none">
      <div data-tauri-drag-region className={`h-11 flex items-center gap-1.5 border-b px-2.5 select-none transition-colors ${
        isMacTauri ? "pl-[76px]" : "pl-2.5"
      } ${
        isDark
          ? "bg-[#10131C]/95 border-white/[0.07] text-slate-200"
          : "bg-[#F8FAFC]/95 border-slate-200/90 text-slate-800"
      }`}
    >
      {/* Left: Brand & Sidebar Toggle */}
      <div data-tauri-drag-region className="flex items-center gap-1.5 shrink-0">
        <div data-tauri-drag-region className="flex items-center gap-1.5 pr-0.5">
          <img
            data-tauri-drag-region
            src="./favicon.svg"
            alt=""
            aria-hidden="true"
            className="w-6 h-6 rounded-md pointer-events-none select-none shadow-2xs"
          />
          <span
            data-tauri-drag-region
            className="text-[13px] font-semibold tracking-[-0.015em] hidden 2xl:inline"
          >
            pStash
          </span>
        </div>

        <button
          type="button"
          onClick={() => setLeftSidebarOpen(!leftSidebarOpen)}
          aria-label="Toggle Left Vault Sidebar"
          aria-pressed={leftSidebarOpen}
          title={`Toggle Vault Sidebar (${formatShortcut("B", { mod: true })})`}
          className={`p-1.5 rounded-md transition-colors cursor-pointer ${
            leftSidebarOpen
              ? isDark
                ? "bg-white/[0.08] text-slate-100"
                : "bg-slate-200/80 text-slate-900"
              : isDark
                ? "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200"
                : "text-slate-600 hover:bg-slate-200/60 hover:text-slate-900"
          }`}
        >
          <PanelLeft className="w-3.5 h-3.5" />
        </button>
      </div>

      <div data-tauri-drag-region className="flex-1 h-full" />
      {/* Right Controls */}
      <div className="flex items-center gap-1 shrink-0" data-no-drag>
        {/* Explicit Save / Revert buttons for disk-backed constructs, or Save to Folder for new assemblies */}
        {activeConstruct &&
          diskVaultMode &&
          (diskSourcesByConstructId[activeConstruct.id] ? (
            diskUnsavedIds.includes(activeConstruct.id) && (
              <div className="flex items-center gap-1 mr-1">
                <button
                  type="button"
                  onClick={() => void saveConstructToDiskVault(activeConstruct.id)}
                  title={`Save ${activeConstruct.name} back to disk (${formatShortcut("S", { mod: true })})`}
                  className="h-7 px-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  onClick={() => void revertConstructFromDisk(activeConstruct.id)}
                  title={`Discard edits and reload ${activeConstruct.name} from disk`}
                  className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    isDark
                      ? "border-amber-400/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                      : "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">Revert</span>
                </button>
              </div>
            )
          ) : (
            <button
              type="button"
              onClick={() => openSaveToFolderModal(activeConstruct.id)}
              title={`Save ${activeConstruct.name} into your connected disk folder (${formatShortcut("S", { mod: true })})`}
              className={`h-7 px-2 mr-1 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                isDark
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                  : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Save to Folder</span>
            </button>
          ))}

        {/* Undo / Redo */}
        <div className="flex items-center gap-0.5 mr-0.5">
          <button
            type="button"
            disabled={!canUndo}
            onClick={undo}
            aria-label={undoTooltip}
            title={undoTooltip}
            className={`p-1.5 rounded-md transition-colors cursor-pointer disabled:opacity-30 disabled:pointer-events-none ${
              isDark
                ? "text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
                : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
            }`}
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={redo}
            aria-label={redoTooltip}
            title={redoTooltip}
            className={`p-1.5 rounded-md transition-colors cursor-pointer disabled:opacity-30 disabled:pointer-events-none ${
              isDark
                ? "text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
                : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
            }`}
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* View Mode Segmented Control */}
        <div
          role="group"
          aria-label="Workbench layout view"
          className={`relative h-7 grid grid-cols-4 items-center p-0.5 rounded-lg border text-[11px] font-medium ${
            isDark
              ? "bg-[#0B0D12] border-white/[0.08]"
              : "bg-slate-200/70 border-slate-300/70"
          }`}
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-4px)/4)] rounded-md transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              isDark ? "bg-[#1A1E2B] shadow-xs" : "bg-white shadow-xs"
            }`}
            style={{
              transform: `translateX(${Math.max(
                0,
                viewOptions.findIndex((o) => o.id === viewMode),
              ) * 100}%)`,
            }}
          />
          {viewOptions.map((opt) => {
            const active = viewMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setViewMode(opt.id)}
                title={`${opt.label} View (${opt.shortcut})`}
                className={`relative z-10 h-full px-2 rounded-md transition-colors flex items-center justify-center gap-1 leading-none cursor-pointer ${
                  active
                    ? isDark
                      ? "text-slate-100"
                      : "text-slate-900"
                    : isDark
                      ? "text-slate-400 hover:text-slate-200"
                      : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.id === "split" && <Columns2 className="w-3 h-3" />}
                {opt.id === "notebook" && <BookOpen className="w-3 h-3" />}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Map Mode Switch (Circular / Linear) */}
        {viewMode !== "sequence" && viewMode !== "notebook" && (
          <div
            role="group"
            aria-label="Map projection"
            className={`relative h-7 hidden sm:grid grid-cols-2 items-center p-0.5 rounded-lg border ${
              isDark
                ? "bg-[#0B0D12] border-white/[0.08]"
                : "bg-slate-200/70 border-slate-300/70"
            }`}
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-4px)/2)] rounded-md transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                isDark ? "bg-[#1A1E2B]" : "bg-white shadow-xs"
              }`}
              style={{
                transform: `translateX(${displayedMapMode === "linear" ? 100 : 0}%)`,
              }}
            />
            {mapOptions.map((opt) => {
              const active = displayedMapMode === opt.id;
              const disabled = opt.id === "circular" && Boolean(isLinearActive);
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  aria-label={`${opt.label} Map`}
                  aria-pressed={active}
                  onClick={() => setMapMode(opt.id)}
                  title={
                    disabled
                      ? "Linear construct — convert to circular to view circular map"
                      : `${opt.label} Map`
                  }
                  className={`relative z-10 h-full px-1.5 rounded-md transition-colors flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                    active
                      ? isDark
                        ? "text-cyan-300"
                        : "text-cyan-700"
                      : isDark
                        ? "text-slate-400 hover:text-slate-200"
                        : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {opt.icon}
                </button>
              );
            })}
          </div>
        )}

        <StudiosMenu isDark={isDark} />

        {/* LIMS / Registry / Inventory / Structured ELN CTA */}
        <button
          type="button"
          onClick={() => setLimsOpen(true)}
          aria-label="Open LIMS Registry, Inventory and ELN"
          title="Bio-Registry, Freezer/Plate Inventory & Structured ELN"
          className={`cg-press h-7 px-2 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
            isDark
              ? "bg-[#0B0D12] border-white/[0.09] text-emerald-300 hover:border-emerald-400/40 hover:bg-emerald-500/10"
              : "bg-white border-slate-300 text-emerald-700 hover:bg-emerald-50"
          }`}
        >
          <Database className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">LIMS</span>
        </button>

        {/* IDT / Twist order sheets and experiment planner */}
        <button
          type="button"
          onClick={() => setOrderPlannerOpen(true)}
          aria-label="Open IDT and Twist Order Planner"
          title="Offline IDT & Twist order sheets, experiment planner and limit checks"
          className={`cg-press hidden 2xl:flex h-7 px-2 rounded-md border text-[11px] font-medium items-center gap-1 transition-colors cursor-pointer ${
            isDark
              ? "bg-[#0B0D12] border-white/[0.09] text-cyan-300 hover:border-cyan-400/40 hover:bg-cyan-500/10"
              : "bg-white border-slate-300 text-cyan-700 hover:bg-cyan-50"
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>Orders</span>
        </button>

        {/* AI Copilot, Cloning Composer, Wet-Lab Triage & Notion/Google Hub */}
        <button
          type="button"
          onClick={() => setAiSidebarOpen(!aiSidebarOpen)}
          aria-pressed={aiSidebarOpen}
          aria-label="Toggle Bio-AI Copilot and Integrations"
          title={`Bio-AI Copilot, Composer & Notion/Google Hub (${formatShortcut("I", { mod: true })})`}
          className={`cg-press relative h-7 px-2 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
            aiSidebarOpen
              ? "bg-indigo-600 border-indigo-400/40 text-white"
              : isDark
                ? "bg-[#0B0D12] border-white/[0.09] text-indigo-300 hover:border-indigo-400/40 hover:bg-indigo-500/10"
                : "bg-white border-slate-300 text-indigo-700 hover:bg-indigo-50"
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Bio-AI</span>
          {bioProposalsCount > 0 && (
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          )}
        </button>

        {/* Quick Clone Wizard CTA */}
        <button
          type="button"
          onClick={() => openWizard()}
          className="cg-press h-7 px-2.5 rounded-md text-xs font-medium tracking-[-0.01em] flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white border border-indigo-400/20 shadow-2xs cursor-pointer"
        >
          <GitMerge className="w-3.5 h-3.5" />
          <span>Clone</span>
        </button>

        {activeConstruct && (
          <ConstructExportMenu
            activeConstruct={activeConstruct}
            displayedMapMode={displayedMapMode}
            isDark={isDark}
          />
        )}

        {/* Cmd+K Command Palette Trigger Pill */}
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label={`Command Palette (${formatShortcut("K", { mod: true })})`}
          title={`Command Palette (${formatShortcut("K", { mod: true })})`}
          className={`h-7 px-2 rounded-md border text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
            isDark
              ? "bg-[#0B0D12] border-white/[0.09] text-slate-300 hover:border-white/20 hover:text-slate-100"
              : "bg-white border-slate-300/90 text-slate-700 hover:border-slate-400 hover:text-slate-900"
          }`}
        >
          <Command className="w-3 h-3" />
          <span className="hidden xl:inline">Search</span>
          <kbd
            className={`px-1 py-0.5 rounded text-[11px] font-mono leading-none ${
              isDark ? "bg-white/[0.07] text-slate-300" : "bg-slate-100 text-slate-700"
            }`}
          >
            {formatShortcut("K", { mod: true })}
          </kbd>
        </button>

        {/* Live Bridge Status Pill (desktop only) */}
        {!osiMobile && wsBridgeStatus === "connected" && (
          <span
            title="Connected to local pStash CLI / MCP live bridge"
            className={`hidden 2xl:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
              isDark
                ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                : "bg-emerald-50 text-emerald-800 border-emerald-300"
            }`}
          >
            <Radio className="w-2.5 h-2.5" />
            Live
          </span>
        )}

        {offline && (
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Strict offline mode is on · Settings → General"
            className={`h-7 px-2 rounded-full border text-[11px] font-medium cursor-pointer transition-colors ${
              isDark
                ? "bg-amber-500/15 border-amber-400/40 text-amber-200 hover:bg-amber-500/25"
                : "bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100"
            }`}
          >
            Offline
          </button>
        )}

        <UpdatesMenu isDark={isDark} offline={offline} />

        {/* Terminal Drawer Toggle (desktop only) */}
        {!osiMobile && (
          <button
            type="button"
            onClick={() => setTerminalOpen(!terminalOpen)}
            aria-label="Toggle Bio Console & Shell"
            aria-pressed={terminalOpen}
            title={`Bio Console & Shell (${formatShortcut("`", { ctrl: true })})`}
            className={`cg-press p-1.5 rounded-md cursor-pointer ${
              terminalOpen
                ? isDark
                  ? "bg-cyan-500/20 text-cyan-300"
                  : "bg-cyan-100 text-cyan-800"
                : isDark
                  ? "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200"
                  : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
          </button>
        )}

        <HelpMenu isDark={isDark} offline={offline} />

        {/* Theme Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={`Switch to ${isDark ? "Light" : "Dark"} Mode`}
          title={`Switch to ${isDark ? "Light" : "Dark"} Mode`}
          className={`cg-press p-1.5 rounded-md cursor-pointer ${
            isDark
              ? "text-slate-400 hover:bg-white/[0.06] hover:text-amber-300"
              : "text-slate-600 hover:bg-slate-200/70 hover:text-indigo-700"
          }`}
        >
          {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>

        {/* Settings */}
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Settings and AI Agent Setup"
          title="Settings & AI Agent Setup"
          className={`p-1.5 rounded-md transition-colors cursor-pointer ${
            isDark
              ? "text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
              : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        {/* Inspector Toggle */}
        <button
          type="button"
          onClick={() => setRightInspectorOpen(!rightInspectorOpen)}
          aria-label="Toggle Right Inspector Panel"
          aria-pressed={rightInspectorOpen}
          title={`Toggle Right Inspector (${formatShortcut("B", { mod: true, shift: true })})`}
          className={`p-1.5 rounded-md transition-colors cursor-pointer ${
            rightInspectorOpen
              ? isDark
                ? "bg-white/[0.08] text-slate-100"
                : "bg-slate-200/80 text-slate-900"
              : isDark
                ? "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200"
                : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
          }`}
        >
          <PanelRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <SaveToFolderModal
        isOpen={Boolean(saveToFolderConstructId)}
        construct={
          (saveToFolderConstructId
            ? constructs.find((c) => c.id === saveToFolderConstructId)
            : null) ?? activeConstruct
        }
        isDark={isDark}
        onClose={closeSaveToFolderModal}
      />
      </div>
      <ConstructTabStrip diagnosticsRef={diagnosticsRef} />

    </header>
  );
};
