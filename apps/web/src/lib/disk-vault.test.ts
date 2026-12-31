import { describe, expect, it } from "vitest";
import type { TauriInvokeFn } from "../components/common/platform";
import {
  buildDiskSavePath,
  buildVaultTreeFromFlatEntries,
  collectFolderRelPaths,
  computeDuplicateRelPath,
  countConstructFilesInTree,
  createTauriDiskVaultAdapter,
  filterDiskVaultTree,
  inferDiskVaultFormat,
  isSupportedDiskVaultFile,
  remapRelPathAfterRename,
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

  it("builds sanitized save paths, collision-free duplicates, and remaps paths on folder/file rename", () => {
    expect(buildDiskSavePath("Project_A/Gibson", "pT1NX_final", "pstash")).toBe(
      "Project_A/Gibson/pT1NX_final.pstash.json",
    );
    expect(buildDiskSavePath("Vectors", "pET28a.dna", "dna")).toBe(
      "Vectors/pET28a.dna",
    );
    expect(buildDiskSavePath("", "My/Bad:Name*", "gb")).toBe(
      "My_Bad_Name_.gb",
    );

    const existing = new Set([
      "Vectors/pET28a.dna",
      "Vectors/pET28a_copy.dna",
      "Gibson/build.pstash.json",
    ]);
    expect(computeDuplicateRelPath("Vectors/pET28a.dna", existing)).toBe(
      "Vectors/pET28a_copy_2.dna",
    );
    expect(computeDuplicateRelPath("Gibson/build.pstash.json", existing)).toBe(
      "Gibson/build_copy.pstash.json",
    );

    // Remapping when renaming a project subfolder
    expect(
      remapRelPathAfterRename(
        "Project_A/Gibson/final.dna",
        "Project_A",
        "Project_2026",
        "directory",
      ),
    ).toBe("Project_2026/Gibson/final.dna");
    // Unrelated prefix must NOT be mangled
    expect(
      remapRelPathAfterRename(
        "Project_AB/other.dna",
        "Project_A",
        "Project_2026",
        "directory",
      ),
    ).toBe("Project_AB/other.dna");

    const tree = buildVaultTreeFromFlatEntries([
      { relPath: "Project_A/Gibson/a.dna", isDir: false },
      { relPath: "Vectors/b.gb", isDir: false },
    ]);
    expect(collectFolderRelPaths(tree)).toEqual([
      "Project_A",
      "Project_A/Gibson",
      "Vectors",
    ]);
  });

  it("routes Tauri DiskVaultAdapter mkdir, renameEntry (file & folder), and deleteEntry (file & folder) to scoped Rust commands", async () => {
    const calls: Array<{ cmd: string; args: Record<string, unknown> | undefined }> = [];
    const mockInvoke: TauriInvokeFn = async <T,>(
      cmd: string,
      args?: Record<string, unknown>,
    ): Promise<T> => {
      calls.push({ cmd, args });
      if (cmd === "vault_read_dir") {
        return [
          { relativePath: "Gibson", isDir: true },
          { relativePath: "Gibson/pET28a.dna", isDir: false },
        ] as unknown as T;
      }
      return undefined as unknown as T;
    };

    const adapter = createTauriDiskVaultAdapter("C:/LabVault", mockInvoke);
    const tree = await adapter.scanTree();
    expect(tree).toHaveLength(1);
    expect(tree[0].name).toBe("Gibson");

    await adapter.mkdir("Gibson/Round2");
    await adapter.renameEntry("Gibson/pET28a.dna", "Gibson/pET28a_v2.dna", "file");
    await adapter.renameEntry("Gibson", "Gibson_Archive", "directory");
    await adapter.deleteEntry("Gibson_Archive/pET28a_v2.dna", false);
    await adapter.deleteEntry("Gibson_Archive", true);

    expect(calls.slice(1)).toEqual([
      { cmd: "vault_mkdir", args: { path: "C:/LabVault/Gibson/Round2" } },
      {
        cmd: "vault_rename",
        args: {
          oldPath: "C:/LabVault/Gibson/pET28a.dna",
          newPath: "C:/LabVault/Gibson/pET28a_v2.dna",
        },
      },
      {
        cmd: "vault_rename",
        args: {
          oldPath: "C:/LabVault/Gibson",
          newPath: "C:/LabVault/Gibson_Archive",
        },
      },
      {
        cmd: "vault_delete_file",
        args: { path: "C:/LabVault/Gibson_Archive/pET28a_v2.dna" },
      },
      {
        cmd: "vault_delete_dir",
        args: { path: "C:/LabVault/Gibson_Archive", recursive: true },
      },
    ]);
  });
});
