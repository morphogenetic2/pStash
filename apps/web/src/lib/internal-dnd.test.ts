import { describe, expect, it } from "vitest";
import { createBaseConstruct } from "@pstash/bio-core";
import {
  PSTASH_CONSTRUCT_MIME,
  PSTASH_DISK_FILE_MIME,
  extractDroppedConstructId,
  extractDroppedSequenceFiles,
  hasConstructDrag,
  hasInternalSequenceDrag,
  setConstructDragData,
  setDiskFileDragData,
} from "./internal-dnd";
import {
  type DiskVaultAdapter,
  setActiveDiskVaultAdapter,
} from "./disk-vault";

function createMockDataTransfer(): DataTransfer {
  const store = new Map<string, string>();
  return {
    effectAllowed: "none",
    files: [] as unknown as FileList,
    get types() {
      return Array.from(store.keys());
    },
    setData(type: string, value: string) {
      store.set(type, value);
    },
    getData(type: string) {
      return store.get(type) ?? "";
    },
  } as unknown as DataTransfer;
}

describe("internal-dnd", () => {
  it("resolves a Scratchpad construct drag into a FASTA File", async () => {
    const c = createBaseConstruct({
      id: "c-seq-1",
      name: "clone1_plasmidsaurus",
      sequence: "ATGCGTACGTAGCTAGCTAG",
      topology: "circular",
    });

    const dt = createMockDataTransfer();
    setConstructDragData(dt, c.id, c.name);
    expect(hasInternalSequenceDrag(dt)).toBe(true);
    expect(hasConstructDrag(dt)).toBe(true);
    expect(extractDroppedConstructId(dt)).toBe(c.id);
    expect(dt.types).toContain(PSTASH_CONSTRUCT_MIME);

    const files = await extractDroppedSequenceFiles(dt, [c]);
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe("clone1_plasmidsaurus.fasta");
    const text = await files[0].text();
    expect(text).toContain(">clone1_plasmidsaurus\nATGCGTACGTAGCTAGCTAG");
  });

  it("resolves a Folder Tree file drag via the active DiskVaultAdapter", async () => {
    const gbkSample = "LOCUS       clone1    12 bp ds-DNA circular\nORIGIN\n        1 atgcgtacgtag\n//\n";
    const mockAdapter: DiskVaultAdapter = {
      mode: "browser",
      rootName: "Lab",
      rootPath: "Lab",
      scanTree: async () => [],
      readFile: async (relPath) => {
        expect(relPath).toBe("Plasmidsaurus/clone1.gbk");
        return new TextEncoder().encode(gbkSample);
      },
      writeFile: async () => {},
      mkdir: async () => {},
      deleteEntry: async () => {},
      renameEntry: async () => {},
    };
    setActiveDiskVaultAdapter(mockAdapter);

    try {
      const dt = createMockDataTransfer();
      setDiskFileDragData(dt, "Plasmidsaurus/clone1.gbk", "clone1.gbk");
      expect(hasInternalSequenceDrag(dt)).toBe(true);
      expect(hasConstructDrag(dt)).toBe(false);
      expect(extractDroppedConstructId(dt)).toBeNull();
      expect(dt.types).toContain(PSTASH_DISK_FILE_MIME);

      const files = await extractDroppedSequenceFiles(dt, []);
      expect(files).toHaveLength(1);
      expect(files[0].name).toBe("clone1.gbk");
      expect(await files[0].text()).toBe(gbkSample);
    } finally {
      setActiveDiskVaultAdapter(null);
    }
  });
});
