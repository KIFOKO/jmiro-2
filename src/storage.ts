import { t } from "./i18n";
import { desktop, unpackFile } from "./platform";
import type { Board } from "./geometry";
import { connection } from "./network";
import { sample } from "./sample";
export type Team = { id: string; name: string; icon: string };
export interface Workspace {
  teams?: Team[];
  language?: "ru" | "en";
  gray?: boolean;
  boards: Board[];
  active: string;
  light: boolean;
  accent?: string;
  profile?: string;
  gridContrast?: number;
  tone?: "default" | "neutral" | "warm";
  shadows?: boolean;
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
    return unpackFile(bytes) as T;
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
export async function load(): Promise<Workspace> {
  const data = await read<Workspace>("workspace");
  if (data) {
    for (const board of data.boards) {
      if (board.category && board.category !== "team") board.category = "local";
      board.blocks = board.blocks.filter(
        (b) => b.kind !== "comment" || b.text?.trim(),
      );
      for (const b of board.blocks) {
        if (b.kind === "comment" && !b.anchor) {
          b.anchor = { x: b.x, y: b.y };
          b.w = b.h = 1;
        }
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

// File keys are immutable. Share pending reads and keep a bounded LRU of the
// compressed originals, never decoded bitmaps, PDF workers or GPU resources.
const recent = new Map<string, Blob>();
const loading = new Map<string, Promise<Blob>>();
const limit = 48 * 1024 * 1024;
let bytes = 0;
export function rememberFile(key: string, blob: Blob) {
  if (blob.size > limit) return;
  bytes -= recent.get(key)?.size || 0;
  recent.delete(key);
  recent.set(key, blob);
  bytes += blob.size;
  while (bytes > limit || recent.size > 80) {
    const first = recent.keys().next().value!;
    bytes -= recent.get(first)!.size;
    recent.delete(first);
  }
}
export function readFile(key: string) {
  const hit = recent.get(key);
  if (hit) {
    rememberFile(key, hit);
    return Promise.resolve(hit);
  }
  const pending = loading.get(key);
  if (pending) return pending;
  const job = (
    key.startsWith("remote:") ? connection!.download(key) : read<Blob>(key)
  )
    .then((blob) => {
      if (!blob) throw Error(t("Нет файла"));
      rememberFile(key, blob);
      return blob;
    })
    .finally(() => loading.delete(key));
  loading.set(key, job);
  return job;
}
