import { Plus, Trash2 } from "lucide-react";
import { useWorkbenchStore } from "../../store/workbench-store";
import type { LibrarySettingsState } from "./useLibrarySettings";
import { settingsStyles } from "./settingsStyles";

export function EnzymeSetSettings({ isDark, state }: { isDark: boolean; state: LibrarySettingsState }) {
  const customEnzymeSets = useWorkbenchStore((s) => s.customEnzymeSets);
  const deleteCustomEnzymeSet = useWorkbenchStore((s) => s.deleteCustomEnzymeSet);
  const {
    newSetName,
    setNewSetName,
    newSetEnzymes,
    setNewSetEnzymes,
    enzymeFormError,
    setEnzymeFormError,
    enzymeValidationPreview,
    handleAddEnzymeSet,
  } = state;
  const { mutedText, sectionHeading } = settingsStyles(isDark);

  return (
    <div>
      <h3 className={`${sectionHeading} mb-2`}>
        Custom Enzyme Sets ({customEnzymeSets.length})
      </h3>
      <form onSubmit={handleAddEnzymeSet} className="space-y-1.5 mb-3">
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newSetName}
            onChange={(e) => {
              setNewSetName(e.target.value);
              setEnzymeFormError(null);
            }}
            placeholder="Set name (e.g. Lab Stock)"
            aria-label="Custom enzyme set name"
            className={`h-8 px-2.5 rounded-lg border text-xs w-44 ${
              isDark
                ? "bg-[#0B0D12] border-white/15 text-slate-100"
                : "bg-white border-slate-300 text-slate-900"
            }`}
          />
          <input
            type="text"
            value={newSetEnzymes}
            onChange={(e) => {
              setNewSetEnzymes(e.target.value);
              setEnzymeFormError(null);
            }}
            placeholder="EcoRI, BamHI, NdeI, BsaI"
            aria-label="Enzyme names"
            className={`h-8 px-2.5 rounded-lg border text-xs font-mono flex-1 min-w-[180px] ${
              isDark
                ? "bg-[#0B0D12] border-white/15 text-slate-100"
                : "bg-white border-slate-300 text-slate-900"
            }`}
          />
          <button
            type="submit"
            className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </button>
        </div>
        {newSetEnzymes.trim() && (
          <div className={`text-[11px] ${mutedText}`}>
            REBASE matched: <strong>{enzymeValidationPreview.resolved.length}</strong>
            {enzymeValidationPreview.unresolved.length > 0 && (
              <span className={isDark ? "text-amber-300 ml-2" : "text-amber-800 ml-2"}>
                Unrecognized: {enzymeValidationPreview.unresolved.join(", ")}
              </span>
            )}
          </div>
        )}
        {enzymeFormError && (
          <div className={`text-[11px] font-medium ${isDark ? "text-rose-300" : "text-rose-700"}`}>
            {enzymeFormError}
          </div>
        )}
      </form>

      {customEnzymeSets.length === 0 ? (
        <div className={`text-xs py-3 ${mutedText}`}>
          No custom enzyme sets yet. Add one above or migrate from SnapGene / ApE.
        </div>
      ) : (
        <div className="space-y-1.5">
          {customEnzymeSets.map((s) => (
            <div
              key={s.id}
              className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                isDark
                  ? "bg-[#1A1E2B]/60 border-white/[0.07]"
                  : "bg-slate-50 border-slate-200"
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold">{s.name}</div>
                <div className={`text-[11px] font-mono truncate ${mutedText}`}>
                  {s.enzymes.join(", ")}
                </div>
              </div>
              <button
                type="button"
                aria-label={`Delete enzyme set ${s.name}`}
                onClick={() => deleteCustomEnzymeSet(s.id)}
                className={`p-1.5 rounded cursor-pointer ${
                  isDark
                    ? "text-slate-400 hover:text-rose-300"
                    : "text-slate-500 hover:text-rose-700"
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
