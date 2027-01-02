import {
  Connection,
  connection,
  nativeClient,
  useConnection,
  type Entry,
} from "./network";
import { openRoom } from "./room";
import { reason } from "./ServerPanel";
import { Server, Share2, Folder } from "lucide-react";
import { t } from "./i18n";
import { BoardIcon } from "./BoardIcon";
import { version } from "../package.json";
import { useEffect, useState, type CSSProperties } from "react";
import {
  Ellipsis,
  Contrast,
  SlidersHorizontal,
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
  const contrast = ed.data.light
    ? luminance > 0.27
    : luminance < (ed.data.gray ? 0.5 : 0.16);
  return {
    "--bg": ed.data.gray
      ? ed.data.tone === "warm"
        ? "#857970"
        : ed.data.tone === "neutral"
          ? "#797979"
          : undefined
      : ed.data.tone === "warm"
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
      ? ed.data.gray
        ? "color-mix(in srgb, var(--accent) 35%, var(--ink))"
        : "color-mix(in srgb, var(--accent) 64%, var(--ink))"
      : "var(--accent)",
  } as CSSProperties;
}
export function Boards({ ed }: { ed: Editor }) {
  const [menu, setMenu] = useState<{ id: string; top: number }>();
  const [query, search] = useState("");
  const [owner, choose] = useState(t("Все"));
  const [shared, setShared] = useState(connection?.login?.boards ?? []);
  const [opening, setOpening] = useState(false);
  useEffect(() => {
    const saved = nativeClient && localStorage.getItem("jmiro-server");
    if (!saved) return;
    let active = true;
    const next = connection ?? new Connection(saved);
    async function refresh() {
      if (!next.login) await next.connect();
      const { boards } = await next.call<{ boards: Entry[] }>("list");
      if (!active) return;
      next.login!.boards = boards;
      useConnection(next);
      setShared(boards);
    }
    void refresh().catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const matches = (name: string) =>
    name.toLowerCase().includes(query.trim().toLowerCase());
  const boards = ed.data.boards.filter(
    (b) =>
      (owner === t("Все") || !!b.shared === (owner === t("Сторонние"))) &&
      matches(b.name),
  );
  const serverBoards =
    owner === t("Мои") ? [] : shared.filter((b) => matches(b.name));
  const teams = ed.data.teams || [];
  const sections = [
    ...(Object.keys(categories) as Category[]).map((id) => ({
      id,
      name: t(categories[id]),
      icon: "",
    })),
    ...teams,
  ];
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
      <aside className="panel boards" aria-label={t("Доски")}>
        <header>
          <button className="brand" onClick={close}>
            <span className="logo" />
            Jmiro 2
          </button>
          <button title={t("Закрыть")} onClick={close}>
            <X />
          </button>
        </header>
        <label className="search">
          <Search size={16} />
          <input
            autoFocus={!window.JmiroAndroid}
            placeholder={t("Поиск по доскам")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <div className="tabs">
          {(
            [
              [t("Все"), LayoutGrid],
              [t("Мои"), UserRound],
              [t("Сторонние"), UsersRound],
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
          {sections.map(({ id, name, icon }) => {
            const items = boards.filter(
              (b) => (b.teamId || b.category || "local") === id,
            );
            if (query.trim() && !items.length) return null;
            return (
              <section key={id}>
                <h4>
                  {icon ? (
                    <BoardIcon icon={icon} />
                  ) : id === "local" ? (
                    <HardDrive size={16} />
                  ) : (
                    <Users size={16} />
                  )}
                  <b>{name}</b>
                  <span>{items.length}</span>
                  {icon && (
                    <>
                      <button
                        className="teamAction"
                        title={t("Изменить папку")}
                        onClick={() => ed.open("team", undefined, id)}
                      >
                        <Pencil />
                      </button>
                      <button
                        className="teamAction"
                        title={t("Добавить доску в папку")}
                        onClick={() => ed.open("new", undefined, id)}
                      >
                        <Plus />
                      </button>
                    </>
                  )}
                </h4>
                {items.map((b) => (
                  <div
                    key={b.id}
                    className={ed.board === b ? "boardRow current" : "boardRow"}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setMenu({
                        id: b.id,
                        top: Math.min(innerHeight - 208, e.clientY),
                      });
                    }}
                  >
                    <button
                      title={b.name}
                      onClick={() =>
                        ed.board === b ? close() : ed.switchBoard(b.id)
                      }
                    >
                      <BoardIcon icon={b.icon} />
                      <b>{b.name}</b>
                    </button>
                    {b.publicAccess && (
                      <Globe aria-label={t("Локальные отметки")} size={16} />
                    )}
                    <button
                      className="more"
                      title={
                        ed.board === b
                          ? t("Действия с доской")
                          : t("Действия с доской «") + b.name + "»"
                      }
                      aria-expanded={menu?.id === b.id}
                      onClick={(e) =>
                        setMenu(
                          menu?.id === b.id
                            ? undefined
                            : {
                                id: b.id,
                                top: Math.min(
                                  innerHeight - 208,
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
          {serverBoards.length > 0 && (
            <section>
              <h4>
                <Server size={16} />
                <b>{t("Общие доски")}</b>
                <span>{serverBoards.length}</span>
              </h4>
              {serverBoards.map((b) => (
                <div
                  key={b.id}
                  className={
                    "boardRow" + (ed.room?.board.id === b.id ? " current" : "")
                  }
                >
                  <button
                    title={b.name}
                    disabled={opening}
                    onClick={() => {
                      if (
                        ed.room?.board.id === b.id &&
                        ed.room.state === "online"
                      )
                        return close();
                      if (!connection) return;
                      setOpening(true);
                      void openRoom(ed, connection, b)
                        .catch((error) => ed.notify(reason(error)))
                        .finally(() => setOpening(false));
                    }}
                  >
                    <BoardIcon icon={b.icon} />
                    <b>{b.name}</b>
                  </button>
                  <button
                    className="more"
                    title={t("Поделиться")}
                    onClick={() => ed.open("accessRemote", b.id)}
                  >
                    <Share2 />
                  </button>
                </div>
              ))}
            </section>
          )}
          {!boards.length && !serverBoards.length && (
            <h4>{t("Доски не найдены")}</h4>
          )}
        </nav>
        {nativeClient && (
          <button className="serverButton" onClick={() => ed.open("server")}>
            <Server />
            {t("Совместная работа")}
          </button>
        )}
        <button className="newTeam" onClick={() => ed.open("team")}>
          <Folder />
          {t("Новая папка")}
        </button>
        <button className="primary" onClick={() => ed.open("new")}>
          <Plus />
          {t("Новая доска")}
        </button>
        {menu && (
          <div
            role="menu"
            style={{ top: menu.top }}
            className="panel boardActions"
          >
            <button role="menuitem" onClick={() => ed.open("rename", menu.id)}>
              <Pencil /> {t("Название и значок")}
            </button>
            <button role="menuitem" onClick={() => ed.open("access", menu.id)}>
              <Globe /> {t("Локальные отметки")}
            </button>
            {nativeClient && (
              <button role="menuitem" onClick={() => ed.open("share", menu.id)}>
                <Share2 />
                {t("Поделиться")}
              </button>
            )}
            <hr />
            <button
              role="menuitem"
              className="danger"
              disabled={ed.data.boards.length === 1}
              onClick={() => ed.open("delete", menu.id)}
            >
              <Trash2 /> {t("Удалить доску")}
            </button>
          </div>
        )}
        <hr />
        <footer>
          <button title={t("Настройки")} onClick={() => ed.open("settings")}>
            <Settings />
            {t("Настройки")}
          </button>
          <button title={t("Профиль")} onClick={() => ed.open("profile")}>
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
  const [globalTab, setGlobalTab] = useState(true);
  const language = ed.data.language || "ru";
  const pick = (c: string) => {
    ed.data.accent = c;
    ed.persist();
  };
  return (
    <div className="appearance">
      <div role="tablist" aria-label={t("Разделы настроек")}>
        <button
          type="button"
          role="tab"
          id="appearance-tab"
          aria-selected={!globalTab}
          onClick={() => setGlobalTab(false)}
          aria-controls="appearance"
        >
          <Palette />
          {t("Оформление")}
        </button>
        <button
          type="button"
          role="tab"
          id="global-tab"
          aria-controls="global"
          aria-selected={globalTab}
          onClick={() => setGlobalTab(true)}
        >
          <SlidersHorizontal />
          {t("Глобальные")}
        </button>
      </div>
      {globalTab ? (
        <div role="tabpanel" id="global" aria-labelledby="global-tab">
          <h4>{t("Язык интерфейса")}</h4>
          <div className="tabs">
            {(["ru", "en"] as const).map((lang) => (
              <button
                type="button"
                key={lang}
                lang={lang}
                aria-pressed={lang === language}
                className={lang === language ? "chosen" : ""}
                onClick={() => {
                  ed.data.language = lang;
                  document.documentElement.lang = lang;
                  ed.persist();
                }}
              >
                {lang === "ru" ? "Русский" : "English"}
              </button>
            ))}
          </div>
          <h4>{t("О приложении")}</h4>
          <section>
            <span className="brand">
              <span className="logo" />
              Jmiro 2
            </span>
            <kbd>v{version}</kbd>
          </section>
          <section>
            {t("Дата выпуска")}
            <time dateTime="2027-01-02">
              {new Date(2027, 0, 2).toLocaleDateString(
                language === "en" ? "en-US" : "ru-RU",
                { dateStyle: "long" },
              )}
            </time>
          </section>
          <section>
            {t("Доски на устройстве")}
            <b>{ed.data.boards.length}</b>
          </section>
          <section>
            {t("Папки")}
            <b>{ed.data.teams?.length || 0}</b>
          </section>
          <p>
            {t(
              "Доски и вложения сохраняются автоматически на этом компьютере.",
            )}
          </p>
          <button
            type="button"
            className="helpLink"
            onClick={() => ed.open("help")}
          >
            <LayoutGrid />
            {t("Управление доской")}
          </button>
        </div>
      ) : (
        <div role="tabpanel" id="appearance" aria-labelledby="appearance-tab">
          <h4>{t("Тема")}</h4>
          <div className="tabs">
            {(["dark", "gray", "light"] as const).map((theme) => (
              <button
                key={theme}
                type="button"
                className={
                  (ed.data.gray ? "gray" : ed.data.light ? "light" : "dark") ===
                  theme
                    ? "chosen"
                    : ""
                }
                onClick={() => {
                  ed.data.light = theme === "light";
                  ed.data.gray = theme === "gray";
                  ed.persist();
                }}
              >
                {theme === "gray" ? (
                  <Contrast />
                ) : theme === "light" ? (
                  <Sun />
                ) : (
                  <Moon />
                )}
                {theme === "gray"
                  ? t("Серая")
                  : theme === "light"
                    ? t("Светлая")
                    : t("Тёмная")}
              </button>
            ))}
          </div>
          <h4>{t("Акцентный цвет")}</h4>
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
              title={t("Свой акцент")}
              value={accent}
              onChange={(e) => pick(e.target.value)}
            />
          </div>
          <h4>{t("Оттенок холста")}</h4>
          <div className="tabs">
            {(
              [
                ["default", t("Базовый")],
                ["neutral", t("Серый")],
                ["warm", t("Тёплый")],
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
            {t("Контраст сетки")}
            <input
              aria-label={t("Контраст сетки")}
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
            {t("Тени панелей")}
            <button
              type="button"
              role="switch"
              aria-label={t("Тени панелей")}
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
      )}
    </div>
  );
}

export function BoardInfo({ ed }: { ed: Editor }) {
  const [expanded, expand] = useState(false);
  const { board, blocks } = ed;
  return (
    <div className="panel boardInfo">
      <strong>
        <BoardIcon icon={board.icon} /> {board.name}
      </strong>
      <div>
        <Layers />
        {t("Всего элементов")}
        <b>{blocks.length}</b>
      </div>
      <div>
        <StickyNote />
        {t("Карточек")}
        <b>{blocks.filter((b) => b.kind === "sticky").length}</b>
      </div>
      <div>
        <Paperclip />
        {t("Файлов")}
        <b>
          {blocks.filter((b) => b.src && !b.src.startsWith("data:")).length}
        </b>
      </div>
      {ed.room ? (
        <>
          <button onClick={() => ed.open("server")}>
            <Server />
            {t("Совместная работа")}
          </button>
          <button onClick={() => ed.open("accessRemote", board.id)}>
            <Share2 />
            {t("Поделиться")}
          </button>
        </>
      ) : (
        <>
          {nativeClient && (
            <button onClick={() => ed.open("share", board.id)}>
              <Share2 />
              {t("Поделиться")}
            </button>
          )}
          <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
            <Users />
            {t("Локальный список имён")}
            <b>{board.members?.length ?? 0}</b>
            <UserPlus />
          </button>
          {expanded && <Members ed={ed} board={board} />}
          <hr />
          <button onClick={() => ed.open("rename")}>
            <Pencil />
            {t("Название и значок")}
          </button>
          <button onClick={() => ed.open("access")}>
            {board.publicAccess ? <Globe /> : <LockKeyhole />}{" "}
            {t("Локальные отметки")}
          </button>
        </>
      )}
      <button onClick={() => ed.toggle("boards")}>
        <LayoutGrid />
        {t("Все доски")}
      </button>
    </div>
  );
}

export function AccessPanel({ ed }: { ed: Editor }) {
  const board = ed.dialogBoard;
  return (
    <section className="accessPanel">
      <strong>
        <BoardIcon icon={board.icon} /> {board.name}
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
            {value ? t("Публичная") : t("Закрытая")}
          </button>
        ))}
      </div>
      <Members ed={ed} board={board} />
      <p>
        {t(
          "Это локальные отметки. Для работы по сети откройте «Совместная работа» в приложении и создайте общую копию.",
        )}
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
      <small>{t("Локальный список участников")}</small>
      {members.map((m) => (
        <div key={m}>
          <span>{m}</span>
          <button
            type="button"
            title={t("Убрать ") + m}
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
          placeholder={t("Имя участника")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" title={t("Добавить участника")} onClick={add}>
          <Plus />
        </button>
      </div>
    </section>
  );
}
