import { createPortal } from "react-dom";
import { t } from "./i18n";
import { continueList, toggleList } from "./lists";
import { InkPath, inkSize, eraserCursor } from "./Ink";
import {
  memo,
  useSyncExternalStore,
  useLayoutEffect,
  useRef,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import { selectionBox } from "./selection";
import { mobile } from "./touch";
import {
  Check,
  RotateCw,
  Move,
  SmilePlus,
  Grid2X2,
  Trash2,
  X,
} from "lucide-react";
import { basicShapes, editable, Editor, linePath } from "./editor";
import {
  fonts,
  taskColors,
  groupIds,
  distance,
  groupFill,
  gridStep,
  clamp,
  extent,
  intersects,
  connector,
  pins,
  edgeAt,
  resizeCursor,
  type Block,
  type Box,
} from "./geometry";
import { candidates, measures } from "./guides";
import { Media } from "./Media";

function pos(b: Box): CSSProperties {
  return {
    left: b.x,
    top: b.y,
    width: b.w,
    height: b.h,
    transform: b.angle ? "rotate(" + b.angle + "deg)" : undefined,
  };
}
// Unchanged cards can leave and re-enter the viewport several times during
// a pan. Reuse their fitted type size instead of forcing layout at each step.
const fittedSizes = new WeakMap<Block, number>();
function Lettering({ b, ed }: { b: Block; ed: Editor }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const editing = ed.editing === b.id;
  const sticky = b.kind === "sticky" || b.kind === "task";
  const shape = basicShapes.includes(b.kind);
  const auto = b.kind !== "group" && !b.size;
  const compact =
    auto &&
    !editing &&
    ed.focus?.id !== b.id &&
    (ed.moving || Math.max(b.w, b.h) * ed.cam.z < 70);
  const approx = compact
    ? (fittedSizes.get(b) ??
      Math.max(
        1,
        Math.min(
          b.h * 0.42,
          (b.w * 1.35) /
            Math.max(
              3,
              ...(b.text || "")
                .split(/\s+/)
                .slice(0, 100)
                .map((w) => w.length),
            ),
          Math.sqrt((b.w * b.h) / Math.max(1, b.text?.length || 0)) * 0.92,
        ),
      ))
    : undefined;
  const [value, setValue] = useState(b.text || "");
  const text = editing ? value : b.text || "";
  const measure = useRef<HTMLDivElement>(null);
  // Inscribe the text area in each shape. The triangle's widest part is below its centre.
  const inset =
    b.kind === "ellipse"
      ? 0.16
      : b.kind === "diamond" || b.kind === "triangle"
        ? 0.26
        : 0;
  const padding =
    sticky || b.kind === "rect" ? Math.min(18, b.w * 0.08, b.h * 0.08) : 0;
  const author =
    sticky && (b.kind === "task" || b.showAuthor)
      ? b.author || t("Автор неизвестен")
      : "";
  const authorSize = author ? Math.min(b.h * 0.075, b.w * 0.085) : 0;
  const padX = padding + b.w * inset;
  const padTop = b.h * (b.kind === "triangle" ? 0.53 : inset) + padding;
  const padBottom =
    b.h * (b.kind === "triangle" ? 0.06 : inset) + padding + authorSize * 1.35;
  const available = b.h - padTop - padBottom;
  useLayoutEffect(() => {
    const el = measure.current;
    if (!auto || !el) return;
    let active = true;
    const fit = () => {
      if (!active) return;
      const parent = el.parentElement!;
      const cached = !editing && fittedSizes.get(b);
      if (cached) {
        parent.style.fontSize = el.style.fontSize = cached + "px";
        return;
      }
      el.textContent = text
        ? text + (text.endsWith("\n") ? "\u200b" : "")
        : t("Введите текст…");
      // Measure actual line breaks with the same font and width as the card.
      let low = 1,
        high = Math.min(512, Math.floor(available / 1.12));
      el.style.overflowWrap = "normal";
      const search = () => {
        while (low < high) {
          const size = Math.ceil((low + high) / 2);
          el.style.fontSize = size + "px";
          if (el.scrollHeight <= available && el.scrollWidth <= el.clientWidth)
            low = size;
          else high = size - 1;
        }
      };
      search();
      if (low < 14) {
        el.style.overflowWrap = "anywhere";
        high = 14;
        search();
      }
      if (!editing && document.fonts.status === "loaded")
        fittedSizes.set(b, low);
      parent.style.fontSize = low + "px";
      el.style.fontSize = low + "px";
      if (ref.current) ref.current.style.height = el.scrollHeight + "px";
      el.textContent = "";
    };
    fit();
    if (document.fonts.status !== "loaded") document.fonts.ready.then(fit);
    return () => {
      active = false;
    };
  }, [
    auto,
    compact,
    b.w,
    b.h,
    b.font,
    b.bold,
    b.hand,
    b.italic,
    text,
    editing,
    padX,
    available,
  ]);
  useLayoutEffect(() => {
    if (editing) {
      setValue(b.text || "");
      ref.current?.focus();
      ref.current?.select();
    }
  }, [editing]);
  const style: CSSProperties = {
    fontSize: b.kind === "group" ? undefined : (approx ?? b.size),
    color:
      b.kind === "text"
        ? b.color
        : b.textColor ||
          (sticky && ["#262529", "#757475"].includes(b.color || "")
            ? "#fff"
            : undefined),
    fontStyle: b.italic ? "italic" : undefined,
    textDecoration: [b.underline && "underline", b.strike && "line-through"]
      .filter(Boolean)
      .join(" "),
    textAlign: b.align || (sticky || shape ? "center" : undefined),
    justifyContent: b.vertical || (sticky || shape ? "center" : undefined),
    padding:
      sticky || shape ? `${padTop}px ${padX}px ${padBottom}px` : undefined,
    WebkitTextStroke: b.outline ? "0.075em " + b.outline : undefined,
    paintOrder: "stroke fill",
    fontWeight: b.bold ? 700 : b.hand ? 600 : 500,
    fontFamily: b.font ? fonts[b.font] : b.hand ? fonts.Caveat : undefined,
  };
  // Keep the input outside the transformed world so zoom, rotation and the
  // Android keyboard cannot push it behind the bottom controls.
  const floating = editing && mobile() && (sticky || b.kind === "text");
  const input = editing && (
    <textarea
      ref={ref}
      onInput={(e) => {
        const target = e.currentTarget;
        if (auto || floating) setValue(target.value);
        if (
          !auto &&
          !floating &&
          !shape &&
          b.kind !== "group" &&
          target.scrollHeight > target.clientHeight
        ) {
          const newHeight = b.h + target.scrollHeight - target.clientHeight + 3;
          ed.patch(
            b.id,
            {
              h: ed.board.snapSize
                ? Math.ceil(newHeight / gridStep) * gridStep
                : newHeight,
            },
            false,
          );
        }
        ed.saveTyping(b.id, target.value);
      }}
      defaultValue={b.text}
      placeholder={t("Введите текст…")}
      onKeyDown={(e) => {
        if (b.kind === "text" && !e.nativeEvent.isComposing) {
          if (
            (e.ctrlKey || e.metaKey) &&
            e.shiftKey &&
            ["Digit7", "Digit8"].includes(e.code)
          ) {
            e.preventDefault();
            toggleList(
              e.currentTarget,
              e.code === "Digit7" ? "number" : "bullet",
            );
            return;
          }
          if (
            e.key === "Enter" &&
            !e.ctrlKey &&
            !e.shiftKey &&
            !e.metaKey &&
            continueList(e.currentTarget)
          ) {
            e.preventDefault();
            return;
          }
        }
        if (
          (e.key === "Enter" && (e.ctrlKey || b.kind === "group")) ||
          e.key === "Escape"
        ) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const text = e.currentTarget.value.trimEnd();
        ed.cancelTyping();
        const h = b.h;
        ed.editing = "";
        if (!text && b.kind === "text") {
          ed.selection = [];
          ed.commit(
            ed.blocks.filter(
              (i) =>
                i.id !== b.id &&
                ![i.from?.id, i.to?.id, i.anchor?.id].includes(b.id),
            ),
            !!b.text,
          );
        } else if (text !== b.text)
          ed.patch(
            b.id,
            { text, h: b.kind === "group" ? b.h : h },
            b.text !== undefined,
          );
        else {
          ed.room?.changed();
          ed.redraw();
        }
      }}
    />
  );
  const field = floating
    ? createPortal(
        <div
          className="panel mobileInput"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {input}
          <button
            title={t("Завершить ввод")}
            className="primary"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => ref.current?.blur()}
          >
            <Check />
          </button>
        </div>,
        document.querySelector("main")!,
      )
    : input;
  const border = Math.min(
    Math.min(b.w, b.h) * 0.065,
    Math.max(5, 3 / ed.cam.z),
  );
  const parts = b.text?.split("\n") || [];
  return (
    <div
      className={"letter " + b.kind + (b.kind === "task" ? " sticky" : "")}
      style={{
        ...style,
        backgroundColor:
          b.kind === "task"
            ? taskColors[b.status ?? "todo"]
            : sticky
              ? b.color
              : b.background,
        ...(b.kind === "task"
          ? {
              outline:
                border +
                "px solid " +
                (b.description?.trim()
                  ? "var(--accent)"
                  : "color-mix(in srgb, " +
                    taskColors[b.status ?? "todo"] +
                    " 62%, #252525)"),
              outlineOffset: -border,
            }
          : {}),
        backgroundClip: shape ? "content-box" : undefined,
      }}
    >
      {auto && !compact && (
        <div
          aria-hidden
          className="measure"
          ref={measure}
          style={{ left: padX + 1, right: padX + 1 }}
        />
      )}
      {author && (
        <span
          className="cardAuthor"
          style={{
            left: padX,
            right: padX,
            bottom: Math.max(padding * 0.54, b.kind === "task" ? border : 0),
            fontSize: authorSize,
          }}
        >
          {author}
        </span>
      )}
      {floating && <div>{value}</div>}
      {editing ? (
        field
      ) : (
        <div>
          {b.kind === "sticky" &&
          b.hand &&
          parts.length > 1 &&
          parts[1].startsWith("•") ? (
            <>
              <b>{parts[0]}</b>
              {parts.slice(1).join("\n")}
            </>
          ) : (
            b.text
          )}
        </div>
      )}
    </div>
  );
}
function Shape({ b }: { b: Block }) {
  const { w, h, color, stroke } = b;
  return (
    <svg
      className="shape"
      width={w}
      height={h}
      viewBox={b.viewBox || "0 0 " + w + " " + h}
      preserveAspectRatio="none"
      fill="none"
      stroke={color}
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {b.kind === "draw" ? (
        <InkPath
          ink={b}
          size={inkSize(b)}
          width={stroke || 1}
          dashed={b.style === "route"}
        />
      ) : b.kind === "ellipse" ? (
        <ellipse rx={w / 2} ry={h / 2} cx={w / 2} cy={h / 2} />
      ) : b.kind === "rect" ? (
        <rect width={w} height={h} rx={8} />
      ) : (
        <polygon
          points={
            b.kind === "triangle"
              ? `0,${h} ${w / 2},0 ${w},${h}`
              : `0,${h / 2} ${w / 2},0 ${w},${h / 2} ${w / 2},${h}`
          }
        />
      )}
    </svg>
  );
}
function Connector({
  b,
  map,
  selected,
  ed,
  ghost = false,
}: {
  b: Block;
  map: Map<string, Block>;
  selected: boolean;
  ed: Editor;
  ghost?: boolean;
}) {
  const { d, angle, a, z, handles, label } = connector(b, map);
  const width = b.stroke || 3,
    len = 10 + width * 1.35;
  const tip = b.kind === "arrow" ? b.tip || "round" : "none";
  const color = b.color || "var(--ink)";
  const editing = ed.editing === b.id;
  const edit = () => {
    if (ed.tool === "cursor") ed.edit(b.id);
  };
  const locked = ed.blockLocked(b.id);
  return (
    <>
      <svg
        className={
          "overlay" +
          (selected ? " selectedConnector" : "") +
          (locked ? " remoteLocked" : "")
        }
        data-id={b.id}
        strokeLinecap="round"
        fill="none"
        strokeLinejoin="round"
        onDoubleClick={edit}
      >
        {!ghost && (
          <path
            d={d}
            style={{ pointerEvents: "stroke" }}
            stroke={selected ? "var(--ring)" : "transparent"}
            opacity={0.22}
            strokeWidth={width + 12 / ed.cam.z}
          />
        )}
        <path
          d={d}
          stroke={color}
          strokeWidth={width}
          strokeDasharray={
            b.dash === "dashed"
              ? width * 3 + " " + width * 2
              : b.dash === "dotted"
                ? ".1 " + width * 2.2
                : undefined
          }
        />
        <g
          transform={`translate(${z.x} ${z.y}) rotate(${angle})`}
          stroke={color}
          strokeWidth={width}
          fill={tip === "open" ? "none" : color}
        >
          {tip === "dot" ? (
            <circle r={len * 0.36} />
          ) : (
            tip !== "none" && (
              <path
                d={
                  `M${-len} ${-len * 0.5} L0 0 L${-len} ${len * 0.5} ` +
                  (tip === "round"
                    ? `Q${-len * 0.48} 0 ${-len} ${-len * 0.5}Z`
                    : tip === "triangle"
                      ? "Z"
                      : "")
                }
              />
            )
          )}
        </g>
        {selected &&
          !editing &&
          [a, z, ...handles].map((p, i) => (
            <circle
              key={i}
              className="knot"
              data-handle={i === 0 ? "from" : i === 1 ? "to" : i - 2}
              cx={p.x}
              cy={p.y}
              r={(i < 2 ? 5 : 4) / ed.cam.z}
              strokeWidth={1.7 / ed.cam.z}
            />
          ))}
      </svg>
      {(b.text || editing) && (
        <div
          data-id={b.id}
          className={"arrowLabel" + (locked ? " remoteLocked" : "")}
          style={{
            left: label.x,
            top: label.y,
            color,
            marginTop: selected && handles.length ? -24 : 0,
          }}
          onDoubleClick={edit}
        >
          {editing ? (
            <textarea
              autoFocus
              defaultValue={b.text}
              placeholder={t("Текст стрелки")}
              onFocus={(e) => e.target.select()}
              onInput={(e) => ed.saveTyping(b.id, e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              onBlur={(e) => {
                ed.cancelTyping();
                ed.editing = "";
                const text = e.target.value.trim();
                if (text !== b.text) ed.patch(b.id, { text });
                else ed.redraw();
              }}
            />
          ) : (
            b.text
          )}
        </div>
      )}
    </>
  );
}
function rotationCursor(b: Block, corner: number) {
  const angle = Math.round((b.angle || 0) + corner * 45);
  const path = "M7 25Q7 7 25 7M3 21l4 4 4-4M21 3l4 4-4 4";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" fill="none" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(${angle} 16 16)"><path d="${path}" stroke="#111" stroke-width="4"/><path d="${path}" stroke="white" stroke-width="2"/></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 16 16, grab`;
}
const anchors = [
  [0, 0],
  [50, 0],
  [100, 0],
  [100, 50],
  [100, 100],
  [50, 100],
  [0, 100],
  [0, 50],
];
// During a pan the parent moves every frame. Recompute the mounted set
// only when we cross a cell boundary. Half a cell fits inside the 90px margin.
const cell = 160;
function renderArea(x: number, y: number, z: number, margin = 90): Box {
  return {
    x: (x - margin) / z,
    y: (y - margin) / z,
    w: (innerWidth + 2 * margin) / z,
    h: (innerHeight + 2 * margin) / z,
  };
}
const Objects = memo(function Objects({
  ed,
  x,
  y,
  moving,
  blocks,
  map,
}: {
  ed: Editor;
  x: number;
  y: number;
  moving: boolean;
  revision: number;
  zoom: number;
  blocks: Block[];
  map: Map<string, Block>;
}) {
  const { gesture: g, selection, draft } = ed;
  const selectedIds = new Set(selection);
  const z = ed.cam.z;
  const view = renderArea(x, y, z);
  // Keep mounted media just beyond the viewport. Only visible newcomers can
  // start their first read, and only after camera motion has settled.
  const previous = useRef(new Map<string, { small: boolean; scale: number }>());
  const mounted = new Map<string, { small: boolean; scale: number }>();
  useLayoutEffect(() => {
    previous.current = mounted;
  });
  const retain = renderArea(x, y, z, 400);
  const viewport = ed.viewport;
  const parentId = (ed.newComment || map.get(ed.comment))?.anchor?.id;
  const attached = parentId && map.get(parentId);
  const presentingId =
    ed.fullDocument?.closest<HTMLElement>("[data-id]")?.dataset.id;
  const shown = (draft ? [...blocks, draft] : blocks).filter(
    (b) =>
      !b.anchor &&
      (b.id === presentingId ||
        ed.editing === b.id ||
        ed.playingAudio.has(b.id) ||
        intersects(previous.current.has(b.id) ? retain : view, extent(b, map))),
  );
  return (
    <>
      {shown.map((b) => {
        const locked = ed.blockLocked(b.id);
        const selected = !locked && selectedIds.has(b.id);
        if (b.from)
          return (
            <Connector
              ed={ed}
              key={b.id}
              b={b}
              map={map}
              selected={
                selected && selection.length === 1 && g?.mode !== "select"
              }
            />
          );
        let small = false,
          defer = false,
          scale = 1;
        if (b.src || b.kind === "link") {
          const old = previous.current.get(b.id);
          const wait = moving || !intersects(viewport, extent(b, map));
          const pixels = z * devicePixelRatio;
          const projectedSize = Math.max(b.w, b.h) * pixels;
          const threshold = !old ? 1 : old.small ? 1.12 : 0.88;
          small =
            presentingId !== b.id &&
            (wait && old !== undefined
              ? old.small
              : projectedSize < (b.kind === "image" ? 315 : 132) * threshold ||
                pixels < 0.24 * threshold);
          if (
            (!b.thumb &&
              b.kind === "image" &&
              (!b.src?.startsWith("remote:") || projectedSize >= 48)) ||
            b.kind === "link" ||
            ed.playingAudio.has(b.id) ||
            ed.focus === b
          )
            small = false;
          defer = wait || (!selected && projectedSize < 14 && !!b.thumb);
          // Keep the current canvas during motion. Repaint at the new
          // resolution once the camera settles and the block is visible.
          if (b.kind === "pdf" || b.kind === "slides" || b.kind === "model")
            scale = wait && old ? old.scale : pixels;
          if (!wait || old) mounted.set(b.id, { small, scale });
        }
        return (
          <BlockView
            key={b.id}
            b={b}
            ed={ed}
            language={ed.data.language}
            selected={selected}
            locked={locked}
            pick={ed.tool === "cursor"}
            compact={moving || Math.max(b.w, b.h) * z < 70}
            taskZoom={b.kind === "task" ? z : undefined}
            defer={defer}
            small={small}
            scale={scale}
            editing={ed.editing === b.id}
            presentation={presentingId === b.id ? ed.version : 0}
          />
        );
      })}
      {!moving &&
        !ed.editing &&
        !g &&
        shown.map(
          (b) =>
            (b.reactions || ed.focus?.id === b.id) && (
              <BlockReactions
                key={"react" + b.id}
                b={b}
                ed={ed}
                selected={ed.focus?.id === b.id}
              />
            ),
        )}
      {attached && <div className="outline attached" style={pos(attached)} />}
      {shown
        .filter(
          (b) =>
            !b.from &&
            !ed.blockLocked(b.id) &&
            g?.mode !== "select" &&
            selection.length <= 1 &&
            (selectedIds.has(b.id) || ed.hover === b.id),
        )
        .map((b) => (
          <div key={b.id} className="outline" data-id={b.id} style={pos(b)}>
            {!ed.editing && !ed.locked && (
              <Handles ed={ed} b={b} focus={ed.focus === b} active={!g} />
            )}
          </div>
        ))}
    </>
  );
});

// Neighbouring levels differ by four. At a level boundary each
// surviving layer keeps both its exact world position and its opacity.
const Grid = memo(function Grid({
  x,
  y,
  z,
  dots,
  contrast,
  width,
  height,
}: {
  x: number;
  y: number;
  z: number;
  dots: boolean;
  contrast: number;
  width: number;
  height: number;
}) {
  const level = Math.log(z) / Math.log(4);
  const phase = level - Math.floor(level);
  const pitch = gridStep * Math.pow(4, phase);
  const fade = (t: number) => t * t * (3 - 2 * t);
  const t = fade(Math.max(0, (phase - 0.34) / 0.66));
  const weights = [t, 1, 1 - t];
  return (
    <svg className="gridBackground" width="100%" height="100%" aria-hidden>
      {weights.map((weight, i) => {
        if (!weight) return null;
        const step = pitch * 4 ** (i - 1);
        const left = (x % step) - step + 0.5,
          top = (y % step) - step + 0.5;
        let d = "";
        for (let xx = left; xx <= width + 1; xx += step)
          d += "M" + xx + " " + top + "V" + height;
        if (!dots)
          for (let yy = top; yy <= height + 1; yy += step)
            d += "M0 " + yy + "H" + width;
        return (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="var(--ink)"
            strokeWidth={dots ? 1.8 : 1}
            strokeLinecap={dots ? "round" : "butt"}
            strokeDasharray={dots ? "0 " + step : undefined}
            opacity={(dots ? 0.12 : 0.048) * contrast * weight}
          />
        );
      })}
    </svg>
  );
});

function MultiSelection({ ed }: { ed: Editor }) {
  const box = selectionBox(ed.selection, ed.map);
  if (!box) return null;
  return (
    <div className="outline multiple" style={pos(box)} data-multiple>
      {!ed.marquee && (
        <>
          {[0, 2, 4, 6].map((i) => (
            <i
              key={i}
              data-resize={i}
              title={t("Изменить размер")}
              style={{
                left: anchors[i][0] + "%",
                top: anchors[i][1] + "%",
                cursor: resizeCursor(box, i),
              }}
            />
          ))}
          {!ed.gesture && (
            <button
              className="arrange"
              title={t("Упорядочить блоки")}
              aria-label={t("Упорядочить блоки")}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => ed.arrangeSelection()}
            >
              <Grid2X2 />
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function Canvas({ ed }: { ed: Editor }) {
  useSyncExternalStore(ed.subscribe, () => ed.version);
  const { cam, gesture: g, marquee, room } = ed;
  const local = g?.erased ?? ed.blocks;
  const blocks = useMemo(
    () => room?.display(local) ?? local,
    [room, local, ed.uiVersion],
  );
  const map = useMemo(
    () =>
      blocks === ed.blocks ? ed.map : new Map(blocks.map((b) => [b.id, b])),
    [blocks],
  );
  const z = cam.z;
  // WebKit can flatten the whole scene into a bitmap when any child (e.g.
  // video) has its own layer. Lay out at integer magnification so even then
  // the fractional transform only ever shrinks pixels. Fullscreen is 1:1.
  const layoutZoom = ed.fullDocument ? 1 : Math.ceil(z);
  const origin = ed.world(0, 0);
  const moving = ed.moving;
  const bucket = (v: number) =>
    moving ? Math.round((v * z) / cell) * cell : v * z;
  const comments = useMemo(() => blocks.filter((b) => b.anchor), [blocks]);
  const groups = useMemo(
    () => blocks.filter((b) => b.kind === "group"),
    [blocks],
  );
  const view = renderArea(origin.x * z, origin.y * z, z);
  const drawing = g && (g.mode === "laser" || g.mode === "draw");
  const cursor =
    ed.space || g?.mode === "pan"
      ? g
        ? "grabbing"
        : "grab"
      : g?.mode === "rotate"
        ? rotationCursor(ed.focus || g.target!, g.corner!)
        : ed.tool === "cursor"
          ? "default"
          : ed.tool === "eraser"
            ? eraserCursor(ed.eraserWidth)
            : ed.tool === "text"
              ? "text"
              : "crosshair";
  return (
    <div
      className={
        "stage " +
        (ed.board.grid || "lines") +
        (g?.mode === "rotate"
          ? " rotating"
          : ed.tool === "eraser" && !ed.fullDocument
            ? " erasing"
            : ed.tool === "comment"
              ? " commenting"
              : "")
      }
      style={{ cursor }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => ed.down(e.nativeEvent)}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (ed.dialog || ed.fullDocument || ed.menu === "boards") return;
        if (document.activeElement instanceof HTMLElement)
          document.activeElement.blur();
        const p = ed.world(e.clientX, e.clientY);
        if (e.dataTransfer.files.length)
          ed.addFiles([...e.dataTransfer.files], p);
        else {
          const uri = e.dataTransfer
            .getData("text/uri-list")
            .trim()
            .split(/\r?\n/)
            .find((u) => /^https?:\/\//i.test(u));
          if (uri) ed.addLink(uri, p);
        }
      }}
    >
      {ed.board.grid !== "none" && (
        <Grid
          x={-origin.x * z}
          y={-origin.y * z}
          z={z}
          width={innerWidth}
          height={innerHeight}
          dots={ed.board.grid === "dots"}
          contrast={(ed.data.gridContrast ?? 100) / 100}
        />
      )}
      <div
        className="world"
        style={{
          transform: `translate(${-origin.x * z}px,${-origin.y * z}px)`,
        }}
      >
        <div
          className={z < 0.6 ? "worldScale distant" : "worldScale"}
          style={
            {
              zoom: layoutZoom,
              transform: `scale(${z / layoutZoom})`,
              "--unit": 1 / z + "px",
              "--inverse": 1 / z,
            } as CSSProperties
          }
        >
          <Objects
            ed={ed}
            x={bucket(origin.x)}
            y={bucket(origin.y)}
            moving={moving}
            revision={ed.uiVersion}
            zoom={z}
            blocks={blocks}
            map={map}
          />
          {ed.selection.length > 1 && !ed.editing && <MultiSelection ed={ed} />}
          {!!marquee && <div className="marquee" style={pos(marquee)} />}
          <svg
            className="overlay"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          >
            {g?.guides
              ?.filter((line) => !line[2])
              .map(([a, b], i) => (
                <line
                  key={i}
                  className="guide"
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="var(--ring)"
                  strokeWidth={1.4 / z}
                  strokeDasharray={6 / z + " " + 5 / z}
                />
              ))}
            {drawing && (
              <path
                d={linePath(g.points)}
                stroke={g.mode === "laser" ? "#ff4669" : ed.color}
                className={g.mode === "laser" ? "laser" : ""}
                strokeWidth={g.mode === "laser" ? 4 / z : ed.width}
              />
            )}
            {ed.trails.map((t) => (
              <path
                key={t.id}
                className="laser fading"
                d={t.path}
                stroke="#ff4669"
                strokeWidth={t.stroke}
              />
            ))}
            {room?.peers.map((peer) => (
              <g key={peer.id}>
                {peer.preview?.pencil && (
                  <path
                    className="remotePencil"
                    d={peer.preview.pencil.path}
                    stroke={peer.preview.pencil.color}
                    strokeWidth={peer.preview.pencil.stroke}
                  />
                )}
                {peer.laser?.map((stroke) => (
                  <path
                    key={stroke.id}
                    className={
                      "laser remoteLaser" + (stroke.fading ? " fading" : "")
                    }
                    d={stroke.path}
                    stroke="#ff4669"
                    strokeWidth={stroke.stroke}
                  />
                ))}
              </g>
            ))}
          </svg>
        </div>
      </div>
      <Measurements ed={ed} />
      {groups.map((b) => {
        if (ed.editing !== b.id && !intersects(view, extent(b, map)))
          return null;
        const { x, y } = ed.screen(b.angle ? pins(b)[0] : b);
        const width = b.w * z;
        const size = Math.min(
          clamp(20 * z, 13, 30),
          width / Math.min(7, Math.max(1, (b.text?.length || 1) * 0.55)),
        );
        return (
          <div
            key={b.id}
            className={
              "groupTitle" + (ed.blockLocked(b.id) ? " remoteLocked" : "")
            }
            data-id={b.id}
            style={{
              left: x,
              top: y,
              fontSize: size,
              maxWidth: width,
              transform: `rotate(${b.angle || 0}deg) translateY(calc(-100% - ${Math.min(7, 6 * z)}px))`,
            }}
            onDoubleClick={() => {
              if (ed.tool === "cursor") ed.edit(b.id);
            }}
          >
            <Lettering b={b} ed={ed} />
          </div>
        );
      })}
      {ed.newComment && (
        <Comment key={ed.newComment.id} ed={ed} b={ed.newComment} />
      )}
      {comments
        .filter((b) => ed.comment === b.id || intersects(view, b))
        .map((b) => (
          <Comment key={b.id} b={b} ed={ed} />
        ))}
    </div>
  );
}

function Comment({ b, ed }: { b: Block; ed: Editor }) {
  const { x, y } = ed.screen(b);
  const open = ed.comment === b.id;
  const locked = ed.blockLocked(b.id);
  const attached = b.anchor?.id && ed.map.get(b.anchor.id);
  const field = useRef<HTMLTextAreaElement>(null);
  const close = () => ed.finishComment(b, field.current?.value || "");
  return (
    <>
      <button
        className={
          "avatar" + (open ? " chosen" : "") + (locked ? " remoteLocked" : "")
        }
        title={t("Комментарий")}
        style={{ left: x, top: y }}
        data-id={b.id}
        data-kind="comment"
        data-interact
        onPointerDown={(e) => {
          if (open) e.preventDefault();
        }}
        onClick={() => {
          if (open) return close();
          ed.choose("cursor");
          ed.comment = b.id;
          ed.redraw();
        }}
      >
        <span className="logo" />
      </button>
      {open && (
        <div
          className="panel comment"
          data-interact
          data-wheel
          style={{
            left: clamp(
              x + 322 > innerWidth ? x - 320 : x + 26,
              82,
              innerWidth - 302,
            ),
            top: clamp(y - 20, 82, innerHeight - 226),
          }}
        >
          <div onPointerDown={(e) => e.preventDefault()}>
            <strong>{b.author || t("Комментарий")}</strong>
            <button
              disabled={ed.locked || locked}
              title={t("Удалить комментарий")}
              onClick={() => {
                if (ed.newComment) {
                  ed.cancelTyping();
                  ed.reset();
                  ed.persist();
                  return;
                }
                ed.selection = [b.id];
                ed.remove();
              }}
            >
              <Trash2 />
            </button>
            <button title={t("Закрыть")} onClick={close}>
              <X />
            </button>
          </div>
          {attached && (
            <small className="attachment">
              {t("Прикреплено к блоку")}
              {attached.text?.trim() ? " «" + attached.text + "»" : ""}
            </small>
          )}
          <textarea
            autoFocus
            ref={field}
            defaultValue={b.text}
            readOnly={ed.locked || locked}
            placeholder={t("Напишите комментарий…")}
            onInput={(e) => ed.saveTyping(b.id, e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" || (e.ctrlKey && e.key === "Enter")) {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            onBlur={close}
          />
        </div>
      )}
    </>
  );
}

// Keep the content of unchanged blocks mounted while the camera moves.
// Editing and presentation tools live on the mutable editor, so expose them
// as separate props to invalidate the relevant view.
const BlockView = memo(function BlockView({
  b,
  ed,
  selected,
  pick,
  small,
  scale,
  defer,
  locked,
}: {
  b: Block;
  ed: Editor;
  selected: boolean;
  language?: string;
  pick: boolean;
  small: boolean;
  compact: boolean;
  taskZoom?: number;
  scale: number;
  defer: boolean;
  locked: boolean;
  editing: boolean;
  presentation: number;
}) {
  return (
    <div
      data-id={b.id}
      data-kind={b.kind}
      className={
        "object " +
        (pick ? "pick " : "") +
        (b.kind === "group" ? "frame" : "") +
        (selected ? " selected" : "") +
        (locked ? " remoteLocked" : "")
      }
      style={{
        ...pos(b),
        ...(b.kind === "group"
          ? ({
              cursor:
                pick && !selected && ed.insideGroup(b)
                  ? "crosshair"
                  : undefined,
              borderColor: b.color,
              borderWidth: b.stroke ?? 2,
              borderStyle: b.stroke === 0 ? "none" : b.dash || "dashed",
              borderRadius: b.radius ?? 12,
              backgroundColor: groupFill(b),
            } as CSSProperties)
          : {}),
      }}
      onPointerMove={
        pick && !selected && !locked
          ? (e) => {
              if (ed.moving) return;
              const edge = edgeAt(b, ed.world(e.clientX, e.clientY), ed.cam.z);
              e.currentTarget.style.cursor =
                edge == null
                  ? b.kind === "group" && ed.insideGroup(b)
                    ? "crosshair"
                    : ""
                  : resizeCursor(b, edge);
            }
          : undefined
      }
      onPointerLeave={(e) => {
        e.currentTarget.style.cursor = "";
      }}
      onPointerDown={(e) => {
        e.currentTarget.style.cursor = "";
      }}
      onDoubleClick={() => {
        if (editable.includes(b.kind) && ed.tool === "cursor") ed.edit(b.id);
      }}
    >
      {basicShapes.includes(b.kind) ? (
        <>
          <Shape b={b} />
          {(b.text || ed.editing === b.id) && <Lettering b={b} ed={ed} />}
        </>
      ) : b.kind === "group" ? null : editable.includes(b.kind) ? (
        <Lettering b={b} ed={ed} />
      ) : b.kind === "emoji" ? (
        <span className="emoji" style={{ fontSize: Math.min(b.w, b.h) * 0.9 }}>
          {b.text}
        </span>
      ) : b.kind === "draw" ? (
        <Shape b={b} />
      ) : (
        <Media
          b={b}
          ed={ed}
          defer={defer}
          small={small}
          scale={scale}
          patch={(change) => ed.patch(b.id, change, !change.thumb)}
        />
      )}
    </div>
  );
});

// The outline turns with the card. Keep action buttons aligned with the
// screen so rotation never puts the turn handle under the reaction picker.
function TouchHandles({ b, ed }: { b: Block; ed: Editor }) {
  const box = extent(b, ed.map);
  return (
    <div
      style={{
        position: "absolute",
        left: (b.w - box.w) / 2,
        top: (b.h - box.h) / 2,
        width: box.w,
        height: box.h,
        transform: "rotate(" + -(b.angle || 0) + "deg)",
      }}
    >
      <button
        data-rotate="4"
        className="touchHandle turn"
        title={t("Повернуть")}
      >
        <RotateCw />
      </button>
      <button
        data-move
        className="touchHandle move"
        title={t("Переместить блок")}
      >
        <Move />
      </button>
    </div>
  );
}
function Handles({
  b,
  ed,
  focus,
  active,
}: {
  b: Block;
  ed: Editor;
  focus: boolean;
  active: boolean;
}) {
  const [preview, setPreview] = useState<number>();
  const pair =
    active && preview != null
      ? ed.quickPair(b, { ...pins(b)[preview], id: b.id })
      : undefined;
  return (
    <>
      {pair && (
        <div
          className="ghost"
          style={{
            transform: `rotate(${-(b.angle || 0)}deg)`,
            transformOrigin: `${b.x + b.w / 2}px ${b.y + b.h / 2}px`,
            left: -b.x,
            top: -b.y,
          }}
        >
          <Connector
            b={pair.arrow}
            ed={ed}
            map={ed.map}
            selected={false}
            ghost
          />
          <div
            style={{
              ...pos(pair.next),
              position: "absolute",
              background: b.kind === "sticky" ? b.color : "var(--raised)",
              borderRadius: b.kind === "ellipse" ? "50%" : 5,
            }}
          />
        </div>
      )}
      {mobile() && focus && <TouchHandles b={b} ed={ed} />}
      {anchors.map(([x, y], i) => {
        const left = x + "%",
          top = y + "%";
        const cursor = resizeCursor(b, i);
        const offset = (v: number) =>
          `calc(${v}% + ${(v - 50) * 0.54} * var(--unit))`;
        if (i % 2 === 0)
          return (
            focus && (
              <div key={i}>
                {!mobile() && (
                  <span
                    data-rotate={i}
                    style={{ left, top, cursor: rotationCursor(b, i) }}
                    title={t("Повернуть")}
                  />
                )}
                <i
                  data-resize={i}
                  style={{ left, top, cursor }}
                  title={t("Изменить размер")}
                />
              </div>
            )
          );
        return (
          <div key={i}>
            {focus && !mobile() && (
              <span
                className={x === 50 ? "edge horizontal" : "edge vertical"}
                data-resize={i}
                style={{ left, top, cursor }}
              />
            )}
            <i
              style={{ left: offset(x), top: offset(y) }}
              data-pin={i}
              title={t("Соединить стрелкой")}
              onPointerEnter={() => setPreview(i)}
              onPointerLeave={() => setPreview(undefined)}
              onPointerDown={() => setPreview(undefined)}
            />
          </div>
        );
      })}
    </>
  );
}

function BlockReactions({
  b,
  ed,
  selected,
}: {
  b: Block;
  ed: Editor;
  selected: boolean;
}) {
  const box = extent(b, ed.map);
  const me = ed.room?.api.login?.device || "local";
  const active = selected && !ed.locked && !ed.blockLocked(b.id);
  const row = useRef<HTMLDivElement>(null);
  const width = Math.min(b.w, box.w) * ed.cam.z;
  useLayoutEffect(() => {
    const el = row.current!;
    const fit = () => {
      el.style.setProperty(
        "--fit",
        String(Math.min(1, width / (el.offsetWidth + 6))),
      );
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [width, b, active]);
  const values = b.reactions ?? {};
  function toggle(value: string) {
    const users = values[value] ?? [];
    const next = {
      ...values,
      [value]: users.includes(me)
        ? users.filter((v) => v !== me)
        : [...users, me],
    };
    if (!next[value].length) delete next[value];
    ed.menu = "";
    ed.patch(b.id, { reactions: Object.keys(next).length ? next : undefined });
  }
  return (
    <div
      className="blockReactions"
      ref={row}
      style={{ left: box.x, top: box.y + box.h }}
      data-interact
      onPointerDown={(e) => e.stopPropagation()}
    >
      {active && (
        <button
          title={t("Реакция на блок")}
          onClick={() => ed.toggle("blockEmoji")}
        >
          <SmilePlus />
        </button>
      )}
      {Object.entries(values).map(([v, people]) => (
        <button
          key={v}
          disabled={!active}
          className={people.includes(me) ? "chosen" : ""}
          onClick={() => toggle(v)}
        >
          {v} {people.length}
        </button>
      ))}
      {active &&
        ed.menu === "blockEmoji" &&
        createPortal(
          <div
            className="panel blockPicker"
            data-interact
            style={{
              left: clamp(ed.screen(box).x, 8, innerWidth - 250),
              top: clamp(
                ed.screen({ x: box.x, y: box.y + box.h }).y +
                  (ed.screen({ x: box.x, y: box.y + box.h }).y >
                  innerHeight - 165
                    ? -100
                    : 54),
                8,
                innerHeight - 104,
              ),
            }}
          >
            {["👍", "❤️", "🔥", "👀", "🎉", "😂", "✅", "🤔", "👏", "💡"].map(
              (value) => (
                <button
                  key={value}
                  title={t("Реакция ") + value}
                  onClick={() => toggle(value)}
                >
                  {value}
                </button>
              ),
            )}
          </div>,
          document.querySelector("main")!,
        )}
    </div>
  );
}
function Measurements({ ed }: { ed: Editor }) {
  const g = ed.gesture;
  const enabled = ed.board.distances;
  const gaps = g?.guides?.filter((line) => line[2]) || [];
  if (!enabled && !gaps.length) return null;
  const block =
    g?.target && (g.mode === "resize" || g.mode === "move")
      ? ed.map.get(g.target.id)
      : ed.focus;
  const target = g?.multiple ? selectionBox(ed.selection, ed.map) : block;
  if (
    enabled &&
    target &&
    !ed.editing &&
    (!g || g.mode === "move" || g.mode === "resize")
  ) {
    const nearby =
      g?.nearby ||
      candidates(ed.board, groupIds(ed.blocks, ed.selection), ed.viewport);
    for (const line of measures(
      block ? extent(block, ed.map) : target,
      nearby,
    )) {
      if (
        !gaps.some(
          ([a, b]) => distance(a, line[0]) + distance(b, line[1]) < 0.01,
        )
      )
        gaps.push(line);
    }
  }
  const corner =
    g?.mode === "resize" ? g.corner : !g ? ed.resizeHover : undefined;
  const handle =
    enabled && target && corner !== undefined
      ? ed.screen(pins(target)[corner])
      : undefined;
  return (
    <>
      {gaps.map(([from, to], i) => {
        const a = ed.screen(from),
          b = ed.screen(to);
        const vertical = a.x === b.x;
        return (
          <div
            key={i}
            className={"dimension" + (vertical ? " vertical" : "")}
            style={{
              left: a.x,
              top: a.y,
              width: vertical ? 1 : b.x - a.x,
              height: vertical ? b.y - a.y : 1,
            }}
          >
            {enabled && <output>{Math.round(distance(from, to))}</output>}
          </div>
        );
      })}
      {handle && target && (
        <output
          className="blockSize"
          style={{
            left: clamp(handle.x - 44, 8, innerWidth - 98),
            top: clamp(handle.y + 14, 8, innerHeight - 32),
          }}
        >
          {Math.round(target.w)} × {Math.round(target.h)}
        </output>
      )}
    </>
  );
}
