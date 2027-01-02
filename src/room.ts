import { type Block, type Board, uid } from "./geometry";
import { linePath, type Editor } from "./editor";
import {
  Connection,
  type Entry,
  type Preview,
  type Reaction,
  type Sync,
} from "./network";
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
export async function openRoom(ed: Editor, api: Connection, entry: Entry) {
  if (
    ed.room?.api === api &&
    ed.room.board.id === entry.id &&
    ed.room.state === "online"
  ) {
    ed.reset();
    ed.redraw();
    return;
  }
  await ed.room?.flush();
  const previous = ed.room;
  const leaving = previous?.stop();
  if (previous?.board.id === entry.id) await leaving;
  const dialog = ed.dialog;
  ed.reset();
  ed.undoStack = [];
  ed.redoStack = [];
  ed.clipboard = [];
  const room = (ed.room = new Room(api, entry, ed));
  ed.dialog = dialog;
  ed.redraw();
  try {
    await room.start();
    ed.dialog = "";
    if (room.board.blocks.length) ed.fit();
    else ed.redraw();
  } catch (error) {
    room.stop();
    ed.room = undefined;
    ed.redraw();
    throw error;
  }
}
export class Room {
  board: Board;
  role: Entry["role"];
  peers: Sync["peers"] = [];
  remoteLocks = new Set<string>();
  reactions: Reaction[] = [];
  state: "online" | "offline" | "denied" | "connecting" = "connecting";
  private base: Block[] = [];
  private rev = -1;
  private epoch = -1;
  private timer = 0;
  paused = false;
  private lastInput = Date.now();
  private events = [
    "pointermove",
    "pointerdown",
    "wheel",
    "keydown",
    "input",
  ] as const;
  private wake = () => {
    this.lastInput = Date.now();
    if (!this.paused) return;
    this.paused = false;
    this.state = "connecting";
    this.ed.redraw();
    void this.poll();
  };
  private tick = () => {
    if (this.paused || this.stopped) return;
    if (
      Date.now() - this.lastInput > 600000 &&
      !this.sending &&
      !this.dirty &&
      this.state === "online"
    ) {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur();
      if (
        this.dirty ||
        this.ed.gesture ||
        this.ed.sliding ||
        this.ed.editing ||
        this.ed.comment
      )
        return;
      this.paused = true;
      this.peers = [];
      this.remoteLocks.clear();
      this.previewKey = "";
      this.held.clear();
      this.ed.reset();
      this.ed.redraw();
      this.sending = this.api
        .call("leave", { board: this.board.id })
        .then(
          () => {},
          () => {},
        )
        .finally(() => {
          this.sending = undefined;
          if (!this.paused && !this.stopped) void this.poll();
        });
      return;
    }
    if (Date.now() >= this.retryAfter) void this.poll();
  };
  private last = 0;
  private retryAfter = 0;
  private sending?: Promise<void>;
  private request?: { id: string; blocks: Block[] };
  private keys = new Map<string, string>();
  private pointer = { x: 0, y: 0 };
  private queued?: Block[];
  private incoming?: Block[];
  private outbox: Reaction[] = [];
  private previewKey = "";
  private previewAt = 0;
  private held = new Set<string>();
  private stopped = false;
  private leaving?: Promise<void>;
  get dirty() {
    return !!(this.queued || this.request);
  }
  get locked() {
    return (
      this.paused ||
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
    for (const ev of this.events) window.addEventListener(ev, this.wake, true);
    this.timer = window.setInterval(this.tick, 180);
  }
  stop() {
    if (this.stopped) return this.leaving;
    this.stopped = true;
    clearInterval(this.timer);
    for (const ev of this.events)
      window.removeEventListener(ev, this.wake, true);
    window.removeEventListener("pointermove", this.move);
    if (this.state !== "denied")
      this.leaving = Promise.resolve(this.sending).then(async () => {
        await this.api.call("leave", { board: this.board.id }).catch(() => {});
      });
    return this.leaving;
  }
  react(value: string) {
    if (this.state !== "online") return;
    this.outbox = [...this.outbox.slice(-15), { id: uid(), value }];
    void this.poll();
  }
  display(blocks: Block[]) {
    const current = this.incoming
      ? rebase(this.base, this.incoming, blocks)
      : blocks;
    const previews = this.peers.flatMap((p) => p.preview?.blocks ?? []);
    if (!previews.length) return current;
    const byId = new Map(previews.map((b) => [b.id, b]));
    const shown = current.map((b) => {
      const next = byId.get(b.id);
      byId.delete(b.id);
      return next ?? b;
    });
    return [...byId.values()]
      .filter((b) => b.kind === "group")
      .concat(
        shown,
        [...byId.values()].filter((b) => b.kind !== "group"),
      );
  }
  private activity(committing: boolean) {
    const ed = this.ed;
    const g = ed.gesture;
    const editing =
      ed.taskEditing || ed.editing || ed.comment || ed.sliding?.id;
    const draft = g && ed.draft && { ...ed.draft, id: g.id };
    const edited = editing && (ed.map.get(editing) ?? ed.newComment);
    const resized =
      g?.moved && ["move", "rotate", "resize", "handle"].includes(g.mode);
    const erased = g?.erased?.filter(
      (b, i) => b !== g.base[i] && !this.remoteLocks.has(b.id),
    );
    const locks = new Set<string>();
    if (edited) locks.add(edited.id);
    if (draft) locks.add(draft.id);
    if (resized) {
      for (const id of g.ids) locks.add(id);
      if (g.target?.id) locks.add(g.target.id);
    }
    for (const b of erased ?? []) locks.add(b.id);
    if (committing || this.queued) for (const id of this.held) locks.add(id);
    this.held = locks;
    const trail = (id: string, stroke: number) => {
      const points = g!.points;
      const stride = Math.ceil(points.length / 1200);
      return {
        id,
        path: linePath(
          stride === 1
            ? points
            : points.filter(
                (_, i) => i % stride === 0 || i === points.length - 1,
              ),
        ),
        stroke,
      };
    };
    const laser = ed.trails
      .slice(g?.mode === "laser" ? -3 : -4)
      .map((item) => ({ ...item, fading: true }));
    if (g?.mode === "laser")
      laser.unshift({ ...trail(g.id, 4 / ed.cam.z), fading: false });
    const pencil = g?.mode === "draw" && g;
    const key = edited
      ? "edit:" + edited.id
      : draft || resized || erased || pencil
        ? g!.id
        : "";
    let preview: Preview | null | undefined;
    const now = Date.now();
    if (!key && this.previewKey) preview = null;
    else if (
      !committing &&
      key &&
      (key !== this.previewKey || now - this.previewAt >= 500)
    ) {
      const blocks = edited
        ? [
            {
              ...edited,
              text: ed.typing?.id === edited.id ? ed.typing.text : edited.text,
            },
          ]
        : draft
          ? [draft]
          : (erased ??
            (resized ? ed.blocks.filter((b) => locks.has(b.id)) : []));
      preview = {
        blocks,
        pencil: pencil
          ? { ...trail(g!.id, ed.width), color: ed.color }
          : undefined,
      };
      if (new Blob([JSON.stringify(preview)]).size > 480 * 1024) preview = null;
      this.previewAt = now;
    }
    if (preview !== undefined) this.previewKey = key;
    return { locks: [...locks], preview, laser };
  }
  async prepare(blocks: Block[]) {
    const result = blocks.slice();
    for (const [i, b] of blocks.entries())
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
        result[i] = { ...result[i], [field]: this.keys.get(key) };
      }
    return result;
  }
  changed() {
    if (
      this.locked ||
      this.ed.gesture ||
      this.ed.editing ||
      this.ed.comment ||
      this.ed.sliding
    )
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
    if (this.stopped) return;
    try {
      if (!this.request && this.queued) {
        this.request = { id: uid(), blocks: this.queued };
        this.queued = undefined;
      }
      const request = this.request;
      const blocks = request ? await this.prepare(request.blocks) : undefined;
      if (ed.room !== this || this.stopped) return;
      const events = this.outbox;
      const reply = await this.api.call<Sync>("sync", {
        board: this.board.id,
        rev: this.rev,
        epoch: this.epoch,
        ...this.pointer,
        color: localStorage.getItem("jmiro-cursor") ?? undefined,
        request: request?.id,
        blocks,
        ...this.activity(!!request),
        reactions: events.length ? events : undefined,
      });
      if (ed.room !== this || this.stopped) return;
      this.outbox = this.outbox.filter((event) => !events.includes(event));
      const wasStale = Date.now() - this.last > 5500;
      this.last = Date.now();
      const wasOffline = this.state !== "online";
      const bursts = reply.reactions ?? [];
      const reactionsChanged =
        JSON.stringify(bursts) !== JSON.stringify(this.reactions);
      const changed =
        wasStale ||
        wasOffline ||
        reactionsChanged ||
        JSON.stringify(reply.peers) !== JSON.stringify(this.peers) ||
        this.role !== reply.role;
      this.state = "online";
      this.role = reply.role;
      this.peers = reply.peers;
      this.reactions = bursts;
      this.remoteLocks = new Set(reply.peers.flatMap((p) => p.locks ?? []));
      ed.respectLocks();
      if (reply.blocks || request) {
        // Leave the revision unchanged while the editor holds transient geometry.
        if (ed.gesture || ed.editing || ed.comment || ed.sliding) {
          const incoming = reply.blocks ?? (request && blocks);
          if (incoming) this.incoming = incoming;
          if (changed || incoming) ed.redraw();
          return;
        }
        // Preserve unchanged block identities, including cached font sizes.
        const next =
          reply.blocks?.map((b) => {
            const old = ed.map.get(b.id);
            return old && JSON.stringify(old) === JSON.stringify(b) ? old : b;
          }) ?? blocks!;
        const prev =
          request && !reply.conflict && !reply.blocked
            ? request.blocks
            : this.base;
        this.request = undefined;
        this.incoming = undefined;
        if (this.epoch !== reply.epoch || this.role === "viewer") {
          ed.undoStack = [];
          ed.redoStack = [];
          this.queued = undefined;
          this.board.blocks = next;
        } else {
          let mine =
            this.queued ??
            (request && (reply.conflict || reply.blocked)
              ? request.blocks
              : wasOffline
                ? prev
                : this.board.blocks);
          const blocked = new Set(reply.blocked);
          const restoreBlocked = (items: Block[]) => {
            if (!blocked.size) return items;
            const original = new Map(
              prev.filter((b) => blocked.has(b.id)).map((b) => [b.id, b]),
            );
            const restored = items.flatMap((b) => {
              if (!blocked.has(b.id)) return [b];
              const prior = original.get(b.id);
              original.delete(b.id);
              return prior ? [prior] : [];
            });
            for (const b of original.values())
              restored.splice(prev.indexOf(b), 0, b);
            return restored;
          };
          mine = restoreBlocked(mine);
          let conflict = blocked.size > 0;
          const merged = rebase(prev, next, mine, () => {
            conflict = true;
          });
          if (
            reply.blocks ||
            request?.blocks.some((b) =>
              [b.src, b.thumb].some((k) => k && this.keys.has(k)),
            )
          ) {
            ed.undoStack = ed.undoStack.map((s) =>
              rebase(prev, next, restoreBlocked(s)),
            );
            ed.redoStack = ed.redoStack.map((s) =>
              rebase(prev, next, restoreBlocked(s)),
            );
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
      this.remoteLocks.clear();
      this.incoming = undefined;
      this.previewKey = "";
      this.held.clear();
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
        ed.sliding = undefined;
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
