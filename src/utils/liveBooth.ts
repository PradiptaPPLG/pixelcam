/* ============================================================
   PIXELCAM — PhotoLiveBooth Utilities
   IndexedDB persistence for multi-slot 3-second behind-the-scenes
   frame clips + sessionStorage flag for Live mode.
   ============================================================ */

export const LIVE_FPS = 12;
export const LIVE_DURATION_MS = 3000;
export const LIVE_FRAME_INTERVAL_MS = Math.round(1000 / LIVE_FPS);
export const MAX_LIVE_FRAMES = Math.round((LIVE_DURATION_MS / 1000) * LIVE_FPS);

export const LIVE_MODE_KEY = "pixelcam:live-mode";

const DB_NAME = "pixelcam-live-db";
const DB_VERSION = 1;
const STORE_NAME = "clips";
const CLIPS_RECORD_KEY = "current-session";

export function saveLiveModeEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(LIVE_MODE_KEY, enabled ? "true" : "false");
  } catch {
    // Fail silently in private mode / quota limits.
  }
}

export function loadLiveModeEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(LIVE_MODE_KEY) === "true";
  } catch {
    return false;
  }
}

function openLiveDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Failed to open IndexedDB"));
  });
}

export async function saveLiveClips(clips: Blob[][]): Promise<void> {
  try {
    const db = await openLiveDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(clips, CLIPS_RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to save live clips"));
    });
    db.close();
  } catch {
    // Fail silently if IndexedDB is blocked.
  }
}

export async function loadLiveClips(): Promise<Blob[][]> {
  try {
    const db = await openLiveDb();
    const result = await new Promise<Blob[][]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(CLIPS_RECORD_KEY);
      req.onsuccess = () => {
        const val = req.result;
        resolve(Array.isArray(val) ? (val as Blob[][]) : []);
      };
      req.onerror = () => reject(req.error ?? new Error("Failed to load live clips"));
    });
    db.close();
    return result;
  } catch {
    return [];
  }
}

export async function clearLiveClips(): Promise<void> {
  try {
    const db = await openLiveDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.delete(CLIPS_RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to clear live clips"));
    });
    db.close();
  } catch {
    // Fail silently.
  }
}
