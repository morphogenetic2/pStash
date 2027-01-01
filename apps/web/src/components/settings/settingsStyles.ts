
export function settingsStyles(isDark: boolean) {
  const mutedText = isDark ? "text-slate-400" : "text-slate-600";
  const sectionHeading = isDark
    ? "text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-400"
    : "text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-500";
  return { mutedText, sectionHeading };
}
