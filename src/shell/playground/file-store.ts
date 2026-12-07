/**
 * The playground visitor's files, kept in their own browser and never sent
 * anywhere: path → text. IndexedDB in the page, a memory map in tests.
 */
export interface FileStore {
  /** Every file kept, by path. */
  all(): Promise<Record<string, string>>;
  /** Writes these files and removes those paths, in one transaction. */
  apply(put: Record<string, string>, remove: readonly string[]): Promise<void>;
  /** Forgets every file. */
  clear(): Promise<void>;
}

const DB_NAME = "textus-playground";
const FILES = "files";

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function finished(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** The store in IndexedDB: one record per file, keyed by its path. */
export function indexedDbFileStore(factory: IDBFactory = indexedDB): FileStore {
  let opened: Promise<IDBDatabase> | null = null;
  const db = () => {
    if (opened) return opened;
    const request = factory.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(FILES);
    opened = done(request);
    return opened;
  };
  return {
    async all() {
      const tx = (await db()).transaction(FILES, "readonly");
      const store = tx.objectStore(FILES);
      const [keys, values] = await Promise.all([
        done(store.getAllKeys()),
        done(store.getAll()),
      ]);
      const files: Record<string, string> = {};
      keys.forEach((key, i) => {
        if (typeof values[i] === "string") files[String(key)] = values[i];
      });
      return files;
    },
    async apply(put, remove) {
      const tx = (await db()).transaction(FILES, "readwrite");
      const store = tx.objectStore(FILES);
      for (const path of remove) store.delete(path);
      for (const [path, text] of Object.entries(put)) store.put(text, path);
      await finished(tx);
    },
    async clear() {
      const tx = (await db()).transaction(FILES, "readwrite");
      tx.objectStore(FILES).clear();
      await finished(tx);
    },
  };
}

/** The same store in memory, for tests. */
export function memoryFileStore(
  initial: Record<string, string> = {},
): FileStore & { files: Record<string, string> } {
  const files = { ...initial };
  return {
    files,
    all: () => Promise.resolve({ ...files }),
    apply(put, remove) {
      for (const path of remove) delete files[path];
      Object.assign(files, put);
      return Promise.resolve();
    },
    clear() {
      for (const path of Object.keys(files)) delete files[path];
      return Promise.resolve();
    },
  };
}
