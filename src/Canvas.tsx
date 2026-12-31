import {
  memo,
  useSyncExternalStore,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Trash2, X } from "lucide-react";
import { editable, Editor, linePath } from "./editor";
import {
  fonts,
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
function Lettering({ b, ed }: { b: Block; ed: Editor }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const editing = ed.editing === b.id;
  const sticky = b.kind === "sticky";
  const auto = sticky && !b.size;
  const [value, setValue] = useState(b.text || "");
  const text = editing ? value : b.text || "";
  const measure = useRef<HTMLDivElement>(null);
  const padding = Math.min(18, b.w * 0.08, b.h * 0.08);
  useLayoutEffect(() => {
    const el = measure.current;
    if (!auto || !el) return;
    let active = true;
    const fit = () => {
      if (!active) return;
      const parent = el.parentElement!;
      // Measure actual line breaks with the same font and width as the card.
      let low = 1,
        high = Math.min(512, Math.floor((b.h - padding * 2) / 1.12));
      el.style.overflowWrap = "normal";
      const search = () => {
        while (low < high) {
          const size = Math.ceil((low + high) / 2);
          el.style.fontSize = size + "px";
          if (
            el.scrollHeight <= b.h - padding * 2 &&
            el.scrollWidth <= el.clientWidth
          )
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
      parent.style.fontSize = low + "px";
      el.style.fontSize = low + "px";
      if (ref.current) ref.current.style.height = el.scrollHeight + "px";
    };
    fit();
    if (document.fonts.status !== "loaded") document.fonts.ready.then(fit);
    return () => {
      active = false;
    };
  }, [
    auto,
    b.w,
    b.h,
    b.font,
    b.bold,
    b.hand,
    b.italic,
    text,
    editing,
    padding,
  ]);
  useLayoutEffect(() => {
    if (editing) {
      setValue(b.text || "");
      ref.current?.focus();
      ref.current?.select();
    }
  }, [editing]);
  const style: CSSProperties = {
    fontSize: b.size,
    color: b.kind === "text" ? b.color : b.textColor,
    fontStyle: b.italic ? "italic" : undefined,
    textDecoration: [b.underline && "underline", b.strike && "line-through"]
      .filter(Boolean)
      .join(" "),
    textAlign: b.align || (sticky ? "center" : undefined),
    justifyContent: b.vertical || (sticky ? "center" : undefined),
    padding: sticky ? padding : undefined,
    WebkitTextStroke: b.outline ? "0.075em " + b.outline : undefined,
    paintOrder: "stroke fill",
    fontWeight: b.bold ? 700 : b.hand ? 600 : 500,
    fontFamily: b.font ? fonts[b.font] : b.hand ? fonts.Caveat : undefined,
  };
  const parts = b.text?.split("\n") || [];
  return (
    <div
      className={"letter " + b.kind}
      style={{
        ...style,
        backgroundColor: b.kind === "sticky" ? b.color : undefined,
      }}
    >
      {auto && (
        <div
          aria-hidden
          className="measure"
          ref={measure}
          style={{ left: padding, right: padding }}
        >
          {text
            ? text + (text.endsWith("\n") ? "\u200b" : "")
            : "Введите текст…"}
        </div>
      )}
      {editing ? (
        <textarea
          ref={ref}
          onInput={(e) => {
            const target = e.currentTarget;
            if (auto) setValue(target.value);
            if (
              !auto &&
              b.kind !== "group" &&
              target.scrollHeight > target.clientHeight
            ) {
              const newHeight =
                b.h + target.scrollHeight - target.clientHeight + 3;
              ed.patch(b.id, { h: newHeight }, false);
            }
            ed.saveTyping(b.id, target.value);
          }}
          defaultValue={b.text}
          placeholder="Введите текст…"
          onKeyDown={(e) => {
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
            else ed.redraw();
          }}
        />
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
        <path
          d={b.path}
          strokeDasharray={b.style === "route" ? "8 10" : undefined}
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
    if (ed.tool === "cursor") {
      ed.editing = b.id;
      ed.redraw();
    }
  };
  return (
    <>
      <svg
        className={selected ? "overlay selectedConnector" : "overlay"}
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
          className="arrowLabel"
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
              placeholder="Текст стрелки"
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
export function Canvas({ ed }: { ed: Editor }) {
  useSyncExternalStore(ed.subscribe, () => ed.version);
  const { cam, gesture: g, selection, blocks, draft, marquee } = ed;
  const z = cam.z;
  const map = ed.map;
  const origin = ed.world(0, 0);
  const view = {
    x: origin.x - 90 / z,
    y: origin.y - 90 / z,
    w: (innerWidth + 180) / z,
    h: (innerHeight + 180) / z,
  };
  // Keep mounted media just beyond the viewport. Only visible newcomers can
  // start their first read, and only after camera motion has settled.
  const previous = useRef(new Map<string, boolean>());
  const mounted = new Map<string, boolean>();
  useLayoutEffect(() => {
    previous.current = mounted;
  });
  const retain = {
    x: origin.x - 400 / z,
    y: origin.y - 400 / z,
    w: (innerWidth + 800) / z,
    h: (innerHeight + 800) / z,
  };
  const moving = ed.moving;
  let pitch = gridStep * z;
  if (ed.board.snapMove || ed.board.snapSize) {
    while (pitch < 6) pitch *= 2;
  } else {
    while (pitch < 16) pitch *= 2;
    while (pitch > 32) pitch /= 2;
  }
  const drawing = g && (g.mode === "laser" || g.mode === "draw");
  const cursor =
    ed.space || g?.mode === "pan"
      ? g
        ? "grabbing"
        : "grab"
      : g?.mode === "rotate"
        ? 'url("./rotate.svg") 12 12, grabbing'
        : ed.tool === "cursor"
          ? "default"
          : ed.tool === "text"
            ? "text"
            : "crosshair";
  const viewport = ed.viewport;
  const presentingId =
    ed.fullDocument?.closest<HTMLElement>("[data-id]")?.dataset.id;
  const shown = (draft ? [...blocks, draft] : blocks).filter(
    (b) =>
      b.id === presentingId ||
      ed.editing === b.id ||
      intersects(previous.current.has(b.id) ? retain : view, extent(b, map)),
  );
  return (
    <div
      className={"stage " + (ed.board.grid || "dots")}
      style={{ cursor }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => ed.down(e.nativeEvent)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const p = ed.world(e.clientX, e.clientY);
        if (e.dataTransfer.files.length)
          ed.addFiles([...e.dataTransfer.files], p);
        else if (e.dataTransfer.getData("text/uri-list"))
          ed.addLink(e.dataTransfer.getData("text/uri-list"), p);
      }}
    >
      {ed.board.grid !== "none" && (
        <div
          className="gridBackground"
          style={{
            inset: -pitch * 2,
            backgroundSize: pitch + "px " + pitch + "px",
            transform: `translate3d(${(-origin.x * z - pitch / 2) % pitch}px,${(-origin.y * z - pitch / 2) % pitch}px,0)`,
          }}
        />
      )}
      <div
        className="world"
        style={
          {
            transform: `translate(${-origin.x * z}px,${-origin.y * z}px) scale(${z})`,
            "--unit": 1 / z + "px",
          } as CSSProperties
        }
      >
        {shown
          .filter((b) => !b.anchor)
          .map((b) => {
            const selected = selection.includes(b.id);
            if (b.from)
              return (
                <Connector
                  ed={ed}
                  key={b.id}
                  b={b}
                  map={map}
                  selected={selected}
                />
              );
            let small = false,
              defer = false;
            if (b.src || b.kind === "link") {
              const old = previous.current.get(b.id);
              const wait = moving || !intersects(viewport, extent(b, map));
              const projectedSize = Math.max(b.w, b.h) * z;
              const threshold = old === undefined ? 1 : old ? 1.12 : 0.88;
              small =
                presentingId !== b.id &&
                (wait && old !== undefined
                  ? old
                  : projectedSize <
                      (b.kind === "image" ? 315 : 132) * threshold ||
                    z < 0.24 * threshold);
              if ((!b.thumb && b.kind === "image") || b.kind === "link")
                small = false;
              defer = old === undefined && wait;
              if (!defer) mounted.set(b.id, small);
            }
            return (
              <BlockView
                key={b.id}
                b={b}
                ed={ed}
                selected={selected}
                pick={ed.tool === "cursor"}
                defer={defer}
                small={small}
                editing={ed.editing === b.id}
                presentation={presentingId === b.id ? ed.version : 0}
              />
            );
          })}
        {shown
          .filter(
            (b) =>
              !b.anchor &&
              !b.from &&
              (selection.includes(b.id) || ed.hover === b.id),
          )
          .map((b) => (
            <div key={b.id} className="outline" data-id={b.id} style={pos(b)}>
              {!ed.editing && (
                <Handles ed={ed} b={b} focus={ed.focus === b} active={!g} />
              )}
            </div>
          ))}
        {!!marquee && <div className="marquee" style={pos(marquee)} />}
        <svg
          className="overlay"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
          {g?.guides?.map(([a, b], i) => (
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
        </svg>
      </div>
      {shown
        .filter((b) => b.anchor)
        .map((b) => (
          <Comment key={b.id} b={b} ed={ed} />
        ))}
    </div>
  );
}

function Comment({ b, ed }: { b: Block; ed: Editor }) {
  const { x, y } = ed.screen(b);
  const open = ed.comment === b.id;
  const close = () => {
    ed.comment = "";
    ed.redraw();
  };
  return (
    <>
      <button
        className={"avatar" + (open ? " chosen" : "")}
        title="Комментарий"
        style={{ left: x, top: y }}
        data-id={b.id}
        data-kind="comment"
        data-interact
        onClick={() => {
          ed.choose("cursor");
          if (!open) ed.comment = b.id;
          ed.redraw();
        }}
      >
        <img src="./logo.png" alt="Jmiro" />
      </button>
      {open && (
        <div
          className="panel comment"
          data-interact
          data-wheel
          style={{
            left: clamp(x + 26, 8, innerWidth - 302),
            top: clamp(y - 20, 8, innerHeight - 202),
          }}
        >
          <div>
            Комментарий
            <button
              title="Удалить комментарий"
              onClick={() => {
                ed.selection = [b.id];
                ed.remove();
              }}
            >
              <Trash2 />
            </button>
            <button title="Закрыть" onClick={close}>
              <X />
            </button>
          </div>
          <textarea
            autoFocus
            defaultValue={b.text}
            placeholder="Напишите комментарий…"
            onInput={(e) => ed.saveTyping(b.id, e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" || (e.ctrlKey && e.key === "Enter")) {
                e.preventDefault();
                e.currentTarget.blur();
                close();
              }
            }}
            onBlur={(e) => {
              const text = e.target.value.trimEnd();
              ed.cancelTyping();
              if (text !== (b.text || "")) ed.patch(b.id, { text });
            }}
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
  defer,
}: {
  b: Block;
  ed: Editor;
  selected: boolean;
  pick: boolean;
  small: boolean;
  defer: boolean;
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
        (selected ? " selected" : "")
      }
      style={{
        ...pos(b),
        ...(b.kind === "group"
          ? ({
              borderColor: b.color,
              borderWidth: b.stroke ?? 2,
              borderStyle: b.stroke === 0 ? "none" : b.dash || "dashed",
              borderRadius: b.radius ?? 12,
              backgroundColor:
                b.fill === "none"
                  ? "transparent"
                  : b.fill === "solid"
                    ? b.fillColor || b.color
                    : `color-mix(in srgb, ${b.fillColor || b.color || "var(--ink)"} 15%, transparent)`,
            } as CSSProperties)
          : {}),
      }}
      onPointerMove={
        pick && !selected
          ? (e) => {
              const edge = edgeAt(b, ed.world(e.clientX, e.clientY), ed.cam.z);
              e.currentTarget.style.cursor =
                edge == null ? "" : resizeCursor(b, edge);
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
        if (editable.includes(b.kind) && ed.tool === "cursor") {
          ed.editing = b.id;
          ed.redraw();
        }
      }}
    >
      {editable.includes(b.kind) ? (
        <Lettering b={b} ed={ed} />
      ) : b.kind === "emoji" ? (
        <span className="emoji" style={{ fontSize: Math.min(b.w, b.h) * 0.9 }}>
          {b.text}
        </span>
      ) : ["rect", "triangle", "ellipse", "diamond", "draw"].includes(
          b.kind,
        ) ? (
        <Shape b={b} />
      ) : (
        <Media
          b={b}
          ed={ed}
          defer={defer}
          small={small}
          patch={(change) => ed.patch(b.id, change, !change.thumb)}
        />
      )}
    </div>
  );
});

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
                <span data-rotate={i} style={{ left, top }} title="Повернуть" />
                <i
                  data-resize={i}
                  style={{ left, top, cursor }}
                  title="Изменить размер"
                />
              </div>
            )
          );
        return (
          <div key={i}>
            {focus && (
              <span
                className={x === 50 ? "edge horizontal" : "edge vertical"}
                data-resize={i}
                style={{ left, top, cursor }}
              />
            )}
            <i
              style={{ left: offset(x), top: offset(y) }}
              data-pin={i}
              title="Соединить стрелкой"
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
