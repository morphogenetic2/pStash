import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { FolderOpen, FolderPlus, Save, X } from "lucide-react";
import type { Construct } from "@pstash/bio-core";
import {
  type DiskSaveFormat,
  buildDiskSavePath,
  collectFolderRelPaths,
} from "../../lib/disk-vault";
import { useWorkbenchStore } from "../../store/workbench-store";

interface SaveToFolderModalProps {
  isOpen: boolean;
  construct: Construct | null;
  initialFolderRelPath?: string;
  isDark: boolean;
  onClose: () => void;
}

const FORMAT_OPTIONS: ReadonlyArray<{
  id: DiskSaveFormat;
  label: string;
  ext: string;
  hint: string;
}> = [
  {
    id: "dna",
    label: "SnapGene (.dna)",
    ext: ".dna",
    hint: "Best for SnapGene interop (sequence, features, primers, notes)",
  },
  {
    id: "pstash",
    label: "pStash (.pstash.json)",
    ext: ".pstash.json",
    hint: "Preserves Gibson fragment colors, provenance history & sequencing reads",
  },
  {
    id: "gb",
    label: "GenBank (.gb)",
    ext: ".gb",
    hint: "Universal plain-text GenBank format",
  },
  {
    id: "ape",
    label: "ApE (.ape)",
    ext: ".ape",
    hint: "ApE plasmid editor format",
  },
  {
    id: "fasta",
    label: "FASTA (.fa)",
    ext: ".fa",
    hint: "Plain sequence only",
  },
];

export const SaveToFolderModal: React.FC<SaveToFolderModalProps> = ({
  isOpen,
  construct,
  initialFolderRelPath = "",
  isDark,
  onClose,
}) => {
  const diskVaultName = useWorkbenchStore((s) => s.diskVaultName);
  const diskVaultTree = useWorkbenchStore((s) => s.diskVaultTree);
  const manualTranslationsByConstruct = useWorkbenchStore(
    (s) => s.manualTranslationsByConstruct,
  );
  const saveConstructAsToDiskVault = useWorkbenchStore(
    (s) => s.saveConstructAsToDiskVault,
  );
  const createDiskVaultFolder = useWorkbenchStore(
    (s) => s.createDiskVaultFolder,
  );

  const folders = useMemo(
    () => collectFolderRelPaths(diskVaultTree),
    [diskVaultTree],
  );

  const defaultFormat: DiskSaveFormat = useMemo(() => {
    if (!construct) return "dna";
    const hasRichHistory =
      construct.history.some((h) => (h.sourceSpans?.length ?? 0) > 0) ||
      construct.alignments.length > 0;
    return hasRichHistory ? "pstash" : "dna";
  }, [construct]);

  const [folderRelPath, setFolderRelPath] = useState(initialFolderRelPath);
  const [fileNameBase, setFileNameBase] = useState("");
  const [format, setFormat] = useState<DiskSaveFormat>(defaultFormat);
  const [creatingSubfolder, setCreatingSubfolder] = useState(false);
  const [newSubfolderName, setNewSubfolderName] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !construct) return;
    setFolderRelPath(initialFolderRelPath);
    setFileNameBase(construct.name);
    setFormat(defaultFormat);
    setCreatingSubfolder(false);
    setNewSubfolderName("");
    setSaving(false);
  }, [isOpen, construct, initialFolderRelPath, defaultFormat]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen || !construct) return null;

  const previewRelPath = buildDiskSavePath(folderRelPath, fileNameBase, format);
  const selectedFormatMeta = FORMAT_OPTIONS.find((f) => f.id === format);

  const handleCreateSubfolder = async () => {
    const trimmed = newSubfolderName.trim();
    if (!trimmed) return;
    const ok = await createDiskVaultFolder(folderRelPath, trimmed);
    if (ok) {
      const nextFolder = folderRelPath ? `${folderRelPath}/${trimmed}` : trimmed;
      setFolderRelPath(nextFolder);
      setNewSubfolderName("");
      setCreatingSubfolder(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fileNameBase.trim() || saving) return;
    setSaving(true);
    try {
      const ok = await saveConstructAsToDiskVault(
        construct.id,
        folderRelPath,
        fileNameBase.trim(),
        format,
      );
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Save construct to folder"
        onSubmit={handleSubmit}
        className={`w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden cg-modal-in ${
          isDark
            ? "bg-[#131722] border-white/15 text-slate-100"
            : "bg-white border-slate-200 text-slate-900"
        }`}
      >
        {/* Header */}
        <div
          className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${
            isDark ? "border-white/10 bg-[#0E1118]" : "border-slate-200 bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <FolderOpen
              className={`w-4 h-4 shrink-0 ${
                isDark ? "text-emerald-400" : "text-emerald-700"
              }`}
            />
            <h2 className="text-sm font-semibold truncate">
              Save Construct to Folder
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close save dialog"
            className={`p-1 rounded-md cursor-pointer ${
              isDark
                ? "text-slate-400 hover:bg-white/10 hover:text-slate-100"
                : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 text-xs">
          {/* Target Project Subfolder */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="save-folder-select"
                className={`font-medium ${
                  isDark ? "text-slate-300" : "text-slate-700"
                }`}
              >
                Project Folder
              </label>
              <button
                type="button"
                onClick={() => setCreatingSubfolder((v) => !v)}
                className={`inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer ${
                  isDark
                    ? "text-indigo-300 hover:text-indigo-200"
                    : "text-indigo-700 hover:text-indigo-800"
                }`}
              >
                <FolderPlus className="w-3 h-3" />
                <span>New Subfolder</span>
              </button>
            </div>

            <select
              id="save-folder-select"
              value={folderRelPath}
              onChange={(e) => setFolderRelPath(e.target.value)}
              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none ${
                isDark
                  ? "bg-[#0B0D12] border-white/15 text-slate-100"
                  : "bg-white border-slate-300 text-slate-900"
              }`}
            >
              <option value="">{diskVaultName ?? "Root"} / (top level)</option>
              {folders.map((f) => (
                <option key={f} value={f}>
                  {diskVaultName ?? "Root"} / {f}
                </option>
              ))}
            </select>

            {creatingSubfolder && (
              <div className="flex items-center gap-1.5 pt-1">
                <input
                  type="text"
                  autoFocus
                  value={newSubfolderName}
                  onChange={(e) => setNewSubfolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleCreateSubfolder();
                    }
                  }}
                  placeholder="Subfolder name (e.g. Gibson_2026)"
                  className={`flex-1 rounded-md border px-2.5 py-1 text-xs outline-none ${
                    isDark
                      ? "bg-[#0B0D12] border-indigo-400/50 text-slate-100"
                      : "bg-white border-indigo-400 text-slate-900"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => void handleCreateSubfolder()}
                  disabled={!newSubfolderName.trim()}
                  className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                >
                  Create
                </button>
              </div>
            )}
          </div>

          {/* File Name */}
          <div className="space-y-1.5">
            <label
              htmlFor="save-file-name"
              className={`block font-medium ${
                isDark ? "text-slate-300" : "text-slate-700"
              }`}
            >
              File Name
            </label>
            <input
              id="save-file-name"
              type="text"
              autoFocus
              value={fileNameBase}
              onChange={(e) => setFileNameBase(e.target.value)}
              placeholder="Plasmid_name"
              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs font-mono outline-none ${
                isDark
                  ? "bg-[#0B0D12] border-white/15 text-slate-100 focus:border-indigo-400"
                  : "bg-white border-slate-300 text-slate-900 focus:border-indigo-500"
              }`}
            />
          </div>

          {/* File Format */}
          <div className="space-y-1.5">
            <label
              htmlFor="save-file-format"
              className={`block font-medium ${
                isDark ? "text-slate-300" : "text-slate-700"
              }`}
            >
              Format
            </label>
            <select
              id="save-file-format"
              value={format}
              onChange={(e) => setFormat(e.target.value as DiskSaveFormat)}
              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none ${
                isDark
                  ? "bg-[#0B0D12] border-white/15 text-slate-100"
                  : "bg-white border-slate-300 text-slate-900"
              }`}
            >
              {FORMAT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            {selectedFormatMeta && (
              <p
                className={`text-[11px] ${
                  isDark ? "text-slate-400" : "text-slate-500"
                }`}
              >
                {selectedFormatMeta.hint}
              </p>
            )}
            {format !== "pstash" &&
              construct &&
              (construct.history.some((h) => (h.sourceSpans?.length ?? 0) > 0) ||
                construct.alignments.length > 0 ||
                (manualTranslationsByConstruct[construct.id]?.length ?? 0) > 0) && (
                <p
                  className={`text-[11px] rounded-md border px-2 py-1 ${
                    isDark
                      ? "border-amber-400/30 bg-amber-500/10 text-amber-200"
                      : "border-amber-300 bg-amber-50 text-amber-900"
                  }`}
                >
                  Note: Gibson fragment colors, attached alignments, and manual
                  selection translations are only saved inside{" "}
                  <span className="font-mono">.pstash.json</span>.
                </p>
              )}
          </div>

          {/* Destination Preview */}
          <div
            className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11px] break-all ${
              isDark
                ? "bg-white/[0.03] border-white/10 text-emerald-300"
                : "bg-slate-50 border-slate-200 text-emerald-800"
            }`}
          >
            {diskVaultName ?? "Folder"}/{previewRelPath}
          </div>
        </div>

        {/* Footer */}
        <div
          className={`px-4 py-3 border-t flex items-center justify-end gap-2 ${
            isDark ? "border-white/10 bg-[#0E1118]" : "border-slate-200 bg-slate-50"
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
              isDark
                ? "border-white/15 text-slate-300 hover:bg-white/[0.06]"
                : "border-slate-300 text-slate-700 hover:bg-slate-100"
            }`}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!fileNameBase.trim() || saving}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? "Saving..." : "Save to Disk"}</span>
          </button>
        </div>
      </form>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(modalNode, document.body)
    : modalNode;
};
