import { useId } from "react";
import {
  bounds,
  boxExtent,
  center,
  delta,
  rotate,
  intersects,
  resolve,
  type Block,
  type Box,
  type Point,
  type Cut,
  type Mark,
} from "./geometry";

export function eraserCursor(width: number) {
  const size = width + 4,
    c = size / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${c}" cy="${c}" r="${width / 2}" fill="white" fill-opacity="0.14" stroke="black" stroke-width="3"/><circle cx="${c}" cy="${c}" r="${width / 2}" fill="none" stroke="white" stroke-width="1.5"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${Math.round(c)} ${Math.round(c)}, crosshair`;
}

type Stroke = { path?: string; cuts?: Cut[] };
type Size = { w: number; h: number };

export function InkPath({
  ink,
  size,
  width,
  dashed,
}: {
  ink: Stroke & { color?: string };
  size: Size;
  width: number;
  dashed?: boolean;
}) {
  const id = useId();
  const region = {
    x: -width,
    y: -width,
    width: size.w + 2 * width,
    height: size.h + 2 * width,
  };
  return (
    <>
      {!!ink.cuts?.length && (
        <mask id={id} maskUnits="userSpaceOnUse" {...region}>
          <rect {...region} fill="white" stroke="none" />
          {ink.cuts.map((cut, i) => (
            <path
              key={i}
              d={cut.path}
              stroke="black"
              fill="none"
              strokeWidth={cut.width}
              transform={`scale(1 ${cut.sy})`}
            />
          ))}
        </mask>
      )}
      <path
        d={ink.path}
        stroke={ink.color}
        strokeWidth={width}
        mask={ink.cuts?.length ? `url(#${id})` : undefined}
        strokeDasharray={dashed ? "8 10" : undefined}
      />
    </>
  );
}
export function inkSize(b: Block) {
  if (!b.viewBox) return b;
  const [, , w, h] = b.viewBox.split(" ").map(Number);
  return { w, h };
}

// Page marks are M/L polylines. Bound them once so a short gesture does
// not allocate a page-sized canvas for every annotation in a document.
const markBoxes = new WeakMap<Mark, Box>();
function markBox(mark: Mark) {
  let box = markBoxes.get(mark);
  if (!box) {
    const points = Array.from(
      mark.path.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g),
      ([, x, y]) => ({ x: +x, y: +y }),
    );
    box = bounds(points);
    markBoxes.set(mark, box);
  }
  return box;
}

// Compare coverage only at release. The saved cut itself stays vector sharp
// at every zoom, including after non-proportional resizing of a stroke.
function coverage(ink: Stroke, size: Box, width: number, cut: Cut) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(4, 1536 / (Math.max(size.w, size.h) + 2 * width));
  canvas.width = Math.ceil((size.w + 2 * width) * scale);
  canvas.height = Math.ceil((size.h + 2 * width) * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.scale(scale, scale);
  ctx.translate(width - size.x, width - size.y);
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.lineWidth = width;
  ctx.stroke(new Path2D(ink.path));
  ctx.globalCompositeOperation = "destination-out";
  const remove = (c: Cut) => {
    ctx.save();
    ctx.scale(1, c.sy);
    ctx.lineWidth = c.width;
    ctx.stroke(new Path2D(c.path));
    ctx.restore();
  };
  ink.cuts?.forEach(remove);
  const pixels = () => ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const before = pixels();
  remove(cut);
  const after = pixels();
  let changed = false,
    visible = false;
  for (let i = 3; i < before.length; i += 4) {
    changed ||= before[i] !== after[i];
    visible ||= after[i] > 0;
    if (changed && visible) break;
  }
  return !changed ? "miss" : visible ? "partial" : "gone";
}

export function eraser(points: Point[], diameter: number, finish: boolean) {
  const area = bounds(points);
  const hits = (bb: Box, pad: number) =>
    intersects(area, {
      x: bb.x - pad,
      y: bb.y - pad,
      w: bb.w + 2 * pad,
      h: bb.h + 2 * pad,
    });
  function erase<T extends Block | Mark>(
    ink: T,
    size: Size,
    width: number,
    box?: Block,
  ): T[] {
    const sx = box ? size.w / box.w : 1;
    const sy = box ? size.h / box.h / sx : 1;
    const c = box && center(box);
    const local = points.map((p) => {
      if (!box || !c) return p;
      const q = rotate(delta(p, c), -(box.angle || 0));
      return { x: (q.x + box.w / 2) * sx, y: (q.y + box.h / 2) * sx };
    });
    const path =
      local
        .map(
          ({ x, y }, i) => (i ? "L" : "M") + x.toFixed(3) + " " + y.toFixed(3),
        )
        .join("") + (local.length === 1 ? "l.001 0" : "");
    const cut = { path, width: diameter * sx, sy };
    if (finish) {
      const hit = coverage(
        ink,
        "kind" in ink ? { x: 0, y: 0, w: size.w, h: size.h } : markBox(ink),
        width,
        cut,
      );
      if (hit === "miss") return [ink];
      if (hit === "gone") return [];
    }
    return [{ ...ink, cuts: [...(ink.cuts || []), cut] }];
  }
  return {
    blocks(base: Block[], locked?: ReadonlySet<string>) {
      const removed = new Set<string>();
      const next = base.flatMap((b) => {
        if (
          b.kind !== "draw" ||
          !b.path ||
          b.style === "route" ||
          locked?.has(b.id)
        )
          return [b];
        const size = inkSize(b);
        const width = b.stroke || 1;
        const pad =
          diameter / 2 + (width * Math.max(b.w / size.w, b.h / size.h)) / 2;
        if (!hits(boxExtent(b), pad)) return [b];
        const result = erase(b, size, width, b);
        if (!result.length) removed.add(b.id);
        return result;
      });
      if (!removed.size) return next;
      // Preserve attached comments and arrow ends in world coordinates.
      const map = new Map(base.map((b) => [b.id, b]));
      return next.map((b) => {
        if (b.anchor?.id && removed.has(b.anchor.id))
          return { ...b, anchor: { x: b.x, y: b.y } };
        if (!b.from || !b.to) return b;
        const pin = (p: NonNullable<Block["from"]>) =>
          p.id && removed.has(p.id) ? resolve(p, map) : p;
        return { ...b, from: pin(b.from), to: pin(b.to) };
      });
    },
    marks(marks: Mark[], h: number) {
      return marks.flatMap((m) =>
        hits(markBox(m), (diameter + m.width) / 2)
          ? erase(m, { w: 1000, h }, m.width)
          : [m],
      );
    },
  };
}
