import { lazy, Suspense, useRef, useEffect, useState } from "react";
import {
  ExternalLink,
  Box,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  Mouse,
  Pause,
  Play,
  File,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { read } from "./storage";
import { pdfTask } from "./files";
import { clamp, type Block } from "./geometry";

const Model = lazy(() => import("./Model"));
type Props = { b: Block; patch: (change: Partial<Block>) => void };
function useURL(src?: string) {
  const [url, set] = useState<string>();
  useEffect(() => {
    set(undefined);
    if (!src?.startsWith("file:")) return;
    let active = true,
      link = "";
    read<Blob>(src).then((blob) => {
      if (active && blob) set((link = URL.createObjectURL(blob)));
    });
    return () => {
      active = false;
      if (link) URL.revokeObjectURL(link);
    };
  }, [src]);
  return src?.startsWith("file:") ? url : src;
}

function Document({ b, patch }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const page = b.page || 1;
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [error, setError] = useState(false);
  const [full, setFull] = useState(false);
  const [hd, setHD] = useState(false);
  const [rendered, render] = useState<HTMLCanvasElement>();
  useEffect(() => {
    let alive = true;
    const task = read<Blob>(b.src!).then(pdfTask);
    task
      .then((t) => t.promise)
      .then((pdf) => {
        if (alive) setDoc(pdf);
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
      task.then((t) => t.destroy()).catch(() => {});
    };
  }, [b.src]);
  useEffect(() => {
    if (!doc) return;
    let alive = true,
      stop = () => {};
    doc
      .getPage(page)
      .then((pdf) => {
        if (!alive) return;
        const size = pdf.getViewport({ scale: 1 });
        const viewport = pdf.getViewport({
          scale: (full || hd ? 2250 : 1050) / Math.max(size.width, size.height),
        });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const task = pdf.render({ canvas, viewport });
        stop = () => task.cancel();
        return task.promise.then(() => {
          if (alive) render(canvas);
        });
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
      stop();
    };
  }, [doc, page, full, hd]);
  useEffect(() => {
    const el = ref.current!;
    const onFull = () => setFull(document.fullscreenElement === el);
    document.addEventListener("fullscreenchange", onFull);
    const observer = new ResizeObserver(() => setHD(el.clientWidth > 850));
    observer.observe(el);
    return () => {
      observer.disconnect();
      document.removeEventListener("fullscreenchange", onFull);
    };
  }, []);
  function turn(n: number) {
    if (doc) patch({ page: clamp(page + n, 1, doc.numPages) });
  }
  useEffect(() => {
    if (!full) return;
    const listener = (e: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", " "].includes(e.key)) {
        e.preventDefault();
        turn(1);
      }
      if (["ArrowLeft", "ArrowUp"].includes(e.key)) turn(-1);
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  });
  const last = useRef(0);
  return (
    <div
      ref={ref}
      className="document"
      data-wheel={b.scroll || full || undefined}
      onWheel={(e) => {
        if (!b.scroll && !full) return;
        if (performance.now() - last.current > 225) {
          turn(Math.sign(e.deltaY));
          last.current = performance.now();
        }
      }}
    >
      {error ? (
        "Ошибка чтения документа"
      ) : (
        <div
          className="paper"
          ref={(el) => {
            if (el && rendered && rendered.parentNode !== el)
              el.replaceChildren(rendered);
          }}
        />
      )}
      <div className="mediaControls" data-interact>
        {b.kind === "pdf" && (
          <button
            title="Листать колёсиком"
            className={b.scroll ? "chosen" : ""}
            onClick={() => patch({ scroll: !b.scroll })}
          >
            <Mouse />
          </button>
        )}
        <button title="Назад" disabled={page <= 1} onClick={() => turn(-1)}>
          <ChevronLeft />
        </button>
        <span>
          {page} / {doc?.numPages || "…"}
        </span>
        <button
          title="Вперёд"
          disabled={!doc || page >= doc.numPages}
          onClick={() => turn(1)}
        >
          <ChevronRight />
        </button>
        <button
          title={full ? "Свернуть" : "На весь экран"}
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

function Picture({ b, src }: { b: Block; src?: string }) {
  const url = useURL(src);
  const [paused, pause] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  return (
    <div className={"picture " + (b.style || "")}>
      {url && <img ref={img} hidden={paused} draggable={false} src={url} />}
      {b.style === "photo" && <span>{b.text}</span>}
      {b.kind === "gif" && src === b.src && (
        <>
          <canvas hidden={!paused} ref={canvas} />
          <button
            className="gifButton"
            data-interact
            title={paused ? "Воспроизвести" : "Пауза"}
            onClick={() => {
              const c = canvas.current!,
                image = img.current;
              if (!image) return;
              if (!paused) {
                c.width = image.naturalWidth;
                c.height = image.naturalHeight;
                c.getContext("2d")!.drawImage(image, 0, 0);
              }
              pause(!paused);
            }}
          >
            {paused ? <Play /> : <Pause />}
          </button>
        </>
      )}
    </div>
  );
}
function Video({ b }: { b: Block }) {
  const url = useURL(b.src);
  const poster = useURL(b.thumb);
  const video = useRef<HTMLVideoElement>(null);
  const [playing, set] = useState(false);
  return (
    <div className="video">
      <video
        src={url}
        ref={video}
        poster={poster}
        controls={playing}
        data-interact={playing || undefined}
        onPause={() => set(false)}
        onPlay={() => set(true)}
      />
      {!playing && (
        <button
          title="Воспроизвести"
          data-interact
          onClick={() => video.current?.play()}
        >
          <Play fill="currentColor" />
        </button>
      )}
    </div>
  );
}
export function Media({ b, patch, small }: Props & { small: boolean }) {
  if (b.kind === "link")
    return (
      <div className="link">
        {b.thumb && <Picture b={b} src={b.thumb} />}
        <strong>{b.text}</strong>
        <p>{b.description}</p>
        <button
          data-interact
          title="Открыть в браузере"
          onClick={() =>
            window.desktop
              ? window.desktop.open(b.url!)
              : window.open(b.url, "_blank", "noopener")
          }
        >
          {new URL(b.url!).hostname}
          <ExternalLink size={14} />
        </button>
      </div>
    );
  if (small)
    return b.thumb || b.kind === "image" ? (
      <Picture b={b} src={b.thumb || b.src} />
    ) : (
      <div className="model">{b.kind === "model" ? <Box /> : <File />}</div>
    );
  if (b.kind === "video") return <Video b={b} />;
  if (b.kind === "model")
    return (
      <Suspense fallback={<Box />}>
        <Model b={b} patch={patch} />
      </Suspense>
    );
  if (b.kind === "pdf" || b.kind === "slides")
    return <Document b={b} patch={patch} />;
  return <Picture b={b} src={b.src} />;
}
