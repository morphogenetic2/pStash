import { describe, expect, it } from "vitest";
import { createBaseConstruct, type Construct } from "@pstash/bio-core";
import {
  applyAutoMolarRatios,
  computeRecommendedMolarRatio,
  extractAssemblyFragmentsForCloningMix,
} from "./cloning-mix-extract";

describe("extractAssemblyFragmentsForCloningMix", () => {
  it("extracts vector (longest fragment) and inserts from a Gibson assembly construct", () => {
    const assembled: Construct = {
      ...createBaseConstruct({
        id: "construct-gib-1",
        name: "pDest-sfGFP",
        sequence: "A".repeat(4750),
        topology: "circular",
      }),
      history: [
        {
          id: "h-1",
          timestamp: "2026-01-01T00:00:00Z",
          operation: "gibson_assembly",
          summary: "Gibson assembled 2 fragments",
          parentIds: ["ins-1", "vec-1"],
          sourceSpans: [
            {
              parentId: "ins-1",
              parentName: "sfGFP",
              parentStart: 0,
              parentEnd: 750,
              childStart: 0,
              childEnd: 750,
            },
            {
              parentId: "vec-1",
              parentName: "pUC19_backbone",
              parentStart: 0,
              parentEnd: 4000,
              childStart: 750,
              childEnd: 4750,
            },
          ],
          parameters: { productId: "construct-gib-1" },
        },
      ],
    };

    const extracted = extractAssemblyFragmentsForCloningMix(assembled);
    expect(extracted).not.toBeNull();
    expect(extracted!.method).toBe("gibson");
    expect(extracted!.vector).toEqual({ name: "pUC19_backbone", lengthBp: 4000 });
    expect(extracted!.inserts).toEqual([
      { name: "sfGFP", lengthBp: 750, concentrationNgUl: 25, molarRatio: 2 },
    ]);
  });

  it("uses 1:1 molar ratio for 4+ fragment (3+ insert) Gibson assemblies and ignores ancestor assembly nodes", () => {
    const multi: Construct = {
      ...createBaseConstruct({
        id: "construct-gib-multi",
        name: "pOperon",
        sequence: "G".repeat(5500),
        topology: "circular",
      }),
      history: [
        {
          id: "h-multi",
          timestamp: "2026-01-01T00:00:00Z",
          operation: "gibson_assembly",
          summary: "Gibson 4 parts",
          parentIds: ["v", "a", "b", "c"],
          sourceSpans: [
            { parentId: "v", parentName: "Backbone", parentStart: 0, parentEnd: 3000, childStart: 0, childEnd: 3000 },
            { parentId: "a", parentName: "Promoter", parentStart: 0, parentEnd: 500, childStart: 3000, childEnd: 3500 },
            { parentId: "b", parentName: "GeneA", parentStart: 0, parentEnd: 1000, childStart: 3500, childEnd: 4500 },
            { parentId: "c", parentName: "GeneB", parentStart: 0, parentEnd: 1000, childStart: 4500, childEnd: 5500 },
          ],
          parameters: { productId: "construct-gib-multi" },
        },
      ],
    };

    const res = extractAssemblyFragmentsForCloningMix(multi);
    expect(res!.vector).toEqual({ name: "Backbone", lengthBp: 3000 });
    expect(res!.inserts).toHaveLength(3);
    expect(res!.inserts.every((i) => i.molarRatio === 1)).toBe(true);

    // A plain imported plasmid with no assembly history returns null
    const plain = createBaseConstruct({
      id: "plain-1",
      name: "pUC19",
      sequence: "C".repeat(2686),
      topology: "circular",
    });
    expect(extractAssemblyFragmentsForCloningMix(plain)).toBeNull();
  });

  it("applies NEB Gibson auto-ratio guidelines (2x for 2-3 fragments, 5x for <200 bp, 1x for 4+ fragments)", () => {
    expect(computeRecommendedMolarRatio("gibson", 2, 800)).toBe(2);
    expect(computeRecommendedMolarRatio("gibson", 3, 800)).toBe(2);
    expect(computeRecommendedMolarRatio("gibson", 4, 800)).toBe(1);
    expect(computeRecommendedMolarRatio("gibson", 2, 150)).toBe(5);
    expect(computeRecommendedMolarRatio("gibson", 5, 120)).toBe(5);
    expect(computeRecommendedMolarRatio("ligation", 2, 800)).toBe(3);

    const updated = applyAutoMolarRatios(
      [
        { name: "Linker", lengthBp: 120, concentrationNgUl: 25, molarRatio: 2 },
        { name: "Promoter", lengthBp: 500, concentrationNgUl: 25, molarRatio: 2 },
        { name: "GFP", lengthBp: 720, concentrationNgUl: 25, molarRatio: 2 },
      ],
      "gibson",
    );
    // 4 fragments total: <200 bp linker gets 5x, larger fragments get 1x equimolar
    expect(updated.map((u) => u.molarRatio)).toEqual([5, 1, 1]);
  });
});
