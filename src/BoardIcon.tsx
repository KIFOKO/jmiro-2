import {
  NotebookPen,
  Lightbulb,
  MountainSnow,
  Rocket,
  Palette,
  Sprout,
  House,
  Puzzle,
  Pin,
  Flame,
  BookOpen,
  Orbit,
  Clapperboard,
  Zap,
  Target,
  Brain,
  Gem,
  Star,
  createLucideIcon,
  Clover,
  Map,
  Wrench,
  TreePalm,
  Compass,
  Heart,
  Coffee,
  Sun,
  Moon,
  Cloud,
  Plane,
  Bike,
  Telescope,
  Camera,
  Headphones,
  Music,
  CodeXml,
  Gamepad2,
  Atom,
  GraduationCap,
  Boxes,
  ChartNoAxesCombined,
  Folder,
  BriefcaseBusiness,
  MessagesSquare,
  UsersRound,
  Flag,
  Trophy,
  type LucideIcon,
} from "lucide-react";

const Whale = createLucideIcon("Whale", [
  [
    "path",
    {
      d: "M2 14a6 6 0 0 1 11-3c2 3 5 2 5-2-2 0-3-2-3-4 2 0 3 1 4 2 1-1 2-2 3-2 0 2-1 4-2 4 0 8-4 11-11 11-4 0-7-2-7-6Z",
      key: "body",
    },
  ],
  ["path", { d: "M6 14h.1M7 5 6 3M10 5l1-2", key: "eye" }],
]);
const Avocado = createLucideIcon("Avocado", [
  ["path", { d: "M5 10 8 5a5 5 0 0 1 9 2l2 7a8 8 0 1 1-14-4Z", key: "fruit" }],
  ["circle", { cx: "11.5", cy: "14.5", r: "3.5", key: "pit" }],
]);
// Keep the original emoji as the storage key for existing boards.
const symbols: Record<string, LucideIcon> = {
  "📝": NotebookPen,
  "💡": Lightbulb,
  "🏔️": MountainSnow,
  "🚀": Rocket,
  "🎨": Palette,
  "🌱": Sprout,
  "🏠": House,
  "🧩": Puzzle,
  "📌": Pin,
  "🔥": Flame,
  "📚": BookOpen,
  "🪐": Orbit,
  "🎬": Clapperboard,
  "⚡": Zap,
  "🎯": Target,
  "🧠": Brain,
  "💎": Gem,
  "⭐": Star,
  "🐳": Whale,
  "🍀": Clover,
  "🗺️": Map,
  "🛠️": Wrench,
  "🏝️": TreePalm,
  "🥑": Avocado,
  "🧭": Compass,
  "❤️": Heart,
  "☕": Coffee,
  "☀️": Sun,
  "🌙": Moon,
  "☁️": Cloud,
  "✈️": Plane,
  "🚲": Bike,
  "🔭": Telescope,
  "📷": Camera,
  "🎧": Headphones,
  "🎵": Music,
  "💻": CodeXml,
  "🎮": Gamepad2,
  "⚛️": Atom,
  "🎓": GraduationCap,
  "📦": Boxes,
  "📈": ChartNoAxesCombined,
  "📁": Folder,
  "💼": BriefcaseBusiness,
  "💬": MessagesSquare,
  "👥": UsersRound,
  "🚩": Flag,
  "🏆": Trophy,
};
export const boardEmoji = Object.keys(symbols);
const colors = [
  "#438fff",
  "#eca61a",
  "#15b7b0",
  "#ff6149",
  "#a777fb",
  "#26b971",
  "#e45699",
];
export function BoardIcon({ icon }: { icon: string }) {
  const Symbol = symbols[icon];
  if (!Symbol) return <span>{icon}</span>;
  const i = boardEmoji.indexOf(icon);
  return (
    <Symbol
      className="boardSymbol"
      size={21}
      strokeWidth={2}
      style={{ color: colors[i % colors.length] }}
      fill="color-mix(in srgb, currentColor 16%, transparent)"
    />
  );
}
