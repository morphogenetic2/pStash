import { describe, expect, it } from "vitest";
import {
  cloneGibsonAssembly,
  createBaseConstruct,
  reverseComplement,
  type Construct,
  type Primer,
} from "@pstash/bio-core";
import {
  describeAttachmentPlan,
  describeUnresolvedFragments,
  planPrimerTemplateAttachments,
} from "./attach-primers-to-templates";

function makeDeterministicDna(len: number, seed: number): string {
  const bases = ["A", "C", "G", "T"];
  let s = seed >>> 0;
  let out = "";
  for (let i = 0; i < len; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out += bases[(s >>> 24) & 3];
  }
  return out;
}

/** The part of the oligo that actually anneals (the 5' Gibson tail does not). */
function annealingRegion(primer: Primer): string {
  return primer.sequence.slice(Math.max(0, primer.tailLength ?? 0));
}

/** What the template reads at the primer's recorded binding site, 5' -> 3'. */
function templateSiteSequence(template: Construct, primer: Primer): string {
  const seq = template.sequence;
  const slice =
    primer.end >= primer.start
      ? seq.slice(primer.start, primer.end)
      : seq.slice(primer.start) + seq.slice(0, primer.end);
  return primer.strand === 1 ? slice : reverseComplement(slice);
}

function buildTwoPartAssembly() {
  const backbone = createBaseConstruct({
    id: "backbone-1",
    name: "pET28a_Backbone",
    sequence: makeDeterministicDna(2400, 7),
    topology: "circular",
  });
  const donor = createBaseConstruct({
    id: "donor-1",
    name: "pDonor_eGFP",
    sequence: makeDeterministicDna(2000, 19),
    topology: "circular",
  });
  const result = cloneGibsonAssembly({
    parts: [
      { construct: backbone, label: "Backbone" },
      { construct: donor, start: 700, end: 1420, label: "eGFP" },
    ],
  });
  return { backbone, donor, result };
}

describe("planPrimerTemplateAttachments", () => {
  it("files every designed primer on the parent template it amplifies", () => {
    const { backbone, donor, result } = buildTwoPartAssembly();

    const plan = planPrimerTemplateAttachments(
      [backbone, donor],
      result.primers,
      result.primerSpecificity,
      { sourceLabel: "pGib_Product Gibson assembly" },
    );

    expect(plan.attachedCount).toBe(4);
    expect(plan.skippedCount).toBe(0);
    expect(plan.unresolved).toEqual([]);
    expect(plan.plans).toHaveLength(2);

    const backbonePlan = plan.plans.find((p) => p.constructId === "backbone-1");
    const donorPlan = plan.plans.find((p) => p.constructId === "donor-1");
    expect(backbonePlan?.added.map((p) => p.name)).toEqual([
      "Backbone_Gib_F",
      "Backbone_Gib_R",
    ]);
    expect(donorPlan?.added.map((p) => p.name)).toEqual(["eGFP_Gib_F", "eGFP_Gib_R"]);

    // The originals are left untouched; only the returned copies carry primers.
    expect(donor.primers).toHaveLength(0);
    expect(donorPlan!.updated.primers).toHaveLength(2);
  });

  it("records binding sites that match the template sequence on both strands", () => {
    const { backbone, donor, result } = buildTwoPartAssembly();
    const plan = planPrimerTemplateAttachments(
      [backbone, donor],
      result.primers,
      result.primerSpecificity,
    );

    for (const entry of plan.plans) {
      for (const attached of entry.added) {
        expect(templateSiteSequence(entry.updated, attached)).toBe(
          annealingRegion(attached),
        );
      }
    }

    // Each pair is one forward and one reverse primer.
    const donorPlan = plan.plans.find((p) => p.constructId === "donor-1")!;
    expect(donorPlan.added.map((p) => p.strand).sort()).toEqual([-1, 1]);
  });

  it("keeps the full oligo with its tail so the 5' overhang still renders", () => {
    const { backbone, donor, result } = buildTwoPartAssembly();
    const plan = planPrimerTemplateAttachments(
      [backbone, donor],
      result.primers,
      result.primerSpecificity,
    );
    const attached = plan.plans.flatMap((p) => p.added);
    const tailed = attached.filter((p) => (p.tailLength ?? 0) > 0);
    expect(tailed.length).toBeGreaterThan(0);

    for (const primer of tailed) {
      const designed = result.primers.find((p) => p.name === primer.name)!;
      expect(primer.sequence).toBe(designed.sequence);
      expect(primer.tailLength).toBe(designed.tailLength);
      // The recorded site covers the annealing part only, not the tail.
      const siteLength =
        primer.end >= primer.start
          ? primer.end - primer.start
          : primer.end + designed.sequence.length - primer.start;
      expect(siteLength).toBeLessThan(primer.sequence.length);
    }
  });

  it("notes the source assembly and any off-target sites on this template", () => {
    const { backbone, donor, result } = buildTwoPartAssembly();
    const plan = planPrimerTemplateAttachments(
      [backbone, donor],
      result.primers,
      result.primerSpecificity,
      { sourceLabel: "pGib_Product Gibson assembly" },
    );
    for (const primer of plan.plans.flatMap((p) => p.added)) {
      expect(primer.notes).toContain("Attached from pGib_Product Gibson assembly");
    }

    const specs = result.primerSpecificity!.map((s) => ({
      ...s,
      offTargetSites: [
        { start: 10, end: 30, strand: 1 as const, matchLength: 20, mismatches: 1, annealingTm: 52 },
      ],
    }));
    const flagged = planPrimerTemplateAttachments(
      [backbone, donor],
      result.primers,
      specs,
    );
    // Mispriming is documented, never a reason to skip the primer.
    expect(flagged.attachedCount).toBe(4);
    for (const primer of flagged.plans.flatMap((p) => p.added)) {
      expect(primer.notes).toContain("1 off-target site on this template");
    }
  });

  it("does not file the same primer twice on re-assembly", () => {
    const { backbone, donor, result } = buildTwoPartAssembly();
    const first = planPrimerTemplateAttachments(
      [backbone, donor],
      result.primers,
      result.primerSpecificity,
    );
    const afterFirst = first.plans.map((p) => p.updated);

    const second = planPrimerTemplateAttachments(
      afterFirst,
      result.primers,
      result.primerSpecificity,
    );
    expect(second.attachedCount).toBe(0);
    expect(second.skippedCount).toBe(4);
    expect(second.plans.every((p) => p.added.length === 0)).toBe(true);
  });

  it("sends the vector primers to the vector plasmid and the insert primers to the insert plasmid", () => {
    // The shape of a real job: a backbone amplified as a span that wraps the
    // origin, and an insert amplified from a second plasmid.
    const vectorPlasmid = createBaseConstruct({
      id: "vec",
      name: "pET28a-eGFP",
      sequence: makeDeterministicDna(6052, 7),
      topology: "circular",
    });
    const donor = createBaseConstruct({
      id: "donor",
      name: "pX330-Cas9",
      sequence: makeDeterministicDna(8506, 21),
      topology: "circular",
    });
    const result = cloneGibsonAssembly({
      parts: [
        { construct: vectorPlasmid, start: 5850, end: 5070, label: "pET28a-eGFP_vector" },
        { construct: donor, start: 807, end: 5079, label: "SpCas9" },
      ],
    });

    const plan = planPrimerTemplateAttachments(
      [vectorPlasmid, donor],
      result.primers,
      result.primerSpecificity,
    );

    expect(plan.attachedCount).toBe(4);
    expect(plan.unresolved).toEqual([]);
    const onVector = plan.plans.find((p) => p.constructId === "vec")!;
    const onDonor = plan.plans.find((p) => p.constructId === "donor")!;
    expect(onVector.added.map((p) => p.name)).toEqual([
      "pET28a-eGFP_vector_Gib_F",
      "pET28a-eGFP_vector_Gib_R",
    ]);
    expect(onDonor.added.map((p) => p.name)).toEqual(["SpCas9_Gib_F", "SpCas9_Gib_R"]);
    // No cross-filing: the insert's primers never land on the backbone.
    for (const entry of plan.plans) {
      for (const primer of entry.added) {
        expect(templateSiteSequence(entry.updated, primer)).toBe(annealingRegion(primer));
      }
    }
    expect(describeAttachmentPlan(plan)).toBe("2 → pET28a-eGFP · 2 → pX330-Cas9");
  });

  it("files primers on the real plasmid when the fragment was amplified from a derived copy", () => {
    // A spliced multi-exon feature is amplified from a derived construct, so
    // the audit's template is not the plasmid sitting in the workspace.
    const backbone = createBaseConstruct({
      id: "bb",
      name: "pBackbone",
      sequence: makeDeterministicDna(2600, 4),
      topology: "circular",
    });
    const parent = createBaseConstruct({
      id: "parent-plasmid",
      name: "pGenomic",
      sequence: makeDeterministicDna(4000, 31),
      topology: "circular",
    });
    // What resolveFeatureCloningPart builds for a multi-exon feature: exon 1
    // and exon 2 spliced together, as a construct of its own.
    const spliced = createBaseConstruct({
      id: "parent-plasmid__feat",
      name: "Spliced_CDS",
      sequence: parent.sequence.slice(500, 1100) + parent.sequence.slice(1600, 2200),
      topology: "linear",
    });
    const result = cloneGibsonAssembly({
      parts: [
        { construct: backbone, label: "Backbone" },
        { construct: spliced, label: "Spliced" },
      ],
    });

    const withoutMap = planPrimerTemplateAttachments(
      [backbone, parent],
      result.primers,
      result.primerSpecificity,
    );
    // The derived copy is not in the workspace, so this fragment is reported.
    expect(withoutMap.unresolved).toEqual([
      { partLabel: "Spliced", reason: "no-template" },
    ]);

    const plan = planPrimerTemplateAttachments(
      [backbone, parent],
      result.primers,
      result.primerSpecificity,
      { templateIdByPartLabel: { Spliced: "parent-plasmid" } },
    );
    expect(plan.attachedCount).toBe(4);
    expect(plan.unresolved).toEqual([]);

    const onParent = plan.plans.find((p) => p.constructId === "parent-plasmid")!;
    expect(onParent.added).toHaveLength(2);
    // Located on the real plasmid: exon 1's start and exon 2's end.
    for (const primer of onParent.added) {
      expect(templateSiteSequence(onParent.updated, primer)).toBe(
        annealingRegion(primer),
      );
    }
    expect(onParent.added.find((p) => p.strand === 1)!.start).toBe(500);
    expect(onParent.added.find((p) => p.strand === -1)!.end).toBe(2200);
  });

  it("reports a fragment whose primers do not match the plasmid it claims to come from", () => {
    const backbone = createBaseConstruct({
      id: "bb2",
      name: "pBackbone",
      sequence: makeDeterministicDna(2600, 12),
      topology: "circular",
    });
    const unrelated = createBaseConstruct({
      id: "unrelated",
      name: "pUnrelated",
      sequence: makeDeterministicDna(3000, 91),
      topology: "circular",
    });
    const pasted = createBaseConstruct({
      id: "pasted",
      name: "Pasted",
      sequence: makeDeterministicDna(700, 55),
      topology: "linear",
    });
    const result = cloneGibsonAssembly({
      parts: [
        { construct: backbone, label: "Backbone" },
        { construct: pasted, label: "Synth" },
      ],
    });

    const plan = planPrimerTemplateAttachments(
      [backbone, unrelated],
      result.primers,
      result.primerSpecificity,
      { templateIdByPartLabel: { Synth: "unrelated" } },
    );
    expect(plan.attachedCount).toBe(2);
    expect(plan.unresolved).toEqual([
      { partLabel: "Synth", reason: "no-binding-site" },
    ]);
    expect(describeUnresolvedFragments(plan)).toBe(
      "Synth: primer does not match the plasmid exactly",
    );
  });

  it("skips fragments pasted as raw sequence, which have no parent template", () => {
    const backbone = createBaseConstruct({
      id: "backbone-2",
      name: "pBackbone",
      sequence: makeDeterministicDna(2400, 5),
      topology: "circular",
    });
    const pasted = createBaseConstruct({
      id: "not-in-workspace",
      name: "Synthetic_Fragment",
      sequence: makeDeterministicDna(600, 77),
      topology: "linear",
    });
    const result = cloneGibsonAssembly({
      parts: [
        { construct: backbone, label: "Backbone" },
        { construct: pasted, label: "Synth" },
      ],
    });

    const plan = planPrimerTemplateAttachments(
      [backbone],
      result.primers,
      result.primerSpecificity,
    );
    expect(plan.attachedCount).toBe(2);
    expect(plan.plans).toHaveLength(1);
    expect(plan.unresolved).toEqual([{ partLabel: "Synth", reason: "no-template" }]);
    expect(describeUnresolvedFragments(plan)).toBe("Synth: no plasmid in the workspace");
  });

  it("ends a whole-plasmid primer at the origin, not at 0", () => {
    // Amplifying an entire circular construct puts the reverse primer's
    // annealing site flush against the origin.
    const whole = createBaseConstruct({
      id: "whole-1",
      name: "pWhole",
      sequence: makeDeterministicDna(3000, 3),
      topology: "circular",
    });
    const insert = createBaseConstruct({
      id: "insert-1",
      name: "pInsert",
      sequence: makeDeterministicDna(1500, 8),
      topology: "circular",
    });
    const result = cloneGibsonAssembly({
      parts: [
        { construct: whole, label: "Whole" },
        { construct: insert, start: 200, end: 800, label: "Insert" },
      ],
    });

    const plan = planPrimerTemplateAttachments(
      [whole, insert],
      result.primers,
      result.primerSpecificity,
    );
    const wholePlan = plan.plans.find((p) => p.constructId === "whole-1")!;
    const reverse = wholePlan.added.find((p) => p.strand === -1)!;

    expect(reverse.end).toBe(whole.sequence.length);
    expect(reverse.end).toBeGreaterThan(reverse.start);
    // Still the right bases, read on the reverse strand.
    expect(templateSiteSequence(wholePlan.updated, reverse)).toBe(
      annealingRegion(reverse),
    );
  });

  it("stores a site that runs past the origin as a wrapped span", () => {
    const len = 2000;
    const template = createBaseConstruct({
      id: "wrap-1",
      name: "pWrap",
      sequence: makeDeterministicDna(len, 13),
      topology: "circular",
    });
    const primer: Primer = {
      id: "primer-wrap",
      name: "Wrap_Gib_F",
      sequence: `${"ACGTACGTAC"}${template.sequence.slice(len - 15)}${template.sequence.slice(0, 5)}`,
      start: 0,
      end: 20,
      strand: 1,
      tailLength: 10,
    };
    const plan = planPrimerTemplateAttachments(
      [template],
      [primer],
      [
        {
          primerName: "Wrap_Gib_F",
          partLabel: "Wrap",
          templateName: "pWrap",
          templateConstructId: "wrap-1",
          totalBindingSites: 1,
          intendedStart: len - 15,
          intendedStrand: 1,
          offTargetSites: [],
          spuriousAmpliconSizesBp: [],
        },
      ],
    );

    const attached = plan.plans[0].added[0];
    expect(attached.start).toBe(len - 15);
    expect(attached.end).toBe(5);
    expect(templateSiteSequence(plan.plans[0].updated, attached)).toBe(
      annealingRegion(attached),
    );
  });

  it("returns nothing to do when there is no specificity audit", () => {
    const { backbone, donor, result } = buildTwoPartAssembly();
    const plan = planPrimerTemplateAttachments([backbone, donor], result.primers, undefined);
    expect(plan.plans).toEqual([]);
    expect(plan.attachedCount).toBe(0);
    expect(describeAttachmentPlan(plan)).toBeNull();
  });
});

describe("describeAttachmentPlan", () => {
  it("names the templates the primers landed on", () => {
    const { backbone, donor, result } = buildTwoPartAssembly();
    const plan = planPrimerTemplateAttachments(
      [backbone, donor],
      result.primers,
      result.primerSpecificity,
    );
    expect(describeAttachmentPlan(plan)).toBe("2 → pET28a_Backbone · 2 → pDonor_eGFP");
  });
});
