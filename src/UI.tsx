import { formatList, toggleList, listStyle, type ListStyle } from "./lists";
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
  Moon,
  Maximize,
  Minimize,
  Scan,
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
import { basicShapes, Editor, inks, papers, type Tool } from "./editor";
import {
  categories,
  groupFill,
  type Category,
  clamp,
  extent,
  fonts,
  type Block,
  type Kind,
} from "./geometry";
const blockColors = [...new Set([...inks, ...papers])];
const emoji =
  "😀 😊 🥰 😎 🤩 🤔 😂 🥳 🙃 😍 😭 😱 👍 👎 👏 🙌 🤝 ✌️ 💪 👀 ❤️ 💛 💚 💙 🔥 ✨ ⭐ 💡 🎯 🚀 🎉 🏆 ✅ ❌ ❗ ❓ 📍 📌 ⚡ 🌈 🌊 🍀 🌱 🌵 🌍 🌙 🌞 🏔️ ⛺ 🏝️ ✈️ 🐈 🐶 🦊 🐻 🐳 🍕 ☕ 🎨 📚".split(
    " ",
  );
const boardEmoji =
  "📝 💡 🏔️ 🚀 🎨 🌱 🏠 🧩 📌 🔥 📚 🪐 🎬 ⚡ 🎯 🧠 💎 ⭐ 🐳 🍀 🗺️ 🛠️ 🏝️ 🥑".split(
    " ",
  );
const shapes: [Kind, string, LucideIcon][] = [
  ["line", "Линия", Minus],
  ["arrow", "Стрелка", ArrowUpRight],
  ["rect", "Прямоугольник", Square],
  ["ellipse", "Эллипс", Circle],
  ["diamond", "Ромб", Diamond],
  ["triangle", "Треугольник", Triangle],
];
const types: [Kind | "file", string, LucideIcon][] = [
  ["file", "Файл", Paperclip],
  ["sticky", "Карточка", StickyNote],
  ["group", "Группа", Frame],
  ["link", "Ссылка", Link2],
  ["arrow", "Стрелка", ArrowUpRight],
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
              ? "Цвет темы"
              : c === "var(--accent)"
                ? "Акцентный цвет"
                : c
          }
          aria-label={"Цвет " + (i + 1)}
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
  const title = erase ? "Диаметр тёрки" : "Толщина";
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
        {ed.menu === "shapes" && "Толщина"}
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
        {button("cursor", "Курсор (V)", MousePointer2)}
        <Btn
          label="Рисование (B)"
          icon={ed.tool === "eraser" ? Eraser : Pencil}
          active={drawing}
          onClick={() => {
            auto.current = false;
            ed.choose(drawing && menu === "brush" ? "cursor" : "draw");
          }}
        />
        <Btn
          label="Указка (P)"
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
                label="Вставить блок"
                icon={SquarePlus}
                active={ed.menu === "blocks" || ed.tool === "group"}
                onClick={() => {
                  clearTimeout(hover.current);
                  if (!auto.current) ed.toggle("blocks");
                  auto.current = false;
                }}
              />
            </div>
            {button("text", "Текст (T)", Type)}
            <Btn
              label="Линии и фигуры"
              icon={Shapes}
              active={shapes.some((s) => s[0] === ed.tool)}
              onClick={() => {
                auto.current = false;
                ed.toggle("shapes");
              }}
            />
            <Btn
              label="Эмодзи и стикеры"
              icon={Smile}
              active={ed.tool === "emoji" || ed.menu === "notes"}
              onClick={() => {
                auto.current = false;
                ed.choose("cursor", ed.menu === "notes" ? "" : "notes");
              }}
            />
            {button("comment", "Комментарий (C)", MessageCircle)}
          </>
        )}
      </div>
      {!full && (
        <div className="panel tools history">
          <Btn
            label="Отменить (Ctrl+Z)"
            icon={Undo2}
            disabled={!ed.undoStack.length}
            onClick={() => ed.undo()}
          />
          <Btn
            label="Повторить (Ctrl+Shift+Z)"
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
              <h4>Вставить блок</h4>
              {types.map(([kind, name, Icon]) => (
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
                  {shapes.map(([kind, name, Icon]) => (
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
                    label="Карандаш (B)"
                    icon={Pencil}
                    active={ed.tool === "draw"}
                    onClick={() => ed.choose("draw")}
                  />
                  <Btn
                    label="Тёрка (E)"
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
  const [tab, setTab] = useState("Все");
  const [query, setQuery] = useState("");
  const q = query.toLowerCase().trim();
  const names =
    "улыбка радость любовь круто восторг думаю смех праздник улыбка любовь грусть страх да нет аплодисменты ура договор победа сила глаза сердце сердце сердце сердце огонь блеск звезда идея цель ракета праздник кубок да нет важно вопрос место кнопка молния радуга волна клевер росток кактус земля луна солнце горы палатка остров самолёт кот собака лиса медведь кит пицца кофе краски книги".split(
      " ",
    );
  const icons = emoji.filter((s, i) => (s + " " + names[i]).includes(q));
  const images = stickers.filter((s) => s.name.toLowerCase().includes(q));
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
          placeholder="Поиск"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="tabs">
        {["Все", "Стикеры", "Эмодзи"].map((t) => (
          <Btn key={t} label={t} active={tab === t} onClick={() => setTab(t)}>
            {t}
          </Btn>
        ))}
      </div>
      <div className="results">
        {tab !== "Эмодзи" && !!images.length && (
          <div className="stickers">
            {images.map(({ name, src }) => (
              <button key={name} title={name} onClick={() => select(src)}>
                <img src={src} />
              </button>
            ))}
          </div>
        )}
        {tab !== "Стикеры" && !!icons.length && (
          <div className="emojis">
            {icons.map((s) => (
              <button key={s} onClick={() => select("", s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {(!icons.length || tab === "Стикеры") &&
          (!images.length || tab === "Эмодзи") && <h4>Ничего не найдено</h4>}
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
            title="Все доски"
            onClick={() => ed.toggle("boards")}
          >
            <span className="logo" />
            Jmiro 2
          </button>
          <hr />
          <button
            className="boardTitle"
            title="О доске"
            aria-expanded={ed.menu === "info"}
            onClick={() => ed.toggle("info")}
          >
            <span>{board.icon}</span>
            <b>{board.name}</b>
            <ChevronDown />
          </button>
        </div>
        {ed.menu === "info" && <BoardInfo ed={ed} />}
        {ed.menu === "boards" && <Boards ed={ed} />}
      </div>
      <div className="rightTop">
        <div className="status" title="Локальное хранилище">
          <CheckCheck />
          {ed.saving}
        </div>
        <div className="panel row">
          <Btn
            label={ed.data.light ? "Тёмная тема" : "Светлая тема"}
            icon={ed.data.light ? Moon : Sun}
            onClick={() => {
              ed.data.light = !ed.data.light;
              ed.persist();
            }}
          />
          <Btn
            label="Реакции на весь экран"
            icon={PartyPopper}
            active={ed.menu === "globalEmoji"}
            onClick={() => ed.toggle("globalEmoji")}
          />
          <hr />
          <Btn
            label="Поиск на доске"
            icon={Search}
            active={ed.menu === "search"}
            onClick={() => ed.toggle("search")}
          />
          <Btn
            label={
              full ? "Выйти из полноэкранного режима" : "Полноэкранный режим"
            }
            icon={full ? Minimize : Maximize}
            onClick={() => {
              if (document.fullscreenElement) document.exitFullscreen();
              else document.documentElement.requestFullscreen();
            }}
          />
        </div>
      </div>
    </>
  );
}
function PropertyBar({ ed }: { ed: Editor }) {
  const b = ed.focus;
  if (
    !b ||
    ![
      ...basicShapes,
      "text",
      "sticky",
      "group",
      "arrow",
      "line",
      "draw",
      "pdf",
      "slides",
    ].includes(b.kind) ||
    (ed.editing && b.kind !== "text") ||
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
  return (
    <div
      className={
        "panel row props" + (basicShapes.includes(b.kind) ? " shapeProps" : "")
      }
      style={style}
    >
      {ed.editing ? (
        <ListButtons ed={ed} b={b} />
      ) : (
        <>
          {b.kind === "text" ||
          b.kind === "sticky" ||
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
              label={b.kind === "pdf" ? "Как презентация" : "Как документ"}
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
        label="Маркированный список"
        active={!ed.editing && style === "bullet"}
        icon={List}
        onClick={() => apply("bullet")}
      />
      <Btn
        label="Нумерованный список"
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
  const full = b.kind !== "sticky";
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
    if (name === "Фон") return full ? "background" : "color";
    if (name === "Цвет фигуры") return "color";
    if (name === "Обводка") return "outline";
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
                c || (name === "Обводка" ? "transparent" : "currentColor"),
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
      {basicShapes.includes(b.kind) && (
        <Btn
          label="Текст внутри фигуры"
          icon={Type}
          onClick={() => {
            ed.editing = b.id;
            ed.redraw();
          }}
        />
      )}
      {full && (
        <div className="fontPicker">
          <select
            title="Шрифт"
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
        label="Автоматический размер"
        active={auto}
        onClick={() => write({ size: auto ? currentSize() : undefined })}
      >
        Авто
      </Btn>
      <Btn
        label="Уменьшить шрифт"
        icon={Minus}
        onClick={() => write({ size: Math.max(8, currentSize() - 2) })}
      />
      <input
        key={auto ? "auto" : size}
        type="number"
        title="Размер шрифта"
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
        label="Увеличить шрифт"
        icon={Plus}
        onClick={() => write({ size: Math.min(512, currentSize() + 2) })}
      />
      <hr />
      <Btn
        label="Полужирный"
        icon={Bold}
        active={b.bold}
        onClick={() => write({ bold: !b.bold })}
      />
      <Btn
        label="Курсив"
        icon={Italic}
        active={b.italic}
        onClick={() => write({ italic: !b.italic })}
      />
      <Btn
        label="Подчёркнутый"
        icon={Underline}
        active={b.underline}
        onClick={() => write({ underline: !b.underline })}
      />
      {full && (
        <Btn
          label="Зачёркнутый"
          icon={Strikethrough}
          active={b.strike}
          onClick={() => write({ strike: !b.strike })}
        />
      )}
      <hr />
      <Btn
        label="Выравнивание по горизонтали"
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
        label="Выравнивание по вертикали"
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
      {picker("Цвет текста", Baseline)}
      {full && picker("Обводка", TypeOutline)}
      {picker("Фон")}
      {basicShapes.includes(b.kind) && picker("Цвет фигуры")}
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
            colors={popup === "Фон" ? papers : blockColors}
            onPick={(c) => write({ [colorKey]: c })}
          />
          <label>
            Свой цвет
            <input
              type="color"
              title="Свой цвет"
              value={value?.startsWith("#") ? value : "#888888"}
              onChange={(e) => write({ [colorKey]: e.target.value })}
            />
          </label>
          {full && popup === "Фон" && (
            <Btn
              label="Без фона"
              icon={Ban}
              onClick={() => write({ background: undefined })}
            />
          )}
          {popup === "Обводка" && (
            <Btn
              label="Без обводки"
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
        <Scan />
        Показать всё<kbd>Ctrl + 0</kbd>
      </button>
      <button onClick={() => ed.pasteHere()}>
        <Clipboard />
        Вставить<kbd>Ctrl + V</kbd>
      </button>
      <hr />
      <h4>Режим сетки</h4>
      <div className="tabs">
        {(
          [
            ["lines", "Сетка", Grid2X2],
            ["dots", "Точки", Grip],
            ["none", "Без сетки", Ban],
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
            ? "Движение блоков по сетке"
            : "Масштабирование по сетке"}
        </button>
      ))}
      <hr />
      <h4>Направляющие</h4>
      {(
        [
          ["guides", "Вертикальные и горизонтальные"],
          ["diagonals", "Диагональные"],
          ["screenOnly", "Только в пределах экрана"],
          ["distances", "Показывать расстояния"],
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
  const [icon, setIcon] = useState(
    ed.dialog === "new" ? "📝" : ed.dialogBoard.icon,
  );
  const [name, setName] = useState(
    ed.dialog === "rename"
      ? ed.dialogBoard.name
      : ed.dialog === "profile"
        ? ed.data.profile || ""
        : "",
  );
  const [category, setCategory] = useState<Category>(
    ed.dialog === "rename" ? ed.dialogBoard.category || "local" : "local",
  );
  const [shared, setShared] = useState(
    ed.dialog === "rename" && !!ed.dialogBoard.shared,
  );
  const title: Record<string, string> = {
    access: "Публичный доступ",
    settings: "Настройки",
    profile: "Локальный профиль",
    new: "Новая доска",
    rename: "Название и значок",
    link: "Вставить ссылку",
    delete: "Удалить доску?",
    help: "Управление доской",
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
          } else if (name.trim())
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
            title="Закрыть"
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
              placeholder="Ваше имя"
              maxLength={70}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        ) : mode === "help" ? (
          <Shortcuts />
        ) : mode === "delete" ? (
          <p>
            Доска «{ed.dialogBoard.name}» и её содержимое будут удалены без
            возможности восстановления.
          </p>
        ) : (
          <>
            <label>
              {mode !== "link" && <span>{icon}</span>}
              <input
                autoFocus
                required
                maxLength={mode === "link" ? 2048 : 70}
                value={name}
                placeholder={mode === "link" ? "https://…" : "Название доски"}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {mode !== "link" && (
              <>
                <div className="boardFields">
                  <select
                    title="Категория"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as Category)}
                  >
                    {Object.entries(categories).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <select
                    title="Владелец"
                    value={shared ? "shared" : "mine"}
                    onChange={(e) => setShared(e.target.value === "shared")}
                  >
                    <option value="mine">Моя доска</option>
                    <option value="shared">Сторонняя доска</option>
                  </select>
                </div>
                <div className="emojis">
                  {boardEmoji.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={s === icon ? "selectedEmoji" : ""}
                      onClick={() => setIcon(s)}
                    >
                      {s}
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
            {mode === "new"
              ? "Создать доску"
              : mode === "delete"
                ? "Удалить"
                : mode === "link"
                  ? "Вставить"
                  : "Сохранить"}
          </button>
        )}
      </form>
    </div>
  );
}
export function UI({ ed }: { ed: Editor }) {
  if (ed.fullDocument)
    return createPortal(<Toolbar ed={ed} />, ed.fullDocument);
  return (
    <>
      <Header ed={ed} />
      {ed.menu === "search" && <BoardSearch ed={ed} />}
      <GlobalEmoji key={ed.board.id} ed={ed} />
      <Toolbar ed={ed} />
      <div className="rightBottom">
        <div className="panel row">
          <Btn
            label="Показать всё (Ctrl+0)"
            icon={Scan}
            onClick={() => ed.fit()}
          />
          <hr />
          <Btn
            label="Отдалить"
            icon={Minus}
            onClick={() => ed.zoom(ed.cam.z / 1.2)}
          />
          <button
            className="zoom"
            title="Масштаб 100%"
            onClick={() => ed.zoom(1)}
          >
            {Math.round(ed.cam.z * 100)}%
          </button>
          <Btn
            label="Приблизить"
            icon={Plus}
            onClick={() => ed.zoom(ed.cam.z * 1.2)}
          />
        </div>
        <div className="panel row">
          <Btn
            label="Управление доской"
            icon={CircleHelp}
            onClick={() => ed.open("help")}
          />
        </div>
      </div>
      <PropertyBar ed={ed} />
      {ed.menu === "connect" && ed.focus?.to && (
        <ConnectMenu ed={ed} b={ed.focus} />
      )}
      {ed.menu === "context" && <BoardMenu ed={ed} />}
      {ed.menu === "blockMenu" && <BlockMenu ed={ed} />}
      {ed.dialog && <Dialog ed={ed} />}
      {ed.message && <div className="toast panel">{ed.message}</div>}
    </>
  );
}

function ConnectMenu({ ed, b }: { ed: Editor; b: Block }) {
  const p = ed.screen(b.to!);
  const items: [Kind, string, LucideIcon][] = [
    ["text", "Текст", Type],
    ["sticky", "Карточка", StickyNote],
    ["group", "Группа", Frame],
    ...shapes.slice(2),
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
        Такой же блок <kbd>↵</kbd>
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
    if (!d?.change) return;
    d.frame = 0;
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
    drag.current = null;
    setThumb(undefined);
    if (d.base !== ed.blocks) {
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
      if (drag.current) cancelAnimationFrame(drag.current.frame);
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
          if (e.button === 0) drag.current = { base: ed.blocks, frame: 0 };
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
  const fill = popup === "Заливка";
  const style = group ? "Обводка группы" : "Тип линии";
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
          label="Заливка"
          active={fill}
          onClick={() => setPopup(fill ? "" : "Заливка")}
        >
          <ColorDot color={groupFill(b)} />
        </Btn>
      )}
      {control(style, group ? SquareDashed : Spline)}
      {b.kind === "arrow" && control("Наконечник", ArrowRight)}
      {!group && (
        <Btn
          label="Текст на линии"
          icon={Type}
          onClick={() => {
            ed.menu = "";
            ed.editing = b.id;
            ed.redraw();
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
                      ["straight", "Прямая", "M3 19L37 5"],
                      ["elbow", "Прямые углы", "M3 19H20V5H37"],
                      ["curve", "Закруглённая", "M3 19C26 19 14 5 37 5"],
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
                "Толщина",
                b.stroke ?? (group ? 2 : 3),
                group ? 0 : 1,
                24,
                "stroke",
              )}
              <div className="choices">
                {group && (
                  <Btn
                    icon={Ban}
                    label="Без обводки"
                    active={b.stroke === 0}
                    onClick={() => write({ stroke: 0 })}
                  />
                )}
                {(
                  [
                    ["solid", "Сплошная", ""],
                    ["dashed", "Пунктир", "6 5"],
                    ["dotted", "Тонкий пунктир", ".2 5"],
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
              {group && slider("Скругление", b.radius ?? 12, 0, 80, "radius")}
              <label className="customInk">
                {group ? "Цвет обводки" : "Цвет линии"}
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
                  Сбросить изгибы
                </button>
              )}
            </>
          )}
          {fill && (
            <>
              <div className="choices">
                {(
                  [
                    ["none", "Нет"],
                    ["tint", "Полупрозрачная"],
                    ["solid", "Сплошная"],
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
                Цвет заливки
                <input
                  type="color"
                  value={color?.startsWith("#") ? color : "#888888"}
                  onChange={(e) => pick(e.target.value)}
                />
              </label>
            </>
          )}
          {popup === "Наконечник" && (
            <div className="choices">
              {(
                [
                  ["none", "Без наконечника", ""],
                  ["round", "Закруглённый", "M23 5L37 12L23 19Q30 12 23 5"],
                  ["open", "Открытый", "M23 5L37 12L23 19"],
                  ["triangle", "Треугольный", "M23 5L37 12L23 19Z"],
                  ["dot", "Круг", "M24 12A6 6 0 1 1 36 12A6 6 0 1 1 24 12"],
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
      aria-label="Действия с блоком"
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: clamp(p.x, 8, innerWidth - 246),
        top: clamp(p.y, 8, innerHeight - 272),
      }}
    >
      {(
        [
          ["front", "На передний план", BringToFront],
          ["up", "На слой выше", ArrowUp],
          ["down", "На слой ниже", ArrowDown],
          ["back", "На задний план", SendToBack],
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
        Дублировать<kbd>Ctrl + D</kbd>
      </button>
      <button role="menuitem" className="danger" onClick={() => ed.remove()}>
        <Trash2 />
        Удалить<kbd>Del</kbd>
      </button>
    </div>
  );
}

const reactions = ["👍", "❤️", "🔥", "🤯", "🎉", "👋"];
function GlobalEmoji({ ed }: { ed: Editor }) {
  const [burst, setBurst] = useState<{ value: string; id: number }>();
  const channel = useRef<BroadcastChannel | null>(null);
  const show = (value: string) => setBurst({ value, id: performance.now() });
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const local = new BroadcastChannel("jmiro-reactions-" + ed.board.id);
    channel.current = local;
    local.onmessage = ({ data }) => {
      if (reactions.includes(data)) show(data);
    };
    return () => local.close();
  }, [ed]);
  return (
    <>
      {ed.menu === "globalEmoji" && (
        <div className="panel globalEmoji">
          {reactions.map((value) => (
            <button
              key={value}
              title={"Реакция " + value}
              onClick={() => {
                show(value);
                channel.current?.postMessage(value);
                ed.toggle("globalEmoji");
              }}
            >
              {value}
            </button>
          ))}
        </div>
      )}
      {burst && (
        <div
          key={burst.id}
          role="status"
          aria-label={"Реакция " + burst.value}
          className="burst"
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) setBurst(undefined);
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
      )}
    </>
  );
}
