import { useEffect, useState, useSyncExternalStore } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  History,
  MousePointer2,
  Plus,
  Server,
  Users,
  X,
} from "lucide-react";
import {
  Connection,
  connection,
  useConnection,
  type Details,
  type Entry,
  type Role,
} from "./network";
import { Room, localCopy, openRoom } from "./room";
import type { Editor } from "./editor";
import { BoardIcon } from "./BoardIcon";
import { t } from "./i18n";
type Props = { ed: Editor };
const role = (value: Role) =>
  value === "owner"
    ? t("Владелец")
    : value === "viewer"
      ? t("Только просмотр")
      : t("Редактор");
export function Status({ ed }: Props) {
  const room = ed.room!;
  return (
    <button
      className={"roomStatus panel " + room.state}
      title={room.api.origin + " · " + role(room.role)}
      onClick={() => ed.open("server")}
    >
      <i />
      {room.state === "denied"
        ? t("Доступ отозван")
        : room.state === "offline"
          ? t("Нет связи · просмотр")
          : room.state === "connecting"
            ? t("Подключение…")
            : room.dirty
              ? t("Синхронизация…")
              : room.role === "viewer"
                ? t("Только просмотр")
                : t("Подключено")}
      <Users />
      {room.peers.length + 1}
    </button>
  );
}
export function Presence({ ed }: Props) {
  useSyncExternalStore(ed.subscribe, () => ed.version);
  return ed.room!.peers.map((p) => {
    const { x, y } = ed.screen(p);
    const color =
      p.color ??
      ["#1477e1", "#d64e69", "#10836e", "#9350ce", "#bd5b12"][
        parseInt(p.id, 16) % 5
      ];
    return (
      <div key={p.id} className="peer" style={{ left: x, top: y, color }}>
        <MousePointer2 fill={color} stroke="white" />
        <b style={{ background: color }}>{p.name}</b>
      </div>
    );
  });
}
export function reason(e: unknown) {
  switch (e instanceof Error ? e.message : "") {
    case "denied":
      return t("Доступ отозван");
    case "size":
      return t("Превышен лимит размера");
    case "invite":
      return t("Проверьте код или запросите новое приглашение");
    case "https":
      return t("Для внешнего сервера нужен HTTPS");
    case "pending":
      return t("Есть неподтверждённые правки");
    case "invalid":
      return t("Проверьте введённые данные");
    default:
      return t("Нет связи с сервером. Проверьте адрес и сеть.");
  }
}
export function ServerPanel({ ed }: Props) {
  const cursor = (
    <label className="cursorColor">
      {t("Цвет курсора")}
      <input
        type="color"
        defaultValue={localStorage.getItem("jmiro-cursor") || "#1477e1"}
        onChange={(e) => localStorage.setItem("jmiro-cursor", e.target.value)}
      />
    </label>
  );
  const [api, setApi] = useState(connection);
  const [origin, address] = useState(
    connection?.origin ||
      localStorage.getItem("jmiro-server") ||
      "http://127.0.0.1:8787",
  );
  const [name, alias] = useState(
    connection?.login?.name || ed.data.profile || "",
  );
  const [code, secret] = useState("");
  const [title, rename] = useState("");
  const [busy, working] = useState(false);
  const [error, warn] = useState("");
  const [form, show] = useState(!connection);
  const [info, details] = useState<Details>();
  const [access, choose] = useState("editor");
  const [hours, duration] = useState(24);
  const [uses, count] = useState(1);
  const [link, ticket] = useState("");
  const [copied, mark] = useState(false);
  const [tab, select] = useState("boards");
  const [restore, ask] = useState<number>();
  const room = ed.room;
  const close = () => {
    ed.dialog = "";
    ed.redraw();
  };
  async function run(fn: () => Promise<void>) {
    working(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      warn(reason(e));
    } finally {
      working(false);
    }
  }
  async function refresh(next: Connection) {
    const { boards } = await next.call<{ boards: Entry[] }>("list");
    next.login!.boards = boards;
    if (
      ed.room?.role === "owner" &&
      ed.room.api === next &&
      ed.room.state === "online"
    )
      details(await next.call<Details>("manage", { board: ed.room.board.id }));
  }
  async function open(next: Connection, entry: Entry) {
    await openRoom(ed, next, entry);
  }
  async function connect() {
    let url = origin,
      value = code.trim();
    if (!value && url.includes("#")) [url, value] = url.split("#");
    if (value.includes("#")) [url, value] = value.split("#");
    if (value && !name.trim()) throw Error("invalid");
    const next = new Connection(url);
    await ed.room?.flush();
    const login = await next.connect(name, value);
    if (ed.room) {
      ed.room.stop();
      ed.room = undefined;
      ed.reset();
      ed.dialog = "server";
      ed.undoStack = [];
      ed.redoStack = [];
      ed.redraw();
    }
    useConnection(next);
    setApi(next);
    secret("");
    address(next.origin);
    alias(login.name);
    show(false);
    select("boards");
    details(undefined);
    ticket("");
    const joined = login.boards.find((b) => b.id === login.joined);
    if (joined) await open(next, joined);
  }
  useEffect(() => {
    if (connection) void run(() => refresh(connection!));
    else if (localStorage.getItem("jmiro-server")) void run(connect);
  }, []);
  async function manage(op: string, args: object = {}) {
    await room!.flush();
    const result = await api!.call<{ code?: string }>(op, {
      board: room!.board.id,
      ...args,
    });
    if (result.code) {
      ticket(op === "agentKey" ? result.code : api!.origin + "#" + result.code);
      mark(false);
    }
    await refresh(api!);
    if (op === "restore") close();
  }
  async function create(copy: boolean) {
    await ed.room?.flush();
    const source = ed.board;
    const { id } = await api!.call<{ id: string }>("create", {
      name: copy ? source.name : title,
      icon: copy ? source.icon : "📌",
    });
    await refresh(api!);
    const entry = api!.login!.boards.find((b) => b.id === id)!;
    if (copy) {
      const temp = new Room(api!, entry, ed);
      const blocks = await temp.prepare(source.blocks);
      await api!.call("sync", {
        board: id,
        rev: 0,
        epoch: 0,
        request: crypto.randomUUID(),
        blocks,
      });
    }
    await open(api!, entry);
  }
  return (
    <div className="shade">
      <div
        role="dialog"
        aria-label={t("Общие доски")}
        className="panel dialog serverPanel"
      >
        <div>
          <h3>
            <Server />
            {t("Общие доски")}
          </h3>
          <button disabled={busy} onClick={close} title={t("Закрыть")}>
            <X />
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {busy && <progress />}
        <fieldset disabled={busy}>
          {form ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(connect);
              }}
            >
              <p>
                {t(
                  "Вставьте приглашение или укажите адрес и код администратора. Для повторного входа достаточно адреса.",
                )}
              </p>
              <input
                aria-label={t("Сервер")}
                value={origin}
                onChange={(e) => address(e.target.value)}
                placeholder="https://…"
                autoCapitalize="none"
              />
              <input
                placeholder={t("Имя устройства")}
                maxLength={60}
                value={name}
                onChange={(e) => alias(e.target.value)}
              />
              <input
                type="password"
                autoComplete="off"
                placeholder={t("Приглашение или код")}
                value={code}
                onChange={(e) => secret(e.target.value)}
              />
              {cursor}
              {origin.startsWith("http:") && (
                <small>{t("HTTP подходит только для доверенной сети.")}</small>
              )}
              <button className="primary">
                {t("Подключиться")}
                <ArrowRight />
              </button>
              {api && (
                <button type="button" onClick={() => show(false)}>
                  {t("Назад")}
                </button>
              )}
            </form>
          ) : (
            api?.login && (
              <>
                <section>
                  <small>
                    {api.login.name} · {api.origin}
                  </small>
                  <button onClick={() => show(true)}>{t("Другой вход")}</button>
                </section>
                {cursor}
                {room && (
                  <strong>
                    <BoardIcon icon={room.board.icon} />
                    {room.board.name} · {role(room.role)}
                  </strong>
                )}
                {info && (
                  <div className="tabs">
                    {(
                      [
                        ["boards", t("Доски")],
                        ["access", t("Доступ")],
                        ["history", t("История")],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        className={tab === id ? "chosen" : ""}
                        onClick={() => select(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {tab === "boards" && (
                  <>
                    {api.login.boards.map((b) => (
                      <button
                        className="entry"
                        key={b.id}
                        onClick={() => void run(() => open(api, b))}
                      >
                        <BoardIcon icon={b.icon} />
                        <b>{b.name}</b>
                        <small>{role(b.role)}</small>
                        <ArrowRight />
                      </button>
                    ))}
                    {!api.login.boards.length && (
                      <p>{t("Доступных досок пока нет")}</p>
                    )}
                    {api.login.admin && (
                      <>
                        <hr />
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void run(() => create(false));
                          }}
                        >
                          <input
                            maxLength={150}
                            placeholder={t("Название доски")}
                            value={title}
                            onChange={(e) => rename(e.target.value)}
                          />
                          <button className="primary" disabled={!title.trim()}>
                            <Plus />
                            {t("Создать общую доску")}
                          </button>
                        </form>
                        {!room && (
                          <button onClick={() => void run(() => create(true))}>
                            <Copy />
                            {t("Создать общую копию")} · {ed.board.name}
                          </button>
                        )}
                      </>
                    )}
                    {room && (
                      <>
                        <button
                          disabled={room.state !== "online"}
                          onClick={() =>
                            void run(async () => {
                              await room.flush();
                              const b = await localCopy(room.board);
                              ed.data.boards.push(b);
                              ed.switchBoard(b.id);
                            })
                          }
                        >
                          <Copy />
                          {t("Сохранить локальную копию")}
                        </button>
                        <button
                          onClick={() => {
                            if (room.dirty) {
                              if (restore !== -1) {
                                ask(-1);
                                warn(t("Есть неподтверждённые правки"));
                                return;
                              }
                              room.stop();
                              ed.room = undefined;
                            }
                            ed.switchBoard(ed.data.active);
                          }}
                        >
                          {restore === -1
                            ? t("Выйти без сохранения")
                            : t("Вернуться к локальной доске")}
                        </button>
                      </>
                    )}
                  </>
                )}
                {tab === "access" && info && (
                  <>
                    <section>
                      <select
                        aria-label={t("Доступ")}
                        value={access}
                        onChange={(e) => choose(e.target.value)}
                      >
                        <option value="editor">{role("editor")}</option>
                        <option value="viewer">{role("viewer")}</option>
                      </select>
                      <select
                        aria-label={t("Срок")}
                        value={hours}
                        onChange={(e) => duration(+e.target.value)}
                      >
                        {[1, 24, 168].map((h) => (
                          <option key={h} value={h}>
                            {h} {t("ч")}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label={t("Число входов")}
                        value={uses}
                        onChange={(e) => count(+e.target.value)}
                      >
                        {Array.from({ length: 10 }, (_, i) => (
                          <option key={i} value={i + 1}>
                            × {i + 1}
                          </option>
                        ))}
                      </select>
                    </section>
                    <button
                      className="primary"
                      onClick={() =>
                        void run(() =>
                          manage("invite", { role: access, hours, uses }),
                        )
                      }
                    >
                      {t("Пригласить")}
                    </button>
                    {["127.0.0.1", "localhost", "[::1]"].includes(
                      new URL(api.origin).hostname,
                    ) && (
                      <small>
                        {t(
                          "Адрес этого устройства. Для других устройств подключитесь по адресу сервера в сети.",
                        )}
                      </small>
                    )}
                    {link && (
                      <section>
                        <input
                          readOnly
                          value={link}
                          onFocus={(e) => e.target.select()}
                        />
                        <button
                          title={t("Копировать")}
                          onClick={async () => {
                            if (window.JmiroAndroid)
                              window.JmiroAndroid.copy(link);
                            else
                              try {
                                await navigator.clipboard.writeText(link);
                              } catch {
                                const field =
                                  document.querySelector<HTMLInputElement>(
                                    ".serverPanel input[readonly]",
                                  )!;
                                field.select();
                                if (!document.execCommand("copy")) return;
                              }
                            mark(true);
                          }}
                        >
                          {copied ? <Check /> : <Copy />}
                        </button>
                      </section>
                    )}
                    {info.tickets.map((v) => (
                      <section key={v.id}>
                        <small>
                          {role(v.role)} × {v.uses} ·{" "}
                          {new Date(v.expires).toLocaleString()}
                        </small>
                        <button
                          onClick={() =>
                            void run(async () => {
                              await manage("cancel", { id: v.id });
                              ticket("");
                            })
                          }
                        >
                          {t("Отозвать")}
                        </button>
                      </section>
                    ))}
                    <h4>{t("Доступ MCP на 30 дней")}</h4>
                    <button onClick={() => void run(() => manage("agentKey"))}>
                      {t("Выдать ключ MCP")}
                    </button>
                    {link.startsWith("jm_") && (
                      <small>{t("Скопируйте ключ сейчас")}</small>
                    )}
                    {info.agents?.map((agent) => (
                      <section key={agent.id}>
                        <small>
                          MCP · {agent.id.slice(0, 8)} ·{" "}
                          {new Date(agent.expires).toLocaleString()}
                        </small>
                        <button
                          onClick={() =>
                            void run(async () => {
                              await manage("revokeAgent", { id: agent.id });
                              ticket("");
                            })
                          }
                        >
                          {t("Отозвать")}
                        </button>
                      </section>
                    ))}
                    <h4>{t("Устройства")}</h4>
                    <small>
                      {t(
                        "Отзыв закрывает доступ к серверу. Сохранённые копии останутся на устройстве.",
                      )}
                    </small>
                    {info.members.map((m) => (
                      <section key={m.device}>
                        <span>
                          {m.name}
                          <small>
                            {" "}
                            · {role(m.role)} · {m.device.slice(0, 6)}
                          </small>
                        </span>
                        {m.role !== "owner" && (
                          <button
                            onClick={() =>
                              void run(() =>
                                manage("revoke", { device: m.device }),
                              )
                            }
                          >
                            {t("Отозвать")}
                          </button>
                        )}
                      </section>
                    ))}
                  </>
                )}
                {tab === "history" && info && (
                  <>
                    <button
                      className="primary"
                      onClick={() => void run(() => manage("checkpoint"))}
                    >
                      <History />
                      {t("Создать снимок")}
                    </button>
                    {info.history.map((v) => (
                      <section key={v.rev}>
                        <small>
                          #{v.rev} · {new Date(v.time).toLocaleString()}{" "}
                          {v.manual ? "★" : ""}
                        </small>
                        <button
                          onClick={() =>
                            restore === v.rev
                              ? void run(() =>
                                  manage("restore", { rev: v.rev }),
                                )
                              : ask(v.rev)
                          }
                        >
                          {restore === v.rev
                            ? t("Подтвердить")
                            : t("Восстановить")}
                        </button>
                      </section>
                    ))}
                  </>
                )}
              </>
            )
          )}
        </fieldset>
      </div>
    </div>
  );
}
