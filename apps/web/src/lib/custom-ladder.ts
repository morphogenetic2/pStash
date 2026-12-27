import type { DnaLadder, LadderBand } from "@pstash/bio-core";

export type LadderSizeUnit = "bp" | "kb";
export type LadderConformation = "linear" | "supercoiled";

export interface CustomLadderRowDraft {
  id: string;
  sizeInput: string;
  unit: LadderSizeUnit;
  isReference: boolean;
}

export interface BuildCustomLadderInput {
  id?: string;
  name: string;
  conformation: LadderConformation;
  rows: readonly CustomLadderRowDraft[];
}

export type BuildCustomLadderResult =
  | { ok: true; ladder: DnaLadder }
  | { ok: false; error: string };

export const MIN_LADDER_BAND_BP = 10;
export const MAX_LADDER_BAND_BP = 1_000_000;

export function parseLadderBandBp(
  sizeInput: string,
  unit: LadderSizeUnit,
): number | null {
  const cleaned = sizeInput.trim().replace(/,/g, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  const bp = Math.round(unit === "kb" ? num * 1000 : num);
  if (bp < MIN_LADDER_BAND_BP || bp > MAX_LADDER_BAND_BP) return null;
  return bp;
}

export function formatLadderBandLabel(sizeBp: number, unit: LadderSizeUnit): string {
  if (unit === "kb" || sizeBp >= 1000) {
    const kb = sizeBp / 1000;
    const formatted = Number.isInteger(kb)
      ? `${kb}.0`
      : kb >= 10
        ? kb.toFixed(1)
        : Number(kb.toFixed(2)).toString();
    return `${formatted} kb`;
  }
  return `${Math.round(sizeBp)} bp`;
}

export function buildCustomDnaLadder(
  input: BuildCustomLadderInput,
): BuildCustomLadderResult {
  const name = input.name.trim();
  if (!name) {
    return { ok: false, error: "Enter a name for the DNA ladder." };
  }

  const bySize = new Map<number, LadderBand>();

  for (let i = 0; i < input.rows.length; i += 1) {
    const row = input.rows[i];
    if (!row.sizeInput.trim()) continue;
    const sizeBp = parseLadderBandBp(row.sizeInput, row.unit);
    if (sizeBp === null) {
      return {
        ok: false,
        error: `Row ${i + 1} has an invalid size ("${row.sizeInput.trim()}"). Enter a positive number between ${MIN_LADDER_BAND_BP} bp and ${MAX_LADDER_BAND_BP.toLocaleString()} bp.`,
      };
    }
    const weight = row.isReference ? 2.5 : 1.0;
    const existing = bySize.get(sizeBp);
    if (!existing || weight > existing.weight) {
      bySize.set(sizeBp, {
        sizeBp,
        weight,
        label: formatLadderBandLabel(sizeBp, row.unit),
      });
    }
  }

  const bands = Array.from(bySize.values()).sort((a, b) => b.sizeBp - a.sizeBp);
  if (bands.length === 0) {
    return { ok: false, error: "Add at least one valid band size." };
  }

  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32) || "custom_ladder";

  const ladder: DnaLadder = {
    id: input.id ?? `custom_${slug}_${Date.now().toString(36)}`,
    name,
    vendor: "Custom",
    conformation: input.conformation,
    bands,
  };

  return { ok: true, ladder };
}

export function ladderToRowDrafts(ladder: DnaLadder): CustomLadderRowDraft[] {
  return ladder.bands.map((b, idx) => {
    const useKb = b.sizeBp >= 1000 && b.sizeBp % 10 === 0;
    const sizeInput = useKb
      ? Number((b.sizeBp / 1000).toFixed(2)).toString()
      : String(Math.round(b.sizeBp));
    return {
      id: `edit-row-${idx}-${b.sizeBp}`,
      sizeInput,
      unit: useKb ? "kb" : "bp",
      isReference: b.weight >= 2.0,
    };
  });
}
