import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  autoAnnotateConstruct,
  createBaseConstruct,
  parseFeaturePack,
  reverseComplement,
} from "@pstash/bio-core";
import { PET28A_EGFP_CONSTRUCT } from "@pstash/bio-core/fixtures";
import { transferFeaturesFromConstruct } from "./feature-import";

describe("feature-import", () => {
  it("transfers features from a reference plasmid onto a rotated, reverse-complemented Plasmidsaurus read with a SNP", () => {
    const refSeq = PET28A_EGFP_CONSTRUCT.sequence;
    // Simulate Plasmidsaurus whole-plasmid FASTA: rotated by 1,234 bp, reverse-complemented, with 1 SNP
    const rot = 1234;
    const rotated = refSeq.slice(rot) + refSeq.slice(0, rot);
    const rcChars = reverseComplement(rotated, false).split("");
    rcChars[500] = rcChars[500] === "A" ? "G" : "A";

    const unannotatedSequencing = createBaseConstruct({
      id: "seq-clone-1",
      name: "clone1_plasmidsaurus",
      sequence: rcChars.join(""),
      topology: "circular",
    });

    const result = transferFeaturesFromConstruct(
      unannotatedSequencing,
      PET28A_EGFP_CONSTRUCT,
      { minIdentity: 0.95 },
    );

    expect(result.sourceFeatureCount).toBeGreaterThan(5);
    expect(result.newFeatures.length).toBeGreaterThanOrEqual(5);
    const names = result.newFeatures.map((f) => f.name.toLowerCase());
    expect(names.some((n) => n.includes("egfp") || n.includes("gfp"))).toBe(true);
    expect(names.some((n) => n.includes("kan") || n.includes("laci"))).toBe(true);
  });

  it("loads and scans the compiled OpenPlasmid + FPbase feature pack cleanly and quickly", () => {
    const packPath = path.resolve(
      __dirname,
      "../../public/feature-packs/open-plasmid-fpbase.cgpack.json",
    );
    const raw = fs.readFileSync(packPath, "utf8");
    const pack = parseFeaturePack(raw);

    expect(pack.stats.dnaCount).toBeGreaterThan(250);
    expect(pack.stats.proteinCount).toBeGreaterThan(800);

    const stripped = createBaseConstruct({
      id: "stripped-pet28a",
      name: "pET28a-eGFP-bare",
      sequence: PET28A_EGFP_CONSTRUCT.sequence,
      topology: "circular",
    });

    const t0 = performance.now();
    const res = autoAnnotateConstruct(stripped, {
      featurePacks: [pack],
      enableProteinSearch: true,
      minIdentity: 0.93,
      minProteinIdentity: 0.9,
      preserveExisting: true,
    });
    const elapsedMs = performance.now() - t0;

    expect(res.newFeatures.length).toBeGreaterThanOrEqual(6);
    expect(elapsedMs).toBeLessThan(2000);
  });
});
