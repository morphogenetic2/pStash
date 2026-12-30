import { describe, expect, it } from "vitest";
import type { Feature } from "@pstash/bio-core";
import { useWorkbenchStore } from "./workbench-store";
import { buildCdsIntervals, computeCdsRowCodons } from "../canvas/SequenceCanvas";

function makeManualCds(
  id: string,
  start: number,
  end: number,
  strand: 1 | -1,
): Feature {
  return {
    id,
    name: `Selection (${strand === 1 ? "Sense +" : "Antisense −"})`,
    type: "CDS",
    segments: [{ start, end }],
    strand,
    color: strand === 1 ? "#6366F1" : "#8B5CF6",
  };
}

describe("manual translations: Sense/Antisense replacement & global undo/redo", () => {
  it("replaces overlapping manual translations on Sense -> Antisense switch and supports global undo/redo", () => {
    const store = useWorkbenchStore.getState();
    const construct = store.constructs[0];
    expect(construct).toBeDefined();
    const cid = construct.id;

    // Reset manual translations & undo stacks cleanly
    useWorkbenchStore.setState({
      activeConstructId: cid,
      manualTranslationsByConstruct: {},
      undoStack: [],
      redoStack: [],
    });

    // 1. Translate selection Sense (+)
    const senseFeat = makeManualCds("manual-tr-10-25-1", 10, 25, 1);
    useWorkbenchStore.getState().addManualTranslation(cid, senseFeat);
    expect(useWorkbenchStore.getState().manualTranslationsByConstruct[cid]).toHaveLength(1);
    expect(useWorkbenchStore.getState().manualTranslationsByConstruct[cid][0].strand).toBe(1);
    expect(useWorkbenchStore.getState().undoStack).toHaveLength(1);

    // 2. Switch same region to Antisense (-) -> must REPLACE Sense, not stack both!
    const antiFeat = makeManualCds("manual-tr-10-25--1", 10, 25, -1);
    useWorkbenchStore.getState().addManualTranslation(cid, antiFeat);
    const afterSwitch = useWorkbenchStore.getState().manualTranslationsByConstruct[cid];
    expect(afterSwitch).toHaveLength(1);
    expect(afterSwitch[0].strand).toBe(-1);
    expect(useWorkbenchStore.getState().undoStack).toHaveLength(2);

    // 3. Global Undo reverts Antisense -> Sense
    useWorkbenchStore.getState().undo();
    const afterUndo1 = useWorkbenchStore.getState().manualTranslationsByConstruct[cid];
    expect(afterUndo1).toHaveLength(1);
    expect(afterUndo1[0].strand).toBe(1);

    // 4. Second Global Undo removes the manual translation completely
    useWorkbenchStore.getState().undo();
    expect(useWorkbenchStore.getState().manualTranslationsByConstruct[cid]).toHaveLength(0);

    // 5. Global Redo restores Sense, then Antisense
    useWorkbenchStore.getState().redo();
    expect(useWorkbenchStore.getState().manualTranslationsByConstruct[cid][0].strand).toBe(1);
    useWorkbenchStore.getState().redo();
    expect(useWorkbenchStore.getState().manualTranslationsByConstruct[cid][0].strand).toBe(-1);

    // 6. Clearing manual translations is also globally undoable
    useWorkbenchStore.getState().clearManualTranslations(cid);
    expect(useWorkbenchStore.getState().manualTranslationsByConstruct[cid]).toHaveLength(0);
    useWorkbenchStore.getState().undo();
    expect(useWorkbenchStore.getState().manualTranslationsByConstruct[cid]).toHaveLength(1);
    expect(useWorkbenchStore.getState().manualTranslationsByConstruct[cid][0].strand).toBe(-1);
  });

  it("prevents overlapping codon letters when a manual translation supersedes an annotated CDS", () => {
    // 15 bp sequence: TCC ACC TGA TCC ACC
    // Sense (+): S T * S T
    // Antisense (-): G G S G G
    const seq = "TCCACCTGATCCACC";
    const annotatedSense: Feature = makeManualCds("cds-sense", 0, 15, 1);
    const manualAntisense: Feature = makeManualCds("manual-anti", 0, 15, -1);

    const intervals = buildCdsIntervals(
      [annotatedSense, manualAntisense],
      "linear",
      seq.length,
    );
    const codons = computeCdsRowCodons(intervals, seq, seq.length, 0, seq.length);

    // Exactly 5 codons (not 10!), all from the overriding manual Antisense translation
    expect(codons).toHaveLength(5);
    expect(codons.every((c) => c.reverse)).toBe(true);
    expect(codons.map((c) => c.aminoAcid.one).join("")).toBe("GGSGG");
  });
});
