import type { Construct, Feature } from "@pstash/bio-core";
import {
  type SequenceSelection,
  getLinearFeatureSpans,
  isFeatureTranslationShown,
  isTranslatableFeature,
} from "../canvas";

/**
 * A translation the context menu can remove or bring back:
 * - `manual`: a Sense/Antisense selection translation (removing it deletes it);
 * - `feature`: a feature's own translation (hiding it keeps the feature).
 */
export type TranslationTarget =
  | { kind: "manual"; feature: Feature }
  | { kind: "feature"; feature: Feature; shown: boolean };

const MAX_SELECTION_TARGETS = 6;

function selectionIntervals(sel: SequenceSelection, len: number): Array<[number, number]> {
  const wraps = sel.wrapsOrigin ?? sel.start > sel.end;
  if (!wraps) return [[sel.start, sel.end]];
  if (sel.start === sel.end) return [[0, len]];
  return [
    [sel.start, len],
    [0, sel.end],
  ];
}

function overlapsSelection(f: Feature, sel: SequenceSelection, len: number): boolean {
  const ranges = selectionIntervals(sel, len);
  return getLinearFeatureSpans(f, len).some((sp) =>
    ranges.some(([a, b]) => sp.start < b && a < sp.end),
  );
}

function featureTarget(f: Feature): TranslationTarget | null {
  if (!isTranslatableFeature(f)) return null;
  return { kind: "feature", feature: f, shown: isFeatureTranslationShown(f) };
}

/** The translation under the pointer: a manual translation or a construct feature. */
export function findHitTranslationTarget(
  construct: Construct,
  manualTranslations: readonly Feature[],
  hitFeature: Feature | null | undefined,
): TranslationTarget | null {
  if (!hitFeature) return null;
  const manual = manualTranslations.find((f) => f.id === hitFeature.id);
  if (manual) return { kind: "manual", feature: manual };
  // Use the live feature: the hit may carry a copy from the last paint.
  const live = construct.features.find((f) => f.id === hitFeature.id);
  return live ? featureTarget(live) : null;
}

/** Construct features with a translation (shown or hidden) that overlap the selection. */
export function findSelectionTranslationTargets(
  construct: Construct,
  selection: SequenceSelection | null,
  excludeId?: string,
): TranslationTarget[] {
  const len = construct.sequence.length;
  if (!selection || len <= 0) return [];
  const out: TranslationTarget[] = [];
  for (const f of construct.features) {
    if (f.id === excludeId || !overlapsSelection(f, selection, len)) continue;
    const target = featureTarget(f);
    if (target) out.push(target);
    if (out.length >= MAX_SELECTION_TARGETS) break;
  }
  return out;
}

/**
 * Returns the construct with one feature's translation shown or hidden,
 * or null when nothing would change.
 */
export function setFeatureTranslationShown(
  construct: Construct,
  featureId: string,
  shown: boolean,
): Construct | null {
  let changed = false;
  const features = construct.features.map((f) => {
    if (
      f.id !== featureId ||
      !isTranslatableFeature(f) ||
      isFeatureTranslationShown(f) === shown
    ) {
      return f;
    }
    changed = true;
    if (shown) {
      const { showTranslation: _hidden, ...rest } = f;
      return rest;
    }
    return { ...f, showTranslation: false };
  });
  return changed ? { ...construct, features } : null;
}
