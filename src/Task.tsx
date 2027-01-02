import { MarkdownField, format } from "./MarkdownField";
import type { EditorView } from "@codemirror/view";
import { useEffect, useRef, useState, memo } from "react";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import {
  Maximize2,
  Minimize2,
  StickyNote,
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
  idea: "Идея",
  rejected: "Забраковано",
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
  const field = useRef<EditorView>(null);
  const [expanded, expand] = useState(false);
  const [warning, ask] = useState(false);
  const [preview, show] = useState(!!b.description?.trim());
  const history = useRef(true);
  useEffect(
    () => () => {
      if (ed.taskEditing === b.id) ed.taskEditing = "";
    },
    [ed, b.id],
  );
  const status = b.status ?? "todo";
  const legacy = ed.room && !ed.room.api.login?.teams;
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
  const update = (s: TaskStatus) =>
    ed.patch(b.id, {
      status: s,
      closedBy: s === "done" || s === "rejected" ? ed.userName : undefined,
    });
  return (
    <aside
      className={
        "panel taskPanel" +
        (expanded ? " expanded" : "") +
        (ed.screen(b).x + (b.w * ed.cam.z) / 2 > innerWidth / 2 + 40
          ? " onLeft"
          : "")
      }
      onKeyDown={(e) => {
        if (e.key === "Escape" && (warning || expanded)) {
          e.stopPropagation();
          if (warning) ask(false);
          else expand(false);
        }
      }}
      aria-label={t("Задача")}
    >
      <div className="taskAside">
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
        <div className="lifeCycle" role="group" aria-label={t("Статус")}>
          {([["todo", "idea"], ["active"], ["done", "rejected"]] as const).map(
            (col) => (
              <div key={col[0]}>
                {col.map((v) => (
                  <button
                    key={v}
                    data-status={v}
                    aria-pressed={status === v}
                    disabled={
                      locked || (!!legacy && (v === "idea" || v === "rejected"))
                    }
                    style={{ "--state": taskColors[v] } as React.CSSProperties}
                    onClick={() => update(v)}
                  >
                    {status === v && <Check />}
                    {t(labels[v])}
                  </button>
                ))}
              </div>
            ),
          )}
        </div>
        {legacy && (
          <small>
            {t("Для команд и новых статусов обновите сервер до версии 1.2.18.")}
          </small>
        )}
        {(status === "review" || status === "blocked") && (
          <strong
            className="agentStatus"
            style={{ background: taskColors[status] }}
          >
            {t(labels[status])}
          </strong>
        )}
        <input
          placeholder={t("Исполнитель")}
          aria-label={t("Исполнитель")}
          readOnly={locked}
          value={b.assignee || ""}
          onFocus={begin}
          onBlur={end}
          onChange={(e) => change({ assignee: e.target.value })}
        />
        <section className="briefEditor">
          <div className="taskRow">
            <strong>{t("Описание")}</strong>
            {!locked && (
              <button onClick={() => show(!preview)}>
                {preview ? <Pencil /> : <Eye />}
                {preview ? t("Редактировать") : t("Просмотр")}
              </button>
            )}
            <button
              title={
                expanded ? t("Свернуть редактор") : t("Развернуть редактор")
              }
              onClick={() => {
                expand(!expanded);
                if (!expanded) show(false);
              }}
            >
              {expanded ? <Minimize2 /> : <Maximize2 />}
            </button>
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
                    onClick={() => format(field.current!, prefix, suffix)}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
              <MarkdownField
                field={field}
                begin={begin}
                end={end}
                value={b.description || ""}
                change={(description) => change({ description })}
              />
            </>
          )}
        </section>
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
        <div className="secondaryActions">
          <button
            title={t("Скопировать постановку")}
            onClick={() => copy(ed, [b.text, b.description].join("\n\n"))}
          >
            <Copy />
            {t("Скопировать постановку")}
          </button>
          {!locked && (
            <button
              title={t("Преобразовать в карточку")}
              onClick={() => ask(true)}
            >
              <StickyNote />
              {t("Преобразовать в карточку")}
            </button>
          )}
        </div>
        {warning && !locked && (
          <div className="taskWarning" role="alertdialog">
            <p>
              {t(
                "Описание, статус, исполнитель, результат и другие данные задачи будут потеряны. Продолжить?",
              )}
            </p>
            <div className="taskRow">
              <button onClick={() => ask(false)}>{t("Отмена")}</button>
              <button
                className="danger"
                onClick={() => {
                  ed.menu = "";
                  ed.patch(b.id, {
                    kind: "sticky",
                    color: ed.paper,
                    description: undefined,
                    createdAt: undefined,
                    status: undefined,
                    closedBy: undefined,
                    assignee: undefined,
                    result: undefined,
                    resultVersion: undefined,
                    author: ed.userName,
                    showAuthor: false,
                  });
                }}
              >
                {t("Подтвердить")}
              </button>
            </div>
          </div>
        )}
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
      </div>
    </aside>
  );
}
