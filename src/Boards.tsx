import { version } from "../package.json";
import { useState, type CSSProperties } from "react";
import {
  Ellipsis,
  Globe,
  LockKeyhole,
  LayoutGrid,
  UserRound,
  UsersRound,
  Palette,
  Layers,
  StickyNote,
  Paperclip,
  UserPlus,
  CircleUserRound,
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
import { categories, type Category, type Board } from "./geometry";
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
    "--bg":
      ed.data.tone === "warm"
        ? ed.data.light
          ? "#ffedcf"
          : "#3b2b23"
        : ed.data.tone === "neutral"
          ? ed.data.light
            ? "#dedfe1"
            : "#373737"
          : undefined,
    "--shadow": ed.data.shadows === false ? "none" : undefined,
    "--accent": accent,
    "--on-accent": luminance > 0.179 ? "#101216" : "#fff",
    "--ring": contrast
      ? "color-mix(in srgb, var(--accent) 64%, var(--ink))"
      : "var(--accent)",
  } as CSSProperties;
}
export function Boards({ ed }: { ed: Editor }) {
  const [menu, setMenu] = useState<{ id: string; top: number }>();
  const [query, search] = useState("");
  const [owner, choose] = useState("Все");
  const boards = ed.data.boards.filter(
    (b) =>
      (owner === "Все" || !!b.shared === (owner === "Сторонние")) &&
      b.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const icons = { local: HardDrive, team: Users };
  const close = () => ed.toggle("boards");
  return (
    <div
      className="drawer"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
        else if (!(e.target as Element).closest(".boardActions,.more"))
          setMenu(undefined);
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
          {(
            [
              ["Все", LayoutGrid],
              ["Мои", UserRound],
              ["Сторонние", UsersRound],
            ] as const
          ).map(([v, Icon]) => (
            <button
              key={v}
              className={owner === v ? "chosen" : ""}
              onClick={() => choose(v)}
            >
              <Icon />
              {v}
            </button>
          ))}
        </div>
        <nav onScroll={() => setMenu(undefined)}>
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
                  <div
                    key={b.id}
                    className={ed.board === b ? "boardRow current" : "boardRow"}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setMenu({
                        id: b.id,
                        top: Math.min(innerHeight - 158, e.clientY),
                      });
                    }}
                  >
                    <button
                      title={b.name}
                      onClick={() =>
                        ed.board === b ? close() : ed.switchBoard(b.id)
                      }
                    >
                      <span>{b.icon}</span>
                      <b>{b.name}</b>
                    </button>
                    {b.publicAccess && (
                      <Globe aria-label="Публичный доступ" size={16} />
                    )}
                    <button
                      className="more"
                      title={
                        ed.board === b
                          ? "Действия с доской"
                          : "Действия с доской «" + b.name + "»"
                      }
                      aria-expanded={menu?.id === b.id}
                      onClick={(e) =>
                        setMenu(
                          menu?.id === b.id
                            ? undefined
                            : {
                                id: b.id,
                                top: Math.min(
                                  innerHeight - 158,
                                  e.currentTarget.getBoundingClientRect()
                                    .bottom + 4,
                                ),
                              },
                        )
                      }
                    >
                      <Ellipsis />
                    </button>
                  </div>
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
        {menu && (
          <div
            role="menu"
            style={{ top: menu.top }}
            className="panel boardActions"
          >
            <button role="menuitem" onClick={() => ed.open("rename", menu.id)}>
              <Pencil /> Название и значок
            </button>
            <button role="menuitem" onClick={() => ed.open("access", menu.id)}>
              <Globe /> Публичный доступ
            </button>
            <hr />
            <button
              role="menuitem"
              className="danger"
              disabled={ed.data.boards.length === 1}
              onClick={() => ed.open("delete", menu.id)}
            >
              <Trash2 /> Удалить доску
            </button>
          </div>
        )}
        <hr />
        <footer>
          <button title="Настройки" onClick={() => ed.open("settings")}>
            <Settings />
            Настройки
          </button>
          <button title="Профиль" onClick={() => ed.open("profile")}>
            <CircleUserRound />
            {ed.data.profile && <b>{ed.data.profile}</b>}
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
      <div role="tablist" aria-label="Разделы настроек">
        <button
          type="button"
          role="tab"
          id="appearance-tab"
          aria-selected="true"
          aria-controls="appearance"
        >
          <Palette />
          Оформление
        </button>
      </div>
      <div role="tabpanel" id="appearance" aria-labelledby="appearance-tab">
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
        <h4>Оттенок холста</h4>
        <div className="tabs">
          {(
            [
              ["default", "Базовый"],
              ["neutral", "Серый"],
              ["warm", "Тёплый"],
            ] as const
          ).map(([tone, label]) => (
            <button
              key={tone}
              type="button"
              className={(ed.data.tone || "default") === tone ? "chosen" : ""}
              onClick={() => {
                ed.data.tone = tone;
                ed.persist();
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <section>
          Контраст сетки
          <input
            aria-label="Контраст сетки"
            type="range"
            min="25"
            max="175"
            step="5"
            value={ed.data.gridContrast ?? 100}
            onChange={(e) => {
              ed.data.gridContrast = +e.target.value;
              ed.persist();
            }}
          />
          <output>{ed.data.gridContrast ?? 100}%</output>
        </section>
        <section>
          Тени панелей
          <button
            type="button"
            role="switch"
            aria-label="Тени панелей"
            aria-checked={ed.data.shadows !== false}
            onClick={() => {
              ed.data.shadows = ed.data.shadows === false;
              ed.persist();
            }}
          />
        </section>
        <section>
          <span className="brand">
            <span className="logo" />
            Jmiro 2 <small>{version}</small>
          </span>
          <kbd>{accent.toUpperCase()}</kbd>
        </section>
      </div>
    </div>
  );
}

export function BoardInfo({ ed }: { ed: Editor }) {
  const [expanded, expand] = useState(false);
  const { board, blocks } = ed;
  return (
    <div className="panel boardInfo">
      <strong>
        {board.icon} {board.name}
      </strong>
      <div>
        <Layers />
        Всего элементов<b>{blocks.length}</b>
      </div>
      <div>
        <StickyNote />
        Карточек<b>{blocks.filter((b) => b.kind === "sticky").length}</b>
      </div>
      <div>
        <Paperclip />
        Файлов
        <b>
          {blocks.filter((b) => b.src && !b.src.startsWith("data:")).length}
        </b>
      </div>
      <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
        <Users />
        Добавлено участников<b>{board.members?.length ?? 0}</b>
        <UserPlus />
      </button>
      {expanded && <Members ed={ed} board={board} />}
      <hr />
      <button onClick={() => ed.open("rename")}>
        <Pencil />
        Название и значок
      </button>
      <button onClick={() => ed.open("access")}>
        {board.publicAccess ? <Globe /> : <LockKeyhole />} Публичный доступ
      </button>
      <button onClick={() => ed.toggle("boards")}>
        <LayoutGrid />
        Все доски
      </button>
    </div>
  );
}

export function AccessPanel({ ed }: { ed: Editor }) {
  const board = ed.dialogBoard;
  return (
    <section className="accessPanel">
      <strong>
        {board.icon} {board.name}
      </strong>
      <div className="tabs">
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={!!board.publicAccess === value}
            className={!!board.publicAccess === value ? "chosen" : ""}
            onClick={() => {
              board.publicAccess = value;
              ed.persist();
            }}
          >
            {value ? <Globe /> : <LockKeyhole />}
            {value ? "Публичная" : "Закрытая"}
          </button>
        ))}
      </div>
      <Members ed={ed} board={board} />
      <p>
        Настройка сохраняется на этом компьютере. Сетевой доступ и отправка
        приглашений пока недоступны.
      </p>
    </section>
  );
}

function Members({ ed, board }: { ed: Editor; board: Board }) {
  const [name, setName] = useState("");
  const members = board.members || [];
  function save(list: string[]) {
    board.members = list;
    ed.persist();
  }
  function add() {
    const value = name.trim();
    if (value && !members.includes(value)) save([...members, value]);
    setName("");
  }
  return (
    <section className="members">
      <small>Локальный список участников</small>
      {members.map((m) => (
        <div key={m}>
          <span>{m}</span>
          <button
            type="button"
            title={"Убрать " + m}
            onClick={() => save(members.filter((n) => n !== m))}
          >
            <X />
          </button>
        </div>
      ))}
      <div>
        <input
          autoFocus
          maxLength={70}
          placeholder="Имя участника"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" title="Добавить участника" onClick={add}>
          <Plus />
        </button>
      </div>
    </section>
  );
}
