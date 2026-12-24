import type { SavedEntryMeta, SerializedSimulation } from '../core/types.ts';
import { validateSimulationJson } from './serialization.ts';

const INDEX_KEY = 'cosmos_saved_index_v1';
const ITEM_PREFIX = 'cosmos_save_';
const BOOKMARKS_KEY = 'cosmos_bookmarks_v1';
const RECENTS_KEY = 'cosmos_recents_v1';
const DB_NAME = 'cosmos_simulator_db';
const STORE_NAME = 'universes';

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readIndex(): SavedEntryMeta[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeIndex(entries: SavedEntryMeta[]): void {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(entries));
  } catch {
    // Ignore quota failure on index write
  }
}

/** Save universe configuration using localStorage, falling back to IndexedDB for large configs. */
export async function saveUniverseLocal(sim: SerializedSimulation): Promise<SavedEntryMeta> {
  const id = `save_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const json = JSON.stringify(sim);
  let storage: SavedEntryMeta['storage'] = 'localStorage';

  // Use IndexedDB automatically for payloads > 200 KB or if localStorage throws QuotaExceededError
  if (json.length > 200_000) {
    const db = await openIdb();
    if (db) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(json, id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      storage = 'indexedDB';
    }
  } else {
    try {
      localStorage.setItem(ITEM_PREFIX + id, json);
    } catch {
      const db = await openIdb();
      if (!db) throw new Error('Browser storage is full or unavailable.');
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(json, id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      storage = 'indexedDB';
    }
  }

  const meta: SavedEntryMeta = {
    id,
    name: sim.name,
    savedAtIso: sim.savedAtIso,
    scenarioId: sim.scenarioId,
    bodyCount: sim.bodies.length,
    storage,
  };

  const index = readIndex();
  index.unshift(meta);
  writeIndex(index);
  return meta;
}

export function listSavedUniverses(): SavedEntryMeta[] {
  return readIndex();
}

export async function loadSavedUniverse(id: string): Promise<SerializedSimulation | null> {
  const index = readIndex();
  const meta = index.find((e) => e.id === id);
  let raw: string | null = null;

  if (!meta || meta.storage === 'localStorage') {
    raw = localStorage.getItem(ITEM_PREFIX + id);
  }
  if (!raw) {
    const db = await openIdb();
    if (db) {
      raw = await new Promise<string | null>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(id);
        req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
        req.onerror = () => resolve(null);
      });
    }
  }

  if (!raw) return null;
  const validated = validateSimulationJson(raw);
  return validated.ok ? validated.data : null;
}

export async function deleteSavedUniverse(id: string): Promise<void> {
  try {
    localStorage.removeItem(ITEM_PREFIX + id);
  } catch {
    // ignore
  }
  const db = await openIdb();
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
  writeIndex(readIndex().filter((e) => e.id !== id));
}

export function triggerJsonDownload(sim: SerializedSimulation): void {
  const blob = new Blob([JSON.stringify(sim, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = sim.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cosmos-universe';
  a.href = url;
  a.download = `${safeName}.cosmos.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function loadBookmarks(): string[] {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(BOOKMARKS_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBookmarks(ids: string[]): void {
  try {
    sessionStorage.setItem(BOOKMARKS_KEY, JSON.stringify(ids.slice(0, 40)));
  } catch {
    // ignore
  }
}

export function loadRecents(): string[] {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(RECENTS_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRecents(ids: string[]): void {
  try {
    sessionStorage.setItem(RECENTS_KEY, JSON.stringify(ids.slice(0, 12)));
  } catch {
    // ignore
  }
}
