import React from "react";
import type {
  GibsonJunctionOverlapMode,
  JunctionPreview,
} from "@pstash/bio-core";
import { buildGibsonSchematicLayout } from "../../lib/gibson-ui";
import { formatBp, getWizardTheme } from "./shared";

type WizardTheme = ReturnType<typeof getWizardTheme>;

/** Crisp SVG zigzag break cap showing circular continuation on outer ends of a split vector. */
const ZigzagBreakCap: React.FC<{ side: "left" | "right"; color: string }> = ({
  side,
  color,
}) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 14 14"
    aria-hidden="true"
    className={`shrink-0 block ${side === "left" ? "-mr-px" : "-ml-px"}`}
  >
    {side === "left" ? (
      <>
        <polygon
          points="14,0 5,0 9,3.5 4,7 9,10.5 5,14 14,14"
          fill={color}
        />
        <path
          d="M 2.5,0.6 L 6.1,3.5 L 1.4,7 L 6.1,10.5 L 2.5,13.4"
          fill="none"
          stroke={color}
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.48"
        />
      </>
    ) : (
      <>
        <polygon
          points="0,0 9,0 5,3.5 10,7 5,10.5 9,14 0,14"
          fill={color}
        />
        <path
          d="M 11.5,0.6 L 7.9,3.5 L 12.6,7 L 7.9,10.5 L 11.5,13.4"
          fill="none"
          stroke={color}
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.48"
        />
      </>
    )}
  </svg>
);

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

  const { slots, junctionOrder } = buildGibsonSchematicLayout(
    fragments,
    outputTopology,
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
            Click any primer below a junction to cycle between{" "}
            <strong className={t.textPrimary}>Flush</strong> (no tail),{" "}
            <strong className={t.textPrimary}>50%</strong>, and{" "}
            <strong className={t.textPrimary}>100% Overlap</strong>.
          </p>
        </div>
        <span
          className={`text-[11px] font-mono px-2 py-0.5 rounded-md border ${t.border} ${t.textMuted}`}
        >
          {outputTopology === "circular"
            ? "Circular · continuous backbone"
            : "Linear · open ends"}
        </span>
      </div>

      {/* Stepped Colored Construct Bar (circular: broken-end vector arms flanking centered inserts; linear: sequential clean ends) */}
      <div
        className={`rounded-lg border ${t.surfaceSubtle} px-3 py-3 overflow-x-auto`}
      >
        <div className="min-w-[460px]">
          <div className="flex items-center gap-0.5">
            {slots.map((slot) => {
              const { fragment: frag, isLower, brokenLeft, brokenRight, arm } = slot;
              const isSplitArm = arm !== "full";
              const barRounding = brokenLeft
                ? "rounded-r-sm rounded-l-none"
                : brokenRight
                  ? "rounded-l-sm rounded-r-none"
                  : "rounded-sm";

              return (
                <div
                  key={slot.key}
                  style={{ flex: `${slot.weight} 1 0%` }}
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
                        title={
                          isSplitArm
                            ? `${frag.label} (circular backbone — continues across broken ends)`
                            : frag.label
                        }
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

                  {/* Stepped thick DNA bar (alternating vertical offset + SVG zigzag break caps for circular outer ends) */}
                  <div className="h-7 flex items-center relative">
                    <div
                      className={`w-full h-3.5 flex items-center transition-all ${
                        isLower ? "translate-y-1.5" : "-translate-y-1.5"
                      }`}
                    >
                      {brokenLeft && (
                        <ZigzagBreakCap side="left" color={frag.color} />
                      )}
                      <div
                        className={`flex-1 min-w-0 h-3.5 ${barRounding} flex items-center justify-center`}
                        style={{
                          backgroundColor: frag.color,
                          ...(brokenLeft || brokenRight
                            ? {}
                            : { boxShadow: `0 0 0 1px ${frag.color}88` }),
                        }}
                      >
                        <span className="text-[10px] font-mono font-bold text-white drop-shadow-xs truncate px-1.5">
                          {arm === "left-arm"
                            ? `… ${formatBp(frag.lengthBp)} ${frag.reverseComplement ? "◀" : "▶"}`
                            : arm === "right-arm"
                              ? `${formatBp(frag.lengthBp)} ${frag.reverseComplement ? "◀" : "▶"} …`
                              : `${formatBp(frag.lengthBp)} ${frag.reverseComplement ? "◀" : "▶"}`}
                        </span>
                      </div>
                      {brokenRight && (
                        <ZigzagBreakCap side="right" color={frag.color} />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Interactive Per-Junction Primer Cards (ordered left-to-right to match the schematic) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {junctionOrder.map((j) => {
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
                    mode === "left"
                      ? `${rightFrag.label} Forward primer is Flush (no tail). Click to switch to 50% Overlap.`
                      : mode === "split"
                        ? `${rightFrag.label} Forward primer carries 50% Overlap. Click to switch to 100% Overlap.`
                        : `${rightFrag.label} Forward primer carries 100% Overlap into ${leftFrag.label}. Click to switch to Flush.`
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
                    mode === "right"
                      ? `${leftFrag.label} Reverse primer is Flush (no tail). Click to switch to 50% Overlap.`
                      : mode === "split"
                        ? `${leftFrag.label} Reverse primer carries 50% Overlap. Click to switch to 100% Overlap.`
                        : `${leftFrag.label} Reverse primer carries 100% Overlap into ${rightFrag.label}. Click to switch to Flush.`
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
