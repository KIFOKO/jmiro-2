import { desktop } from "./platform";
import {
  useCallback,
  lazy,
  Suspense,
  useRef,
  useEffect,
  useState,
} from "react";
import {
  ExternalLink,
  Box,
  Pause,
  Play,
  File,
  Image,
  Film,
  Video as VideoIcon,
  Presentation,
  FileText,
  Link2,
  FileWarning,
} from "lucide-react";
import { Document } from "./Document";
import type { Editor } from "./editor";
import { readFile } from "./storage";
import { type Block } from "./geometry";

const Model = lazy(() => import("./Model"));
type Props = { b: Block; patch: (change: Partial<Block>) => void };
function useURL(src?: string, failed?: () => void) {
  const [url, set] = useState<string>();
  useEffect(() => {
    set(undefined);
    if (!src?.startsWith("file:")) return;
    let active = true,
      link = "";
    readFile(src)
      .then((blob) => {
        if (active && blob) set((link = URL.createObjectURL(blob)));
      })
      .catch(() => {
        if (active) failed?.();
      });
    return () => {
      active = false;
      if (link) URL.revokeObjectURL(link);
    };
  }, [src]);
  return src?.startsWith("file:") ? url : src;
}

type Events = { ready: () => void; failed: () => void };
function Picture({
  b,
  src,
  ready,
  failed,
}: { b: Block; src?: string } & Events) {
  const url = useURL(src, failed);
  const [paused, pause] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  return (
    <div className={"picture " + (b.style || "")}>
      {url && (
        <img
          onLoad={ready}
          onError={failed}
          ref={img}
          hidden={paused}
          draggable={false}
          src={url}
        />
      )}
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
function Video({ b, ready, failed }: { b: Block } & Events) {
  const url = useURL(b.src, failed);
  const poster = useURL(b.thumb);
  const video = useRef<HTMLVideoElement>(null);
  const [playing, set] = useState(false);
  return (
    <div className="video">
      <video
        src={url}
        onLoadedData={ready}
        onError={failed}
        preload="auto"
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
function Content({
  b,
  patch,
  small,
  ed,
  ready,
  failed,
}: Props & Events & { small: boolean; ed: Editor }) {
  if (b.kind === "link")
    return (
      <div className="link">
        {b.thumb && (
          <Picture ready={ready} failed={failed} b={b} src={b.thumb} />
        )}
        <strong>{b.text}</strong>
        <p>{b.description}</p>
        <button
          data-interact
          title="Открыть в браузере"
          onClick={() =>
            desktop
              ? desktop.open(b.url!)
              : window.open(b.url, "_blank", "noopener")
          }
        >
          {new URL(b.url!).hostname}
          <ExternalLink size={14} />
        </button>
      </div>
    );
  if (small)
    return (
      <Picture ready={ready} failed={failed} b={b} src={b.thumb || b.src} />
    );
  if (b.kind === "video") return <Video ready={ready} failed={failed} b={b} />;
  if (b.kind === "model")
    return (
      <Suspense fallback={<Box />}>
        <Model ready={ready} b={b} patch={patch} />
      </Suspense>
    );
  if (b.kind === "pdf" || b.kind === "slides")
    return <Document ready={ready} b={b} ed={ed} />;
  return <Picture ready={ready} failed={failed} b={b} src={b.src} />;
}

const icons = {
  image: Image,
  gif: Film,
  video: VideoIcon,
  pdf: FileText,
  slides: Presentation,
  model: Box,
  link: Link2,
};

// Stagger new mounts so a dense board doesn't start every decoder in one frame.
const queue = new Set<() => void>();
let scheduled = 0;
function drain() {
  scheduled = 0;
  for (const start of [...queue].slice(0, 4)) {
    queue.delete(start);
    start();
  }
  if (queue.size) scheduled = requestAnimationFrame(drain);
}
type MediaProps = Props & { small: boolean; ed: Editor; defer: boolean };
export function Media(props: MediaProps) {
  return <Preview key={String(props.small)} {...props} />;
}
function Preview(props: MediaProps) {
  const { b, small, defer } = props;
  const [started, start] = useState(false);
  const [status, set] = useState<"loading" | "ready" | "failed">("loading");
  const ready = useCallback(() => set("ready"), []);
  const failed = useCallback(() => set("failed"), []);
  const iconOnly = small && !b.thumb && b.kind !== "image" && b.kind !== "link";
  useEffect(() => {
    if (defer || started || iconOnly) return;
    const run = () => start(true);
    queue.add(run);
    if (!scheduled) scheduled = requestAnimationFrame(drain);
    return () => {
      queue.delete(run);
    };
  }, [defer, started, iconOnly]);
  const Icon =
    status === "failed"
      ? FileWarning
      : icons[b.kind as keyof typeof icons] || File;
  const shown =
    status === "ready" || (b.kind === "link" && !b.thumb && started);
  const [faded, hide] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => hide(true), 180);
    return () => clearTimeout(timer);
  }, [shown]);
  return (
    <>
      {(!faded || status === "failed") && (
        <div
          className={shown ? "placeholder fadingOut" : "placeholder"}
          title={status === "failed" ? "Не удалось открыть файл" : b.text}
        >
          <Icon />
        </div>
      )}
      {started && status !== "failed" && (
        <div className={"preview" + (shown ? " ready" : "")}>
          <Content
            {...props}
            ready={ready}
            failed={b.kind === "link" ? ready : failed}
          />
        </div>
      )}
    </>
  );
}
