import {
  add,
  center,
  delta,
  distance,
  boxExtent,
  intersects,
  snap,
  type Block,
  type Board,
  type Box,
  type Point,
} from "./geometry";

export type Guide = [Point, Point];
export function candidates(board: Board, ids: Set<string>, view: Box) {
  if (board.guides === false && !board.diagonals) return [];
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
const edges = (box: Box, key: "x" | "y") => {
  const size = key === "x" ? box.w : box.h;
  return [box[key] + size / 2, box[key], box[key] + size];
};
export function alignMove(
  board: Board,
  b: Block,
  diff: Point,
  nearby: Box[],
  lock: boolean,
  view: Box,
) {
  const guides: Guide[] = [];
  const shift = board.snapMove
    ? { x: snap(b.x + diff.x) - b.x, y: snap(b.y + diff.y) - b.y }
    : { ...diff };
  if (b.from) return { shift, guides };
  const origin = center(b);
  if (lock) {
    if (Math.abs(diff.x) >= Math.abs(diff.y)) {
      shift.y = 0;
      guides.push([
        { x: view.x, y: origin.y },
        { x: view.x + view.w, y: origin.y },
      ]);
    } else {
      shift.x = 0;
      guides.push([
        { x: origin.x, y: view.y },
        { x: origin.x, y: view.y + view.h },
      ]);
    }
    return { shift, guides };
  }
  if (!nearby.length) return { shift, guides };
  const initial = boxExtent(b);
  const box = { ...initial, ...add(initial, diff) };
  const c = center(box),
    threshold = 6 / board.cam.z;
  // Prefer the smallest correction, breaking ties by proximity to the moving block.
  if (board.guides !== false)
    for (const key of ["x", "y"] as const) {
      const other = key === "x" ? "y" : "x",
        size = key === "x" ? "h" : "w";
      let best = threshold,
        closest = Infinity;
      let line: Guide | undefined;
      const moving = edges(box, key);
      for (const target of nearby) {
        const dist = distance(c, center(target));
        for (const value of edges(target, key))
          for (const edge of moving) {
            const correction = value - edge,
              amount = Math.abs(correction);
            if (amount > best) continue;
            if (amount === best && dist >= closest) continue;
            closest = dist;
            best = amount;
            shift[key] = diff[key] + correction;
            const point = (v: number) =>
              key === "x" ? { x: value, y: v } : { x: v, y: value };
            line = [
              point(Math.min(box[other], target[other]) - 12 / board.cam.z),
              point(
                Math.max(box[other] + box[size], target[other] + target[size]) +
                  12 / board.cam.z,
              ),
            ];
          }
      }
      if (line) guides.push(line);
    }
  if (board.diagonals && !guides.length) {
    let best = threshold,
      closest = Infinity;
    for (const target of nearby)
      for (const sign of [-1, 1]) {
        const p = center(target),
          d = delta(c, p);
        const error = (d.y - sign * d.x) / 2;
        const amount = Math.abs(error) * Math.SQRT2;
        if (amount > best) continue;
        const dist = distance(p, c);
        if (amount === best && dist >= closest) continue;
        best = amount;
        closest = dist;
        shift.x = diff.x + sign * error;
        shift.y = diff.y - error;
        guides[0] = [p, add(origin, shift)];
      }
  }
  return { shift, guides };
}
