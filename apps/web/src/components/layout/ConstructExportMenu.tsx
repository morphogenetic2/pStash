import React from "react";
import {
  Camera,
  ChevronDown,
  Copy,
  Download,
  Link2,
  Send,
  Share2,
} from "lucide-react";
import { type Construct } from "@pstash/bio-core";
import {
  type MapMode,
  useWorkbenchStore,
} from "../../store/workbench-store";
import { dispatchStudioHandoff } from "../../lib/osi-handoff";
import {
  EXPORT_ITEMS,
  copyConstructDeepLink,
  copyConstructEmbedLink,
} from "./title-bar-shared";
import { useTitleBarMenu } from "./useTitleBarMenu";

interface ExportMenuProps {
  activeConstruct: Construct;
  displayedMapMode: MapMode;
  isDark: boolean;
}

export function ConstructExportMenu({ activeConstruct, displayedMapMode, isDark }: ExportMenuProps) {
  const exportConstruct = useWorkbenchStore((s) => s.exportConstruct);
  const openSaveToFolderModal = useWorkbenchStore((s) => s.openSaveToFolderModal);
  const [exportMenuOpen, setExportMenuOpen, exportMenuRef] = useTitleBarMenu();
  const handleStudioHandoff = async (targetApp: "figsmith" | "sigcurve") => {
    setExportMenuOpen(false);
    const { activeEnzymes, addToast } = useWorkbenchStore.getState();
    const label = targetApp === "figsmith" ? "FigSmith" : "SigCurve";
    try {
      const res = await dispatchStudioHandoff(
        targetApp,
        activeConstruct,
        targetApp === "figsmith"
          ? { mapMode: displayedMapMode, enzymes: activeEnzymes }
          : undefined,
      );
      if (res.status === "sent") {
        addToast({
          kind: "success",
          title: `Sent ${activeConstruct.name} to ${label}`,
          description: res.filename,
        });
      } else if (res.status === "saved") {
        addToast({
          kind: "success",
          title: `Saved ${label} handoff (${res.filename})`,
          description: res.path ?? res.note,
        });
      } else if (res.status === "error") {
        addToast({
          kind: "error",
          title: `Handoff to ${label} failed`,
          description: res.error,
        });
      }
    } catch (err) {
      addToast({
        kind: "error",
        title: `Handoff to ${label} failed`,
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return (
    <div ref={exportMenuRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setExportMenuOpen((v) => !v);
        }}
        aria-haspopup="menu"
        aria-expanded={exportMenuOpen}
        aria-label="Export active construct"
        title={`Export ${activeConstruct.name}`}
        className={`h-7 px-2 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
          isDark
            ? "bg-[#0B0D12] border-white/[0.09] text-slate-200 hover:border-white/20 hover:bg-white/[0.06]"
            : "bg-white border-slate-300 text-slate-700 hover:bg-slate-100"
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden lg:inline">Export</span>
        <ChevronDown className="w-3 h-3 opacity-70" />
      </button>
      {exportMenuOpen && (
        <div
          role="menu"
          aria-label="Export formats"
          className={`absolute right-0 top-full mt-1.5 z-50 w-64 rounded-xl border p-1 shadow-2xl backdrop-blur-xl cg-modal-in ${
            isDark
              ? "bg-[#161A26]/98 border-white/15 text-slate-100"
              : "bg-white border-slate-200 text-slate-900"
          }`}
        >
          <div
            className={`px-2.5 py-1 text-[11px] font-semibold truncate ${
              isDark ? "text-slate-400" : "text-slate-600"
            }`}
          >
            Export {activeConstruct.name}
          </div>
          {EXPORT_ITEMS.map((item) => (
            <button
              key={item.format}
              type="button"
              role="menuitem"
              onClick={() => {
                setExportMenuOpen(false);
                exportConstruct(activeConstruct, item.format);
              }}
              className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 cursor-pointer ${
                isDark
                  ? "text-slate-200 hover:bg-indigo-500/20 hover:text-white"
                  : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
              }`}
            >
              <span>{item.label}</span>
              <span
                className={`font-mono text-[11px] ${
                  isDark ? "text-slate-400" : "text-slate-500"
                }`}
              >
                {item.ext}
              </span>
            </button>
          ))}
          {activeConstruct.topology === "circular" && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setExportMenuOpen(false);
                window.dispatchEvent(new CustomEvent("pstash:export-png"));
              }}
              className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 cursor-pointer ${
                isDark
                  ? "text-slate-200 hover:bg-indigo-500/20 hover:text-white"
                  : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5" />
                Retina Map Snapshot
              </span>
              <span
                className={`font-mono text-[11px] ${
                  isDark ? "text-slate-400" : "text-slate-500"
                }`}
              >
                .png
              </span>
            </button>
          )}
          <div
            className={`my-1 border-t ${
              isDark ? "border-white/[0.08]" : "border-slate-200"
            }`}
          />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setExportMenuOpen(false);
              copyConstructDeepLink(activeConstruct);
            }}
            className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 cursor-pointer ${
              isDark
                ? "text-slate-200 hover:bg-indigo-500/20 hover:text-white"
                : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-cyan-400" />
              <span>Copy pstash:// Deep Link</span>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setExportMenuOpen(false);
              copyConstructEmbedLink(activeConstruct);
            }}
            className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 cursor-pointer ${
              isDark
                ? "text-slate-200 hover:bg-indigo-500/20 hover:text-white"
                : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Share2 className="w-3.5 h-3.5 text-indigo-400" />
              <span>Copy Read-Only #embed Link</span>
            </span>
          </button>
          <div
            className={`my-1 border-t ${
              isDark ? "border-white/[0.08]" : "border-slate-200"
            }`}
          />
          <div
            className={`px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider ${
              isDark ? "text-slate-400" : "text-slate-500"
            }`}
          >
            Open Science Infra Handoff
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => void handleStudioHandoff("figsmith")}
            className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 cursor-pointer ${
              isDark
                ? "text-slate-200 hover:bg-violet-500/20 hover:text-white"
                : "text-slate-700 hover:bg-violet-50 hover:text-violet-800"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Send className="w-3.5 h-3.5 text-violet-400 shrink-0" />
              <span>Send to FigSmith (Vector SVG)</span>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => void handleStudioHandoff("sigcurve")}
            className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 cursor-pointer ${
              isDark
                ? "text-slate-200 hover:bg-violet-500/20 hover:text-white"
                : "text-slate-700 hover:bg-violet-50 hover:text-violet-800"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Send className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Send to SigCurve (Structured Table)</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
