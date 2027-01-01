import type { Point } from "./geometry";

type Sample = Point & { time: number };
const windowMs = 48;

// Use screen pixels and event timestamps. A high polling rate should not
// shorten the throw, and a pause before release should let the user park.
export class PanTracker {
  private samples: Sample[] = [];

  record(e: PointerEvent) {
    const { clientX: x, clientY: y, timeStamp: time } = e;
    const points = this.samples;
    const last = points.at(-1);
    if (last && last.x === x && last.y === y) return;
    if (last && last.time === time && points.length > 1) points.pop();
    // A flick back should launch from the turn, even within the sample window.
    const tip = points.at(-1);
    const prev = points.at(-2);
    if (
      tip &&
      prev &&
      (tip.x - prev.x) * (x - tip.x) + (tip.y - prev.y) * (y - tip.y) < 0
    )
      points.splice(0, points.length - 1);
    points.push({ x, y, time });
    while (points.length > 2 && points[1].time <= time - windowMs)
      points.shift();
  }

  release(time: number) {
    const points = this.samples;
    if (points.length < 2) return;
    const last = points.at(-1)!;
    const pause = time - last.time;
    if (pause >= 80) return;
    const first = points[0];
    const next = points[1];
    // Interpolate at the window boundary for irregularly spaced events.
    const dt = last.time - first.time;
    const t = dt > windowMs ? (dt - windowMs) / (next.time - first.time) : 0;
    const x = last.x - first.x - t * (next.x - first.x);
    const y = last.y - first.y - t * (next.y - first.y);
    const length = Math.hypot(x, y);
    const speed = length / Math.max(8, Math.min(dt, windowMs));
    const launch = Math.min(9, speed) * Math.min(1, (80 - pause) / 64) ** 2;
    if (launch < 0.08) return;
    // Quintic ease-out starts at the measured speed. At full throw the
    // speed drops to ~34% after 250 ms and ~8% after 500 ms.
    const duration = Math.min(1050, 360 + launch * 550);
    const scale = (launch * duration) / (5 * length);
    return { x: x * scale, y: y * scale, duration };
  }
}
