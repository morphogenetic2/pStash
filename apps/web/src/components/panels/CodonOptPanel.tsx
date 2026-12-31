import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  CopyPlus,
  Cpu,
  Database,
  Dna,
  Download,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
} from "lucide-react";
import {
  optimizeCodons,
  reverseComplement,
  type CloningHistoryNode,
  type CodonOptimizationMethod,
  type CodonOptimizeResult,
  type CodonTable,
  type Construct,
  type Feature,
  type TargetOrganism,
} from "@pstash/bio-core";
import {
  deleteCustomCodonTable,
  loadCustomCodonTables,
  upsertCustomCodonTable,
  type CustomCodonTableProfile,
} from "../../lib/custom-codon-tables";
import type { InspectorPanelProps } from "./types";
import {
  copyToClipboard,
  downloadTextFile,
  getFeatureSpan,
  getPanelPalette,
  isDnaConstruct,
  mapFeatureOffsetToConstructRange,
} from "./panelTheme";
import {
  MetricHelpPopover,
  NonDnaGuard,
  SCIENTIFIC_HELP,
} from "./MetricHelpPopover";
import { CustomCodonTableModal } from "./CustomCodonTableModal";

interface BuiltInOrganismMeta {
  id: TargetOrganism;
  label: string;
  sub: string;
  group: "bacteria" | "eukaryote";
  geneticCode: number;
  defaultMinGc: number;
  defaultMaxGc: number;
}

const BUILTIN_ORGANISMS: readonly BuiltInOrganismMeta[] = [
  // Bacteria (Gram-negative & Gram-positive / Lactic Acid Bacteria)
  {
    id: "ecoli",
    label: "E. coli",
    sub: "K-12 · 51% GC",
    group: "bacteria",
    geneticCode: 11,
    defaultMinGc: 35,
    defaultMaxGc: 65,
  },
  {
    id: "bsubtilis",
    label: "B. subtilis",
    sub: "168 · 44% GC",
    group: "bacteria",
    geneticCode: 11,
    defaultMinGc: 28,
    defaultMaxGc: 60,
  },
  {
    id: "llactis",
    label: "L. lactis",
    sub: "IL1403 · 35% GC",
    group: "bacteria",
    geneticCode: 11,
    defaultMinGc: 20,
    defaultMaxGc: 55,
  },
  {
    id: "lplantarum",
    label: "L. plantarum",
    sub: "WCFS1 · 45% GC",
    group: "bacteria",
    geneticCode: 11,
    defaultMinGc: 30,
    defaultMaxGc: 62,
  },
  {
    id: "lacidophilus",
    label: "L. acidophilus",
    sub: "NCFM · 35% GC",
    group: "bacteria",
    geneticCode: 11,
    defaultMinGc: 20,
    defaultMaxGc: 55,
  },
  // Eukaryotes
  {
    id: "human",
    label: "Human",
    sub: "H. sapiens",
    group: "eukaryote",
    geneticCode: 1,
    defaultMinGc: 35,
    defaultMaxGc: 65,
  },
  {
    id: "mouse",
    label: "Mouse",
    sub: "M. musculus",
    group: "eukaryote",
    geneticCode: 1,
    defaultMinGc: 35,
    defaultMaxGc: 65,
  },
  {
    id: "yeast",
    label: "Yeast",
    sub: "S. cerevisiae",
    group: "eukaryote",
    geneticCode: 1,
    defaultMinGc: 25,
    defaultMaxGc: 58,
  },
  {
    id: "cho",
    label: "CHO",
    sub: "C. griseus",
    group: "eukaryote",
    geneticCode: 1,
    defaultMinGc: 35,
    defaultMaxGc: 65,
  },
  {
    id: "insect",
    label: "Insect",
    sub: "Sf9",
    group: "eukaryote",
    geneticCode: 1,
    defaultMinGc: 32,
    defaultMaxGc: 64,
  },
];

const URV_METHODS: ReadonlyArray<{
  id: CodonOptimizationMethod;
  label: string;
  desc: string;
}> = [
  {
    id: "guided_random",
    label: "Guided Random",
    desc: "Monte Carlo weighted by host codon frequencies — high CAI with natural ENc (~32–45) so tRNAs aren't depleted.",
  },
  {
    id: "one_aa_one_codon",
    label: "1 AA – 1 Codon",
    desc: "Maximizes CAI using the single most frequent codon per amino acid (ENc → 20; classic URV max-CAI mode).",
  },
  {
    id: "intermediate",
    label: "Intermediate",
    desc: "Upgrades weak/rare codons while keeping already well-adapted original codons to minimize sequence edits.",
  },
];

const FORBIDDEN_ENZYME_PRESETS = [
  "BsaI",
  "BsmBI",
  "BbsI",
  "EcoRI",
  "BamHI",
  "HindIII",
  "XhoI",
  "NotI",
  "SapI",
];

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function slugForConstruct(id: string): string {
  return id.replace(/^custom:/, "").replace(/[^a-zA-Z0-9_-]+/g, "_");
}

function spliceStrandAwareCds(
  construct: Construct,
  optimizedCodingSeq: string,
  start: number,
  end: number,
  wrapsOrigin: boolean,
  strand: 1 | -1 | 0,
  organismLabel: string,
  codonsChanged: number,
  targetName: string,
): Construct {
  const forwardReplacement =
    strand === -1
      ? reverseComplement(optimizedCodingSeq, false)
      : optimizedCodingSeq;
  const full = construct.sequence.toUpperCase();
  let newSeq: string;
  if (wrapsOrigin) {
    const tailLen = full.length - start;
    newSeq =
      forwardReplacement.slice(tailLen) +
      full.slice(end, start) +
      forwardReplacement.slice(0, tailLen);
  } else {
    newSeq = full.slice(0, start) + forwardReplacement + full.slice(end);
  }

  const now = new Date().toISOString();
  const historyNode: CloningHistoryNode = {
    id: `hist-codon-opt-${slugForConstruct(organismLabel)}-${Date.now()}`,
    timestamp: now,
    operation: "codon_optimization",
    summary: `Codon-optimized ${targetName} [${start + 1}..${end}] for ${organismLabel} (${codonsChanged} synonymous codons changed)`,
    parentIds: [construct.id],
    parentNames: [construct.name],
    parameters: {
      organism: organismLabel,
      cdsStart: start,
      cdsEnd: end,
      strand,
      codonsChanged,
    },
  };

  return {
    ...construct,
    sequence: newSeq,
    history: [...construct.history, historyNode],
    metadata: {
      ...construct.metadata,
      updatedAt: now,
    },
  };
}

function buildReverseTranslatedConstruct(
  sourceProtein: Construct,
  opt: CodonOptimizeResult,
  organismId: string,
  organismLabel: string,
): Construct {
  const now = new Date().toISOString();
  const slug = slugForConstruct(organismId);
  const newName = `${sourceProtein.name}_${slug}_opt`;

  return {
    schemaVersion: "1.0.0",
    id: `construct-revtrans-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: newName,
    description: `Reverse-translated & codon-optimized from protein "${sourceProtein.name}" for ${organismLabel} (${opt.method}, CAI ${opt.optimizedCai.toFixed(2)}, ENc ${opt.optimizedEnc.toFixed(1)}, GC ${opt.optimizedGcPercent.toFixed(1)}%)`,
    topology: "linear",
    moleculeType: "dsDNA",
    sequence: opt.optimizedSequence,
    features: [
      {
        id: `feat-cds-${Date.now()}`,
        name: sourceProtein.name,
        type: "CDS",
        segments: [{ start: 0, end: opt.optimizedSequence.length }],
        strand: 1,
        color: "#6366F1",
        notes: `Reverse-translated for ${organismLabel}; CAI ${opt.optimizedCai.toFixed(2)}, ENc ${opt.optimizedEnc.toFixed(1)}, GC ${opt.optimizedGcPercent.toFixed(1)}%`,
      },
    ],
    primers: [],
    history: [
      {
        id: `hist-revtrans-${slug}-${Date.now()}`,
        timestamp: now,
        operation: "codon_optimization",
        summary: `Reverse-translated & codon-optimized ${sourceProtein.name} (${opt.proteinSequence.length} aa -> ${opt.optimizedSequence.length} bp) for ${organismLabel}`,
        parentIds: [sourceProtein.id],
        parentNames: [sourceProtein.name],
        parameters: {
          organism: organismId,
          method: opt.method,
          mode: "reverse_translate",
          optimizedCai: opt.optimizedCai,
          optimizedEnc: opt.optimizedEnc,
          optimizedGcPercent: opt.optimizedGcPercent,
        },
      },
    ],
    alignments: [],
    metadata: {
      createdAt: now,
      updatedAt: now,
      sourceFormat: "pstash",
      methylation: { dam: true, dcm: true, cpg: false },
      tags: ["codon-optimized", "reverse-translated", slug],
    },
  };
}

function mapCdsOffsetToConstructRange(
  offsetInCds: number,
  spanLen: number,
  cdsStart: number,
  cdsLength: number,
  strand: 1 | -1 | 0,
  seqLen: number,
  topology: Construct["topology"] = "circular",
  feature?: Feature,
): { start: number; end: number } {
  if (seqLen === 0) return { start: 0, end: 0 };
  if (feature && feature.segments.length > 0) {
    const mapped = mapFeatureOffsetToConstructRange(
      feature,
      offsetInCds,
      offsetInCds + spanLen,
      seqLen,
      topology,
    );
    return { start: mapped.start, end: mapped.end };
  }
  const fwdOffset =
    strand === -1
      ? Math.max(0, cdsLength - offsetInCds - spanLen)
      : offsetInCds;
  const start = mod(cdsStart + fwdOffset, seqLen);
  const rawEnd = start + spanLen;
  const end =
    topology === "circular" && rawEnd > seqLen
      ? mod(rawEnd, seqLen) || seqLen
      : Math.min(seqLen, rawEnd);
  return { start, end: end === start ? Math.min(seqLen, start + 1) : end };
}

export const CodonOptPanel: React.FC<InspectorPanelProps> = ({
  construct,
  selection,
  theme,
  onSelectRange,
  onUpdateConstruct,
  onCreateConstruct,
  onCopyCli,
}) => {
  const p = getPanelPalette(theme);
  const seqLen = construct.sequence.length;
  const isProtein = construct.moleculeType === "protein";

  const cdsFeatures = useMemo<Feature[]>(() => {
    return construct.features.filter(
      (f) =>
        (f.type === "CDS" || f.type === "reporter" || f.type === "gene") &&
        f.segments.length > 0,
    );
  }, [construct.features]);

  const [selectedTarget, setSelectedTarget] = useState<string>(() =>
    cdsFeatures[0] ? `feat:${cdsFeatures[0].id}` : "selection",
  );
  const [organism, setOrganism] = useState<string>("ecoli");
  const [customProfiles, setCustomProfiles] = useState<CustomCodonTableProfile[]>(
    () => loadCustomCodonTables(),
  );
  const [customModalOpen, setCustomModalOpen] = useState(false);

  // URV OPTIMIZER controls
  const [method, setMethod] = useState<CodonOptimizationMethod>("guided_random");
  const [minGcPercent, setMinGcPercent] = useState<number>(35);
  const [maxGcPercent, setMaxGcPercent] = useState<number>(65);
  const [translationTable, setTranslationTable] = useState<number>(11);
  const [avoidShineDalgarno, setAvoidShineDalgarno] = useState<boolean>(true);
  const [rareCodonThreshold, setRareCodonThreshold] = useState<number>(0.1);
  const [maxHomopolymer, setMaxHomopolymer] = useState<number>(5);
  const [customMotifsInput, setCustomMotifsInput] = useState<string>("");
  const [seed, setSeed] = useState<number>(1337);
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);

  const [avoidEnzymes, setAvoidEnzymes] = useState<string[]>([
    "BsaI",
    "BsmBI",
    "BbsI",
    "EcoRI",
    "BamHI",
  ]);
  const [result, setResult] = useState<{
    opt: CodonOptimizeResult;
    updatedConstruct: Construct;
    targetName: string;
    organismLabel: string;
    start: number;
    end: number;
    cdsLength: number;
    strand: 1 | -1 | 0;
    feature?: Feature;
    isProteinMode: boolean;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCli, setCopiedCli] = useState(false);
  const [appliedNotice, setAppliedNotice] = useState(false);
  const [savedNewNotice, setSavedNewNotice] = useState(false);

  // Active organism resolution (built-in vs saved custom profile)
  const activeCustomProfile = useMemo(
    () => customProfiles.find((prof) => prof.id === organism) ?? null,
    [customProfiles, organism],
  );
  const activeBuiltIn = useMemo(
    () => BUILTIN_ORGANISMS.find((o) => o.id === organism) ?? null,
    [organism],
  );
  const activeOrganismLabel =
    activeCustomProfile?.name ?? activeBuiltIn?.label ?? organism;

  const selectHostOrganism = (nextId: string, profilesOverride?: CustomCodonTableProfile[]) => {
    setOrganism(nextId);
    setResult(null);
    setAppliedNotice(false);
    setSavedNewNotice(false);

    const list = profilesOverride ?? customProfiles;
    const custom = list.find((prof) => prof.id === nextId);
    if (custom) {
      setMinGcPercent(custom.stats.suggestedMinGc);
      setMaxGcPercent(custom.stats.suggestedMaxGc);
      setTranslationTable(custom.table.geneticCode || 11);
      setAvoidShineDalgarno(
        custom.table.geneticCode === 11 || custom.table.geneticCode === 4,
      );
      return;
    }
    const builtIn = BUILTIN_ORGANISMS.find((o) => o.id === nextId);
    if (builtIn) {
      setMinGcPercent(builtIn.defaultMinGc);
      setMaxGcPercent(builtIn.defaultMaxGc);
      setTranslationTable(builtIn.geneticCode);
      setAvoidShineDalgarno(builtIn.group === "bacteria");
    }
  };

  // P1: Only reset full panel state on construct.id switch (NOT on feature edits/undo)
  useEffect(() => {
    setSelectedTarget(
      cdsFeatures[0] ? `feat:${cdsFeatures[0].id}` : "selection",
    );
    setResult(null);
    setErrorMsg(null);
    setAppliedNotice(false);
    setSavedNewNotice(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [construct.id]);

  // Separately repair selectedTarget ONLY if the chosen feature ID was deleted
  useEffect(() => {
    if (selectedTarget.startsWith("feat:")) {
      const id = selectedTarget.slice("feat:".length);
      if (!cdsFeatures.some((f) => f.id === id)) {
        setSelectedTarget(
          cdsFeatures[0] ? `feat:${cdsFeatures[0].id}` : "selection",
        );
      }
    }
  }, [cdsFeatures, selectedTarget]);

  const resolvedTarget = useMemo(() => {
    if (isProtein) return null;
    if (selectedTarget === "selection") {
      if (selection && selection.end !== selection.start) {
        const wraps =
          selection.wrapsOrigin ??
          (construct.topology === "circular" && selection.start > selection.end);
        const length = wraps
          ? seqLen - selection.start + selection.end
          : selection.end - selection.start;
        return {
          name: `Selection ${selection.start + 1}..${selection.end}`,
          start: selection.start,
          end: selection.end,
          length,
          wrapsOrigin: wraps,
          strand: 1 as const,
          feature: undefined as Feature | undefined,
        };
      }
      return null;
    }
    if (selectedTarget.startsWith("feat:")) {
      const id = selectedTarget.slice("feat:".length);
      const feat = cdsFeatures.find((f) => f.id === id);
      if (feat) {
        const span = getFeatureSpan(feat, seqLen);
        return {
          name: feat.name,
          start: span.start,
          end: span.end,
          length: span.length,
          wrapsOrigin: span.wrapsOrigin,
          strand: feat.strand,
          feature: feat,
        };
      }
    }
    return null;
  }, [isProtein, selectedTarget, cdsFeatures, selection, seqLen, construct.topology]);

  const parsedCustomMotifs = useMemo(
    () =>
      customMotifsInput
        .split(/[\s,;]+/)
        .map((m) => m.trim().toUpperCase())
        .filter((m) => m.length >= 3),
    [customMotifsInput],
  );

  const cliCommand = useMemo(() => {
    const fileSlug = `${construct.name.replace(/[^a-zA-Z0-9_-]/g, "_")}.pstash`;
    const avoidFlag =
      avoidEnzymes.length > 0 ? ` --avoid ${avoidEnzymes.join(",")}` : "";
    const rangeFlag =
      !isProtein && resolvedTarget
        ? ` --cds-start ${resolvedTarget.start + 1} --cds-end ${resolvedTarget.end}`
        : "";
    return `pstash codon-opt ${fileSlug} --organism ${slugForConstruct(organism)}${avoidFlag}${rangeFlag}`;
  }, [construct.name, organism, avoidEnzymes, isProtein, resolvedTarget]);

  const codonDiffs = useMemo(() => {
    if (!result || result.isProteinMode) return [];
    const orig = result.opt.originalSequence;
    const optSeq = result.opt.optimizedSequence;
    const prot = result.opt.proteinSequence;
    const totalCodons = Math.floor(Math.min(orig.length, optSeq.length) / 3);
    const diffs: Array<{
      pos: number;
      aa: string;
      from: string;
      to: string;
      constructStart: number;
      constructEnd: number;
    }> = [];
    for (let i = 0; i < totalCodons; i++) {
      const c1 = orig.slice(i * 3, i * 3 + 3);
      const c2 = optSeq.slice(i * 3, i * 3 + 3);
      if (c1 !== c2) {
        const range = mapCdsOffsetToConstructRange(
          i * 3,
          3,
          result.start,
          result.cdsLength,
          result.strand,
          seqLen,
          construct.topology,
          result.feature,
        );
        diffs.push({
          pos: i + 1,
          aa: prot[i] ?? "?",
          from: c1,
          to: c2,
          constructStart: range.start,
          constructEnd: range.end,
        });
      }
    }
    return diffs;
  }, [result, seqLen, construct.topology]);

  if (!isDnaConstruct(construct) && !isProtein) {
    return (
      <NonDnaGuard
        construct={construct}
        panelName="Codon Optimization"
        theme={theme}
      />
    );
  }

  const toggleEnzyme = (enz: string) => {
    setAvoidEnzymes((prev) =>
      prev.includes(enz) ? prev.filter((e) => e !== enz) : [...prev, enz],
    );
    setResult(null);
    setAppliedNotice(false);
    setSavedNewNotice(false);
  };

  const runOptimization = (overrideSeed?: number) => {
    setErrorMsg(null);
    setAppliedNotice(false);
    setSavedNewNotice(false);

    const effectiveSeed = overrideSeed ?? seed;
    const safeMinGc = Math.max(0, Math.min(95, minGcPercent));
    const safeMaxGc = Math.max(safeMinGc + 5, Math.min(100, maxGcPercent));
    const customTable: CodonTable | undefined = activeCustomProfile?.table;

    const commonOpts = {
      organism,
      method,
      avoidEnzymes,
      avoidMotifs: parsedCustomMotifs,
      avoidShineDalgarno,
      rareCodonThreshold,
      minGcPercent: safeMinGc,
      maxGcPercent: safeMaxGc,
      maxHomopolymer,
      translationTable,
      seed: effectiveSeed,
    };

    if (isProtein) {
      const cleanProtein = construct.sequence.replace(/\s+/g, "").toUpperCase();
      if (cleanProtein.length < 3) {
        setErrorMsg(
          "Protein sequence must be at least 3 amino acids to reverse-translate.",
        );
        return;
      }
      try {
        const opt = optimizeCodons(cleanProtein, commonOpts, {
          inputType: "protein",
          codonTable: customTable,
        });
        const newConstruct = buildReverseTranslatedConstruct(
          construct,
          opt,
          organism,
          activeOrganismLabel,
        );
        setResult({
          opt,
          updatedConstruct: newConstruct,
          targetName: construct.name,
          organismLabel: activeOrganismLabel,
          start: 0,
          end: opt.optimizedSequence.length,
          cdsLength: opt.optimizedSequence.length,
          strand: 1,
          isProteinMode: true,
        });
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Protein reverse-translation failed.",
        );
      }
      return;
    }

    if (!resolvedTarget || resolvedTarget.length < 9) {
      setErrorMsg(
        selectedTarget === "selection"
          ? "No active sequence selection (>= 9 bp). Drag-select a coding region on the map/sequence or pick a CDS feature."
          : "Select a CDS feature or a coding sequence range (>= 9 bp) to optimize.",
      );
      return;
    }

    try {
      const opt = optimizeCodons(
        construct,
        {
          ...commonOpts,
          ...(resolvedTarget.feature
            ? { featureName: resolvedTarget.feature.name }
            : {}),
          cdsStart: resolvedTarget.start,
          cdsEnd: resolvedTarget.end,
          cdsStrand: resolvedTarget.strand === -1 ? -1 : 1,
        },
        { codonTable: customTable },
      );
      const updatedConstruct =
        opt.updatedConstruct ??
        spliceStrandAwareCds(
          construct,
          opt.optimizedSequence,
          resolvedTarget.start,
          resolvedTarget.end,
          resolvedTarget.wrapsOrigin,
          resolvedTarget.strand,
          activeOrganismLabel,
          opt.codonsChanged,
          resolvedTarget.name,
        );

      setResult({
        opt,
        updatedConstruct,
        targetName: resolvedTarget.name,
        organismLabel: activeOrganismLabel,
        start: resolvedTarget.start,
        end: resolvedTarget.end,
        cdsLength: resolvedTarget.length,
        strand: resolvedTarget.strand,
        feature: resolvedTarget.feature,
        isProteinMode: false,
      });
      onSelectRange(resolvedTarget.start, resolvedTarget.end);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Codon optimization failed.",
      );
    }
  };

  const handleReroll = () => {
    const nextSeed = ((seed * 1664525 + 1013904223) >>> 0) % 999999 + 1;
    setSeed(nextSeed);
    runOptimization(nextSeed);
  };

  const handleCopyCli = async () => {
    await copyToClipboard(cliCommand);
    onCopyCli?.(cliCommand);
    setCopiedCli(true);
    setTimeout(() => setCopiedCli(false), 1600);
  };

  const handleApply = () => {
    if (!result || result.isProteinMode || appliedNotice) return;
    onUpdateConstruct(
      result.updatedConstruct,
      `Codon-optimized ${result.targetName} for ${result.organismLabel}`,
    );
    setAppliedNotice(true);
  };

  const handleSaveAsNewConstruct = () => {
    if (!result) return;
    const now = new Date().toISOString();
    const slug = slugForConstruct(organism);
    const newConstruct: Construct = result.isProteinMode
      ? result.updatedConstruct
      : {
          ...result.updatedConstruct,
          id: `construct-codon-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: `${construct.name}_${slug}_opt`,
          metadata: {
            ...result.updatedConstruct.metadata,
            createdAt: now,
            updatedAt: now,
            tags: Array.from(
              new Set([
                ...(result.updatedConstruct.metadata.tags ?? []),
                "codon-optimized",
                slug,
              ]),
            ),
          },
        };

    if (onCreateConstruct) {
      onCreateConstruct(newConstruct);
    } else {
      const safeName = newConstruct.name.replace(/[^a-zA-Z0-9_-]/g, "_");
      downloadTextFile(
        JSON.stringify(newConstruct, null, 2),
        `${safeName}.pstash.json`,
        "application/json;charset=utf-8",
      );
    }
    setSavedNewNotice(true);
  };

  const bacterialOrganisms = BUILTIN_ORGANISMS.filter((o) => o.group === "bacteria");
  const eukaryoticOrganisms = BUILTIN_ORGANISMS.filter((o) => o.group === "eukaryote");
  const activeMethodMeta = URV_METHODS.find((m) => m.id === method) ?? URV_METHODS[0];

  return (
    <div className={`flex h-full flex-col ${p.root}`}>
      {/* Header & Configuration (Scrollable wrapper keeps controls reachable on smaller screens) */}
      <div className="flex-1 overflow-y-auto">
        <div className={`border-b ${p.border} px-3 py-2.5 space-y-2.5`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Cpu
                className={`h-3.5 w-3.5 shrink-0 ${
                  p.isDark ? "text-indigo-400" : "text-indigo-700"
                }`}
              />
              <span className="truncate text-xs font-semibold tracking-tight">
                Codon Optimization
              </span>
              <MetricHelpPopover
                title="CAI Score & URV Optimization"
                body={SCIENTIFIC_HELP.cai}
                theme={theme}
              />
            </div>
            <button
              type="button"
              onClick={handleCopyCli}
              className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer ${p.buttonSecondary}`}
              title={cliCommand}
            >
              {copiedCli ? (
                <Check
                  className={`h-3 w-3 ${
                    p.isDark ? "text-emerald-400" : "text-emerald-700"
                  }`}
                />
              ) : (
                <Terminal className="h-3 w-3" />
              )}
              {copiedCli ? "Copied CLI" : "Copy CLI"}
            </button>
          </div>

          {/* Protein Mode Banner vs CDS Feature Selector */}
          {isProtein ? (
            <div
              className={`rounded-lg border px-2.5 py-2 text-[11px] leading-snug ${
                p.isDark
                  ? "border-indigo-400/35 bg-indigo-500/15 text-indigo-200"
                  : "border-indigo-300 bg-indigo-50 text-indigo-900"
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <Dna className="h-3.5 w-3.5 shrink-0" />
                Protein Reverse-Translation Mode
              </div>
              <p className="mt-0.5 opacity-90">
                Back-translate <strong>{construct.name}</strong> (
                {seqLen.toLocaleString()} aa) into a codon-optimized dsDNA
                construct ({(seqLen * 3).toLocaleString()} bp).
              </p>
            </div>
          ) : (
            <div>
              <label
                htmlFor="codon-target-cds"
                className={`mb-1 block text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}
              >
                Target CDS
              </label>
              <select
                id="codon-target-cds"
                value={selectedTarget}
                onChange={(e) => {
                  setSelectedTarget(e.target.value);
                  setResult(null);
                  setAppliedNotice(false);
                  setSavedNewNotice(false);
                }}
                className={`w-full rounded-md px-2 py-1.5 text-xs ${p.input}`}
              >
                {cdsFeatures.map((f) => {
                  const span = getFeatureSpan(f, seqLen);
                  return (
                    <option key={f.id} value={`feat:${f.id}`}>
                      {f.name} ({span.start + 1}..{span.end} ·{" "}
                      {Math.floor(span.length / 3)} aa
                      {f.strand === -1 ? " · rev" : ""})
                    </option>
                  );
                })}
                <option value="selection">
                  {selection
                    ? `Current Selection (${selection.start + 1}..${selection.end})`
                    : "Current Selection (none active)"}
                </option>
              </select>
            </div>
          )}

          {/* Host Expression Organism Picker (Bacteria + Eukaryotes + Custom / HEG-DB) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <span
                className={`text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}
              >
                Host Organism
              </span>
              <button
                type="button"
                onClick={() => setCustomModalOpen(true)}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer ${p.buttonSecondary}`}
                title="Import Kazusa/CoCoPUTs table or build a ribosomal HEG-DB table from any bacterial genome"
              >
                <Database className="h-3 w-3" />
                + Custom / HEG
              </button>
            </div>

            <div className={`text-[10px] font-medium ${p.textMuted}`}>
              Bacteria (Code 11)
            </div>
            <div className="grid grid-cols-2 gap-1">
              {bacterialOrganisms.map((org) => (
                <button
                  key={org.id}
                  type="button"
                  onClick={() => selectHostOrganism(org.id)}
                  className={`rounded-md px-2 py-1 text-left cursor-pointer transition-colors ${
                    organism === org.id ? p.chipActive : p.chipInactive
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight truncate">
                    {org.label}
                  </div>
                  <div className="text-[10px] opacity-75 truncate">{org.sub}</div>
                </button>
              ))}
            </div>

            <div className={`text-[10px] font-medium pt-0.5 ${p.textMuted}`}>
              Eukaryotes
            </div>
            <div className="grid grid-cols-3 gap-1">
              {eukaryoticOrganisms.map((org) => (
                <button
                  key={org.id}
                  type="button"
                  onClick={() => selectHostOrganism(org.id)}
                  className={`rounded-md px-1.5 py-1 text-left cursor-pointer transition-colors ${
                    organism === org.id ? p.chipActive : p.chipInactive
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight truncate">
                    {org.label}
                  </div>
                  <div className="text-[10px] opacity-75 truncate">{org.sub}</div>
                </button>
              ))}
            </div>

            {customProfiles.length > 0 && (
              <>
                <div className={`text-[10px] font-medium pt-0.5 ${p.textMuted}`}>
                  Custom / HEG-DB Profiles
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {customProfiles.map((prof) => (
                    <button
                      key={prof.id}
                      type="button"
                      onClick={() => selectHostOrganism(prof.id)}
                      title={`${prof.name} — ${prof.sourceNote} (GC ${prof.stats.gcPercent.toFixed(1)}%, GC3 ${prof.stats.gc3.toFixed(1)}%)`}
                      className={`rounded-md px-2 py-1 text-left cursor-pointer transition-colors ${
                        organism === prof.id ? p.chipActive : p.chipInactive
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold leading-tight truncate">
                          {prof.shortLabel}
                        </span>
                        <span className="text-[9px] font-mono uppercase opacity-80 shrink-0">
                          {prof.sourceKind === "genome_heg"
                            ? "HEG"
                            : prof.sourceKind === "kazusa"
                              ? "CUT"
                              : "CDS"}
                        </span>
                      </div>
                      <div className="text-[10px] opacity-75 truncate">
                        {prof.stats.gcPercent.toFixed(0)}% GC · GC3 {prof.stats.gc3.toFixed(0)}%
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* URV OPTIMIZER Strategy Selector */}
          <div className="space-y-1">
            <span
              className={`block text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}
            >
              Optimization Method (URV)
            </span>
            <div className="grid grid-cols-3 gap-1">
              {URV_METHODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMethod(m.id);
                    setResult(null);
                    setAppliedNotice(false);
                    setSavedNewNotice(false);
                  }}
                  className={`rounded-md px-1.5 py-1 text-center text-[10.5px] font-semibold cursor-pointer transition-colors ${
                    method === m.id ? p.chipActive : p.chipInactive
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className={`text-[10.5px] leading-snug ${p.textMuted}`}>
              {activeMethodMeta.desc}
            </p>
          </div>

          {/* Forbidden Restriction Enzymes */}
          <div>
            <span
              className={`mb-1 block text-[11px] font-semibold uppercase tracking-wider ${p.textMuted}`}
            >
              Eliminate Forbidden Restriction Sites
            </span>
            <div className="flex flex-wrap gap-1">
              {FORBIDDEN_ENZYME_PRESETS.map((enz) => {
                const active = avoidEnzymes.includes(enz);
                return (
                  <button
                    key={enz}
                    type="button"
                    onClick={() => toggleEnzyme(enz)}
                    className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-medium cursor-pointer transition-colors ${
                      active ? p.chipActive : p.chipInactive
                    }`}
                  >
                    {active ? "✓ " : ""}
                    {enz}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Collapsible Advanced URV / Bacterial Settings */}
          <div className={`rounded-lg border ${p.border} overflow-hidden`}>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className={`w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-medium cursor-pointer ${p.surfaceHover}`}
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <SlidersHorizontal className="h-3 w-3 opacity-75 shrink-0" />
                <span className="truncate">
                  GC {minGcPercent}–{maxGcPercent}% · Code {translationTable}
                  {avoidShineDalgarno ? " · No RBS" : ""}
                </span>
              </span>
              {showAdvanced ? (
                <ChevronDown className="h-3.5 w-3.5 opacity-60 shrink-0" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 opacity-60 shrink-0" />
              )}
            </button>

            {showAdvanced && (
              <div className={`px-2.5 py-2 border-t ${p.border} space-y-2 text-[11px]`}>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={`block text-[10px] font-medium mb-0.5 ${p.textMuted}`}>
                      Min local GC (%)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={80}
                      value={minGcPercent}
                      onChange={(e) => setMinGcPercent(Number(e.target.value))}
                      className={`w-full rounded px-2 py-1 text-xs font-mono ${p.input}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-[10px] font-medium mb-0.5 ${p.textMuted}`}>
                      Max local GC (%)
                    </label>
                    <input
                      type="number"
                      min={20}
                      max={95}
                      value={maxGcPercent}
                      onChange={(e) => setMaxGcPercent(Number(e.target.value))}
                      className={`w-full rounded px-2 py-1 text-xs font-mono ${p.input}`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={`block text-[10px] font-medium mb-0.5 ${p.textMuted}`}>
                      Genetic Code
                    </label>
                    <select
                      value={translationTable}
                      onChange={(e) => setTranslationTable(Number(e.target.value))}
                      className={`w-full rounded px-1.5 py-1 text-[11px] ${p.input}`}
                    >
                      <option value={11}>11: Bacterial</option>
                      <option value={1}>1: Standard</option>
                      <option value={4}>4: Mycoplasma</option>
                      <option value={2}>2: Vert. Mito</option>
                      <option value={3}>3: Yeast Mito</option>
                    </select>
                  </div>
                  <div>
                    <label className={`block text-[10px] font-medium mb-0.5 ${p.textMuted}`}>
                      Rare Codon Floor
                    </label>
                    <select
                      value={rareCodonThreshold}
                      onChange={(e) => setRareCodonThreshold(Number(e.target.value))}
                      className={`w-full rounded px-1.5 py-1 text-[11px] ${p.input}`}
                    >
                      <option value={0}>0% (Pure URV)</option>
                      <option value={0.05}>5% min</option>
                      <option value={0.1}>10% min (rec)</option>
                      <option value={0.15}>15% min</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 items-center">
                  <div>
                    <label className={`block text-[10px] font-medium mb-0.5 ${p.textMuted}`}>
                      Max Homopolymer
                    </label>
                    <input
                      type="number"
                      min={3}
                      max={10}
                      value={maxHomopolymer}
                      onChange={(e) =>
                        setMaxHomopolymer(Math.max(3, Math.min(10, Number(e.target.value) || 5)))
                      }
                      className={`w-full rounded px-2 py-1 text-xs font-mono ${p.input}`}
                    />
                  </div>
                  <label className="flex items-center gap-1.5 pt-3.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={avoidShineDalgarno}
                      onChange={(e) => setAvoidShineDalgarno(e.target.checked)}
                      className="accent-indigo-600 cursor-pointer"
                    />
                    <span className="text-[11px]">Avoid AGGAGG</span>
                  </label>
                </div>

                <div>
                  <label className={`block text-[10px] font-medium mb-0.5 ${p.textMuted}`}>
                    Custom Forbidden Motifs (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={customMotifsInput}
                    onChange={(e) => setCustomMotifsInput(e.target.value)}
                    placeholder="e.g. TTTTTT, GGTCTC"
                    className={`w-full rounded px-2 py-1 text-xs font-mono ${p.input}`}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Optimize & Monte Carlo Re-roll Row */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => runOptimization()}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold cursor-pointer ${p.buttonPrimary}`}
            >
              <Play className="h-3.5 w-3.5" />
              {isProtein
                ? "Compute Reverse-Translation"
                : "Compute Optimization"}
            </button>
            {method !== "one_aa_one_codon" && (
              <button
                type="button"
                onClick={handleReroll}
                title={`Re-roll Monte Carlo seed (current: ${seed})`}
                aria-label="Re-roll Monte Carlo seed"
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer ${p.buttonSecondary}`}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Roll
              </button>
            )}
          </div>
        </div>

        {/* Results Panel */}
        <div className="p-3 space-y-3">
          {errorMsg && (
            <div
              className={`rounded-md border px-2.5 py-2 text-xs ${
                p.isDark
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              {errorMsg}
            </div>
          )}

          {result ? (
            <>
              {/* Verification Badges */}
              <div className="flex flex-wrap gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    result.opt.proteinIdentityVerified
                      ? p.isDark
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"
                        : "bg-emerald-50 text-emerald-800 border border-emerald-200"
                      : p.isDark
                        ? "bg-rose-500/20 text-rose-300 border border-rose-500/35"
                        : "bg-rose-50 text-rose-800 border border-rose-200"
                  }`}
                >
                  {result.opt.proteinIdentityVerified ? (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5" />
                      100% AA Identity
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Protein Mismatch!
                    </>
                  )}
                </span>

                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    result.opt.remainingForbiddenSites.length === 0
                      ? p.isDark
                        ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                        : "bg-emerald-50 text-emerald-800 border border-emerald-200"
                      : p.isDark
                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/35"
                        : "bg-amber-50 text-amber-800 border border-amber-200"
                  }`}
                >
                  {result.opt.remainingForbiddenSites.length === 0 ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  )}
                  {result.opt.remainingForbiddenSites.length} Sites
                </span>

                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-mono font-semibold ${p.badgeNeutral}`}
                  title="Rare codons (<10% synonymous usage in host) before -> after"
                >
                  Rare:{" "}
                  {!result.isProteinMode
                    ? `${result.opt.originalRareCodons}→${result.opt.optimizedRareCodons}`
                    : result.opt.optimizedRareCodons}
                </span>
              </div>

              {/* Exact Remaining Forbidden Sites List */}
              {result.opt.remainingForbiddenSites.length > 0 && (
                <div
                  className={`rounded-lg border px-2.5 py-2 space-y-1.5 ${
                    p.isDark
                      ? "border-amber-500/35 bg-amber-500/10 text-amber-200"
                      : "border-amber-300 bg-amber-50 text-amber-900"
                  }`}
                >
                  <div className="text-[11px] font-semibold">
                    Remaining Forbidden Sites
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {result.opt.remainingForbiddenSites.map((site, idx) => {
                      const siteRange = !result.isProteinMode
                        ? mapCdsOffsetToConstructRange(
                            site.position,
                            6,
                            result.start,
                            result.cdsLength,
                            result.strand,
                            seqLen,
                            construct.topology,
                            result.feature,
                          )
                        : null;
                      return siteRange ? (
                        <button
                          key={`${site.motif}-${site.position}-${idx}`}
                          type="button"
                          onClick={() =>
                            onSelectRange(siteRange.start, siteRange.end)
                          }
                          title={`Jump to ${site.motif} at construct bp ${siteRange.start + 1}`}
                          className={`cursor-pointer rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                            p.isDark
                              ? "bg-amber-500/25 text-amber-200 hover:bg-amber-500/40"
                              : "bg-amber-100 text-amber-900 hover:bg-amber-200"
                          }`}
                        >
                          {site.motif} @ CDS bp {site.position + 1}
                        </button>
                      ) : (
                        <span
                          key={`${site.motif}-${site.position}-${idx}`}
                          className={`rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                            p.isDark
                              ? "bg-amber-500/25 text-amber-200"
                              : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {site.motif} @ bp {site.position + 1}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* CAI & Wright's ENc (N_c) Before -> After Metric Cards */}
              <div className="grid grid-cols-2 gap-2">
                <div
                  className={`rounded-lg border p-2.5 ${p.border} ${p.surface}`}
                >
                  <div
                    className={`text-[10.5px] font-semibold uppercase tracking-wider ${p.textMuted}`}
                  >
                    CAI Score
                  </div>
                  <div className="mt-1 flex items-baseline gap-1 font-mono text-sm font-bold tabular-nums">
                    {!result.isProteinMode && (
                      <>
                        <span className={p.textMuted}>
                          {result.opt.originalCai.toFixed(2)}
                        </span>
                        <ArrowRight
                          className={`h-3 w-3 ${
                            p.isDark ? "text-indigo-400" : "text-indigo-700"
                          }`}
                        />
                      </>
                    )}
                    <span
                      className={
                        p.isDark ? "text-emerald-400" : "text-emerald-700"
                      }
                    >
                      {result.opt.optimizedCai.toFixed(2)}
                    </span>
                  </div>
                  <div
                    className={`mt-0.5 font-mono text-[10.5px] tabular-nums ${
                      p.isDark ? "text-emerald-400" : "text-emerald-700"
                    }`}
                  >
                    {result.isProteinMode
                      ? `${result.opt.optimizedSequence.length} bp dsDNA`
                      : `${result.opt.optimizedCai - result.opt.originalCai >= 0 ? "+" : ""}${(result.opt.optimizedCai - result.opt.originalCai).toFixed(2)} delta`}
                  </div>
                </div>

                <div
                  className={`rounded-lg border p-2.5 ${p.border} ${p.surface}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[10.5px] font-semibold uppercase tracking-wider ${p.textMuted}`}
                    >
                      ENc (N<sub>c</sub>)
                    </span>
                    <MetricHelpPopover
                      title="Wright's ENc (Effective Number of Codons)"
                      body={SCIENTIFIC_HELP.enc}
                      theme={theme}
                    />
                  </div>
                  <div className="mt-1 flex items-baseline gap-1 font-mono text-sm font-bold tabular-nums">
                    {!result.isProteinMode && (
                      <>
                        <span className={p.textMuted}>
                          {result.opt.originalEnc.toFixed(1)}
                        </span>
                        <ArrowRight
                          className={`h-3 w-3 ${
                            p.isDark ? "text-indigo-400" : "text-indigo-700"
                          }`}
                        />
                      </>
                    )}
                    <span>{result.opt.optimizedEnc.toFixed(1)}</span>
                  </div>
                  <div className={`mt-0.5 text-[10.5px] ${p.textMuted}`}>
                    {result.opt.optimizedEnc < 24
                      ? "Extreme bias (1/AA)"
                      : result.opt.optimizedEnc <= 48
                        ? "Natural bias (20–61)"
                        : "Broad diversity"}
                  </div>
                </div>
              </div>

              {/* Overall GC & Positional GC1 / GC2 / GC3 Breakdown */}
              <div className={`rounded-lg border p-2.5 space-y-2 ${p.border} ${p.surface}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <span
                      className={`text-[10.5px] font-semibold uppercase tracking-wider ${p.textMuted}`}
                    >
                      GC &amp; Positional GC1 / GC2 / GC3
                    </span>
                    <MetricHelpPopover
                      title="GC1, GC2 & GC3 (Wobble Position)"
                      body={SCIENTIFIC_HELP.gc123}
                      theme={theme}
                    />
                  </div>
                  <span className="font-mono text-xs font-bold tabular-nums">
                    {!result.isProteinMode && (
                      <span className={`font-normal ${p.textMuted}`}>
                        {result.opt.originalGcPercent.toFixed(1)}% →{" "}
                      </span>
                    )}
                    {result.opt.optimizedGcPercent.toFixed(1)}%
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5 font-mono text-[10.5px] tabular-nums">
                  {(
                    [
                      ["GC1", result.opt.originalGcPositions.gc1, result.opt.optimizedGcPositions.gc1],
                      ["GC2", result.opt.originalGcPositions.gc2, result.opt.optimizedGcPositions.gc2],
                      ["GC3", result.opt.originalGcPositions.gc3, result.opt.optimizedGcPositions.gc3],
                    ] as const
                  ).map(([lbl, before, after]) => (
                    <div
                      key={lbl}
                      className={`rounded-md px-2 py-1 ${
                        p.isDark ? "bg-white/[0.04]" : "bg-slate-100/80"
                      }`}
                    >
                      <div className={`text-[10px] ${p.textMuted}`}>{lbl}</div>
                      <div className="font-semibold">
                        {!result.isProteinMode && (
                          <span className={`font-normal ${p.textMuted}`}>
                            {before.toFixed(0)}→
                          </span>
                        )}
                        {after.toFixed(1)}%
                      </div>
                      <div
                        className={`mt-1 h-1 w-full rounded-full overflow-hidden ${
                          p.isDark ? "bg-white/10" : "bg-slate-200"
                        }`}
                      >
                        <div
                          className={`h-full rounded-full ${
                            lbl === "GC3" ? "bg-indigo-500" : "bg-emerald-500/80"
                          }`}
                          style={{ width: `${Math.max(2, Math.min(100, after))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Clickable Synonymous Codon Diff Summary (DNA Mode) */}
              {!result.isProteinMode && (
                <div className={`rounded-lg border ${p.border} overflow-hidden`}>
                  <div
                    className={`flex items-center justify-between border-b px-2.5 py-1.5 ${p.border} ${p.surface}`}
                  >
                    <span className="text-[11px] font-semibold">
                      Synonymous Codon Diff
                    </span>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${p.textMuted}`}
                    >
                      {result.opt.codonsChanged} /{" "}
                      {Math.floor(result.opt.originalSequence.length / 3)} codons
                    </span>
                  </div>
                  <div className="max-h-36 overflow-y-auto p-2 flex flex-wrap gap-1">
                    {codonDiffs.slice(0, 32).map((d) => (
                      <button
                        key={d.pos}
                        type="button"
                        onClick={() =>
                          onSelectRange(d.constructStart, d.constructEnd)
                        }
                        title={`Jump to codon ${d.aa}${d.pos} at bp ${d.constructStart + 1}..${d.constructEnd}`}
                        className={`cursor-pointer rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums transition-opacity hover:opacity-80 ${p.badgeNeutral}`}
                      >
                        {d.aa}
                        {d.pos}:{" "}
                        <span className="line-through opacity-65">{d.from}</span>→
                        <span
                          className={
                            p.isDark
                              ? "font-semibold text-emerald-400"
                              : "font-semibold text-emerald-700"
                          }
                        >
                          {d.to}
                        </span>
                      </button>
                    ))}
                    {codonDiffs.length > 32 && (
                      <span
                        className={`px-1 py-0.5 font-mono text-[11px] ${p.textMuted}`}
                      >
                        +{codonDiffs.length - 32} more codons
                      </span>
                    )}
                  </div>
                </div>
              )}

              {result.opt.warnings.length > 0 && (
                <div
                  className={`rounded-md border px-2.5 py-2 text-[11px] space-y-1 ${
                    p.isDark
                      ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                      : "border-amber-300 bg-amber-50 text-amber-800"
                  }`}
                >
                  {result.opt.warnings.map((w, i) => (
                    <p key={i}>{w}</p>
                  ))}
                </div>
              )}

              {/* CLI Command Preview */}
              <div
                className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 font-mono text-[11px] ${p.border} ${p.surface}`}
              >
                <code className="truncate">{cliCommand}</code>
                <button
                  type="button"
                  aria-label="Copy CLI command"
                  onClick={handleCopyCli}
                  className={`shrink-0 rounded p-1 cursor-pointer ${p.buttonGhost}`}
                  title="Copy CLI command"
                >
                  {copiedCli ? (
                    <Check
                      className={`h-3 w-3 ${
                        p.isDark ? "text-emerald-400" : "text-emerald-700"
                      }`}
                    />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              </div>

              {/* Action Buttons */}
              {result.isProteinMode ? (
                <button
                  type="button"
                  onClick={handleSaveAsNewConstruct}
                  className={`flex w-full items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold cursor-pointer ${
                    savedNewNotice ? p.buttonSecondary : p.buttonPrimary
                  }`}
                >
                  {onCreateConstruct ? (
                    <CopyPlus className="h-3.5 w-3.5" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  {savedNewNotice
                    ? onCreateConstruct
                      ? `Created ${result.updatedConstruct.name}`
                      : "Downloaded .pstash.json"
                    : onCreateConstruct
                      ? "Create New dsDNA Construct"
                      : "Download dsDNA Construct (.pstash.json)"}
                </button>
              ) : (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    disabled={appliedNotice}
                    onClick={handleApply}
                    className={`flex w-full items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                      appliedNotice ? p.buttonSecondary : p.buttonPrimary
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {appliedNotice
                      ? `Applied Optimization to ${construct.name}`
                      : `Apply Optimization to ${construct.name}`}
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAsNewConstruct}
                    className={`flex w-full items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] font-medium cursor-pointer ${p.buttonSecondary}`}
                  >
                    {onCreateConstruct ? (
                      <CopyPlus className="h-3.5 w-3.5" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    {savedNewNotice
                      ? onCreateConstruct
                        ? `Saved as ${construct.name}_${slugForConstruct(organism)}_opt`
                        : "Downloaded .pstash.json"
                      : "Save as New Construct"}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="py-6 text-center space-y-1">
              <p className={`text-xs font-medium ${p.textSecondary}`}>
                {isProtein
                  ? "Protein Reverse-Translation & URV Codon Optimization"
                  : "URV OPTIMIZER-Style Codon Optimization"}
              </p>
              <p className={`text-[11px] ${p.textMuted}`}>
                Supports Guided Random (Monte Carlo), 1 AA–1 Codon, Intermediate,
                Gram-positive bacterial hosts, and custom Kazusa/HEG-DB tables.
              </p>
            </div>
          )}
        </div>
      </div>

      <CustomCodonTableModal
        isOpen={customModalOpen}
        theme={theme}
        savedProfiles={customProfiles}
        onSaveProfile={(profile) => {
          const next = upsertCustomCodonTable(profile);
          setCustomProfiles(next);
          selectHostOrganism(profile.id, next);
        }}
        onDeleteProfile={(id) => {
          const next = deleteCustomCodonTable(id);
          setCustomProfiles(next);
          if (organism === id) {
            selectHostOrganism("ecoli", next);
          }
        }}
        onClose={() => setCustomModalOpen(false)}
      />
    </div>
  );
};
