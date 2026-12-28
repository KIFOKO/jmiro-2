import type { Board } from "./geometry";
import { sample } from "./sample";
export interface Workspace {
  boards: Board[];
  active: string;
  light: boolean;
}
declare global {
  interface Window {
    desktop?: {
      clipboard: () => Promise<{
        text: string;
        image?: Uint8Array<ArrayBuffer>;
      }>;
      convert: (
        ext: string,
        data: Uint8Array,
      ) => Promise<Uint8Array<ArrayBuffer>>;
      preview: (url: string) => Promise<{
        text?: string;
        description?: string;
        image?: Uint8Array<ArrayBuffer>;
      }>;
      open: (url: string) => Promise<void>;
    };
  }
}
const database = new Promise<IDBDatabase>((resolve, reject) => {
  const req = indexedDB.open("jmiro", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("data");
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
export async function read<T>(key: string) {
  const db = await database;
  return new Promise<T>((resolve, reject) => {
    const req = db.transaction("data").objectStore("data").get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function save(key: string, value: unknown) {
  const db = await database;
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("data", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.objectStore("data").put(value, key);
  });
}
export async function load() {
  const data = await read<Workspace>("workspace");
  if (data) {
    for (const board of data.boards)
      for (const b of board.blocks) {
        if (b.kind === "comment" && !b.anchor) {
          b.anchor = { x: b.x, y: b.y };
          b.w = b.h = 1;
        }
      }
    return data;
  }
  const board = sample();
  return { boards: [board], active: board.id, light: false };
}
// Undo/redo is session-local. Reclaim orphan files only on next startup.
export async function cleanup(data: Workspace) {
  const used = new Set(
    data.boards.flatMap((b) => b.blocks.flatMap((i) => [i.src, i.thumb])),
  );
  const db = await database;
  const store = db.transaction("data", "readwrite").objectStore("data");
  const req = store.openKeyCursor();
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    const key = String(cursor.key);
    if (key.startsWith("file:") && !used.has(key)) store.delete(key);
    cursor.continue();
  };
}
