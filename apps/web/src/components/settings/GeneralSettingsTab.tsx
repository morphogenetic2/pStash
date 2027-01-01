import { RotateCcw } from "lucide-react";
import { useWorkbenchStore } from "../../store/workbench-store";
import { settingsStyles } from "./settingsStyles";
import { AppearanceSettings } from "./AppearanceSettings";
import { SequenceDisplaySettings } from "./SequenceDisplaySettings";
import { TypographySettings } from "./TypographySettings";
import { ExportSettings } from "./ExportSettings";
import { UpdateSettings } from "./UpdateSettings";

interface GeneralSettingsProps {
  isDark: boolean;
  onReset: () => void;
}

export function GeneralSettingsTab({ isDark, onReset }: GeneralSettingsProps) {
  const setOpen = useWorkbenchStore((s) => s.setSettingsOpen);
  const setMigrationWizardOpen = useWorkbenchStore((s) => s.setMigrationWizardOpen);
  const { mutedText } = settingsStyles(isDark);

  return (
    <>
      <AppearanceSettings isDark={isDark} />
      <SequenceDisplaySettings isDark={isDark} />
      <TypographySettings isDark={isDark} />
      <ExportSettings isDark={isDark} />
      <UpdateSettings isDark={isDark} />
      <div
        className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-4 ${
          isDark
            ? "bg-[#1A1E2B]/60 border-white/[0.08]"
            : "bg-slate-50 border-slate-200"
        }`}
      >
        <div>
          <div className="text-xs font-semibold">
            Switching from SnapGene, Benchling, ApE, or Geneious?
          </div>
          <p className={`text-[11px] mt-0.5 ${mutedText}`}>
            Import your plasmids, custom common features, enzyme sets, oligos, and lab notes in 1 click.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setMigrationWizardOpen(true);
          }}
          className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium shrink-0 cursor-pointer"
        >
          Open Migration Wizard
        </button>
      </div>

      <div
        className={`pt-3 border-t flex flex-wrap items-center justify-between gap-3 ${
          isDark ? "border-white/[0.07]" : "border-slate-200"
        }`}
      >
        <div>
          <div className="text-xs font-medium">Reset Starter Vault</div>
          <div className={`text-[11px] ${mutedText}`}>
            Restores pET28a-eGFP, pUC19, pX330-Cas9, starter oligos, and lab notes (requires confirmation).
          </div>
        </div>
        <button
          type="button"
          onClick={onReset}
          className={`h-8 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
            isDark
              ? "border-rose-500/35 text-rose-300 hover:bg-rose-500/15"
              : "border-rose-300 text-rose-700 hover:bg-rose-50"
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Vault…
        </button>
      </div>
    </>
  );
}
