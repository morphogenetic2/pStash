import React, { useEffect, useRef, useState } from "react";
import { Dna } from "lucide-react";
import type {
  GibsonJunctionOverlapMode,
  JunctionPreview,
  Primer,
} from "@pstash/bio-core";
import {
  buildConstructBaseSegment,
  buildGibsonSchematicLayout,
  buildJunctionBaseAlignment,
  computeStripBaseBudgets,
} from "../../lib/gibson-ui";
import { formatBp, getWizardTheme } from "./shared";

type WizardTheme = ReturnType<typeof getWizardTheme>;

/** Crisp SVG zigzag break cap showing circular continuation on outer ends of a split vector. */
const ZigzagBreakCap: React.FC<{
  side: "left" | "right";
  color: string;
  height?: number;
}> = ({ side, color, height = 20 }) => (
  <svg
    width="16"
    height={height}
    viewBox="0 0 16 20"
    aria-hidden="true"
    className={`shrink-0 block ${side === "left" ? "-mr-px" : "-ml-px"}`}
  >
    {side === "left" ? (
      <>
        <polygon
          points="16,0 6,0 10.5,5 5,10 10.5,15 6,20 16,20"
          fill={color}
        />
        <path
          d="M 3,0.8 L 7.2,5 L 1.8,10 L 7.2,15 L 3,19.2"
          fill="none"
          stroke={color}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.48"
        />
      </>
    ) : (
      <>
        <polygon
          points="0,0 10,0 5.5,5 11,10 5.5,15 10,20 0,20"
          fill={color}
        />
        <path
          d="M 13,0.8 L 8.8,5 L 14.2,10 L 8.8,15 L 13,19.2"
          fill="none"
          stroke={color}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.48"
        />
      </>
    )}
  </svg>
);

/** Compact jagged-edge (zigzag) hidden-bp badge matching the fragment's base color. */
const JaggedHiddenBpBadge: React.FC<{
  bp: number;
  color: string;
  isDark: boolean;
  title: string;
  onClick: () => void;
}> = ({ bp, color, isDark, title, onClick }) => {
  const fillAlpha = isDark ? "0.22" : "0.13";
  const bodyBg = isDark ? `${color}38` : `${color}21`;
  const borderCol = isDark ? `${color}99` : `${color}80`;
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="inline-flex items-center shrink-0 cursor-pointer group transition-transform hover:scale-[1.03]"
    >
      <svg
        width="7"
        height="20"
        viewBox="0 0 7 20"
        aria-hidden="true"
        className="shrink-0 block -mr-px"
      >
        <polygon
          points="7,0 2,0 5.5,5 1.5,10 5.5,15 2,20 7,20"
          fill={color}
          fillOpacity={fillAlpha}
        />
        <path
          d="M 7,0.6 L 2,0.6 L 5.5,5 L 1.5,10 L 5.5,15 L 2,19.4 L 7,19.4"
          fill="none"
          stroke={borderCol}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
      <span
        className="h-[20px] px-1.5 inline-flex items-center font-mono text-[10px] font-bold leading-none whitespace-nowrap"
        style={{
          backgroundColor: bodyBg,
          color,
          borderTop: `1px solid ${borderCol}`,
          borderBottom: `1px solid ${borderCol}`,
        }}
      >
        {bp.toLocaleString()} bp
      </span>
      <svg
        width="7"
        height="20"
        viewBox="0 0 7 20"
        aria-hidden="true"
        className="shrink-0 block -ml-px"
      >
        <polygon
          points="0,0 5,0 1.5,5 5.5,10 1.5,15 5,20 0,20"
          fill={color}
          fillOpacity={fillAlpha}
        />
        <path
          d="M 0,0.6 L 5,0.6 L 1.5,5 L 5.5,10 L 1.5,15 L 5,19.4 L 0,19.4"
          fill="none"
          stroke={borderCol}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
};

export interface DiagramFragmentInfo {
  uid: string;
  index: number;
  label: string;
  lengthBp: number;
  color: string;
  isVector: boolean;
  reverseComplement: boolean;
  /** Oriented 5'->3' DNA sequence of this fragment (for View bases mode) */
  sequence?: string;
}

export interface GibsonAssemblyDiagramProps {
  fragments: readonly DiagramFragmentInfo[];
  junctions: readonly JunctionPreview[];
  junctionModes: readonly GibsonJunctionOverlapMode[];
  /** Designed primers ordered [part0_Fwd, part0_Rev, part1_Fwd, part1_Rev, ...] */
  primers?: readonly Primer[];
  outputTopology: "circular" | "linear";
  theme: WizardTheme;
  onTogglePrimer: (junctionIndex: number, side: "left" | "right") => void;
}

/**
 * Visual schematic (and interactive paired-base alignment view) of the ordered
 * Gibson assembly fragments with circular broken-end flanking vector arms and
 * clickable per-junction primers cycling Flush -> 50% -> 100% overlap.
 */
export const GibsonAssemblyDiagram: React.FC<GibsonAssemblyDiagramProps> = ({
  fragments,
  junctions,
  junctionModes,
  primers = [],
  outputTopology,
  theme: t,
  onTogglePrimer,
}) => {
  const [viewBases, setViewBases] = useState(false);
  const [expandedSlotKeys, setExpandedSlotKeys] = useState<Record<string, boolean>>({});
  const baseStripContainerRef = useRef<HTMLDivElement>(null);
  const charProbeRef = useRef<HTMLSpanElement>(null);
  const [stripWidthPx, setStripWidthPx] = useState(960);
  const [measuredCharPx, setMeasuredCharPx] = useState(7.4);

  useEffect(() => {
    const el = baseStripContainerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setStripWidthPx(w);
      const probe = charProbeRef.current;
      if (probe) {
        const pw = probe.getBoundingClientRect().width;
        if (pw > 0) setMeasuredCharPx(pw / 20);
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [viewBases, fragments.length]);

  if (fragments.length < 2) return null;

  const { slots, junctionOrder } = buildGibsonSchematicLayout(
    fragments,
    outputTopology,
  );
  // Container inner width minus px-3.5 (28px), 5'/3' gutter (~28px), and tiny cushion (8px)
  const usableStripPx = Math.max(360, stripWidthPx - 64);
  const stripBudgets = computeStripBaseBudgets(
    slots.map((s) => ({
      lengthBp: (s.fragment.sequence ?? "").length || s.fragment.lengthBp,
      arm: s.arm,
    })),
    usableStripPx,
    measuredCharPx,
  );

  const hasSequences = fragments.every(
    (f) => typeof f.sequence === "string" && f.sequence.length > 0,
  );
  const showBases = viewBases && hasSequences;

  const toggleSlotExpand = (key: string) => {
    setExpandedSlotKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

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
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!hasSequences}
            aria-pressed={showBases}
            onClick={() => setViewBases((v) => !v)}
            title="Show paired DNA bases on the construct and aligned primer sequences at each junction"
            className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-md border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              showBases
                ? t.isDark
                  ? "bg-indigo-500/25 border-indigo-400/50 text-indigo-200"
                  : "bg-indigo-100 border-indigo-300 text-indigo-800"
                : `${t.border} ${t.textSecondary} ${
                    t.isDark ? "hover:bg-white/[0.06]" : "hover:bg-slate-100"
                  }`
            }`}
          >
            <Dna className="w-3.5 h-3.5" />
            <span>View bases</span>
          </button>
          <span
            className={`text-[11px] font-mono px-2 py-1 rounded-md border ${t.border} ${t.textMuted}`}
          >
            {outputTopology === "circular"
              ? "Circular · continuous backbone"
              : "Linear · open ends"}
          </span>
        </div>
      </div>

      {/* Top Construct View: Flat Aligned Wide Bar OR Paired DNA Bases Strip */}
      <div
        ref={baseStripContainerRef}
        className={`rounded-lg border ${t.surfaceSubtle} px-3.5 py-3 overflow-x-auto`}
      >
        {!showBases ? (
          <div className="min-w-[520px]">
            <div className="flex items-center gap-0.5">
              {slots.map((slot) => {
                const { fragment: frag, brokenLeft, brokenRight, arm } = slot;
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
                    className="min-w-[96px] flex flex-col"
                  >
                    {/* Top label */}
                    <div className="flex items-center justify-between gap-1 px-1 mb-1.5">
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

                    {/* Flat aligned wider DNA bar (20px tall) + SVG zigzag break caps for circular outer ends */}
                    <div className="h-6 flex items-center">
                      <div className="w-full h-5 flex items-center">
                        {brokenLeft && (
                          <ZigzagBreakCap side="left" color={frag.color} height={20} />
                        )}
                        <div
                          className={`flex-1 min-w-0 h-5 ${barRounding} flex items-center justify-center`}
                          style={{
                            backgroundColor: frag.color,
                            ...(brokenLeft || brokenRight
                              ? {}
                              : { boxShadow: `0 0 0 1px ${frag.color}88` }),
                          }}
                        >
                          <span className="text-[11px] font-mono font-bold text-white drop-shadow-xs truncate px-2">
                            {arm === "left-arm"
                              ? `… ${formatBp(frag.lengthBp)} ${frag.reverseComplement ? "◀" : "▶"}`
                              : arm === "right-arm"
                                ? `${formatBp(frag.lengthBp)} ${frag.reverseComplement ? "◀" : "▶"} …`
                                : `${formatBp(frag.lengthBp)} ${frag.reverseComplement ? "◀" : "▶"}`}
                          </span>
                        </div>
                        {brokenRight && (
                          <ZigzagBreakCap side="right" color={frag.color} height={20} />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Full-width Paired Double-Stranded DNA Base Strip filling the container edge-to-edge */
          <div className="space-y-1.5 relative">
            {/* Hidden 20-char probe for exact per-font monospace column width measurement */}
            <span
              ref={charProbeRef}
              aria-hidden="true"
              className="pointer-events-none invisible absolute top-0 left-0 font-mono text-[11.5px] leading-[18px] tracking-[0.04em] whitespace-pre"
            >
              ACGTACGTACGTACGTACGT
            </span>

            <div className="inline-flex min-w-full items-stretch">
              {/* 5'/3' strand gutter */}
              <div
                className={`flex flex-col justify-end pr-2 mr-1.5 border-r font-mono text-[10px] font-semibold select-none shrink-0 ${
                  t.isDark
                    ? "border-white/10 text-slate-400"
                    : "border-slate-300 text-slate-500"
                }`}
              >
                <div className="h-[18px] leading-[18px]">5&apos;</div>
                <div className="h-[18px] leading-[18px]">3&apos;</div>
              </div>

              {slots.map((slot, slotIdx) => {
                const { fragment: frag, arm } = slot;
                const expanded = Boolean(expandedSlotKeys[slot.key]);
                const budget = stripBudgets[slotIdx] ?? { maxFullBp: 24, edgeWindow: 10 };
                const seg = buildConstructBaseSegment(
                  frag.sequence ?? "",
                  arm,
                  expanded,
                  budget.maxFullBp,
                  budget.edgeWindow,
                );
                const isSplitLeft = arm === "left-arm";
                const isSplitRight = arm === "right-arm";

                return (
                  <div
                    key={slot.key}
                    className="flex flex-col shrink-0"
                  >
                    {/* Fragment header label constrained to exact base-row width (never stretches DNA apart) */}
                    <div
                      className={`w-0 min-w-full overflow-hidden flex items-center gap-1 mb-1.5 px-1 ${
                        isSplitLeft ? "justify-end" : "justify-start"
                      }`}
                    >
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
                      <span
                        className="text-[10px] leading-none font-bold shrink-0"
                        style={{ color: frag.color }}
                        title={
                          frag.reverseComplement
                            ? "Reverse-complement orientation (3'←5')"
                            : "Forward orientation (5'→3')"
                        }
                      >
                        {frag.reverseComplement ? "◀" : "▶"}
                      </span>
                      <span className={`text-[10px] font-mono shrink-0 ${t.textMuted}`}>
                        ({formatBp(frag.lengthBp)})
                      </span>
                      {frag.isVector && (
                        <span
                          className={`text-[9px] font-bold uppercase px-1 rounded shrink-0 ${
                            t.isDark
                              ? "bg-indigo-500/25 text-indigo-200"
                              : "bg-indigo-100 text-indigo-800"
                          }`}
                        >
                          Vec
                        </span>
                      )}
                    </div>

                    {/* Paired 5'->3' / 3'<-5' DNA bases tucked snugly against the hidden-bp pill and seamless across junctions */}
                    <div
                      className={`flex items-center gap-1.5 font-mono text-[11.5px] leading-[18px] tracking-[0.04em] whitespace-pre ${
                        isSplitLeft
                          ? "justify-end"
                          : isSplitRight
                            ? "justify-start"
                            : "justify-center"
                      }`}
                    >
                      {arm === "left-arm" && seg.hiddenBp > 0 && (
                        <JaggedHiddenBpBadge
                          bp={seg.hiddenBp}
                          color={frag.color}
                          isDark={t.isDark}
                          title={`${seg.hiddenBp.toLocaleString()} bp hidden in circular backbone — click to expand`}
                          onClick={() => toggleSlotExpand(slot.key)}
                        />
                      )}

                      {seg.leadingTop && (
                        <div className="flex flex-col shrink-0">
                          <span
                            className="font-semibold"
                            style={{ color: frag.color }}
                          >
                            {seg.leadingTop}
                          </span>
                          <span
                            className="opacity-80"
                            style={{ color: frag.color }}
                          >
                            {seg.leadingBot}
                          </span>
                        </div>
                      )}

                      {arm === "full" && seg.hiddenBp > 0 && (
                        <JaggedHiddenBpBadge
                          bp={seg.hiddenBp}
                          color={frag.color}
                          isDark={t.isDark}
                          title={`${seg.hiddenBp.toLocaleString()} bp hidden in middle — click to show all bases`}
                          onClick={() => toggleSlotExpand(slot.key)}
                        />
                      )}

                      {seg.trailingTop && (
                        <div className="flex flex-col shrink-0">
                          <span
                            className="font-semibold"
                            style={{ color: frag.color }}
                          >
                            {seg.trailingTop}
                          </span>
                          <span
                            className="opacity-80"
                            style={{ color: frag.color }}
                          >
                            {seg.trailingBot}
                          </span>
                        </div>
                      )}

                      {arm === "right-arm" && seg.hiddenBp > 0 && (
                        <JaggedHiddenBpBadge
                          bp={seg.hiddenBp}
                          color={frag.color}
                          isDark={t.isDark}
                          title={`${seg.hiddenBp.toLocaleString()} bp hidden in circular backbone — click to expand`}
                          onClick={() => toggleSlotExpand(slot.key)}
                        />
                      )}

                      {expanded && (
                        <button
                          type="button"
                          onClick={() => toggleSlotExpand(slot.key)}
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-sans font-medium shrink-0 cursor-pointer ${
                            t.isDark
                              ? "border-white/15 text-slate-400 hover:text-slate-200"
                              : "border-slate-300 text-slate-500 hover:text-slate-800"
                          }`}
                        >
                          Collapse
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Interactive Per-Junction Primer Cards (ordered left-to-right to match the schematic) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {junctionOrder.map((j) => {
          const leftIdx = j;
          const rightIdx = (j + 1) % fragments.length;
          const leftFrag = fragments[leftIdx];
          const rightFrag = fragments[rightIdx];
          const mode: GibsonJunctionOverlapMode = junctionModes[j] ?? "split";
          const leftOverlaps = mode === "split" || mode === "left";
          const rightOverlaps = mode === "split" || mode === "right";
          const preview = junctions[j];

          const leftRevPrimer = primers[leftIdx * 2 + 1];
          const rightFwdPrimer = primers[rightIdx * 2];

          const baseAln =
            showBases && leftFrag.sequence && rightFrag.sequence
              ? buildJunctionBaseAlignment(
                  leftFrag.sequence,
                  rightFrag.sequence,
                  leftRevPrimer,
                  rightFwdPrimer,
                  3,
                )
              : null;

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

              {baseAln ? (
                /* Base-level Aligned Junction Preview (Top Fwd Primer | Paired DNA | Bottom Rev Primer) */
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => onTogglePrimer(j, "right")}
                      title={
                        mode === "left"
                          ? `${rightFrag.label} Forward primer is Flush (no tail). Click to switch to 50% Overlap.`
                          : mode === "split"
                            ? `${rightFrag.label} Forward primer carries 50% Overlap. Click to switch to 100% Overlap.`
                            : `${rightFrag.label} Forward primer carries 100% Overlap. Click to switch to Flush.`
                      }
                      className="inline-flex items-center gap-1.5 cursor-pointer group"
                    >
                      <span className={`font-medium group-hover:underline ${t.textSecondary}`}>
                        ▲ {rightFrag.label} Fwd (5&apos;→3&apos;)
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
                    </button>
                  </div>

                  {/* Scrollable column-aligned monospace block */}
                  <div
                    className={`rounded-md border px-2.5 py-2 overflow-x-auto font-mono text-[11.5px] leading-[19px] tracking-[0.04em] whitespace-pre ${
                      t.isDark
                        ? "bg-[#0B0E17]/80 border-white/10"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div className="inline-block min-w-full">
                      {/* Row 1: Right Fragment Forward Primer (5' -> 3', clickable) */}
                      <button
                        type="button"
                        onClick={() => onTogglePrimer(j, "right")}
                        title="Click to cycle Forward primer: Flush → 50% → 100% Overlap"
                        className={`block w-full text-left rounded px-1 -mx-1 transition-colors cursor-pointer ${
                          t.isDark ? "hover:bg-white/[0.06]" : "hover:bg-slate-200/70"
                        }`}
                      >
                        <span className={`inline-block w-5 text-[10px] select-none ${t.textMuted}`}>
                          5&apos;
                        </span>
                        <span>{" ".repeat(baseAln.fwdLeftPad)}</span>
                        <span style={{ color: leftFrag.color }} className="font-semibold">
                          {baseAln.fwdTailSeq}
                        </span>
                        <span style={{ color: rightFrag.color }} className="font-bold">
                          {baseAln.fwdAnnealSeq}
                        </span>
                        <span
                          style={{ color: rightFrag.color }}
                          className="text-[10px] ml-0.5"
                        >
                          ▶
                        </span>
                      </button>

                      {/* Row 2: Assembled DNA Top Strand (5' -> 3', colored per fragment with no divider line) */}
                      <div className="px-1 -mx-1 mt-0.5">
                        <span className={`inline-block w-5 text-[10px] select-none ${t.textMuted}`}>
                          5&apos;
                        </span>
                        <span
                          className="font-semibold"
                          style={{ color: leftFrag.color }}
                        >
                          {baseAln.dnaLeftTop}
                        </span>
                        <span
                          className="font-semibold"
                          style={{ color: rightFrag.color }}
                        >
                          {baseAln.dnaRightTop}
                        </span>
                      </div>

                      {/* Row 3: Assembled DNA Bottom Strand (3' <- 5', colored per fragment) */}
                      <div className="px-1 -mx-1 mb-0.5">
                        <span className={`inline-block w-5 text-[10px] select-none ${t.textMuted}`}>
                          3&apos;
                        </span>
                        <span
                          className="opacity-80"
                          style={{ color: leftFrag.color }}
                        >
                          {baseAln.dnaLeftBot}
                        </span>
                        <span
                          className="opacity-80"
                          style={{ color: rightFrag.color }}
                        >
                          {baseAln.dnaRightBot}
                        </span>
                      </div>

                      {/* Row 4: Left Fragment Reverse Primer (3' <- 5' aligned with bottom strand, clickable) */}
                      <button
                        type="button"
                        onClick={() => onTogglePrimer(j, "left")}
                        title="Click to cycle Reverse primer: Flush → 50% → 100% Overlap"
                        className={`block w-full text-left rounded px-1 -mx-1 transition-colors cursor-pointer ${
                          t.isDark ? "hover:bg-white/[0.06]" : "hover:bg-slate-200/70"
                        }`}
                      >
                        <span className={`inline-block w-5 text-[10px] select-none ${t.textMuted}`}>
                          3&apos;
                        </span>
                        <span>{" ".repeat(baseAln.revLeftPad)}</span>
                        <span className="relative inline-block">
                          <span
                            aria-hidden="true"
                            style={{ color: leftFrag.color }}
                            className="absolute right-full pr-0.5 text-[10px] leading-[19px]"
                          >
                            ◀
                          </span>
                          <span style={{ color: leftFrag.color }} className="font-bold">
                            {baseAln.revAnnealDisplay}
                          </span>
                        </span>
                        <span style={{ color: rightFrag.color }} className="font-semibold">
                          {baseAln.revTailDisplay}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => onTogglePrimer(j, "left")}
                      title={
                        mode === "right"
                          ? `${leftFrag.label} Reverse primer is Flush (no tail). Click to switch to 50% Overlap.`
                          : mode === "split"
                            ? `${leftFrag.label} Reverse primer carries 50% Overlap. Click to switch to 100% Overlap.`
                            : `${leftFrag.label} Reverse primer carries 100% Overlap. Click to switch to Flush.`
                      }
                      className="inline-flex items-center gap-1.5 cursor-pointer group"
                    >
                      <span className={`font-medium group-hover:underline ${t.textSecondary}`}>
                        ▼ {leftFrag.label} Rev (3&apos;←5&apos;)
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
                    </button>
                  </div>
                </div>
              ) : (
                /* Classic Graphical Mini Junction Bar + Clickable Primers */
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
                        {rightFrag.label} Fwd (5&apos;→3&apos;)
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
                        {leftFrag.label} Rev (5&apos;→3&apos;)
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
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
