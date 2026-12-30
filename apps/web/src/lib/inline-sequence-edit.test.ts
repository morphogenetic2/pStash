import { describe, expect, it } from "vitest";
import { createBaseConstruct } from "@pstash/bio-core";
import { PET28A_EGFP_CONSTRUCT } from "@pstash/bio-core/fixtures";
import { useWorkbenchStore } from "../store/workbench-store";
import {
  applyDirectEditKeyToDraft,
  applyPasteToDraft,
  buildStagedPreview,
  cleanInlineSequenceInput,
  computeActionBarPosition,
  computeSpanLength,
} from "./inline-sequence-edit";

const MOCK_CONSTRUCT = createBaseConstruct({
  id: "test-c1",
  name: "Test Plasmid",
  sequence: "ATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTG",
  topology: "circular",
  moleculeType: "dsDNA",
});

describe("inline-sequence-edit (live canvas staging)", () => {
  it("accumulates typed bases into an inline insert box and shrinks on Backspace", () => {
    let draft = applyDirectEditKeyToDraft(
      null,
      { kind: "type", base: "G" },
      MOCK_CONSTRUCT,
      null,
      6,
    );
    expect(draft).toEqual({
      mode: "insert",
      start: 6,
      end: 6,
      wrapsOrigin: false,
      sequence: "G",
    });

    draft = applyDirectEditKeyToDraft(
      draft,
      { kind: "type", base: "A" },
      MOCK_CONSTRUCT,
      null,
      7,
    );
    draft = applyDirectEditKeyToDraft(
      draft,
      { kind: "type", base: "A" },
      MOCK_CONSTRUCT,
      null,
      8,
    );
    expect(draft?.sequence).toBe("GAA");

    // Backspace removes the last staged base
    draft = applyDirectEditKeyToDraft(draft, { kind: "backspace" }, MOCK_CONSTRUCT, null, 9);
    expect(draft?.sequence).toBe("GA");

    // Backspacing all staged bases exits staging cleanly
    draft = applyDirectEditKeyToDraft(draft, { kind: "backspace" }, MOCK_CONSTRUCT, null, 8);
    draft = applyDirectEditKeyToDraft(draft, { kind: "backspace" }, MOCK_CONSTRUCT, null, 7);
    expect(draft).toBeNull();
  });

  it("stages deletion strikethrough for selection and extends on repeated Backspace/Delete", () => {
    // Select 15 bp -> Backspace stages deletion of exact range
    const selDraft = applyDirectEditKeyToDraft(
      null,
      { kind: "backspace" },
      MOCK_CONSTRUCT,
      { start: 3, end: 18, wrapsOrigin: false },
      null,
    );
    expect(selDraft).toEqual({
      mode: "delete",
      start: 3,
      end: 18,
      wrapsOrigin: false,
      sequence: "",
    });

    // At caret 10 -> Backspace strikes bp 9; second Backspace extends to 8..10; Delete extends to 8..11
    let caretDel = applyDirectEditKeyToDraft(
      null,
      { kind: "backspace" },
      MOCK_CONSTRUCT,
      null,
      10,
    );
    expect(caretDel?.start).toBe(9);
    expect(caretDel?.end).toBe(10);

    caretDel = applyDirectEditKeyToDraft(caretDel, { kind: "backspace" }, MOCK_CONSTRUCT, null, 10);
    expect(caretDel?.start).toBe(8);
    expect(caretDel?.end).toBe(10);

    caretDel = applyDirectEditKeyToDraft(caretDel, { kind: "delete" }, MOCK_CONSTRUCT, null, 10);
    expect(caretDel?.start).toBe(8);
    expect(caretDel?.end).toBe(11);

    // Edge bounds return null when nothing to delete
    expect(
      applyDirectEditKeyToDraft(null, { kind: "backspace" }, MOCK_CONSTRUCT, null, 0),
    ).toBeNull();
    expect(
      applyDirectEditKeyToDraft(
        null,
        { kind: "delete" },
        MOCK_CONSTRUCT,
        null,
        MOCK_CONSTRUCT.sequence.length,
      ),
    ).toBeNull();
  });

  it("builds a live preview construct for insert/replace and preserves original construct for delete", () => {
    const insertPreview = buildStagedPreview(MOCK_CONSTRUCT, [], {
      mode: "insert",
      start: 3,
      end: 3,
      wrapsOrigin: false,
      sequence: "GAATTC",
    });
    expect(insertPreview.construct.sequence.slice(0, 12)).toBe("ATGGAATTCGTG");
    expect(insertPreview.visual).toEqual({
      mode: "insert",
      start: 3,
      end: 9,
      wrapsOrigin: false,
    });
    expect(insertPreview.leadingBp).toBe(3);
    expect(insertPreview.caretBp).toBe(9);

    const deletePreview = buildStagedPreview(MOCK_CONSTRUCT, [], {
      mode: "delete",
      start: 3,
      end: 9,
      wrapsOrigin: false,
      sequence: "",
    });
    expect(deletePreview.construct.sequence).toBe(MOCK_CONSTRUCT.sequence);
    expect(deletePreview.visual.mode).toBe("delete");
    expect(deletePreview.leadingBp).toBe(3);
    expect(deletePreview.caretBp).toBeNull();
  });

  it("cleans DNA/RNA input and computes origin-wrapping span lengths", () => {
    expect(cleanInlineSequenceInput("atg c123!g", "dsDNA")).toEqual({
      sequence: "ATGCG",
      ignoredCount: 5,
    });
    expect(cleanInlineSequenceInput("atgu", "RNA").sequence).toBe("AUGU");
    expect(computeSpanLength(48, 44, 4, true)).toBe(8);
  });

  it("anchors the compact OK/Cancel bar below the leading base and flips above near viewport bottom", () => {
    const below = computeActionBarPosition(
      { x: 300, y: 200, height: 36 },
      210,
      36,
      1280,
      800,
    );
    expect(below.placement).toBe("below");
    expect(below.top).toBe(242);

    const above = computeActionBarPosition(
      { x: 300, y: 760, height: 36 },
      210,
      36,
      1280,
      800,
    );
    expect(above.placement).toBe("above");
    expect(above.top).toBe(718);
  });

  it("commits staged insert and delete edits through workbench store on PET28A_EGFP", () => {
    const store = useWorkbenchStore.getState();
    store.addConstruct(PET28A_EGFP_CONSTRUCT, true);
    const id = useWorkbenchStore.getState().activeConstructId!;
    const before = useWorkbenchStore.getState().constructs.find((c) => c.id === id)!;
    const lenBefore = before.sequence.length;

    useWorkbenchStore.getState().editActiveSequence("insert", 100, 100, "GAATTC", {
      silentToast: false,
      warnOnCdsImpact: true,
      preserveCaret: true,
    });
    const afterIns = useWorkbenchStore.getState().constructs.find((c) => c.id === id)!;
    expect(afterIns.sequence.length).toBe(lenBefore + 6);
    expect(afterIns.sequence.slice(100, 106)).toBe("GAATTC");

    useWorkbenchStore.getState().editActiveSequence("delete", 100, 106, "", {
      silentToast: false,
      warnOnCdsImpact: true,
      preserveCaret: true,
    });
    const afterDel = useWorkbenchStore.getState().constructs.find((c) => c.id === id)!;
    expect(afterDel.sequence.length).toBe(lenBefore);
  });

  it("appends pasted DNA into active insert/replace drafts and converts delete drafts into replace", () => {
    const ins = applyPasteToDraft(
      { mode: "insert", start: 6, end: 6, wrapsOrigin: false, sequence: "ATG" },
      ">linker\n5'-gaa ttc-3'",
      "dsDNA",
    );
    expect(ins?.mode).toBe("insert");
    expect(ins?.sequence).toBe("ATGGAATTC");

    const delToRep = applyPasteToDraft(
      { mode: "delete", start: 3, end: 9, wrapsOrigin: false, sequence: "" },
      "cccggg",
      "dsDNA",
    );
    expect(delToRep?.mode).toBe("replace");
    expect(delToRep?.sequence).toBe("CCCGGG");

    // Non-DNA garbage leaves draft untouched
    const unchanged = applyPasteToDraft(ins, "12345!!!", "dsDNA");
    expect(unchanged?.sequence).toBe("ATGGAATTC");
  });
});
