import { LANGUAGES, DEFAULT_SOURCE_LANGUAGE, DEFAULT_STUDENT_LANGUAGE, type SourceLanguage, type StudentLanguage } from "../config/languages";
import type { HashmapData } from "../types/hashmap";
import { isCachedHashmapV4 } from "./hashmapValidation";

const CACHE_KEY = "mental-hashmap-data-v4-target-hq-only-source-description";
const keyFor = (language: StudentLanguage, source: SourceLanguage) => `${CACHE_KEY}-${source}-${language}`;

const DATABASE = "bej-mental-hashmap";
const STORE = "catalogs";

// Wait for transaction completion, not just request success (a commit can still fail).
function run<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DATABASE, 1);
    let transaction: IDBTransaction | undefined;
    let cancelled = false;
    function fail() {
      cancelled = true;
      clearTimeout(timer);
      reject(new Error("Hashmap cache unavailable"));
    }
    const timer = setTimeout(() => {
      fail();
      try { transaction?.abort(); } catch { /* Already finished. */ }
    }, 2500);
    open.onblocked = open.onerror = fail;
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => {
      const db = open.result;
      try {
        if (cancelled) return;
        transaction = db.transaction(STORE, mode);
        transaction.onabort = fail;
        const request = operation(transaction.objectStore(STORE));
        transaction.oncomplete = () => {
          clearTimeout(timer);
          resolve(request.result);
        };
      } catch {
        fail();
      } finally {
        db.close();
      }
    };
  });
}

function legacyValue(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function parse(raw: unknown, language: StudentLanguage, source: SourceLanguage): HashmapData | null {
  if (typeof raw !== "string") return null;
  try {
    const data: unknown = JSON.parse(raw);
    return isCachedHashmapV4(data, language, source) ? data : null;
  } catch { return null; }
}

const read = (key: string): Promise<unknown> => run("readonly", store => store.get(key));

async function persist(key: string, raw: string, legacy: string | null, migrate: boolean) {
  // add prevents a migration from replacing a concurrent refresh in another tab.
  await run("readwrite", store => migrate ? store.add(raw, key) : store.put(raw, key));
  if (legacy !== null && await read(key) === raw && legacyValue(key) === legacy) {
    localStorage.removeItem(key);
  }
}

export async function saveHashmapCache(data: HashmapData, language = DEFAULT_STUDENT_LANGUAGE, source = DEFAULT_SOURCE_LANGUAGE): Promise<void> {
  try {
    if (!isCachedHashmapV4(data, language, source)) return;
    const key = keyFor(language, source);
    await persist(key, JSON.stringify(data), legacyValue(key), false);
  } catch {
    // The remote catalog remains usable even when storage is full or disabled.
  }
}

export async function getHashmapCache(language = DEFAULT_STUDENT_LANGUAGE, source = DEFAULT_SOURCE_LANGUAGE): Promise<HashmapData | null> {
  const key = keyFor(language, source);
  const stored = await read(key).catch(() => undefined);
  const cached = parse(stored, language, source);
  const legacy = legacyValue(key);
  if (cached) {
    if (legacy === stored) {
      try { localStorage.removeItem(key); } catch { /* Retry on next load. */ }
    }
    return cached;
  }
  const data = parse(legacy, language, source);
  if (data && legacy !== null) {
    void persist(key, legacy, legacy, true).catch(() => { /* Keep the legacy fallback. */ });
  }
  return data;
}

// The active pair is handled by the remote refresh or its offline fallback.
export async function migrateOtherHashmapCaches(language: StudentLanguage, source: SourceLanguage): Promise<void> {
  const languages = Object.keys(LANGUAGES) as StudentLanguage[];
  for (const from of languages) {
    for (const to of languages) {
      if (from === to || (from === source && to === language)) continue;
      if (legacyValue(keyFor(to, from)) !== null) await getHashmapCache(to, from);
    }
  }
}

export async function clearHashmapCache(language = DEFAULT_STUDENT_LANGUAGE, source = DEFAULT_SOURCE_LANGUAGE): Promise<void> {
  const key = keyFor(language, source);
  try { localStorage.removeItem(key); } catch { /* Storage may be unavailable. */ }
  await run("readwrite", store => store.delete(key)).catch(() => undefined);
}
