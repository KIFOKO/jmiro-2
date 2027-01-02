import { TaskPanel } from "./Task";
import { mobile } from "./touch";
import { Menu, ListChecks, PanelRightOpen, Ellipsis } from "lucide-react";
import { ServerPanel, Presence, Status } from "./ServerPanel";
import { reactions, type Reaction } from "./network";
import { t } from "./i18n";
import { formatList, toggleList, listStyle, type ListStyle } from "./lists";
import { BoardIcon, boardEmoji } from "./BoardIcon";
import { Boards, SettingsPanel, BoardInfo, AccessPanel } from "./Boards";
import { BoardSearch } from "./Search";
import { Shortcuts } from "./Shortcuts";
import { createPortal } from "react-dom";
import { stickers } from "./stickers";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import {
  MousePointer2,
  Paperclip,
  Presentation,
  FileText,
  SquarePlus,
  Type,
  Shapes,
  StickyNote,
  Smile,
  MessageCircle,
  Undo2,
  Redo2,
  ArrowUpRight,
  Frame,
  Link2,
  Minus,
  Plus,
  ChevronDown,
  Sun,
  Contrast,
  Moon,
  Maximize,
  Minimize,
  ScanSearch,
  UserRoundPen,
  CircleHelp,
  Check,
  Trash2,
  Pencil,
  Eraser,
  List,
  ListOrdered,
  X,
  Circle,
  Square,
  Triangle,
  Diamond,
  Copy,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  Clipboard,
  Search,
  Grid2X2,
  Grip,
  Ban,
  Baseline,
  BringToFront,
  SendToBack,
  ArrowUp,
  ArrowDown,
  PartyPopper,
  TypeOutline,
  Spline,
  ArrowRight,
  SquareDashed,
  CheckCheck,
  type LucideIcon,
} from "lucide-react";
import {
  editable,
  basicShapes,
  Editor,
  inks,
  papers,
  type Tool,
} from "./editor";
import {
  categories,
  groupFill,
  clamp,
  extent,
  fonts,
  uid,
  type Block,
  type Kind,
} from "./geometry";
const blockColors = [...new Set([...inks, ...papers])];
const emoji =
  "😀 😊 🥰 😎 🤩 🤔 😂 🥳 🙃 😍 😭 😱 👍 👎 👏 🙌 🤝 ✌️ 💪 👀 ❤️ 💛 💚 💙 🔥 ✨ ⭐ 💡 🎯 🚀 🎉 🏆 ✅ ❌ ❗ ❓ 📍 📌 ⚡ 🌈 🌊 🍀 🌱 🌵 🌍 🌙 🌞 🏔️ ⛺ 🏝️ ✈️ 🐈 🐶 🦊 🐻 🐳 🍕 ☕ 🎨 📚".split(
    " ",
  );
const shapes = (): [Kind, string, LucideIcon][] => [
  ["line", t("Линия"), Minus],
  ["arrow", t("Стрелка"), ArrowUpRight],
  ["rect", t("Прямоугольник"), Square],
  ["ellipse", t("Эллипс"), Circle],
  ["diamond", t("Ромб"), Diamond],
  ["triangle", t("Треугольник"), Triangle],
];
const types = (): [Kind | "file", string, LucideIcon][] => [
  ["file", t("Файл"), Paperclip],
  ["sticky", t("Карточка"), StickyNote],
  ["task", t("Задача"), ListChecks],
  ["group", t("Группа"), Frame],
  ["link", t("Ссылка"), Link2],
  ["arrow", t("Стрелка"), ArrowUpRight],
];
function Btn({
  label,
  icon: Icon,
  active,
  disabled,
  onClick,
  children,
  tip = true,
}: {
  label: string;
  icon?: LucideIcon;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children?: ReactNode;
  tip?: boolean;
}) {
  return (
    <button
      aria-label={label}
      title={tip ? label : undefined}
      disabled={disabled}
      onClick={onClick}
      className={active ? "chosen" : ""}
    >
      {Icon && <Icon />}
      {children}
    </button>
  );
}
function Palette({
  colors,
  onPick,
  value,
}: {
  colors: string[];
  onPick: (c: string) => void;
  value?: string;
}) {
  return (
    <div className="palette">
      {colors.map((c, i) => (
        <button
          key={c}
          title={
            c === "var(--ink)"
              ? t("Цвет темы")
              : c === "var(--accent)"
                ? t("Акцентный цвет")
                : c
          }
          aria-label={t("Цвет ") + (i + 1)}
          style={{ background: c }}
          className={c === value ? "picked" : ""}
          onClick={() => onPick(c)}
        />
      ))}
    </div>
  );
}
function DrawStyle({ ed }: { ed: Editor }) {
  const arrow = ed.tool === "arrow";
  const erase = ed.tool === "eraser" && ed.menu !== "shapes";
  const size = erase ? ed.eraserWidth : ed.width;
  const min = erase ? 6 : 1,
    max = erase ? 96 : 36;
  const title = erase ? t("Диаметр тёрки") : t("Толщина");
  return (
    <>
      {!erase && (
        <Palette
          colors={inks}
          onPick={(c) => {
            if (arrow) ed.arrowColor = c;
            else ed.color = c;
            ed.redraw();
          }}
          value={arrow ? ed.arrowColor : ed.color}
        />
      )}
      <label className="slider" title={title}>
        {ed.menu === "shapes" && t("Толщина")}
        <span>
          <input
            aria-label={title}
            type="range"
            min={min}
            max={max}
            value={size}
            style={
              {
                "--progress": ((size - min) / (max - min)) * 100 + "%",
              } as CSSProperties
            }
            onChange={(e) => {
              if (erase) ed.eraserWidth = +e.target.value;
              else ed.width = +e.target.value;
              ed.redraw();
            }}
            onPointerUp={(e) => e.currentTarget.blur()}
          />
        </span>
        <output>{size}</output>
      </label>
    </>
  );
}
function Toolbar({ ed }: { ed: Editor }) {
  const input = useRef<HTMLInputElement>(null);
  const hover = useRef(0);
  const auto = useRef(false);
  const full = !!ed.fullDocument;
  const drawing = ed.tool === "draw" || ed.tool === "eraser";
  const menu = drawing && (!ed.menu || ed.menu === "brush") ? "brush" : ed.menu;
  const button = (tool: Tool, label: string, icon: LucideIcon, menu = "") => (
    <Btn
      label={label}
      icon={icon}
      active={ed.tool === tool}
      onClick={() => {
        auto.current = false;
        ed.choose(tool, ed.menu === menu ? "" : menu);
      }}
    />
  );
  const choose = (type: Kind | "file") => {
    auto.current = false;
    if (type === "file") {
      const file = input.current!;
      file.value = "";
      file.click();
      ed.menu = "";
      ed.redraw();
    } else if (type === "link") ed.open("link");
    else if (type === "sticky") {
      ed.choose("sticky", "papers");
    } else ed.choose(type);
  };
  return (
    <div
      className={full ? "leftbar presenting" : "leftbar"}
      onMouseLeave={() => {
        clearTimeout(hover.current);
        if (auto.current && ed.menu === "blocks") {
          ed.menu = "";
          ed.redraw();
        }
        auto.current = false;
      }}
    >
      <input
        type="file"
        multiple
        hidden
        ref={input}
        onChange={(e) => ed.addFiles([...(e.target.files || [])], ed.cam)}
      />
      <div className="panel tools">
        {button("cursor", t("Курсор (V)"), MousePointer2)}
        <Btn
          label={t("Рисование (B)")}
          icon={ed.tool === "eraser" ? Eraser : Pencil}
          active={drawing}
          onClick={() => {
            auto.current = false;
            ed.choose(drawing && menu === "brush" ? "cursor" : "draw");
          }}
        />
        <Btn
          label={t("Указка (P)")}
          active={ed.tool === "laser"}
          onClick={() => ed.choose("laser")}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 17 13 7l4 4L7 21zM10 10l4 4M17 5l2-3M20 8l3-1M13 4l-1-3M20 12l2 2" />
          </svg>
        </Btn>
        {!full && (
          <>
            <hr />
            <div
              className="insert"
              onMouseEnter={() => {
                if (!ed.menu && !ed.gesture && !drawing)
                  hover.current = window.setTimeout(() => {
                    auto.current = true;
                    ed.menu = "blocks";
                    ed.redraw();
                  }, 220);
              }}
              onMouseLeave={() => clearTimeout(hover.current)}
            >
              <Btn
                label={t("Вставить блок")}
                icon={SquarePlus}
                active={ed.menu === "blocks" || ed.tool === "group"}
                onClick={() => {
                  clearTimeout(hover.current);
                  if (!auto.current) ed.toggle("blocks");
                  auto.current = false;
                }}
              />
            </div>
            {button("text", t("Текст (T)"), Type)}
            <Btn
              label={t("Линии и фигуры")}
              icon={Shapes}
              active={shapes().some((s) => s[0] === ed.tool)}
              onClick={() => {
                auto.current = false;
                ed.toggle("shapes");
              }}
            />
            <Btn
              label={t("Эмодзи и стикеры")}
              icon={Smile}
              active={ed.tool === "emoji" || ed.menu === "notes"}
              onClick={() => {
                auto.current = false;
                ed.choose("cursor", ed.menu === "notes" ? "" : "notes");
              }}
            />
            {button("comment", t("Комментарий (C)"), MessageCircle)}
          </>
        )}
      </div>
      {!full && (
        <div className="panel tools history">
          <Btn
            label={t("Отменить (Ctrl+Z)")}
            icon={Undo2}
            disabled={!ed.undoStack.length}
            onClick={() => ed.undo()}
          />
          <Btn
            label={t("Повторить (Ctrl+Shift+Z)")}
            icon={Redo2}
            disabled={!ed.redoStack.length}
            onClick={() => ed.undo(true)}
          />
        </div>
      )}
      {["brush", "blocks", "shapes", "notes", "papers"].includes(menu) && (
        <div
          className={"panel fly " + menu}
          onMouseEnter={() => clearTimeout(hover.current)}
        >
          {ed.menu === "blocks" ? (
            <>
              <h4>{t("Вставить блок")}</h4>
              {types().map(([kind, name, Icon]) => (
                <button key={kind} onClick={() => choose(kind)}>
                  <Icon />
                  {name}
                </button>
              ))}
            </>
          ) : menu === "notes" ? (
            <Reactions ed={ed} />
          ) : menu === "papers" ? (
            <Palette
              colors={papers}
              value={ed.paper}
              onPick={(c) => {
                ed.paper = c;
                ed.choose("sticky");
              }}
            />
          ) : (
            <>
              {ed.menu === "shapes" ? (
                <div className="shapelist">
                  {shapes().map(([kind, name, Icon]) => (
                    <Btn
                      key={kind}
                      label={name}
                      icon={Icon}
                      active={ed.tool === kind}
                      onClick={() => ed.choose(kind, "shapes")}
                    />
                  ))}
                </div>
              ) : (
                <>
                  <Btn
                    label={t("Карандаш (B)")}
                    icon={Pencil}
                    active={ed.tool === "draw"}
                    onClick={() => ed.choose("draw")}
                  />
                  <Btn
                    label={t("Тёрка (E)")}
                    icon={Eraser}
                    active={ed.tool === "eraser"}
                    onClick={() => ed.choose("eraser")}
                  />
                  <hr />
                </>
              )}
              <DrawStyle ed={ed} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
function Reactions({ ed }: { ed: Editor }) {
  const [tab, setTab] = useState(t("Все"));
  const [query, setQuery] = useState("");
  const q = query.toLowerCase().trim();
  const names = t(
    "улыбка радость любовь круто восторг думаю смех праздник улыбка любовь грусть страх да нет аплодисменты ура договор победа сила глаза сердце сердце сердце сердце огонь блеск звезда идея цель ракета праздник кубок да нет важно вопрос место кнопка молния радуга волна клевер росток кактус земля луна солнце горы палатка остров самолёт кот собака лиса медведь кит пицца кофе краски книги",
  ).split(" ");
  const icons = emoji.filter((s, i) => (s + " " + names[i]).includes(q));
  const images = stickers().filter((s) => s.name.toLowerCase().includes(q));
  const select = (src: string, s = "") => {
    ed.sticker = src;
    ed.emoji = s;
    ed.choose("emoji");
  };
  return (
    <>
      <label className="search">
        <Search size={16} />
        <input
          autoFocus
          placeholder={t("Поиск")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="tabs">
        {[t("Все"), t("Стикеры"), t("Эмодзи")].map((t) => (
          <Btn key={t} label={t} active={tab === t} onClick={() => setTab(t)}>
            {t}
          </Btn>
        ))}
      </div>
      <div className="results">
        {tab !== t("Эмодзи") && !!images.length && (
          <div className="stickers">
            {images.map(({ name, src }) => (
              <button key={name} title={name} onClick={() => select(src)}>
                <img src={src} />
              </button>
            ))}
          </div>
        )}
        {tab !== t("Стикеры") && !!icons.length && (
          <div className="emojis">
            {icons.map((s) => (
              <button key={s} onClick={() => select("", s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {(!icons.length || tab === t("Стикеры")) &&
          (!images.length || tab === t("Эмодзи")) && (
            <h4>{t("Ничего не найдено")}</h4>
          )}
      </div>
    </>
  );
}

function Header({ ed }: { ed: Editor }) {
  const { board } = ed;
  const [full, setFull] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const update = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  return (
    <>
      <div className="top">
        <div className="panel titlebar">
          <button
            className="brand"
            title={t("Все доски")}
            onClick={() => ed.toggle("boards")}
          >
            <span className="logo" />
            Jmiro 2
          </button>
          <hr />
          <button
            className="boardTitle"
            title={t("О доске")}
            aria-expanded={ed.menu === "info"}
            onClick={() => ed.toggle("info")}
          >
            <BoardIcon icon={board.icon} />
            <b>{board.name}</b>
            <ChevronDown />
          </button>
        </div>
        {ed.menu === "info" && <BoardInfo ed={ed} />}
        {ed.menu === "boards" && <Boards ed={ed} />}
      </div>
      <div className="rightTop">
        {ed.room ? (
          <Status ed={ed} />
        ) : (
          <div className="status" title={t("Локальное хранилище")}>
            <CheckCheck />
            {ed.saving}
          </div>
        )}
        <div className="panel row">
          <Btn
            label={
              ed.data.gray
                ? t("Тёмная тема")
                : ed.data.light
                  ? t("Серая тема")
                  : t("Светлая тема")
            }
            icon={ed.data.gray ? Moon : ed.data.light ? Contrast : Sun}
            onClick={() => {
              const dark = !ed.data.light && !ed.data.gray;
              ed.data.gray = ed.data.light;
              ed.data.light = dark;
              ed.persist();
            }}
          />
          <Btn
            label={t("Реакции на весь экран")}
            icon={PartyPopper}
            active={ed.menu === "globalEmoji"}
            onClick={() => ed.toggle("globalEmoji")}
          />
          <hr />
          <Btn
            label={t("Поиск на доске")}
            icon={Search}
            active={ed.menu === "search"}
            onClick={() => ed.toggle("search")}
          />
          {mobile() ? (
            <Btn
              label={t("Меню доски")}
              icon={Menu}
              onClick={() => {
                ed.contextAt = { x: innerWidth / 2, y: innerHeight / 2 };
                ed.toggle("context");
              }}
            />
          ) : (
            <Btn
              label={
                full
                  ? t("Выйти из полноэкранного режима")
                  : t("Полноэкранный режим")
              }
              icon={full ? Minimize : Maximize}
              onClick={() => {
                if (document.fullscreenElement) document.exitFullscreen();
                else document.documentElement.requestFullscreen();
              }}
            />
          )}
        </div>
      </div>
    </>
  );
}
function PropertyBar({ ed }: { ed: Editor }) {
  const b = ed.focus;
  if (
    ed.selection.length > 1 &&
    !ed.menu &&
    !ed.gesture &&
    !ed.editing &&
    ed.tool === "cursor" &&
    ed.selection.every(
      (id) => ed.map.get(id)?.kind === "sticky" && !ed.blockLocked(id),
    )
  ) {
    const ids = new Set(ed.selection);
    const apply = (color?: string) =>
      ed.commit(
        ed.blocks.map((item) =>
          ids.has(item.id)
            ? { ...item, ...(color ? { color } : ed.newTask()) }
            : item,
        ),
      );
    return (
      <div className="panel batchCards">
        <Btn
          icon={ListChecks}
          label={t("Преобразовать в задачу")}
          onClick={() => apply()}
        />
        <Palette colors={papers} onPick={apply} />
      </div>
    );
  }
  if (
    !b ||
    ![
      ...basicShapes,
      "text",
      "sticky",
      "task",
      "group",
      "arrow",
      "line",
      "draw",
      "pdf",
      "slides",
    ].includes(b.kind) ||
    (ed.editing && (b.kind !== "text" || mobile())) ||
    ed.gesture ||
    (ed.menu && ed.menu !== "connect") ||
    ed.tool !== "cursor"
  )
    return null;
  const box = extent(b, ed.map);
  const p = ed.screen({ x: box.x + box.w / 2, y: box.y });
  if (
    p.x + (box.w * ed.cam.z) / 2 < 0 ||
    p.x - (box.w * ed.cam.z) / 2 > innerWidth ||
    p.y + box.h * ed.cam.z < 0 ||
    p.y > innerHeight
  )
    return null;
  const below =
    p.y < (b.kind === "group" ? 200 : 165) &&
    p.y + box.h * ed.cam.z < innerHeight - 108;
  const text = b.kind === "text";
  const margin = text
    ? ed.editing
      ? 60
      : innerWidth <= 780
        ? 304
        : innerWidth <= 900
          ? 350
          : 400
    : basicShapes.includes(b.kind)
      ? 385
      : 365;
  const midpoint = (innerWidth + (text ? 80 : 0)) / 2;
  const style: CSSProperties = {
    left: clamp(
      p.x,
      Math.min(midpoint, margin + (text ? 80 : 0)),
      Math.max(midpoint, innerWidth - margin),
    ),
    top: clamp(
      below
        ? p.y + box.h * ed.cam.z + 34
        : p.y - (b.kind === "group" ? 105 : 82),
      84,
      innerHeight - 74,
    ),
  };
  if (b.kind === "task" && !mobile()) {
    const width = Math.min(568, innerWidth * 0.46);
    const onLeft = p.x > innerWidth / 2 + 40;
    const min = onLeft ? width + 110 : 90,
      max = innerWidth - (onLeft ? 12 : width + 30);
    style.left = clamp(
      p.x,
      Math.min((min + max) / 2, min + 222),
      Math.max((min + max) / 2, max - 222),
    );
    style.maxWidth = max - min;
  }
  return (
    <div
      className={
        "panel row props" +
        (b.kind === "task" ? " taskProps" : "") +
        (p.y < 220 && p.y + box.h * ed.cam.z < innerHeight - 245
          ? " dockLow"
          : "") +
        (basicShapes.includes(b.kind) ? " shapeProps" : "")
      }
      style={style}
    >
      {ed.editing ? (
        <ListButtons ed={ed} b={b} />
      ) : (
        <>
          {b.kind === "text" ||
          b.kind === "sticky" ||
          b.kind === "task" ||
          basicShapes.includes(b.kind) ? (
            <Formatting
              key={b.id}
              b={b}
              ed={ed}
              above={
                Number(style.top) > innerHeight / 2 ||
                (!below && Number(style.top) > 250)
              }
              barTop={Number(style.top)}
            />
          ) : b.kind === "group" || b.from ? (
            <LineSettings
              key={b.id}
              b={b}
              ed={ed}
              above={Number(style.top) > innerHeight / 2}
            />
          ) : (
            b.kind === "draw" && (
              <Palette
                colors={inks}
                value={b.color}
                onPick={(color) => ed.patch(b.id, { color })}
              />
            )
          )}
          {(b.kind === "pdf" || b.kind === "slides") && (
            <Btn
              label={
                b.kind === "pdf" ? t("Как презентация") : t("Как документ")
              }
              icon={b.kind === "pdf" ? Presentation : FileText}
              onClick={() =>
                ed.patch(b.id, {
                  kind: b.kind === "pdf" ? "slides" : "pdf",
                  scroll: false,
                })
              }
            />
          )}
        </>
      )}
    </div>
  );
}
function ListButtons({ ed, b }: { ed: Editor; b: Block }) {
  const style = listStyle(b.text || "");
  const apply = (kind: ListStyle) => {
    const input = document.activeElement;
    if (ed.editing && input instanceof HTMLTextAreaElement)
      toggleList(input, kind);
    else ed.patch(b.id, { text: formatList(b.text || "", kind) });
  };
  return (
    <div className="listButtons" onMouseDown={(e) => e.preventDefault()}>
      <Btn
        label={t("Маркированный список")}
        active={!ed.editing && style === "bullet"}
        icon={List}
        onClick={() => apply("bullet")}
      />
      <Btn
        label={t("Нумерованный список")}
        active={!ed.editing && style === "number"}
        icon={ListOrdered}
        onClick={() => apply("number")}
      />
    </div>
  );
}
function Formatting({
  barTop,
  b,
  ed,
  above,
}: {
  b: Block;
  ed: Editor;
  above: boolean;
  barTop: number;
}) {
  const [popup, setPopup] = useState("");
  const full = b.kind !== "sticky" && b.kind !== "task";
  const plain = b.kind === "text";
  const write = (value: Partial<Block>) => ed.patch(b.id, value);
  const font = b.font || (b.hand ? "Caveat" : "Inter");
  const size = b.size || 24;
  const auto = !b.size;
  const currentSize = () => {
    if (!auto) return size;
    const letter = document.querySelector(`.object[data-id="${b.id}"] .letter`);
    return letter ? parseFloat(getComputedStyle(letter).fontSize) : size;
  };
  const align = b.align || (plain ? "left" : "center"),
    vertical = b.vertical || (plain ? "start" : "center");
  function colorKeyFor(name: string) {
    if (name === t("Фон")) return full ? "background" : "color";
    if (name === t("Цвет фигуры")) return "color";
    if (name === t("Обводка")) return "outline";
    return plain ? "color" : "textColor";
  }
  const colorKey = colorKeyFor(popup);
  const value = b[colorKey];
  function picker(name: string, Icon?: LucideIcon) {
    const c = b[colorKeyFor(name)];
    return (
      <button
        title={name}
        aria-label={name}
        className={popup === name ? "chosen" : ""}
        onClick={() => setPopup(popup === name ? "" : name)}
      >
        {Icon ? (
          <span
            className="swatch"
            style={{
              borderColor:
                c || (name === t("Обводка") ? "transparent" : "currentColor"),
            }}
          >
            <Icon />
          </span>
        ) : (
          <ColorDot color={c} />
        )}
      </button>
    );
  }
  return (
    <>
      {b.kind === "sticky" && (
        <Btn
          icon={UserRoundPen}
          active={b.showAuthor}
          label={b.showAuthor ? t("Скрыть автора") : t("Показать автора")}
          onClick={() => ed.patch(b.id, { showAuthor: !b.showAuthor })}
        />
      )}
      {b.kind === "sticky" && (
        <Btn
          label={t("Преобразовать в задачу")}
          icon={ListChecks}
          onClick={() => {
            ed.patch(b.id, ed.newTask());
            if (mobile()) ed.toggle("task");
          }}
        />
      )}
      {basicShapes.includes(b.kind) && (
        <Btn
          label={t("Текст внутри фигуры")}
          icon={Type}
          onClick={() => ed.edit(b.id)}
        />
      )}
      {full && (
        <div className="fontPicker">
          <select
            title={t("Шрифт")}
            value={font}
            style={{ fontFamily: fonts[font] }}
            onChange={(e) =>
              write({ font: e.target.value as Block["font"], hand: false })
            }
          >
            {Object.entries(fonts).map(([name, family]) => (
              <option key={name} style={{ fontFamily: family }}>
                {name}
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </div>
      )}
      <Btn
        label={t("Автоматический размер")}
        active={auto}
        onClick={() => write({ size: auto ? currentSize() : undefined })}
      >
        {t("Авто")}
      </Btn>
      <Btn
        label={t("Уменьшить шрифт")}
        icon={Minus}
        onClick={() => write({ size: Math.max(8, currentSize() - 2) })}
      />
      <input
        key={auto ? "auto" : size}
        type="number"
        title={t("Размер шрифта")}
        defaultValue={auto ? "" : size}
        placeholder="—"
        min={8}
        max={512}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          if (auto && !e.target.value) return;
          const n = clamp(+e.target.value || size, 8, 512);
          e.target.value = String(n);
          if (auto || n !== size) write({ size: n });
        }}
      />
      <Btn
        label={t("Увеличить шрифт")}
        icon={Plus}
        onClick={() => write({ size: Math.min(512, currentSize() + 2) })}
      />
      <hr />
      <Btn
        label={t("Полужирный")}
        icon={Bold}
        active={b.bold}
        onClick={() => write({ bold: !b.bold })}
      />
      <Btn
        label={t("Курсив")}
        icon={Italic}
        active={b.italic}
        onClick={() => write({ italic: !b.italic })}
      />
      <Btn
        label={t("Подчёркнутый")}
        icon={Underline}
        active={b.underline}
        onClick={() => write({ underline: !b.underline })}
      />
      {full && (
        <Btn
          label={t("Зачёркнутый")}
          icon={Strikethrough}
          active={b.strike}
          onClick={() => write({ strike: !b.strike })}
        />
      )}
      <hr />
      <Btn
        label={t("Выравнивание по горизонтали")}
        icon={
          { left: AlignLeft, center: AlignCenter, right: AlignRight }[align]
        }
        onClick={() =>
          write({
            align:
              align === "left"
                ? "center"
                : align === "center"
                  ? "right"
                  : "left",
          })
        }
      />
      <Btn
        label={t("Выравнивание по вертикали")}
        icon={
          {
            start: AlignVerticalJustifyStart,
            center: AlignVerticalJustifyCenter,
            end: AlignVerticalJustifyEnd,
          }[vertical]
        }
        onClick={() =>
          write({
            vertical:
              vertical === "start"
                ? "center"
                : vertical === "center"
                  ? "end"
                  : "start",
          })
        }
      />
      {plain && <ListButtons ed={ed} b={b} />}
      {picker(t("Цвет текста"), Baseline)}
      {full && picker(t("Обводка"), TypeOutline)}
      {b.kind !== "task" && picker(t("Фон"))}
      {basicShapes.includes(b.kind) && picker(t("Цвет фигуры"))}
      {popup && (
        <div
          className="panel colors"
          style={
            above
              ? { bottom: 54, maxHeight: barTop - 16 }
              : { top: 54, maxHeight: innerHeight - barTop - 64 }
          }
        >
          <Palette
            value={value}
            colors={popup === t("Фон") ? papers : blockColors}
            onPick={(c) => write({ [colorKey]: c })}
          />
          <label>
            {t("Свой цвет")}
            <input
              type="color"
              title={t("Свой цвет")}
              value={value?.startsWith("#") ? value : "#888888"}
              onChange={(e) => write({ [colorKey]: e.target.value })}
            />
          </label>
          {full && popup === t("Фон") && (
            <Btn
              label={t("Без фона")}
              icon={Ban}
              onClick={() => write({ background: undefined })}
            />
          )}
          {popup === t("Обводка") && (
            <Btn
              label={t("Без обводки")}
              icon={Ban}
              onClick={() => write({ outline: undefined })}
            />
          )}
        </div>
      )}
    </>
  );
}

function BoardMenu({ ed }: { ed: Editor }) {
  const { board, contextAt: p } = ed;
  return (
    <div
      className="panel context"
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: clamp(p.x, 8, innerWidth - 300),
        top: clamp(p.y, 8, innerHeight - 490),
      }}
    >
      <button onClick={() => ed.fit()}>
        <ScanSearch />
        {t("Показать всё")}
        <kbd>Ctrl + 0</kbd>
      </button>
      <button onClick={() => ed.pasteHere()}>
        <Clipboard />
        {t("Вставить")}
        <kbd>Ctrl + V</kbd>
      </button>
      <hr />
      <h4>{t("Режим сетки")}</h4>
      <div className="tabs">
        {(
          [
            ["lines", t("Сетка"), Grid2X2],
            ["dots", t("Точки"), Grip],
            ["none", t("Без сетки"), Ban],
          ] as const
        ).map(([grid, name, Icon]) => (
          <Btn
            key={grid}
            label={name}
            icon={Icon}
            active={(board.grid || "lines") === grid}
            onClick={() => {
              board.grid = grid;
              ed.persist();
            }}
          >
            {name}
          </Btn>
        ))}
      </div>
      <hr />
      {(["snapMove", "snapSize"] as const).map((key) => (
        <button
          role="menuitemcheckbox"
          aria-checked={!!board[key]}
          key={key}
          onClick={() => {
            board[key] = !board[key];
            ed.persist();
          }}
        >
          <span>{board[key] && <Check size={17} />}</span>
          {key === "snapMove"
            ? t("Движение блоков по сетке")
            : t("Масштабирование по сетке")}
        </button>
      ))}
      <hr />
      <h4>{t("Направляющие")}</h4>
      {(
        [
          ["guides", t("Вертикальные и горизонтальные")],
          ["diagonals", t("Диагональные")],
          ["screenOnly", t("Только в пределах экрана")],
          ["distances", t("Показывать расстояния")],
        ] as const
      ).map(([key, title]) => {
        const enabled = board[key] ?? key === "guides";
        return (
          <button
            role="menuitemcheckbox"
            key={key}
            aria-checked={enabled}
            onClick={() => {
              board[key] = !enabled;
              ed.persist();
            }}
          >
            <span>{enabled && <Check size={17} />}</span>
            {title}
          </button>
        );
      })}
    </div>
  );
}
function Dialog({ ed }: { ed: Editor }) {
  const team = ed.dialog === "team";
  const [icon, setIcon] = useState(
    team
      ? ed.dialogTeam?.icon || "👥"
      : ed.dialog === "new"
        ? "📝"
        : ed.dialogBoard.icon,
  );
  const [name, setName] = useState(
    team
      ? ed.dialogTeam?.name || ""
      : ed.dialog === "rename"
        ? ed.dialogBoard.name
        : ed.dialog === "profile"
          ? ed.data.profile || ""
          : "",
  );
  const [category, setCategory] = useState(
    ed.dialog === "rename"
      ? ed.dialogBoard.teamId || ed.dialogBoard.category || "local"
      : ed.dialogTeamId || "local",
  );
  const [shared, setShared] = useState(
    ed.dialog === "rename" && !!ed.dialogBoard.shared,
  );
  const title: Record<string, string> = {
    access: t("Локальные отметки"),
    settings: t("Настройки"),
    profile: t("Локальный профиль"),
    team: ed.dialogTeam ? t("Изменить папку") : t("Новая папка"),
    new: t("Новая доска"),
    rename: t("Название и значок"),
    link: t("Вставить ссылку"),
    delete: t("Удалить доску?"),
    help: t("Управление доской"),
  };
  const mode = ed.dialog;
  return (
    <div
      className="shade"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) ed.open("");
      }}
    >
      <form
        className={"panel dialog dialog-" + mode}
        role="dialog"
        aria-modal="true"
        aria-label={title[mode]}
        onSubmit={(e) => {
          e.preventDefault();
          if (mode === "delete") ed.deleteBoard();
          else if (mode === "link") ed.addLink(name, ed.cam);
          else if (mode === "access" || mode === "help" || mode === "settings")
            ed.open("");
          else if (mode === "profile") {
            ed.data.profile = name.trim();
            ed.open("");
            ed.persist();
          } else if (team && name.trim()) ed.saveTeam(name.trim(), icon);
          else if (name.trim())
            ed.saveBoard(name.trim(), icon, category, shared);
        }}
      >
        <div>
          <h3>{title[mode]}</h3>
          <button
            type="button"
            autoFocus={
              mode === "settings" || mode === "help" || mode === "delete"
            }
            title={t("Закрыть")}
            onClick={() => ed.open("")}
          >
            <X />
          </button>
        </div>
        {mode === "access" ? (
          <AccessPanel ed={ed} />
        ) : mode === "settings" ? (
          <SettingsPanel ed={ed} />
        ) : mode === "profile" ? (
          <label>
            <input
              autoFocus
              placeholder={t("Ваше имя")}
              maxLength={70}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        ) : mode === "help" ? (
          <Shortcuts />
        ) : mode === "delete" ? (
          <p>
            {t("Доска «")}
            {ed.dialogBoard.name}
            {t(
              "» и её содержимое будут удалены без возможности восстановления.",
            )}
          </p>
        ) : (
          <>
            <label>
              {mode !== "link" && <BoardIcon icon={icon} />}
              <input
                autoFocus
                required
                maxLength={mode === "link" ? 2048 : 70}
                value={name}
                placeholder={
                  mode === "link"
                    ? "https://…"
                    : team
                      ? t("Название папки")
                      : t("Название доски")
                }
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {mode !== "link" && (
              <>
                {!team && (
                  <div className="boardFields">
                    <select
                      title={t("Категория")}
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                    >
                      {Object.entries(categories).map(([k, v]) => (
                        <option key={k} value={k}>
                          {t(v)}
                        </option>
                      ))}
                      {ed.data.teams?.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <select
                      title={t("Владелец")}
                      value={shared ? "shared" : "mine"}
                      onChange={(e) => setShared(e.target.value === "shared")}
                    >
                      <option value="mine">{t("Моя доска")}</option>
                      <option value="shared">{t("Сторонняя доска")}</option>
                    </select>
                  </div>
                )}
                <div className="emojis boardIcons">
                  {boardEmoji.map((s) => (
                    <button
                      key={s}
                      aria-label={s}
                      aria-pressed={s === icon}
                      type="button"
                      className={s === icon ? "selectedEmoji" : ""}
                      onClick={() => setIcon(s)}
                    >
                      <BoardIcon icon={s} />
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        {mode !== "access" && mode !== "help" && mode !== "settings" && (
          <button
            disabled={mode !== "delete" && !name.trim()}
            className={mode === "delete" ? "remove" : "primary"}
          >
            {team && !ed.dialogTeam
              ? t("Создать папку")
              : mode === "new"
                ? t("Создать доску")
                : mode === "delete"
                  ? t("Удалить")
                  : mode === "link"
                    ? t("Вставить")
                    : t("Сохранить")}
          </button>
        )}
        {team && ed.dialogTeam && (
          <button
            type="button"
            className="deleteTeam danger"
            onClick={() => {
              if (
                window.confirm(
                  t(
                    "Удалить папку? Все её доски останутся в разделе локальных досок.",
                  ),
                )
              )
                ed.removeTeam();
            }}
          >
            <Trash2 />
            {t("Удалить папку")}
          </button>
        )}
      </form>
    </div>
  );
}
export function UI({ ed }: { ed: Editor }) {
  if (ed.room?.paused)
    return (
      <div className="idle">
        {t("Пауза. Коснитесь экрана, чтобы вернуться.")}
      </div>
    );
  if (ed.fullDocument && ed.locked) return null;
  if (ed.fullDocument)
    return createPortal(<Toolbar ed={ed} />, ed.fullDocument);
  return (
    <>
      <Header ed={ed} />
      {ed.menu === "search" && <BoardSearch ed={ed} />}
      <GlobalEmoji key={ed.board.id} ed={ed} />
      {ed.room && <Presence ed={ed} />}
      {(!ed.room || ed.room.role !== "viewer") && (
        <div inert={ed.locked}>
          <Toolbar ed={ed} />
        </div>
      )}
      <div className="rightBottom">
        <div className="panel row">
          <Btn
            label={t("Показать всё (Ctrl+0)")}
            icon={ScanSearch}
            onClick={() => ed.fit()}
          />
          <hr />
          <Btn
            label={t("Отдалить")}
            icon={Minus}
            onClick={() => ed.zoom(ed.cam.z / 1.2)}
          />
          <button
            className="zoom"
            title={t("Масштаб 100%")}
            onClick={() => ed.zoom(1)}
          >
            {Math.round(ed.cam.z * 100)}%
          </button>
          <Btn
            label={t("Приблизить")}
            icon={Plus}
            onClick={() => ed.zoom(ed.cam.z * 1.2)}
          />
        </div>
        <div className="panel row">
          <Btn
            label={t("Управление доской")}
            icon={CircleHelp}
            onClick={() => ed.open("help")}
          />
        </div>
      </div>
      {!ed.locked && <PropertyBar ed={ed} />}
      {ed.focus?.kind === "task" &&
        !ed.editing &&
        !ed.dialog &&
        !ed.gesture &&
        (ed.menu === "task" || (!mobile() && !ed.menu)) && (
          <TaskPanel key={ed.focus.id} ed={ed} b={ed.focus} />
        )}
      {mobile() && ed.focus && !ed.editing && !ed.menu && !ed.gesture && (
        <div
          className="panel mobileActions"
          style={
            ed.screen(ed.focus).y + ed.focus.h * ed.cam.z > innerHeight - 200 &&
            ed.screen(ed.focus).y > innerHeight * 0.5
              ? { top: 168, bottom: "auto" }
              : undefined
          }
        >
          {!ed.locked && editable.includes(ed.focus.kind) && (
            <Btn
              label={t("Редактировать")}
              icon={Pencil}
              onClick={() => ed.edit(ed.focus!.id)}
            />
          )}
          {ed.focus.kind === "task" && (
            <Btn
              label={t("Описание")}
              icon={PanelRightOpen}
              onClick={() => ed.toggle("task")}
            >
              {t("Описание")}
            </Btn>
          )}
          {!ed.locked && (
            <Btn
              icon={Ellipsis}
              label={t("Действия")}
              onClick={() => {
                ed.contextAt = { x: innerWidth / 2, y: innerHeight / 2 };
                ed.toggle("blockMenu");
              }}
            />
          )}
        </div>
      )}
      {ed.menu === "connect" && ed.focus?.to && (
        <ConnectMenu ed={ed} b={ed.focus} />
      )}
      {ed.menu === "context" && <BoardMenu ed={ed} />}
      {ed.menu === "blockMenu" && <BlockMenu ed={ed} />}
      {["server", "share", "accessRemote"].includes(ed.dialog) ? (
        <ServerPanel ed={ed} />
      ) : (
        ed.dialog && <Dialog ed={ed} />
      )}
      {ed.message && <div className="toast panel">{ed.message}</div>}
    </>
  );
}

function ConnectMenu({ ed, b }: { ed: Editor; b: Block }) {
  const p = ed.screen(b.to!);
  const items: [Kind, string, LucideIcon][] = [
    ["text", t("Текст"), Type],
    ["sticky", t("Карточка"), StickyNote],
    ["task", t("Задача"), ListChecks],
    ["group", t("Группа"), Frame],
    ...shapes().slice(2),
  ];
  return (
    <div
      className="panel connect"
      style={{
        left: clamp(
          p.x + 190 > innerWidth ? p.x - 186 : p.x + 16,
          8,
          innerWidth - 178,
        ),
        top: clamp(p.y - 24, 8, innerHeight - 164),
      }}
    >
      <button onClick={() => ed.finishConnection()}>
        {t("Такой же блок")} <kbd>↵</kbd>
      </button>
      <div>
        {items.map(([kind, name, Icon]) => (
          <Btn
            key={kind}
            label={name}
            icon={Icon}
            onClick={() => ed.finishConnection(kind)}
          />
        ))}
      </div>
    </div>
  );
}

function LineSettings({
  ed,
  b,
  above,
}: {
  ed: Editor;
  b: Block;
  above: boolean;
}) {
  const [popup, setPopup] = useState("");
  const group = b.kind === "group";
  const write = (patch: Partial<Block>) => ed.patch(b.id, patch);
  // Let the browser drag the native thumb. Limit the live preview to one
  // redraw per frame and write only the final value to disk and history.
  const [thumb, setThumb] = useState<{ field: string; value: number }>();
  const drag = useRef<{
    base: Block[];
    frame: number;
    change?: Partial<Block>;
  } | null>(null);
  function preview() {
    const d = drag.current;
    if (!d) return;
    d.frame = 0;
    if (
      !d.change ||
      ed.locked ||
      ed.blockLocked(b.id) ||
      ed.sliding?.id !== b.id
    )
      return;
    ed.board.blocks = ed.blocks.map((item) =>
      item.id === b.id ? { ...item, ...d.change } : item,
    );
    d.change = undefined;
    ed.redraw();
  }
  function finish() {
    const d = drag.current;
    if (!d) return;
    cancelAnimationFrame(d.frame);
    preview();
    const active = ed.sliding?.id === b.id;
    if (active) ed.sliding = undefined;
    drag.current = null;
    setThumb(undefined);
    if (active && d.base !== ed.blocks) {
      ed.history(d.base);
      ed.persist();
    }
  }
  useEffect(() => {
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", finish);
    return () => {
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", finish);
      if (drag.current) {
        if (ed.sliding?.id === b.id) ed.sliding = undefined;
        cancelAnimationFrame(drag.current.frame);
      }
    };
  }, [b.id, ed]);
  const control = (name: string, Icon: LucideIcon) => (
    <Btn
      label={name}
      icon={Icon}
      active={popup === name}
      onClick={() => setPopup(popup === name ? "" : name)}
    />
  );
  const slider = (
    title: string,
    value: number,
    min: number,
    max: number,
    field: "stroke" | "radius",
  ) => (
    <label className="slider">
      {title}
      <input
        type="range"
        title={title}
        min={min}
        max={max}
        value={thumb?.field === field ? thumb.value : value}
        onPointerDown={(e) => {
          if (e.button === 0 && !ed.locked && !ed.blockLocked(b.id)) {
            ed.sliding = { id: b.id, base: ed.blocks };
            drag.current = { base: ed.blocks, frame: 0 };
          }
        }}
        onBlur={finish}
        onChange={(e) => {
          const change = { [field]: +e.target.value };
          const d = drag.current;
          if (!d) return write(change);
          setThumb({ field, value: +e.target.value });
          d.change = change;
          if (!d.frame) d.frame = requestAnimationFrame(preview);
        }}
      />
      <output>{thumb?.field === field ? thumb.value : value}</output>
    </label>
  );
  const fill = popup === t("Заливка");
  const style = group ? t("Обводка группы") : t("Тип линии");
  const color = fill ? b.fillColor || b.color : b.color;
  const pick = (c: string) =>
    write(
      fill
        ? { fillColor: c, fill: b.fill === "none" ? "tint" : b.fill }
        : { color: c },
    );
  return (
    <>
      {group && (
        <Btn
          label={t("Заливка")}
          active={fill}
          onClick={() => setPopup(fill ? "" : t("Заливка"))}
        >
          <ColorDot color={groupFill(b)} />
        </Btn>
      )}
      {control(style, group ? SquareDashed : Spline)}
      {b.kind === "arrow" && control(t("Наконечник"), ArrowRight)}
      {!group && (
        <Btn
          label={t("Текст на линии")}
          icon={Type}
          onClick={() => {
            ed.menu = "";
            ed.edit(b.id);
          }}
        />
      )}
      <hr />
      <Palette
        colors={inks}
        onPick={(c) => write({ color: c })}
        value={b.color}
      />
      {popup && (
        <div
          className="panel lineSettings"
          style={above ? { bottom: 54 } : { top: 54 }}
        >
          {popup === style && (
            <>
              {!group && (
                <div className="choices">
                  {(
                    [
                      ["straight", t("Прямая"), "M3 19L37 5"],
                      ["elbow", t("Прямые углы"), "M3 19H20V5H37"],
                      ["curve", t("Закруглённая"), "M3 19C26 19 14 5 37 5"],
                    ] as const
                  ).map(([route, name, d]) => (
                    <Btn
                      key={route}
                      label={name}
                      active={(b.route || "straight") === route}
                      onClick={() => write({ route })}
                    >
                      <svg viewBox="0 0 40 24">
                        <path d={d} />
                      </svg>
                    </Btn>
                  ))}
                </div>
              )}
              {slider(
                t("Толщина"),
                b.stroke ?? (group ? 2 : 3),
                group ? 0 : 1,
                24,
                "stroke",
              )}
              <div className="choices">
                {group && (
                  <Btn
                    icon={Ban}
                    label={t("Без обводки")}
                    active={b.stroke === 0}
                    onClick={() => write({ stroke: 0 })}
                  />
                )}
                {(
                  [
                    ["solid", t("Сплошная"), ""],
                    ["dashed", t("Пунктир"), "6 5"],
                    ["dotted", t("Тонкий пунктир"), ".2 5"],
                  ] as const
                ).map(([dash, name, pattern]) => (
                  <Btn
                    key={dash}
                    label={name}
                    active={
                      b.stroke !== 0 &&
                      (b.dash || (group ? "dashed" : "solid")) === dash
                    }
                    onClick={() => write({ dash, stroke: b.stroke || 2 })}
                  >
                    <svg viewBox="0 0 40 24">
                      <path d="M3 12H37" strokeDasharray={pattern} />
                    </svg>
                  </Btn>
                ))}
              </div>
              {group &&
                slider(t("Скругление"), b.radius ?? 12, 0, 80, "radius")}
              <label className="customInk">
                {group ? t("Цвет обводки") : t("Цвет линии")}
                <input
                  type="color"
                  value={color?.startsWith("#") ? color : "#888888"}
                  onChange={(e) => pick(e.target.value)}
                />
              </label>
              {!!(b.bends?.length || b.elbow) && (
                <button
                  onClick={() => write({ bends: undefined, elbow: undefined })}
                >
                  {t("Сбросить изгибы")}
                </button>
              )}
            </>
          )}
          {fill && (
            <>
              <div className="choices">
                {(
                  [
                    ["none", t("Нет")],
                    ["tint", t("Полупрозрачная")],
                    ["solid", t("Сплошная")],
                  ] as const
                ).map(([mode, name]) => (
                  <Btn
                    key={mode}
                    label={name}
                    active={(b.fill || "tint") === mode}
                    onClick={() => write({ fill: mode, fillColor: color })}
                  >
                    <svg viewBox="0 0 40 24">
                      <rect
                        x="11"
                        y="3"
                        width="18"
                        height="18"
                        rx="3"
                        fill="currentColor"
                        fillOpacity={
                          mode === "none" ? 0 : mode === "tint" ? 0.35 : 1
                        }
                        strokeWidth="1.7"
                      />
                      {mode === "none" && (
                        <path d="M12 20L28 4" strokeWidth="1.7" />
                      )}
                    </svg>
                  </Btn>
                ))}
              </div>
              <Palette colors={blockColors} value={color} onPick={pick} />
              <label className="customInk">
                {t("Цвет заливки")}
                <input
                  type="color"
                  value={color?.startsWith("#") ? color : "#888888"}
                  onChange={(e) => pick(e.target.value)}
                />
              </label>
            </>
          )}
          {popup === t("Наконечник") && (
            <div className="choices">
              {(
                [
                  ["none", t("Без наконечника"), ""],
                  ["round", t("Закруглённый"), "M23 5L37 12L23 19Q30 12 23 5"],
                  ["open", t("Открытый"), "M23 5L37 12L23 19"],
                  ["triangle", t("Треугольный"), "M23 5L37 12L23 19Z"],
                  ["dot", t("Круг"), "M24 12A6 6 0 1 1 36 12A6 6 0 1 1 24 12"],
                ] as const
              ).map(([tip, name, d]) => (
                <Btn
                  key={tip}
                  label={name}
                  active={(b.tip || "round") === tip}
                  onClick={() => write({ tip })}
                >
                  <svg viewBox="0 0 40 24">
                    <path d="M3 12H35" />
                    <path
                      d={d}
                      fill={tip === "open" ? "none" : "currentColor"}
                    />
                  </svg>
                </Btn>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function ColorDot({ color }: { color?: string }) {
  return (
    <span
      className={
        "colorDot" + (!color || color === "transparent" ? " empty" : "")
      }
      style={{ backgroundColor: color || "transparent" }}
    />
  );
}
function BlockMenu({ ed }: { ed: Editor }) {
  const p = ed.contextAt;
  return (
    <div
      className="panel context blockMenu"
      role="menu"
      aria-label={t("Действия с блоком")}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: clamp(p.x, 8, innerWidth - 246),
        top: clamp(p.y, 8, innerHeight - 272),
      }}
    >
      {(
        [
          ["front", t("На передний план"), BringToFront],
          ["up", t("На слой выше"), ArrowUp],
          ["down", t("На слой ниже"), ArrowDown],
          ["back", t("На задний план"), SendToBack],
        ] as const
      ).map(([action, name, Icon]) => (
        <button role="menuitem" key={action} onClick={() => ed.layer(action)}>
          <Icon />
          {name}
        </button>
      ))}
      <hr />
      <button
        role="menuitem"
        onClick={() => {
          ed.copy();
          ed.paste();
        }}
      >
        <Copy />
        {t("Дублировать")}
        <kbd>Ctrl + D</kbd>
      </button>
      <button role="menuitem" className="danger" onClick={() => ed.remove()}>
        <Trash2 />
        {t("Удалить")}
        <kbd>Del</kbd>
      </button>
    </div>
  );
}

function GlobalEmoji({ ed }: { ed: Editor }) {
  const [bursts, setBursts] = useState<Reaction[]>([]);
  const channel = useRef<BroadcastChannel | null>(null);
  const seen = useRef(new Set<string>());
  const room = ed.room;
  const remote = room?.reactions;
  const show = (value: string) =>
    setBursts((items) => [...items, { value, id: uid() }]);
  useEffect(() => {
    if (!remote) return;
    const next = remote.filter((event) => !seen.current.has(event.id));
    seen.current = new Set(remote.map((event) => event.id));
    if (next.length) setBursts((items) => [...items, ...next]);
  }, [remote]);
  useEffect(() => {
    if (room || typeof BroadcastChannel === "undefined") return;
    const local = new BroadcastChannel("jmiro-reactions-" + ed.board.id);
    channel.current = local;
    local.onmessage = ({ data }) => {
      if (reactions.includes(data)) show(data);
    };
    return () => local.close();
  }, [ed, room]);
  return (
    <>
      {ed.menu === "globalEmoji" && (
        <div className="panel globalEmoji">
          {reactions.map((value) => (
            <button
              key={value}
              title={t("Реакция ") + value}
              onClick={() => {
                show(value);
                if (room) room.react(value);
                else channel.current?.postMessage(value);
                ed.toggle("globalEmoji");
              }}
            >
              {value}
            </button>
          ))}
        </div>
      )}
      {bursts.map((burst) => (
        <div
          key={burst.id}
          role="status"
          aria-label={t("Реакция ") + burst.value}
          className="burst"
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget)
              setBursts((items) =>
                items.filter((item) => item.id !== burst.id),
              );
          }}
        >
          {Array.from({ length: 15 }, (_, i) => (
            <span
              key={i}
              aria-hidden
              style={
                {
                  left: i * 7 + 1 + "%",
                  fontSize: 6 + ((i * 3) % 7) + "vmin",
                  animationDelay: ((i * 137) % 770) + "ms",
                  "--drift": (i % 2 ? -1 : 1) * (3 + (i % 5)) + "vw",
                } as CSSProperties
              }
            >
              {burst.value}
            </span>
          ))}
        </div>
      ))}
    </>
  );
}
