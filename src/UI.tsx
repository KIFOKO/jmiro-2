import { useRef, useState, type ReactNode, type CSSProperties } from "react";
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
  PenLine,
  RotateCw,
  CheckCheck,
  type LucideIcon,
} from "lucide-react";
import { Editor, inks, papers, strokes, type Tool } from "./editor";
import { clamp, extent, type Kind } from "./geometry";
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
  ["sticky", "Стикер", StickyNote],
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
  const [tab, setTab] = useState(false);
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
      setTab(false);
      ed.choose("sticky", "notes");
    } else ed.choose(type);
  };
  return (
    <div
      className="leftbar"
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
        <hr />
        <div
          className="insert"
          onMouseEnter={() => {
            if (!ed.menu && !ed.gesture)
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
          label="Стикеры и эмодзи (N)"
          icon={StickyNote}
          active={ed.tool === "sticky" || ed.tool === "emoji"}
          onClick={() => {
            auto.current = false;
            setTab(false);
            ed.choose("sticky", ed.menu === "notes" ? "" : "notes");
          }}
        />
        {button("comment", "Комментарий (C)", MessageCircle)}
      </div>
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
      {["brush", "blocks", "shapes", "notes"].includes(ed.menu) && (
        <div
          className={"panel fly " + ed.menu}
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
          ) : ed.menu === "notes" ? (
            <>
              <div className="tabs">
                <Btn
                  label="Стикеры"
                  icon={StickyNote}
                  active={!tab}
                  onClick={() => {
                    setTab(false);
                    ed.choose("sticky", "notes");
                  }}
                >
                  Стикеры
                </Btn>
                <Btn
                  label="Эмодзи"
                  active={tab}
                  icon={Smile}
                  onClick={() => setTab(true)}
                >
                  Эмодзи
                </Btn>
              </div>
              {tab ? (
                <div className="emojis">
                  {emoji.map((s) => (
                    <button
                      key={s}
                      onClick={() => {
                        ed.emoji = s;
                        ed.choose("emoji");
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              ) : (
                <Palette
                  colors={papers}
                  value={ed.paper}
                  onPick={(c) => {
                    ed.paper = c;
                    ed.choose("sticky");
                  }}
                />
              )}
            </>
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
function Header({ ed }: { ed: Editor }) {
  const { board } = ed;
  const [full, setFull] = useState(false);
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
              else {
                document.addEventListener(
                  "fullscreenchange",
                  function handler() {
                    setFull(!!document.fullscreenElement);
                    if (!document.fullscreenElement)
                      document.removeEventListener("fullscreenchange", handler);
                  },
                );
                document.documentElement.requestFullscreen();
              }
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
  const style: CSSProperties = {
    left: clamp(
      p.x,
      Math.min(innerWidth / 2, 360),
      Math.max(innerWidth / 2, innerWidth - 360),
    ),
    top: clamp(p.y - 76, 84, innerHeight - 74),
  };
  const write = (value: Partial<NonNullable<typeof b>>) =>
    ed.patch(b!.id, value);
  const text = b && ["text", "sticky", "comment"].includes(b.kind);
  return (
    <div className="panel row props" style={style}>
      {b && (
        <>
          {(b.kind === "text" ||
            b.kind === "group" ||
            strokes.includes(b.kind) ||
            b.kind === "sticky") && (
            <>
              <Palette
                colors={b.kind === "sticky" ? papers : inks}
                value={b.color}
                onPick={(color) => write({ color })}
              />
              <hr />
            </>
          )}
          {text && (
            <>
              <Btn
                label="Уменьшить шрифт"
                icon={Minus}
                onClick={() => write({ size: Math.max(8, b.size! - 2) })}
              />
              <span>{b.size}</span>
              <Btn
                label="Увеличить шрифт"
                icon={Plus}
                onClick={() => write({ size: b.size! + 2 })}
              />
              <Btn
                label="Полужирный"
                icon={Bold}
                active={b.bold}
                onClick={() => write({ bold: !b.bold })}
              />
              <Btn
                label="Рукописный"
                icon={PenLine}
                active={b.hand}
                onClick={() => write({ hand: !b.hand })}
              />
              <hr />
            </>
          )}
          {!b.from && b.kind !== "group" && (
            <Btn
              label="Повернуть на 15°"
              icon={RotateCw}
              onClick={() => write({ angle: ((b.angle || 0) + 15) % 360 })}
            />
          )}
        </>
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
      {ed.dialog && <Dialog ed={ed} />}
      {ed.message && <div className="toast panel">{ed.message}</div>}
    </>
  );
}
