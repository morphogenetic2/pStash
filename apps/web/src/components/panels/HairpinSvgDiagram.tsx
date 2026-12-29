import React from "react";
import type { HairpinStructureCoords } from "@pstash/bio-core";

export interface HairpinSvgDiagramProps {
  structure: HairpinStructureCoords;
  involves3PrimeEnd?: boolean;
  isDark: boolean;
}

const BASE_COLOR_DARK: Record<string, string> = {
  A: "#34D399", // Emerald
  T: "#FB7185", // Rose
  U: "#FB7185",
  C: "#60A5FA", // Blue
  G: "#FBBF24", // Amber
};

const BASE_COLOR_LIGHT: Record<string, string> = {
  A: "#047857",
  T: "#BE123C",
  U: "#BE123C",
  C: "#1D4ED8",
  G: "#B45309",
};

function baseColor(base: string, isDark: boolean): string {
  const ch = base.toUpperCase();
  return (isDark ? BASE_COLOR_DARK[ch] : BASE_COLOR_LIGHT[ch]) ?? (isDark ? "#CBD5E1" : "#334155");
}

function isGcPair(a: string, b: string): boolean {
  const u = a.toUpperCase();
  const v = b.toUpperCase();
  return (u === "G" && v === "C") || (u === "C" && v === "G");
}

/**
 * Crisp horizontal SVG stem-loop visualization for predicted primer hairpins:
 * 5' flank -> Watson-Crick paired stem (2/3 H-bond rungs) -> circular loop arc -> 3' flank.
 */
export const HairpinSvgDiagram: React.FC<HairpinSvgDiagramProps> = ({
  structure,
  involves3PrimeEnd = false,
  isDark,
}) => {
  const { sequence, stem5Start, stemLen, stem3Start } = structure;
  if (stemLen <= 0 || stem5Start < 0 || stem3Start < stem5Start + stemLen) {
    return null;
  }

  const leftFlank = sequence.slice(0, stem5Start);
  const stem5 = sequence.slice(stem5Start, stem5Start + stemLen);
  const loop = sequence.slice(stem5Start + stemLen, stem3Start);
  const stem3 = sequence.slice(stem3Start, stem3Start + stemLen);
  const stem3Rev = stem3.split("").reverse().join("");
  const rightFlank = sequence.slice(stem3Start + stemLen);

  const step = 17;
  const halfGap = 15;
  const padLeft = 28;
  const maxFlank = Math.max(leftFlank.length, rightFlank.length);
  const stemStartX = padLeft + maxFlank * step;
  const stemEndX = stemStartX + (stemLen - 1) * step;

  const L = Math.max(1, loop.length);
  // Size loop radius so loop nucleotides sit evenly spaced along a smooth circular arc
  const minArcSpacing = 15.5;
  const radius = Math.max(halfGap + 7, Math.min(72, ((L + 1) * minArcSpacing) / (Math.PI * 1.42)));
  const dx = Math.sqrt(Math.max(4, radius * radius - halfGap * halfGap));
  const cx = stemEndX + dx;

  const topPad = Math.max(16, radius - halfGap + 14);
  const cy = topPad + halfGap;
  const yTop = cy - halfGap;
  const yBot = cy + halfGap;

  const startAngle = Math.atan2(yTop - cy, stemEndX - cx); // in (-pi, -pi/2)
  const endAngle = Math.atan2(yBot - cy, stemEndX - cx); // in (pi/2, pi)
  const sweep = endAngle - startAngle; // positive clockwise angle in SVG coords

  const loopPoints = Array.from({ length: loop.length }, (_, idx) => {
    const t = (idx + 1) / (loop.length + 1);
    const theta = startAngle + t * sweep;
    return {
      base: loop[idx],
      x: cx + radius * Math.cos(theta),
      y: cy + radius * Math.sin(theta),
    };
  });

  const leftFlankPoints = Array.from({ length: leftFlank.length }, (_, idx) => ({
    base: leftFlank[idx],
    x: stemStartX - (leftFlank.length - idx) * step,
    y: yTop,
  }));

  const stem5Points = Array.from({ length: stemLen }, (_, k) => ({
    base: stem5[k],
    x: stemStartX + k * step,
    y: yTop,
  }));

  const stem3Points = Array.from({ length: stemLen }, (_, k) => ({
    base: stem3Rev[k],
    x: stemStartX + k * step,
    y: yBot,
  }));

  const rightFlankPoints = Array.from({ length: rightFlank.length }, (_, idx) => ({
    base: rightFlank[idx],
    x: stemStartX - (idx + 1) * step,
    y: yBot,
  }));

  // Smooth continuous single-strand backbone path (5' -> stem5 -> circular loop -> stem3 -> 3')
  const firstTopX = leftFlankPoints.length > 0 ? leftFlankPoints[0].x : stem5Points[0].x;
  const lastBotX =
    rightFlankPoints.length > 0
      ? rightFlankPoints[rightFlankPoints.length - 1].x
      : stem3Points[0].x;

  const backbonePath = [
    `M ${firstTopX} ${yTop}`,
    `L ${stemEndX} ${yTop}`,
    `A ${radius} ${radius} 0 1 1 ${stemEndX} ${yBot}`,
    `L ${lastBotX} ${yBot}`,
  ].join(" ");

  const svgWidth = Math.ceil(cx + radius + 16);
  const svgHeight = Math.ceil(cy + radius + 16);

  const backboneStroke = isDark ? "rgba(148, 163, 184, 0.30)" : "rgba(100, 116, 139, 0.28)";
  const bondStrokeGc = isDark ? "rgba(99, 102, 241, 0.78)" : "rgba(79, 70, 229, 0.72)";
  const bondStrokeAt = isDark ? "rgba(148, 163, 184, 0.60)" : "rgba(100, 116, 139, 0.58)";
  const pillBg = isDark ? "#111521" : "#FFFFFF";
  const labelFill = isDark ? "#94A3B8" : "#64748B";
  const threePrimeFill = involves3PrimeEnd
    ? isDark
      ? "#FB7185"
      : "#BE123C"
    : labelFill;

  const renderBase = (
    key: string,
    x: number,
    y: number,
    base: string,
    isPaired: boolean,
  ) => (
    <g key={key}>
      <circle
        cx={x}
        cy={y}
        r={isPaired ? 6.8 : 6.2}
        fill={pillBg}
        stroke={
          isPaired
            ? isDark
              ? "rgba(255,255,255,0.14)"
              : "rgba(15,23,42,0.14)"
            : "none"
        }
        strokeWidth={0.8}
      />
      <text
        x={x}
        y={y + 0.5}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={isPaired ? 10.5 : 9.8}
        fontWeight={isPaired ? 700 : 500}
        fontFamily="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
        fill={baseColor(base, isDark)}
        opacity={isPaired ? 1 : 0.85}
      >
        {base}
      </text>
    </g>
  );

  return (
    <div
      className={`mt-1 overflow-x-auto rounded-lg border px-2 py-1.5 ${
        isDark
          ? "bg-[#0B0D12]/80 border-white/[0.08]"
          : "bg-slate-50/90 border-slate-200/90"
      }`}
    >
      <svg
        role="img"
        aria-label={`Hairpin stem-loop diagram with ${stemLen} bp stem and ${loop.length} nt loop`}
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        width={svgWidth}
        height={svgHeight}
        className="block max-w-full h-auto"
      >
        {/* Continuous DNA backbone */}
        <path
          d={backbonePath}
          fill="none"
          stroke={backboneStroke}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Watson-Crick base-pair hydrogen-bond rungs (3 bars for G·C, 2 for A·T) */}
        {stem5Points.map((pt, k) => {
          const opp = stem3Points[k];
          const gc = isGcPair(pt.base, opp.base);
          const y1 = yTop + 7.5;
          const y2 = yBot - 7.5;
          if (gc) {
            return (
              <g key={`hb-${k}`} stroke={bondStrokeGc} strokeWidth={1.15}>
                <line x1={pt.x - 2.4} y1={y1} x2={pt.x - 2.4} y2={y2} />
                <line x1={pt.x} y1={y1} x2={pt.x} y2={y2} />
                <line x1={pt.x + 2.4} y1={y1} x2={pt.x + 2.4} y2={y2} />
              </g>
            );
          }
          return (
            <g key={`hb-${k}`} stroke={bondStrokeAt} strokeWidth={1.15}>
              <line x1={pt.x - 1.5} y1={y1} x2={pt.x - 1.5} y2={y2} />
              <line x1={pt.x + 1.5} y1={y1} x2={pt.x + 1.5} y2={y2} />
            </g>
          );
        })}

        {/* 5' and 3' end labels */}
        <text
          x={firstTopX - 11}
          y={yTop + 0.5}
          textAnchor="end"
          dominantBaseline="central"
          fontSize={9.5}
          fontWeight={600}
          fontFamily="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
          fill={labelFill}
        >
          5&apos;
        </text>
        <text
          x={lastBotX - 11}
          y={yBot + 0.5}
          textAnchor="end"
          dominantBaseline="central"
          fontSize={9.5}
          fontWeight={involves3PrimeEnd ? 700 : 600}
          fontFamily="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
          fill={threePrimeFill}
        >
          3&apos;
        </text>

        {/* Unpaired 5' flank */}
        {leftFlankPoints.map((pt, i) =>
          renderBase(`lf-${i}`, pt.x, pt.y, pt.base, false),
        )}

        {/* Paired 5' stem */}
        {stem5Points.map((pt, k) =>
          renderBase(`s5-${k}`, pt.x, pt.y, pt.base, true),
        )}

        {/* Circular hairpin loop bases */}
        {loopPoints.map((pt, i) =>
          renderBase(`lp-${i}`, pt.x, pt.y, pt.base, false),
        )}

        {/* Paired 3' stem */}
        {stem3Points.map((pt, k) =>
          renderBase(`s3-${k}`, pt.x, pt.y, pt.base, true),
        )}

        {/* Unpaired 3' flank */}
        {rightFlankPoints.map((pt, i) =>
          renderBase(`rf-${i}`, pt.x, pt.y, pt.base, false),
        )}
      </svg>
    </div>
  );
};
