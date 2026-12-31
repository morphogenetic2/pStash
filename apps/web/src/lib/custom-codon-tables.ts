/**
 * Persistent local storage for user-imported / genome-derived Custom Organism
 * Codon Usage Tables (Kazusa, CoCoPUTs, EMBOSS .cut, or GenBank/FASTA HEG-DB builds).
 */

import type {
  CodonTable,
  CodonTableSummaryStats,
} from "@pstash/bio-core";

export type CustomCodonSourceKind =
  | "kazusa"
  | "genome_heg"
  | "genome_whole";

export interface CustomCodonTableProfile {
  id: string;
  name: string;
  shortLabel: string;
  sourceKind: CustomCodonSourceKind;
  sourceNote: string;
  table: CodonTable;
  stats: CodonTableSummaryStats;
  createdAt: string;
}

export const CUSTOM_CODON_TABLES_STORAGE_KEY = "pstash.custom-codon-tables.v1";

function getStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore storage access errors in restricted contexts
  }
  return null;
}

function isValidProfile(raw: unknown): raw is CustomCodonTableProfile {
  if (!raw || typeof raw !== "object") return false;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== "string" ||
    typeof obj.name !== "string" ||
    !obj.table ||
    typeof obj.table !== "object"
  ) {
    return false;
  }
  const table = obj.table as Record<string, unknown>;
  return Boolean(
    typeof table.organism === "string" &&
      typeof table.displayName === "string" &&
      table.entries &&
      typeof table.entries === "object" &&
      Object.keys(table.entries as Record<string, unknown>).length >= 48,
  );
}

export function loadCustomCodonTables(): CustomCodonTableProfile[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(CUSTOM_CODON_TABLES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidProfile);
  } catch {
    return [];
  }
}

export function saveCustomCodonTables(
  profiles: readonly CustomCodonTableProfile[],
): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(CUSTOM_CODON_TABLES_STORAGE_KEY, JSON.stringify(profiles));
  } catch {
    // ignore quota errors
  }
}

export function upsertCustomCodonTable(
  profile: CustomCodonTableProfile,
): CustomCodonTableProfile[] {
  const existing = loadCustomCodonTables();
  const idx = existing.findIndex((p) => p.id === profile.id);
  const next =
    idx >= 0
      ? existing.map((p, i) => (i === idx ? profile : p))
      : [profile, ...existing];
  saveCustomCodonTables(next);
  return next;
}

export function deleteCustomCodonTable(id: string): CustomCodonTableProfile[] {
  const next = loadCustomCodonTables().filter((p) => p.id !== id);
  saveCustomCodonTables(next);
  return next;
}

export function makeShortOrganismLabel(name: string): string {
  const trimmed = name.trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2 && parts[0].length > 2) {
    return `${parts[0][0]}. ${parts[1]}`.slice(0, 18);
  }
  return trimmed.slice(0, 18) || "Custom";
}
