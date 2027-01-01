import { t } from "./i18n";
import { eraser, InkPath, eraserCursor } from "./Ink";
import { useFileKeys } from "./fileKeys";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Mouse,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { readFile } from "./storage";
import { pdfTask } from "./files";
import { clamp, uid, type Block, type Mark, type Point } from "./geometry";
import { linePath, type Editor } from "./editor";

type Props = { b: Block; ed: Editor; ready?: () => void };
type PageProps = Props & {
  resolution: number;
  doc: PDFDocumentProxy;
  page: number;
  full: boolean;
  continuous: boolean;
  ratio: number;
};

// Retain the previous state of the current page for fullscreen undo.
const previousMarks = new WeakMap<Mark[], Mark[]>();
// Page space has a fixed width regardless of viewport, device scale or board zoom.
function Ink({
  ed,
  b,
  page,
  ratio,
  full,
}: Omit<PageProps, "doc" | "continuous" | "resolution">) {
  const [preview, setPreview] = useState<Mark[]>();
  const [draft, setDraft] = useState<Mark>();
  const [trails, setTrails] = useState<(Mark & { id: string })[]>([]);
  const drawing = useRef<{
    pointer: number;
    points: Point[];
    mark: Mark;
    laser: boolean;
    erase: boolean;
  } | null>(null);
  const height = 1000 / ratio;
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * 1000) / rect.width,
      y: ((e.clientY - rect.top) * height) / rect.height,
    };
  };
  const erase = ed.tool === "eraser";
  const enabled = full && (erase || ed.tool === "draw" || ed.tool === "laser");
  const marks = b.marks?.[page] || [];
  function next(e: PointerEvent<SVGSVGElement>) {
    const g = drawing.current;
    if (!g || g.pointer !== e.pointerId) return;
    const p = point(e);
    const prev = g.points.at(-1)!;
    if (prev.x !== p.x || prev.y !== p.y) g.points.push(p);
    if (!g.erase) g.mark = { ...g.mark, path: linePath(g.points) };
    return g;
  }
  return (
    <svg
      className="pageInk"
      viewBox={`0 0 1000 ${height}`}
      preserveAspectRatio="none"
      style={{
        pointerEvents: enabled ? "auto" : "none",
        cursor: erase ? eraserCursor(ed.eraserWidth) : undefined,
      }}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      onPointerDown={(e) => {
        if (!enabled || e.button !== 0 || drawing.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const points = [point(e)];
        const laser = ed.tool === "laser";
        const color =
          ed.color === "var(--ink)"
            ? getComputedStyle(e.currentTarget).color
            : ed.color;
        const mark = {
          path: linePath(points),
          color: laser ? "#ff4669" : color,
          width:
            ((erase ? ed.eraserWidth : laser ? 4 : ed.width) * 1000) /
            e.currentTarget.getBoundingClientRect().width,
        };
        drawing.current = { pointer: e.pointerId, points, mark, laser, erase };
        if (erase)
          setPreview(eraser(points, mark.width, false).marks(marks, height));
        else setDraft(mark);
      }}
      onPointerMove={(e) => {
        const g = next(e);
        if (g?.erase)
          setPreview(
            eraser(g.points, g.mark.width, false).marks(marks, height),
          );
        else if (g) setDraft(g.mark);
      }}
      onPointerCancel={() => {
        drawing.current = null;
        setPreview(undefined);
        setDraft(undefined);
      }}
      onPointerUp={(e) => {
        const g = next(e);
        if (!g) return;
        drawing.current = null;
        setPreview(undefined);
        setDraft(undefined);
        if (g.laser) {
          const id = uid();
          setTrails((old) => [...old, { ...g.mark, id }]);
          setTimeout(
            () => setTrails((old) => old.filter((t) => t.id !== id)),
            1650,
          );
        } else {
          const next = g.erase
            ? eraser(g.points, g.mark.width, true).marks(marks, height)
            : [...marks, g.mark];
          if (
            next.length === marks.length &&
            next.every((m, i) => m === marks[i])
          )
            return;
          previousMarks.set(next, marks);
          ed.patch(b.id, { marks: { ...b.marks, [page]: next } });
        }
      }}
    >
      {(preview || marks).map((m, i) => (
        <InkPath
          key={i}
          ink={m}
          size={{ w: 1000, h: height }}
          width={m.width}
        />
      ))}
      {draft && (
        <path d={draft.path} stroke={draft.color} strokeWidth={draft.width} />
      )}
      {trails.map((m) => (
        <path
          key={m.id}
          className="laser fading"
          d={m.path}
          stroke={m.color}
          strokeWidth={m.width}
        />
      ))}
    </svg>
  );
}

function Sheet({
  b,
  ed,
  resolution,
  doc,
  page,
  full,
  continuous,
  ratio,
  ready,
}: PageProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(!continuous);
  const [aspect, setAspect] = useState(ratio);
  const [canvas, setCanvas] = useState<HTMLCanvasElement>();
  const [error, setError] = useState(false);
  useLayoutEffect(() => {
    if (continuous) return;
    // WebKit applies CSS zoom twice to container query units. Measure the
    // available height in board units so the page and its ink stay aligned.
    const sheet = ref.current!;
    const paper = sheet.parentElement!;
    const fit = () => {
      sheet.style.maxWidth = paper.clientHeight * aspect + "px";
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(paper);
    return () => {
      observer.disconnect();
      sheet.style.maxWidth = "";
    };
  }, [continuous, aspect]);
  useEffect(() => {
    if (!continuous) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      {
        root: ref.current!.parentElement,
        rootMargin: "80% 0px",
      },
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [continuous]);
  useLayoutEffect(() => {
    if (canvas || error) ready?.();
  }, [canvas, error, ready]);
  useEffect(() => {
    if (!visible) {
      setCanvas(undefined);
      return;
    }
    let active = true,
      stop = () => {};
    doc
      .getPage(page)
      .then((pdf) => {
        if (!active) return;
        const size = pdf.getViewport({ scale: 1 });
        setAspect(size.width / size.height);
        const viewport = pdf.getViewport({
          scale: resolution / Math.max(size.width, size.height),
        });
        const next = document.createElement("canvas");
        next.width = viewport.width;
        next.height = viewport.height;
        const task = pdf.render({ canvas: next, viewport });
        stop = () => task.cancel();
        return task.promise.then(() => {
          if (active) setCanvas(next);
        });
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
      stop();
    };
  }, [doc, page, visible, resolution]);
  return (
    <div
      ref={ref}
      className="sheet"
      data-page={page}
      style={{ aspectRatio: aspect, width: "100%" }}
    >
      {error ? (
        t("Ошибка чтения страницы")
      ) : (
        <div
          className="bitmap"
          ref={(el) => {
            if (el && canvas && canvas.parentNode !== el)
              el.replaceChildren(canvas);
            if (el && !canvas) el.replaceChildren();
          }}
        />
      )}
      {visible && <Ink b={b} ed={ed} page={page} ratio={aspect} full={full} />}
    </div>
  );
}

export function Document({ b, ed, ready, scale }: Props & { scale: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const page = b.page || 1;
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [error, setError] = useState(false);
  const [full, setFull] = useState(false);
  const continuous = !!b.scroll && b.kind === "pdf";
  // Quantize the long edge to avoid re-rendering for small changes in size.
  const pixels = full
    ? Math.max(innerWidth, innerHeight) * devicePixelRatio
    : Math.max(b.w, b.h) * scale;
  const resolution = clamp(
    Math.ceil(pixels / 512) * 512,
    full || b.w > 850 ? 2250 : 1050,
    4096,
  );
  const [ratio, setRatio] = useState(1);
  const last = useRef(0);
  useEffect(() => {
    let alive = true;
    const task = readFile(b.src!).then(pdfTask);
    task
      .then((t) => t.promise)
      .then(async (pdf) => {
        const size = (await pdf.getPage(1)).getViewport({ scale: 1 });
        if (alive) {
          setRatio(size.width / size.height);
          setDoc(pdf);
        }
      })
      .catch(() => {
        if (alive) {
          setError(true);
          ready?.();
        }
      });
    return () => {
      alive = false;
      task.then((t) => t.destroy()).catch(() => {});
    };
  }, [b.src]);
  useEffect(() => {
    const el = ref.current!;
    const change = () => {
      const active = document.fullscreenElement === el;
      if (!active && ed.fullDocument !== el) return;
      ed.fullDocument = active ? el : undefined;
      setFull(active);
      ed.choose("cursor");
    };
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, [ed]);
  function go(n: number, behavior: ScrollBehavior = "smooth") {
    const scroller = paper.current;
    if (!scroller) return;
    const sheet = scroller.children[n - 1] as HTMLElement | undefined;
    if (sheet) scroller.scrollTo({ top: sheet.offsetTop, behavior });
  }
  useLayoutEffect(() => {
    if (continuous && doc) go(page, "instant");
    else if (paper.current) paper.current.scrollTop = 0;
  }, [continuous, doc, full]);
  function turn(n: number) {
    if (!doc) return;
    const target = clamp(page + n, 1, doc.numPages);
    if (continuous) go(target);
    else ed.patch(b.id, { page: target }, false);
  }
  useFileKeys(ed, b.id, (e) => {
    if (!doc || full) return false;
    const steps: Record<string, number> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
      PageDown: 1,
      PageUp: -1,
      Home: 1 - page,
      End: doc.numPages - page,
    };
    if (!(e.code in steps)) return false;
    turn(steps[e.code]);
    return true;
  });
  useEffect(() => {
    if (!full) return;
    const listener = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
        e.preventDefault();
        const marks = b.marks?.[page];
        if (marks && (marks.length || previousMarks.has(marks)))
          ed.patch(b.id, {
            marks: {
              ...b.marks,
              [page]: previousMarks.get(marks) || marks.slice(0, -1),
            },
          });
        return;
      }
      if (e.code === "KeyE") ed.choose("eraser");
      if (e.code === "KeyB") ed.choose("draw");
      if (e.code === "KeyP") ed.choose("laser");
      if (e.code === "KeyV") ed.choose("cursor");
      if (
        ["ArrowRight", "ArrowDown", " ", "ArrowLeft", "ArrowUp"].includes(e.key)
      ) {
        e.preventDefault();
        turn(["ArrowLeft", "ArrowUp"].includes(e.key) ? -1 : 1);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  });
  return (
    <div
      className="document"
      ref={ref}
      data-wheel={continuous || full || undefined}
      onWheel={(e) => {
        if (!full || continuous || performance.now() - last.current < 225)
          return;
        turn(Math.sign(e.deltaY));
        last.current = performance.now();
      }}
    >
      {error ? (
        t("Ошибка чтения документа")
      ) : (
        <div
          ref={paper}
          className={"paper" + (continuous ? " continuous" : "")}
          onScroll={(e) => {
            if (!continuous || !doc) return;
            const el = e.currentTarget;
            const mid = el.scrollTop + el.clientHeight / 2;
            let low = 0,
              high = doc.numPages - 1;
            while (low < high) {
              const i = Math.ceil((low + high) / 2);
              if ((el.children[i] as HTMLElement).offsetTop <= mid) low = i;
              else high = i - 1;
            }
            if (low + 1 !== page) ed.patch(b.id, { page: low + 1 }, false);
          }}
        >
          {doc &&
            (continuous
              ? Array.from({ length: doc.numPages }, (_, i) => i + 1)
              : [page]
            ).map((n) => (
              <Sheet
                key={n}
                resolution={resolution}
                ready={ready}
                ed={ed}
                b={b}
                doc={doc}
                page={n}
                continuous={continuous}
                ratio={ratio}
                full={full}
              />
            ))}
        </div>
      )}
      <div className="mediaControls" data-interact>
        {b.kind === "pdf" && (
          <button
            title={t("Листать колёсиком")}
            className={continuous ? "chosen" : ""}
            onClick={() => ed.patch(b.id, { scroll: !continuous }, false)}
          >
            <Mouse />
          </button>
        )}
        <button
          title={t("Назад")}
          disabled={page <= 1}
          onClick={() => turn(-1)}
        >
          <ChevronLeft />
        </button>
        <span>
          {page} / {doc?.numPages || "…"}
        </span>
        <button
          title={t("Вперёд")}
          disabled={!doc || page >= doc.numPages}
          onClick={() => turn(1)}
        >
          <ChevronRight />
        </button>
        <button
          title={full ? t("Свернуть") : t("На весь экран")}
          onClick={() =>
            full ? document.exitFullscreen() : ref.current?.requestFullscreen()
          }
        >
          {full ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
    </div>
  );
}
