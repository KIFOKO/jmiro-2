import {
  add,
  attachComments,
  center,
  connector,
  contains,
  delta,
  extent,
  gridBlock,
  gridPoint,
  gridStep,
  move,
  type Block,
  type Board,
  type Box,
  type Point,
  type Pin,
} from "./geometry";

export function selectionBox(
  ids: string[],
  map: Map<string, Block>,
): Box | undefined {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const id of ids) {
    const b = map.get(id);
    if (!b) continue;
    const rect = extent(b, map);
    x = Math.min(x, rect.x);
    y = Math.min(y, rect.y);
    right = Math.max(right, rect.x + rect.w);
    bottom = Math.max(bottom, rect.y + rect.h);
  }
  if (x !== Infinity) return { x, y, w: right - x, h: bottom - y };
}

export function scaleSelection(
  board: Board,
  base: Block[],
  ids: Set<string>,
  source: Box,
  target: Box,
) {
  const sx = target.w / source.w,
    sy = target.h / source.h;
  const scale = ({ x, y }: Point) => ({ x: x * sx, y: y * sy });
  const project = (p: Point) => add(target, scale(delta(p, source)));
  const endpoint = (p: Pin) =>
    p.id ? p : board.snapSize ? gridPoint(project(p)) : project(p);
  return attachComments(
    base.map((b) => {
      if (!ids.has(b.id) || b.anchor?.id) return b;
      const next = move(b, delta(project(b), b));
      if (b.from && b.to) {
        next.from = endpoint(b.from);
        next.to = endpoint(b.to);
        next.bends = b.bends?.map(scale);
        if (b.elbow) next.elbow = b.elbow * sx;
        return next;
      }
      if (b.kind === "draw") next.viewBox = b.viewBox || `0 0 ${b.w} ${b.h}`;
      next.w = b.w * sx;
      next.h = b.h * sy;
      if (b.size) next.size = b.size * Math.min(sx, sy);
      return gridBlock(board, next);
    }),
  );
}

// A selected frame and its contents occupy one cell. Attached lines follow
// their endpoints, while unconnected drawings and lines get their own cells.
export function arrange(board: Board, ids: string[], map: Map<string, Block>) {
  const selected = new Set(ids);
  const frames = board.blocks
    .filter((b) => selected.has(b.id) && b.kind === "group")
    .sort((a, b) => b.w * b.h - a.w * a.h);
  const cells: { block: Block; box: Box }[] = [];
  const owners = new Map<string, string>();
  for (const b of board.blocks) {
    if (b.anchor?.id || b.from?.id || b.to?.id) continue;
    const c = b.from ? connector(b, map).mid : center(b);
    const parent = frames.find(
      (f) => (b.kind !== "group" || f.w * f.h > b.w * b.h) && contains(f, c),
    );
    if (parent) owners.set(b.id, parent.id);
    else if (selected.has(b.id)) cells.push({ block: b, box: extent(b, map) });
  }
  if (cells.length < 2) return;
  cells.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const origin = selectionBox(
    cells.map((c) => c.block.id),
    map,
  )!;
  const columns = Math.ceil(Math.sqrt(cells.length));
  const widths = Array(columns).fill(0);
  const rows: number[] = [];
  for (let i = 0; i < cells.length; i += columns) {
    const row = cells.slice(i, i + columns).sort((a, b) => a.box.x - b.box.x);
    cells.splice(i, row.length, ...row);
    rows.push(Math.max(...row.map((c) => c.box.h)));
    row.forEach(({ box }, j) => (widths[j] = Math.max(widths[j], box.w)));
  }
  const offsets = new Map<string, Point>();
  const gap = gridStep * 2;
  let y = origin.y;
  for (let i = 0; i < cells.length; i += columns) {
    let x = origin.x;
    for (let j = 0; j < columns && i + j < cells.length; j++) {
      const { block, box } = cells[i + j];
      const d = delta({ x, y }, box);
      offsets.set(
        block.id,
        board.snapMove ? delta(gridPoint(add(block, d)), block) : d,
      );
      x += widths[j] + gap;
    }
    y += rows[i / columns] + gap;
  }
  return attachComments(
    board.blocks.map((b) => {
      const d = offsets.get(owners.get(b.id) || b.id);
      return d ? move(b, d) : b;
    }),
  );
}
