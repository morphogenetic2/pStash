import {
  complement,
  reverseComplement,
  sliceCircular,
  type CloningPart,
  type Construct,
  type GibsonJunctionOverlapMode,
  type Primer,
} from "@pstash/bio-core";
import type { BaseSelection } from "../store/workbench-store";
import {
  cleanDnaInput,
  createCustomDnaConstruct,
  resolveFeatureCloningPart,
  type PartDraft,
} from "../components/wizards/shared";

export const GIBSON_SELECTION_ID = "__selection__";
export const GIBSON_INVERSE_SELECTION_ID = "__inverse_selection__";

/** High-contrast, perceptually distinct palette legible on both light and dark backgrounds. */
export const FRAGMENT_COLOR_PALETTE: readonly string[] = [
  "#4338CA", // Deep Indigo (243°)
  "#047857", // Deep Emerald (161°)
  "#C2410C", // Burnt Orange (21°)
  "#7E22CE", // Royal Purple (271°)
  "#0369A1", // Deep Ocean Blue (200°)
  "#B91C1C", // Deep Crimson (0°)
  "#B45309", // Deep Amber (32°)
  "#0F766E", // Deep Teal (175°)
  "#BE185D", // Deep Magenta (333°)
  "#15803D", // Forest Green (142°)
];

/** Compute HSV/HSL hue in degrees [0, 360) for a #RRGGBB hex color. */
function hexToHueDeg(hex: string): number {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return 0;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return ((h * 60) % 360 + 360) % 360;
}

/** Shortest circular distance in degrees [0, 180] between two hues. */
export function hueDistanceDeg(hexA: string, hexB: string): number {
  const diff = Math.abs(hexToHueDeg(hexA) - hexToHueDeg(hexB)) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export interface GibsonPartDraft extends PartDraft {
  color: string;
  isVector?: boolean;
}

export interface SelectionSliceInfo {
  start: number;
  end: number;
  length: number;
  wrapsOrigin: boolean;
  /** 1-indexed human-readable coordinate range (e.g. "1,201..1,920") */
  displayRange: string;
}

export interface ConstructSelectionOptions {
  selection: SelectionSliceInfo | null;
  inverse: SelectionSliceInfo | null;
}

export function pickDistinctFragmentColor(
  usedColors: readonly string[],
  randomFn: () => number = Math.random,
): string {
  if (usedColors.length === 0) {
    const idx = Math.floor(randomFn() * FRAGMENT_COLOR_PALETTE.length) % FRAGMENT_COLOR_PALETTE.length;
    return FRAGMENT_COLOR_PALETTE[idx];
  }

  const used = new Set(usedColors.map((c) => c.toLowerCase()));
  const candidates = FRAGMENT_COLOR_PALETTE.filter(
    (c) => !used.has(c.toLowerCase()),
  );
  const pool = candidates.length > 0 ? candidates : FRAGMENT_COLOR_PALETTE;

  // Maximize the minimum angular hue separation from all existing fragment colors
  // (favoring complementary ~180° for 2 parts, triadic ~120° for 3 parts, etc.)
  let bestColor = pool[0];
  let bestScore = -1;
  const lastColor = usedColors[usedColors.length - 1];

  for (const cand of pool) {
    let minDist = 180;
    for (const u of usedColors) {
      const d = hueDistanceDeg(cand, u);
      if (d < minDist) minDist = d;
    }
    // Slight tie-breaker preferring strong contrast against the immediately preceding neighbor
    const neighborDist = hueDistanceDeg(cand, lastColor);
    const score = minDist + neighborDist * 0.15;
    if (score > bestScore) {
      bestScore = score;
      bestColor = cand;
    }
  }
  return bestColor;
}

export function cycleFragmentColor(currentColor: string): string {
  const idx = FRAGMENT_COLOR_PALETTE.findIndex(
    (c) => c.toLowerCase() === currentColor.toLowerCase(),
  );
  return FRAGMENT_COLOR_PALETTE[(idx + 1) % FRAGMENT_COLOR_PALETTE.length];
}

export function computeConstructSelectionOptions(
  construct: Construct | undefined,
  selection: BaseSelection | null | undefined,
): ConstructSelectionOptions {
  if (!construct || !selection) {
    return { selection: null, inverse: null };
  }
  const len = construct.sequence.length;
  if (len <= 0) {
    return { selection: null, inverse: null };
  }

  const isCircular = construct.topology === "circular";
  const wraps =
    selection.wrapsOrigin ?? (isCircular && selection.start > selection.end);
  if (wraps && !isCircular) {
    return { selection: null, inverse: null };
  }

  const selLen = wraps
    ? len - selection.start + selection.end
    : selection.end - selection.start;

  if (selLen <= 0 || selLen > len) {
    return { selection: null, inverse: null };
  }

  const displayEnd = selection.end === 0 ? len : selection.end;
  const selInfo: SelectionSliceInfo = {
    start: selection.start,
    end: selection.end,
    length: selLen,
    wrapsOrigin: wraps,
    displayRange: `${(selection.start + 1).toLocaleString()}..${displayEnd.toLocaleString()}`,
  };

  let invInfo: SelectionSliceInfo | null = null;
  if (isCircular && selLen < len) {
    const invStart = selection.end % len;
    const invEnd = selection.start === 0 ? len : selection.start % len;
    const invWraps = invStart > invEnd;
    const invDisplayEnd = invEnd === 0 ? len : invEnd;
    invInfo = {
      start: invStart,
      end: invEnd,
      length: len - selLen,
      wrapsOrigin: invWraps,
      displayRange: `${(invStart + 1).toLocaleString()}..${invDisplayEnd.toLocaleString()}`,
    };
  }

  return { selection: selInfo, inverse: invInfo };
}

export function resolveGibsonPartDraft(
  draft: GibsonPartDraft,
  dnaConstructs: readonly Construct[],
  selectionsByConstructId: Readonly<Record<string, BaseSelection | null>>,
  fallbackLabel: string,
): CloningPart | null {
  if (draft.sourceType === "custom") {
    const clean = cleanDnaInput(draft.customSequence);
    if (clean.length < 15) return null;
    const customConstruct = createCustomDnaConstruct(
      `custom-${draft.uid}`,
      draft.customName.trim() || fallbackLabel,
      clean,
    );
    return {
      construct: customConstruct,
      reverseComplement: draft.reverseComplement,
      label: customConstruct.name,
      color: draft.color,
    };
  }

  const construct = dnaConstructs.find((c) => c.id === draft.constructId);
  if (!construct) return null;

  if (
    draft.featureId === GIBSON_SELECTION_ID ||
    draft.featureId === GIBSON_INVERSE_SELECTION_ID
  ) {
    const selOpts = computeConstructSelectionOptions(
      construct,
      selectionsByConstructId[construct.id],
    );
    const chosen =
      draft.featureId === GIBSON_SELECTION_ID ? selOpts.selection : selOpts.inverse;
    if (!chosen || chosen.length < 15) return null;
    const suffix =
      draft.featureId === GIBSON_INVERSE_SELECTION_ID
        ? draft.isVector
          ? "vector"
          : "inv"
        : "sel";
    return {
      construct,
      start: chosen.start,
      end: chosen.end,
      reverseComplement: draft.reverseComplement,
      label: `${construct.name}_${suffix}`,
      color: draft.color,
    };
  }

  if (draft.featureId) {
    const feat = construct.features.find((f) => f.id === draft.featureId);
    if (feat) {
      return {
        ...resolveFeatureCloningPart(construct, feat, draft.reverseComplement),
        color: draft.color,
      };
    }
  }

  return {
    construct,
    reverseComplement: draft.reverseComplement,
    label: draft.isVector ? `${construct.name}_vector` : construct.name,
    color: draft.color,
  };
}

/**
 * Cycle a clicked primer at a Gibson junction cleanly through all three states
 * from that primer's perspective: Flush (0%) -> 50% Overlap -> 100% Overlap -> Flush.
 * Guarantees at least one primer at every junction carries an overlap.
 */
export function toggleJunctionPrimer(
  current: GibsonJunctionOverlapMode,
  side: "left" | "right",
): GibsonJunctionOverlapMode {
  if (side === "left") {
    // Left reverse primer states: Flush ("right") -> 50% ("split") -> 100% ("left") -> Flush ("right")
    if (current === "right") return "split";
    if (current === "split") return "left";
    return "right";
  }
  // Right forward primer states: Flush ("left") -> 50% ("split") -> 100% ("right") -> Flush ("left")
  if (current === "left") return "split";
  if (current === "split") return "right";
  return "left";
}

/**
 * Returns true when every junction adjacent to `fragIndex` currently has that
 * fragment's primers set to Flush (0-bp overhang tail).
 */
export function isFragmentFlush(
  numParts: number,
  fragIndex: number,
  outputTopology: "circular" | "linear",
  junctionModes: readonly GibsonJunctionOverlapMode[],
): boolean {
  const junctionCount =
    outputTopology === "circular" ? numParts : Math.max(0, numParts - 1);
  if (fragIndex < 0 || fragIndex >= numParts || junctionCount === 0) {
    return false;
  }

  let checked = 0;
  // Right boundary: fragIndex is LEFT fragment -> flush means mode === "right"
  if (fragIndex < junctionCount) {
    checked++;
    if ((junctionModes[fragIndex] ?? "split") !== "right") return false;
  }
  // Left boundary: fragIndex is RIGHT fragment -> flush means mode === "left"
  const leftJunctionIdx =
    fragIndex > 0
      ? fragIndex - 1
      : outputTopology === "circular"
        ? numParts - 1
        : -1;
  if (leftJunctionIdx >= 0 && leftJunctionIdx < junctionCount) {
    checked++;
    if ((junctionModes[leftJunctionIdx] ?? "split") !== "left") return false;
  }
  return checked > 0;
}

/**
 * Resets a fragment's adjacent junctions back to balanced 50%/50% ("split") overlap.
 */
export function clearVectorFlushModes(
  numParts: number,
  vectorIndex: number,
  outputTopology: "circular" | "linear",
  currentModes: readonly GibsonJunctionOverlapMode[],
): GibsonJunctionOverlapMode[] {
  const junctionCount =
    outputTopology === "circular" ? numParts : Math.max(0, numParts - 1);
  const next: GibsonJunctionOverlapMode[] = Array.from(
    { length: junctionCount },
    (_, j) => currentModes[j] ?? "split",
  );
  if (vectorIndex < 0 || vectorIndex >= numParts || junctionCount === 0) {
    return next;
  }
  if (vectorIndex < junctionCount) {
    next[vectorIndex] = "split";
  }
  const leftJunctionIdx =
    vectorIndex > 0
      ? vectorIndex - 1
      : outputTopology === "circular"
        ? numParts - 1
        : -1;
  if (leftJunctionIdx >= 0 && leftJunctionIdx < junctionCount) {
    next[leftJunctionIdx] = "split";
  }
  return next;
}

/** Stable key identifying a directed junction from `leftUid` -> `rightUid`. */
export function makeJunctionPairKey(leftUid: string, rightUid: string): string {
  return `${leftUid}->${rightUid}`;
}

/**
 * Resolves the positional `junctionOverlapModes` array for `cloneGibsonAssembly`
 * and `GibsonAssemblyDiagram` from a UID-pair map so reordering, adding, or
 * deleting fragments preserves modes for unchanged adjacent pairs and never
 * silently leaks stale modes onto newly formed junctions.
 */
export function resolveJunctionModesFromMap(
  parts: readonly { uid: string }[],
  outputTopology: "circular" | "linear",
  modeMap: Readonly<Record<string, GibsonJunctionOverlapMode>>,
): GibsonJunctionOverlapMode[] {
  const n = parts.length;
  const junctionCount = outputTopology === "circular" ? n : Math.max(0, n - 1);
  if (n < 2 || junctionCount === 0) return [];
  return Array.from({ length: junctionCount }, (_, j) => {
    const left = parts[j];
    const right = parts[(j + 1) % n];
    return modeMap[makeJunctionPairKey(left.uid, right.uid)] ?? "split";
  });
}

/**
 * Toggles the primer at `junctionIndex` in a UID-pair mode map.
 */
export function toggleJunctionPrimerInMap(
  parts: readonly { uid: string }[],
  outputTopology: "circular" | "linear",
  modeMap: Readonly<Record<string, GibsonJunctionOverlapMode>>,
  junctionIndex: number,
  side: "left" | "right",
): Record<string, GibsonJunctionOverlapMode> {
  const n = parts.length;
  const junctionCount = outputTopology === "circular" ? n : Math.max(0, n - 1);
  if (n < 2 || junctionIndex < 0 || junctionIndex >= junctionCount) {
    return { ...modeMap };
  }
  const left = parts[junctionIndex];
  const right = parts[(junctionIndex + 1) % n];
  const key = makeJunctionPairKey(left.uid, right.uid);
  const current = modeMap[key] ?? "split";
  const nextMode = toggleJunctionPrimer(current, side);
  const next = { ...modeMap };
  if (nextMode === "split") {
    delete next[key];
  } else {
    next[key] = nextMode;
  }
  return next;
}

/**
 * Sets or clears flush modes on the junctions adjacent to `vectorIndex` inside a UID-pair map.
 */
export function setVectorFlushInMap(
  parts: readonly { uid: string }[],
  vectorIndex: number,
  outputTopology: "circular" | "linear",
  modeMap: Readonly<Record<string, GibsonJunctionOverlapMode>>,
  flush: boolean,
): Record<string, GibsonJunctionOverlapMode> {
  const n = parts.length;
  const junctionCount = outputTopology === "circular" ? n : Math.max(0, n - 1);
  if (n < 2 || vectorIndex < 0 || vectorIndex >= n || junctionCount === 0) {
    return { ...modeMap };
  }
  const next = { ...modeMap };

  // Right boundary: vectorIndex -> (vectorIndex + 1) % n
  if (vectorIndex < junctionCount) {
    const rightKey = makeJunctionPairKey(
      parts[vectorIndex].uid,
      parts[(vectorIndex + 1) % n].uid,
    );
    if (flush) next[rightKey] = "right";
    else delete next[rightKey];
  }

  // Left boundary: leftNeighbor -> vectorIndex
  const leftJunctionIdx =
    vectorIndex > 0
      ? vectorIndex - 1
      : outputTopology === "circular"
        ? n - 1
        : -1;
  if (leftJunctionIdx >= 0 && leftJunctionIdx < junctionCount) {
    const leftKey = makeJunctionPairKey(
      parts[leftJunctionIdx].uid,
      parts[vectorIndex].uid,
    );
    if (flush) next[leftKey] = "left";
    else delete next[leftKey];
  }

  return next;
}

/**
 * Compute per-junction overlap modes that make a designated vector fragment's
 * forward and reverse primers flush (tail-free), shifting 100% of each adjacent
 * overlap onto the neighboring insert primer(s).
 */
export function applyVectorFlushModes(
  numParts: number,
  vectorIndex: number,
  outputTopology: "circular" | "linear",
  currentModes: readonly GibsonJunctionOverlapMode[],
): GibsonJunctionOverlapMode[] {
  const junctionCount = outputTopology === "circular" ? numParts : Math.max(0, numParts - 1);
  const next: GibsonJunctionOverlapMode[] = Array.from(
    { length: junctionCount },
    (_, j) => currentModes[j] ?? "split",
  );
  if (vectorIndex < 0 || vectorIndex >= numParts || junctionCount === 0) {
    return next;
  }

  // Right boundary of vector: junction j = vectorIndex (vector is LEFT fragment -> make left flush => "right")
  if (vectorIndex < junctionCount) {
    next[vectorIndex] = "right";
  }

  // Left boundary of vector: junction where vector is RIGHT fragment -> make right flush => "left"
  const leftJunctionIdx =
    vectorIndex > 0
      ? vectorIndex - 1
      : outputTopology === "circular"
        ? numParts - 1
        : -1;
  if (leftJunctionIdx >= 0 && leftJunctionIdx < junctionCount) {
    next[leftJunctionIdx] = "left";
  }

  return next;
}

export interface GibsonSchematicSlot<T> {
  key: string;
  fragment: T;
  fragmentIndex: number;
  /** Flex weight for proportional horizontal width */
  weight: number;
  /** Alternating vertical step for visual junction clarity */
  isLower: boolean;
  /** Outer left jagged circular break (left split arm of circular backbone) */
  brokenLeft: boolean;
  /** Outer right jagged circular break (right split arm of circular backbone) */
  brokenRight: boolean;
  /** Which half of a split circular backbone this slot represents, or "full" */
  arm: "full" | "left-arm" | "right-arm";
}

export interface GibsonSchematicLayout<T> {
  slots: GibsonSchematicSlot<T>[];
  /** Junction indices ordered left-to-right to match `slots` */
  junctionOrder: number[];
}

/**
 * Computes the visual bar slots and matching left-to-right junction order for
 * `GibsonAssemblyDiagram`.
 *
 * - **Linear**: fragments appear sequentially `0..N-1` with clean flat/rounded outer ends.
 * - **Circular**: the designated vector (or fragment 0 if none is marked as vector) is split
 *   into symmetric left & right flanking arms with broken zigzag outer ends, placing all
 *   insert fragments prominently in the middle so every junction is visible on the schematic.
 */
export function buildGibsonSchematicLayout<
  T extends { uid: string; lengthBp: number; isVector: boolean },
>(
  fragments: readonly T[],
  outputTopology: "circular" | "linear",
): GibsonSchematicLayout<T> {
  const n = fragments.length;
  if (n === 0) return { slots: [], junctionOrder: [] };

  if (outputTopology === "linear" || n === 1) {
    const totalBp = Math.max(
      1,
      fragments.reduce((sum, f) => sum + Math.max(1, f.lengthBp), 0),
    );
    const slots: GibsonSchematicSlot<T>[] = fragments.map((frag, idx) => ({
      key: frag.uid,
      fragment: frag,
      fragmentIndex: idx,
      weight: Math.max(12, Math.round((Math.max(1, frag.lengthBp) / totalBp) * 100)),
      isLower: idx % 2 === 1,
      brokenLeft: false,
      brokenRight: false,
      arm: "full",
    }));
    const junctionOrder = Array.from({ length: Math.max(0, n - 1) }, (_, j) => j);
    return { slots, junctionOrder };
  }

  // Circular: split the vector (or fragment 0 if none marked) across left & right outer arms,
  // with all remaining fragments centered between them in circular order.
  const vecIdx = fragments.findIndex((f) => f.isVector);
  const anchorIdx = vecIdx >= 0 ? vecIdx : 0;
  const anchor = fragments[anchorIdx];

  const middleIndices: number[] = [];
  for (let step = 1; step < n; step++) {
    middleIndices.push((anchorIdx + step) % n);
  }

  const middleTotalBp = Math.max(
    1,
    middleIndices.reduce(
      (sum, idx) => sum + Math.max(1, fragments[idx].lengthBp),
      0,
    ),
  );

  // Scale outer vector arm share down smoothly as more inserts are added so
  // multi-insert assemblies (e.g., 3-6 inserts) give generous space to inserts.
  const armWeight = Math.max(
    11,
    Math.round(24 / Math.sqrt(Math.max(1, middleIndices.length))),
  );
  const middleBudget = 100 - armWeight * 2;

  const slots: GibsonSchematicSlot<T>[] = [
    {
      key: `${anchor.uid}-left-arm`,
      fragment: anchor,
      fragmentIndex: anchorIdx,
      weight: armWeight,
      isLower: false,
      brokenLeft: true,
      brokenRight: false,
      arm: "left-arm",
    },
    ...middleIndices.map((fragIdx, mIdx) => {
      const frag = fragments[fragIdx];
      const proportional = Math.round(
        (Math.max(1, frag.lengthBp) / middleTotalBp) * middleBudget,
      );
      return {
        key: frag.uid,
        fragment: frag,
        fragmentIndex: fragIdx,
        weight: Math.max(14, proportional),
        isLower: (mIdx + 1) % 2 === 1,
        brokenLeft: false,
        brokenRight: false,
        arm: "full" as const,
      };
    }),
    {
      key: `${anchor.uid}-right-arm`,
      fragment: anchor,
      fragmentIndex: anchorIdx,
      weight: armWeight,
      isLower: (middleIndices.length + 1) % 2 === 1,
      brokenLeft: false,
      brokenRight: true,
      arm: "right-arm",
    },
  ];

  // Junctions ordered left-to-right matching [anchor(L) -> middle[0] -> ... -> anchor(R)]
  const junctionOrder = Array.from({ length: n }, (_, step) => (anchorIdx + step) % n);
  return { slots, junctionOrder };
}

/**
 * Extracts the oriented 5'->3' DNA sequence for a resolved `CloningPart`.
 */
export function extractCloningPartSequence(part: CloningPart): string {
  const seq = part.construct.sequence;
  if (!seq) return "";
  let raw: string;
  if (part.start !== undefined && part.end !== undefined) {
    if (part.construct.topology === "circular") {
      raw = sliceCircular(seq, part.start, part.end);
    } else {
      raw = seq.slice(
        Math.max(0, part.start),
        Math.min(seq.length, part.end),
      );
    }
  } else {
    raw = seq;
  }
  const oriented = part.reverseComplement ? reverseComplement(raw, false) : raw;
  return oriented.toUpperCase();
}

export interface JunctionBaseAlignment {
  /** Number of DNA columns rendered to the left of the junction boundary */
  leftCols: number;
  /** Number of DNA columns rendered to the right of the junction boundary */
  rightCols: number;
  /** Assembled top strand (5'->3') on left side of junction */
  dnaLeftTop: string;
  /** Assembled top strand (5'->3') on right side of junction */
  dnaRightTop: string;
  /** Assembled bottom strand (3'<-5' left-to-right) on left side of junction */
  dnaLeftBot: string;
  /** Assembled bottom strand (3'<-5' left-to-right) on right side of junction */
  dnaRightBot: string;
  /** Right fragment Forward primer 5' overhang tail (5'->3', aligns on left of junction) */
  fwdTailSeq: string;
  /** Right fragment Forward primer 3' annealing region (5'->3', aligns on right of junction) */
  fwdAnnealSeq: string;
  /** Leading spaces before fwdTailSeq so column `leftCols` lands on the junction */
  fwdLeftPad: number;
  /** Left fragment Reverse primer 3' annealing region reversed for 3'<-5' display (aligns on left of junction) */
  revAnnealDisplay: string;
  /** Left fragment Reverse primer 5' overhang tail reversed for 3'<-5' display (aligns on right of junction) */
  revTailDisplay: string;
  /** Leading spaces before revAnnealDisplay so column `leftCols` lands on the junction */
  revLeftPad: number;
}

/**
 * Computes exact column-aligned paired DNA & Fwd/Rev primer base strings centered
 * around a Gibson junction (`leftFrag | rightFrag`) for the "View bases" mode.
 *
 * - Top primer row (Right Frag Fwd, 5'->3'): `fwdTailSeq | fwdAnnealSeq ▶`
 * - Top DNA strand (5'->3'):                 `dnaLeftTop | dnaRightTop`
 * - Bottom DNA strand (3'<-5'):              `dnaLeftBot | dnaRightBot`
 * - Bottom primer row (Left Frag Rev, 3'<-5'): `◀ revAnnealDisplay | revTailDisplay`
 */
export function buildJunctionBaseAlignment(
  leftSeq: string,
  rightSeq: string,
  leftRevPrimer?: Pick<Primer, "sequence" | "tailLength">,
  rightFwdPrimer?: Pick<Primer, "sequence" | "tailLength">,
  flankPad = 4,
): JunctionBaseAlignment {
  const cleanLeft = leftSeq.toUpperCase();
  const cleanRight = rightSeq.toUpperCase();

  const fwdFull = (rightFwdPrimer?.sequence ?? "").toUpperCase();
  const fwdTailLen = Math.max(
    0,
    Math.min(fwdFull.length, rightFwdPrimer?.tailLength ?? 0),
  );
  const fwdTailSeq = fwdFull.slice(0, fwdTailLen);
  const fwdAnnealSeq = fwdFull.slice(fwdTailLen);

  const revFull = (leftRevPrimer?.sequence ?? "").toUpperCase();
  const revTailLen = Math.max(
    0,
    Math.min(revFull.length, leftRevPrimer?.tailLength ?? 0),
  );
  // Reverse primer sequence is stored 5'->3'; reverse it for 3'<-5' left-to-right display
  // so every base aligns column-for-column with the bottom complement strand.
  const revTailDisplay = revFull.slice(0, revTailLen).split("").reverse().join("");
  const revAnnealDisplay = revFull.slice(revTailLen).split("").reverse().join("");

  const desiredLeft = Math.max(fwdTailSeq.length, revAnnealDisplay.length) + flankPad;
  const desiredRight = Math.max(fwdAnnealSeq.length, revTailDisplay.length) + flankPad;

  const leftCols = Math.min(cleanLeft.length, Math.max(1, desiredLeft));
  const rightCols = Math.min(cleanRight.length, Math.max(1, desiredRight));

  const dnaLeftTop = cleanLeft.slice(-leftCols);
  const dnaRightTop = cleanRight.slice(0, rightCols);
  const dnaLeftBot = complement(dnaLeftTop, false).toUpperCase();
  const dnaRightBot = complement(dnaRightTop, false).toUpperCase();

  return {
    leftCols,
    rightCols,
    dnaLeftTop,
    dnaRightTop,
    dnaLeftBot,
    dnaRightBot,
    fwdTailSeq,
    fwdAnnealSeq,
    fwdLeftPad: Math.max(0, leftCols - fwdTailSeq.length),
    revAnnealDisplay,
    revTailDisplay,
    revLeftPad: Math.max(0, leftCols - revAnnealDisplay.length),
  };
}

export interface ConstructBaseSegment {
  leadingTop: string;
  leadingBot: string;
  trailingTop: string;
  trailingBot: string;
  hiddenBp: number;
}

export interface SlotBaseBudget {
  maxFullBp: number;
  edgeWindow: number;
}

/**
 * Computes how many base columns fit inside each schematic slot for a given
 * container pixel width so the View bases strip fills the full width cleanly
 * while keeping junction-adjacent bases visible and showing a hidden-bp pill
 * in the middle of long fragments.
 */
export function computeSlotBaseBudget(
  slotWidthPx: number,
  arm: "full" | "left-arm" | "right-arm",
  charPx = 8.4,
): SlotBaseBudget {
  const safePx = Math.max(120, slotWidthPx);
  const maxFullBp = Math.max(10, Math.floor((safePx - 16) / charPx));
  if (arm === "full") {
    // Reserve ~88px for the compact jagged hidden-bp badge + flex gaps between the two junction ends
    const edgeWindow = Math.max(6, Math.floor((safePx - 88) / (2 * charPx)));
    return { maxFullBp, edgeWindow };
  }
  // Reserve ~94px for the compact jagged hidden-bp badge + flex gap on the outer edge
  const edgeWindow = Math.max(8, Math.floor((safePx - 94) / charPx));
  return { maxFullBp, edgeWindow };
}

function estimateJaggedBadgePx(
  lengthBp: number,
  arm: "full" | "left-arm" | "right-arm",
): number {
  const labelChars = `${Math.max(0, lengthBp).toLocaleString()} bp`.length;
  // 10px mono chars (~6.2px) + 14px SVG zigzag caps + 12px horizontal padding + flex gap(s)
  return Math.ceil(labelChars * 6.2 + 28 + (arm === "full" ? 12 : 6));
}

/**
 * Jointly allocates base columns across every slot in the View bases strip so
 * the DNA fills the full container width edge-to-edge without side voids,
 * naturally giving multi-insert assemblies balanced, generous junction flanks
 * (2 ends per insert vs. 1 end per flanking vector arm) and letting short
 * fragments render completely without a truncation badge when they fit.
 */
export function computeStripBaseBudgets(
  slots: readonly { lengthBp: number; arm: "full" | "left-arm" | "right-arm" }[],
  usablePx: number,
  charPx = 7.4,
): SlotBaseBudget[] {
  if (slots.length === 0) return [];
  const safeCharPx = Math.max(4, charPx);
  const safeUsablePx = Math.max(320, usablePx);
  const badgeWidths = slots.map((s) => estimateJaggedBadgePx(s.lengthBp, s.arm));
  const fitsFull = slots.map(() => false);

  // Promote short "full" slots that can render completely without a badge
  for (let pass = 0; pass < 3; pass++) {
    let fixedCols = 0;
    let badgePxSum = 0;
    let truncEnds = 0;
    for (let i = 0; i < slots.length; i++) {
      if (fitsFull[i]) {
        fixedCols += slots[i].lengthBp;
      } else {
        badgePxSum += badgeWidths[i];
        truncEnds += slots[i].arm === "full" ? 2 : 1;
      }
    }
    if (truncEnds === 0) break;
    const remPx = safeUsablePx - fixedCols * safeCharPx - badgePxSum;
    const perEnd = Math.max(5, Math.floor(remPx / (safeCharPx * truncEnds)));
    let promoted = false;
    for (let i = 0; i < slots.length; i++) {
      if (fitsFull[i] || slots[i].arm !== "full") continue;
      const fullThreshold = perEnd * 2 + Math.floor(badgeWidths[i] / safeCharPx);
      if (slots[i].lengthBp <= fullThreshold) {
        fitsFull[i] = true;
        promoted = true;
      }
    }
    if (!promoted) break;
  }

  let fixedCols = 0;
  let badgePxSum = 0;
  let truncEnds = 0;
  for (let i = 0; i < slots.length; i++) {
    if (fitsFull[i]) {
      fixedCols += slots[i].lengthBp;
    } else {
      badgePxSum += badgeWidths[i];
      truncEnds += slots[i].arm === "full" ? 2 : 1;
    }
  }

  const remainingCols =
    truncEnds > 0
      ? Math.max(
          truncEnds * 5,
          Math.floor((safeUsablePx - fixedCols * safeCharPx - badgePxSum) / safeCharPx),
        )
      : 0;
  const basePerEnd =
    truncEnds > 0 ? Math.max(5, Math.floor(remainingCols / truncEnds)) : 10;
  let extraCols = Math.max(0, remainingCols - basePerEnd * truncEnds);

  const edgeWindows = slots.map((s, i) => (fitsFull[i] ? s.lengthBp : basePerEnd));

  // Distribute leftover columns to middle ("full") inserts first so they get maximum space
  for (let i = 0; i < slots.length && extraCols >= 2; i++) {
    if (!fitsFull[i] && slots[i].arm === "full") {
      edgeWindows[i] += 1;
      extraCols -= 2;
    }
  }
  // Then distribute any remaining pair symmetrically to outer vector arms
  const leftArmIdx = slots.findIndex((s, i) => !fitsFull[i] && s.arm === "left-arm");
  const rightArmIdx = slots.findIndex((s, i) => !fitsFull[i] && s.arm === "right-arm");
  if (leftArmIdx >= 0 && rightArmIdx >= 0 && extraCols >= 2) {
    edgeWindows[leftArmIdx] += 1;
    edgeWindows[rightArmIdx] += 1;
  }

  return slots.map((s, i) => ({
    maxFullBp: fitsFull[i] ? Math.max(10, s.lengthBp) : edgeWindows[i] * 2,
    edgeWindow: edgeWindows[i],
  }));
}

/**
 * Slices a fragment's paired bases for the top construct base strip.
 * Keeps long backbones/inserts filling their available slot width around the
 * junctions while reporting exact `hiddenBp` for the centered truncation badge.
 */
export function buildConstructBaseSegment(
  sequence: string,
  arm: "full" | "left-arm" | "right-arm",
  expanded: boolean,
  maxFullBp = 32,
  edgeWindow = 14,
): ConstructBaseSegment {
  const clean = sequence.toUpperCase();
  const len = clean.length;
  if (len === 0) {
    return {
      leadingTop: "",
      leadingBot: "",
      trailingTop: "",
      trailingBot: "",
      hiddenBp: 0,
    };
  }

  if (arm === "left-arm") {
    // Left arm of a circular split vector: show the 3' end approaching the first insert
    const showLen = expanded ? Math.ceil(len / 2) : Math.min(len, edgeWindow);
    const tail = clean.slice(-showLen);
    return {
      leadingTop: "",
      leadingBot: "",
      trailingTop: tail,
      trailingBot: complement(tail, false).toUpperCase(),
      hiddenBp: Math.max(0, len - showLen),
    };
  }

  if (arm === "right-arm") {
    // Right arm of a circular split vector: show the 5' start leaving the last insert
    const showLen = expanded ? Math.floor(len / 2) : Math.min(len, edgeWindow);
    const head = clean.slice(0, showLen);
    return {
      leadingTop: head,
      leadingBot: complement(head, false).toUpperCase(),
      trailingTop: "",
      trailingBot: "",
      hiddenBp: Math.max(0, len - showLen),
    };
  }

  // Full middle or linear fragment
  if (expanded || len <= maxFullBp) {
    return {
      leadingTop: clean,
      leadingBot: complement(clean, false).toUpperCase(),
      trailingTop: "",
      trailingBot: "",
      hiddenBp: 0,
    };
  }

  const head = clean.slice(0, edgeWindow);
  const tail = clean.slice(-edgeWindow);
  return {
    leadingTop: head,
    leadingBot: complement(head, false).toUpperCase(),
    trailingTop: tail,
    trailingBot: complement(tail, false).toUpperCase(),
    hiddenBp: Math.max(0, len - edgeWindow * 2),
  };
}
