/**
 * Converts uploaded/dropped sequencing files (`.ab1`, `.fastq`, `.fasta`, `.gbk`, `.dna`, `.ape`, `.pstash.json`)
 * or existing Scratchpad `Construct`s into `ReferenceAlignmentSampleInput[]` for Alignment Studio,
 * preserving sample features when loaded from annotated formats like Plasmidsaurus `.gbk`.
 */

import {
  parseFasta,
  parseFastq,
  parseMultipleConstructs,
  parseTrace,
  trimByMottQuality,
  type Ab1TraceData,
  type Construct,
  type ReferenceAlignmentSampleInput,
} from "@pstash/bio-core";

export function ab1TraceToAlignmentSample(
  trace: Ab1TraceData,
  idx = 0,
): ReferenceAlignmentSampleInput {
  let start = Math.max(0, trace.trimStart);
  let end = trace.trimEnd > start ? trace.trimEnd : trace.sequence.length;
  if (trace.qualities.length > 0) {
    const mott = trimByMottQuality(trace.qualities, 0.05);
    if (mott.trimmedLength >= 15) {
      start = Math.min(mott.trimStart, trace.sequence.length);
      end = Math.min(mott.trimEnd, trace.sequence.length);
    }
  }
  const trimmed = trace.sequence.slice(start, end);
  return {
    id: `sanger-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    name: trace.sampleName || trace.fileName,
    sequence: trimmed.length >= 10 ? trimmed : trace.sequence,
    sourceKind: "sanger",
    rawLength: trace.sequence.length,
  };
}

export function constructToAlignmentSample(
  c: Construct,
  idx = 0,
): ReferenceAlignmentSampleInput {
  return {
    id: `sample-${c.id}-${Date.now()}-${idx}`,
    name: c.name,
    sequence: c.sequence,
    sourceKind: "construct",
    sampleFeatures: c.features.length > 0 ? c.features : undefined,
    rawLength: c.sequence.length,
  };
}

export async function parseFilesToAlignmentSamples(
  files: FileList | File[],
): Promise<ReferenceAlignmentSampleInput[]> {
  const list = Array.from(files);
  const out: ReferenceAlignmentSampleInput[] = [];

  for (let fi = 0; fi < list.length; fi++) {
    const file = list[fi];
    const lower = file.name.toLowerCase();
    const bytes = new Uint8Array(await file.arrayBuffer());

    if (
      lower.endsWith(".ab1") ||
      lower.endsWith(".abi") ||
      lower.endsWith(".fsa") ||
      lower.endsWith(".scf") ||
      lower.endsWith(".ztr")
    ) {
      const trace = parseTrace(bytes, file.name);
      out.push(ab1TraceToAlignmentSample(trace, fi));
      continue;
    }

    if (
      lower.endsWith(".fastq") ||
      lower.endsWith(".fq") ||
      lower.endsWith(".fastq.gz") ||
      lower.endsWith(".fq.gz")
    ) {
      const reads = parseFastq(bytes);
      // Cap very large raw read piles to top longest reads for direct pairwise alignment view
      const sorted =
        reads.length > 12
          ? [...reads].sort((a, b) => b.sequence.length - a.sequence.length).slice(0, 12)
          : reads;
      sorted.forEach((r, idx) => {
        if (r.sequence.length > 0) {
          out.push({
            id: `fq-${Date.now()}-${fi}-${idx}`,
            name: sorted.length === 1 ? file.name : `${r.id || file.name}`,
            sequence: r.sequence,
            sourceKind: "consensus",
            rawLength: r.sequence.length,
          });
        }
      });
      continue;
    }

    if (
      lower.endsWith(".fasta") ||
      lower.endsWith(".fa") ||
      lower.endsWith(".fna") ||
      lower.endsWith(".fas")
    ) {
      const records = parseFasta(bytes, file.name);
      records.forEach((c, idx) => {
        if (c.sequence.length > 0) {
          out.push({
            id: `fa-${Date.now()}-${fi}-${idx}`,
            name: records.length === 1 ? file.name.replace(/\.(fasta|fa|fna|fas)$/i, "") : c.name,
            sequence: c.sequence,
            sourceKind: "consensus",
            rawLength: c.sequence.length,
          });
        }
      });
      continue;
    }

    // Annotated formats (.gbk, .gb, .dna, .ape, .embl, .pstash.json) — preserve sample features!
    const constructs = parseMultipleConstructs(bytes, file.name);
    if (constructs.length > 0) {
      constructs.forEach((c, idx) => {
        if (c.moleculeType !== "protein" && c.sequence.length > 0) {
          out.push({
            id: `rec-${Date.now()}-${fi}-${idx}`,
            name:
              c.name && c.name !== "Untitled"
                ? c.name
                : file.name.replace(/\.(gbk|gb|gbff|dna|ape|pstash\.json|json)$/i, ""),
            sequence: c.sequence,
            sourceKind: "consensus",
            sampleFeatures: c.features.length > 0 ? c.features : undefined,
            rawLength: c.sequence.length,
          });
        }
      });
    } else {
      // Fallback: try trace then FASTA
      try {
        const trace = parseTrace(bytes, file.name);
        out.push(ab1TraceToAlignmentSample(trace, fi));
      } catch {
        const records = parseFasta(bytes, file.name);
        records.forEach((c, idx) => {
          if (c.sequence.length > 0) {
            out.push({
              id: `fb-${Date.now()}-${fi}-${idx}`,
              name: c.name || file.name,
              sequence: c.sequence,
              sourceKind: "consensus",
              rawLength: c.sequence.length,
            });
          }
        });
      }
    }
  }

  return out;
}
