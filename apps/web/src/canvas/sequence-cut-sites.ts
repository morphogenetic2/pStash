import type { CutSite } from "@pstash/bio-core";

export interface IndexedCutSite {
  site: CutSite;
  segStart: number;
  segEnd: number;
  wrapsOrigin: boolean;
  showPill: boolean;
  minPos: number;
  maxPos: number;
}

export function indexCutSites(
  cutSites: readonly CutSite[],
  seqLength: number,
  uniqueCuttersOnly: boolean,
): IndexedCutSite[] {
  if (cutSites.length === 0) return [];
  const list = uniqueCuttersOnly
    ? cutSites.filter((s) => (s.totalCutsForEnzyme ?? 1) === 1)
    : cutSites;
  const entries: IndexedCutSite[] = [];
  for (const site of list) {
    if (site.recognitionStart > site.recognitionEnd && seqLength > 0) {
      entries.push({
        site,
        segStart: site.recognitionStart,
        segEnd: seqLength,
        wrapsOrigin: true,
        showPill: true,
        minPos: site.topCut >= site.recognitionStart
          ? Math.min(site.recognitionStart, site.topCut)
          : site.recognitionStart,
        maxPos: seqLength,
      });
      if (site.recognitionEnd > 0) {
        entries.push({
          site,
          segStart: 0,
          segEnd: site.recognitionEnd,
          wrapsOrigin: true,
          showPill: false,
          minPos: 0,
          maxPos: Math.max(
            site.recognitionEnd,
            site.topCut <= site.recognitionEnd ? site.topCut : 0,
            site.bottomCut <= site.recognitionEnd ? site.bottomCut : 0,
          ),
        });
      }
    } else {
      entries.push({
        site,
        segStart: site.recognitionStart,
        segEnd: site.recognitionEnd,
        wrapsOrigin: false,
        showPill: true,
        minPos: Math.min(site.recognitionStart, site.topCut, site.bottomCut),
        maxPos: Math.max(site.recognitionEnd, site.topCut, site.bottomCut),
      });
    }
  }
  return entries.sort((a, b) => a.minPos - b.minPos);
}

/** Start scanning 48 bases before the row to include nearby overhangs. */
export function lowerBoundCutSites(
  sites: ReadonlyArray<Pick<IndexedCutSite, "minPos">>,
  rowStartBp: number,
): number {
  let lo = 0;
  let hi = sites.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sites[mid].minPos < rowStartBp - 48) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}
