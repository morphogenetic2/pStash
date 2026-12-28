import React from "react";
import type {
  GibsonJunctionOverlapMode,
  JunctionPreview,
} from "@pstash/bio-core";
import { formatBp, getWizardTheme } from "./shared";

type WizardTheme = ReturnType<typeof getWizardTheme>;

export interface DiagramFragmentInfo {
  uid: string;
  index: number;
  label: string;
  lengthBp: number;
  color: string;
  isVector: boolean;
  reverseComplement: boolean;
}

export interface GibsonAssemblyDiagramProps {
  fragments: readonly DiagramFragmentInfo[];
  junctions: readonly JunctionPreview[];
  junctionModes: readonly GibsonJunctionOverlapMode[];
  outputTopology: "circular" | "linear";
  theme: WizardTheme;
  onTogglePrimer: (junctionIndex: number, side: "left" | "right") => void;
}

/**
 * Visual schematic of the ordered Gibson assembly fragments with distinct colored
 * stepped blocks and interactive per-junction primer toggles (Flush vs Overlapping).
 */
export const GibsonAssemblyDiagram: React.FC<GibsonAssemblyDiagramProps> = ({
  fragments,
  junctions,
  junctionModes,
  outputTopology,
  theme: t,
  onTogglePrimer,
}) => {
  if (fragments.length < 2) return null;

  const totalBp = Math.max(
    1,
    fragments.reduce((sum, f) => sum + Math.max(1, f.lengthBp), 0),
  );
  const junctionCount =
    outputTopology === "circular" ? fragments.length : fragments.length - 1;

  // Give each fragment a readable proportional flex weight (clamped so tiny inserts stay visible)
  const weights = fragments.map((f) =>
    Math.max(12, Math.round((Math.max(1, f.lengthBp) / totalBp) * 100)),
  );

  return (
    <div className={`rounded-xl border ${t.surface} p-4 space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3
            className={`text-xs font-semibold uppercase tracking-wider ${t.textSecondary}`}
          >
            Construct Schematic &amp; Primer Tails
          </h3>
          <p className={`text-[11px] ${t.textMuted}`}>
            Click any primer below a junction to toggle between{" "}
            <strong className={t.textPrimary}>Overlapping</strong> (carries homology tail) and{" "}
            <strong className={t.textPrimary}>Flush</strong> (anneals only to its fragment — shorter primer).
          </p>
        </div>
        <span
          className={`text-[11px] font-mono px-2 py-0.5 rounded-md border ${t.border} ${t.textMuted}`}
        >
          {outputTopology === "circular" ? "Circular · wraps end → start" : "Linear"}
        </span>
      </div>

      {/* Stepped Colored Construct Bar (-----_____-----_____) */}
      <div
        className={`rounded-lg border ${t.surfaceSubtle} px-3 py-3 overflow-x-auto`}
      >
        <div className="min-w-[460px]">
          <div className="flex items-center gap-0.5">
            {fragments.map((frag, idx) => {
              const isLower = idx % 2 === 1;
              return (
                <div
                  key={frag.uid}
                  style={{ flex: `${weights[idx]} 1 0%` }}
                  className="min-w-[84px] flex flex-col"
                >
                  {/* Top label */}
                  <div className="flex items-center justify-between gap-1 px-1 mb-1">
                    <span className="inline-flex items-center gap-1 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: frag.color }}
                      />
                      <span
                        className={`text-[11px] font-semibold truncate ${t.textPrimary}`}
                        title={frag.label}
                      >
                        {frag.label}
                      </span>
                    </span>
                    {frag.isVector && (
                      <span
                        className={`text-[9.5px] font-bold uppercase px-1 py-0.2 rounded shrink-0 ${
                          t.isDark
                            ? "bg-indigo-500/25 text-indigo-200"
                            : "bg-indigo-100 text-indigo-800"
                        }`}
                      >
                        Vec
                      </span>
                    )}
                  </div>

                  {/* Stepped thick DNA bar (alternating vertical offset for visual clarity) */}
                  <div className="h-7 flex items-center relative">
                    <div
                      className={`w-full h-3.5 rounded-sm transition-all relative flex items-center justify-center ${
                        isLower ? "translate-y-1.5" : "-translate-y-1.5"
                      }`}
                      style={{
                        backgroundColor: frag.color,
                        boxShadow: `0 0 0 1px ${frag.color}88`,
                      }}
                    >
                      <span className="text-[10px] font-mono font-bold text-white drop-shadow-xs truncate px-1.5">
                        {formatBp(frag.lengthBp)} {frag.reverseComplement ? "◀" : "▶"}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Interactive Per-Junction Primer Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {Array.from({ length: junctionCount }, (_, j) => {
          const leftFrag = fragments[j];
          const rightFrag = fragments[(j + 1) % fragments.length];
          const mode: GibsonJunctionOverlapMode = junctionModes[j] ?? "split";
          const leftOverlaps = mode === "split" || mode === "left";
          const rightOverlaps = mode === "split" || mode === "right";
          const preview = junctions[j];

          return (
            <div
              key={`${leftFrag.uid}-${rightFrag.uid}-${j}`}
              className={`rounded-lg border ${t.surfaceElevated} p-2.5 space-y-2`}
            >
              {/* Junction Header */}
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 min-w-0 font-medium">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: leftFrag.color }}
                  />
                  <span className={`truncate ${t.textPrimary}`}>{leftFrag.label}</span>
                  <span className={t.textMuted}>→</span>
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: rightFrag.color }}
                  />
                  <span className={`truncate ${t.textPrimary}`}>{rightFrag.label}</span>
                </div>
                {preview && (
                  <span
                    className={`font-mono text-[10.5px] shrink-0 ${t.textMuted}`}
                  >
                    {preview.junctionSequence.length} bp ·{" "}
                    {preview.metricValue !== undefined
                      ? `${preview.metricValue.toFixed(1)}°C`
                      : ""}
                  </span>
                )}
              </div>

              {/* Mini Junction Bar + Clickable Primers */}
              <div className="space-y-1.5">
                {/* Right Fragment Forward Primer (top strand, 5' -> 3', points right) */}
                <button
                  type="button"
                  onClick={() => onTogglePrimer(j, "right")}
                  title={
                    rightOverlaps
                      ? `${rightFrag.label} Forward primer carries a homology tail into ${leftFrag.label}. Click to make it flush.`
                      : `${rightFrag.label} Forward primer is flush (no overhang tail). Click to add overlap tail.`
                  }
                  className={`w-full group rounded-md border px-2 py-1.5 transition-colors cursor-pointer text-left ${
                    rightOverlaps
                      ? t.isDark
                        ? "border-white/15 bg-white/[0.04] hover:bg-white/[0.08]"
                        : "border-slate-300 bg-slate-50 hover:bg-slate-100"
                      : t.isDark
                        ? "border-white/[0.07] bg-transparent hover:bg-white/[0.05]"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between text-[10.5px] mb-1">
                    <span className={`font-medium ${t.textSecondary}`}>
                      {rightFrag.label} Fwd (5'→3')
                    </span>
                    <span
                      className={`font-mono px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                        rightOverlaps
                          ? t.isDark
                            ? "bg-indigo-500/25 text-indigo-200"
                            : "bg-indigo-100 text-indigo-800"
                          : t.isDark
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {rightOverlaps
                        ? mode === "right"
                          ? "100% Overlap"
                          : "50% Overlap"
                        : "Flush (No Tail)"}
                    </span>
                  </div>
                  {/* Graphical Primer Representation */}
                  <div className="relative h-3 flex items-center">
                    {/* Center junction divider */}
                    <div
                      className={`absolute left-1/2 top-0 bottom-0 w-px ${
                        t.isDark ? "bg-white/25" : "bg-slate-400/70"
                      }`}
                    />
                    <div className="w-1/2 flex justify-end pr-0.5">
                      {rightOverlaps && (
                        <div
                          className="h-1.5 rounded-l-full opacity-90 transition-all"
                          style={{
                            width: mode === "right" ? "75%" : "45%",
                            backgroundColor: leftFrag.color,
                          }}
                        />
                      )}
                    </div>
                    <div className="w-1/2 flex items-center pl-0.5">
                      <div
                        className="h-2 rounded-r-sm transition-all"
                        style={{
                          width: "75%",
                          backgroundColor: rightFrag.color,
                        }}
                      />
                      <span
                        className="text-[10px] leading-none -ml-0.5"
                        style={{ color: rightFrag.color }}
                      >
                        ▶
                      </span>
                    </div>
                  </div>
                </button>

                {/* Junction DNA Reference Strip */}
                <div className="flex h-2 rounded-full overflow-hidden">
                  <div
                    className="w-1/2"
                    style={{ backgroundColor: leftFrag.color }}
                  />
                  <div
                    className="w-1/2"
                    style={{ backgroundColor: rightFrag.color }}
                  />
                </div>

                {/* Left Fragment Reverse Primer (bottom strand, 3' <- 5', points left) */}
                <button
                  type="button"
                  onClick={() => onTogglePrimer(j, "left")}
                  title={
                    leftOverlaps
                      ? `${leftFrag.label} Reverse primer carries a homology tail into ${rightFrag.label}. Click to make it flush.`
                      : `${leftFrag.label} Reverse primer is flush (no overhang tail). Click to add overlap tail.`
                  }
                  className={`w-full group rounded-md border px-2 py-1.5 transition-colors cursor-pointer text-left ${
                    leftOverlaps
                      ? t.isDark
                        ? "border-white/15 bg-white/[0.04] hover:bg-white/[0.08]"
                        : "border-slate-300 bg-slate-50 hover:bg-slate-100"
                      : t.isDark
                        ? "border-white/[0.07] bg-transparent hover:bg-white/[0.05]"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  {/* Graphical Primer Representation */}
                  <div className="relative h-3 flex items-center mb-1">
                    <div
                      className={`absolute left-1/2 top-0 bottom-0 w-px ${
                        t.isDark ? "bg-white/25" : "bg-slate-400/70"
                      }`}
                    />
                    <div className="w-1/2 flex items-center justify-end pr-0.5">
                      <span
                        className="text-[10px] leading-none -mr-0.5"
                        style={{ color: leftFrag.color }}
                      >
                        ◀
                      </span>
                      <div
                        className="h-2 rounded-l-sm transition-all"
                        style={{
                          width: "75%",
                          backgroundColor: leftFrag.color,
                        }}
                      />
                    </div>
                    <div className="w-1/2 flex justify-start pl-0.5">
                      {leftOverlaps && (
                        <div
                          className="h-1.5 rounded-r-full opacity-90 transition-all"
                          style={{
                            width: mode === "left" ? "75%" : "45%",
                            backgroundColor: rightFrag.color,
                          }}
                        />
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className={`font-medium ${t.textSecondary}`}>
                      {leftFrag.label} Rev (5'→3')
                    </span>
                    <span
                      className={`font-mono px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                        leftOverlaps
                          ? t.isDark
                            ? "bg-indigo-500/25 text-indigo-200"
                            : "bg-indigo-100 text-indigo-800"
                          : t.isDark
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {leftOverlaps
                        ? mode === "left"
                          ? "100% Overlap"
                          : "50% Overlap"
                        : "Flush (No Tail)"}
                    </span>
                  </div>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
