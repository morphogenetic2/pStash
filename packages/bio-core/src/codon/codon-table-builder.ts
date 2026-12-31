/**
 * URV OPTIMIZER / HEG-DB–style Codon Usage Table builders, parsers, and metrics:
 *
 * - Parse Kazusa (`showcodon.cgi`), CoCoPUTs / HIVE, EMBOSS `.cut`, URV OPTIMIZER,
 *   and simple 2-column codon usage tables directly into a normalized 64-codon `CodonTable`.
 * - Build a reference `CodonTable` directly from any organism's GenBank (`.gbk`/`.gb`)
 *   genome or multi-FASTA CDS file (`.fna`/`.ffn`/`.fasta`) — supporting both:
 *     1. Whole-genome CDS usage (`mode: "whole"`), and
 *     2. URV HEG-DB–style Highly Expressed Genes (`mode: "heg"`): extracts ribosomal
 *        proteins & core translation factors (`rps*`, `rpl*`, `rpm*`, `tuf*`, `fusA`,
 *        etc.) and optionally runs Puigbò's iterative CAI convergence loop to isolate
 *        the host's translationally selected HEG reference set.
 * - Compute Wright's Effective Number of Codons (ENc / N_c, 1990) and GC1/GC2/GC3.
 */

import type { Construct } from "../types/construct";
import type {
  CodonTable,
  CodonUsageEntry,
  GcPositionBreakdown,
} from "../types/crispr";
import { reverseComplement } from "../sequence/iupac";
import { extractFeatureSequence, getGeneticCode } from "../sequence/translation";

export interface CodonTableSummaryStats {
  totalCodons: number;
  gcPercent: number;
  gc1: number;
  gc2: number;
  gc3: number;
  suggestedMinGc: number;
  suggestedMaxGc: number;
}

export interface ParsedCodonTableResult {
  table: CodonTable;
  stats: CodonTableSummaryStats;
  formatDetected: "kazusa" | "emboss" | "cocoputs" | "tabular";
  codonsParsed: number;
  warnings: string[];
}

export interface CdsRecordInput {
  name: string;
  product?: string;
  sequence: string;
}

export type GenomeCodonTableMode = "whole" | "heg";

export interface BuildGenomeCodonTableOptions {
  organismId?: string;
  displayName: string;
  taxonomyId?: number;
  geneticCode?: number;
  mode?: GenomeCodonTableMode;
  /** Minimum CDS length in bp to include (default: 90). */
  minCdsLengthBp?: number;
  /** Run Puigbò et al. iterative CAI refinement when enough CDSs exist (default: true). */
  iterativeHeg?: boolean;
  /** Top fraction of highest-CAI CDSs retained in iterative HEG refinement (default: 0.05). */
  hegTopFraction?: number;
}

export interface BuiltGenomeCodonTableResult {
  table: CodonTable;
  stats: CodonTableSummaryStats;
  modeRequested: GenomeCodonTableMode;
  modeUsed: GenomeCodonTableMode;
  totalCdsFound: number;
  validCdsCount: number;
  ribosomalSeedCount: number;
  usedCdsCount: number;
  hegIterations: number;
  hegConverged: boolean;
  warnings: string[];
}

const ALL_DNA_CODONS: readonly string[] = (() => {
  const bases = ["T", "C", "A", "G"];
  const list: string[] = [];
  for (const b1 of bases) {
    for (const b2 of bases) {
      for (const b3 of bases) {
        list.push(b1 + b2 + b3);
      }
    }
  }
  return list;
})();

const RIBOSOMAL_OR_HEG_NAME_RE =
  /(?:^|[\s_\-[(/])(?:rps[a-z0-9]{1,3}|rpl[a-z0-9]{1,3}|rpm[a-z0-9]{1,3}|tuf[ab0-9]?|fusA|tsf|inf[abc]|rpo[bc]|groE[ls]|dnaK|gapA|eno|pgk)(?:$|[\s_\-\])/.,;])/i;

const RIBOSOMAL_OR_HEG_PRODUCT_RE =
  /\b(?:(?:30S|50S)\s+ribosomal\s+protein|ribosomal\s+protein\s+[LS]\d+|elongation\s+factor\s+(?:Tu|G|Ts)|translation\s+initiation\s+factor\s+IF-[123]|chaperonin\s+GroEL|DNA-directed\s+RNA\s+polymerase\s+subunit\s+beta)\b/i;

function normalizeDnaSeq(seq: string): string {
  return seq.replace(/\s+/g, "").toUpperCase().replace(/U/g, "T");
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Compute positional GC% (GC1, GC2, GC3) and overall GC% for a coding DNA sequence.
 */
export function calculateGcPositions(cdsSeq: string): GcPositionBreakdown {
  const clean = normalizeDnaSeq(cdsSeq);
  const numCodons = Math.floor(clean.length / 3);
  if (numCodons === 0) {
    return { gc1: 0, gc2: 0, gc3: 0, overall: 0 };
  }
  let g1 = 0;
  let g2 = 0;
  let g3 = 0;
  for (let i = 0; i < numCodons * 3; i += 3) {
    const c1 = clean[i];
    const c2 = clean[i + 1];
    const c3 = clean[i + 2];
    if (c1 === "G" || c1 === "C") g1++;
    if (c2 === "G" || c2 === "C") g2++;
    if (c3 === "G" || c3 === "C") g3++;
  }
  const gc1 = round2((g1 / numCodons) * 100);
  const gc2 = round2((g2 / numCodons) * 100);
  const gc3 = round2((g3 / numCodons) * 100);
  const overall = round2(((g1 + g2 + g3) / (numCodons * 3)) * 100);
  return { gc1, gc2, gc3, overall };
}

/**
 * Calculate Wright's Effective Number of Codons (ENc / N_c, Wright 1990, Gene 87:23-29).
 *
 * Returns a value in [20, 61]:
 * - 20 = extreme codon bias (1 codon used per amino acid, e.g. One-AA-One-Codon)
 * - 61 = completely uniform synonymous codon usage
 */
export function calculateEnc(cdsSeq: string, translationTable = 1): number {
  const clean = normalizeDnaSeq(cdsSeq);
  const geneticCode = getGeneticCode(translationTable);
  const limit = Math.floor(clean.length / 3) * 3;
  if (limit < 3) return 61;

  // Group synonymous sense codons by degeneracy class k in {1, 2, 3, 4, 6}
  const aaCodons: Record<string, string[]> = {};
  for (const [codon, aa] of Object.entries(geneticCode.codons)) {
    if (aa === "*") continue;
    if (!aaCodons[aa]) aaCodons[aa] = [];
    aaCodons[aa].push(codon);
  }

  const codonCounts: Record<string, number> = {};
  for (let i = 0; i < limit; i += 3) {
    const codon = clean.slice(i, i + 3);
    const aa = geneticCode.codons[codon];
    if (!aa || aa === "*") continue;
    codonCounts[codon] = (codonCounts[codon] ?? 0) + 1;
  }

  const fByDegeneracy: Record<number, number[]> = { 2: [], 3: [], 4: [], 6: [] };
  let count1Fold = 0;
  let count2Fold = 0;
  let count3Fold = 0;
  let count4Fold = 0;
  let count6Fold = 0;

  for (const [, syns] of Object.entries(aaCodons)) {
    const k = syns.length;
    if (k === 1) {
      count1Fold++;
      continue;
    }
    if (k === 2) count2Fold++;
    else if (k === 3) count3Fold++;
    else if (k === 4) count4Fold++;
    else if (k === 6) count6Fold++;

    let n = 0;
    for (const c of syns) n += codonCounts[c] ?? 0;
    if (n <= 1) continue; // Wright (1990): cannot estimate homozygosity with n <= 1

    let sumP2 = 0;
    for (const c of syns) {
      const p = (codonCounts[c] ?? 0) / n;
      sumP2 += p * p;
    }
    // Wright's unbiased codon homozygosity F_a = (n * sum(p_i^2) - 1) / (n - 1)
    const f = (n * sumP2 - 1) / (n - 1);
    if (f > 0 && fByDegeneracy[k]) {
      fByDegeneracy[k].push(f);
    }
  }

  const mean = (arr: number[]): number | null =>
    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

  const f2 = mean(fByDegeneracy[2]);
  const f4 = mean(fByDegeneracy[4]);
  const f6 = mean(fByDegeneracy[6]);
  let f3 = mean(fByDegeneracy[3]);

  // Standard Wright (1990) fallback when 3-fold Ile is absent/n<=1: average F2 and F4
  if (f3 === null) {
    if (f2 !== null && f4 !== null) f3 = (f2 + f4) / 2;
    else if (f2 !== null) f3 = f2;
    else if (f4 !== null) f3 = f4;
  }

  const safeInv = (f: number | null, fallbackMax: number): number => {
    if (f === null || f <= 0) return fallbackMax;
    return Math.min(fallbackMax, Math.max(1, 1 / f));
  };

  const nc =
    count1Fold +
    count2Fold * safeInv(f2, 2) +
    count3Fold * safeInv(f3, 3) +
    count4Fold * safeInv(f4, 4) +
    count6Fold * safeInv(f6, 6);

  const clamped = Math.max(20, Math.min(61, nc));
  return round2(clamped);
}

/**
 * Summarize GC%, GC1/2/3, and sensible local GC% optimization bounds from a CodonTable.
 */
export function summarizeCodonTable(
  table: CodonTable,
  totalCodons = 0,
): CodonTableSummaryStats {
  let weightSum = 0;
  let g1 = 0;
  let g2 = 0;
  let g3 = 0;

  for (const [codon, entry] of Object.entries(table.entries)) {
    if (entry.aminoAcid === "*") continue;
    const w = Math.max(0, entry.perThousand);
    if (w <= 0) continue;
    weightSum += w;
    if (codon[0] === "G" || codon[0] === "C") g1 += w;
    if (codon[1] === "G" || codon[1] === "C") g2 += w;
    if (codon[2] === "G" || codon[2] === "C") g3 += w;
  }

  if (weightSum <= 0) {
    return {
      totalCodons,
      gcPercent: 50,
      gc1: 50,
      gc2: 50,
      gc3: 50,
      suggestedMinGc: 35,
      suggestedMaxGc: 65,
    };
  }

  const gc1 = round1((g1 / weightSum) * 100);
  const gc2 = round1((g2 / weightSum) * 100);
  const gc3 = round1((g3 / weightSum) * 100);
  const gcPercent = round1(((g1 + g2 + g3) / (weightSum * 3)) * 100);

  // Give the 40-bp local GC smoother a realistic +/-15% envelope around the host's native GC%
  const suggestedMinGc = Math.max(20, Math.min(55, Math.round(gcPercent - 15)));
  const suggestedMaxGc = Math.max(
    suggestedMinGc + 15,
    Math.min(82, Math.round(gcPercent + 15)),
  );

  return {
    totalCodons,
    gcPercent,
    gc1,
    gc2,
    gc3,
    suggestedMinGc,
    suggestedMaxGc,
  };
}

/**
 * Construct a normalized 64-codon `CodonTable` from raw per-codon counts or per-thousand weights.
 */
export function buildCodonTableFromWeights(
  weightsByCodon: Record<string, number>,
  meta: {
    organismId: string;
    displayName: string;
    taxonomyId?: number;
    geneticCode?: number;
    totalCodons?: number;
  },
): { table: CodonTable; stats: CodonTableSummaryStats } {
  const geneticCodeId = meta.geneticCode ?? 11;
  const geneticCode = getGeneticCode(geneticCodeId);

  const normalizedWeights: Record<string, number> = {};
  let grandTotal = 0;
  for (const codon of ALL_DNA_CODONS) {
    const raw =
      weightsByCodon[codon] ??
      weightsByCodon[codon.replace(/T/g, "U")] ??
      0;
    const val = Number.isFinite(raw) && raw > 0 ? raw : 0;
    normalizedWeights[codon] = val;
    grandTotal += val;
  }

  const aaToCodons: Record<string, string[]> = {};
  for (const codon of ALL_DNA_CODONS) {
    const aa = geneticCode.codons[codon] ?? "*";
    if (!aaToCodons[aa]) aaToCodons[aa] = [];
    aaToCodons[aa].push(codon);
  }

  const scale = grandTotal > 0 ? 1000 / grandTotal : 1;
  const entries: Record<string, CodonUsageEntry> = {};

  for (const [aa, codons] of Object.entries(aaToCodons)) {
    const sum = codons.reduce((acc, c) => acc + normalizedWeights[c], 0);
    const fractions = codons.map((c) =>
      sum > 0 ? normalizedWeights[c] / sum : 1 / codons.length,
    );
    const maxFraction = Math.max(...fractions);

    codons.forEach((codon, idx) => {
      const perThousand = round1(normalizedWeights[codon] * scale);
      const fraction = fractions[idx];
      const adaptiveness = maxFraction > 0 ? fraction / maxFraction : 1;
      entries[codon] = {
        codon,
        aminoAcid: aa,
        perThousand,
        fraction,
        adaptiveness,
      };
    });
  }

  const table: CodonTable = {
    organism: meta.organismId,
    displayName: meta.displayName.trim() || meta.organismId,
    taxonomyId: meta.taxonomyId ?? 0,
    geneticCode: geneticCodeId,
    entries,
  };

  const totalCodons =
    meta.totalCodons ??
    (grandTotal > 1200 ? Math.round(grandTotal) : 0);

  return {
    table,
    stats: summarizeCodonTable(table, totalCodons),
  };
}

/**
 * Parse a pasted Codon Usage Table in Kazusa (`showcodon.cgi`), CoCoPUTs/HIVE,
 * EMBOSS `.cut`, URV OPTIMIZER, or simple `CODON VALUE` format.
 */
export function parseCodonUsageTableText(
  rawText: string,
  meta: {
    organismId?: string;
    displayName?: string;
    taxonomyId?: number;
    geneticCode?: number;
  } = {},
): ParsedCodonTableResult {
  const warnings: string[] = [];
  const text = rawText.trim();
  if (!text) {
    throw new Error("Codon usage table text is empty.");
  }

  // Try to infer display name / taxid from Kazusa header comment if present
  let inferredName = meta.displayName?.trim() || "";
  let inferredTaxId = meta.taxonomyId ?? 0;
  const taxMatch = text.match(/species=(\d+)|tax(?:onomy)?\s*id[:=\s]+(\d+)/i);
  if (!inferredTaxId && taxMatch) {
    inferredTaxId = Number.parseInt(taxMatch[1] || taxMatch[2], 10) || 0;
  }

  const weights: Record<string, number> = {};
  let formatDetected: ParsedCodonTableResult["formatDetected"] = "tabular";
  let rawCountSum = 0;

  // 1. Kazusa `showcodon.cgi` 4-across format:
  //    UUU F 0.68 30.0 ( 24450)   or   UUU 30.0( 24450)
  const kazusaWithAaRe =
    /\b([ACGTU]{3})\s+([A-Z*]|[A-Z][a-z]{2})\s+([0-9]+(?:\.[0-9]+)?)\s+([0-9]+(?:\.[0-9]+)?)\s*\(\s*([0-9]+)\s*\)/gi;
  let match: RegExpExecArray | null;
  let kazusaMatches = 0;
  while ((match = kazusaWithAaRe.exec(text)) !== null) {
    const codon = match[1].toUpperCase().replace(/U/g, "T");
    const perThousand = Number.parseFloat(match[4]);
    const count = Number.parseInt(match[5], 10);
    // Prefer exact integer count when > 0 for maximum precision, else per-thousand
    weights[codon] = count > 0 ? count : perThousand;
    rawCountSum += count;
    kazusaMatches++;
  }
  if (kazusaMatches >= 48) {
    formatDetected = "kazusa";
  }

  // 2. Kazusa compact format: `UUU 30.0( 24450)` (without AA column)
  if (Object.keys(weights).length < 48) {
    const kazusaCompactRe =
      /\b([ACGTU]{3})\s+([0-9]+(?:\.[0-9]+)?)\s*\(\s*([0-9]+)\s*\)/gi;
    let compactHits = 0;
    const tempWeights: Record<string, number> = {};
    let tempCounts = 0;
    while ((match = kazusaCompactRe.exec(text)) !== null) {
      const codon = match[1].toUpperCase().replace(/U/g, "T");
      const perThousand = Number.parseFloat(match[2]);
      const count = Number.parseInt(match[3], 10);
      tempWeights[codon] = count > 0 ? count : perThousand;
      tempCounts += count;
      compactHits++;
    }
    if (compactHits >= 48) {
      Object.assign(weights, tempWeights);
      rawCountSum = tempCounts;
      formatDetected = "kazusa";
    }
  }

  // 3. EMBOSS `.cut` or GCG CodonFrequency line format:
  //    `TTT  F  0.680  30.000  24450`  or  `Phe TTT 24450 30.00 0.68`
  if (Object.keys(weights).length < 48) {
    const tempWeights: Record<string, number> = {};
    let tempCounts = 0;
    let embossHits = 0;
    const lines = text.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#") || line.startsWith("//") || line.startsWith("!")) {
        continue;
      }
      // EMBOSS: CODON AA FRACTION PER_THOUSAND NUMBER
      const embossM = line.match(
        /^([ACGTU]{3})\s+([A-Z*]|[A-Z][a-z]{2})\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)/i,
      );
      if (embossM) {
        const codon = embossM[1].toUpperCase().replace(/U/g, "T");
        const perK = Number.parseFloat(embossM[4]);
        const num = Number.parseFloat(embossM[5]);
        tempWeights[codon] = num > 0 ? num : perK;
        tempCounts += Math.round(num);
        embossHits++;
        continue;
      }
      // GCG: AmAcid Codon Number /1000 Fraction
      const gcgM = line.match(
        /^(?:[A-Z][a-z]{2}|End|[A-Z*])\s+([ACGTU]{3})\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)/i,
      );
      if (gcgM) {
        const codon = gcgM[1].toUpperCase().replace(/U/g, "T");
        const num = Number.parseFloat(gcgM[2]);
        const perK = Number.parseFloat(gcgM[3]);
        tempWeights[codon] = num > 0 ? num : perK;
        tempCounts += Math.round(num);
        embossHits++;
      }
    }
    if (embossHits >= 48) {
      Object.assign(weights, tempWeights);
      rawCountSum = tempCounts;
      formatDetected = "emboss";
    }
  }

  // 4. CoCoPUTs / HIVE TSV/CSV row (header containing TTT/UUU..GGG + numeric row)
  if (Object.keys(weights).length < 48) {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length >= 2) {
      const sep = lines[0].includes("\t") ? "\t" : ",";
      const headers = lines[0].split(sep).map((h) => h.trim().toUpperCase().replace(/U/g, "T"));
      const codonCols: Array<{ idx: number; codon: string }> = [];
      for (let i = 0; i < headers.length; i++) {
        if (/^[ACGT]{3}$/.test(headers[i])) {
          codonCols.push({ idx: i, codon: headers[i] });
        }
      }
      if (codonCols.length >= 48) {
        const vals = lines[1].split(sep).map((v) => v.trim());
        const speciesIdx = headers.findIndex((h) => /SPECIES|ORGANISM|NAME/.test(h));
        if (!inferredName && speciesIdx >= 0 && vals[speciesIdx]) {
          inferredName = vals[speciesIdx];
        }
        const tempWeights: Record<string, number> = {};
        for (const { idx, codon } of codonCols) {
          const v = Number.parseFloat(vals[idx] ?? "0");
          if (Number.isFinite(v) && v >= 0) {
            tempWeights[codon] = v;
          }
        }
        if (Object.keys(tempWeights).length >= 48) {
          Object.assign(weights, tempWeights);
          formatDetected = "cocoputs";
        }
      }
    }
  }

  // 5. Generic 2-column / whitespace-separated `CODON VALUE` fallback
  if (Object.keys(weights).length < 48) {
    const genericRe = /\b([ACGTU]{3})\s*[:,\t ]+\s*(?:(?:[A-Z*]|[A-Z][a-z]{2})\s*[:,\t ]+\s*)?([0-9]+(?:\.[0-9]+)?)/gi;
    const tempWeights: Record<string, number> = {};
    while ((match = genericRe.exec(text)) !== null) {
      const codon = match[1].toUpperCase().replace(/U/g, "T");
      const val = Number.parseFloat(match[2]);
      if (Number.isFinite(val) && val >= 0) {
        tempWeights[codon] = val;
      }
    }
    if (Object.keys(tempWeights).length > Object.keys(weights).length) {
      Object.assign(weights, tempWeights);
      formatDetected = "tabular";
    }
  }

  const codonsParsed = Object.keys(weights).length;
  if (codonsParsed < 48) {
    throw new Error(
      `Could only recognize ${codonsParsed}/64 codons. Paste a Kazusa, CoCoPUTs, EMBOSS .cut, or "CODON VALUE" table.`,
    );
  }
  if (codonsParsed < 64) {
    warnings.push(
      `Parsed ${codonsParsed}/64 codons; remaining ${64 - codonsParsed} codon(s) defaulted to 0.`,
    );
  }

  // Detect if user pasted synonymous fractions (each AA sums to ~1.0, grand sum ~20-21)
  // vs per-thousand (~1000) vs raw counts (>1200). `buildCodonTableFromWeights` handles all three
  // cleanly because `fraction` and `adaptiveness` are normalized within each synonymous family!
  const sumAll = Object.values(weights).reduce((a, b) => a + b, 0);
  if (sumAll > 15 && sumAll < 35) {
    warnings.push(
      "Detected synonymous-fraction table (sum ~21); relative codon frequencies and CAI weights are exact.",
    );
  }

  const displayName = inferredName || "Custom Organism";
  const slug = displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
  const organismId = meta.organismId ?? `custom:${slug || "organism"}`;

  const { table, stats } = buildCodonTableFromWeights(weights, {
    organismId,
    displayName,
    taxonomyId: inferredTaxId,
    geneticCode: meta.geneticCode ?? 11,
    totalCodons: rawCountSum > 0 ? rawCountSum : undefined,
  });

  return {
    table,
    stats,
    formatDetected,
    codonsParsed,
    warnings,
  };
}

function countCodonsInCdsList(
  cdsList: readonly CdsRecordInput[],
  geneticCodeId: number,
): { counts: Record<string, number>; totalCodons: number } {
  const geneticCode = getGeneticCode(geneticCodeId);
  const counts: Record<string, number> = {};
  let totalCodons = 0;

  for (const cds of cdsList) {
    const seq = cds.sequence;
    const limit = Math.floor(seq.length / 3) * 3;
    for (let i = 0; i < limit; i += 3) {
      const codon = seq.slice(i, i + 3);
      if (geneticCode.codons[codon] !== undefined) {
        counts[codon] = (counts[codon] ?? 0) + 1;
        totalCodons++;
      }
    }
  }
  return { counts, totalCodons };
}

function scoreCdsCaiAgainstTable(
  seq: string,
  table: CodonTable,
  geneticCodeId: number,
): number {
  const geneticCode = getGeneticCode(geneticCodeId);
  const limit = Math.floor(seq.length / 3) * 3;
  let logSum = 0;
  let count = 0;
  for (let i = 0; i < limit; i += 3) {
    const codon = seq.slice(i, i + 3);
    const aa = geneticCode.codons[codon];
    if (!aa || aa === "*") continue;
    const w = table.entries[codon]?.adaptiveness ?? 1e-4;
    logSum += Math.log(Math.max(1e-4, w));
    count++;
  }
  return count > 0 ? Math.exp(logSum / count) : 0;
}

function isRibosomalOrHegRecord(rec: CdsRecordInput): boolean {
  const haystack = `${rec.name} ${rec.product ?? ""}`;
  return (
    RIBOSOMAL_OR_HEG_NAME_RE.test(haystack) ||
    RIBOSOMAL_OR_HEG_PRODUCT_RE.test(haystack)
  );
}

/**
 * Build a reference `CodonTable` directly from a collection of CDS sequences,
 * supporting both whole-genome usage (`mode: "whole"`) and URV HEG-DB–style
 * Highly Expressed Genes (`mode: "heg"`).
 */
export function buildCodonTableFromCdsList(
  rawCdsList: readonly CdsRecordInput[],
  options: BuildGenomeCodonTableOptions,
): BuiltGenomeCodonTableResult {
  const geneticCodeId = options.geneticCode ?? 11;
  const minCdsLen = Math.max(30, options.minCdsLengthBp ?? 90);
  const modeRequested: GenomeCodonTableMode = options.mode ?? "heg";
  const iterativeHeg = options.iterativeHeg ?? true;
  const hegTopFraction = Math.max(0.02, Math.min(0.25, options.hegTopFraction ?? 0.05));
  const warnings: string[] = [];

  const validCds: CdsRecordInput[] = [];
  for (const rec of rawCdsList) {
    const clean = normalizeDnaSeq(rec.sequence).replace(/[^ACGT]/g, "");
    if (clean.length >= minCdsLen && clean.length % 3 === 0) {
      validCds.push({
        name: rec.name,
        product: rec.product,
        sequence: clean,
      });
    } else if (clean.length >= minCdsLen) {
      const trimmed = clean.slice(0, Math.floor(clean.length / 3) * 3);
      if (trimmed.length >= minCdsLen) {
        validCds.push({
          name: rec.name,
          product: rec.product,
          sequence: trimmed,
        });
      }
    }
  }

  if (validCds.length === 0) {
    throw new Error(
      `No valid coding sequences (>= ${minCdsLen} bp) were found in the input.`,
    );
  }

  const slug = options.displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
  const organismId =
    options.organismId ?? `custom:${slug || "organism"}_${modeRequested}`;

  const ribosomalGenes = validCds.filter(isRibosomalOrHegRecord);
  let selectedCds: CdsRecordInput[] = validCds;
  let modeUsed: GenomeCodonTableMode = modeRequested;
  let hegIterations = 0;
  let hegConverged = false;

  if (modeRequested === "heg") {
    if (ribosomalGenes.length >= 5) {
      selectedCds = ribosomalGenes;
      // If we have a large genome (>= 80 CDSs) and iterativeHeg is enabled,
      // run Puigbò et al. (2008) HEG-DB–style iterative CAI refinement seeded by ribosomal proteins
      if (iterativeHeg && validCds.length >= 80) {
        const targetCount = Math.max(
          25,
          Math.min(200, Math.round(validCds.length * hegTopFraction)),
        );
        let currentSet = ribosomalGenes;
        let prevIds = new Set(currentSet.map((_, idx) => idx));

        for (let iter = 1; iter <= 10; iter++) {
          hegIterations = iter;
          const { counts, totalCodons } = countCodonsInCdsList(
            currentSet,
            geneticCodeId,
          );
          const { table: iterTable } = buildCodonTableFromWeights(counts, {
            organismId,
            displayName: options.displayName,
            taxonomyId: options.taxonomyId,
            geneticCode: geneticCodeId,
            totalCodons,
          });

          const scored = validCds.map((cds, idx) => ({
            idx,
            cds,
            cai: scoreCdsCaiAgainstTable(cds.sequence, iterTable, geneticCodeId),
          }));
          scored.sort((a, b) => b.cai - a.cai);
          const nextSlice = scored.slice(0, targetCount);
          const nextIds = new Set(nextSlice.map((s) => s.idx));

          let overlap = 0;
          for (const id of nextIds) {
            if (prevIds.has(id)) overlap++;
          }
          currentSet = nextSlice.map((s) => s.cds);
          if (iter > 1 && overlap / nextIds.size >= 0.98) {
            hegConverged = true;
            break;
          }
          prevIds = nextIds;
        }
        selectedCds = currentSet;
      } else {
        hegConverged = true;
      }
    } else if (validCds.length >= 40) {
      // No ribosomal annotations in FASTA headers — seed by lowest-ENc (strongest codon bias) top 10%
      // and iteratively refine with CAI (Puigbò et al. unsupervised HEG discovery).
      const targetCount = Math.max(
        20,
        Math.min(150, Math.round(validCds.length * hegTopFraction)),
      );
      const byEnc = validCds
        .map((cds, idx) => ({
          idx,
          cds,
          enc: calculateEnc(cds.sequence, geneticCodeId),
        }))
        .sort((a, b) => a.enc - b.enc);
      let currentSet = byEnc.slice(0, targetCount).map((x) => x.cds);
      let prevIds = new Set(byEnc.slice(0, targetCount).map((x) => x.idx));

      if (iterativeHeg) {
        for (let iter = 1; iter <= 10; iter++) {
          hegIterations = iter;
          const { counts, totalCodons } = countCodonsInCdsList(
            currentSet,
            geneticCodeId,
          );
          const { table: iterTable } = buildCodonTableFromWeights(counts, {
            organismId,
            displayName: options.displayName,
            taxonomyId: options.taxonomyId,
            geneticCode: geneticCodeId,
            totalCodons,
          });
          const scored = validCds
            .map((cds, idx) => ({
              idx,
              cds,
              cai: scoreCdsCaiAgainstTable(cds.sequence, iterTable, geneticCodeId),
            }))
            .sort((a, b) => b.cai - a.cai);
          const nextSlice = scored.slice(0, targetCount);
          const nextIds = new Set(nextSlice.map((s) => s.idx));
          let overlap = 0;
          for (const id of nextIds) {
            if (prevIds.has(id)) overlap++;
          }
          currentSet = nextSlice.map((s) => s.cds);
          if (iter > 1 && overlap / nextIds.size >= 0.98) {
            hegConverged = true;
            break;
          }
          prevIds = nextIds;
        }
      }
      selectedCds = currentSet;
      warnings.push(
        "Fewer than 5 annotated ribosomal proteins found; seeded HEG set from lowest-ENc genes and refined iteratively by CAI.",
      );
    } else {
      modeUsed = "whole";
      selectedCds = validCds;
      warnings.push(
        `Only ${validCds.length} valid CDS(s) and ${ribosomalGenes.length} ribosomal gene(s) found — used all CDSs instead of HEG subset.`,
      );
    }
  }

  const { counts, totalCodons } = countCodonsInCdsList(selectedCds, geneticCodeId);
  const { table, stats } = buildCodonTableFromWeights(counts, {
    organismId,
    displayName: options.displayName,
    taxonomyId: options.taxonomyId,
    geneticCode: geneticCodeId,
    totalCodons,
  });

  return {
    table,
    stats,
    modeRequested,
    modeUsed,
    totalCdsFound: rawCdsList.length,
    validCdsCount: validCds.length,
    ribosomalSeedCount: ribosomalGenes.length,
    usedCdsCount: selectedCds.length,
    hegIterations,
    hegConverged,
    warnings,
  };
}

function extractGenBankLocationSequence(
  fullSeq: string,
  locRaw: string,
): string {
  const isComp = /complement\s*\(/i.test(locRaw);
  const segments: Array<{ start: number; end: number }> = [];
  const segRe = /<?(\d+)\.\.>?(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = segRe.exec(locRaw)) !== null) {
    const start1 = Number.parseInt(m[1], 10);
    const end1 = Number.parseInt(m[2], 10);
    if (
      Number.isFinite(start1) &&
      Number.isFinite(end1) &&
      start1 >= 1 &&
      end1 >= start1 &&
      end1 <= fullSeq.length
    ) {
      segments.push({ start: start1 - 1, end: end1 });
    }
  }
  if (segments.length === 0) return "";
  let joined = "";
  for (const s of segments) {
    joined += fullSeq.slice(s.start, s.end);
  }
  return isComp ? reverseComplement(joined, false) : joined;
}

/**
 * Fast, low-memory CDS extractor for full bacterial GenBank genome files (`.gbk`/`.gb`)
 * AND multi-FASTA CDS files (`.ffn`/`.fna`/`.fasta`).
 */
export function extractCdsRecordsFromText(fileText: string): CdsRecordInput[] {
  const trimmed = fileText.trim();
  if (!trimmed) return [];

  // 1. Multi-FASTA CDS input (`>gene_name [gene=rplA] [protein=50S ribosomal protein L1]`)
  if (trimmed.startsWith(">")) {
    const records: CdsRecordInput[] = [];
    const lines = trimmed.split(/\r?\n/);
    let curHeader = "";
    let seqParts: string[] = [];

    const flush = () => {
      if (!curHeader || seqParts.length === 0) return;
      const geneM = curHeader.match(/\[gene=([^\]]+)\]/i);
      const prodM = curHeader.match(/\[protein=([^\]]+)\]/i);
      const firstToken = curHeader.split(/\s+/)[0] ?? "CDS";
      records.push({
        name: geneM ? geneM[1].trim() : firstToken,
        product: prodM ? prodM[1].trim() : curHeader,
        sequence: seqParts.join(""),
      });
    };

    for (const line of lines) {
      if (line.startsWith(">")) {
        flush();
        curHeader = line.slice(1).trim();
        seqParts = [];
      } else {
        seqParts.push(line.trim());
      }
    }
    flush();
    return records;
  }

  // 2. GenBank (single or multi-LOCUS bacterial chromosome/contigs)
  if (/^LOCUS\s+/m.test(trimmed)) {
    const records: CdsRecordInput[] = [];
    const loci = trimmed.split(/^\/\/\s*$/m);

    for (const block of loci) {
      if (!/LOCUS\s+/.test(block)) continue;
      const originIdx = block.search(/^ORIGIN\b/m);
      if (originIdx < 0) continue;

      const headerAndFeatures = block.slice(0, originIdx);
      const originBody = block.slice(originIdx + 6);
      const fullSeq = originBody.replace(/[^a-zA-Z]/g, "").toUpperCase().replace(/U/g, "T");
      if (fullSeq.length < 30) continue;

      const featIdx = headerAndFeatures.search(/^FEATURES\s+/m);
      if (featIdx < 0) continue;
      const featLines = headerAndFeatures.slice(featIdx).split(/\r?\n/);

      let inCds = false;
      let locBuf = "";
      let readingLoc = false;
      let gene = "";
      let locusTag = "";
      let product = "";
      let isPseudo = false;

      const flushCds = () => {
        if (!inCds || isPseudo || !locBuf) return;
        const seq = extractGenBankLocationSequence(fullSeq, locBuf);
        if (seq.length >= 30) {
          records.push({
            name: gene || locusTag || product || `CDS_${records.length + 1}`,
            product: product || undefined,
            sequence: seq,
          });
        }
      };

      for (let i = 1; i < featLines.length; i++) {
        const line = featLines[i];
        // New feature key starts at column 5 (5 leading spaces + key)
        const keyM = line.match(/^ {5}(\S+)\s+(.+)$/);
        if (keyM) {
          flushCds();
          const key = keyM[1];
          inCds = key === "CDS";
          locBuf = inCds ? keyM[2].trim() : "";
          readingLoc = inCds;
          gene = "";
          locusTag = "";
          product = "";
          isPseudo = false;
          continue;
        }
        if (!inCds) continue;
        const cont = line.trim();
        if (!cont) continue;

        if (cont.startsWith("/")) {
          readingLoc = false;
          if (/^\/pseudo\b/i.test(cont)) {
            isPseudo = true;
          } else if (cont.startsWith("/gene=")) {
            gene = cont.slice(6).replace(/^"|"$/g, "");
          } else if (cont.startsWith("/locus_tag=")) {
            locusTag = cont.slice(11).replace(/^"|"$/g, "");
          } else if (cont.startsWith("/product=")) {
            product = cont.slice(9).replace(/^"|"$/g, "");
          }
        } else if (readingLoc) {
          locBuf += cont;
        } else if (product && !cont.startsWith("/")) {
          // Multi-line /product qualifier continuation
          product = `${product} ${cont.replace(/"$/g, "")}`.trim();
        }
      }
      flushCds();
    }
    return records;
  }

  return [];
}

/**
 * Build a reference `CodonTable` directly from raw GenBank (`.gbk`/`.gb`) or multi-FASTA CDS text.
 */
export function buildCodonTableFromGenBankOrFasta(
  fileText: string,
  options: BuildGenomeCodonTableOptions,
): BuiltGenomeCodonTableResult {
  const records = extractCdsRecordsFromText(fileText);
  if (records.length === 0) {
    throw new Error(
      "No CDS entries found. Provide a GenBank (.gbk/.gb) file with CDS annotations or a multi-FASTA (.fasta/.ffn) file of coding sequences.",
    );
  }
  return buildCodonTableFromCdsList(records, options);
}

/**
 * Build a reference `CodonTable` directly from an open pStash `Construct`'s CDS features.
 */
export function buildCodonTableFromConstruct(
  construct: Construct,
  options: Omit<BuildGenomeCodonTableOptions, "displayName"> & { displayName?: string },
): BuiltGenomeCodonTableResult {
  const cdsFeatures = construct.features.filter(
    (f) =>
      (f.type === "CDS" || f.type === "gene" || f.type === "reporter") &&
      f.segments.length > 0,
  );
  const records: CdsRecordInput[] = cdsFeatures.map((f) => ({
    name: f.label || f.name,
    product: f.notes,
    sequence: extractFeatureSequence(construct, f),
  }));
  if (records.length === 0 && construct.moleculeType !== "protein" && construct.sequence.length >= 90) {
    records.push({
      name: construct.name,
      sequence: construct.sequence,
    });
  }
  return buildCodonTableFromCdsList(records, {
    ...options,
    displayName: options.displayName ?? construct.name,
  });
}

/**
 * Export any `CodonTable` into standard Kazusa 4-column text format.
 */
export function formatCodonTableAsKazusa(table: CodonTable): string {
  const bases = ["T", "C", "A", "G"];
  const lines: string[] = [
    `# ${table.displayName} (genetic code ${table.geneticCode}${table.taxonomyId ? `, taxid ${table.taxonomyId}` : ""})`,
  ];
  for (const b1 of bases) {
    for (const b3 of bases) {
      const cells: string[] = [];
      for (const b2 of bases) {
        const codon = b1 + b2 + b3;
        const e = table.entries[codon];
        const rna = codon.replace(/T/g, "U");
        const aa = e?.aminoAcid ?? "?";
        const frac = (e?.fraction ?? 0).toFixed(2);
        const perK = (e?.perThousand ?? 0).toFixed(1).padStart(5, " ");
        cells.push(`${rna} ${aa} ${frac} ${perK}`);
      }
      lines.push(cells.join("  "));
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}
