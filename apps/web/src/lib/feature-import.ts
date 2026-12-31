/**
 * Feature Transfer ("From File") & Offline OpenDB (`OpenPlasmid + FPbase`) helpers.
 *
 * - Transfers annotated features from any source plasmid (Scratchpad, Disk Folder, or external file)
 *   onto a target sequence using circular-aware, orientation-agnostic fuzzy matching.
 * - Lazily fetches and caches `public/feature-packs/open-plasmid-fpbase.cgpack.json`
 *   (368 OpenPlasmid DNA features + 992 FPbase fluorescent proteins) with 0 KB initial bundle impact.
 */

import {
  autoAnnotateConstruct,
  parseFeaturePack,
  reverseComplement,
  type AnnotationHit,
  type Construct,
  type Feature,
  type FeaturePack,
  type FeatureTemplate,
} from "@pstash/bio-core";

export interface FeatureTransferResult {
  newFeatures: Feature[];
  hits: AnnotationHit[];
  sourceFeatureCount: number;
  skippedShortOrEmpty: number;
}

function extractFeatureDna(
  sequence: string,
  feature: Feature,
  topology: Construct["topology"],
): string {
  const seqLen = sequence.length;
  if (seqLen === 0 || !feature.segments || feature.segments.length === 0) {
    return "";
  }
  let raw = "";
  for (const seg of feature.segments) {
    const s = Math.max(0, Math.min(seqLen, seg.start));
    const e = Math.max(0, Math.min(seqLen, seg.end));
    if (s <= e) {
      raw += sequence.slice(s, e);
    } else if (topology === "circular") {
      raw += sequence.slice(s) + sequence.slice(0, e);
    }
  }
  if (feature.strand === -1) {
    return reverseComplement(raw, false);
  }
  return raw;
}

/**
 * Converts all usable features on a source plasmid into `FeatureTemplate[]`
 * suitable for circular-aware fuzzy transfer via `autoAnnotateConstruct`.
 */
export function extractFeatureTemplatesFromConstruct(source: Construct): {
  templates: FeatureTemplate[];
  skipped: number;
  sourceByTemplateId: Map<string, Feature>;
} {
  const templates: FeatureTemplate[] = [];
  const sourceByTemplateId = new Map<string, Feature>();
  let skipped = 0;

  source.features.forEach((feat, idx) => {
    // Skip GenBank whole-record `source` spans which just mirror 1..N
    if (feat.type === "source") {
      skipped++;
      return;
    }
    const dna = extractFeatureDna(source.sequence, feat, source.topology)
      .toUpperCase()
      .replace(/[^ACGTN]/g, "");
    if (dna.length < 6) {
      skipped++;
      return;
    }
    const templateId = `xfer-${idx}-${feat.id}`;
    sourceByTemplateId.set(templateId, feat);
    templates.push({
      id: templateId,
      name: feat.label || feat.name,
      type: feat.type,
      sequence: dna,
      color: feat.color || "#6366F1",
      strand: feat.strand,
      description: feat.notes,
    });
  });

  return { templates, skipped, sourceByTemplateId };
}

/**
 * Scans `target` for every feature present on `source` (handles circular rotation,
 * reverse-complemented Plasmidsaurus reads, and minor SNPs/indels).
 */
export function transferFeaturesFromConstruct(
  target: Construct,
  source: Construct,
  options?: {
    minIdentity?: number;
    minCoverage?: number;
    preserveExisting?: boolean;
  },
): FeatureTransferResult {
  const { templates, skipped, sourceByTemplateId } =
    extractFeatureTemplatesFromConstruct(source);

  if (templates.length === 0) {
    return {
      newFeatures: [],
      hits: [],
      sourceFeatureCount: 0,
      skippedShortOrEmpty: skipped,
    };
  }

  const res = autoAnnotateConstruct(target, {
    featureLibrary: templates,
    customFeatures: [],
    enableProteinSearch: false,
    minIdentity: options?.minIdentity ?? 0.95,
    minCoverage: options?.minCoverage ?? 0.85,
    preserveExisting: options?.preserveExisting ?? true,
    // Allow slightly overlapping transferred features (e.g. tags/linkers inside a CDS)
    maxDuplicateOverlap: 0.92,
  });

  // Preserve original source feature metadata (notes, label, color) where matched
  const hitByKey = new Map<string, AnnotationHit>();
  for (const h of res.hits) {
    hitByKey.set(`${h.name}|${h.strand}|${h.start}|${h.end}`, h);
  }

  const enrichedFeatures = res.newFeatures.map((feat) => {
    const first = feat.segments[0];
    const last = feat.segments[feat.segments.length - 1];
    const key =
      first && last
        ? `${feat.name}|${feat.strand}|${first.start}|${last.end}`
        : "";
    const hit = hitByKey.get(key);
    const orig = hit ? sourceByTemplateId.get(hit.templateId) : undefined;
    if (!orig) return feat;
    return {
      ...feat,
      color: orig.color || feat.color,
      label: orig.label,
      notes: orig.notes
        ? `${orig.notes} (transferred from ${source.name})`
        : `Transferred from ${source.name}`,
    };
  });

  return {
    newFeatures: enrichedFeatures,
    hits: res.hits,
    sourceFeatureCount: templates.length,
    skippedShortOrEmpty: skipped,
  };
}

// ---------------------------------------------------------------------------
// Lazy-loaded Offline OpenPlasmid + FPbase Feature Pack (`.cgpack.json`)
// ---------------------------------------------------------------------------

let cachedOpenPackPromise: Promise<FeaturePack> | null = null;

export function getOpenFeaturePackUrl(): string {
  const base =
    typeof import.meta !== "undefined" &&
    import.meta.env &&
    typeof import.meta.env.BASE_URL === "string"
      ? import.meta.env.BASE_URL
      : "/";
  const cleanBase = base.endsWith("/") ? base : `${base}/`;
  return `${cleanBase}feature-packs/open-plasmid-fpbase.cgpack.json`;
}

export async function loadOpenFeaturePack(): Promise<FeaturePack> {
  if (!cachedOpenPackPromise) {
    cachedOpenPackPromise = (async () => {
      const url = getOpenFeaturePackUrl();
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(
          `Could not load OpenDB feature pack (HTTP ${res.status} at ${url})`,
        );
      }
      const rawJson = await res.text();
      return parseFeaturePack(rawJson);
    })().catch((err) => {
      // Allow retry if transient fetch failure occurs
      cachedOpenPackPromise = null;
      throw err;
    });
  }
  return cachedOpenPackPromise;
}

export async function runOpenDbDeepAnnotate(
  target: Construct,
  customFeatures: readonly FeatureTemplate[] = [],
  options?: {
    minIdentity?: number;
    minProteinIdentity?: number;
  },
): Promise<{
  newFeatures: Feature[];
  hits: AnnotationHit[];
  packStats: FeaturePack["stats"];
}> {
  const pack = await loadOpenFeaturePack();
  const result = autoAnnotateConstruct(target, {
    customFeatures,
    featurePacks: [pack],
    enableProteinSearch: true,
    minIdentity: options?.minIdentity ?? 0.93,
    minProteinIdentity: options?.minProteinIdentity ?? 0.9,
    preserveExisting: true,
  });
  return {
    newFeatures: result.newFeatures,
    hits: result.hits,
    packStats: pack.stats,
  };
}
