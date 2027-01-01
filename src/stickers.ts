import { t } from "./i18n";
// SVG artwork is embedded in the image source so pasted stickers stay self-contained.
export function stickers() {
  const designs = [
    [
      t("Любовь сердце"),
      "#ff647f",
      "M50 86Q-4 48 14 25Q30 6 50 28Q70 6 86 25Q104 48 50 86Z",
    ],
    [
      t("Звезда отлично"),
      "#ffcb48",
      "M50 7L63 34L93 38L71 59L76 89L50 75L24 89L29 59L7 38L37 34Z",
    ],
    [
      t("Огонь круто"),
      "#ff9149",
      "M49 8Q56 28 31 39L25 25Q-8 84 49 91Q106 84 77 28L70 40Q65 18 49 8Z",
    ],
    [
      t("Облако мечта"),
      "#7ee1ff",
      "M23 77C-3 72 5 41 22 42C22 14 60 8 68 33Q91 30 88 51C102 70 82 80 66 77Z",
    ],
    [
      t("Кот радость"),
      "#b99aff",
      "M16 19L36 31Q50 27 64 31L84 19L83 48C102 101-2 101 17 48Z",
    ],
    [
      t("Цветок весна"),
      "#ff94c2",
      "M36 28C22 2 78 2 64 28C89 4 104 56 74 50C104 58 79 96 62 72C75 98 25 98 38 72C21 96-4 58 26 50C-4 56 11 4 36 28Z",
    ],
    [
      t("Лимон идея"),
      "#ffdf57",
      "M15 68C6 34 39 15 68 20L82 14L83 31C98 69 57 90 32 80L16 86Z",
    ],
    [t("Росток лист"), "#75e9a1", "M21 78Q-7 18 88 15Q94 109 21 78Z"],
    [t("Капля вода"), "#69a8ff", "M50 7Q114 84 50 91Q-14 84 50 7Z"],
    [
      t("Привидение привет"),
      "#d9d4ff",
      "M18 86V43A32 32 0 0 1 82 43V86L65 75L50 86L35 75Z",
    ],
    [
      t("Солнце улыбка"),
      "#ffb941",
      "M50 7L61 20L80 17L81 35L94 48L81 60L81 81L62 79L50 93L38 79L19 81L19 60L6 48L19 35L20 17L39 20Z",
    ],
    [
      t("Чат ответ"),
      "#51e0b6",
      "M15 74Q5 68 9 37Q10 19 50 19Q90 19 91 37Q98 78 55 77L32 90L34 77Z",
    ],
  ];
  return designs.map(([name, color, d], i) => {
    const eyes =
      i % 3 === 0 ? "M32 47q4-8 8 0M60 47q4-8 8 0" : "M36 43v5M64 43v5";
    const mouth = i % 2 ? "M44 54q6 10 12 0" : "M43 54h14q-7 17-14 0Z";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(${i % 2 ? 7 : -7} 50 50)"><path d="${d}" fill="${color}" stroke="white" stroke-width="10"/><path d="${d}" fill="${color}" stroke="#292536" stroke-width="3"/><path d="${eyes} ${mouth}" stroke="#292536" stroke-width="4" fill="none"/><path d="M30 55h5m30 0h5" stroke="#eb476f" opacity=".58" stroke-width="5"/></g></svg>`;
    return { name, src: "data:image/svg+xml," + encodeURIComponent(svg) };
  });
}
