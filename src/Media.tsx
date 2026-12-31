import { desktop } from "./platform";
import { lazy, Suspense, useRef, useEffect, useState } from "react";
import { ExternalLink, Box, Pause, Play, File } from "lucide-react";
import { Document } from "./Document";
import type { Editor } from "./editor";
import { read } from "./storage";
import { type Block } from "./geometry";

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
export function Media({
  b,
  patch,
  small,
  ed,
}: Props & { small: boolean; ed: Editor }) {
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
    return <Document b={b} ed={ed} />;
  return <Picture b={b} src={b.src} />;
}
