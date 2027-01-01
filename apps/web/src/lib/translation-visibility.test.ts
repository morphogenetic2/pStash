import { describe, expect, it } from "vitest";
import type { Construct, Feature } from "@pstash/bio-core";
import { useWorkbenchStore } from "../store/workbench-store";
import { buildCdsIntervals, computeCdsRowCodons } from "../canvas/SequenceCanvas";
import {
  findHitTranslationTarget,
  findSelectionTranslationTargets,
  setFeatureTranslationShown,
} from "./translation-visibility";

function feat(id: string, start: number, end: number, overrides: Partial<Feature> = {}): Feature {
  return {
    id,
    name: id,
    type: "CDS",
    segments: [{ start, end }],
    strand: 1,
    color: "#22c55e",
    ...overrides,
  };
}

// 30 bp: ATG GCC AAA ... (10 codons)
const SEQ = "ATGGCCAAAGGGTTTCCCAAAGGGTTTTAA";

function makeConstruct(features: Feature[]): Construct {
  const base = useWorkbenchStore.getState().constructs[0];
  return { ...base, sequence: SEQ, topology: "linear", features, primers: [], alignments: [] };
}

describe("hiding a feature's translation", () => {
  it("drops hidden features from the sequence view's translation intervals", () => {
    const shown = feat("shown", 0, 15);
    const hidden = feat("hidden", 15, 30, { showTranslation: false });
    const intervals = buildCdsIntervals([shown, hidden], "linear", SEQ.length);
    expect(intervals.map((i) => i.feature.id)).toEqual(["shown"]);
  });

  it("tags every codon with the feature it was read from", () => {
    const a = feat("a", 0, 15);
    const intervals = buildCdsIntervals([a], "linear", SEQ.length);
    const codons = computeCdsRowCodons(intervals, SEQ, SEQ.length, 0, SEQ.length);
    expect(codons).toHaveLength(5);
    expect(codons.every((c) => c.feature.id === "a")).toBe(true);
  });

  it("hides and shows a translation, and leaves non-coding features alone", () => {
    const c = makeConstruct([feat("cds", 0, 15), feat("prom", 15, 30, { type: "promoter" })]);

    const hidden = setFeatureTranslationShown(c, "cds", false);
    expect(hidden?.features[0].showTranslation).toBe(false);
    expect(setFeatureTranslationShown(hidden!, "cds", false)).toBeNull();

    const shownAgain = setFeatureTranslationShown(hidden!, "cds", true);
    expect(shownAgain?.features[0]).not.toHaveProperty("showTranslation");

    expect(setFeatureTranslationShown(c, "prom", false)).toBeNull();
    expect(setFeatureTranslationShown(c, "missing", false)).toBeNull();
  });
});

describe("finding translations for the context menu", () => {
  const manual = feat("manual-tr-3-9-1", 3, 9, { name: "Selection (Sense +)" });

  it("resolves the right-clicked translation to a manual one or a live feature", () => {
    const c = makeConstruct([feat("cds", 0, 15, { showTranslation: false })]);
    expect(findHitTranslationTarget(c, [manual], manual)).toEqual({ kind: "manual", feature: manual });
    // A stale copy from the last paint still resolves to the live, hidden feature
    expect(findHitTranslationTarget(c, [], feat("cds", 0, 15))).toMatchObject({
      kind: "feature",
      shown: false,
    });
    expect(findHitTranslationTarget(c, [], null)).toBeNull();
    const promoter = makeConstruct([feat("prom", 0, 15, { type: "promoter" })]);
    expect(findHitTranslationTarget(promoter, [], promoter.features[0])).toBeNull();
  });

  it("lists translated features overlapping the selection, including wrapped ones", () => {
    const c = makeConstruct([
      feat("left", 0, 6),
      feat("mid", 9, 18, { showTranslation: false }),
      feat("right", 24, 30),
      feat("prom", 9, 18, { type: "promoter" }),
    ]);
    const ids = (sel: Parameters<typeof findSelectionTranslationTargets>[1], ex?: string) =>
      findSelectionTranslationTargets(c, sel, ex).map((t) => t.feature.id);

    expect(ids({ start: 10, end: 12, wrapsOrigin: false })).toEqual(["mid"]);
    expect(ids({ start: 6, end: 24, wrapsOrigin: false })).toEqual(["mid"]);
    expect(ids({ start: 27, end: 3, wrapsOrigin: true })).toEqual(["left", "right"]);
    expect(ids({ start: 0, end: 30, wrapsOrigin: false }, "left")).toEqual(["mid", "right"]);
    expect(ids(null)).toEqual([]);
  });
});

describe("store: removing one manual translation", () => {
  it("removes only that translation and is undoable", () => {
    const cid = useWorkbenchStore.getState().constructs[0].id;
    useWorkbenchStore.setState({
      activeConstructId: cid,
      manualTranslationsByConstruct: {},
      undoStack: [],
      redoStack: [],
    });
    const s = useWorkbenchStore.getState();
    s.addManualTranslation(cid, feat("manual-tr-0-9-1", 0, 9));
    s.addManualTranslation(cid, feat("manual-tr-12-21-1", 12, 21));

    useWorkbenchStore.getState().removeManualTranslation(cid, "manual-tr-0-9-1");
    expect(
      useWorkbenchStore.getState().manualTranslationsByConstruct[cid].map((f) => f.id),
    ).toEqual(["manual-tr-12-21-1"]);

    useWorkbenchStore.getState().undo();
    expect(useWorkbenchStore.getState().manualTranslationsByConstruct[cid]).toHaveLength(2);

    const before = useWorkbenchStore.getState().undoStack.length;
    useWorkbenchStore.getState().removeManualTranslation(cid, "not-there");
    expect(useWorkbenchStore.getState().undoStack).toHaveLength(before);
  });

  it("hides a construct feature's translation through updateConstruct, undoably", () => {
    const construct = useWorkbenchStore.getState().constructs[0];
    const target = construct.features.find((f) => f.type === "CDS");
    expect(target).toBeDefined();
    useWorkbenchStore.setState({ activeConstructId: construct.id, undoStack: [], redoStack: [] });

    const next = setFeatureTranslationShown(construct, target!.id, false)!;
    useWorkbenchStore.getState().updateConstruct(next, `Hide translation of ${target!.name}`);
    const live = () =>
      useWorkbenchStore
        .getState()
        .constructs.find((c) => c.id === construct.id)!
        .features.find((f) => f.id === target!.id)!;
    expect(live().showTranslation).toBe(false);

    useWorkbenchStore.getState().undo();
    expect(live().showTranslation).toBeUndefined();
  });
});
