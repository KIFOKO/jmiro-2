import { desktop } from "./platform";
import type { Board } from "./geometry";
import { sample } from "./sample";
export interface Workspace {
  boards: Board[];
  active: string;
  light: boolean;
}
const database = desktop
  ? undefined
  : new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("jmiro", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("data");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
export async function read<T>(key: string) {
  if (desktop) {
    const bytes = new Uint8Array(await desktop.read(key));
    if (key === "workspace") {
      if (!bytes.length) return undefined as T;
      return JSON.parse(new TextDecoder().decode(bytes)).workspace as T;
    }
    const end = bytes.indexOf(10);
    if (end < 0) throw Error("Повреждено вложение");
    const type = new TextDecoder().decode(bytes.subarray(0, end));
    return new Blob([bytes.subarray(end + 1)], { type }) as T;
  }
  const db = (await database)!;
  return new Promise<T>((resolve, reject) => {
    const req = db.transaction("data").objectStore("data").get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
// Serialize workspace writes so a slower snapshot can never replace a newer one.
let pending = Promise.resolve();
export async function save(key: string, value: Workspace | Blob) {
  const api = desktop;
  if (api) {
    if (value instanceof Blob) {
      const file = new Blob([value.type + "\n", value]);
      return api.write(key, new Uint8Array(await file.arrayBuffer()));
    }
    const bytes = new TextEncoder().encode(
      JSON.stringify({ version: 1, workspace: value }),
    );
    pending = pending.catch(() => {}).then(() => api.write(key, bytes));
    return pending;
  }
  const db = (await database)!;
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
  if (desktop) return;
  const used = new Set(
    data.boards.flatMap((b) => b.blocks.flatMap((i) => [i.src, i.thumb])),
  );
  const db = (await database)!;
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
