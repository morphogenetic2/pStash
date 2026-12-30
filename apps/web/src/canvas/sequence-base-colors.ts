/**
 * Sequence base color schemes & assembly-fragment provenance color resolver.
 *
 * Supported schemes:
 * - `"base"`: classic per-nucleotide coloring (A / C / G / T, respecting Color-Blind Safe palette)
 * - `"monochrome"`: crisp SnapGene-style single-ink DNA bases so features/primers pop
 * - `"fragment"`: colors bases by their source assembly fragment (from `history[].sourceSpans`),
 *   auto-selected by default on freshly assembled multi-fragment constructs (Gibson, Golden Gate, etc.)
 */

import type { Construct } from "@pstash/bio-core";
import { type CanvasThemeMode, getRelativeLuminance, withAlpha } from "./theme";

export type SequenceBaseColorScheme = "base" | "monochrome" | "fragment";

export interface FragmentColorSpan {
  start: number;
  end: number;
  topColor: string;
  bottomColor: string;
  parentName: string;
}

const FALLBACK_FRAGMENT_COLORS = [
  "#1D4ED8",
  "#BE123C",
  "#047857",
  "#7C3AED",
  "#C2410C",
  "#0E7490",
];

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

/**
 * Ensures a fragment hex color maintains crisp readability on both light and dark canvases
 * while preserving its hue identity.
 */
export function adaptFragmentColorForMode(
  hex: string,
  mode: CanvasThemeMode,
): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return hex;
  const lum = getRelativeLuminance(hex);
  if (mode === "dark" && lum < 0.22) {
    // Lift dark-saturated light-mode fragment colors toward readable pastel-bright tones on #0B0D12
    const mix = 0.42;
    const r = Math.min(255, Math.round(rgb[0] + (255 - rgb[0]) * mix));
    const g = Math.min(255, Math.round(rgb[1] + (255 - rgb[1]) * mix));
    const b = Math.min(255, Math.round(rgb[2] + (255 - rgb[2]) * mix));
    return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
  }
  if (mode === "light" && lum > 0.55) {
    // Darken overly bright fragment colors on white background
    const scale = 0.68;
    const r = Math.round(rgb[0] * scale);
    const g = Math.round(rgb[1] * scale);
    const b = Math.round(rgb[2] * scale);
    return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
  }
  return hex;
}

/**
 * Extracts sorted assembly provenance fragment spans belonging directly to `construct`
 * (ignoring ancestor history nodes from parent plasmids).
 */
export function extractConstructFragmentSpans(
  construct: Pick<Construct, "id" | "sequence" | "history">,
  mode: CanvasThemeMode,
): FragmentColorSpan[] {
  const history = construct.history ?? [];
  if (history.length === 0 || construct.sequence.length === 0) return [];

  let targetNode = null;
  for (let i = history.length - 1; i >= 0; i--) {
    const node = history[i];
    if (!node.sourceSpans || node.sourceSpans.length === 0) continue;
    const pid = node.parameters?.productId;
    if (typeof pid === "string" && pid !== construct.id) continue;
    targetNode = node;
    break;
  }
  if (!targetNode?.sourceSpans) return [];

  const seqLen = construct.sequence.length;
  const spans: FragmentColorSpan[] = [];
  targetNode.sourceSpans.forEach((sp, idx) => {
    const start = Math.max(0, Math.min(seqLen, Math.floor(sp.childStart)));
    const end = Math.max(0, Math.min(seqLen, Math.floor(sp.childEnd)));
    if (end <= start) return;
    const rawColor =
      sp.color || FALLBACK_FRAGMENT_COLORS[idx % FALLBACK_FRAGMENT_COLORS.length];
    const topColor = adaptFragmentColorForMode(rawColor, mode);
    spans.push({
      start,
      end,
      topColor,
      bottomColor: withAlpha(topColor, 0.8),
      parentName: sp.parentName,
    });
  });

  return spans.sort((a, b) => a.start - b.start);
}

/**
 * Returns true if the construct has at least 2 distinct assembly fragment spans
 * eligible for fragment-colored base rendering.
 */
export function hasAssemblyFragmentSpans(
  construct: Pick<Construct, "id" | "sequence" | "history"> | null | undefined,
): boolean {
  if (!construct) return false;
  return extractConstructFragmentSpans(construct, "light").length >= 2;
}

/**
 * Resolves the active base color scheme for a construct:
 * 1. Explicit per-construct override (if set, falling back to `"base"` if `"fragment"` unavailable)
 * 2. Automatic `"fragment"` default for assembled constructs with >= 2 provenance spans
 * 3. Global preference (`"base"` or `"monochrome"`, falling back to `"base"` if `"fragment"` unavailable)
 */
export function resolveEffectiveBaseColorScheme(
  globalScheme: SequenceBaseColorScheme,
  perConstructOverride: SequenceBaseColorScheme | undefined,
  hasFragments: boolean,
): SequenceBaseColorScheme {
  if (perConstructOverride) {
    if (perConstructOverride === "fragment" && !hasFragments) return "base";
    return perConstructOverride;
  }
  if (hasFragments) return "fragment";
  return globalScheme === "fragment" ? "base" : globalScheme;
}

/**
 * Cycles the sequence toolbar base color pill cleanly.
 */
export function cycleBaseColorScheme(
  current: SequenceBaseColorScheme,
  hasFragments: boolean,
): SequenceBaseColorScheme {
  if (hasFragments) {
    if (current === "fragment") return "base";
    if (current === "base") return "monochrome";
    return "fragment";
  }
  return current === "base" ? "monochrome" : "base";
}

/**
 * Looks up the fragment color span covering 0-indexed base coordinate `bp`.
 */
export function findFragmentSpanAtBp(
  spans: readonly FragmentColorSpan[],
  bp: number,
): FragmentColorSpan | undefined {
  let lo = 0;
  let hi = spans.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const sp = spans[mid];
    if (bp < sp.start) hi = mid - 1;
    else if (bp >= sp.end) lo = mid + 1;
    else return sp;
  }
  return undefined;
}
