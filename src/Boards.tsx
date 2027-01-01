import { version } from "../package.json";
import { useState, type CSSProperties } from "react";
import {
  Check,
  CircleUserRound,
  FolderOpen,
  HardDrive,
  Moon,
  Pencil,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { categories, type Category } from "./geometry";
import type { Editor } from "./editor";

const defaultBlue = "#0369fa";
const accents = [
  defaultBlue,
  "#8058ee",
  "#db478c",
  "#ee6040",
  "#ffbc38",
  "#57e9bd",
];
export function theme(ed: Editor) {
  const accent = ed.data.accent || defaultBlue;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(accent.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const contrast = ed.data.light ? luminance > 0.27 : luminance < 0.16;
  return {
    "--accent": accent,
    "--on-accent": luminance > 0.179 ? "#101216" : "#fff",
    "--ring": contrast
      ? "color-mix(in srgb, var(--accent) 64%, var(--ink))"
      : "var(--accent)",
  } as CSSProperties;
}
export function Boards({ ed }: { ed: Editor }) {
  const [query, search] = useState("");
  const [owner, choose] = useState("Все");
  const boards = ed.data.boards.filter(
    (b) =>
      (owner === "Все" || !!b.shared === (owner === "Чужие")) &&
      b.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const icons = { local: HardDrive, team: Users, external: FolderOpen };
  const close = () => ed.toggle("boards");
  return (
    <div
      className="drawer"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <aside className="panel boards" aria-label="Доски">
        <header>
          <button className="brand" onClick={close}>
            <span className="logo" />
            Jmiro 2
          </button>
          <button title="Закрыть" onClick={close}>
            <X />
          </button>
        </header>
        <label className="search">
          <Search size={16} />
          <input
            autoFocus
            placeholder="Поиск по доскам"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <div className="tabs">
          {["Все", "Мои", "Чужие"].map((v) => (
            <button
              key={v}
              className={owner === v ? "chosen" : ""}
              onClick={() => choose(v)}
            >
              {v}
            </button>
          ))}
        </div>
        <nav>
          {(Object.keys(categories) as Category[]).map((key) => {
            const items = boards.filter((b) => (b.category || "local") === key);
            const Icon = icons[key];
            return (
              <section key={key}>
                <h4>
                  <Icon size={16} />
                  {categories[key]} <span>{items.length}</span>
                </h4>
                {items.map((b) => (
                  <button
                    key={b.id}
                    className={ed.board === b ? "current" : ""}
                    title={b.name}
                    onClick={() => ed.switchBoard(b.id)}
                  >
                    <span>{b.icon}</span>
                    <b>{b.name}</b>
                    {ed.board === b && <Check />}
                  </button>
                ))}
              </section>
            );
          })}
          {!boards.length && <h4>Доски не найдены</h4>}
        </nav>
        <button className="primary" onClick={() => ed.open("new")}>
          <Plus />
          Новая доска
        </button>
        <button onClick={() => ed.open("rename")}>
          <Pencil />
          Название и значок
        </button>
        {ed.data.boards.length > 1 && (
          <button className="danger" onClick={() => ed.open("delete")}>
            <Trash2 />
            Удалить доску
          </button>
        )}
        <hr />
        <footer>
          <button title="Настройки" onClick={() => ed.open("settings")}>
            <Settings />
            Настройки
          </button>
          <button title="Профиль" onClick={() => ed.open("profile")}>
            {ed.data.profile && <b>{ed.data.profile}</b>}
            <CircleUserRound />
          </button>
        </footer>
      </aside>
    </div>
  );
}
export function SettingsPanel({ ed }: { ed: Editor }) {
  const accent = ed.data.accent || defaultBlue;
  const pick = (c: string) => {
    ed.data.accent = c;
    ed.persist();
  };
  return (
    <div className="appearance">
      <h4>Тема</h4>
      <div className="tabs">
        {[false, true].map((light) => (
          <button
            key={String(light)}
            type="button"
            className={ed.data.light === light ? "chosen" : ""}
            onClick={() => {
              ed.data.light = light;
              ed.persist();
            }}
          >
            {light ? <Sun /> : <Moon />}
            {light ? "Светлая" : "Тёмная"}
          </button>
        ))}
      </div>
      <h4>Акцентный цвет</h4>
      <div className="palette">
        {accents.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={c}
            title={c === defaultBlue ? "Optima Studio" : c}
            className={accent === c ? "picked" : ""}
            style={{ background: c }}
            onClick={() => pick(c)}
          />
        ))}
        <input
          type="color"
          title="Свой акцент"
          value={accent}
          onChange={(e) => pick(e.target.value)}
        />
      </div>
      <section>
        <span className="brand">
          <span className="logo" />
          Jmiro 2 <small>{version}</small>
        </span>
        <kbd>{accent.toUpperCase()}</kbd>
      </section>
    </div>
  );
}
