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
  Paintbrush,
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
  Image,
  Film,
  Video,
  Box,
  FileText,
  Presentation,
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
  PaintBucket,
  TypeOutline,
  CheckCheck,
  type LucideIcon,
} from "lucide-react";
import { Editor, inks, papers, strokes, type Tool } from "./editor";
import { clamp, extent, fonts, type Block, type Kind } from "./geometry";
import { formats } from "./files";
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
const types: [Kind, string, LucideIcon][] = [
  ["group", "Группа", Frame],
  ["image", "Изображение", Image],
  ["gif", "GIF", Film],
  ["video", "Видео", Video],
  ["model", "3D-модель", Box],
  ["sticky", "Карточка", StickyNote],
  ["pdf", "Документ", FileText],
  ["slides", "Презентация", Presentation],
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
          title={c === "var(--ink)" ? "Цвет темы" : c}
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
  return (
    <>
      <Palette
        colors={inks}
        onPick={(c) => {
          ed.color = c;
          ed.redraw();
        }}
        value={ed.color}
      />
      <label className="slider">
        Толщина
        <input
          type="range"
          min="1"
          max="36"
          value={ed.width}
          onChange={(e) => {
            ed.width = +e.target.value;
            ed.redraw();
          }}
        />
        {ed.width}
      </label>
    </>
  );
}
function Toolbar({ ed }: { ed: Editor }) {
  const input = useRef<HTMLInputElement>(null);
  const slides = useRef(false);
  const hover = useRef(0);
  const auto = useRef(false);
  const full = !!ed.fullDocument;
  const menu =
    ed.tool === "draw" && !["blocks", "shapes"].includes(ed.menu)
      ? "brush"
      : ed.menu;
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
  const choose = (type: Kind) => {
    auto.current = false;
    if (type in formats) {
      slides.current = type === "slides";
      const file = input.current!;
      file.accept = formats[type as keyof typeof formats];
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
        onChange={(e) =>
          ed.addFiles([...(e.target.files || [])], ed.cam, slides.current)
        }
      />
      <div className="panel tools">
        {button("cursor", "Курсор (V)", MousePointer2)}
        {button("draw", "Кисть (B)", Paintbrush, "brush")}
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
                if (!ed.menu && !ed.gesture && ed.tool !== "draw")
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
                <h4>Кисть</h4>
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
          <div className="brand">
            <img src="./logo.png" />
            Jmiro 2
          </div>
          <hr />
          <button
            className="boardTitle"
            title="Мои доски"
            onClick={() => ed.toggle("boards")}
          >
            <span>{board.icon}</span>
            <b>{board.name}</b>
            <ChevronDown />
          </button>
        </div>
        {ed.menu === "boards" && (
          <div className="panel boards">
            <h4>Мои доски</h4>
            <div>
              {ed.data.boards.map((b) => (
                <button key={b.id} onClick={() => ed.switchBoard(b.id)}>
                  <span>{b.icon}</span>
                  <b>{b.name}</b>
                  {board === b && <Check />}
                </button>
              ))}
            </div>
            <hr />
            <button onClick={() => ed.open("new")}>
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
          </div>
        )}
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
          <hr />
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
    !ed.selection.length ||
    ed.editing ||
    ed.gesture ||
    ed.menu ||
    ed.tool !== "cursor"
  )
    return null;
  const box = b ? extent(b, ed.map) : null;
  const p = box
    ? ed.screen({ x: box.x + box.w / 2, y: box.y })
    : { x: innerWidth / 2, y: innerHeight - 30 };
  if (
    box &&
    (p.x + (box.w * ed.cam.z) / 2 < 0 ||
      p.x - (box.w * ed.cam.z) / 2 > innerWidth ||
      p.y + box.h * ed.cam.z < 0 ||
      p.y > innerHeight)
  )
    return null;
  const below = box && p.y < 165 && p.y + box.h * ed.cam.z < innerHeight - 108;
  const style: CSSProperties = {
    left: clamp(
      p.x,
      Math.min(innerWidth / 2, 360),
      Math.max(innerWidth / 2, innerWidth - 360),
    ),
    top: clamp(
      below ? p.y + box.h * ed.cam.z + 34 : p.y - 82,
      84,
      innerHeight - 74,
    ),
  };
  return (
    <div className="panel row props" style={style}>
      {b && (b.kind === "text" || b.kind === "sticky") ? (
        <Formatting
          key={b.id}
          b={b}
          ed={ed}
          above={below || Number(style.top) > 145}
        />
      ) : (
        b &&
        (b.kind === "group" || strokes.includes(b.kind)) && (
          <>
            <Palette
              colors={inks}
              value={b.color}
              onPick={(color) => ed.patch(b.id, { color })}
            />
            <hr />
          </>
        )
      )}
      <Btn
        label="Дублировать"
        icon={Copy}
        onClick={() => {
          ed.copy();
          ed.paste();
        }}
      />
      <Btn label="Удалить" icon={Trash2} onClick={() => ed.remove()} />
    </div>
  );
}
function Formatting({
  b,
  ed,
  above,
}: {
  b: Block;
  ed: Editor;
  above: boolean;
}) {
  const [popup, setPopup] = useState("");
  const full = b.kind === "text";
  const write = (value: Partial<Block>) => ed.patch(b.id, value);
  const font = b.font || (b.hand ? "Caveat" : "Inter");
  const size = b.size || 24;
  const align = b.align || "left",
    vertical = b.vertical || "start";
  const colorKey =
    popup === "Фон"
      ? "color"
      : popup === "Обводка"
        ? "outline"
        : full
          ? "color"
          : "textColor";
  const value = b[colorKey];
  function picker(name: string, Icon: LucideIcon) {
    const c =
      name === "Фон"
        ? b.color
        : name === "Обводка"
          ? b.outline
          : full
            ? b.color
            : b.textColor;
    return (
      <button
        title={name}
        aria-label={name}
        className={popup === name ? "chosen" : ""}
        onClick={() => setPopup(popup === name ? "" : name)}
      >
        <span
          className="swatch"
          style={{
            borderColor:
              c || (name === "Обводка" ? "transparent" : "currentColor"),
          }}
        >
          <Icon />
        </span>
      </button>
    );
  }
  return (
    <>
      {full && (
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
      )}
      <Btn
        label="Уменьшить шрифт"
        icon={Minus}
        onClick={() => write({ size: Math.max(8, size - 2) })}
      />
      <input
        key={size}
        type="number"
        title="Размер шрифта"
        defaultValue={size}
        min={8}
        max={512}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const n = clamp(+e.target.value || size, 8, 512);
          e.target.value = String(n);
          if (n !== size) write({ size: n });
        }}
      />
      <Btn
        label="Увеличить шрифт"
        icon={Plus}
        onClick={() => write({ size: Math.min(512, size + 2) })}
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
      {full && (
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
      )}
      {picker("Цвет текста", Baseline)}
      {full ? picker("Обводка", TypeOutline) : picker("Фон", PaintBucket)}
      <hr />
      {popup && (
        <div
          className="panel colors"
          style={above ? { bottom: 54 } : { top: 54 }}
        >
          <Palette
            value={value}
            colors={popup === "Фон" ? papers : inks}
            onPick={(c) => write({ [colorKey]: c })}
          />
          <input
            type="color"
            title="Свой цвет"
            value={value?.startsWith("#") ? value : "#888888"}
            onChange={(e) => write({ [colorKey]: e.target.value })}
          />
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
        top: clamp(p.y, 8, innerHeight - 280),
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
            active={(board.grid || "dots") === grid}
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
    </div>
  );
}
function Dialog({ ed }: { ed: Editor }) {
  const [icon, setIcon] = useState(ed.dialog === "new" ? "📝" : ed.board.icon);
  const [name, setName] = useState(ed.dialog === "rename" ? ed.board.name : "");
  const title: Record<string, string> = {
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
        className="panel dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (mode === "delete") ed.deleteBoard();
          else if (mode === "link") ed.addLink(name, ed.cam);
          else if (mode === "help") ed.open("");
          else if (name.trim()) ed.saveBoard(name.trim(), icon);
        }}
      >
        <div>
          <h3>{title[mode]}</h3>
          <button type="button" title="Закрыть" onClick={() => ed.open("")}>
            <X />
          </button>
        </div>
        {mode === "help" ? (
          <>
            {[
              ["Меню доски", "ПКМ на пустом месте"],
              ["Поворот", "Потяните рядом с углом"],
              ["Перемещение", "ПКМ или пробел + ЛКМ"],
              ["Масштаб", "Колесо мыши"],
              ["Выделить область", "Зажмите ЛКМ"],
              ["Выбрать несколько", "Shift + ЛКМ"],
              ["Редактировать текст", "Двойной щелчок"],
              ["Соединить блоки", "Потяните за точку"],
              ["Вставить файл", "Перетащите на доску"],
              ["Показать всё", "Ctrl + 0"],
              ["Дублировать", "Ctrl + D"],
              ["Отмена / повтор", "Ctrl + Z / Ctrl + Shift + Z"],
              ["Выйти из инструмента", "Esc"],
            ].map(([label, key]) => (
              <section key={label}>
                {label}
                <kbd>{key}</kbd>
              </section>
            ))}
          </>
        ) : mode === "delete" ? (
          <p>
            Доска «{ed.board.name}» и её содержимое будут удалены без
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
            )}
          </>
        )}
        {mode !== "help" && (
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
      {ed.menu === "context" && <BoardMenu ed={ed} />}
      {ed.dialog && <Dialog ed={ed} />}
      {ed.message && <div className="toast panel">{ed.message}</div>}
    </>
  );
}
