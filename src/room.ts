import { type Block, type Board, uid } from "./geometry";
import type { Editor } from "./editor";
import { Connection, type Entry, type Sync } from "./network";
import { readFile, rememberFile } from "./storage";
import { asset } from "./files";
import { rebase } from "./merge";
import { t } from "./i18n";

export async function localCopy(board: Board) {
  const blocks = structuredClone(board.blocks);
  const keys = new Map<string, string>();
  for (const b of blocks)
    for (const field of ["src", "thumb"] as const) {
      const key = b[field];
      if (!key?.startsWith("remote:")) continue;
      if (!keys.has(key)) keys.set(key, await asset(await readFile(key)));
      b[field] = keys.get(key);
    }
  return { ...board, blocks, id: uid(), cam: { ...board.cam } };
}
export class Room {
  board: Board;
  role: Entry["role"];
  peers: Sync["peers"] = [];
  state: "online" | "offline" | "denied" | "connecting" = "connecting";
  private base: Block[] = [];
  private rev = -1;
  private epoch = -1;
  private timer = 0;
  private last = 0;
  private retryAfter = 0;
  private sending?: Promise<void>;
  private request?: { id: string; blocks: Block[] };
  private keys = new Map<string, string>();
  private pointer = { x: 0, y: 0 };
  private queued?: Block[];
  get dirty() {
    return !!(this.queued || this.request);
  }
  get locked() {
    return (
      this.role === "viewer" ||
      this.state !== "online" ||
      Date.now() - this.last > 5500
    );
  }
  constructor(
    public api: Connection,
    entry: Entry,
    private ed: Editor,
  ) {
    this.role = entry.role;
    this.board = {
      id: entry.id,
      name: entry.name,
      icon: entry.icon,
      blocks: [],
      cam: { x: 0, y: 0, z: 1 },
    };
  }
  private move = (e: PointerEvent) => {
    this.pointer = this.ed.world(e.clientX, e.clientY);
  };
  async start() {
    await this.poll();
    if (this.state !== "online")
      throw Error(this.state === "denied" ? "denied" : "network");
    window.addEventListener("pointermove", this.move);
    this.timer = window.setInterval(() => {
      if (Date.now() >= this.retryAfter) void this.poll();
    }, 180);
  }
  stop() {
    clearInterval(this.timer);
    window.removeEventListener("pointermove", this.move);
  }
  async prepare(blocks: Block[]) {
    const result = blocks.map((b) => ({ ...b }));
    for (const b of result)
      for (const field of ["src", "thumb"] as const) {
        const key = b[field];
        if (
          !key ||
          key.startsWith("remote:" + this.board.id + ":") ||
          key.startsWith("./")
        )
          continue;
        if (!this.keys.has(key)) {
          const blob = key.startsWith("data:image/svg+xml")
            ? await (await fetch(key)).blob()
            : await readFile(key);
          const remote = await this.api.upload(this.board.id, blob);
          this.keys.set(key, remote);
          rememberFile(remote, blob);
        }
        b[field] = this.keys.get(key);
      }
    return result;
  }
  changed() {
    if (this.locked || this.ed.gesture || this.ed.editing || this.ed.comment)
      return;
    if (this.board.blocks === this.base && !this.request && !this.queued)
      return;
    this.queued = this.board.blocks;
    void this.poll();
  }
  async flush() {
    for (let i = 0; this.dirty && i < 12; i++) {
      await this.poll();
      if (this.state !== "online") break;
    }
    if (this.dirty) throw Error("pending");
  }
  private poll() {
    return (this.sending ??= this.sync().finally(() => {
      this.sending = undefined;
    }));
  }
  private async sync() {
    const ed = this.ed;
    try {
      if (!this.request && this.queued) {
        this.request = { id: uid(), blocks: this.queued };
        this.queued = undefined;
      }
      const request = this.request;
      const blocks = request ? await this.prepare(request.blocks) : undefined;
      if (ed.room !== this) return;
      const reply = await this.api.call<Sync>("sync", {
        board: this.board.id,
        rev: this.rev,
        epoch: this.epoch,
        ...this.pointer,
        request: request?.id,
        blocks,
      });
      if (ed.room !== this) return;
      const wasStale = Date.now() - this.last > 5500;
      this.last = Date.now();
      const wasOffline = this.state !== "online";
      const changed =
        wasStale ||
        wasOffline ||
        JSON.stringify(reply.peers) !== JSON.stringify(this.peers) ||
        this.role !== reply.role;
      this.state = "online";
      this.role = reply.role;
      this.peers = reply.peers;
      if (reply.blocks || request) {
        // Leave the revision unchanged while the editor holds transient geometry.
        if (ed.gesture || ed.editing || ed.comment || ed.sliding) {
          if (changed) ed.redraw();
          return;
        }
        const next = reply.blocks ?? blocks!;
        const prev = request && !reply.conflict ? request.blocks : this.base;
        this.request = undefined;
        if (this.epoch !== reply.epoch || this.role === "viewer") {
          ed.undoStack = [];
          ed.redoStack = [];
          this.queued = undefined;
          this.board.blocks = next;
        } else {
          const mine =
            this.queued ??
            (request && reply.conflict
              ? request.blocks
              : wasOffline
                ? prev
                : this.board.blocks);
          let conflict = false;
          const merged = rebase(prev, next, mine, () => {
            conflict = true;
          });
          if (
            reply.blocks ||
            request?.blocks.some((b) =>
              [b.src, b.thumb].some((k) => k && this.keys.has(k)),
            )
          ) {
            ed.undoStack = ed.undoStack.map((s) => rebase(prev, next, s));
            ed.redoStack = ed.redoStack.map((s) => rebase(prev, next, s));
          }
          if (conflict)
            ed.notify(t("Конфликт правок. Сохранено значение сервера."));
          this.queued =
            JSON.stringify(merged) === JSON.stringify(next)
              ? undefined
              : merged;
          this.board.blocks = this.queued ?? next;
        }
        this.base = next;
        this.rev = reply.rev;
        this.epoch = reply.epoch;
        ed.selection = ed.selection.filter((id) => ed.map.has(id));
        ed.redraw();
      } else if (changed) ed.redraw();
    } catch (error) {
      if (ed.room !== this) return;
      const code = error instanceof Error ? error.message : "network";
      if (["invalid", "size", "file"].includes(code)) {
        this.request = undefined;
        this.queued = undefined;
        ed.notify(
          code === "size"
            ? t("Превышен лимит размера")
            : t("Сервер отклонил изменения"),
        );
      }
      const wasOnline = this.state === "online";
      this.retryAfter = Date.now() + 1500;
      this.state = code === "denied" ? "denied" : "offline";
      this.peers = [];
      if (this.state === "denied") {
        this.request = undefined;
        this.queued = undefined;
        this.base = [];
        this.stop();
      }
      this.board.blocks = this.base;
      ed.undoStack = [];
      ed.redoStack = [];
      if (wasOnline) {
        ed.sliding = false;
        const dialog = ed.dialog,
          menu = ed.menu;
        ed.reset();
        ed.dialog = dialog;
        if (menu === "boards") ed.menu = menu;
      }
      ed.redraw();
    }
  }
}
