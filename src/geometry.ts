export type Point = { x: number; y: number };
export type Box = Point & { w: number; h: number; angle?: number };
export type Kind =
  | "text"
  | "sticky"
  | "task"
  | "group"
  | "comment"
  | "emoji"
  | "image"
  | "gif"
  | "audio"
  | "video"
  | "pdf"
  | "slides"
  | "model"
  | "link"
  | "rect"
  | "ellipse"
  | "diamond"
  | "triangle"
  | "line"
  | "arrow"
  | "draw";
export type Pin = Point & { id?: string; index?: number };
export type Cut = { path: string; width: number; sy: number };
export type Mark = { cuts?: Cut[]; path: string; color: string; width: number };
export const gridStep = 24;
export const snap = (n: number) => Math.round(n / gridStep) * gridStep;
export const fonts = {
  Inter: '"Inter Variable", sans-serif',
  Caveat: '"Caveat Variable", cursive',
  Arial: 'Arial, "Liberation Sans", sans-serif',
  Georgia: 'Georgia, "Liberation Serif", serif',
  Mono: '"DejaVu Sans Mono", monospace',
  Serif: '"DejaVu Serif", serif',
};
export const taskColors = {
  idea: "#86e5f2",
  todo: "#ffffff",
  active: "#ffe995",
  rejected: "#ffa99f",
  review: "#c8afff",
  blocked: "#ffa99f",
  done: "#95e5ab",
};
export type TaskStatus = keyof typeof taskColors;
export type Block = Box & {
  id: string;
  kind: Kind;
  text?: string;
  color?: string;
  size?: number;
  hand?: boolean;
  bold?: boolean;
  font?: keyof typeof fonts;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  align?: "left" | "center" | "right";
  vertical?: "start" | "center" | "end";
  textColor?: string;
  outline?: string;
  background?: string;
  marks?: Record<number, Mark[]>;
  author?: string;
  showAuthor?: boolean;
  createdAt?: string;
  status?: TaskStatus;
  assignee?: string;
  closedBy?: string;
  result?: string;
  resultVersion?: string;
  reactions?: Record<string, string[]>;
  anchor?: Point & { id?: string };
  src?: string;
  thumb?: string;
  url?: string;
  description?: string;
  path?: string;
  cuts?: Cut[];
  viewBox?: string;
  stroke?: number;
  fill?: "none" | "tint" | "solid";
  fillColor?: string;
  radius?: number;
  dash?: "solid" | "dashed" | "dotted";
  route?: "straight" | "curve" | "elbow";
  tip?: "none" | "round" | "open" | "triangle" | "dot";
  bends?: Point[]; // World offsets from the midpoint of the two ends
  elbow?: number;
  from?: Pin;
  to?: Pin;
  style?: "photo" | "tape" | "route";
  page?: number;
  scroll?: boolean;
};
export type Camera = Point & { z: number };
export const categories = {
  local: "Локальные",
  team: "В папках",
} as const;
export type Category = keyof typeof categories;
export type Board = {
  category?: Category;
  teamId?: string;
  shared?: boolean;
  publicAccess?: boolean;
  members?: string[];
  id: string;
  name: string;
  icon: string;
  blocks: Block[];
  cam: Camera;
  grid?: "dots" | "lines" | "none";
  snapMove?: boolean;
  snapSize?: boolean;
  guides?: boolean;
  distances?: boolean;
  diagonals?: boolean;
  screenOnly?: boolean;
};
export const uid = () => crypto.randomUUID();
export function block(
  kind: Kind,
  x: number,
  y: number,
  w: number,
  h: number,
  props: Partial<Block> = {},
): Block {
  const alignment =
    kind === "text" ? ({ align: "center", vertical: "center" } as const) : {};
  return { kind, x, y, w, h, id: uid(), ...alignment, ...props };
}
export const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
export const delta = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Point, b: Point) => ({ x: a.x + b.x, y: a.y + b.y });
export const distance = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.y - b.y);
export const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(n, max));
export function rotate(p: Point, deg = 0) {
  const r = (deg * Math.PI) / 180;
  return {
    x: p.x * Math.cos(r) - p.y * Math.sin(r),
    y: p.x * Math.sin(r) + p.y * Math.cos(r),
  };
}
export function pins(b: Box) {
  const c = center(b);
  return [
    [-1, -1],
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
  ].map(([x, y], index) => ({
    ...add(c, rotate({ x: (x * b.w) / 2, y: (y * b.h) / 2 }, b.angle)),
    index,
  }));
}
export function bounds(points: Point[]): Box {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    d = -Infinity;
  for (const p of points) {
    x = Math.min(x, p.x);
    y = Math.min(y, p.y);
    r = Math.max(r, p.x);
    d = Math.max(d, p.y);
  }
  return { x, y, w: Math.max(1, r - x), h: Math.max(1, d - y) };
}
export function intersects(a: Box, b: Box) {
  return (
    a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y
  );
}
export function contains(b: Box, p: Point) {
  const q = rotate(delta(p, center(b)), -(b.angle || 0));
  return Math.abs(q.x) <= b.w / 2 && Math.abs(q.y) <= b.h / 2;
}
export function resolve(p: Pin, map: Map<string, Block>): Point {
  const b = p.id && map.get(p.id);
  return b ? pins(b)[p.index ?? 0] : p;
}
export function boxExtent(b: Box) {
  return b.angle ? bounds(pins(b)) : b;
}
export function extent(b: Block, map: Map<string, Block>): Box {
  if (b.from && b.to) return bounds(connector(b, map).points);
  return boxExtent(b);
}
export function nearest(
  p: Point,
  blocks: Block[],
  radius: number,
  exclude?: string,
): Pin {
  let best: Pin = p;
  for (const b of [...blocks].reverse()) {
    if (b.from || b.kind === "comment" || b.id === exclude) continue;
    const sides = pins(b).filter((a) => a.index % 2);
    for (const a of sides) {
      const d = distance(p, a);
      if (d < radius) {
        radius = d;
        best = { ...a, id: b.id };
      }
    }
    if (!best.id && b.kind !== "group" && contains(b, p)) {
      const a = sides.sort((a, c) => distance(a, p) - distance(c, p))[0];
      return { ...a, id: b.id };
    }
  }
  return best;
}
export function groupIds(blocks: Block[], ids: string[]) {
  const set = new Set(ids);
  const groups = blocks.filter((b) => set.has(b.id) && b.kind === "group");
  if (!groups.length) return set;
  const map = new Map(blocks.map((b) => [b.id, b]));
  for (const b of blocks) {
    if (b.anchor?.id || set.has(b.id)) continue;
    const c = b.from && b.to ? connector(b, map).mid : center(b);
    if (
      groups.some(
        (g) => (b.kind !== "group" || b.w * b.h < g.w * g.h) && contains(g, c),
      )
    )
      set.add(b.id);
  }
  for (const b of blocks)
    if (b.from?.id && b.to?.id && set.has(b.from.id) && set.has(b.to.id))
      set.add(b.id);
  return set;
}
export function rotateMember(b: Block, pivot: Point, degrees: number): Block {
  const turn = (p: Point) => add(pivot, rotate(delta(p, pivot), degrees));
  const next = move(b, delta(turn(center(b)), center(b)));
  if (b.from && b.to) {
    next.from = b.from.id ? b.from : turn(b.from);
    next.to = b.to.id ? b.to : turn(b.to);
    next.bends = b.bends?.map((v) => rotate(v, degrees));
  } else if (!b.anchor) next.angle = ((b.angle || 0) + degrees + 360) % 360;
  return next;
}
export function gridPoint(p: Point) {
  return { x: snap(p.x), y: snap(p.y) };
}
export function gridBlock(board: Board, b: Block): Block {
  if (b.anchor || b.from || (!board.snapMove && !board.snapSize)) return b;
  const next = { ...b };
  if (board.snapMove) Object.assign(next, gridPoint(b));
  if (board.snapSize) {
    next.w = Math.max(gridStep, snap(b.w));
    next.h = Math.max(gridStep, snap(b.h));
    if (b.kind === "draw") next.viewBox = b.viewBox || `0 0 ${b.w} ${b.h}`;
  }
  return next;
}
export function move(b: Block, d: Point): Block {
  const moved = { ...b, ...add(b, d) };
  if (b.anchor && !b.anchor.id) moved.anchor = add(b.anchor, d);
  if (b.from && b.to) {
    moved.from = b.from.id ? b.from : add(b.from, d);
    moved.to = b.to.id ? b.to : add(b.to, d);
  }
  return moved;
}
export function zoomAt(cam: Camera, p: Point, amount: number) {
  const z = clamp(amount, 0.03, 8);
  return {
    x: p.x - ((p.x - cam.x) * cam.z) / z,
    y: p.y - ((p.y - cam.y) * cam.z) / z,
    z,
  };
}

// A board anchor uses world coordinates. A block anchor uses fractions
// of the unrotated parent size, measured from its centre.
export function anchorAt(p: Point, parent?: Block) {
  if (!parent || parent.from || parent.kind === "comment") return p;
  const local = rotate(delta(p, center(parent)), -(parent.angle || 0));
  return { id: parent.id, x: local.x / parent.w, y: local.y / parent.h };
}
export function attachComments(blocks: Block[]) {
  if (!blocks.some((b) => b.anchor?.id)) return blocks;
  const map = new Map(blocks.map((b) => [b.id, b]));
  return blocks.map((b) => {
    if (!b.anchor?.id) return b;
    const parent = map.get(b.anchor.id);
    if (!parent) return b;
    const { x, y } = add(
      center(parent),
      rotate(
        {
          x: b.anchor.x * parent.w,
          y: b.anchor.y * parent.h,
        },
        parent.angle,
      ),
    );
    return { ...b, x, y };
  });
}
export function edgeAt(b: Block, p: Point, z: number) {
  const local = rotate(delta(p, center(b)), -(b.angle || 0));
  const dx = b.w / 2 - Math.abs(local.x),
    dy = b.h / 2 - Math.abs(local.y);
  if (dx >= 0 && dx < Math.min(5 / z, b.w / 4) && dy > 0)
    return local.x > 0 ? 3 : 7;
  if (dy >= 0 && dy < Math.min(5 / z, b.h / 4) && dx > 0)
    return local.y > 0 ? 5 : 1;
}
export function resizeCursor(b: Box, i: number) {
  return (
    ["nwse", "ns", "nesw", "ew"][
      (i + Math.round((b.angle || 0) / 45) + 8) % 4
    ] + "-resize"
  );
}
export function resizeBlock(
  b: Block,
  index: number,
  diff: Point,
  proportional: boolean,
  grid: boolean,
) {
  const sx = [-1, 0, 1, 1, 1, 0, -1, -1][index];
  const sy = [-1, -1, -1, 0, 1, 1, 1, 0][index];
  proportional &&= index % 2 === 0;
  const d = rotate(diff, -(b.angle || 0));
  const size = (n: number) => Math.max(gridStep, grid ? snap(n) : n);
  // Project the pointer onto the corner diagonal so vertical drags also scale media.
  const scale = Math.max(
    gridStep / Math.max(b.w, b.h),
    1 + (sx * d.x * b.w + sy * d.y * b.h) / (b.w * b.w + b.h * b.h),
  );
  const w = proportional
    ? grid
      ? size(b.w * scale)
      : b.w * scale
    : sx
      ? size(b.w + d.x * sx)
      : b.w;
  const h = proportional
    ? grid
      ? size(b.h * scale)
      : b.h * scale
    : sy
      ? size(b.h + d.y * sy)
      : b.h;
  const offset = rotate(
    { x: (sx * (w - b.w)) / 2, y: (sy * (h - b.h)) / 2 },
    b.angle,
  );
  return {
    ...b,
    x: b.x + offset.x - (w - b.w) / 2,
    y: b.y + offset.y - (h - b.h) / 2,
    w,
    h,
    viewBox: b.kind === "draw" ? b.viewBox || `0 0 ${b.w} ${b.h}` : undefined,
  };
}

export function direction(pin: Pin, map: Map<string, Block>, fallback: Point) {
  const b = pin.id && map.get(pin.id);
  if (b && pin.index != null)
    return rotate({ x: 1, y: 0 }, (pin.index - 3) * 45 + (b.angle || 0));
  return Math.abs(fallback.x) >= Math.abs(fallback.y)
    ? { x: Math.sign(fallback.x) || 1, y: 0 }
    : { x: 0, y: Math.sign(fallback.y) };
}
const times = (p: Point, k: number) => ({ x: p.x * k, y: p.y * k });
const midpoint = (a: Point, b: Point) => times(add(a, b), 0.5);
const coords = (p: Point) => p.x + " " + p.y;

// Endpoints and blocks are immutable within a board index. Share geometry
// between hit testing, culling, the properties bar and the SVG view during pan.
const routes = new WeakMap<
  Map<string, Block>,
  WeakMap<Block, ReturnType<typeof buildRoute>>
>();
export function connector(b: Block, map: Map<string, Block>) {
  let index = routes.get(map);
  if (!index) routes.set(map, (index = new WeakMap()));
  let cached = index.get(b);
  if (!cached) index.set(b, (cached = buildRoute(b, map)));
  return cached;
}
function buildRoute(b: Block, map: Map<string, Block>) {
  const a = resolve(b.from!, map),
    z = resolve(b.to!, map);
  const mid = midpoint(a, z);
  const start = direction(b.from!, map, delta(z, a));
  const end = direction(b.to!, map, delta(a, z));
  const points = [a, z];
  const handles: Point[] = [];
  let label = mid,
    last = a,
    d = "M" + coords(a);
  let axis: "x" | "y" = Math.abs(start.x) >= Math.abs(start.y) ? "x" : "y";
  if (b.route === "elbow") {
    // Run the middle segment perpendicular to the departure direction.
    if (!b.from!.id && b.to!.id)
      axis = Math.abs(end.x) >= Math.abs(end.y) ? "x" : "y";
    const opposite = axis === "x" ? "y" : "x";
    const turn =
      b.from!.id && b.to!.id && Math.abs(end[opposite]) > Math.abs(end[axis]);
    const sameSide = b.from!.id && b.to!.id && start[axis] * end[axis] > 0;
    const split =
      (sameSide
        ? start[axis] > 0
          ? Math.max(a[axis], z[axis]) + 40
          : Math.min(a[axis], z[axis]) - 40
        : mid[axis]) + (b.elbow || 0);
    const corners = turn
      ? [{ ...a, [axis]: z[axis] }]
      : [
          { ...a, [axis]: split },
          { ...z, [axis]: split },
        ];
    const path = [a, ...corners, z].filter(
      (p, i, all) => !i || distance(p, all[i - 1]) > 0.001,
    );
    for (const p of path.slice(1)) d += " L" + coords(p);
    points.push(...corners);
    last = path.at(-2) || a;
    if (!turn) {
      label = midpoint(corners[0], corners[1]);
      handles.push(label);
    } else label = corners[0];
  } else if (b.route === "curve") {
    const knots = [a, ...(b.bends || []).map((p) => add(mid, p)), z];
    for (let i = 0; i < knots.length - 1; i++) {
      const p = knots[i],
        q = knots[i + 1];
      const reach = distance(p, q) * 0.44;
      const c1 = add(
        p,
        i ? times(delta(q, knots[i - 1]), 1 / 6) : times(start, reach),
      );
      const c2 = add(
        q,
        i + 2 < knots.length
          ? times(delta(p, knots[i + 2]), 1 / 6)
          : times(end, reach),
      );
      d += " C" + [c1, c2, q].map(coords).join(" ");
      points.push(c1, c2, q);
      if (i) handles.push(p);
      handles.push(
        add(times(midpoint(p, q), 0.25), times(midpoint(c1, c2), 0.75)),
      );
      last = c2;
    }
    label = handles[Math.floor(handles.length / 2)];
  } else d += " L" + coords(z);
  const angle = (Math.atan2(z.y - last.y, z.x - last.x) * 180) / Math.PI;
  return { d, points, handles, axis, a, z, angle, label, mid };
}
export function groupFill(b: Block) {
  const color = b.fillColor || b.color || "var(--ink)";
  return b.fill === "none"
    ? "transparent"
    : b.fill === "solid"
      ? color
      : `color-mix(in srgb, ${color} 15%, transparent)`;
}
