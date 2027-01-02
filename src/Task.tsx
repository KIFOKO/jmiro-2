import { useEffect, useRef, useState, memo } from "react";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import {
  Bold,
  Italic,
  Strikethrough,
  Heading,
  List,
  ListOrdered,
  ListChecks,
  Minus,
  Link2,
  Quote,
  Code,
  SquareCode,
  Table,
  Image,
  Check,
  X,
  Copy,
  ClipboardCopy,
  Eye,
  Pencil,
} from "lucide-react";
import { type Editor } from "./editor";
import { type Block, taskColors, type TaskStatus } from "./geometry";
import { desktop } from "./platform";
import { t } from "./i18n";

const labels = {
  todo: "К выполнению",
  active: "В работе",
  review: "На проверке",
  blocked: "Заблокировано",
  done: "Выполнено",
} as const;
const formats = [
  ["Полужирный", Bold, "**", "**"],
  ["Курсив", Italic, "*", "*"],
  ["Зачёркнутый", Strikethrough, "~~", "~~"],
  ["Заголовок", Heading, "# "],
  ["Маркированный список", List, "- "],
  ["Нумерованный список", ListOrdered, "1. "],
  ["Чек-лист", ListChecks, "- [ ] "],
  ["Цитата", Quote, "> "],
  ["Разделитель", Minus, "\n\n---\n\n", ""],
  ["Ссылка", Link2, "[", "](https://)"],
  ["Изображение", Image, "![", "](https://)"],
  ["Код", Code, "`", "`"],
  ["Блок кода", SquareCode, "\n```\n", "\n```\n"],
  ["Таблица", Table, "\n| A | B |\n| --- | --- |\n| ", " |  |\n"],
] as const;
function openLink(url?: string) {
  if (!url || !/^https?:\/\//i.test(url)) return;
  if (desktop) void desktop.open(url);
  else if (window.JmiroAndroid) window.JmiroAndroid.open(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}
const Preview = memo(function Preview({ value }: { value: string }) {
  return (
    <div className="taskPreview">
      <Markdown
        skipHtml
        remarkPlugins={[gfm]}
        components={{
          a: ({ href, children }) => (
            <a
              href={href}
              onClick={(e) => {
                e.preventDefault();
                openLink(href);
              }}
            >
              {children}
            </a>
          ),
          img: ({ src, alt }) => (
            <button
              onClick={() =>
                openLink(typeof src === "string" ? src : undefined)
              }
            >
              <Image />
              {alt}
            </button>
          ),
        }}
      >
        {value}
      </Markdown>
    </div>
  );
});
async function copy(ed: Editor, text: string) {
  try {
    if (window.JmiroAndroid) window.JmiroAndroid.copy(text);
    else await navigator.clipboard.writeText(text);
  } catch {
    const el = document.createElement("textarea");
    document.body.append(el);
    el.value = text;
    el.select();
    const ok = document.execCommand("copy");
    el.remove();
    if (!ok) return ed.notify(t("Нет доступа к буферу"));
  }
  ed.notify(t("Скопировано"));
}

export function TaskPanel({ ed, b }: { ed: Editor; b: Block }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [preview, show] = useState(!!b.description?.trim());
  const history = useRef(true);
  useEffect(
    () => () => {
      if (ed.taskEditing === b.id) ed.taskEditing = "";
    },
    [ed, b.id],
  );
  const status = b.status ?? "todo";
  const locked = ed.locked || ed.blockLocked(b.id);
  const change = (patch: Partial<Block>) => {
    ed.patch(b.id, patch, history.current);
    history.current = false;
  };
  const end = () => {
    history.current = true;
    ed.taskEditing = "";
  };
  const begin = () => {
    ed.taskEditing = b.id;
  };
  function format(prefix: string, suffix?: string) {
    const el = field.current!;
    let a = el.selectionStart,
      z = el.selectionEnd;
    if (suffix === undefined) a = el.value.lastIndexOf("\n", a - 1) + 1;
    const text = el.value.slice(a, z);
    const replacement =
      suffix === undefined
        ? text
            .split("\n")
            .map(
              (line, i) =>
                (prefix === "1. " ? String(i + 1) + ". " : prefix) + line,
            )
            .join("\n")
        : prefix + text + suffix;
    el.focus();
    el.setRangeText(replacement, a, z);
    el.setSelectionRange(
      a + prefix.length,
      a + replacement.length - (suffix?.length || 0),
    );
    change({ description: el.value });
  }
  const update = (s: TaskStatus) =>
    ed.patch(b.id, {
      status: s,
      closedBy: s === "done" ? ed.userName : undefined,
    });
  return (
    <aside
      className={
        "panel taskPanel" +
        (ed.screen(b).x > innerWidth * 0.58 ? " onLeft" : "")
      }
      aria-label={t("Задача")}
    >
      <header>
        <strong>{t("Задача")}</strong>
        <small>
          {ed.room
            ? ed.room.dirty
              ? t("Синхронизация…")
              : ed.room.state === "online"
                ? t("Сохранено")
                : t("Нет связи · просмотр")
            : ed.saving}
        </small>
        <button
          title={t("Закрыть")}
          onClick={() => {
            ed.selection = [];
            ed.menu = "";
            ed.redraw();
          }}
        >
          <X />
        </button>
      </header>
      <input
        aria-label={t("Название задачи")}
        readOnly={locked}
        placeholder={t("Название задачи")}
        value={b.text || ""}
        onFocus={begin}
        onBlur={end}
        onChange={(e) => change({ text: e.target.value })}
      />
      <div className="taskRow">
        <select
          aria-label={t("Статус")}
          disabled={locked}
          value={status}
          style={{ background: taskColors[status] }}
          onChange={(e) => update(e.target.value as TaskStatus)}
        >
          {(Object.keys(labels) as TaskStatus[]).map((s) => (
            <option key={s} value={s}>
              {t(labels[s])}
            </option>
          ))}
        </select>
        <button
          className={status === "done" ? "chosen" : ""}
          disabled={locked}
          onClick={() => update(status === "done" ? "todo" : "done")}
        >
          <Check />
          {status === "done" ? t("Переоткрыть") : t("Завершить")}
        </button>
      </div>
      <input
        placeholder={t("Исполнитель")}
        aria-label={t("Исполнитель")}
        readOnly={locked}
        value={b.assignee || ""}
        onFocus={begin}
        onBlur={end}
        onChange={(e) => change({ assignee: e.target.value })}
      />
      <div className="taskRow">
        <strong>{t("Описание")}</strong>
        {!locked && (
          <button onClick={() => show(!preview)}>
            {preview ? <Pencil /> : <Eye />}
            {preview ? t("Редактировать") : t("Просмотр")}
          </button>
        )}
      </div>
      {preview || locked ? (
        <Preview value={b.description || t("Без описания")} />
      ) : (
        <>
          <div className="taskFormats">
            {formats.map(([name, Icon, prefix, suffix]) => (
              <button
                key={name}
                title={t(name)}
                aria-label={t(name)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => format(prefix, suffix)}
              >
                <Icon />
              </button>
            ))}
          </div>
          <textarea
            aria-label={t("Описание")}
            ref={field}
            onFocus={begin}
            onBlur={end}
            value={b.description || ""}
            onChange={(e) => change({ description: e.target.value })}
            placeholder={t("Что нужно сделать? Где работать? Как проверить?")}
          />
        </>
      )}
      {b.result && (
        <>
          <strong>{t("Результат")}</strong>
          <Preview value={b.result} />
        </>
      )}
      <small>
        {b.author}{" "}
        {b.createdAt &&
          new Date(b.createdAt).toLocaleString(
            document.documentElement.lang,
          )}{" "}
        {b.closedBy && " · " + t("Завершил") + " " + b.closedBy}
      </small>
      <button onClick={() => copy(ed, [b.text, b.description].join("\n\n"))}>
        <Copy />
        {t("Скопировать постановку")}
      </button>
      {ed.room && (
        <button
          className="primary"
          disabled={ed.room.dirty || ed.room.state !== "online"}
          onClick={() =>
            copy(
              ed,
              t(
                "Открой задачу через Jmiro MCP, выполни её, проверь и верни результат на проверку.",
              ) +
                " boardId=" +
                ed.board.id +
                " taskId=" +
                b.id,
            )
          }
        >
          <ClipboardCopy />
          {t("Скопировать запрос для агента")}
        </button>
      )}
    </aside>
  );
}
