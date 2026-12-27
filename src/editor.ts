import {
  add,
  block,
  bounds,
  center,
  clamp,
  delta,
  distance,
  extent,
  groupIds,
  intersects,
  move,
  nearest,
  pins,
  rotate,
  uid,
  zoomAt,
  type Block,
  type Board,
  type Box,
  type Kind,
  type Pin,
  type Point,
} from "./geometry";
import { importFile, linkBlock } from "./files";
import { save, type Workspace } from "./storage";

export type Tool = "cursor" | "laser" | Kind;
export const inks = [
  "var(--ink)",
  "#57e9bd",
  "#77afff",
  "#ba93ff",
  "#ff8094",
  "#ffbe5c",
  "#24262c",
  "#ffffff",
];
export const papers = [
  "#ffe588",
  "#ffb18e",
  "#ffa9cc",
  "#c7b1ff",
  "#9ccaff",
  "#91e9c2",
  "#f4f3ed",
];
export const strokes = [
  "draw",
  "laser",
  "arrow",
  "line",
  "ellipse",
  "rect",
  "triangle",
  "diamond",
];
export const editable = ["sticky", "text", "comment", "group"];
type Gesture = {
  start: Point;
  screen: Point;
  base: Block[];
  mode: string;
  ids: Set<string>;
  target?: Block;
  from?: Pin;
  points: Point[];
  cam: Board["cam"];
  moved?: boolean;
};
export function linePath(points: Point[], origin = { x: 0, y: 0 }) {
  return (
    points
      .map(
        (p, i) =>
          (i ? "L" : "M") +
          (p.x - origin.x).toFixed(2) +
          " " +
          (p.y - origin.y).toFixed(2),
      )
      .join(" ") + (points.length === 1 ? "l.1 .1" : "")
  );
}
const blankCam = () => ({ x: 0, y: 0, z: 1 });
const isInput = (node: EventTarget | null) =>
  node instanceof Element &&
  !!node.closest("input,textarea,select,[contenteditable]");
export class Editor {
  constructor(public data: Workspace) {}
  version = 0;
  listeners = new Set<() => void>();
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  redraw = () => {
    this.version++;
    for (const fn of this.listeners) fn();
  };
  get board() {
    return this.data.boards.find((b) => b.id === this.data.active)!;
  }
  get blocks() {
    return this.board.blocks;
  }
  get cam() {
    return this.board.cam;
  }
  get map() {
    return new Map(this.blocks.map((b) => [b.id, b]));
  }
  get focus() {
    return this.selection.length === 1
      ? this.blocks.find((b) => b.id === this.selection[0])
      : undefined;
  }
  tool: Tool = "cursor";
  menu = "";
  dialog = "";
  selection: string[] = [];
  editing = "";
  gesture?: Gesture;
  draft?: Block;
  hover?: string;
  marquee?: Box;
  trails: { id: string; path: string; stroke: number }[] = [];
  color = inks[1];
  paper = papers[0];
  emoji = "🔥";
  width = 4;
  space = false;
  message = "";
  saving = "Сохранено";
  pending = 0;
  toastTimer = 0;
  typingTimer = 0;
  zoomTimer = 0;
  cancelTyping() {
    clearTimeout(this.typingTimer);
  }
  saveTyping(id: string, text: string) {
    this.cancelTyping();
    this.typingTimer = window.setTimeout(() => {
      if (this.editing !== id) return;
      const board = this.board;
      const boards = this.data.boards.map((b) =>
        b === board
          ? {
              ...b,
              blocks: b.blocks.map((item) =>
                item.id === id ? { ...item, text } : item,
              ),
            }
          : b,
      );
      this.persist({ ...this.data, boards });
    }, 300);
  }
  undoStack: Block[][] = [];
  redoStack: Block[][] = [];
  clipboard: Block[] = [];
  notify(message: string) {
    this.message = message;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.message = "";
      this.redraw();
    }, 3500);
    this.redraw();
  }
  persist(snapshot: Workspace = this.data) {
    const version = ++this.pending;
    this.saving = "Сохранение…";
    this.redraw();
    save("workspace", snapshot)
      .then(() => {
        if (version === this.pending) {
          this.saving = "Сохранено";
          this.redraw();
        }
      })
      .catch(() => {
        this.saving = "Ошибка сохранения";
        this.notify("Не удалось записать доску на диск");
      });
  }
  history(base: Block[]) {
    this.undoStack.push(base);
    if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack = [];
  }
  commit(next: Block[], remember = true) {
    if (remember) this.history(this.blocks);
    this.board.blocks = next;
    this.persist();
  }
  patch(id: string, change: Partial<Block>, remember = true) {
    if (!this.blocks.some((b) => b.id === id)) return;
    this.commit(
      this.blocks.map((b) => (b.id === id ? { ...b, ...change } : b)),
      remember,
    );
  }
  undo(redo = false) {
    const next = (redo ? this.redoStack : this.undoStack).pop();
    if (!next) return;
    (redo ? this.undoStack : this.redoStack).push(this.blocks);
    this.reset();
    this.commit(next, false);
  }
  reset() {
    this.menu = "";
    this.dialog = "";
    this.editing = "";
    this.selection = [];
    this.tool = "cursor";
    this.hover = undefined;
    this.gesture = undefined;
    this.draft = undefined;
    this.marquee = undefined;
  }
  switchBoard(id: string) {
    this.reset();
    this.undoStack = [];
    this.redoStack = [];
    this.trails = [];
    this.data.active = id;
    this.persist();
  }
  saveBoard(name: string, icon: string) {
    if (this.dialog === "rename") {
      Object.assign(this.board, { name, icon });
      this.dialog = "";
      this.persist();
    } else {
      const id = uid();
      this.data.boards.push({ name, icon, id, blocks: [], cam: blankCam() });
      this.switchBoard(id);
    }
  }
  deleteBoard() {
    if (this.data.boards.length === 1) return;
    this.data.boards = this.data.boards.filter((b) => b.id !== this.board.id);
    this.switchBoard(this.data.boards[0].id);
  }
  open(dialog: string) {
    this.menu = "";
    this.dialog = dialog;
    this.redraw();
  }
  toggle(menu: string) {
    this.menu = this.menu === menu ? "" : menu;
    this.redraw();
  }
  choose(tool: Tool, menu = "") {
    this.reset();
    this.tool = tool;
    this.menu = menu;
    this.redraw();
  }
  insert(items: Block[], edit = false) {
    this.reset();
    this.selection = items.map((b) => b.id);
    if (edit) this.editing = items[0].id;
    const next = [
      ...items.filter((b) => b.kind === "group"),
      ...this.blocks,
      ...items.filter((b) => b.kind !== "group"),
    ];
    this.commit(next);
  }
  async addFiles(files: File[], point: Point, slides = false) {
    const board = this.board;
    this.reset();
    this.notify("Загрузка…");
    const items: Block[] = [];
    const errors: string[] = [];
    for (const file of files) {
      const offset = items.length * 32;
      try {
        items.push(
          await importFile(file, add(point, { x: offset, y: offset }), slides),
        );
      } catch (e) {
        errors.push(
          e instanceof Error ? e.message : "Не удалось загрузить файл",
        );
      }
    }
    this.finishImport(board, items, errors.join(" · "));
  }
  async addLink(url: string, p: Point) {
    const board = this.board;
    this.open("");
    this.notify("Загрузка ссылки…");
    try {
      const item = await linkBlock(url.trim(), p);
      this.finishImport(
        board,
        [item],
        item.description === item.url &&
          item.text === new URL(item.url!).hostname
          ? "Метаданные недоступны. Ссылка сохранена."
          : "",
      );
    } catch {
      this.notify("Проверьте адрес ссылки");
    }
  }
  finishImport(board: Board, items: Block[], message: string) {
    if (!this.data.boards.includes(board)) return;
    this.message = "";
    if (items.length) {
      if (this.board === board) this.insert(items);
      else {
        board.blocks.push(...items);
        this.persist();
      }
    }
    if (message) this.notify(message);
    this.redraw();
  }
  remove() {
    const ids = new Set(this.selection);
    this.reset();
    this.commit(
      this.blocks.filter(
        (b) =>
          !ids.has(b.id) &&
          !ids.has(b.from?.id || "") &&
          !ids.has(b.to?.id || ""),
      ),
    );
  }
  copy() {
    const ids = groupIds(this.blocks, this.selection);
    const map = this.map;
    this.clipboard = this.blocks
      .filter(
        (b) =>
          ids.has(b.id) ||
          (ids.has(b.from?.id || "") && ids.has(b.to?.id || "")),
      )
      .map((b) => {
        if (!b.from || !b.to) return b;
        const pin = (p: Pin) =>
          p.id && ids.has(p.id) ? p : resolvePoint(p, map);
        return { ...b, from: pin(b.from), to: pin(b.to) };
      });
  }
  paste() {
    const names = new Map(this.clipboard.map((b) => [b.id, uid()]));
    const items = this.clipboard.map((b) => {
      const next = move(b, { x: 28, y: 28 });
      next.id = names.get(b.id)!;
      for (const key of ["from", "to"] as const) {
        const p = next[key];
        if (p?.id) next[key] = { ...p, id: names.get(p.id) };
      }
      return next;
    });
    if (items.length) {
      this.insert(items);
      this.clipboard = items;
    }
  }
  world(x: number, y: number) {
    return {
      x: (x - innerWidth / 2) / this.cam.z + this.cam.x,
      y: (y - innerHeight / 2) / this.cam.z + this.cam.y,
    };
  }
  screen(p: Point) {
    return {
      x: (p.x - this.cam.x) * this.cam.z + innerWidth / 2,
      y: (p.y - this.cam.y) * this.cam.z + innerHeight / 2,
    };
  }
  zoom(z: number, p: Point = this.cam) {
    this.board.cam = zoomAt(this.cam, p, z);
    this.redraw();
    clearTimeout(this.zoomTimer);
    this.zoomTimer = window.setTimeout(() => {
      if (!this.editing) this.persist();
    }, 130);
  }
  fit() {
    const map = this.map;
    if (!this.blocks.length) this.board.cam = blankCam();
    else {
      const box = bounds(this.blocks.flatMap((b) => pins(extent(b, map))));
      this.board.cam = {
        ...center(box),
        z: clamp(
          Math.min((innerWidth - 190) / box.w, (innerHeight - 175) / box.h),
          0.03,
          2,
        ),
      };
    }
    this.persist();
  }
  wheel = (e: WheelEvent) => {
    if (
      !(e.target instanceof Element) ||
      !e.target.closest(".stage") ||
      e.target.closest("[data-wheel]")
    )
      return;
    e.preventDefault();
    if (this.gesture || this.editing) return;
    this.zoom(
      this.cam.z *
        Math.exp(-clamp(e.deltaY, -240, 240) * (e.ctrlKey ? 0.009 : 0.0015)),
      this.world(e.clientX, e.clientY),
    );
  };
  down(e: PointerEvent) {
    if (this.gesture || !(e.target instanceof Element)) return;
    const target = e.target;
    if (
      e.button === 0 &&
      !this.space &&
      target.closest("[data-interact],input,textarea,select")
    )
      return;
    e.preventDefault();
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    this.menu = "";
    this.editing = "";
    const p = this.world(e.clientX, e.clientY);
    const hit = target.closest<HTMLElement>("[data-id]")?.dataset.id;
    const item = this.blocks.find((b) => b.id === hit);
    const g: Gesture = {
      base: this.blocks,
      mode: this.tool,
      ids: new Set(),
      start: p,
      screen: { x: e.clientX, y: e.clientY },
      cam: this.cam,
      points: [p],
      target: item,
    };
    this.gesture = g;
    const index = target.closest<HTMLElement>("[data-pin]")?.dataset.pin;
    if (this.space || e.button !== 0) g.mode = "pan";
    else if (target.closest("[data-resize]") && item) g.mode = "resize";
    else if (index !== undefined && item) {
      g.mode = "arrow";
      g.from = { ...pins(item)[+index], id: item.id };
    } else if (this.tool === "cursor") {
      if (item) {
        if (e.shiftKey || e.ctrlKey)
          this.selection = this.selection.includes(item.id)
            ? this.selection.filter((id) => id !== item.id)
            : [...this.selection, item.id];
        else if (!this.selection.includes(item.id)) this.selection = [item.id];
        g.mode = "move";
        g.ids = groupIds(this.blocks, this.selection);
      } else {
        if (!e.shiftKey) this.selection = [];
        g.mode = "select";
        g.ids = new Set(this.selection);
      }
    } else {
      this.selection = [];
      if (this.tool === "arrow")
        g.from = nearest(p, this.blocks, 16 / this.cam.z);
    }
    this.redraw();
  }
  movePointer = (e: PointerEvent) => {
    const p = this.world(e.clientX, e.clientY);
    const g = this.gesture;
    if (!g) {
      if (this.tool === "arrow") {
        const id = nearest(p, this.blocks, 14 / this.cam.z).id;
        if (id !== this.hover) {
          this.hover = id;
          this.redraw();
        }
      }
      return;
    }
    const diff = delta(p, g.start);
    const shift = delta({ x: e.clientX, y: e.clientY }, g.screen);
    if (!g.moved && Math.hypot(shift.x, shift.y) < 3) return;
    g.moved = true;
    const box = bounds([p, g.start]);
    switch (g.mode) {
      case "pan":
        this.board.cam = {
          x: g.cam.x - shift.x / g.cam.z,
          y: g.cam.y - shift.y / g.cam.z,
          z: g.cam.z,
        };
        break;
      case "move":
        this.board.blocks = g.base.map((b) =>
          g.ids.has(b.id) ? move(b, diff) : b,
        );
        break;
      case "resize": {
        const b = g.target!;
        const d = rotate(diff, -(b.angle || 0));
        const proportional =
          ["image", "video", "gif", "emoji", "draw", "pdf", "slides"].includes(
            b.kind,
          ) || e.shiftKey;
        const w = Math.max(24, b.w + d.x);
        const h = proportional ? (b.h * w) / b.w : Math.max(24, b.h + d.y);
        const offset = { x: (w - b.w) / 2, y: (h - b.h) / 2 };
        const mod = {
          ...add(b, delta(rotate(offset, b.angle), offset)),
          w,
          h,
          viewBox: b.viewBox || "0 0 " + b.w + " " + b.h,
        };
        this.board.blocks = g.base.map((i) => (i === b ? { ...b, ...mod } : i));
        break;
      }
      case "select": {
        this.marquee = box;
        const map = this.map;
        this.selection = this.blocks
          .filter((b) => g.ids.has(b.id) || intersects(extent(b, map), box))
          .map((b) => b.id);
        break;
      }
      case "draw":
      case "laser":
        if (distance(g.points.at(-1)!, p) * this.cam.z >= 1) g.points.push(p);
        break;
      case "arrow":
      case "line": {
        const to: Pin =
          g.mode === "arrow"
            ? nearest(p, this.blocks, 17 / this.cam.z, g.from?.id)
            : p;
        this.hover = to.id;
        this.draft = block(g.mode, box.x, box.y, box.w, box.h, {
          from: g.from || g.start,
          to,
          color: this.color,
          stroke: this.width,
        });
        break;
      }
      case "group":
      case "ellipse":
      case "triangle":
      case "rect":
      case "diamond":
        this.draft = block(g.mode, box.x, box.y, box.w, box.h, {
          color: this.color,
          stroke: this.width,
          text: g.mode === "group" ? "Группа" : "",
        });
    }
    this.redraw();
  };
  up = (e: PointerEvent) => {
    if (!this.gesture) return;
    this.movePointer(e);
    const g = this.gesture!;
    const mode = g.mode as Tool;
    const p = g.start;
    const draft = this.draft;
    this.gesture = undefined;
    this.marquee = undefined;
    this.draft = undefined;
    this.hover = undefined;
    if (
      g.mode === "pan" ||
      g.mode === "move" ||
      g.mode === "resize" ||
      g.mode === "select"
    ) {
      if (g.moved && (g.mode === "move" || g.mode === "resize"))
        this.history(g.base);
      if (g.moved && g.mode !== "select") this.persist();
      else this.redraw();
      return;
    }
    if (mode === "draw" || mode === "laser") {
      const box = bounds(g.points);
      if (mode === "laser") {
        const id = uid();
        this.trails.push({
          id,
          path: linePath(g.points),
          stroke: 4 / this.cam.z,
        });
        setTimeout(() => {
          this.trails = this.trails.filter((t) => t.id !== id);
          this.redraw();
        }, 1650);
      } else
        this.commit([
          ...this.blocks,
          block("draw", box.x, box.y, box.w, box.h, {
            path: linePath(g.points, box),
            color: this.color,
            stroke: this.width,
          }),
        ]);
    } else if (draft) this.insert([draft]);
    else if (mode === "text")
      this.insert([block("text", p.x, p.y - 17, 260, 54, { size: 31 })], true);
    else if (mode === "sticky")
      this.insert(
        [
          block("sticky", p.x - 100, p.y - 94, 200, 188, {
            size: 21,
            color: this.paper,
          }),
        ],
        true,
      );
    else if (mode === "comment")
      this.insert(
        [block("comment", p.x, p.y - 12, 252, 116, { size: 16 })],
        true,
      );
    else if (mode === "emoji")
      this.insert([
        block("emoji", p.x - 37, p.y - 37, 74, 74, { text: this.emoji }),
      ]);
    else if (["rect", "group", "ellipse", "triangle", "diamond"].includes(mode))
      this.insert([
        block(mode as Kind, p.x - 112, p.y - 74, 224, 148, {
          color: this.color,
          stroke: this.width,
          text: mode === "group" ? "Группа" : "",
        }),
      ]);
    this.redraw();
  };
  key = (e: KeyboardEvent) => {
    if (
      (document.fullscreenElement &&
        document.fullscreenElement !== document.documentElement) ||
      e.target instanceof HTMLSelectElement
    )
      return;
    if (e.key === "Escape") {
      if (isInput(e.target) && this.editing) {
        (e.target as HTMLElement).blur();
        return;
      }
      if (this.gesture) {
        this.board.blocks = this.gesture.base;
        this.board.cam = this.gesture.cam;
      }
      this.reset();
      this.redraw();
      return;
    }
    if (this.dialog || isInput(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (this.gesture) return;
    if (mod) {
      switch (e.code) {
        case "KeyZ":
          this.undo(e.shiftKey);
          break;
        case "KeyY":
          this.undo(true);
          break;
        case "KeyA":
          this.selection = this.blocks.map((b) => b.id);
          this.redraw();
          break;
        case "KeyD":
          if (this.selection.length) {
            this.copy();
            this.paste();
          }
          break;
        case "Digit0":
          this.fit();
          break;
        default:
          return;
      }
      e.preventDefault();
      return;
    }
    if (e.repeat) return;
    const tools: Record<string, Tool> = {
      KeyV: "cursor",
      KeyB: "draw",
      KeyP: "laser",
      KeyT: "text",
      KeyN: "sticky",
      KeyC: "comment",
      KeyA: "arrow",
      KeyR: "rect",
      KeyG: "group",
      KeyL: "line",
    };
    if (e.code === "Space") {
      this.space = true;
      e.preventDefault();
      this.redraw();
    } else if (tools[e.code]) this.choose(tools[e.code]);
    else if (e.code === "Delete" || e.code === "Backspace") {
      if (this.selection.length) this.remove();
    } else if (
      e.key === "Enter" &&
      this.focus &&
      editable.includes(this.focus.kind)
    ) {
      this.editing = this.focus.id;
      this.redraw();
    } else if (e.key === "?") this.open("help");
  };
  onCopy = (e: ClipboardEvent) => {
    if (isInput(e.target) || !this.selection.length) return;
    this.copy();
    e.clipboardData?.setData("text/plain", "jmiro:" + this.clipboard[0].id);
    e.preventDefault();
  };
  onPaste = (e: ClipboardEvent) => {
    if (isInput(e.target) || this.dialog || !e.clipboardData) return;
    const data = e.clipboardData;
    const text = data.getData("text/plain");
    const p = this.cam;
    if (data.files.length) this.addFiles([...data.files], p);
    else if (this.clipboard.length && text === "jmiro:" + this.clipboard[0].id)
      this.paste();
    else if (/^https?:\/\/\S+$/i.test(text)) this.addLink(text, p);
    else if (text)
      this.insert([
        block("text", p.x - 150, p.y - 30, 300, 120, { size: 24, text }),
      ]);
  };
}
function resolvePoint(p: Pin, map: Map<string, Block>) {
  const b = p.id && map.get(p.id);
  const { x, y } = b ? pins(b)[p.index || 0] : p;
  return { x, y };
}
