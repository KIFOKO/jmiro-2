import {
  add,
  center,
  delta,
  distance,
  boxExtent,
  intersects,
  gridPoint,
  gridBlock,
  pins,
  resizeBlock,
  rotate,
  type Block,
  type Board,
  type Box,
  type Point,
} from "./geometry";

export type Guide = [Point, Point, "gap"?];
type Axis = "x" | "y";
const axes = ["x", "y"] as const;
const other = (axis: Axis) => (axis === "x" ? "y" : "x");
const end = (b: Box, axis: Axis) => b[axis] + (axis === "x" ? b.w : b.h);
const point = (axis: Axis, a: number, b: number) =>
  axis === "x" ? { x: a, y: b } : { x: b, y: a };
const edges = (b: Box, k: Axis) => [center(b)[k], b[k], end(b, k)];

export function candidates(board: Board, ids: Set<string>, view: Box) {
  if (board.guides === false && !board.diagonals && !board.distances) return [];
  const area = board.screenOnly
    ? view
    : { x: view.x - view.w, y: view.y - view.h, w: view.w * 3, h: view.h * 3 };
  const result: Box[] = [];
  for (const b of board.blocks) {
    if (ids.has(b.id) || b.from || b.anchor) continue;
    const box = boxExtent(b);
    if (intersects(box, area)) result.push(box);
  }
  return result;
}

// Follow a row or column outwards. Only compare faces with a common span.
function neighbours(box: Box, nearby: Box[], k: Axis, sign: number) {
  const perp = other(k);
  let lo = box[perp],
    hi = end(box, perp);
  const items = nearby.filter(
    (t) =>
      t[perp] < hi &&
      end(t, perp) > lo &&
      (sign > 0 ? t[k] >= end(box, k) : end(t, k) <= box[k]),
  );
  items.sort((a, b) => (sign > 0 ? a[k] - b[k] : end(b, k) - end(a, k)));
  const row: Box[] = [];
  for (const t of items) {
    if (t[perp] >= hi || end(t, perp) <= lo) continue;
    if (row.length && gap(row.at(-1)!, t, k, sign) < 0) continue;
    lo = Math.max(lo, t[perp]);
    hi = Math.min(hi, end(t, perp));
    row.push(t);
  }
  return row;
}
const gap = (a: Box, b: Box, k: Axis, sign: number) =>
  sign > 0 ? b[k] - end(a, k) : a[k] - end(b, k);
function segment(a: Box, b: Box, k: Axis): Guide {
  const perp = other(k);
  const level =
    (Math.max(a[perp], b[perp]) + Math.min(end(a, perp), end(b, perp))) / 2;
  return [point(k, end(a, k), level), point(k, b[k], level), "gap"];
}
export function measures(box: Box, nearby: Box[]) {
  const lines: Guide[] = [];
  for (const k of axes)
    for (const sign of [-1, 1]) {
      const [t] = neighbours(box, nearby, k, sign);
      if (t && gap(box, t, k, sign) > 0)
        lines.push(sign > 0 ? segment(box, t, k) : segment(t, box, k));
    }
  return lines;
}
function match(box: Box, nearby: Box[], k: Axis, z: number, handle?: number) {
  const perp = other(k),
    threshold = 6 / z;
  let best = threshold,
    closest = Infinity,
    correction = 0,
    lines: Guide[] = [];
  const moving = handle === undefined ? edges(box, k) : [handle];
  for (const target of nearby) {
    const dist = distance(center(box), center(target));
    for (const value of edges(target, k))
      for (const edge of moving) {
        const offset = value - edge,
          amount = Math.abs(offset);
        if (amount > best || (amount === best && dist >= closest)) continue;
        closest = dist;
        best = amount;
        correction = offset;
        lines = [
          [
            point(k, value, Math.min(box[perp], target[perp]) - 12 / z),
            point(
              k,
              value,
              Math.max(end(box, perp), end(target, perp)) + 12 / z,
            ),
          ],
        ];
      }
  }
  for (const sign of [-1, 1]) {
    const face = sign > 0 ? end(box, k) : box[k];
    if (handle !== undefined && Math.abs(handle - face) > 0.001) continue;
    const row = neighbours(box, nearby, k, sign);
    if (row.length < 2) continue;
    const pitch = gap(row[0], row[1], k, sign);
    const offset = sign * (gap(box, row[0], k, sign) - pitch);
    if (pitch <= 0 || Math.abs(offset) > best) continue;
    correction = offset;
    best = Math.abs(offset);
    const moved = { ...box, [k]: box[k] + offset };
    lines = [sign > 0 ? segment(moved, row[0], k) : segment(row[0], moved, k)];
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1],
        b = row[i];
      if (Math.abs(gap(a, b, k, sign) - pitch) > 0.5 / z) break;
      lines.push(sign > 0 ? segment(a, b, k) : segment(b, a, k));
    }
  }
  return { correction, lines };
}
export function alignMove(
  board: Board,
  b: Block,
  diff: Point,
  nearby: Box[],
  lock: boolean,
  view: Box,
) {
  const guides: Guide[] = [];
  const shift = { ...diff };
  const origin = center(b);
  if (lock) {
    const k = Math.abs(diff.x) >= Math.abs(diff.y) ? "y" : "x";
    shift[k] = 0;
    if (!board.snapMove)
      guides.push([
        point(k, origin[k], view[other(k)]),
        point(k, origin[k], end(view, other(k))),
      ]);
  }
  if (board.snapMove) {
    const anchor = b.from && !b.from.id ? b.from : b.to && !b.to.id ? b.to : b;
    Object.assign(shift, delta(gridPoint(add(anchor, shift)), anchor));
  }
  if ((lock && !board.snapMove) || b.from || !nearby.length)
    return { shift, guides };
  const initial = boxExtent(b);
  const box = { ...initial, ...add(initial, shift) };
  if (board.guides !== false)
    for (const k of axes) {
      const result = match(box, nearby, k, board.cam.z);
      if (board.snapMove && Math.abs(result.correction) > 1e-6) continue;
      if (!board.snapMove) shift[k] += result.correction;
      guides.push(...result.lines);
    }
  if (board.diagonals && !guides.length) {
    const hit = diagonal(center(box), nearby, board.cam.z);
    if (
      hit &&
      (!board.snapMove || Math.hypot(hit.correction.x, hit.correction.y) < 1e-6)
    ) {
      guides.push(hit.line);
      if (board.snapMove) return { shift, guides };
      return { shift: add(shift, hit.correction), guides };
    }
  }
  return { shift, guides };
}

// Intersect a constrained drag with the diagonal, or project a free drag
// perpendicular to it. Ignore lines parallel to the drag axis.
function diagonal(p: Point, nearby: Box[], z: number, axis?: Point) {
  let best = 6 / z,
    closest = Infinity,
    result: { line: Guide; correction: Point } | undefined;
  for (const box of nearby)
    for (const sign of [-1, 1]) {
      const c = center(box),
        d = delta(p, c);
      const v = axis || { x: sign, y: -1 };
      const divisor = sign * v.x - v.y;
      if (Math.abs(divisor) < 1e-6) continue;
      const t = (d.y - sign * d.x) / divisor;
      const correction = { x: v.x * t, y: v.y * t };
      const amount = Math.hypot(correction.x, correction.y);
      const dist = distance(p, c);
      if (amount > best || (amount === best && dist >= closest)) continue;
      best = amount;
      closest = dist;
      result = { line: [c, add(p, correction)], correction };
    }
  return result;
}

export function alignResize(
  board: Board,
  b: Block,
  index: number,
  diff: Point,
  nearby: Box[],
  proportional: boolean,
) {
  const guides: Guide[] = [];
  let next: Block = resizeBlock(b, index, diff, proportional, !!board.snapSize);
  if (board.snapSize) next = gridBlock(board, next);
  if (!nearby.length) return { next, guides };
  const box = boxExtent(next),
    handle = pins(next)[index];
  const corner = index % 2 === 0;
  // A side or a proportional corner has only one degree of freedom.
  const vector = corner
    ? delta(handle, center(next))
    : rotate({ x: 1, y: 0 }, (index - 3) * 45 + (b.angle || 0));
  const along = proportional || !corner;
  let correction = { x: 0, y: 0 },
    best = board.snapSize ? 1e-6 : 6 / board.cam.z;
  if (board.guides !== false)
    for (const k of axes) {
      const hit = match(box, nearby, k, board.cam.z, handle[k]);
      if (!hit.lines.length || Math.abs(hit.correction) > best) continue;
      if (along) {
        if (Math.abs(vector[k]) < 1e-6) continue;
        const scale = hit.correction / vector[k];
        const length = Math.abs(scale) * Math.hypot(vector.x, vector.y);
        if (length > best) continue;
        correction = { x: vector.x * scale, y: vector.y * scale };
        best = length;
        guides.length = 0;
      } else correction[k] = hit.correction;
      guides.push(...hit.lines);
    }
  if (board.diagonals && !guides.length) {
    const hit = diagonal(
      handle,
      nearby,
      board.cam.z,
      along ? vector : undefined,
    );
    if (hit && Math.hypot(hit.correction.x, hit.correction.y) <= best) {
      correction = hit.correction;
      guides.push(hit.line);
    }
  }
  if (guides.length && !board.snapSize) {
    const start = pins(b)[index];
    next = resizeBlock(
      b,
      index,
      add(delta(handle, start), correction),
      proportional,
      false,
    );
    if (distance(pins(next)[index], add(handle, correction)) > 0.01)
      guides.length = 0;
  }
  return { next, guides };
}
