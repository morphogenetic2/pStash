import { describe, expect, it } from "vitest";
import {
  buildVaultTreeFromFlatEntries,
  countConstructFilesInTree,
  filterDiskVaultTree,
  inferDiskVaultFormat,
  isSupportedDiskVaultFile,
} from "./disk-vault";

describe("disk-vault helpers", () => {
  it("builds a sorted nested folder tree and ignores hidden/unsupported files", () => {
    const tree = buildVaultTreeFromFlatEntries([
      { relPath: "Project_B/insert.gb", isDir: false },
      { relPath: "Project_A/pET28a.dna", isDir: false },
      { relPath: "Project_A/Gibson/final.pstash.json", isDir: false },
      { relPath: "Project_A/notes.pdf", isDir: false },
      { relPath: ".git/config", isDir: false },
      { relPath: "EmptyProject", isDir: true },
      { relPath: "backbone.ape", isDir: false },
    ]);

    // Directories first (sorted alphabetically), then root files
    expect(tree.map((e) => `${e.kind}:${e.name}`)).toEqual([
      "directory:EmptyProject",
      "directory:Project_A",
      "directory:Project_B",
      "file:backbone.ape",
    ]);

    const projA = tree.find((e) => e.name === "Project_A")!;
    expect(projA.children?.map((e) => `${e.kind}:${e.name}`)).toEqual([
      "directory:Gibson",
      "file:pET28a.dna",
    ]);
    expect(projA.children?.[0].children?.[0].relPath).toBe(
      "Project_A/Gibson/final.pstash.json",
    );

    expect(countConstructFilesInTree(tree)).toBe(4);
  });

  it("filters nested project trees cleanly while keeping matching parent folders", () => {
    const tree = buildVaultTreeFromFlatEntries([
      { relPath: "Vectors/pET28a.dna", isDir: false },
      { relPath: "Gibson_2026/eMags_ColG.pstash.json", isDir: false },
      { relPath: "Gibson_2026/rop_insert.gb", isDir: false },
    ]);

    const filtered = filterDiskVaultTree(tree, "emags");
    expect(filtered).toHaveLength(1);
    expect(filtered[0].name).toBe("Gibson_2026");
    expect(filtered[0].children?.map((c) => c.name)).toEqual([
      "eMags_ColG.pstash.json",
    ]);
  });

  it("recognizes supported plasmid formats and infers native disk save formats", () => {
    expect(isSupportedDiskVaultFile("pUC19.dna")).toBe(true);
    expect(isSupportedDiskVaultFile("my_construct.pstash.json")).toBe(true);
    expect(isSupportedDiskVaultFile(".hidden.dna")).toBe(false);
    expect(isSupportedDiskVaultFile("gel_image.png")).toBe(false);

    expect(inferDiskVaultFormat("pUC19.dna")).toBe("snapgene");
    expect(inferDiskVaultFormat("insert.gbk")).toBe("genbank");
    expect(inferDiskVaultFormat("vec.ape")).toBe("ape");
    expect(inferDiskVaultFormat("build.pstash.json")).toBe("pstash");
    expect(inferDiskVaultFormat("amplicon.fasta")).toBe("fasta");
  });
});
