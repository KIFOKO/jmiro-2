import { type Room } from "./room";
import { maxFile } from "./network";
import { t } from "./i18n";
import { arrange, scaleSelection, selectionBox } from "./selection";
import { eraser } from "./Ink";
import { alignMove, alignResize, candidates, type Guide } from "./guides";
import { PanTracker } from "./pan";
import { desktop, type DroppedFile } from "./platform";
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
  gridStep,
  intersects,
  move,
  nearest,
  pins,
  anchorAt,
  attachComments,
  edgeAt,
  gridBlock,
  gridPoint,
  rotateMember,
  contains,
  connector,
  direction,
  resolve,
  rotate,
  snap,
  uid,
  zoomAt,
  type Block,
  type Board,
  type Category,
  type Box,
  type Kind,
  type Pin,
  type Point,
} from "./geometry";
import { importFile, linkBlock } from "./files";
import { save, type Workspace } from "./storage";

export type Tool = "cursor" | "laser" | "eraser" | Kind;
export const inks = [
  "var(--ink)",
  "var(--accent)",
  "#14b887",
  "#ba93ff",
  "#f04461",
  "#ff8839",
  "#efca27",
  "#cf5bd9",
];
export const papers = [
  "#ffe588",
  "#fff2aa",
  "#ffcb55",
  "#ffb18e",
  "#ff9955",
  "#ff827d",
  "#ffbdbb",
  "#ffa9cc",
  "#f28bc8",
  "#ecb6fa",
  "#c7b1ff",
  "#b698ed",
  "#d9d3ff",
  "#adc3ff",
  "#9ccaff",
  "#a7e4ff",
  "#7edfe7",
  "#63c8d6",
  "#7ae1ce",
  "#91e9c2",
  "#6ddb96",
  "#beef86",
  "#e4f6ae",
  "#e5e489",
  "#ffffff",
  "#f4f3ed",
  "#d7d6d1",
  "#a9a8a4",
  "#757475",
  "#262529",
];
export const basicShapes = ["rect", "triangle", "diamond", "ellipse"];
export const editable = [
  "sticky",
  "task",
  "text",
  "group",
  "arrow",
  "line",
  ...basicShapes,
];
type Gesture = {
  id: string;
  start: Point;
  screen: Point;
  base: Block[];
  mode: string;
  ids: Set<string>;
  target?: Block;
  from?: Pin;
  points: Point[];
  cam: Board["cam"];
  erased?: Block[];
  moved?: boolean;
  corner?: number;
  right?: boolean;
  pan?: PanTracker;
  nearby?: Box[];
  guides?: Guide[];
  inside?: Set<string>;
  movingGroup?: boolean;
  multiple?: boolean;
  clearOnClick?: boolean;
  toggle?: string;
  extend?: string[];
  handle?: string;
  pin?: boolean;
  lastPointer?: PointerEvent;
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
  uiVersion = 0;
  listeners = new Set<() => void>();
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  redraw = () => this.update(false);
  private update(panning: boolean) {
    // The properties panel follows selected blocks. Otherwise only the canvas moves.
    if (!panning || (this.selection.length && !this.gesture)) this.uiVersion++;
    this.version++;
    for (const fn of this.listeners) fn();
  }
  room?: Room;
  sliding?: { id: string; base: Block[] };
  get locked() {
    return !!this.room?.locked;
  }
  blockLocked(id: string) {
    return !!this.room?.remoteLocks.has(id);
  }
  edit(id: string) {
    if (this.locked || this.blockLocked(id)) return;
    this.editing = id;
    this.redraw();
  }
  respectLocks() {
    if (!this.room?.remoteLocks.size) return;
    const g = this.gesture;
    if (
      g &&
      ["move", "rotate", "resize", "handle"].includes(g.mode) &&
      ((g.target && this.blockLocked(g.target.id)) ||
        [...g.ids].some((id) => this.blockLocked(id)))
    ) {
      this.board.blocks = g.base;
      this.gesture = undefined;
      this.draft = undefined;
      this.hover = undefined;
    }
    if (this.sliding && this.blockLocked(this.sliding.id)) {
      this.board.blocks = this.sliding.base;
      this.sliding = undefined;
    }
    if (this.editing && this.blockLocked(this.editing)) {
      if (this.typingBase) this.board.blocks = this.typingBase;
      this.editing = "";
      this.cancelTyping();
    }
    if (this.comment && this.blockLocked(this.comment)) {
      this.comment = "";
      this.cancelTyping();
    }
    this.selection = this.selection.filter((id) => !this.blockLocked(id));
  }
  get board() {
    return (
      this.room?.board ??
      this.data.boards.find((b) => b.id === this.data.active)!
    );
  }
  get blocks() {
    return this.board.blocks;
  }
  get cam() {
    return this.board.cam;
  }
  private indexed?: Block[];
  private index = new Map<string, Block>();
  get map() {
    // All block edits replace the array. Camera updates can reuse this index.
    if (this.indexed !== this.blocks) {
      this.indexed = this.blocks;
      this.index = new Map(this.blocks.map((b) => [b.id, b]));
    }
    return this.index;
  }
  get focus() {
    return this.selection.length === 1
      ? this.map.get(this.selection[0])
      : undefined;
  }
  get userName() {
    return this.room?.api.login?.name || this.data.profile || t("Я");
  }
  newTask(): Partial<Block> {
    return {
      kind: "task",
      color: undefined,
      textColor: undefined,
      author: this.userName,
      showAuthor: true,
      createdAt: new Date().toISOString(),
      status: "todo",
      closedBy: undefined,
      result: undefined,
      resultVersion: undefined,
      assignee: undefined,
    };
  }
  tool: Tool = "cursor";
  menu = "";
  dialog = "";
  dialogBoardId = "";
  get dialogBoard() {
    return (
      this.data.boards.find((b) => b.id === this.dialogBoardId) || this.board
    );
  }
  insideGroup(b: Block) {
    const z = this.cam.z;
    return (
      z > 1.15 ||
      (z >= 0.6 && (b.w * z > innerWidth * 0.52 || b.h * z > innerHeight * 0.6))
    );
  }
  resizeHover?: number;
  selection: string[] = [];
  taskEditing = "";
  editing = "";
  gesture?: Gesture;
  draft?: Block;
  hover?: string;
  marquee?: Box;
  trails: { id: string; path: string; stroke: number }[] = [];
  color = inks[1];
  arrowColor = inks[0];
  paper = papers[0];
  emoji = "🔥";
  sticker = "";
  fullDocument?: Element;
  contextAt = { x: 0, y: 0 };
  comment = "";
  newComment?: Block;
  playingAudio = new Set<string>();
  fileKeys = new Map<string, (event: KeyboardEvent) => boolean>();
  finishComment(b: Block, value: string) {
    this.cancelTyping();
    const text = value.trimEnd();
    this.comment = "";
    if (this.newComment === b) {
      this.newComment = undefined;
      // A discarded draft must never reappear in history or on reload.
      if (text) this.commit([...this.blocks, { ...b, text }]);
      else this.persist();
    } else if (!text)
      this.commit(this.blocks.filter((item) => item.id !== b.id));
    else if (text !== b.text) this.patch(b.id, { text });
    else this.redraw();
  }
  private momentum = 0;
  private dragFrame = 0;
  pinching = false;
  cameraFrame() {
    if (!this.dragFrame)
      this.dragFrame = requestAnimationFrame(() => {
        this.dragFrame = 0;
        this.update(true);
      });
  }
  get moving() {
    return (
      this.pinching ||
      !!this.momentum ||
      !!this.zoomTimer ||
      (this.gesture?.mode === "pan" && !!this.gesture.moved)
    );
  }
  get viewport() {
    return {
      ...this.world(0, 0),
      w: innerWidth / this.cam.z,
      h: innerHeight / this.cam.z,
    };
  }
  private cancelDragFrame() {
    if (this.dragFrame) cancelAnimationFrame(this.dragFrame);
    this.dragFrame = 0;
  }
  stopPan() {
    this.cancelDragFrame();
    if (!this.momentum) return;
    cancelAnimationFrame(this.momentum);
    this.momentum = 0;
    this.persist();
  }
  private glide(offset: Point & { duration: number }) {
    const from = this.cam;
    const distance = Math.hypot(offset.x, offset.y);
    const start = performance.now();
    const frame = (now: number) => {
      const t = clamp((now - start) / offset.duration, 0, 1);
      const remaining = (1 - t) ** 5;
      const done = remaining * distance < 0.25;
      const travel = (done ? 1 : 1 - remaining) / from.z;
      this.board.cam = {
        x: from.x - offset.x * travel,
        y: from.y - offset.y * travel,
        z: from.z,
      };
      if (done) this.stopPan();
      else {
        this.momentum = requestAnimationFrame(frame);
        this.update(true);
      }
    };
    this.momentum = requestAnimationFrame(frame);
  }
  width = 4;
  eraserWidth = 32;
  space = false;
  message = "";
  saving = t("Сохранено");
  pending = 0;
  toastTimer = 0;
  typingTimer = 0;
  typing?: { id: string; text: string };
  private typingBase?: Block[];
  zoomTimer = 0;
  cancelTyping() {
    clearTimeout(this.typingTimer);
    this.typing = undefined;
    this.typingBase = undefined;
  }
  saveTyping(id: string, text: string) {
    if (this.room) {
      this.typing = { id, text };
      return;
    }
    this.cancelTyping();
    this.typingTimer = window.setTimeout(() => {
      if (this.editing !== id && this.comment !== id) return;
      const board = this.board;
      const boards = this.data.boards.map((b) =>
        b === board
          ? {
              ...b,
              blocks:
                this.newComment?.id === id
                  ? text.trim()
                    ? [...b.blocks, { ...this.newComment, text }]
                    : b.blocks
                  : b.blocks
                      .map((item) =>
                        item.id === id ? { ...item, text } : item,
                      )
                      .filter(
                        (item) => item.kind !== "comment" || item.text?.trim(),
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
    this.room?.changed();
    const version = ++this.pending;
    this.saving = t("Сохранение…");
    this.redraw();
    save("workspace", snapshot)
      .then(() => {
        if (version === this.pending) {
          this.saving = t("Сохранено");
          this.redraw();
        }
      })
      .catch(() => {
        this.saving = t("Ошибка сохранения");
        this.notify(t("Не удалось записать доску на диск"));
      });
  }
  // Shared geometry and camera changes never alter the local workspace.
  persistBlocks() {
    if (!this.room) return this.persist();
    this.room.changed();
    this.redraw();
  }
  history(base: Block[]) {
    this.undoStack.push(base);
    if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack = [];
  }
  commit(next: Block[], remember = true) {
    if (this.locked || this.changesLocked(next)) return;
    if (remember) this.history(this.blocks);
    this.board.blocks = next;
    this.persistBlocks();
  }
  patch(id: string, change: Partial<Block>, remember = true) {
    if (this.blockLocked(id) || !this.map.has(id)) return;
    if (this.room && this.editing === id) this.typingBase ??= this.blocks;
    this.commit(
      attachComments(
        this.blocks.map((b) => (b.id === id ? { ...b, ...change } : b)),
      ),
      remember,
    );
  }
  undo(redo = false) {
    const stack = redo ? this.redoStack : this.undoStack;
    const next = stack.at(-1);
    if (!next || this.changesLocked(next)) return;
    stack.pop();
    (redo ? this.undoStack : this.redoStack).push(this.blocks);
    this.reset();
    this.commit(next, false);
  }
  reset() {
    this.stopPan();
    this.cancelTyping();
    this.taskEditing = "";
    this.comment = "";
    this.newComment = undefined;
    this.menu = "";
    this.dialog = "";
    this.editing = "";
    this.selection = [];
    this.tool = "cursor";
    this.resizeHover = undefined;
    this.hover = undefined;
    this.gesture = undefined;
    this.draft = undefined;
    this.marquee = undefined;
  }
  private changesLocked(next: Block[]) {
    const ids = this.room?.remoteLocks;
    if (!ids?.size) return false;
    const incoming = new Map(
      next.filter((b) => ids.has(b.id)).map((b) => [b.id, b]),
    );
    return [...ids].some((id) => {
      const before = this.map.get(id),
        after = incoming.get(id);
      return (
        before !== after && JSON.stringify(before) !== JSON.stringify(after)
      );
    });
  }
  switchBoard(id: string) {
    if (this.room?.dirty) {
      void this.room
        .flush()
        .then(() => this.switchBoard(id))
        .catch(() => this.notify(t("Есть неподтверждённые правки")));
      return;
    }
    this.room?.stop();
    this.room = undefined;
    this.reset();
    this.undoStack = [];
    this.redoStack = [];
    this.trails = [];
    this.data.active = id;
    this.persist();
  }
  dialogTeamId?: string;
  get dialogTeam() {
    return this.data.teams?.find((t) => t.id === this.dialogTeamId);
  }
  saveTeam(name: string, icon: string) {
    const team = this.dialogTeam;
    if (team) Object.assign(team, { name, icon });
    else (this.data.teams ??= []).push({ id: uid(), name, icon });
    this.dialog = "";
    this.menu = "boards";
    this.persist();
  }
  removeTeam() {
    const team = this.dialogTeam;
    if (!team) return;
    this.data.teams = this.data.teams?.filter((t) => t !== team);
    for (const b of this.data.boards)
      if (b.teamId === team.id) {
        b.teamId = undefined;
        b.category = "local";
      }
    this.dialog = "";
    this.menu = "boards";
    this.persist();
  }
  saveBoard(name: string, icon: string, section: string, shared: boolean) {
    const category: Category = section === "local" ? "local" : "team";
    const teamId = this.data.teams?.find((t) => t.id === section)?.id;
    if (this.dialog === "rename") {
      Object.assign(this.dialogBoard, { name, icon, category, teamId, shared });
      this.dialog = "";
      this.persist();
    } else {
      const id = uid();
      this.data.boards.push({
        name,
        icon,
        category,
        teamId,
        shared,
        id,
        blocks: [],
        cam: blankCam(),
      });
      this.switchBoard(id);
    }
  }
  deleteBoard() {
    if (this.data.boards.length === 1) return;
    const target = this.dialogBoard;
    this.data.boards = this.data.boards.filter((b) => b !== target);
    if (this.room && target.id === this.data.active)
      this.data.active = this.data.boards[0].id;
    if (target.id === this.data.active)
      this.switchBoard(this.data.boards[0].id);
    else {
      this.dialog = "";
      this.persist();
    }
  }
  open(dialog: string, boardId = this.data.active, teamId?: string) {
    this.dialogTeamId = teamId;
    this.dialogBoardId = boardId;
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
  arrangeSelection() {
    const next = arrange(this.board, this.selection, this.map);
    if (next) this.commit(next);
  }
  layer(action: "front" | "up" | "down" | "back") {
    const selected = new Set(this.selection);
    const forward = action === "front" || action === "up";
    const next = [...this.blocks];
    if (!forward) next.reverse();
    if (action === "front" || action === "back") {
      next.sort(
        (a, b) => Number(selected.has(a.id)) - Number(selected.has(b.id)),
      );
    } else {
      for (let i = next.length - 2; i >= 0; i--)
        if (selected.has(next[i].id) && !selected.has(next[i + 1].id))
          [next[i], next[i + 1]] = [next[i + 1], next[i]];
    }
    if (!forward) next.reverse();
    if (next.some((b, i) => b !== this.blocks[i])) this.commit(next);
  }
  insert(items: Block[], edit = false) {
    if (this.locked) return;
    if (
      (this.board.snapMove || this.board.snapSize) &&
      (!items.some((b) => b.kind === "group") || items.length === 1)
    )
      items = attachComments(items.map((b) => gridBlock(this.board, b)));
    this.reset();
    this.selection = items.filter((b) => !b.anchor).map((b) => b.id);
    if (edit) this.editing = items[0].id;
    const next = [
      ...items.filter((b) => b.kind === "group"),
      ...this.blocks,
      ...items.filter((b) => b.kind !== "group"),
    ];
    this.commit(next);
  }
  // Finishing an import selects its blocks and resets the current gesture.
  // Wait for the camera to settle before inserting or opening the next file.
  private waitForCamera() {
    if (!this.moving) return;
    return new Promise<void>((resolve) => {
      const unsubscribe = this.subscribe(() => {
        if (this.moving) return;
        unsubscribe();
        resolve();
      });
    });
  }
  async addFiles(files: (File | DroppedFile)[], point: Point) {
    if (this.locked) return;
    const board = this.board;
    if (!this.moving) this.reset();
    this.notify(t("Загрузка…"));
    const items: Block[] = [];
    const errors: string[] = [];
    for (const entry of files) {
      await this.waitForCamera();
      const offset = items.length * 32;
      try {
        const file =
          entry instanceof File ? entry : await desktop!.dropped(entry);
        if (this.room?.board === board && file.size > maxFile)
          throw Error(t("Файл больше 25 МБ"));
        items.push(
          await importFile(file, add(point, { x: offset, y: offset })),
        );
      } catch (e) {
        errors.push(
          e instanceof Error
            ? e.message
            : t("Не удалось открыть «") + entry.name + "»",
        );
      }
    }
    await this.waitForCamera();
    this.finishImport(board, items, errors.join(" · "));
  }
  async addLink(url: string, p: Point) {
    const board = this.board;
    this.open("");
    this.notify(t("Загрузка ссылки…"));
    try {
      const item = await linkBlock(url.trim(), p);
      await this.waitForCamera();
      this.finishImport(
        board,
        [item],
        item.description === item.url &&
          item.text === new URL(item.url!).hostname
          ? t("Метаданные недоступны. Ссылка сохранена.")
          : "",
      );
    } catch {
      this.notify(t("Проверьте адрес ссылки"));
    }
  }
  finishImport(board: Board, items: Block[], message: string) {
    if (!this.data.boards.includes(board) && this.room?.board !== board) return;
    this.message = "";
    if (items.length) {
      if (this.board === board) this.insert(items);
      else {
        board.blocks = [...board.blocks, ...items];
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
          !ids.has(b.anchor?.id || "") &&
          !ids.has(b.from?.id || "") &&
          !ids.has(b.to?.id || ""),
      ),
    );
  }
  copy() {
    const ids = groupIds(this.blocks, this.selection);
    for (const b of this.blocks)
      if (b.anchor?.id && ids.has(b.anchor.id)) ids.add(b.id);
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
  paste(at?: Point) {
    if (!this.clipboard.length || this.locked) return;
    if (
      !this.room &&
      this.clipboard.some((b) =>
        [b.src, b.thumb].some((s) => s?.startsWith("remote:")),
      )
    )
      return this.notify(t("Сначала сохраните локальную копию"));
    const offset = at
      ? delta(at, center(bounds(this.clipboard.flatMap((b) => pins(b)))))
      : { x: 28, y: 28 };
    if (this.board.snapMove) {
      const first =
        this.clipboard.find((b) => !b.anchor && !b.from) || this.clipboard[0];
      Object.assign(offset, delta(gridPoint(add(first, offset)), first));
    }
    const names = new Map(this.clipboard.map((b) => [b.id, uid()]));
    const items = this.clipboard.map((b) => {
      const next = move(b, offset);
      if (b.anchor)
        next.anchor =
          b.anchor.id && names.has(b.anchor.id)
            ? { ...b.anchor, id: names.get(b.anchor.id) }
            : { x: next.x, y: next.y };
      next.id = names.get(b.id)!;
      delete next.reactions;
      if (b.kind === "sticky") next.author = this.userName;
      if (b.kind === "task") Object.assign(next, this.newTask());
      for (const key of ["from", "to"] as const) {
        const p = next[key];
        if (p?.id) next[key] = { ...p, id: names.get(p.id) };
      }
      return next;
    });
    this.insert(items);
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
    this.stopPan();
    this.board.cam = zoomAt(this.cam, p, z);
    clearTimeout(this.zoomTimer);
    this.zoomTimer = window.setTimeout(() => {
      this.zoomTimer = 0;
      if (!this.editing) this.persistBlocks();
      else this.redraw();
    }, 160);
    this.redraw();
  }
  fit() {
    this.stopPan();
    this.menu = "";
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
    if (this.fullDocument) return;
    this.stopPan();
    const target = e.target;
    if (
      e.button === 0 &&
      !this.space &&
      target.closest("[data-interact],input,textarea,select")
    ) {
      const id = target.closest<HTMLElement>(".object[data-id]")?.dataset.id;
      if (id && this.tool === "cursor" && this.focus?.id !== id) {
        this.selection = [id];
        this.menu = "";
        this.redraw();
      }
      return;
    }
    e.preventDefault();
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    const dismiss =
      ["context", "blockMenu", "info"].includes(this.menu) &&
      e.button === 0 &&
      !this.space;
    this.menu = "";
    this.taskEditing = "";
    this.comment = "";
    this.newComment = undefined;
    this.editing = "";
    if (dismiss) {
      this.redraw();
      return;
    }
    const p = this.world(e.clientX, e.clientY);
    const hit = target.closest<HTMLElement>("[data-id]")?.dataset.id;
    let item = hit ? this.map.get(hit) : undefined;
    const direct = target.closest(
      ".groupTitle,[data-rotate],[data-resize],[data-pin],[data-handle]",
    );
    if (
      item &&
      e.pointerType !== "touch" &&
      !direct &&
      this.tool === "cursor" &&
      this.cam.z < 0.6 &&
      e.button === 0
    ) {
      const c = center(extent(item, this.map));
      item =
        this.blocks.find(
          (b) => b.kind === "group" && contains(b, c) && contains(b, p),
        ) || item;
    }
    const g: Gesture = {
      id: uid(),
      base: this.blocks,
      mode: this.tool,
      ids: new Set(),
      start: p,
      screen: { x: e.clientX, y: e.clientY },
      cam: this.cam,
      points: [p],
      target: item,
      right: e.button === 2,
    };
    this.gesture = g;
    const handle = target.closest<SVGElement>("[data-handle]")?.dataset.handle;
    const index = target.closest<HTMLElement>("[data-pin]")?.dataset.pin;
    const edge =
      item &&
      e.pointerType !== "touch" &&
      !item.from &&
      this.tool === "cursor" &&
      !target.closest(".groupTitle") &&
      !this.selection.includes(item.id)
        ? edgeAt(item, p, this.cam.z)
        : undefined;
    if (
      this.locked ||
      this.space ||
      e.button !== 0 ||
      (e.pointerType === "touch" &&
        this.tool === "cursor" &&
        !target.closest(
          "[data-resize],[data-rotate],[data-move],[data-handle],[data-pin]",
        ))
    ) {
      g.mode = "pan";
      if (this.locked || (item && this.blockLocked(item.id))) g.right = false;
      if (g.right) {
        g.pan = new PanTracker();
        g.pan.record(e);
      }
    } else if (target.closest("[data-multiple]") && this.selection.length > 1) {
      const box = selectionBox(this.selection, this.map)!;
      g.multiple = true;
      g.mode = "resize";
      g.corner = Number(
        target.closest<HTMLElement>("[data-resize]")!.dataset.resize,
      );
      g.target = { ...box, kind: "group", id: "" };
    } else if (edge != null && item) {
      this.selection = [item.id];
      g.mode = "resize";
      g.corner = edge;
    } else if (handle && item) {
      g.mode = "handle";
      g.handle = handle;
    } else if (target.closest("[data-rotate]") && item) {
      g.mode = "rotate";
      g.corner = Number(
        target.closest<HTMLElement>("[data-rotate]")!.dataset.rotate,
      );
    } else if (target.closest("[data-resize]") && item) {
      g.mode = "resize";
      g.corner = Number(
        target.closest<HTMLElement>("[data-resize]")!.dataset.resize,
      );
    } else if (index !== undefined && item) {
      g.mode = "arrow";
      g.pin = true;
      g.from = { ...pins(item)[+index], id: item.id };
    } else if (this.tool === "cursor") {
      // Dragging a gap inside a multi-selection moves the same blocks as
      // dragging a member. A plain click still clears the selection.
      if (!item && this.selection.length > 1 && !e.shiftKey && !e.ctrlKey) {
        const area = selectionBox(this.selection, this.map);
        if (area && contains(area, p)) {
          item = this.map.get(this.selection[0]);
          g.target = item;
          g.clearOnClick = true;
        }
      }
      if (
        item?.kind === "group" &&
        !direct &&
        this.insideGroup(item) &&
        !(this.selection.length > 1 && this.selection.includes(item.id))
      ) {
        g.mode = "select";
        g.inside = groupIds(this.blocks, [item.id]);
        g.inside.delete(item.id);
        if (!e.shiftKey) this.selection = [];
        g.ids = new Set(this.selection);
      } else if (item) {
        if (e.shiftKey || e.ctrlKey) {
          if (this.selection.includes(item.id)) g.toggle = item.id;
          else {
            // Reserve additive selection for a click. A Shift drag starts
            // from the pressed block, even if another block was selected.
            g.extend = [...this.selection, item.id];
            this.selection = [item.id];
          }
        } else if (!this.selection.includes(item.id))
          this.selection = [item.id];
        g.mode = "move";
        g.ids = groupIds(this.blocks, this.selection);
        g.movingGroup = this.selection.some(
          (id) => this.map.get(id)?.kind === "group",
        );
        g.nearby = candidates(this.board, g.ids, this.viewport);
      } else {
        if (!e.shiftKey) this.selection = [];
        g.mode = "select";
        g.ids = new Set(this.selection);
      }
    } else {
      this.selection = [];
      if (this.tool === "eraser")
        g.erased = eraser(
          g.points,
          this.eraserWidth / this.cam.z,
          false,
        ).blocks(g.base, this.room?.remoteLocks);
      if (this.tool === "arrow")
        g.from = nearest(p, this.blocks, 34 / this.cam.z);
    }
    if (g.mode === "rotate" || g.mode === "resize") {
      g.ids = groupIds(this.blocks, g.multiple ? this.selection : [item!.id]);
      if (g.mode === "resize")
        g.nearby = candidates(this.board, g.ids, this.viewport);
    }
    this.respectLocks();
    this.redraw();
  }
  movePointer = (e: PointerEvent, shifted = e.shiftKey) => {
    const p = this.world(e.clientX, e.clientY);
    const g = this.gesture;
    if (!g) {
      if (this.board.distances && this.focus) {
        const index =
          e.target instanceof Element
            ? e.target.closest<HTMLElement>("[data-resize]")?.dataset.resize
            : undefined;
        const hover = index === undefined ? undefined : Number(index);
        if (hover !== this.resizeHover) {
          this.resizeHover = hover;
          this.redraw();
        }
      }
      if (this.tool === "arrow") {
        const id = nearest(p, this.blocks, 34 / this.cam.z).id;
        if (id !== this.hover) {
          this.hover = id;
          this.redraw();
        }
      }
      return;
    }
    const shift = delta({ x: e.clientX, y: e.clientY }, g.screen);
    if (g.mode === "eraser") {
      if (distance(g.points.at(-1)!, p) * this.cam.z < 0.5) return;
      g.points.push(p);
      g.erased = eraser(g.points, this.eraserWidth / this.cam.z, false).blocks(
        g.base,
        this.room?.remoteLocks,
      );
      this.redraw();
      return;
    }
    if (
      !g.moved &&
      Math.hypot(shift.x, shift.y) < (e.pointerType === "touch" ? 8 : 3)
    )
      return;
    g.moved = true;
    g.lastPointer = e;
    if (
      e.pointerType === "touch" &&
      ["task", "sticky", "text", "comment", "emoji"].includes(g.mode)
    ) {
      g.mode = "pan";
    }
    if (g.mode === "pan") {
      g.pan?.record(e);
      this.board.cam = {
        x: g.cam.x - shift.x / g.cam.z,
        y: g.cam.y - shift.y / g.cam.z,
        z: g.cam.z,
      };
      this.cameraFrame();
      return;
    }
    const diff = delta(p, g.start);
    const box = bounds([p, g.start]);
    if (
      this.board.snapSize &&
      ["rect", "triangle", "diamond", "ellipse", "group"].includes(g.mode)
    ) {
      box.w = Math.max(gridStep, snap(box.w));
      box.h = Math.max(gridStep, snap(box.h));
      if (p.x < g.start.x) box.x = g.start.x - box.w;
      if (p.y < g.start.y) box.y = g.start.y - box.h;
    }
    switch (g.mode) {
      case "move": {
        const b = g.target!;
        const view = this.viewport;
        const { shift, guides } = alignMove(
          this.board,
          b,
          diff,
          g.nearby!,
          shifted,
          view,
        );
        g.guides = guides;
        this.board.blocks = attachComments(
          g.base.map((item) => {
            if (!g.ids.has(item.id) || item.anchor?.id) return item;
            // Keep a frame rigid. Independently selected blocks can start off-grid.
            const offset =
              this.board.snapMove && !g.movingGroup && item !== b
                ? alignMove(this.board, item, diff, [], shifted, view).shift
                : shift;
            return move(item, offset);
          }),
        );
        break;
      }
      case "handle": {
        const b = g.target!,
          handle = g.handle!;
        const route = connector(b, this.map);
        let change: Partial<Block>;
        if (handle === "from" || handle === "to") {
          const opposite = handle === "from" ? b.to : b.from;
          const pin: Pin =
            b.kind === "arrow"
              ? nearest(p, this.blocks, 34 / this.cam.z, opposite?.id)
              : p;
          change = {
            [handle]: this.board.snapSize && !pin.id ? gridPoint(pin) : pin,
          };
          this.hover = pin.id;
        } else if (b.route === "elbow") {
          const offset = diff[route.axis];
          const origin = route.handles[0][route.axis];
          change = {
            elbow:
              (b.elbow || 0) +
              (this.board.snapSize ? snap(origin + offset) - origin : offset),
          };
        } else {
          const bends = [...(b.bends || [])];
          const i = +handle;
          bends.splice(
            Math.floor(i / 2),
            i % 2,
            delta(
              this.board.snapSize
                ? gridPoint(add(route.handles[i], diff))
                : add(route.handles[i], diff),
              route.mid,
            ),
          );
          change = { bends };
        }
        this.board.blocks = g.base.map((item) =>
          item === b ? { ...b, ...change } : item,
        );
        break;
      }
      case "rotate":
      case "resize": {
        const b = g.target!;
        const c = center(b);
        const angle = (q: Point) =>
          (Math.atan2(q.y - c.y, q.x - c.x) * 180) / Math.PI;
        const degrees = (b.angle || 0) + angle(p) - angle(g.start);
        if (g.mode === "rotate") {
          const angle =
            ((shifted ? Math.round(degrees / 45) * 45 : degrees) + 360) % 360;
          const turn = angle - (b.angle || 0);
          this.board.blocks = attachComments(
            g.base.map((i) =>
              i === b
                ? { ...b, angle }
                : g.ids.has(i.id)
                  ? rotateMember(i, c, turn)
                  : i,
            ),
          );
        } else {
          const proportional =
            !!g.multiple ||
            shifted ||
            [
              "image",
              "video",
              "gif",
              "emoji",
              "draw",
              "pdf",
              "slides",
            ].includes(b.kind);
          const { next, guides } = alignResize(
            this.board,
            b,
            g.corner!,
            diff,
            g.nearby!,
            proportional,
          );
          g.guides = guides;
          this.board.blocks = g.multiple
            ? scaleSelection(this.board, g.base, g.ids, b, next)
            : attachComments(g.base.map((i) => (i === b ? next : i)));
          // Rounding individual members or a fixed connector end can move the
          // final corner away from the tentative guide on the bounding box.
          if (g.multiple && guides.length) {
            const actual = selectionBox(this.selection, this.map)!;
            if (distance(pins(actual)[g.corner!], pins(next)[g.corner!]) > 1e-6)
              g.guides = [];
          }
        }
        break;
      }
      case "select": {
        this.marquee = box;
        const map = this.map;
        const ids: string[] = [];
        for (const b of this.blocks)
          if (
            !b.anchor &&
            (g.ids.has(b.id) ||
              ((!g.inside || g.inside.has(b.id)) &&
                intersects(extent(b, map), box)))
          )
            ids.push(b.id);
        this.selection = ids;
        // Only the marquee and the shared bounds change during the drag.
        // Commit selected states on release, without rebuilding every block per sample.
        if (e.type === "pointerup") this.cancelDragFrame();
        else if (!this.dragFrame)
          this.dragFrame = requestAnimationFrame(() => {
            this.dragFrame = 0;
            this.update(true);
          });
        return;
      }
      case "draw":
      case "laser":
        if (distance(g.points.at(-1)!, p) * this.cam.z >= 1) g.points.push(p);
        break;
      case "arrow":
      case "line": {
        const to: Pin =
          g.mode === "arrow"
            ? nearest(p, this.blocks, 34 / this.cam.z, g.from?.id)
            : p;
        this.hover = to.id;
        this.draft = block(g.mode, box.x, box.y, box.w, box.h, {
          from:
            this.board.snapMove && !g.from?.id
              ? gridPoint(g.start)
              : g.from || g.start,
          to: this.board.snapSize && !to.id ? gridPoint(to) : to,
          route: g.mode === "arrow" ? "curve" : "straight",
          color: g.mode === "arrow" ? this.arrowColor : this.color,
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
          fillColor: g.mode === "group" ? this.color : undefined,
          stroke: this.width,
          text: g.mode === "group" ? t("Группа") : "",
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
    this.resizeHover = undefined;
    this.hover = undefined;
    if (g.mode === "pan") {
      this.cancelDragFrame();
      const glide = g.pan?.release(e.timeStamp);
      if (!g.moved && (e.pointerType === "touch" || this.locked)) {
        const id = g.target?.id;
        this.selection = id && !this.blockLocked(id) ? [id] : [];
      } else if (!g.moved && g.right) {
        this.contextAt = g.screen;
        if (!g.target) this.menu = "context";
        else if (!g.target.anchor) {
          if (!this.selection.includes(g.target.id))
            this.selection = [g.target.id];
          this.tool = "cursor";
          this.menu = "blockMenu";
        }
      } else if (glide) this.glide(glide);
      else if (g.moved) return this.persistBlocks();
      this.redraw();
      return;
    }
    if (["move", "resize", "rotate", "select", "handle"].includes(g.mode)) {
      if (!g.moved && g.inside && g.target) {
        g.ids.add(g.target.id);
        this.selection = [...g.ids];
      }
      if (!g.moved && g.clearOnClick) this.selection = [];
      if (!g.moved && g.extend) this.selection = g.extend;
      if (!g.moved && g.toggle)
        this.selection = this.selection.filter((id) => id !== g.toggle);
      if (g.moved && g.mode !== "select") {
        if (
          g.handle === "to" &&
          this.focus?.kind === "arrow" &&
          this.focus.from?.id &&
          !this.focus.to?.id
        )
          this.menu = "connect";
        this.history(g.base);
        this.persist();
      } else this.redraw();
      return;
    }
    if (mode === "eraser") {
      const next = eraser(g.points, this.eraserWidth / this.cam.z, true).blocks(
        this.blocks,
        this.room?.remoteLocks,
      );
      if (
        next.length !== this.blocks.length ||
        next.some((b, i) => b !== this.blocks[i])
      )
        this.commit(next);
      else this.redraw();
      return;
    }
    if (mode === "draw" || mode === "laser") {
      const box = bounds(g.points);
      if (mode === "laser") {
        const id = g.id;
        this.trails.push({
          id,
          path: linePath(g.points),
          stroke: 4 / this.cam.z,
        });
        setTimeout(() => {
          this.trails = this.trails.filter((t) => t.id !== id);
          this.redraw();
        }, 1650);
      } else {
        // Pad the SVG viewport to the grid. Scaling a 1px-high path to a
        // whole cell would also multiply its stroke width by 24.
        const pad = this.width / 2;
        const origin = { x: box.x - pad, y: box.y - pad };
        if (this.board.snapMove) {
          origin.x = Math.floor(origin.x / gridStep) * gridStep;
          origin.y = Math.floor(origin.y / gridStep) * gridStep;
        }
        const size = (n: number) =>
          this.board.snapSize ? Math.ceil(n / gridStep) * gridStep : n;
        const stroke = block(
          "draw",
          origin.x,
          origin.y,
          size(box.x + box.w + pad - origin.x),
          size(box.y + box.h + pad - origin.y),
          {
            path: linePath(g.points, origin),
            color: this.color,
            stroke: this.width,
          },
        );
        this.commit([...this.blocks, stroke]);
      }
    } else if (g.pin && !draft) {
      this.quickConnect(g.target!, g.from!);
    } else if (draft) {
      this.insert([draft]);
      if (g.pin && !draft.to?.id) this.toggle("connect");
    } else if (mode === "text")
      this.insert([block("text", p.x, p.y - 17, 260, 54)], true);
    else if (mode === "sticky" || mode === "task")
      this.insert(
        [
          block(
            mode,
            p.x - 100,
            p.y - 94,
            200,
            188,
            mode === "task"
              ? this.newTask()
              : {
                  color: this.paper,
                  author: this.userName,
                },
          ),
        ],
        true,
      );
    else if (mode === "comment") {
      this.reset();
      this.newComment = block("comment", p.x, p.y, 1, 1, {
        author: this.room?.api.login?.name ?? this.data.profile,
        anchor: anchorAt(p, g.target),
      });
      this.comment = this.newComment.id;
    } else if (mode === "emoji")
      this.insert([
        this.sticker
          ? block("image", p.x - 60, p.y - 60, 120, 120, { src: this.sticker })
          : block("emoji", p.x - 37, p.y - 37, 74, 74, { text: this.emoji }),
      ]);
    else if (["rect", "group", "ellipse", "triangle", "diamond"].includes(mode))
      this.insert([
        block(mode as Kind, p.x - 112, p.y - 74, 224, 148, {
          color: this.color,
          fillColor: mode === "group" ? this.color : undefined,
          stroke: this.width,
          text: mode === "group" ? t("Группа") : "",
        }),
      ]);
    this.redraw();
  };
  connectedBlock(source: Block, kind: Kind, at: Point, side: number) {
    const same = kind === source.kind;
    const w = same
      ? source.w
      : kind === "sticky" || kind === "task"
        ? 200
        : kind === "text"
          ? 240
          : 160;
    const h = same
      ? source.h
      : kind === "sticky" || kind === "task"
        ? 188
        : kind === "text"
          ? 54
          : kind === "rect"
            ? 110
            : 160;
    const b = block(kind, at.x - w / 2, at.y - h / 2, w, h, {
      color: kind === "sticky" || kind === "task" ? this.paper : inks[0],
      stroke: 3,
      text: kind === "group" ? t("Группа") : undefined,
    });
    if (same)
      Object.assign(b, {
        ...source,
        id: b.id,
        x: b.x,
        y: b.y,
        text: editable.includes(kind) ? b.text : source.text,
      });
    delete b.reactions;
    if (kind === "sticky") b.author = this.userName;
    if (kind === "task") Object.assign(b, this.newTask(), { description: "" });
    const offset = delta(at, pins(b)[side]);
    return gridBlock(this.board, move(b, offset));
  }
  quickPair(source: Block, from: Pin) {
    const vector = direction(from, this.map, { x: 1, y: 0 });
    const length = 150 / this.cam.z;
    const at = add(from, { x: vector.x * length, y: vector.y * length });
    const side = (from.index! + 4) % 8;
    const next = this.connectedBlock(source, source.kind, at, side);
    const arrow = block("arrow", from.x, from.y, 1, 1, {
      ...bounds([from, at]),
      from,
      to: { ...at, index: side, id: next.id },
      color: this.arrowColor,
      route: "curve",
      stroke: this.width,
    });
    return { next, arrow };
  }
  quickConnect(source: Block, from: Pin) {
    const { next, arrow } = this.quickPair(source, from);
    this.insert([next, arrow]);
    this.selection = [next.id];
    if (editable.includes(next.kind)) this.editing = next.id;
    this.redraw();
  }
  finishConnection(kind?: Kind) {
    const arrow = this.focus;
    if (!arrow?.from?.id || !arrow.to) return;
    const source = this.map.get(arrow.from.id);
    if (!source) return;
    const at = resolve(arrow.to, this.map);
    const d = rotate(
      delta(at, resolve(arrow.from, this.map)),
      !kind || kind === source.kind ? -(source.angle || 0) : 0,
    );
    const side =
      Math.abs(d.x) >= Math.abs(d.y) ? (d.x >= 0 ? 7 : 3) : d.y >= 0 ? 1 : 5;
    const next = this.connectedBlock(source, kind || source.kind, at, side);
    const to = { ...at, index: side, id: next.id };
    this.reset();
    this.selection = [next.id];
    if (editable.includes(next.kind)) this.editing = next.id;
    const blocks = this.blocks.map((b) => (b === arrow ? { ...arrow, to } : b));
    this.commit(next.kind === "group" ? [next, ...blocks] : [...blocks, next]);
  }
  shiftChanged = (e: KeyboardEvent) => {
    const g = this.gesture;
    if (
      e.key === "Shift" &&
      g?.lastPointer &&
      ["move", "rotate", "resize"].includes(g.mode)
    )
      this.movePointer(g.lastPointer, e.shiftKey);
  };
  key = (e: KeyboardEvent) => {
    this.shiftChanged(e);
    if (
      (document.fullscreenElement &&
        document.fullscreenElement !== document.documentElement) ||
      e.target instanceof HTMLSelectElement
    )
      return;
    if (e.key === "Escape") {
      if (isInput(e.target) && (this.editing || this.comment)) {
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
    if (this.dialog || this.menu === "boards") return;
    if (this.menu === "search" && !isInput(e.target)) {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyF") {
        e.preventDefault();
        document
          .querySelector<HTMLInputElement>(".boardSearch input")
          ?.select();
      }
      return;
    }
    if (
      isInput(e.target) &&
      !(
        e.target instanceof HTMLInputElement &&
        e.target.type === "range" &&
        (e.ctrlKey || e.metaKey)
      )
    )
      return;
    const mod = e.ctrlKey || e.metaKey;
    if (this.locked && !(mod && ["KeyF", "Digit0"].includes(e.code))) return;
    if (this.gesture) return;
    if (mod) {
      switch (e.code) {
        case "KeyF":
          this.menu = "search";
          this.redraw();
          break;
        case "KeyZ":
          this.undo(e.shiftKey);
          break;
        case "KeyY":
          this.undo(true);
          break;
        case "KeyA":
          this.selection = this.blocks
            .filter((b) => !b.anchor)
            .map((b) => b.id);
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
    const b = this.focus;
    if (
      b &&
      !this.menu &&
      !e.altKey &&
      !e.shiftKey &&
      !this.editing &&
      !this.comment
    ) {
      if (this.fileKeys.get(b.id)?.(e)) {
        e.preventDefault();
        return;
      }
      if (b.kind === "image" && ["ArrowRight", "ArrowLeft"].includes(e.code)) {
        e.preventDefault();
        if (!e.repeat)
          this.patch(b.id, {
            angle:
              ((b.angle || 0) + (e.code === "ArrowRight" ? 90 : 270)) % 360,
          });
        return;
      }
    }
    if (e.repeat) return;
    if (this.menu === "connect" && e.key === "Enter") {
      e.preventDefault();
      this.finishConnection();
      return;
    }
    const tools: Record<string, Tool> = {
      KeyV: "cursor",
      KeyB: "draw",
      KeyE: "eraser",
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
      this.edit(this.focus.id);
    } else if (e.key === "?") this.open("help");
  };
  onCopy = (e: ClipboardEvent) => {
    if (
      this.fullDocument ||
      isInput(e.target) ||
      window.getSelection()?.toString() ||
      !this.selection.length
    )
      return;
    this.copy();
    e.clipboardData?.setData("text/plain", "jmiro:" + this.clipboard[0].id);
    e.preventDefault();
  };
  onPaste = (e: ClipboardEvent) => {
    if (this.locked) return;
    if (
      this.fullDocument ||
      isInput(e.target) ||
      this.dialog ||
      !e.clipboardData
    )
      return;
    e.preventDefault();
    const data = e.clipboardData;
    this.insertClipboard(data.getData("text/plain"), [...data.files]);
  };
  async pasteHere() {
    const board = this.board;
    const p = this.world(this.contextAt.x, this.contextAt.y);
    this.menu = "";
    this.redraw();
    try {
      let text = "";
      const files: File[] = [];
      if (desktop) {
        const data = await desktop.clipboard();
        text = data.text;
        if (data.image)
          files.push(
            new File([data.image], "clipboard.png", { type: "image/png" }),
          );
      } else {
        for (const item of await navigator.clipboard.read()) {
          if (item.types.includes("image/png"))
            files.push(
              new File([await item.getType("image/png")], "clipboard.png", {
                type: "image/png",
              }),
            );
          else if (item.types.includes("text/plain"))
            text = await (await item.getType("text/plain")).text();
        }
      }
      if (board === this.board) this.insertClipboard(text, files, p);
    } catch {
      this.notify(t("Нет доступа к буферу. Используйте Ctrl + V"));
    }
  }
  insertClipboard(text: string, files: File[], at?: Point) {
    const p = at || this.cam;
    if (files.length) this.addFiles(files, p);
    else if (this.clipboard.length && text === "jmiro:" + this.clipboard[0].id)
      this.paste(at);
    else if (/^https?:\/\/\S+$/i.test(text)) this.addLink(text, p);
    else if (text)
      this.insert([block("text", p.x - 150, p.y - 30, 300, 120, { text })]);
    else this.notify(t("Буфер обмена пуст"));
  }
}
function resolvePoint(p: Pin, map: Map<string, Block>) {
  const b = p.id && map.get(p.id);
  const { x, y } = b ? pins(b)[p.index || 0] : p;
  return { x, y };
}
