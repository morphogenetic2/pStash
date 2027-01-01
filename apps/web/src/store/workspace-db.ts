// Documents are committed as one structured clone. Only preferences use synchronous storage.
export const STORAGE_KEY = "pstash.workbench.v1";
export const PRERESET_BACKUP_KEY = "pstash.prereset_backup";
const STORE = "snapshots";
let database: IDBDatabase | undefined;
let initial: unknown;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("pstash.workspace", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function transaction<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, result: (value: T) => void) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!database) throw new Error("Workspace database is unavailable");
    const tx = database.transaction(STORE, mode, { durability: "strict" });
    let value: T;
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(tx.error ?? new Error("Workspace transaction aborted"));
    try {
      run(tx.objectStore(STORE), (data) => { value = data; });
    } catch (error) {
      reject(error);
      tx.abort();
    }
  });
}

function validate(snapshot: unknown) {
  if (
    !snapshot ||
    typeof snapshot !== "object" ||
    !("constructs" in snapshot) ||
    !Array.isArray(snapshot.constructs) ||
    snapshot.constructs.some((item) => !item || typeof item.sequence !== "string")
  ) {
    throw new Error("Invalid workspace. The original data has been preserved.");
  }
  return snapshot;
}

// Run before importing the store. A read failure must never seed a replacement workspace.
export async function initializeWorkspace() {
  database = await openDatabase();
  initial = await readWorkspace();
  if (initial !== undefined) {
    validate(initial);
    return;
  }
  const legacy = localStorage.getItem(STORAGE_KEY);
  if (legacy === null) return;

  const parsed = validate(JSON.parse(legacy));
  // add() cannot overwrite a workspace committed by another window during migration.
  try {
    await transaction<void>("readwrite", (store) => {
      store.add(parsed, STORAGE_KEY);
      store.put(legacy, "legacy-backup");
    });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "ConstraintError")) throw error;
    initial = validate(await readWorkspace());
    return;
  }
  initial = parsed;
  try {
    if (localStorage.getItem(STORAGE_KEY) === legacy) localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Cleanup is optional once both copies have committed.
  }
}

export function takeInitialWorkspace() {
  const snapshot = initial;
  initial = undefined;
  return snapshot;
}

export function readWorkspace(key = STORAGE_KEY) {
  return transaction<unknown>("readonly", (store, result) => {
    const read = store.get(key);
    read.onsuccess = () => result(read.result);
  });
}

export async function saveWorkspace(snapshot: object, reset = false) {
  await transaction<void>("readwrite", (store) => {
    if (reset) {
      const previous = store.get(STORAGE_KEY);
      previous.onsuccess = () => {
        if (previous.result !== undefined) store.put(previous.result, PRERESET_BACKUP_KEY);
      };
    }
    store.put(snapshot, STORAGE_KEY);
  });
}

