export type Point = { x: number; y: number };
export type Box = Point & { w: number; h: number; angle?: number };
export type Kind =
  | "text"
  | "sticky"
  | "group"
  | "comment"
  | "emoji"
  | "image"
  | "gif"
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
export type Block = Box & {
  id: string;
  kind: Kind;
  text?: string;
  color?: string;
  size?: number;
  hand?: boolean;
  bold?: boolean;
  src?: string;
  thumb?: string;
  url?: string;
  description?: string;
  path?: string;
  viewBox?: string;
  stroke?: number;
  from?: Pin;
  to?: Pin;
  style?: "photo" | "tape" | "route";
  page?: number;
  scroll?: boolean;
};
export type Camera = Point & { z: number };
export type Board = {
  id: string;
  name: string;
  icon: string;
  blocks: Block[];
  cam: Camera;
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
  return { kind, x, y, w, h, id: uid(), ...props };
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
export function extent(b: Block, map: Map<string, Block>): Box {
  if (b.from && b.to) return bounds([resolve(b.from, map), resolve(b.to, map)]);
  return b.angle ? bounds(pins(b)) : b;
}
export function nearest(
  p: Point,
  blocks: Block[],
  radius: number,
  exclude?: string,
): Pin {
  let best: Pin = p;
  for (const b of [...blocks].reverse()) {
    if (b.from || b.id === exclude) continue;
    for (const a of pins(b)) {
      const d = distance(p, a);
      if (d < radius) {
        radius = d;
        best = { ...a, id: b.id };
      }
    }
    if (!best.id && contains(b, p)) {
      const a = pins(b).sort((a, c) => distance(a, p) - distance(c, p))[0];
      return { ...a, id: b.id };
    }
  }
  return best;
}
export function groupIds(blocks: Block[], ids: string[]) {
  const set = new Set(ids);
  const groups = blocks.filter((b) => set.has(b.id) && b.kind === "group");
  if (groups.length)
    for (const b of blocks) {
      if (b.kind !== "group" && groups.some((g) => contains(g, center(b))))
        set.add(b.id);
    }
  return set;
}
export function move(b: Block, d: Point): Block {
  const moved = { ...b, ...add(b, d) };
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
