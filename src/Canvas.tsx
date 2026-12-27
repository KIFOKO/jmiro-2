import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { MoveDiagonal2, MessageCircle } from "lucide-react";
import { editable, Editor, linePath } from "./editor";
import { extent, intersects, resolve, type Block, type Box } from "./geometry";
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
    color: b.kind === "text" ? b.color : undefined,
    fontWeight: b.bold ? 700 : b.hand ? 600 : 500,
    fontFamily: b.hand ? "Caveat Variable" : undefined,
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
      {b.kind === "comment" && (
        <small>
          <MessageCircle size={16} />
          Комментарий
        </small>
      )}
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
          placeholder={
            b.kind === "comment" ? "Напишите комментарий…" : "Введите текст…"
          }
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
            if (!text && ["text", "comment"].includes(b.kind)) {
              ed.selection = [];
              ed.commit(
                ed.blocks.filter(
                  (i) =>
                    i.id !== b.id && ![i.from?.id, i.to?.id].includes(b.id),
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
  let pitch = 24 * z;
  while (pitch < 16) pitch *= 2;
  while (pitch > 32) pitch /= 2;
  const drawing = g && (g.mode === "laser" || g.mode === "draw");
  const cursor =
    ed.space || g?.mode === "pan"
      ? g
        ? "grabbing"
        : "grab"
      : ed.tool === "cursor"
        ? "default"
        : ed.tool === "text"
          ? "text"
          : "crosshair";
  const shown = (draft ? [...blocks, draft] : blocks).filter(
    (b) => ed.editing === b.id || intersects(view, extent(b, map)),
  );
  return (
    <div
      className="stage"
      style={{
        cursor,
        backgroundSize: pitch + "px " + pitch + "px",
        backgroundPosition:
          -origin.x * z -
          pitch / 2 +
          "px " +
          (-origin.y * z - pitch / 2) +
          "px",
      }}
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
      <div
        className="world"
        style={
          {
            transform: `translate(${-origin.x * z}px,${-origin.y * z}px) scale(${z})`,
            "--unit": 1 / z + "px",
          } as CSSProperties
        }
      >
        {shown.map((b) => {
          const selected = selection.includes(b.id);
          if (b.from)
            return <Connector key={b.id} b={b} map={map} selected={selected} />;
          const projectedSize = Math.max(b.w, b.h) * z;
          const small =
            projectedSize < (b.kind === "image" ? 315 : 132) || z < 0.24;
          return (
            <div
              key={b.id}
              data-id={b.id}
              data-kind={b.kind}
              className={
                "object " +
                (ed.tool === "cursor" ? "pick " : "") +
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
                <span
                  className="emoji"
                  style={{ fontSize: Math.min(b.w, b.h) * 0.9 }}
                >
                  {b.text}
                </span>
              ) : ["rect", "triangle", "ellipse", "diamond", "draw"].includes(
                  b.kind,
                ) ? (
                <Shape b={b} />
              ) : (
                <Media
                  b={b}
                  small={small}
                  patch={(change) => ed.patch(b.id, change, !change.thumb)}
                />
              )}
            </div>
          );
        })}
        {shown
          .filter(
            (b) => !b.from && (selection.includes(b.id) || ed.hover === b.id),
          )
          .map((b) => (
            <div key={b.id} className="outline" data-id={b.id} style={pos(b)}>
              {!ed.editing &&
                anchors.map(([x, y], i) => (
                  <i
                    key={i}
                    style={{ left: x + "%", top: y + "%" }}
                    data-pin={i}
                  />
                ))}
              {ed.focus === b && !ed.editing && (
                <span data-resize title="Изменить размер">
                  <MoveDiagonal2 size={16} />
                </span>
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
    </div>
  );
}
