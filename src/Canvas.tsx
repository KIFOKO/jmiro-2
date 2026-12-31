import {
  memo,
  useSyncExternalStore,
  useLayoutEffect,
  useRef,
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
  resolve,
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
  useLayoutEffect(() => {
    if (editing) {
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
    textAlign: b.align,
    justifyContent: b.vertical,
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
      {editing ? (
        <textarea
          ref={ref}
          onInput={(e) => {
            const target = e.currentTarget;
            if (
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
}: {
  b: Block;
  map: Map<string, Block>;
  selected: boolean;
}) {
  const a = resolve(b.from!, map),
    z = resolve(b.to!, map);
  const d = "M" + a.x + " " + a.y + " L" + z.x + " " + z.y;
  const deg = (Math.atan2(z.y - a.y, z.x - a.x) * 180) / Math.PI;
  const len = 11 + (b.stroke || 3);
  return (
    <svg
      className="overlay"
      data-id={b.id}
      strokeLinecap="round"
      fill="none"
      strokeLinejoin="round"
    >
      <path
        d={d}
        style={{ pointerEvents: "stroke" }}
        stroke={selected ? "#41dfbc55" : "transparent"}
        strokeWidth={(b.stroke || 3) + 12}
      />
      <path d={d} stroke={b.color} strokeWidth={b.stroke} />
      {b.kind === "arrow" && (
        <path
          d={`M-${len} -${len * 0.55} L0 0 L-${len} ${len * 0.55}`}
          stroke={b.color}
          strokeWidth={b.stroke}
          transform={`translate(${z.x} ${z.y}) rotate(${deg})`}
        />
      )}
    </svg>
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
  const presentingId =
    ed.fullDocument?.closest<HTMLElement>("[data-id]")?.dataset.id;
  const shown = (draft ? [...blocks, draft] : blocks).filter(
    (b) =>
      b.id === presentingId ||
      ed.editing === b.id ||
      intersects(view, extent(b, map)),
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
                <Connector key={b.id} b={b} map={map} selected={selected} />
              );
            const projectedSize = Math.max(b.w, b.h) * z;
            const small =
              presentingId !== b.id &&
              (projectedSize < (b.kind === "image" ? 315 : 132) || z < 0.24);
            return (
              <BlockView
                key={b.id}
                b={b}
                ed={ed}
                selected={selected}
                pick={ed.tool === "cursor"}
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
              {!ed.editing &&
                anchors.map(([x, y], i) => {
                  const left = x + "%",
                    top = y + "%";
                  const offset = (v: number) =>
                    `calc(${v}% + ${(v - 50) * 0.4} * var(--unit))`;
                  return (
                    <div key={i}>
                      {i % 2 === 0 && ed.focus === b && (
                        <>
                          <span
                            data-rotate={i}
                            style={{ left, top }}
                            title="Повернуть"
                          />
                          <i
                            data-resize={i}
                            style={{
                              left,
                              top,
                              cursor:
                                i % 4 === 0 ? "nwse-resize" : "nesw-resize",
                            }}
                            title="Изменить размер"
                          />
                        </>
                      )}
                      <i
                        style={{ left: offset(x), top: offset(y) }}
                        data-pin={i}
                        title="Соединить стрелкой"
                      />
                    </div>
                  );
                })}
            </div>
          ))}
        {!!marquee && <div className="marquee" style={pos(marquee)} />}
        <svg
          className="overlay"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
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
}: {
  b: Block;
  ed: Editor;
  selected: boolean;
  pick: boolean;
  small: boolean;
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
        borderColor: b.kind === "group" ? b.color : undefined,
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
          small={small}
          patch={(change) => ed.patch(b.id, change, !change.thumb)}
        />
      )}
    </div>
  );
});
