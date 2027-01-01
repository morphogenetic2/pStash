import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveWorkspace } from "./workspace-db";
import { createBaseConstruct, type Feature } from "@pstash/bio-core";
import {
  type DiskVaultAdapter,
  setActiveDiskVaultAdapter,
} from "../lib/disk-vault";
import {
  handleBeforeUnloadEvent,
  hydratePersistedDocumentExtras,
  shouldWarnBeforeUnload,
  useWorkbenchStore,
} from "./workbench-store";

vi.mock("./workspace-db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./workspace-db")>()),
  saveWorkspace: vi.fn(async () => {}),
}));

function createMemoryAdapter(initialFiles: Record<string, string> = {}): {
  adapter: DiskVaultAdapter;
  files: Map<string, Uint8Array | string>;
} {
  const files = new Map<string, Uint8Array | string>(
    Object.entries(initialFiles),
  );
  const adapter: DiskVaultAdapter = {
    mode: "browser",
    rootName: "LabPlasmids",
    rootPath: "LabPlasmids",
    scanTree: async () => [],
    readFile: async (relPath) => {
      const val = files.get(relPath);
      if (val === undefined) throw new Error(`Not found: ${relPath}`);
      return typeof val === "string" ? new TextEncoder().encode(val) : val;
    },
    writeFile: async (relPath, payload) => {
      files.set(relPath, payload);
    },
    mkdir: async () => {},
    deleteEntry: async (relPath) => {
      files.delete(relPath);
    },
    renameEntry: async (oldRelPath, newRelPath) => {
      const val = files.get(oldRelPath);
      if (val !== undefined) {
        files.set(newRelPath, val);
        files.delete(oldRelPath);
      }
    },
  };
  return { adapter, files };
}

describe("Persistence Safety Pass", () => {
  const hadWindow = "window" in globalThis;
  const origWindow = (globalThis as unknown as { window?: unknown }).window;
  let storageMap: Map<string, string>;

  beforeEach(async () => {
    vi.mocked(saveWorkspace).mockClear();
    storageMap = new Map<string, string>();
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storageMap.set(k, String(v));
        },
        removeItem: (k: string) => {
          storageMap.delete(k);
        },
        clear: () => {
          storageMap.clear();
        },
      },
    };
    setActiveDiskVaultAdapter(null);
    useWorkbenchStore.getState().resetStarterVault();
    await vi.waitFor(() => expect(useWorkbenchStore.getState().persistenceStatus).toBe("saved"));
  });

  afterEach(() => {
    setActiveDiskVaultAdapter(null);
    if (hadWindow) {
      (globalThis as unknown as { window?: unknown }).window = origWindow;
    } else {
      delete (globalThis as unknown as { window?: unknown }).window;
    }
  });

  it("opens Save-to-Folder on Ctrl+S for unlinked constructs when a Disk Folder is connected, and writes directly for disk-linked ones", async () => {
    const { adapter, files } = createMemoryAdapter();
    setActiveDiskVaultAdapter(adapter);

    const gibsonProduct = createBaseConstruct({
      id: "gibson-prod-1",
      name: "pET28a_mCherry",
      sequence: "ATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTG",
      topology: "circular",
    });
    const linkedPlasmid = createBaseConstruct({
      id: "disk-linked-1",
      name: "pUC19_mod",
      sequence: "GCTAGCTAGCTAGCTAGCTAGCTAGCTAGCTA",
      topology: "circular",
    });

    useWorkbenchStore.setState({
      constructs: [gibsonProduct, linkedPlasmid],
      openTabIds: [gibsonProduct.id, linkedPlasmid.id],
      activeConstructId: gibsonProduct.id,
      diskVaultMode: "browser",
      diskVaultName: "LabPlasmids",
      diskSourcesByConstructId: {
        [linkedPlasmid.id]: {
          path: "Vectors/pUC19_mod.pstash.json",
          format: "pstash",
          recordIndex: 0,
          recordName: linkedPlasmid.name,
        },
      },
      diskUnsavedIds: [linkedPlasmid.id],
      saveToFolderConstructId: null,
    });

    // 1. Ctrl+S on unlinked Gibson product -> opens Save-to-Folder modal (no silent localStorage-only save)
    const okUnlinked = await useWorkbenchStore.getState().saveActiveConstruct();
    expect(okUnlinked).toBe(true);
    expect(useWorkbenchStore.getState().saveToFolderConstructId).toBe(
      gibsonProduct.id,
    );
    expect(files.size).toBe(0);

    // 2. Ctrl+S on disk-linked plasmid -> writes directly to its subfolder path & clears unsaved flag
    useWorkbenchStore.getState().closeSaveToFolderModal();
    useWorkbenchStore.getState().selectConstruct(linkedPlasmid.id);
    const okLinked = await useWorkbenchStore.getState().saveActiveConstruct();
    expect(okLinked).toBe(true);
    expect(useWorkbenchStore.getState().saveToFolderConstructId).toBeNull();
    expect(files.has("Vectors/pUC19_mod.pstash.json")).toBe(true);
    expect(useWorkbenchStore.getState().diskUnsavedIds).not.toContain(
      linkedPlasmid.id,
    );
  });

  it("persists diskSourcesByConstructId, diskUnsavedIds, manualTranslationsByConstruct, and baseColorSchemeByConstruct and hydrates safely", async () => {
    const c = createBaseConstruct({
      id: "persist-c1",
      name: "pPersist",
      sequence: "ATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGG",
      topology: "circular",
    });

    const manualTr: Feature = {
      id: "mtr-1",
      name: "Selection (+1)",
      type: "CDS",
      strand: 1,
      color: "#10B981",
      segments: [{ start: 0, end: 18 }],
      qualifiers: { manualTranslation: ["true"] },
    };

    useWorkbenchStore.setState({
      constructs: [c],
      openTabIds: [c.id],
      activeConstructId: c.id,
      diskSourcesByConstructId: {
        [c.id]: {
          path: "Projects/GFP/pPersist.dna",
          format: "dna",
          recordIndex: 0,
          recordName: "pPersist",
        },
        "stale-removed-id": {
          path: "Old/deleted.dna",
          format: "dna",
          recordIndex: 0,
          recordName: "deleted",
        },
      },
      diskUnsavedIds: [c.id, "stale-removed-id"],
      manualTranslationsByConstruct: {},
      baseColorSchemeByConstruct: {},
    });

    useWorkbenchStore.getState().addManualTranslation(c.id, manualTr);
    useWorkbenchStore.getState().setConstructBaseColorScheme(c.id, "fragment");
    await useWorkbenchStore.getState().flushPersistence();
    const parsed = vi.mocked(saveWorkspace).mock.lastCall?.[0];
    expect(parsed).toBeDefined();

    const hydrated = hydratePersistedDocumentExtras(
      parsed as Parameters<typeof hydratePersistedDocumentExtras>[0],
      new Set([c.id]),
    );

    expect(hydrated.diskSourcesByConstructId[c.id]).toEqual({
      path: "Projects/GFP/pPersist.dna",
      format: "dna",
      recordIndex: 0,
      recordName: "pPersist",
    });
    expect(hydrated.diskSourcesByConstructId["stale-removed-id"]).toBeUndefined();
    expect(hydrated.diskUnsavedIds).toEqual([c.id]);
    expect(hydrated.manualTranslationsByConstruct[c.id]).toHaveLength(1);
    expect(hydrated.manualTranslationsByConstruct[c.id][0].name).toBe(
      "Selection (+1)",
    );
    expect(hydrated.baseColorSchemeByConstruct[c.id]).toBe("fragment");
  });

  it("keeps a failed commit visible until retry finishes", async () => {
    vi.mocked(saveWorkspace).mockRejectedValueOnce(new Error("quota"));
    expect(await useWorkbenchStore.getState().retryPersist()).toBe(false);
    expect(useWorkbenchStore.getState().persistenceStatus).toBe("failed");
    expect(await useWorkbenchStore.getState().retryPersist()).toBe(true);
    expect(useWorkbenchStore.getState().persistenceStatus).toBe("saved");
  });

  it("keeps newer edits dirty when an older transaction commits", async () => {
    let finish!: () => void;
    vi.mocked(saveWorkspace).mockImplementationOnce(() => new Promise<void>((resolve) => {
      finish = resolve;
    }));
    const first = useWorkbenchStore.getState().retryPersist();
    const id = useWorkbenchStore.getState().constructs[0].id;
    useWorkbenchStore.getState().renameConstruct(id, "Newer name");
    finish();
    await first;
    expect(useWorkbenchStore.getState().persistenceStatus).toBe("saving");
    await useWorkbenchStore.getState().flushPersistence();
    expect(useWorkbenchStore.getState().persistenceStatus).toBe("saved");
  });

  it("warns on beforeunload only when disk-backed constructs have unsaved edits", () => {
    expect(shouldWarnBeforeUnload({ diskUnsavedIds: [] })).toBe(false);
    expect(shouldWarnBeforeUnload({ diskUnsavedIds: ["c1"] })).toBe(true);

    // Clean state: beforeunload should NOT preventDefault
    useWorkbenchStore.setState({ diskUnsavedIds: [] });
    const cleanEvt = { preventDefault: vi.fn(), returnValue: undefined as unknown };
    handleBeforeUnloadEvent(cleanEvt);
    expect(cleanEvt.preventDefault).not.toHaveBeenCalled();

    // Unsaved disk state: beforeunload MUST preventDefault and set returnValue = ""
    useWorkbenchStore.setState({ diskUnsavedIds: ["disk-c1"] });
    const dirtyEvt = { preventDefault: vi.fn(), returnValue: undefined as unknown };
    handleBeforeUnloadEvent(dirtyEvt);
    expect(dirtyEvt.preventDefault).toHaveBeenCalledTimes(1);
    expect(dirtyEvt.returnValue).toBe("");
  });

  it("opens Tauri vault folders lazily without eager plasmid parsing and deduplicates relative/absolute paths", async () => {
    const readFileCalls: string[] = [];
    const fastaBytes = new TextEncoder().encode(">pLazy\nATGGTGAGCAAGGGCGAGGAGCTG\n");
    const fastaB64 = Buffer.from(fastaBytes).toString("base64");

    const mockInvoke = async <T,>(
      cmd: string,
      args?: Record<string, unknown>,
    ): Promise<T> => {
      if (cmd === "vault_read_dir") {
        return [
          {
            name: "Gibson",
            path: "C:/LabVault/Gibson",
            relativePath: "Gibson",
            isDir: true,
            sizeBytes: 0,
            modifiedMs: 0,
          },
          {
            name: "pLazy.fasta",
            path: "C:/LabVault/Gibson/pLazy.fasta",
            relativePath: "Gibson/pLazy.fasta",
            isDir: false,
            sizeBytes: fastaBytes.length,
            modifiedMs: 0,
          },
        ] as unknown as T;
      }
      if (cmd === "vault_read_file") {
        const p = String(args?.path ?? "");
        readFileCalls.push(p);
        return {
          path: p,
          name: "pLazy.fasta",
          bytesBase64: fastaB64,
        } as unknown as T;
      }
      throw new Error(`Unexpected cmd: ${cmd}`);
    };

    const initialCount = useWorkbenchStore.getState().constructs.length;
    const found = await useWorkbenchStore
      .getState()
      .openVaultFolder("C:/LabVault", mockInvoke, { lazy: true });

    // Lazy open populates Folder Tree without eagerly reading plasmid files into RAM
    expect(found).toBe(1);
    expect(readFileCalls).toEqual([]);
    expect(useWorkbenchStore.getState().constructs).toHaveLength(initialCount);
    expect(useWorkbenchStore.getState().diskVaultMode).toBe("tauri");
    expect(useWorkbenchStore.getState().diskVaultTree).toHaveLength(1);

    // Clicking a file in the Folder Tree loads it lazily once
    const opened = await useWorkbenchStore
      .getState()
      .openDiskVaultFile("Gibson/pLazy.fasta");
    expect(opened).toBe(true);
    expect(readFileCalls).toEqual(["C:/LabVault/Gibson/pLazy.fasta"]);
    expect(useWorkbenchStore.getState().constructs).toHaveLength(initialCount + 1);

    // Re-opening the same file focuses the existing tab without re-reading disk
    const reopened = await useWorkbenchStore
      .getState()
      .openDiskVaultFile("Gibson/pLazy.fasta");
    expect(reopened).toBe(true);
    expect(readFileCalls).toHaveLength(1);
    expect(useWorkbenchStore.getState().constructs).toHaveLength(initialCount + 1);
  });
});
