import React, { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Columns2,
  Download,
  FlaskConical,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Minimize2,
  Moon,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import type {
  Construct,
  DigestFragment,
  DnaLadder,
  GelSimulationResult,
} from "@pstash/bio-core";
import { DNA_LADDER_LIST, ENZYME_SETS } from "@pstash/bio-data";
import {
  AgaroseGelCanvas,
  type AgaroseGelCanvasHandle,
  type GelBandHit,
  type GelDyePreset,
} from "../../canvas";
import { useModalFocusTrap } from "../common";
import { formatBpCompact, getPanelPalette } from "./panelTheme";

export interface GelStudioLaneSpec {
  id: string;
  label: string;
  kind: "undigested" | "digest";
  enzymes: string[];
  sourceConstruct?: Construct;
}

export interface GelStudioModalProps {
  isOpen: boolean;
  appTheme: "dark" | "light";
  construct: Construct;
  simulation: GelSimulationResult;
  fragmentsByLane: Record<string, DigestFragment[]>;
  lanes: readonly GelStudioLaneSpec[];
  agarosePercent: number;
  onAgarosePercentChange: (val: number) => void;
  runTimeMin: number;
  onRunTimeMinChange: (val: number) => void;
  voltageV: number;
  onVoltageVChange: (val: number) => void;
  gelThemeMode: "dark" | "light";
  onGelThemeModeChange: (mode: "dark" | "light") => void;
  dyePreset: GelDyePreset;
  onDyePresetChange: (preset: GelDyePreset) => void;
  exposure: number;
  onExposureChange: (val: number) => void;
  showLadderLabels: boolean;
  onShowLadderLabelsChange: (show: boolean) => void;
  showDyeFront: boolean;
  onShowDyeFrontChange: (show: boolean) => void;
  ladderId: string;
  onLadderIdChange: (id: string) => void;
  customLadders: readonly DnaLadder[];
  onAddCustomLadder: () => void;
  onEditCustomLadder: (ladder: DnaLadder) => void;
  onDeleteCustomLadder: (ladderId: string) => void;
  activeEnzymes: readonly string[];
  quickPresets: ReadonlyArray<{ label: string; enzymes: string[] }>;
  onAddDigestLane: (enzymes: string[], label?: string) => void;
  onAddUncutLane: () => void;
  onOpenAddSampleModal: () => void;
  onRemoveLane: (id: string) => void;
  onClearLanes: () => void;
  onResetLanes: () => void;
  customEnzymeInput: string;
  onCustomEnzymeInputChange: (val: string) => void;
  enzymeInputError: string | null;
  onSubmitCustomLane: (e: React.FormEvent) => void;
  selectedHit: GelBandHit | null;
  hoveredHit: GelBandHit | null;
  onBandClick: (hit: GelBandHit) => void;
  onBandHover: (hit: GelBandHit | null) => void;
  onSelectFragmentOnMap: (frag: DigestFragment) => void;
  isSingleCutCircular: (frag: DigestFragment) => boolean;
  runTrigger: number;
  onTriggerRun: () => void;
  onExportSvg: () => void;
  onExportPngFromHandle: (handle: AgaroseGelCanvasHandle | null) => void;
  overlayPhotoUrl: string | null;
  overlayPhotoName: string;
  overlayOpacity: number;
  onOverlayOpacityChange: (val: number) => void;
  overlayOffsetY: number;
  onOverlayOffsetYChange: (val: number) => void;
  overlayScale: number;
  onOverlayScaleChange: (val: number) => void;
  overlayMode: "overlay" | "side_by_side";
  onOverlayModeChange: (mode: "overlay" | "side_by_side") => void;
  onUploadPhotoClick: () => void;
  onClearPhoto: () => void;
  onResetOverlay: () => void;
  onClose: () => void;
}

function voltageSharpnessTag(voltageV: number): {
  label: string;
  tone: "crisp" | "std" | "warm";
} {
  if (voltageV <= 75) return { label: "Crisp", tone: "crisp" };
  if (voltageV >= 125) return { label: "Fast / Broad", tone: "warm" };
  return { label: "Standard", tone: "std" };
}

export const GelStudioModal: React.FC<GelStudioModalProps> = ({
  isOpen,
  appTheme,
  construct,
  simulation,
  fragmentsByLane,
  lanes,
  agarosePercent,
  onAgarosePercentChange,
  runTimeMin,
  onRunTimeMinChange,
  voltageV,
  onVoltageVChange,
  gelThemeMode,
  onGelThemeModeChange,
  dyePreset,
  onDyePresetChange,
  exposure,
  onExposureChange,
  showLadderLabels,
  onShowLadderLabelsChange,
  showDyeFront,
  onShowDyeFrontChange,
  ladderId,
  onLadderIdChange,
  customLadders,
  onAddCustomLadder,
  onEditCustomLadder,
  onDeleteCustomLadder,
  activeEnzymes,
  quickPresets,
  onAddDigestLane,
  onAddUncutLane,
  onOpenAddSampleModal,
  onRemoveLane,
  onClearLanes,
  onResetLanes,
  customEnzymeInput,
  onCustomEnzymeInputChange,
  enzymeInputError,
  onSubmitCustomLane,
  selectedHit,
  hoveredHit,
  onBandClick,
  onBandHover,
  onSelectFragmentOnMap,
  isSingleCutCircular,
  runTrigger,
  onTriggerRun,
  onExportSvg,
  onExportPngFromHandle,
  overlayPhotoUrl,
  overlayPhotoName,
  overlayOpacity,
  onOverlayOpacityChange,
  overlayOffsetY,
  onOverlayOffsetYChange,
  overlayScale,
  onOverlayScaleChange,
  overlayMode,
  onOverlayModeChange,
  onUploadPhotoClick,
  onClearPhoto,
  onResetOverlay,
  onClose,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const studioGelRef = useRef<AgaroseGelCanvasHandle | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);

  useModalFocusTrap(isOpen, dialogRef, onClose);

  if (!isOpen || typeof document === "undefined") return null;

  const p = getPanelPalette(appTheme);
  const isDark = appTheme === "dark";
  const inspected = hoveredHit ?? selectedHit;
  const selectedCustomLadder = customLadders.find((l) => l.id === ladderId) ?? null;
  const vTag = voltageSharpnessTag(voltageV);
  const hasUncutLane = lanes.some(
    (l) => l.kind === "undigested" && !l.sourceConstruct,
  );
  const inspectedLaneSpec = inspected
    ? lanes.find((l) => l.id === inspected.laneId)
    : undefined;
  const inspectedMatchesActiveConstruct =
    !inspectedLaneSpec?.sourceConstruct ||
    inspectedLaneSpec.sourceConstruct.id === construct.id;

  return createPortal(
    <div
      className={`fixed inset-0 z-[95] flex items-center justify-center bg-black/65 backdrop-blur-xs ${
        isMaximized ? "p-0" : "p-3 sm:p-5"
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`flex flex-col border shadow-2xl overflow-hidden cg-modal-in ${
          isMaximized
            ? "w-full h-full max-w-none rounded-none"
            : "w-full max-w-6xl h-[min(840px,92vh)] rounded-2xl"
        } ${
          isDark
            ? "bg-[#121622] border-white/15 text-slate-100"
            : "bg-white border-slate-200 text-slate-900"
        }`}
      >
        {/* Top Studio Bar */}
        <div
          className={`shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b ${
            isDark ? "border-white/10 bg-[#161B29]" : "border-slate-200 bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                isDark
                  ? "bg-cyan-500/15 text-cyan-300"
                  : "bg-cyan-100 text-cyan-800"
              }`}
            >
              <FlaskConical className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm font-semibold truncate">
                Virtual Agarose Gel Studio — {construct.name}
              </h2>
              <div className={`text-[11px] font-mono ${p.textMuted}`}>
                {agarosePercent.toFixed(1)}% agarose · {voltageV}V · {runTimeMin} min ·{" "}
                {lanes.length + 1} lanes (incl. ladder)
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onTriggerRun}
              className={`cg-press inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer ${p.buttonPrimary}`}
              title="Play electrophoretic migration animation"
            >
              <Play className="w-3.5 h-3.5" />
              Run Gel
            </button>
            <button
              type="button"
              onClick={onExportSvg}
              className={`cg-press inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium cursor-pointer ${p.buttonSecondary}`}
              title="Export publication vector SVG"
            >
              <Download className="w-3.5 h-3.5" />
              SVG
            </button>
            <button
              type="button"
              onClick={() => onExportPngFromHandle(studioGelRef.current)}
              className={`cg-press inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium cursor-pointer ${p.buttonSecondary}`}
              title="Export high-DPI PNG snapshot"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              PNG
            </button>
            <button
              type="button"
              onClick={() => setIsMaximized((v) => !v)}
              aria-label={isMaximized ? "Restore modal size" : "Maximize gel studio"}
              title={isMaximized ? "Restore size" : "Maximize fullscreen"}
              className={`p-1.5 rounded-lg cursor-pointer ${p.buttonGhost}`}
            >
              {isMaximized ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close gel studio"
              title="Close (Esc)"
              className={`p-1.5 rounded-lg cursor-pointer ${p.buttonGhost}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main 2-Column Body */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left Stage: Full-Height Virtual Gel (+ Side-by-Side / Overlay Real Photo) */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col p-3.5 gap-3 overflow-hidden">
            <div
              className={`flex-1 min-h-[320px] ${
                overlayPhotoUrl && overlayMode === "side_by_side"
                  ? "grid grid-cols-2 gap-3"
                  : "flex flex-col"
              }`}
            >
              <div
                className={`relative flex-1 min-h-0 overflow-hidden rounded-xl border ${p.border}`}
              >
                <AgaroseGelCanvas
                  ref={studioGelRef}
                  simulation={simulation}
                  fragmentsByLane={fragmentsByLane}
                  selectedBand={
                    selectedHit
                      ? {
                          laneId: selectedHit.laneId,
                          bandIndex: selectedHit.bandIndex,
                        }
                      : null
                  }
                  theme={gelThemeMode}
                  dyePreset={dyePreset}
                  exposure={exposure}
                  showLadderLabels={showLadderLabels}
                  showDyeFront={showDyeFront}
                  runTrigger={runTrigger}
                  className="h-full w-full"
                  onBandClick={onBandClick}
                  onBandHover={onBandHover}
                />
                {overlayPhotoUrl && overlayMode === "overlay" && (
                  <img
                    src={overlayPhotoUrl}
                    alt={`Wet-lab gel overlay: ${overlayPhotoName}`}
                    className="pointer-events-none absolute inset-0 h-full w-full object-contain select-none"
                    style={{
                      opacity: overlayOpacity / 100,
                      transform: `translateY(${overlayOffsetY}px) scale(${overlayScale / 100})`,
                      transformOrigin: "center top",
                    }}
                  />
                )}
              </div>

              {overlayPhotoUrl && overlayMode === "side_by_side" && (
                <div
                  className={`relative min-h-0 overflow-hidden rounded-xl border ${p.border} ${
                    isDark ? "bg-black/70" : "bg-slate-100"
                  }`}
                >
                  <img
                    src={overlayPhotoUrl}
                    alt={`Wet-lab gel photo: ${overlayPhotoName}`}
                    className="h-full w-full object-contain select-none"
                    style={{
                      opacity: overlayOpacity / 100,
                      transform: `translateY(${overlayOffsetY}px) scale(${overlayScale / 100})`,
                      transformOrigin: "center top",
                    }}
                  />
                  <span className="absolute top-2 left-2 rounded-md bg-black/70 px-2 py-0.5 font-mono text-[11px] text-white">
                    Wet-Lab Photo · {overlayPhotoName}
                  </span>
                </div>
              )}
            </div>

            {/* Pinned Band Inspector Strip (fixed height to prevent canvas layout shift on hover) */}
            <div
              className={`shrink-0 h-11 rounded-xl border px-3.5 flex flex-nowrap items-center justify-between gap-3 overflow-hidden ${p.border} ${p.surface}`}
            >
              {inspected ? (
                <>
                  <div className="flex items-center gap-3 min-w-0 flex-1 overflow-hidden whitespace-nowrap font-mono text-xs tabular-nums">
                    <span className="font-semibold shrink-0">
                      {inspected.laneLabel} ·{" "}
                      {formatBpCompact(inspected.band.sizeBp)}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] leading-none shrink-0 ${p.badgeNeutral}`}
                    >
                      {inspected.band.conformation.replace("_", " ")}
                    </span>
                    <span className={`shrink-0 ${p.textMuted}`}>
                      Apparent: {formatBpCompact(inspected.band.apparentSizeBp)}
                    </span>
                    {inspected.fragment && (
                      <>
                        <span className={`truncate ${p.textMuted}`}>
                          {isSingleCutCircular(inspected.fragment)
                            ? `Linearized at bp ${inspected.fragment.start + 1}`
                            : `${inspected.fragment.start + 1}..${inspected.fragment.end} bp`}
                        </span>
                        {(inspected.fragment.leftEnzyme ||
                          inspected.fragment.rightEnzyme) && (
                          <span className={`truncate ${p.textMuted}`}>
                            Ends: {inspected.fragment.leftEnzyme ?? "5'"} /{" "}
                            {inspected.fragment.rightEnzyme ?? "3'"}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  {inspected.fragment && inspectedMatchesActiveConstruct && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectFragmentOnMap(inspected.fragment!);
                        onClose();
                      }}
                      className={`shrink-0 whitespace-nowrap text-xs font-medium hover:underline cursor-pointer ${
                        isDark ? "text-indigo-400" : "text-indigo-700"
                      }`}
                    >
                      Select on plasmid →
                    </button>
                  )}
                </>
              ) : (
                <span className={`truncate text-xs ${p.textMuted}`}>
                  Hover or click any band to inspect exact fragment size, apparent supercoiled/nicked migration, and flanking cut sites.
                </span>
              )}
            </div>
          </div>

          {/* Right Control Rail */}
          <div
            className={`w-full lg:w-[340px] shrink-0 border-t lg:border-t-0 lg:border-l overflow-y-auto p-3.5 space-y-3.5 ${p.border} ${
              isDark ? "bg-[#0E111B]" : "bg-slate-50/60"
            }`}
          >
            {/* 1. Electrophoresis Conditions */}
            <section className={`rounded-xl border p-3 space-y-3 ${p.border} ${p.surface}`}>
              <div className="flex items-center justify-between">
                <span className={`text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}>
                  Electrophoresis
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onAgarosePercentChange(1.0);
                    onRunTimeMinChange(45);
                    onVoltageVChange(100);
                  }}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] cursor-pointer ${p.buttonGhost}`}
                  title="Reset to 1.0% · 100V · 45 min"
                >
                  <RotateCcw className="w-3 h-3" />
                  Default
                </button>
              </div>

              {/* Agarose % */}
              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className={p.textMuted}>Agarose %</span>
                  <span className={`font-mono font-semibold tabular-nums ${isDark ? "text-cyan-400" : "text-cyan-700"}`}>
                    {agarosePercent.toFixed(1)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Studio agarose percentage"
                  min={0.5}
                  max={3.0}
                  step={0.1}
                  value={agarosePercent}
                  onChange={(e) => onAgarosePercentChange(Number(e.target.value))}
                  className="w-full accent-indigo-500 cursor-pointer"
                />
                <div className="mt-1 flex justify-between text-[10px] font-mono opacity-60">
                  <span>0.5% (large)</span>
                  <span>1.0%</span>
                  <span>2.0%</span>
                  <span>3.0% (small)</span>
                </div>
              </div>

              {/* Run Time */}
              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className={p.textMuted}>Run Time</span>
                  <span className={`font-mono font-semibold tabular-nums ${isDark ? "text-indigo-300" : "text-indigo-700"}`}>
                    {runTimeMin} min
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Studio gel run time in minutes"
                  min={10}
                  max={180}
                  step={1}
                  value={runTimeMin}
                  onChange={(e) => onRunTimeMinChange(Number(e.target.value))}
                  className="w-full accent-indigo-500 cursor-pointer"
                />
                <div className="mt-1.5 flex items-center gap-1">
                  {[25, 45, 75, 120].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => onRunTimeMinChange(mins)}
                      className={`flex-1 rounded py-0.5 font-mono text-[10.5px] cursor-pointer ${
                        runTimeMin === mins ? p.chipActive : p.chipInactive
                      }`}
                    >
                      {mins}m
                    </button>
                  ))}
                </div>
              </div>

              {/* Voltage */}
              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className={`inline-flex items-center gap-1 ${p.textMuted}`}>
                    <Zap className="w-3 h-3" />
                    Voltage
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0.2 text-[10px] font-medium ${
                        vTag.tone === "crisp"
                          ? isDark
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-emerald-50 text-emerald-700"
                          : vTag.tone === "warm"
                            ? isDark
                              ? "bg-amber-500/15 text-amber-300"
                              : "bg-amber-50 text-amber-700"
                            : p.badgeNeutral
                      }`}
                    >
                      {vTag.label}
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      {voltageV} V
                    </span>
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Studio gel voltage"
                  min={50}
                  max={150}
                  step={5}
                  value={voltageV}
                  onChange={(e) => onVoltageVChange(Number(e.target.value))}
                  className="w-full accent-indigo-500 cursor-pointer"
                />
                <div className="mt-1 flex justify-between text-[10px] font-mono opacity-60">
                  <span>50V (sharper)</span>
                  <span>100V</span>
                  <span>150V (faster)</span>
                </div>
              </div>
            </section>

            {/* 2. Appearance & Imaging */}
            <section className={`rounded-xl border p-3 space-y-2.5 ${p.border} ${p.surface}`}>
              <span className={`block text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}>
                Imaging &amp; Appearance
              </span>

              <div
                className={`grid grid-cols-2 gap-1 rounded-lg p-1 text-xs font-medium ${
                  isDark ? "bg-white/[0.05]" : "bg-slate-100"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onGelThemeModeChange("dark")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1 cursor-pointer transition-colors ${
                    gelThemeMode === "dark"
                      ? isDark
                        ? "bg-indigo-500/30 text-indigo-100"
                        : "bg-slate-900 text-white shadow-xs"
                      : p.textMuted
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>UV Dark</span>
                </button>
                <button
                  type="button"
                  onClick={() => onGelThemeModeChange("light")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1 cursor-pointer transition-colors ${
                    gelThemeMode === "light"
                      ? isDark
                        ? "bg-slate-100 text-slate-900"
                        : "bg-white text-slate-900 shadow-xs"
                      : p.textMuted
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Inverted Light</span>
                </button>
              </div>

              {gelThemeMode === "dark" && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[11px] ${p.textMuted}`}>UV Stain</span>
                    <div className="flex gap-1">
                      {(
                        [
                          ["sybr_safe", "SYBR Safe"],
                          ["ethidium", "EtBr"],
                          ["cyan_amber", "Cyan/Amber"],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onDyePresetChange(id)}
                          className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                            dyePreset === id ? p.chipActive : p.chipInactive
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-0.5 flex items-center justify-between text-[11px]">
                      <span className={p.textMuted}>UV Exposure</span>
                      <span className="font-mono tabular-nums">
                        {exposure.toFixed(1)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="UV exposure"
                      min={0.5}
                      max={2.0}
                      step={0.1}
                      value={exposure}
                      onChange={(e) => onExposureChange(Number(e.target.value))}
                      className="w-full accent-indigo-500 cursor-pointer"
                    />
                  </div>
                </>
              )}

              <div className="flex items-center gap-4 pt-0.5 text-[11px]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showLadderLabels}
                    onChange={(e) => onShowLadderLabelsChange(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  <span>Ladder labels</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showDyeFront}
                    onChange={(e) => onShowDyeFrontChange(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  <span>Dye front</span>
                </label>
              </div>
            </section>

            {/* 3. DNA Ladder */}
            <section className={`rounded-xl border p-3 space-y-2 ${p.border} ${p.surface}`}>
              <label
                htmlFor="studio-gel-dna-ladder"
                className={`block text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}
              >
                DNA Ladder
              </label>
              <div className="flex items-center gap-1">
                <select
                  id="studio-gel-dna-ladder"
                  value={ladderId}
                  onChange={(e) => onLadderIdChange(e.target.value)}
                  className={`min-w-0 flex-1 rounded-md px-2 py-1.5 text-xs ${p.input}`}
                >
                  <optgroup label="Standard Ladders">
                    {DNA_LADDER_LIST.map((ladder) => (
                      <option key={ladder.id} value={ladder.id}>
                        {ladder.name
                          .replace(" DNA Ladder", "")
                          .replace("Thermo Scientific ", "")}
                      </option>
                    ))}
                  </optgroup>
                  {customLadders.length > 0 && (
                    <optgroup label="Custom Ladders">
                      {customLadders.map((ladder) => (
                        <option key={ladder.id} value={ladder.id}>
                          {ladder.name}
                          {ladder.conformation === "supercoiled" ? " (SC)" : ""}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <button
                  type="button"
                  onClick={onAddCustomLadder}
                  title="Add custom DNA ladder"
                  aria-label="Add custom DNA ladder"
                  className={`shrink-0 rounded-md p-1.5 cursor-pointer ${p.buttonSecondary}`}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                {selectedCustomLadder && (
                  <>
                    <button
                      type="button"
                      onClick={() => onEditCustomLadder(selectedCustomLadder)}
                      title="Edit selected custom ladder"
                      aria-label="Edit selected custom ladder"
                      className={`shrink-0 rounded-md p-1.5 cursor-pointer ${p.buttonSecondary}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCustomLadder(selectedCustomLadder.id)}
                      title="Delete selected custom ladder"
                      aria-label="Delete selected custom ladder"
                      className={`shrink-0 rounded-md p-1.5 cursor-pointer ${p.buttonSecondary} hover:text-rose-400`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </section>

            {/* 4. Lanes Builder */}
            <section className={`rounded-xl border p-3 space-y-2.5 ${p.border} ${p.surface}`}>
              <div className="flex items-center justify-between gap-1.5">
                <span className={`text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}>
                  Lanes ({lanes.length})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onOpenAddSampleModal}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${p.buttonPrimary}`}
                    title="Load plasmids, PCR products, or sequencing clones from Scratchpad, Folder Tree, or Disk"
                  >
                    <Plus className="w-3 h-3" />
                    Sample
                  </button>
                  {lanes.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearLanes}
                      className={`rounded px-1.5 py-0.5 text-[11px] cursor-pointer ${p.buttonGhost}`}
                      title="Clear all sample lanes (keep ladder)"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onResetLanes}
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] cursor-pointer ${p.buttonGhost}`}
                    title="Reset to default digest lanes for active construct"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {lanes.length === 0 ? (
                <p className={`text-[11px] ${p.textMuted}`}>
                  No sample lanes yet. Click <strong>+ Sample</strong> to load plasmids or pick a digest preset below.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {lanes.map((lane) => (
                    <span
                      key={lane.id}
                      title={
                        lane.sourceConstruct
                          ? `${lane.sourceConstruct.name} (${lane.sourceConstruct.sequence.length.toLocaleString()} bp, ${lane.sourceConstruct.topology})`
                          : `${construct.name} · ${lane.label}`
                      }
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-mono max-w-full ${
                        lane.sourceConstruct
                          ? isDark
                            ? "border-cyan-500/35 bg-cyan-500/10 text-cyan-200"
                            : "border-cyan-300 bg-cyan-50 text-cyan-900"
                          : `${p.border} ${p.surfaceElevated}`
                      }`}
                    >
                      <span className="truncate max-w-[200px]">{lane.label}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${lane.label} lane`}
                        onClick={() => onRemoveLane(lane.id)}
                        className="opacity-70 hover:opacity-100 hover:text-rose-400 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1">
                {!hasUncutLane && (
                  <button
                    type="button"
                    onClick={onAddUncutLane}
                    className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] cursor-pointer ${p.chipInactive}`}
                  >
                    <Plus className="w-3 h-3" />
                    Uncut
                  </button>
                )}
                {quickPresets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => onAddDigestLane(preset.enzymes, preset.label)}
                    className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] cursor-pointer ${p.chipInactive}`}
                  >
                    <Plus className="w-3 h-3" />
                    {preset.label}
                  </button>
                ))}
                {activeEnzymes.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onAddDigestLane(
                        activeEnzymes.slice(0, 4),
                        activeEnzymes.slice(0, 2).join("+") +
                          (activeEnzymes.length > 2
                            ? `+${activeEnzymes.length - 2}`
                            : ""),
                      )
                    }
                    className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] cursor-pointer ${p.chipActive}`}
                  >
                    <Plus className="w-3 h-3" />
                    Active Map Enzymes
                  </button>
                )}
              </div>

              <form onSubmit={onSubmitCustomLane} className="space-y-1.5">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    aria-label="Custom restriction enzymes for studio gel lane"
                    list="pstash-studio-gel-enzymes"
                    value={customEnzymeInput}
                    onChange={(e) => onCustomEnzymeInputChange(e.target.value)}
                    placeholder="Add lane (e.g. NcoI + NotI)..."
                    className={`flex-1 min-w-0 rounded-md px-2 py-1 text-xs ${p.input}`}
                  />
                  <datalist id="pstash-studio-gel-enzymes">
                    {ENZYME_SETS.common.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                  <button
                    type="submit"
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${p.buttonPrimary}`}
                  >
                    <Plus className="w-3 h-3" />
                    Lane
                  </button>
                </div>
                {enzymeInputError && (
                  <p
                    role="alert"
                    className={`text-[11px] font-medium ${
                      isDark ? "text-rose-300" : "text-rose-700"
                    }`}
                  >
                    {enzymeInputError}
                  </p>
                )}
              </form>
            </section>

            {/* 5. Wet-Lab Gel Photo Overlay / Side-by-Side */}
            <section className={`rounded-xl border p-3 space-y-2.5 ${p.border} ${p.surface}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}>
                  Wet-Lab Photo Match
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onUploadPhotoClick}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${p.buttonSecondary}`}
                  >
                    <Upload className="w-3 h-3" />
                    {overlayPhotoUrl ? "Replace" : "Load Photo"}
                  </button>
                  {overlayPhotoUrl && (
                    <button
                      type="button"
                      onClick={onClearPhoto}
                      title="Remove wet-lab photo"
                      aria-label="Remove wet-lab photo"
                      className={`p-1 rounded cursor-pointer ${p.buttonGhost}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {overlayPhotoUrl ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onOverlayModeChange("overlay")}
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] cursor-pointer ${
                          overlayMode === "overlay" ? p.chipActive : p.chipInactive
                        }`}
                      >
                        <Layers className="w-3 h-3" />
                        Overlay
                      </button>
                      <button
                        type="button"
                        onClick={() => onOverlayModeChange("side_by_side")}
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] cursor-pointer ${
                          overlayMode === "side_by_side" ? p.chipActive : p.chipInactive
                        }`}
                      >
                        <Columns2 className="w-3 h-3" />
                        Side-by-Side
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={onResetOverlay}
                      className={`rounded px-1.5 py-0.5 text-[10.5px] cursor-pointer ${p.buttonGhost}`}
                    >
                      Reset
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div>
                      <div className="flex justify-between text-[11px]">
                        <span className={p.textMuted}>Opacity</span>
                        <span className="font-mono">{overlayOpacity}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={overlayOpacity}
                        onChange={(e) => onOverlayOpacityChange(Number(e.target.value))}
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px]">
                        <span className={p.textMuted}>Y Offset</span>
                        <span className="font-mono">{overlayOffsetY}px</span>
                      </div>
                      <input
                        type="range"
                        min={-250}
                        max={250}
                        step={1}
                        value={overlayOffsetY}
                        onChange={(e) => onOverlayOffsetYChange(Number(e.target.value))}
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px]">
                        <span className={p.textMuted}>Scale</span>
                        <span className="font-mono">{overlayScale}%</span>
                      </div>
                      <input
                        type="range"
                        min={50}
                        max={200}
                        step={1}
                        value={overlayScale}
                        onChange={(e) => onOverlayScaleChange(Number(e.target.value))}
                        className="w-full accent-indigo-500 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <p className={`text-[11px] leading-snug ${p.textMuted}`}>
                  Load a real bench gel photo (PNG/JPG) to compare side-by-side or overlay directly on the virtual ladder while tuning Run Time &amp; Agarose %.
                </p>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
