import { describe, expect, it } from "vitest";
import { createBaseConstruct } from "../parsers/utils";
import { cloneGibsonAssembly } from "./gibson";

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

describe("Gibson full-template primer specificity & mispriming audit", () => {
  it("detects secondary binding sites located OUTSIDE the sliced insert on the original parent plasmid", () => {
    // 32-bp repeated promoter/tag junction that appears BOTH at the start of our sliced insert
    // AND 600 bp upstream elsewhere on the donor plasmid!
    const repeatMotif = "GCTAGCATGGTGAGCAAGGGCGAGGAGCTGTT";
    const insertStart = 900;
    const insertBody = repeatMotif + makeDeterministicDna(420, 42);
    const insertEnd = insertStart + insertBody.length;

    // Place an identical copy of `repeatMotif` at bp 200 (outside [900..1352)!)
    const donorSeq =
      makeDeterministicDna(200, 11) +
      repeatMotif +
      makeDeterministicDna(insertStart - 200 - repeatMotif.length, 22) +
      insertBody +
      makeDeterministicDna(500, 33);

    const donorPlasmid = createBaseConstruct({
      id: "donor-with-repeat",
      name: "pDonor_Repeat",
      sequence: donorSeq,
      topology: "circular",
    });

    const destBackbone = createBaseConstruct({
      id: "dest-clean",
      name: "pDest_Clean",
      sequence: makeDeterministicDna(1600, 99),
      topology: "circular",
    });

    const res = cloneGibsonAssembly({
      parts: [
        { construct: destBackbone, label: "Backbone" },
        {
          construct: donorPlasmid,
          start: insertStart,
          end: insertEnd,
          label: "Insert",
        },
      ],
    });

    expect(res.primerSpecificity).toBeDefined();
    expect(res.primerSpecificity).toHaveLength(4);

    const insertFwdSpec = res.primerSpecificity!.find(
      (s) => s.primerName === "Insert_Gib_F",
    );
    expect(insertFwdSpec).toBeDefined();
    expect(insertFwdSpec!.templateName).toBe("pDonor_Repeat");
    expect(insertFwdSpec!.totalBindingSites).toBeGreaterThanOrEqual(2);
    expect(insertFwdSpec!.offTargetSites.length).toBeGreaterThanOrEqual(1);
    // The secondary site at ~200 bp (outside the sliced insert!) must be caught
    expect(
      insertFwdSpec!.offTargetSites.some(
        (h) => h.start >= 195 && h.start <= 220 && h.strand === 1,
      ),
    ).toBe(true);
    // Because the secondary +1 site at ~200 bp converges with the -1 Insert_Gib_R at ~1352 bp,
    // a spurious ~1,152 bp PCR amplicon is predicted!
    expect(insertFwdSpec!.spuriousAmpliconSizesBp.length).toBeGreaterThanOrEqual(1);
    expect(
      insertFwdSpec!.spuriousAmpliconSizesBp.some((sz) => sz >= 1100 && sz <= 1200),
    ).toBe(true);

    // Clear human-readable warning emitted
    expect(
      res.warnings.some(
        (w) =>
          w.includes("Insert_Gib_F") &&
          w.includes("pDonor_Repeat") &&
          w.includes("off-target"),
      ),
    ).toBe(true);

    // Clean backbone primers should report 1 unique site (0 off-targets)
    const backboneFwdSpec = res.primerSpecificity!.find(
      (s) => s.primerName === "Backbone_Gib_F",
    );
    expect(backboneFwdSpec!.offTargetSites).toHaveLength(0);
    expect(backboneFwdSpec!.totalBindingSites).toBe(1);
  });
});
