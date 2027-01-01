import React, { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Copy,
  Download,
  Pencil,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { type Construct } from "@pstash/bio-core";
import { useWorkbenchStore } from "../../store/workbench-store";
import {
  ContextMenu,
  type ContextMenuItem,
  VerificationStatusIcon,
} from "../common";
import { setConstructDragData } from "../../lib/internal-dnd";
import { LinearDnaIcon } from "./title-bar-shared";
import { useTitleBarMenu } from "./useTitleBarMenu";
import { useTabStripScroll } from "./useTabStripScroll";

export const ConstructTabStrip: React.FC<{ diagnosticsRef?: React.Ref<HTMLSpanElement> }> = ({ diagnosticsRef }) => {
  const constructs = useWorkbenchStore((s) => s.constructs);
  const openTabIds = useWorkbenchStore((s) => s.openTabIds);
  const activeConstructId = useWorkbenchStore((s) => s.activeConstructId);
  const dirtyConstructIds = useWorkbenchStore((s) => s.dirtyConstructIds);
  const diskUnsavedIds = useWorkbenchStore((s) => s.diskUnsavedIds);
  const persistenceStatus = useWorkbenchStore((s) => s.persistenceStatus);
  const theme = useWorkbenchStore((s) => s.theme);
  const selectConstruct = useWorkbenchStore((s) => s.selectConstruct);
  const closeTab = useWorkbenchStore((s) => s.closeTab);
  const renameConstruct = useWorkbenchStore((s) => s.renameConstruct);
  const duplicateConstruct = useWorkbenchStore((s) => s.duplicateConstruct);
  const toggleTopology = useWorkbenchStore((s) => s.toggleTopology);
  const exportConstruct = useWorkbenchStore((s) => s.exportConstruct);
  const setNewConstructOpen = useWorkbenchStore((s) => s.setNewConstructOpen);
  const [allTabsMenuOpen, setAllTabsMenuOpen, allTabsMenuRef] = useTitleBarMenu();
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [tabContextMenu, setTabContextMenu] = useState<{
    x: number;
    y: number;
    construct: Construct;
  } | null>(null);
  const { tabListRef, tabButtonRefs, tabScrollState, scrollTabsBy } =
    useTabStripScroll(activeConstructId, openTabIds, constructs.length);
  const isDark = theme === "dark";
  const openTabs = openTabIds
    .map((id) => constructs.find((c) => c.id === id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));
  const commitRename = () => {
    if (renamingId && renameDraft.trim()) {
      renameConstruct(renamingId, renameDraft.trim());
    }
    setRenamingId(null);
    setRenameDraft("");
  };

  const tabMenuItems: ContextMenuItem[] = tabContextMenu
    ? [
        {
          id: "rename",
          label: "Rename Construct",
          icon: <Pencil className="w-3.5 h-3.5" />,
          onSelect: () => {
            setRenamingId(tabContextMenu.construct.id);
            setRenameDraft(tabContextMenu.construct.name);
          },
        },
        {
          id: "duplicate",
          label: "Duplicate Construct",
          icon: <Copy className="w-3.5 h-3.5" />,
          onSelect: () => duplicateConstruct(tabContextMenu.construct.id),
        },
        {
          id: "topology",
          label:
            tabContextMenu.construct.topology === "circular"
              ? "Convert to Linear"
              : "Convert to Circular",
          icon: <RefreshCw className="w-3.5 h-3.5" />,
          disabled: tabContextMenu.construct.moleculeType === "protein",
          onSelect: () => toggleTopology(tabContextMenu.construct.id),
        },
        {
          id: "export-dna",
          label: "Export SnapGene (.dna)",
          icon: <Download className="w-3.5 h-3.5" />,
          separatorBefore: true,
          onSelect: () => exportConstruct(tabContextMenu.construct, "dna"),
        },
        {
          id: "export-gb",
          label: "Export GenBank (.gb)",
          icon: <Download className="w-3.5 h-3.5" />,
          onSelect: () => exportConstruct(tabContextMenu.construct, "gb"),
        },
        {
          id: "export-svg",
          label: "Export Vector Map (.svg)",
          icon: <Download className="w-3.5 h-3.5" />,
          onSelect: () => exportConstruct(tabContextMenu.construct, "svg"),
        },
        {
          id: "export-pdf",
          label: "Export Vector PDF Report (.pdf)",
          icon: <Download className="w-3.5 h-3.5" />,
          onSelect: () => exportConstruct(tabContextMenu.construct, "pdf"),
        },
        {
          id: "close-tab",
          label: "Close Tab",
          icon: <X className="w-3.5 h-3.5" />,
          separatorBefore: true,
          onSelect: () => closeTab(tabContextMenu.construct.id),
        },
      ]
    : [];

  return (
    <>
      <div className="min-w-0 h-7 flex items-center px-2 border-b border-black/10 dark:border-white/10">
        <div className="min-w-0 max-w-full flex items-center gap-0.5">
          {(tabScrollState.left || tabScrollState.right) && (
            <button
              type="button"
              disabled={!tabScrollState.left}
              onClick={() => scrollTabsBy(-1)}
              aria-label="Scroll open tabs left"
              title="Scroll tabs left (or use mouse wheel over tabs)"
              className={`p-1 rounded-md shrink-0 transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-default ${
                isDark
                  ? "text-slate-300 hover:bg-white/[0.08] hover:text-slate-100"
                  : "text-slate-600 hover:bg-slate-200/80 hover:text-slate-900"
              }`}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="relative min-w-0 flex-1 flex items-center">
            {tabScrollState.left && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute left-0 top-0 bottom-0 w-4 z-10 bg-gradient-to-r ${
                  isDark ? "from-[#10131C] to-transparent" : "from-slate-50 to-transparent"
                }`}
              />
            )}
            <div
              ref={tabListRef}
              role="tablist"
              aria-label="Open constructs"
              className="flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar"
            >
          {openTabs.map((construct, tabIdx) => {
            const isActive = construct.id === activeConstructId;
            const isDirty = dirtyConstructIds.includes(construct.id) && persistenceStatus !== "saved";
            const verifyStatus = construct.metadata.inventory?.sequenceVerified ?? "unverified";
            const isRenaming = renamingId === construct.id;

            return (
              <div
                key={construct.id}
                draggable={!isRenaming}
                onDragStart={(e) => {
                  if (isRenaming) return;
                  setConstructDragData(e.dataTransfer, construct.id, construct.name);
                }}
                onMouseDown={(e) => {
                  if (e.button === 1) e.preventDefault();
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    closeTab(construct.id);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setTabContextMenu({ x: e.clientX, y: e.clientY, construct });
                }}
                className={`group flex items-center gap-0.5 h-7 rounded-t-sm text-xs font-medium shrink-0 max-w-[200px] border-r transition-colors ${
                  isActive
                    ? isDark
                      ? "bg-[#1A1E2B] border-white/10 text-slate-100 shadow-[inset_0_2px_#818cf8]"
                      : "bg-white border-slate-200 text-slate-900 shadow-[inset_0_2px_#4f46e5]"
                    : isDark
                      ? "bg-transparent border-white/10 text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                      : "bg-transparent border-slate-200 text-slate-600 hover:bg-slate-200/60 hover:text-slate-900"
                }`}
              >
                {isRenaming ? (
                  <input
                    type="text"
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitRename();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        setRenamingId(null);
                      }
                    }}
                    aria-label={`Rename ${construct.name}`}
                    className={`min-h-6 py-0.5 px-2 mx-0.5 w-32 rounded border text-xs ${
                      isDark
                        ? "bg-[#0B0D12] border-cyan-400 text-slate-100"
                        : "bg-white border-indigo-500 text-slate-900"
                    }`}
                  />
                ) : (
                  <button
                    ref={(el) => {
                      tabButtonRefs.current[tabIdx] = el;
                    }}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    tabIndex={isActive ? 0 : -1}
                    onClick={() => selectConstruct(construct.id)}
                    onDoubleClick={() => {
                      setRenamingId(construct.id);
                      setRenameDraft(construct.name);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowRight") {
                        e.preventDefault();
                        const nextIdx = (tabIdx + 1) % openTabs.length;
                        const next = openTabs[nextIdx];
                        if (next) {
                          selectConstruct(next.id);
                          tabButtonRefs.current[nextIdx]?.focus();
                        }
                      } else if (e.key === "ArrowLeft") {
                        e.preventDefault();
                        const prevIdx = (tabIdx - 1 + openTabs.length) % openTabs.length;
                        const prev = openTabs[prevIdx];
                        if (prev) {
                          selectConstruct(prev.id);
                          tabButtonRefs.current[prevIdx]?.focus();
                        }
                      } else if (e.key === "Home") {
                        e.preventDefault();
                        const first = openTabs[0];
                        if (first) {
                          selectConstruct(first.id);
                          tabButtonRefs.current[0]?.focus();
                        }
                      } else if (e.key === "End") {
                        e.preventDefault();
                        const lastIdx = openTabs.length - 1;
                        const last = openTabs[lastIdx];
                        if (last) {
                          selectConstruct(last.id);
                          tabButtonRefs.current[lastIdx]?.focus();
                        }
                      } else if (e.key === "F2") {
                        e.preventDefault();
                        setRenamingId(construct.id);
                        setRenameDraft(construct.name);
                      }
                    }}
                    title={`${construct.name} · Drag to a folder to save · Double-click to rename · Right-click for actions`}
                    className="flex items-center gap-1.5 flex-1 h-full pl-2 pr-1 min-w-0 cursor-pointer"
                  >
                    {construct.topology === "circular" ? (
                      <CircleDot
                        className={`w-3 h-3 shrink-0 ${
                          isActive
                            ? isDark
                              ? "text-cyan-400"
                              : "text-cyan-700"
                            : isDark
                              ? "text-slate-400"
                              : "text-slate-500"
                        }`}
                      />
                    ) : (
                      <LinearDnaIcon
                        className={`w-3 h-3 shrink-0 ${
                          isActive
                            ? isDark
                              ? "text-indigo-400"
                              : "text-indigo-700"
                            : isDark
                              ? "text-slate-400"
                              : "text-slate-500"
                        }`}
                      />
                    )}
                    <span className="truncate">{construct.name}</span>

                    {verifyStatus !== "unverified" && (
                      <VerificationStatusIcon
                        status={verifyStatus}
                        isDark={isDark}
                        size="xs"
                      />
                    )}
                    {diskUnsavedIds.includes(construct.id) ? (
                      <span
                        title="Unsaved changes on disk — press Ctrl+S to save"
                        aria-label="Unsaved disk changes"
                        className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                      />
                    ) : (
                      isDirty && (
                        <span
                          title="Saving changes..."
                          aria-label="Unsaved changes"
                          className="text-[11px] font-bold text-indigo-400 shrink-0 leading-none"
                        >
                          *
                        </span>
                      )
                    )}
                  </button>
                )}

                {isActive && <span ref={diagnosticsRef} className="shrink-0 flex" />}
                <button
                  type="button"
                  onClick={() => closeTab(construct.id)}
                  aria-label={`Close ${construct.name}`}
                  title={`Close ${construct.name}`}
                  className={`mr-1 p-0.5 rounded opacity-60 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer ${
                    isDark ? "hover:bg-white/10" : "hover:bg-slate-200"
                  }`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
            </div>
            {tabScrollState.right && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute right-0 top-0 bottom-0 w-4 z-10 bg-gradient-to-l ${
                  isDark ? "from-[#10131C] to-transparent" : "from-slate-50 to-transparent"
                }`}
              />
            )}
          </div>

          {(tabScrollState.left || tabScrollState.right) && (
            <>
              <button
                type="button"
                disabled={!tabScrollState.right}
                onClick={() => scrollTabsBy(1)}
                aria-label="Scroll open tabs right"
                title="Scroll tabs right (or use mouse wheel over tabs)"
                className={`p-1 rounded-md shrink-0 transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-default ${
                  isDark
                    ? "text-slate-300 hover:bg-white/[0.08] hover:text-slate-100"
                    : "text-slate-600 hover:bg-slate-200/80 hover:text-slate-900"
                }`}
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>

              <div ref={allTabsMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={allTabsMenuOpen}
                  aria-label={`List all ${openTabs.length} open tabs`}
                  title={`All open constructs (${openTabs.length})`}
                  onClick={() => setAllTabsMenuOpen((v) => !v)}
                  className={`h-6 px-1.5 rounded-md border text-[11px] font-mono inline-flex items-center gap-0.5 transition-colors cursor-pointer ${
                    allTabsMenuOpen
                      ? isDark
                        ? "bg-indigo-500/20 border-indigo-400/40 text-indigo-200"
                        : "bg-indigo-50 border-indigo-300 text-indigo-800"
                      : isDark
                        ? "bg-white/[0.04] border-white/[0.1] text-slate-300 hover:bg-white/[0.08]"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <span>{openTabs.length}</span>
                  <ChevronDown className="w-3 h-3 opacity-80" />
                </button>

                {allTabsMenuOpen && (
                  <div
                    role="menu"
                    aria-label="All open constructs"
                    className={`absolute right-0 mt-1.5 z-[90] min-w-[240px] max-w-[320px] max-h-80 overflow-y-auto rounded-xl border p-1 shadow-2xl backdrop-blur-xl cg-modal-in ${
                      isDark
                        ? "bg-[#161A26]/98 border-white/15 text-slate-100"
                        : "bg-white/98 border-slate-200 text-slate-900"
                    }`}
                  >
                    <div
                      className={`px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${
                        isDark ? "text-slate-400" : "text-slate-500"
                      }`}
                    >
                      Open Constructs ({openTabs.length})
                    </div>
                    {openTabs.map((tabConstruct) => {
                      const active = tabConstruct.id === activeConstructId;
                      return (
                        <div
                          key={tabConstruct.id}
                          className={`group flex items-center gap-1 rounded-lg transition-colors ${
                            active
                              ? isDark
                                ? "bg-indigo-500/20 text-indigo-100"
                                : "bg-indigo-50 text-indigo-900"
                              : isDark
                                ? "text-slate-200 hover:bg-white/[0.06]"
                                : "text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              selectConstruct(tabConstruct.id);
                              setAllTabsMenuOpen(false);
                            }}
                            className="flex-1 min-w-0 px-2 py-1.5 text-xs font-medium flex items-center gap-2 text-left cursor-pointer"
                          >
                            <span className="w-3.5 h-3.5 shrink-0 flex items-center justify-center">
                              {active ? (
                                <Check className="w-3.5 h-3.5 text-indigo-400" />
                              ) : tabConstruct.topology === "circular" ? (
                                <CircleDot className="w-3 h-3 opacity-60" />
                              ) : (
                                <LinearDnaIcon className="w-3 h-3 opacity-60" />
                              )}
                            </span>
                            <span className="truncate flex-1">{tabConstruct.name}</span>
                            <span
                              className={`text-[10px] font-mono shrink-0 ${
                                isDark ? "text-slate-400" : "text-slate-500"
                              }`}
                            >
                              {tabConstruct.sequence.length.toLocaleString()} bp
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              closeTab(tabConstruct.id);
                            }}
                            aria-label={`Close ${tabConstruct.name}`}
                            title={`Close ${tabConstruct.name}`}
                            className={`mr-1 p-1 rounded opacity-55 group-hover:opacity-100 transition-opacity cursor-pointer ${
                              isDark ? "hover:bg-white/10" : "hover:bg-slate-200"
                            }`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          <button
            type="button"
            onClick={() => setNewConstructOpen(true)}
            aria-label="New Construct"
            title="New Construct (paste DNA/FASTA or import)"
            className={`p-1 rounded-md shrink-0 transition-colors cursor-pointer ${
              isDark
                ? "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200"
                : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Dedicated non-scrolling native Tauri drag spacer filling remaining tab strip */}
        <div data-tauri-drag-region className="flex-1 h-full" />
      </div>
      {/* Right-Click Tab Context Menu */}
      <ContextMenu
        isOpen={Boolean(tabContextMenu)}
        x={tabContextMenu?.x ?? 0}
        y={tabContextMenu?.y ?? 0}
        items={tabMenuItems}
        isDark={isDark}
        ariaLabel="Construct tab actions"
        onClose={() => setTabContextMenu(null)}
      />
    </>
  );
};
