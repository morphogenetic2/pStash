import {
  BookOpen,
  Check,
  HelpCircle,
  Keyboard,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useWorkbenchStore } from "../../store/workbench-store";
import { formatShortcut } from "../common";
import { useTitleBarMenu } from "./useTitleBarMenu";

export function HelpMenu({ isDark, offline }: { isDark: boolean; offline: boolean }) {
  const setQuickStartOpen = useWorkbenchStore((s) => s.setQuickStartOpen);
  const setShortcutsOpen = useWorkbenchStore((s) => s.setShortcutsOpen);
  const setScientificValidationOpen = useWorkbenchStore(
    (s) => s.setScientificValidationOpen,
  );
  const openGuide = useWorkbenchStore((s) => s.openGuide);
  const updateChecking = useWorkbenchStore((s) => s.updateChecking);
  const checkForUpdates = useWorkbenchStore((s) => s.checkForUpdates);
  const [helpMenuOpen, setHelpMenuOpen, helpMenuRef] = useTitleBarMenu();

  return (
    <div ref={helpMenuRef} className="relative">
      <button
        type="button"
        onClick={() => setHelpMenuOpen((v) => !v)}
        aria-label="Help, Quick-Start Tour & Keyboard Shortcuts"
        aria-haspopup="menu"
        aria-expanded={helpMenuOpen}
        title={`Help & Shortcuts (? / ${formatShortcut("/", { mod: true })})`}
        className={`p-1.5 rounded-md transition-colors cursor-pointer ${
          helpMenuOpen
            ? isDark
              ? "bg-white/[0.1] text-cyan-300"
              : "bg-slate-200 text-indigo-700"
            : isDark
              ? "text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
              : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
        }`}
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>

      {helpMenuOpen && (
        <div
          role="menu"
          aria-label="Help menu"
          className={`absolute right-0 top-full mt-1.5 z-50 w-56 rounded-xl border p-1 shadow-2xl backdrop-blur-xl cg-modal-in ${
            isDark
              ? "bg-[#161A26]/98 border-white/15 text-slate-100"
              : "bg-white border-slate-200 text-slate-900"
          }`}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setHelpMenuOpen(false);
              openGuide();
            }}
            className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 cursor-pointer ${
              isDark
                ? "text-slate-200 hover:bg-indigo-500/20"
                : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
            }`}
          >
            <span className="flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 text-violet-400" />
              <span>User Guide Book</span>
            </span>
            <span
              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                isDark
                  ? "bg-violet-500/20 text-violet-300"
                  : "bg-violet-100 text-violet-700"
              }`}
            >
              8 ch
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setHelpMenuOpen(false);
              setQuickStartOpen(true);
            }}
            className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-2 cursor-pointer ${
              isDark
                ? "text-slate-200 hover:bg-indigo-500/20"
                : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-500" />
            <span>Quick-Start Tour (4 steps)</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setHelpMenuOpen(false);
              setShortcutsOpen(true);
            }}
            className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 cursor-pointer ${
              isDark
                ? "text-slate-200 hover:bg-indigo-500/20"
                : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
            }`}
          >
            <span className="flex items-center gap-2">
              <Keyboard className="w-3.5 h-3.5 text-indigo-400" />
              <span>Keyboard Shortcuts</span>
            </span>
            <kbd
              className={`font-mono text-[11px] ${
                isDark ? "text-slate-400" : "text-slate-500"
              }`}
            >
              ?
            </kbd>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setHelpMenuOpen(false);
              setScientificValidationOpen(true);
            }}
            className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-2 cursor-pointer ${
              isDark
                ? "text-slate-200 hover:bg-indigo-500/20"
                : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Scientific Validation &amp; Self-Test…</span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={offline || updateChecking}
            onClick={() => {
              setHelpMenuOpen(false);
              void checkForUpdates({ force: true, silent: false });
            }}
            className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-2 cursor-pointer disabled:opacity-60 ${
              isDark
                ? "text-slate-200 hover:bg-indigo-500/20"
                : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
            }`}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-emerald-400 ${
                updateChecking ? "animate-spin" : ""
              }`}
            />
            <span>{updateChecking ? "Checking for Updates…" : "Check for Updates…"}</span>
          </button>
        </div>
      )}
    </div>
  );
}
