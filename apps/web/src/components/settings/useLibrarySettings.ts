import React, { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { type FeatureType, cleanPastedDna } from "@pstash/bio-core";
import { REBASE_ENZYMES } from "@pstash/bio-data";
import { useWorkbenchStore } from "../../store/workbench-store";

// Canonical REBASE enzyme lookup (case-insensitive)
const REBASE_BY_LOWER = new Map<string, string>(
  REBASE_ENZYMES.map((e) => [e.name.toLowerCase(), e.name]),
);

export function useLibrarySettings() {
  const addCustomFeature = useWorkbenchStore((s) => s.addCustomFeature);
  const addCustomEnzymeSet = useWorkbenchStore((s) => s.addCustomEnzymeSet);
  const addToast = useWorkbenchStore((s) => s.addToast);
  // Add custom enzyme set form
  const [newSetName, setNewSetName] = useState("");
  const [newSetEnzymes, setNewSetEnzymes] = useState("");
  const [enzymeFormError, setEnzymeFormError] = useState<string | null>(null);

  // Add custom feature form
  const [newFeatName, setNewFeatName] = useState("");
  const [newFeatType, setNewFeatType] = useState<FeatureType>("misc_feature");
  const [newFeatSeq, setNewFeatSeq] = useState("");
  const [featureFormError, setFeatureFormError] = useState<string | null>(null);

  const enzymeValidationPreview = useMemo(() => {
    const tokens = newSetEnzymes
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const resolved: string[] = [];
    const unresolved: string[] = [];
    const seen = new Set<string>();
    for (const tok of tokens) {
      const canonical = REBASE_BY_LOWER.get(tok.toLowerCase());
      if (canonical) {
        if (!seen.has(canonical)) {
          seen.add(canonical);
          resolved.push(canonical);
        }
      } else {
        unresolved.push(tok);
      }
    }
    return { resolved, unresolved };
  }, [newSetEnzymes]);

  const handleAddEnzymeSet = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newSetName.trim();
    if (!trimmedName) {
      setEnzymeFormError("Enter a name for the custom enzyme set.");
      return;
    }
    const { resolved, unresolved } = enzymeValidationPreview;
    if (resolved.length === 0) {
      setEnzymeFormError(
        unresolved.length > 0
          ? `Unknown REBASE enzyme(s): ${unresolved.join(", ")}. Check spelling (e.g. EcoRI, BamHI, BsaI).`
          : "Enter at least one restriction enzyme name (e.g. EcoRI, BamHI).",
      );
      return;
    }
    addCustomEnzymeSet({
      id: `enzset-${Date.now()}`,
      name: trimmedName,
      enzymes: resolved,
      unresolvedEnzymes: unresolved,
      sourceFile: "user-settings",
    });
    setEnzymeFormError(null);
    setNewSetName("");
    setNewSetEnzymes("");
    addToast({
      kind: unresolved.length > 0 ? "warning" : "success",
      title: `Added enzyme set "${trimmedName}" (${resolved.length} enzymes)`,
      description:
        unresolved.length > 0
          ? `Ignored unknown REBASE names: ${unresolved.join(", ")}`
          : resolved.slice(0, 6).join(", "),
    });
  };

  const handleAddCustomFeature = (e: React.FormEvent) => {
    e.preventDefault();
    const res = cleanPastedDna(newFeatSeq, true);
    const cleaned = res.sequence;
    const resolvedName = newFeatName.trim() || res.extractedName || "";
    if (!resolvedName) {
      setFeatureFormError("Enter a feature name (or paste FASTA with a >Header).");
      return;
    }
    if (cleaned.length < 6) {
      setFeatureFormError("Feature DNA sequence must contain at least 6 valid bases.");
      return;
    }
    addCustomFeature({
      id: `cfeat-${Date.now()}`,
      name: resolvedName,
      type: newFeatType,
      sequence: cleaned,
      moleculeType: "DNA",
      color: "#6366F1",
      strand: 1,
      sourceFile: "user-settings",
    });
    setFeatureFormError(null);
    setNewFeatName("");
    setNewFeatSeq("");
    addToast({
      kind: "success",
      title: `Added custom feature "${resolvedName}"`,
      description: `${newFeatType} · ${cleaned.length} bp (used in Auto-Annotate)`,
    });
  };

  return {
    newSetName,
    setNewSetName,
    newSetEnzymes,
    setNewSetEnzymes,
    enzymeFormError,
    setEnzymeFormError,
    newFeatName,
    setNewFeatName,
    newFeatType,
    setNewFeatType,
    newFeatSeq,
    setNewFeatSeq,
    featureFormError,
    setFeatureFormError,
    enzymeValidationPreview,
    handleAddEnzymeSet,
    handleAddCustomFeature,
  };
}

export type LibrarySettingsState = ReturnType<typeof useLibrarySettings>;
