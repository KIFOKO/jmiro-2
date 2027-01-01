import { block, uid, type Board } from "./geometry";
const accent = "var(--accent)";
const ink = "var(--ink)";
export function sample(): Board {
  const z = Math.min(
    1.3,
    Math.max(
      0.35,
      Math.min((innerWidth - 190) / 1080, (innerHeight - 160) / 672),
    ),
  );
  return {
    name: "Путешествие в Исландию",
    icon: "🏔️",
    id: uid(),
    cam: { x: 0, y: 0, z: Math.abs(z - 1) < 0.09 ? 1 : z },
    blocks: [
      block("text", -414, -313, 385, 111, {
        text: "Исландия",
        align: "left",
        vertical: "start",
        size: 94,
        bold: true,
        hand: true,
        angle: -4,
      }),
      block("draw", -414, -215, 326, 24, {
        color: accent,
        stroke: 5,
        path: "M1 22 Q115 -2 322 3 Q207 3 81 20",
      }),
      block("draw", -455, -294, 41, 46, {
        color: accent,
        stroke: 5,
        path: "M1 36 L22 42 M10 13 Q15 15 29 28 M35 0 L40 17",
      }),
      block("draw", -33, -283, 263, 101, {
        color: ink,
        stroke: 2.8,
        style: "route",
        path: "M0 68 C36 87 101 94 110 52 C120 6 50 42 98 68 Q148 93 204 29",
      }),
      block("draw", 166, -293, 69, 65, {
        color: ink,
        stroke: 3.3,
        path: "M2 25 L65 2 L46 61 L27 38 L65 2 L19 32 Z M19 32 L20 53 L31 43 M20 53 L27 38",
      }),
      block("image", -453, -151, 442, 288, {
        src: "./kirkjufell.webp",
        angle: -3,
        style: "tape",
      }),
      block("sticky", 27, -167, 213, 218, {
        color: "#ffe588",
        text: "Маршрут\n• Рейкьявик\n• Золотое кольцо\n• Вик\n• Ледник",
        hand: true,
        size: 24,
        angle: 3,
      }),
      block("image", 289, -222, 213, 247, {
        src: "./puffin.webp",
        angle: 8,
        style: "photo",
        text: "Тупик!",
      }),
      block("image", 59, 97, 389, 208, { src: "./aurora.webp", angle: -2 }),
      block("sticky", -337, 116, 217, 186, {
        color: "#c7b1ff",
        size: 30,
        text: "Поймать\nсеверное\nсияние!",
        hand: true,
        angle: 5,
      }),
      block("emoji", -188, 239, 58, 56, { text: "✨", angle: 6 }),
      block("draw", -96, 184, 127, 82, {
        color: ink,
        stroke: 3.8,
        path: "M1 20 C 51 115 86 70 122 5 M93 17 Q109 7 122 5 Q124 20 123 37",
      }),
      block("draw", 466, 99, 51, 59, {
        color: accent,
        stroke: 4,
        path: "M2 21 L13 1 M19 35 L45 20 M25 51 L46 55",
      }),
    ],
  };
}
