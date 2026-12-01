// 分頁資料的本機暫存（IndexedDB）：重新整理頁面時先用上次的資料立刻顯示，再於背景更新。
// 只在登入期間使用；登出、登入過期、或開啟頁面時沒有登入狀態時都會清空。
const DB_NAME = 'tp-sheets';
const STORE = 'rows';

export interface StoredSheet {
  rows: string[][];
  ts: number;
}

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function storeLoadAll(): Promise<Map<string, StoredSheet>> {
  const out = new Map<string, StoredSheet>();
  const db = await open();
  if (!db) return out;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly');
      const os = tx.objectStore(STORE);
      const keysReq = os.getAllKeys();
      const valsReq = os.getAll();
      tx.oncomplete = () => {
        const keys = keysReq.result as string[];
        (valsReq.result as StoredSheet[]).forEach((v, i) => out.set(keys[i], v));
        db.close();
        resolve(out);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve(out);
      };
    } catch {
      resolve(out);
    }
  });
}

export async function storePut(key: string, value: StoredSheet): Promise<void> {
  const db = await open();
  if (!db) return;
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => db.close();
    tx.onerror = tx.onabort = () => db.close();
  } catch {
    db.close();
  }
}

export async function storeClear(): Promise<void> {
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = tx.onerror = tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
