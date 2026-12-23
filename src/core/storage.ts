import type { EmulatorSettings, RomLibraryEntry, SaveStateMetaItem } from '../types';
import { DEFAULT_KEY_BINDINGS, DEFAULT_SETTINGS } from '../types';

const DB_NAME = 'pocket-gba-db';
const DB_VERSION = 1;
const SETTINGS_KEY = 'pocket-gba-settings-v1';

export interface StoredSaveState extends SaveStateMetaItem {
  data: unknown; // serialized GBA snapshot or demo snapshot
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('roms')) {
        db.createObjectStore('roms', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('romMeta')) {
        db.createObjectStore('romMeta', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('saveStates')) {
        const store = db.createObjectStore('saveStates', { keyPath: 'id' });
        store.createIndex('romId', 'romId', { unique: false });
      }
      if (!db.objectStoreNames.contains('sram')) {
        db.createObjectStore('sram', { keyPath: 'romId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => db.close();
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      })
  );
}

// ─── Settings (localStorage for instant sync boot) ──────────────────────
export function loadSettings(): EmulatorSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, keyBindings: { ...DEFAULT_KEY_BINDINGS } };
    const parsed = JSON.parse(raw) as Partial<EmulatorSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      keyBindings: {
        ...DEFAULT_KEY_BINDINGS,
        ...(parsed.keyBindings ?? {}),
      },
    };
  } catch {
    return { ...DEFAULT_SETTINGS, keyBindings: { ...DEFAULT_KEY_BINDINGS } };
  }
}

export function saveSettings(settings: EmulatorSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota
  }
}

// ─── ROM Library ────────────────────────────────────────────────────────
export const DEMO_ROM_ENTRY: RomLibraryEntry = {
  id: 'demo-snake',
  isDemo: true,
  name: 'PIXEL SNAKE',
  originalTitle: 'PIXEL SNAKE DEMO',
  gameCode: 'DEMO',
  makerCode: 'SP',
  fileName: 'pixel-snake.demo',
  sizeBytes: 16384,
  saveType: 'NONE',
  favorite: true,
  addedAt: 0,
  lastPlayedAt: Date.now(),
  playTimeSec: 0,
};

export async function listRomMeta(): Promise<RomLibraryEntry[]> {
  try {
    const rows = (await idbTx<RomLibraryEntry[]>('romMeta', 'readonly', (s) => s.getAll())) ?? [];
    const hasDemo = rows.some((r) => r.id === DEMO_ROM_ENTRY.id);
    if (!hasDemo) {
      return [{ ...DEMO_ROM_ENTRY }, ...rows];
    }
    return rows.sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0));
  } catch {
    return [{ ...DEMO_ROM_ENTRY }];
  }
}

export async function putRomMeta(meta: RomLibraryEntry): Promise<void> {
  await idbTx('romMeta', 'readwrite', (s) => s.put(meta));
}

export async function putRomBinary(id: string, bytes: Uint8Array): Promise<void> {
  await idbTx('roms', 'readwrite', (s) => s.put({ id, bytes }));
}

export async function getRomBinary(id: string): Promise<Uint8Array | null> {
  const row = await idbTx<{ id: string; bytes: Uint8Array } | undefined>('roms', 'readonly', (s) =>
    s.get(id)
  );
  return row ? row.bytes : null;
}

export async function deleteRom(id: string): Promise<void> {
  await idbTx('roms', 'readwrite', (s) => s.delete(id));
  await idbTx('romMeta', 'readwrite', (s) => s.delete(id));
  await idbTx('sram', 'readwrite', (s) => s.delete(id));
  const states = await listSaveStates(id);
  for (const st of states) {
    await deleteSaveStateRecord(st.id);
  }
}

// ─── Save States (with thumbnail preview) ───────────────────────────────
export async function listSaveStates(romId?: string): Promise<SaveStateMetaItem[]> {
  try {
    const rows = (await idbTx<StoredSaveState[]>('saveStates', 'readonly', (s) => s.getAll())) ?? [];
    const filtered = romId ? rows.filter((r) => r.romId === romId) : rows;
    return filtered
      .sort((a, b) => b.timestamp - a.timestamp)
      .map(({ data: _omit, ...meta }) => meta);
  } catch {
    return [];
  }
}

export async function putSaveState(record: StoredSaveState): Promise<void> {
  await idbTx('saveStates', 'readwrite', (s) => s.put(record));
}

export async function getSaveState(id: string): Promise<StoredSaveState | null> {
  const row = await idbTx<StoredSaveState | undefined>('saveStates', 'readonly', (s) => s.get(id));
  return row ?? null;
}

export async function deleteSaveStateRecord(id: string): Promise<void> {
  await idbTx('saveStates', 'readwrite', (s) => s.delete(id));
}

// ─── Battery Saves (SRAM / Flash / EEPROM .sav) ─────────────────────────
export async function saveBatteryBackup(romId: string, bytes: Uint8Array): Promise<void> {
  await idbTx('sram', 'readwrite', (s) => s.put({ romId, bytes: bytes.slice(), updatedAt: Date.now() }));
}

export async function loadBatteryBackup(romId: string): Promise<Uint8Array | null> {
  const row = await idbTx<{ romId: string; bytes: Uint8Array } | undefined>('sram', 'readonly', (s) =>
    s.get(romId)
  );
  return row ? new Uint8Array(row.bytes) : null;
}

export async function wipeAllData(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['roms', 'romMeta', 'saveStates', 'sram'], 'readwrite');
    tx.objectStore('roms').clear();
    tx.objectStore('romMeta').clear();
    tx.objectStore('saveStates').clear();
    tx.objectStore('sram').clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}
