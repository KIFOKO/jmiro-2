import { type Editor } from "./editor";
import { clamp, distance, type Point } from "./geometry";

// A second finger cancels the tentative one-finger drag. Keep the world
// position under the initial midpoint anchored to the moving midpoint.
export function touchNavigation(ed: Editor) {
  const fingers = new Map<number, Point>();
  let pinch: { world: Point; span: number; zoom: number } | undefined;
  const pair = () => {
    const [a, b] = fingers.values();
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      span: Math.max(1, distance(a, b)),
    };
  };
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (
        e.pointerType !== "touch" ||
        ed.fullDocument ||
        !(e.target instanceof Element) ||
        !e.target.closest(".stage") ||
        e.target.closest("textarea,input,[data-interact]")
      )
        return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size < 2) return;
      e.stopPropagation();
      if (fingers.size > 2) return;
      const { x, y, span } = pair();
      ed.stopPan();
      if (ed.gesture) ed.board.blocks = ed.gesture.base;
      ed.reset();
      pinch = { world: ed.world(x, y), span, zoom: ed.cam.z };
      ed.redraw();
    },
    true,
  );
  window.addEventListener(
    "pointermove",
    (e) => {
      if (!pinch && !fingers.has(e.pointerId)) return;
      if (fingers.has(e.pointerId))
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!pinch || fingers.size < 2) return;
      e.stopImmediatePropagation();
      const { x, y, span } = pair();
      const z = clamp((pinch.zoom * span) / pinch.span, 0.03, 2);
      ed.board.cam = {
        z,
        x: pinch.world.x - (x - innerWidth / 2) / z,
        y: pinch.world.y - (y - innerHeight / 2) / z,
      };
      ed.redraw();
    },
    true,
  );
  function finish(e: PointerEvent) {
    if (!fingers.delete(e.pointerId) || !pinch) return;
    e.stopImmediatePropagation();
    if (fingers.size < 2) {
      pinch = undefined;
      ed.persist();
    }
  }
  window.addEventListener("pointerup", finish, true);
  window.addEventListener("pointercancel", finish, true);
  window.addEventListener("blur", () => {
    fingers.clear();
    pinch = undefined;
  });
}
