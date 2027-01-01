import { expect, it } from "vitest";
import { lowerBoundCutSites } from "./sequence-cut-sites";

it("includes every entry at the lookback boundary and skips earlier entries", () => {
  const sites = [51, 52, 52, 100].map((minPos) => ({ minPos }));
  expect(lowerBoundCutSites(sites, 100)).toBe(1);
  expect(lowerBoundCutSites(sites, 0)).toBe(0);
  expect(lowerBoundCutSites(sites, 149)).toBe(sites.length);
  expect(lowerBoundCutSites([], 100)).toBe(0);
});
