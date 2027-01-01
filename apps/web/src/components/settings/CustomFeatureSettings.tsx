import { Plus, Trash2 } from "lucide-react";
import { type FeatureType, cleanPastedDna } from "@pstash/bio-core";
import { getFeatureSwatchStyle } from "../../canvas";
import { useWorkbenchStore } from "../../store/workbench-store";
import type { LibrarySettingsState } from "./useLibrarySettings";
import { settingsStyles } from "./settingsStyles";

export function CustomFeatureSettings({ isDark, state }: { isDark: boolean; state: LibrarySettingsState }) {
  const customFeatures = useWorkbenchStore((s) => s.customFeatures);
  const deleteCustomFeature = useWorkbenchStore((s) => s.deleteCustomFeature);
  const {
    newFeatName,
    setNewFeatName,
    newFeatType,
    setNewFeatType,
    newFeatSeq,
    setNewFeatSeq,
    featureFormError,
    setFeatureFormError,
    handleAddCustomFeature,
  } = state;
  const { mutedText, sectionHeading } = settingsStyles(isDark);

  return (
    <div>
      <h3 className={`${sectionHeading} mb-2`}>
        Custom Common Features for Auto-Annotation ({customFeatures.length})
      </h3>
      <form onSubmit={handleAddCustomFeature} className="space-y-2 mb-3">
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newFeatName}
            onChange={(e) => {
              setNewFeatName(e.target.value);
              setFeatureFormError(null);
            }}
            placeholder="Feature name (e.g. mCherry)"
            aria-label="Custom feature name"
            className={`h-8 px-2.5 rounded-lg border text-xs flex-1 min-w-[160px] ${
              isDark
                ? "bg-[#0B0D12] border-white/15 text-slate-100"
                : "bg-white border-slate-300 text-slate-900"
            }`}
          />
          <select
            value={newFeatType}
            aria-label="Custom feature type"
            onChange={(e) => setNewFeatType(e.target.value as FeatureType)}
            className={`h-8 px-2 rounded-lg border text-xs ${
              isDark
                ? "bg-[#0B0D12] border-white/15 text-slate-100"
                : "bg-white border-slate-300 text-slate-900"
            }`}
          >
            <option value="misc_feature">misc_feature</option>
            <option value="CDS">CDS</option>
            <option value="promoter">promoter</option>
            <option value="tag">tag</option>
            <option value="reporter">reporter</option>
            <option value="resistance">resistance</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newFeatSeq}
            onChange={(e) => {
              const val = e.target.value;
              setNewFeatSeq(val);
              setFeatureFormError(null);
              const res = cleanPastedDna(val, true);
              if (res.hadFastaHeader && res.extractedName && !newFeatName.trim()) {
                setNewFeatName(res.extractedName);
              }
            }}
            placeholder="DNA motif sequence (FASTA / GenBank paste auto-cleaned, ≥6 bp)"
            aria-label="Custom feature DNA sequence"
            className={`h-8 px-2.5 rounded-lg border text-xs font-mono flex-1 min-w-[200px] ${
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
        {featureFormError && (
          <div className={`text-[11px] font-medium ${isDark ? "text-rose-300" : "text-rose-700"}`}>
            {featureFormError}
          </div>
        )}
      </form>

      {customFeatures.length === 0 ? (
        <div className={`text-xs py-3 ${mutedText}`}>
          No custom features yet. Migrating SnapGene{" "}
          <code className="font-mono">.ftrs</code> or ApE{" "}
          <code className="font-mono">Default_Features.txt</code> populates this automatically.
        </div>
      ) : (
        <div className="space-y-1.5 max-h-48 overflow-y-auto">
          {customFeatures.map((f) => (
            <div
              key={f.id}
              className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${
                isDark
                  ? "bg-[#1A1E2B]/60 border-white/[0.07]"
                  : "bg-slate-50 border-slate-200"
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={getFeatureSwatchStyle(
                      f.color,
                      isDark ? "dark" : "light",
                    )}
                  />
                  <span>{f.name}</span>
                  <span className={`text-[11px] font-mono ${mutedText}`}>
                    {f.type} · {f.sequence.length} bp
                  </span>
                </div>
              </div>
              <button
                type="button"
                aria-label={`Delete custom feature ${f.name}`}
                onClick={() => deleteCustomFeature(f.id)}
                className={`p-1 rounded cursor-pointer ${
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
