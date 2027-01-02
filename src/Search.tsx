import { t } from "./i18n";
import { useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { type Editor } from "./editor";
import { center, clamp, extent, type Block } from "./geometry";
import { readFile } from "./storage";
import { pdfTask } from "./files";

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
const fold = (text: string) => text.toLowerCase().replaceAll("ё", "е");

type Hit = { block: Block; page?: number; text: string; index: number };

// File keys are immutable. Reuse extracted pages when editing the query or
// toggling between document and presentation mode. Never retain PDF workers.
function usePages(ed: Editor, active: boolean) {
  const [pages, setPages] = useState(new Map<string, string[]>());
  const [failed, setFailed] = useState(0);
  const [busy, setBusy] = useState(false);
  const sources = useMemo(
    () => [
      ...new Set(
        ed.blocks.flatMap((b) =>
          (b.kind === "pdf" || b.kind === "slides") && b.src ? [b.src] : [],
        ),
      ),
    ],
    [ed.blocks],
  );
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setFailed(0);
    async function extract() {
      setBusy(true);
      for (const src of sources) {
        if (pages.has(src)) continue;
        if (cancelled) return;
        try {
          const file = await readFile(src);
          if (cancelled) return;
          const task = await pdfTask(file);
          try {
            const doc = await task.promise;
            const texts: string[] = [];
            for (let i = 1; i <= doc.numPages; i++) {
              if (cancelled) return;
              const page = await doc.getPage(i);
              const content = await page.getTextContent();
              texts.push(
                normalize(
                  content.items
                    .map((item) =>
                      "str" in item ? item.str + (item.hasEOL ? " " : "") : "",
                    )
                    .join(""),
                ),
              );
              page.cleanup();
            }
            if (!cancelled) setPages((old) => new Map(old).set(src, texts));
          } finally {
            await task.destroy();
          }
        } catch {
          if (!cancelled) setFailed((n) => n + 1);
        }
      }
      if (!cancelled) setBusy(false);
    }
    void extract();
    return () => {
      cancelled = true;
    };
  }, [sources, active]);
  return { pages, busy, failed };
}

export function BoardSearch({ ed }: { ed: Editor }) {
  const labels: Partial<Record<Block["kind"], string>> = {
    text: t("Текст"),
    sticky: t("Карточка"),
    task: t("Задача"),
    group: t("Группа"),
    comment: t("Комментарий"),
    line: t("Линия"),
    arrow: t("Стрелка"),
    link: t("Ссылка"),
    pdf: t("Документ"),
    slides: t("Презентация"),
    triangle: t("Треугольник"),
    rect: t("Прямоугольник"),
    ellipse: t("Эллипс"),
    diamond: t("Ромб"),
    emoji: t("Эмодзи"),
  };

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const term = fold(normalize(query));
  const { pages, busy, failed } = usePages(ed, !!term && filter === "all");
  const hits = useMemo(() => {
    const results: Hit[] = [];
    if (!term && filter === "all") return results;
    for (const block of ed.blocks) {
      if (
        filter !== "all" &&
        (block.kind !== "task" ||
          (filter === "empty" && block.description?.trim()) ||
          (filter === "open" &&
            (block.status === "done" || block.status === "rejected")))
      )
        continue;
      function match(text: string, page?: number) {
        const index = fold(text).indexOf(term);
        if (index !== -1) results.push({ block, page, text, index });
      }
      match(
        normalize(
          [
            block.text,
            block.description,
            block.url,
            block.author,
            block.assignee,
            block.result,
          ]
            .filter(Boolean)
            .join(" "),
        ),
      );
      if (block.src)
        pages.get(block.src)?.forEach((text, i) => match(text, i + 1));
    }
    return results;
  }, [ed.blocks, term, pages, filter]);
  function visit({ block: b, page }: Hit) {
    ed.reset();
    const box = extent(b, ed.map);
    const narrow = innerWidth < 760;
    const available = narrow ? innerWidth : innerWidth - 350;
    const z = clamp(
      Math.min((available - 120) / box.w, (innerHeight - 200) / box.h),
      0.03,
      2,
    );
    const c = center(box);
    ed.board.cam = {
      x: c.x + (innerWidth - available - 60) / (2 * z),
      y: c.y,
      z,
    };
    if (b.kind === "comment") ed.comment = b.id;
    else {
      ed.menu = narrow || b.kind === "task" ? "" : "search";
      ed.selection = [b.id];
    }
    if (page) ed.patch(b.id, { page, scroll: false }, false);
    else ed.persist();
  }
  return (
    <aside
      className="boards panel boardSearch"
      aria-label={t("Поиск на доске")}
    >
      <header>
        <strong>{t("Поиск на доске")}</strong>
        <button title={t("Закрыть поиск")} onClick={() => ed.toggle("search")}>
          <X />
        </button>
      </header>
      <label className="search">
        <Search size={16} />
        <input
          type="search"
          autoFocus
          placeholder={t("Найти текст на доске")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && hits.length) visit(hits[0]);
          }}
        />
      </label>
      <select
        aria-label={t("Задачи")}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      >
        <option value="all">{t("Все блоки")}</option>
        <option value="tasks">{t("Задачи")}</option>
        <option value="empty">{t("Без описания")}</option>
        <option value="open">{t("Открытые")}</option>
      </select>
      {!term && filter === "all" ? (
        <p>
          {t(
            "Ищите по тексту блоков, комментариям, страницам документов и слайдам.",
          )}
        </p>
      ) : (
        <>
          <p role="status">
            {hits.length
              ? t("Найдено ") + hits.length
              : busy
                ? ""
                : t("Ничего не найдено")}
            {busy ? t("  Идёт поиск в файлах…") : ""}
          </p>
          {!!failed && (
            <p>
              {t("Не удалось прочитать файлов —")} {failed}
            </p>
          )}
          <nav>
            {hits.map(({ block: b, page, text, index }, i) => {
              const start = Math.max(0, index - 32),
                end = index + term.length;
              return (
                <button
                  key={b.id + "-" + page}
                  aria-current={
                    ed.focus === b && (!page || page === (b.page || 1))
                  }
                  onClick={() => visit(hits[i])}
                >
                  <small>
                    {labels[b.kind] || t("Файл")}
                    {page &&
                      " · " +
                        (b.kind === "slides" ? t("Слайд ") : t("Стр. ")) +
                        page +
                        " · " +
                        b.text}
                  </small>
                  <div>
                    {start > 0 && "…"}
                    {text.slice(start, index)}
                    <mark>{text.slice(index, end)}</mark>
                    {text.slice(end, end + 72)}
                    {text.length > end + 72 && "…"}
                  </div>
                </button>
              );
            })}
          </nav>
        </>
      )}
    </aside>
  );
}
