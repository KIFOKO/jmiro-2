import { t } from "./i18n";
import { useFileKeys } from "./fileKeys";
import { desktop } from "./platform";
import {
  useCallback,
  lazy,
  Suspense,
  useRef,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import {
  Music,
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
type Props = {
  b: Block;
  patch: (change: Partial<Block>) => void;
  scale: number;
};
function useURL(src?: string, failed?: () => void) {
  const [url, set] = useState<string>();
  useEffect(() => {
    set(undefined);
    if (!(src?.startsWith("file:") || src?.startsWith("remote:"))) return;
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
  return src?.startsWith("file:") || src?.startsWith("remote:") ? url : src;
}

type Events = { ready: () => void; failed: () => void };
function Picture({
  b,
  src,
  ed,
  ready,
  failed,
}: { b: Block; ed: Editor; src?: string } & Events) {
  const url = useURL(src, failed);
  const [paused, pause] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  function toggle() {
    const c = canvas.current!,
      image = img.current;
    if (!image) return;
    if (!paused) {
      c.width = image.naturalWidth;
      c.height = image.naturalHeight;
      c.getContext("2d")!.drawImage(image, 0, 0);
    }
    pause(!paused);
  }
  useFileKeys(ed, b.kind === "gif" ? b.id : undefined, (e) => {
    if (b.kind !== "gif" || e.code !== "Space") return false;
    if (!e.repeat) toggle();
    return true;
  });
  return (
    <div className={"picture " + (b.style || "")}>
      {url && (
        <img
          decoding="async"
          onLoad={ready}
          onError={failed}
          ref={img}
          hidden={paused}
          draggable={false}
          src={url}
        />
      )}
      {b.style === "photo" && (
        <span style={{ fontSize: b.w * 0.9 * 0.16 }}>{b.text}</span>
      )}
      {b.kind === "gif" && src === b.src && (
        <>
          <canvas hidden={!paused} ref={canvas} />
          <button
            className="gifButton"
            data-interact
            title={paused ? t("Воспроизвести") : t("Пауза")}
            onClick={toggle}
          >
            {paused ? <Play /> : <Pause />}
          </button>
        </>
      )}
    </div>
  );
}
function Player({ b, ed, ready, failed }: { b: Block; ed: Editor } & Events) {
  const url = useURL(b.src, failed);
  const poster = useURL(b.thumb);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(
    () => () => {
      ed.playingAudio.delete(b.id);
    },
    [ed, b.id],
  );
  function play(media: HTMLMediaElement) {
    media
      .play()
      .catch(() =>
        ed.notify(t("Не удалось воспроизвести файл. Проверьте кодек.")),
      );
  }
  useFileKeys(ed, b.id, (e) => {
    const media = audio.current || video.current;
    if (!media) return false;
    switch (e.code) {
      case "Space":
        if (!e.repeat) media.paused ? play(media) : media.pause();
        break;
      case "ArrowLeft":
      case "ArrowRight":
        if (Number.isFinite(media.duration))
          media.currentTime = Math.min(
            media.duration,
            Math.max(0, media.currentTime + (e.code === "ArrowRight" ? 5 : -5)),
          );
        break;
      case "ArrowUp":
      case "ArrowDown":
        media.muted = false;
        media.volume = Math.min(
          1,
          Math.max(0, media.volume + (e.code === "ArrowUp" ? 0.1 : -0.1)),
        );
        break;
      case "KeyM":
        if (!e.repeat) media.muted = !media.muted;
        break;
      default:
        return false;
    }
    return true;
  });
  const [playing, set] = useState(false);
  if (b.kind === "audio")
    return (
      <div className="audio">
        <strong>
          <Music size={18} />
          <span>{b.text}</span>
        </strong>
        <audio
          ref={audio}
          src={url}
          data-interact
          controls
          preload="metadata"
          onPlay={() => ed.playingAudio.add(b.id)}
          onPause={() => {
            ed.playingAudio.delete(b.id);
            ed.redraw();
          }}
          onLoadedMetadata={ready}
          onError={failed}
        />
      </div>
    );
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
          title={t("Воспроизвести")}
          data-interact
          onClick={() => video.current && play(video.current)}
        >
          <Play fill="currentColor" />
        </button>
      )}
    </div>
  );
}
function LinkCard({ b, ed, ready, failed }: { b: Block; ed: Editor } & Events) {
  const open = () =>
    desktop
      ? desktop.open(b.url!)
      : window.JmiroAndroid
        ? window.JmiroAndroid.open(b.url!)
        : window.open(b.url, "_blank", "noopener");
  useFileKeys(ed, b.id, (e) => {
    if (e.code !== "Enter") return false;
    if (!e.repeat) open();
    return true;
  });
  return (
    <div className="link">
      {b.thumb && (
        <Picture ed={ed} ready={ready} failed={failed} b={b} src={b.thumb} />
      )}
      <strong>{b.text}</strong>
      <p>{b.description}</p>
      <button data-interact title={t("Открыть в браузере")} onClick={open}>
        {new URL(b.url!).hostname}
        <ExternalLink size={14} />
      </button>
    </div>
  );
}
function Content({
  b,
  patch,
  scale,
  small,
  ed,
  ready,
  failed,
}: Props & Events & { small: boolean; ed: Editor }) {
  if (b.kind === "link")
    return <LinkCard b={b} ed={ed} ready={ready} failed={failed} />;
  if (small)
    return (
      <Picture
        ed={ed}
        ready={ready}
        failed={failed}
        b={b}
        src={b.thumb || b.src}
      />
    );
  if (b.kind === "video" || b.kind === "audio")
    return <Player ed={ed} ready={ready} failed={failed} b={b} />;
  if (b.kind === "model")
    return (
      <Suspense fallback={<Box />}>
        <Model ed={ed} ready={ready} b={b} patch={patch} scale={scale} />
      </Suspense>
    );
  if (b.kind === "pdf" || b.kind === "slides")
    return <Document ready={ready} b={b} ed={ed} scale={scale} />;
  return <Picture ed={ed} ready={ready} failed={failed} b={b} src={b.src} />;
}

const icons = {
  image: Image,
  gif: Film,
  video: VideoIcon,
  audio: Music,
  pdf: FileText,
  slides: Presentation,
  model: Box,
  link: Link2,
};

// A frame budget alone can flood the bridge with outstanding file reads.
// Keep a slot until the first frame is ready, fails, or leaves the board.
const queue = new Map<() => void, Editor>();
const active = new Set<() => void>();
let scheduled = 0;
function schedule() {
  if (!scheduled && queue.size && active.size < 4)
    scheduled = requestAnimationFrame(drain);
}
function drain() {
  scheduled = 0;
  let budget = 2;
  for (const [start, ed] of queue) {
    // The pointer event can precede the canvas update in this same frame.
    if (ed.moving) break;
    queue.delete(start);
    active.add(start);
    start();
    if (--budget === 0 || active.size >= 4) break;
  }
  schedule();
}
type MediaProps = Props & { small: boolean; ed: Editor; defer: boolean };
export function Media(props: MediaProps) {
  return <Preview key={String(props.small)} {...props} />;
}
function Preview(props: MediaProps) {
  const { b, small, defer, ed } = props;
  const [started, start] = useState(false);
  const [status, set] = useState<"loading" | "ready" | "failed">("loading");
  const ready = useCallback(() => set("ready"), []);
  const failed = useCallback(() => set("failed"), []);
  const iconOnly = small && !b.thumb && b.kind !== "image" && b.kind !== "link";
  const run = useCallback(() => start(true), []);
  const immediate = b.kind === "link" && !b.thumb;
  useLayoutEffect(() => {
    if (defer || started || iconOnly || immediate) return;
    queue.set(run, ed);
    schedule();
    return () => {
      queue.delete(run);
    };
  }, [defer, started, iconOnly, immediate, run, ed]);
  useEffect(() => {
    if (status !== "loading") return;
    return () => {
      if (active.delete(run)) schedule();
    };
  }, [run, status]);
  const Icon =
    status === "failed"
      ? FileWarning
      : icons[b.kind as keyof typeof icons] || File;
  const shown = status === "ready" || immediate;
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
          title={status === "failed" ? t("Не удалось открыть файл") : b.text}
        >
          <Icon />
        </div>
      )}
      {(started || immediate) && status !== "failed" && (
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
