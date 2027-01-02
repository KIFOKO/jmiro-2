import { invoke } from "@tauri-apps/api/core";
import { desktop } from "./platform";
import type { Block } from "./geometry";

declare global {
  interface Window {
    JmiroAndroid?: {
      request(id: number, origin: string, body: string, token: string): void;
      open(url: string): void;
      latestRelease?(): void;
      copy(text: string): void;
    };
    jmiroRelease?: (location: string) => void;
    jmiroResponse?: (id: number, response: string) => void;
  }
}
export const nativeClient = !!desktop || !!window.JmiroAndroid;
export const maxFile = 25 * 1024 * 1024;
const waiting = new Map<number, (value: string) => void>();
let serial = 0;
if (window.JmiroAndroid)
  window.jmiroResponse = (id, response) => {
    waiting.get(id)?.(response);
    waiting.delete(id);
  };
function encode(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192)
    s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
function decode(s: string) {
  const raw = atob(s);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
export type Role = "owner" | "editor" | "viewer";
export type TeamRole = Role | "admin";
type Named = { id: string; name: string; icon: string };
export type SharedTeam = Named & { role: TeamRole };
export type Entry = Named & {
  role: Role;
  direct?: Role;
  inherited?: TeamRole;
  team?: string;
  teamName?: string;
  pending?: string;
};
export type Catalog = { boards: Entry[]; teams?: SharedTeam[]; admin: boolean };
export const reactions = ["👍", "❤️", "🔥", "🤯", "🎉", "👋"];
export type Reaction = { id: string; value: string };
export type Stroke = { id: string; path: string; stroke: number };
export type Preview = { blocks: Block[]; pencil?: Stroke & { color: string } };
export type Details = {
  agents?: {
    id: string;
    expires?: number;
    created?: number;
    used?: number;
    role?: Role;
    name?: string;
  }[];
  proposals?: Named[];
  members: {
    name: string;
    role: TeamRole;
    device: string;
    direct?: Role;
    inherited?: TeamRole;
    retained?: string[];
  }[];
  tickets: { role: TeamRole; id: string; uses: number; expires: number }[];
  history: { time: number; rev: number; manual: number }[];
};
type Login = Catalog & {
  joinedTeam?: string;
  device?: string;
  name: string;
  token: string;
  joined?: string;
};
export function normalize(raw: string) {
  const u = new URL(raw.trim());
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.pathname !== "/" ||
    u.search ||
    u.hash
  )
    throw Error("invalid");
  if (
    u.protocol === "http:" &&
    !/^(localhost|\[::1\]|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(
      u.hostname,
    )
  )
    throw Error("https");
  return u.origin;
}
// Keys stay in the app's origin, outside workspace exports. Each server gets its own pair.
async function identity(origin: string): Promise<CryptoKeyPair> {
  const db = await new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open("jmiro-identities", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("keys");
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
  try {
    const found = await new Promise<CryptoKeyPair | undefined>((ok, fail) => {
      const req = db.transaction("keys").objectStore("keys").get(origin);
      req.onsuccess = () => ok(req.result);
      req.onerror = () => fail(req.error);
    });
    if (found) return found;
    const keys = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign", "verify"],
    );
    await new Promise<void>((ok, fail) => {
      const tx = db.transaction("keys", "readwrite");
      tx.oncomplete = () => ok();
      tx.onabort = () => fail(tx.error);
      tx.objectStore("keys").add(keys, origin);
    });
    return keys;
  } finally {
    db.close();
  }
}
export class Connection {
  origin: string;
  token = "";
  login?: Login;
  constructor(raw: string) {
    this.origin = normalize(raw);
  }
  private async send<T>(payload: object): Promise<T> {
    if (!nativeClient) throw Error("denied");
    const body = JSON.stringify(payload);
    const raw = desktop
      ? await invoke<string>("server_request", {
          origin: this.origin,
          body,
          token: this.token,
        })
      : await new Promise<string>((ok, fail) => {
          const id = ++serial;
          const timer = setTimeout(() => {
            waiting.delete(id);
            fail(Error("network"));
          }, 12000);
          waiting.set(id, (result) => {
            clearTimeout(timer);
            ok(result);
          });
          window.JmiroAndroid!.request(id, this.origin, body, this.token);
        });
    if (!raw) throw Error("network");
    const value = JSON.parse(raw);
    if (value.error) throw Error(value.error);
    return value;
  }
  async connect(name = "", code = "") {
    const pair = await identity(this.origin);
    const { nonce } = await this.send<{ nonce: string }>({ op: "challenge" });
    const key = encode(
      new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey)),
    );
    const signature = encode(
      new Uint8Array(
        await crypto.subtle.sign(
          { name: "ECDSA", hash: "SHA-256" },
          pair.privateKey,
          new TextEncoder().encode("Jmiro 2 " + nonce),
        ),
      ),
    );
    this.login = await this.send<Login>({
      op: "login",
      nonce,
      key,
      signature,
      name: name.trim(),
      code: code.trim(),
      inviteDetails: true,
    });
    this.token = this.login.token;
    localStorage.setItem("jmiro-server", this.origin);
    return this.login;
  }
  async call<T = unknown>(op: string, args: object = {}): Promise<T> {
    try {
      return await this.send<T>({ op, ...args });
    } catch (e) {
      if (!(e instanceof Error && e.message === "auth")) throw e;
      await this.connect();
      return this.send<T>({ op, ...args });
    }
  }
  async download(key: string) {
    const [, board, hash] = key.split(":");
    let offset = 0;
    const parts: BlobPart[] = [];
    for (;;) {
      const res = await this.call<{
        content: string;
        size: number;
        mime: string;
      }>("download", { board, hash, offset });
      const data = decode(res.content);
      offset += data.length;
      if (
        res.size > maxFile ||
        offset > res.size ||
        (!data.length && res.size !== offset)
      )
        throw Error("size");
      parts.push(data);
      if (offset === res.size) return new Blob(parts, { type: res.mime });
    }
  }
  async upload(board: string, blob: Blob) {
    if (blob.size > maxFile) throw Error("size");
    let upload: string | undefined;
    const chunk = 512 * 1024;
    for (let offset = 0; ; offset += chunk) {
      const content = encode(
        new Uint8Array(await blob.slice(offset, offset + chunk).arrayBuffer()),
      );
      const res: { key?: string; upload: string } = await this.call("upload", {
        board,
        upload,
        offset,
        content,
        mime: blob.type,
        done: offset + chunk >= blob.size,
      });
      if (res.key) return res.key;
      upload = res.upload;
    }
  }
}
export let connection: Connection | undefined;
export function useConnection(next: Connection) {
  connection = next;
}
export type Sync = {
  rev: number;
  epoch: number;
  blocks?: Block[];
  conflict?: boolean;
  blocked?: string[];
  role: Role;
  reactions?: Reaction[];
  peers: {
    x: number;
    y: number;
    name: string;
    id: string;
    color?: string;
    locks?: string[];
    preview?: Preview;
    laser?: (Stroke & { fading?: boolean })[];
  }[];
};
