import { ChevronDown, Columns2 } from "lucide-react";
import { STUDIO_MENU_ITEMS } from "./title-bar-shared";
import { useTitleBarMenu } from "./useTitleBarMenu";

export function StudiosMenu({ isDark }: { isDark: boolean }) {
  const [studiosMenuOpen, setStudiosMenuOpen, studiosMenuRef] = useTitleBarMenu();

  return (
    <div ref={studiosMenuRef} className="relative">
      <button
        type="button"
        onClick={() => setStudiosMenuOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={studiosMenuOpen}
        aria-label="Open Scientific Studios"
        title="Public DBs, BLAST, MSA/Tree, Synthesis QC, Cas13/Prime/ICE, 3D AlphaFold, Assays & Campaigns"
        className={`cg-press h-7 px-2 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
          studiosMenuOpen
            ? "bg-indigo-600 border-indigo-400/40 text-white"
            : isDark
              ? "bg-[#0B0D12] border-white/[0.09] text-sky-300 hover:border-sky-400/40 hover:bg-sky-500/10"
              : "bg-white border-slate-300 text-sky-700 hover:bg-sky-50"
        }`}
      >
        <Columns2 className="w-3.5 h-3.5" />
        <span className="hidden xl:inline">Studios</span>
        <ChevronDown className="w-3 h-3 opacity-70" />
      </button>

      {studiosMenuOpen && (
        <div
          role="menu"
          aria-label="pStash Scientific Studios"
          className={`absolute right-0 top-full mt-1.5 z-50 w-72 rounded-xl border p-1.5 shadow-2xl backdrop-blur-xl cg-modal-in space-y-0.5 ${
            isDark
              ? "bg-[#161A26]/98 border-white/15 text-slate-100"
              : "bg-white border-slate-200 text-slate-900"
          }`}
        >
          {STUDIO_MENU_ITEMS.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setStudiosMenuOpen(false);
                item.onClick();
              }}
              className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                isDark
                  ? "text-slate-200 hover:bg-indigo-500/20 hover:text-white"
                  : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
