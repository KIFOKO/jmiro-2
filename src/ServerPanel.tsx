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
  type TeamRole,
  type Catalog,
} from "./network";
import { Room, localCopy, openRoom } from "./room";
import type { Editor } from "./editor";
import { boardEmoji, BoardIcon } from "./BoardIcon";
import { t } from "./i18n";
type Props = { ed: Editor };
const role = (value: TeamRole) =>
  value === "admin"
    ? t("Администратор")
    : value === "owner"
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
    case "expired":
      return t("Срок приглашения истёк. Запросите новое.");
    case "consumed":
      return t("Все входы использованы. Запросите новое приглашение.");
    case "revoked":
      return t("Приглашение отозвано. Запросите новое.");
    case "invite":
      return t(
        "Код неверный, истёк, отозван или исчерпан. Запросите новое приглашение.",
      );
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
  const [manual, setManual] = useState(true);
  const [scope, setScope] = useState(
    ed.dialog === "accessRemote"
      ? ed.dialogBoardId
      : ed.dialog === "share"
        ? ""
        : ed.room?.board.id || "",
  );
  const [tab, select] = useState(
    ed.dialog === "accessRemote" ? "access" : "boards",
  );
  const [offer, share] = useState(ed.dialog === "share");
  const [query, search] = useState(""),
    [filter, filterBy] = useState("all");
  const [target, destination] = useState("");
  const [info, details] = useState<Details>();
  const [link, ticket] = useState("");
  const [created, welcome] = useState(false);
  const [offline, disconnected] = useState(false);
  const [ask, confirm] = useState<{
    message: string;
    action: () => Promise<void>;
  }>();
  const room = ed.room;
  const login = api?.login;
  const teams = login?.teams ?? [],
    boards = login?.boards ?? [];
  const team = teams.find((v) => v.id === scope);
  const entry = boards.find((v) => v.id === scope);
  const admin = team?.role === "owner" || team?.role === "admin";
  const manager = admin || entry?.role === "owner";
  const source = offer ? ed.dialogBoard : !room ? ed.board : undefined;
  const close = () => {
    ed.dialog = "";
    ed.redraw();
  };
  const teamBoards = boards.filter((b) => b.team === scope);
  const isSelf = (device: string) =>
    !!login?.device && device.startsWith(login.device);
  async function run(fn: () => Promise<void>) {
    working(true);
    warn("");
    confirm(undefined);
    try {
      await fn();
      disconnected(false);
    } catch (e) {
      if (e instanceof Error && e.message === "network") disconnected(true);
      warn(reason(e));
    } finally {
      working(false);
    }
  }
  async function refresh(next: Connection, id = scope) {
    const catalog = await next.call<Catalog>("list");
    if (!catalog.teams) for (const b of catalog.boards) b.direct = b.role;
    Object.assign(next.login!, catalog);
    const group = catalog.teams?.find((v) => v.id === id);
    const b = catalog.boards.find((v) => v.id === id);
    if (group || b?.role === "owner")
      details(
        await next.call<Details>(
          "manage",
          group ? { team: id } : { board: id },
        ),
      );
    else details(undefined);
    if (id && !group && !b) {
      setScope("");
      select("boards");
      warn(t("Доступ отозван"));
    }
  }
  function navigate(id = "", page = "boards") {
    setScope(id);
    select(page);
    ticket("");
    welcome(false);
    details(undefined);
    search("");
    filterBy("all");
    destination("");
    rename("");
    if (api) void run(() => refresh(api, id));
  }
  async function connect() {
    let url = origin,
      value = code.trim();
    if (!value && url.includes("#")) [url, value] = url.split("#");
    if (value.includes("#")) [url, value] = value.split("#");
    else if (!manual) throw Error("invalid");
    if (value && !name.trim()) throw Error("invalid");
    const next = new Connection(url);
    await ed.room?.flush();
    const session = await next.connect(name, value);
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
    alias(session.name);
    show(false);
    welcome(false);
    filterBy("all");
    search("");
    destination("");
    rename("");
    select("boards");
    setScope(session.joinedTeam || "");
    details(undefined);
    ticket("");
    const joined = session.boards.find((b) => b.id === session.joined);
    if (joined && !offer) await openRoom(ed, next, joined);
    else await refresh(next, session.joinedTeam || "");
  }
  useEffect(() => {
    if (connection) void run(() => refresh(connection!));
    else if (localStorage.getItem("jmiro-server")) void run(connect);
  }, []);
  async function manage(op: string, args: object = {}, go = scope) {
    await ed.room?.flush();
    const result = await api!.call<{ code?: string; id?: string }>(op, {
      ...(team ? { team: scope } : entry ? { board: scope } : {}),
      ...args,
    });
    if (op === "createTeam") {
      go = result.id!;
      welcome(true);
    }
    ticket(
      result.code
        ? op === "agentKey"
          ? result.code
          : api!.origin + "#" + result.code
        : "",
    );
    if (go !== scope) {
      if (op !== "createTeam") welcome(false);
      search("");
      filterBy("all");
      setScope(go);
      select("boards");
      details(undefined);
      rename("");
    }
    destination("");
    await refresh(api!, go);
    if (op === "restore") close();
    if (room && op === "deleteBoard" && room.board.id === scope)
      ed.switchBoard(ed.data.active);
  }
  const act = (op: string, args: object = {}, go = scope) =>
    void run(() => manage(op, args, go));
  const check = (message: string, action: () => Promise<void>) =>
    confirm({ message, action });
  async function create(copy: boolean) {
    await ed.room?.flush();
    const { id } = await api!.call<{ id: string }>("create", {
      team: team?.id,
      name: copy ? source!.name : title,
      icon: copy ? source!.icon : "📌",
    });
    await refresh(api!);
    const b = api!.login!.boards.find((b) => b.id === id)!;
    if (copy) {
      const blocks = await new Room(api!, b, ed).prepare(source!.blocks);
      const result = await api!.call<{
        conflict?: boolean;
        blocked?: string[];
      }>("sync", {
        board: id,
        rev: 0,
        epoch: 0,
        request: crypto.randomUUID(),
        blocks,
      });
      if (result.conflict || result.blocked) throw Error("pending");
    }
    await openRoom(ed, api!, b);
  }
  const changeTab = (id: string) => {
    select(id);
    ticket("");
    welcome(false);
    destination("");
    rename("");
    warn("");
  };
  const visible = (team ? teamBoards : boards).filter(
    (b) =>
      b.name.toLowerCase().includes(query.trim().toLowerCase()) &&
      (filter === "all" ||
        (filter === "mine"
          ? b.direct === "owner"
          : filter === "others"
            ? b.direct !== "owner"
            : b.team === filter)),
  );
  const copyMessage = t(
    "Оригинал останется на устройстве. Общая копия будет независимой, без синхронизации с оригиналом.",
  );
  const everyone = t(
    "Все участники и MCP-ключи команды получат доступ к доске.",
  );
  const status = offline
    ? t("Нет связи · просмотр")
    : room?.state === "connecting"
      ? t("Подключение…")
      : room?.state === "denied"
        ? t("Доступ отозван")
        : room?.state === "offline"
          ? t("Нет связи · просмотр")
          : room?.dirty
            ? t("Есть неподтверждённые правки")
            : busy
              ? t("Подключение…")
              : t("Подключено");
  const tabs = team
    ? ["boards", "members", "mcp", "settings"]
    : entry
      ? ["boards", ...(manager ? ["access", "mcp", "history"] : [])]
      : [];
  const names: Record<string, string> = {
    boards: entry ? t("О доске и доступе") : t("Доски"),
    members: t("Участники"),
    mcp: "MCP",
    settings: t("Настройки"),
    access: t("Доступ"),
    history: t("История"),
  };
  const page = tabs.includes(tab) || tab === "new" ? tab : "boards";
  const invite = manager && (
    <Invite team={!!team} submit={(args) => act("invite", args)} />
  );
  const warning = team
    ? t("Ключ даёт доступ ко всем текущим и будущим доскам команды")
    : t("Ключ даёт доступ только к этой доске");
  const accessPage = page === "access" || page === "members";

  function boardDetails() {
    if (!login || !entry || !api) return null;
    return (
      <>
        <small>
          {entry.direct && t("Напрямую") + " · " + role(entry.direct)}{" "}
          {entry.inherited &&
            t("Через команду") + " · " + role(entry.inherited)}
        </small>
        <button
          className="primary"
          onClick={() => void run(() => openRoom(ed, api, entry))}
        >
          {t("Открыть")}
          <ArrowRight />
        </button>
        {entry.direct === "owner" && !entry.team && login.teams && (
          <>
            <h4>{t("Добавить в команду")}</h4>
            {entry.pending ? (
              <section>
                <small>
                  {t("Ожидает согласования")} · {entry.pending}
                </small>
                <button onClick={() => act("withdraw")}>{t("Отозвать")}</button>
              </section>
            ) : (
              <>
                <input
                  placeholder={t("ID команды")}
                  list="teams"
                  value={target}
                  onChange={(e) => destination(e.target.value)}
                />
                <datalist id="teams">
                  {teams.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </datalist>
                <button
                  disabled={!target.trim()}
                  onClick={() =>
                    check(
                      everyone +
                        " " +
                        t(
                          "Если вы не управляете командой, потребуется согласование.",
                        ),
                      () =>
                        manage("propose", {
                          team: target.trim(),
                        }),
                    )
                  }
                >
                  {t("Добавить в команду")}
                </button>
              </>
            )}
          </>
        )}
        {login.teams &&
          (entry.team
            ? ["admin", "owner"].includes(entry.inherited || "")
            : manager) && (
            <button
              className="danger"
              onClick={() =>
                check(
                  entry.name +
                    " · " +
                    t("Удалить доску для всех участников вместе с историей?"),
                  () => manage("deleteBoard", {}, ""),
                )
              }
            >
              {t("Удалить доску")}
            </button>
          )}
      </>
    );
  }
  function catalogView() {
    if (!login || !api) return null;
    return (
      <>
        <section className="filters">
          <input
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder={t("Поиск по доскам")}
          />
          <select
            aria-label={t("Отбор досок")}
            value={filter}
            onChange={(e) => filterBy(e.target.value)}
          >
            <option value="all">{t("Все")}</option>
            <option value="mine">{t("Мои")}</option>
            <option value="others">{t("Доступные мне")}</option>
            {!team &&
              teams.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
          </select>
        </section>
        {visible.map((b) => (
          <div key={b.id} className="entry">
            <BoardIcon icon={b.icon} />
            <div>
              <b>{b.name}</b>
              <small>
                {b.teamName && b.teamName + " · "}
                {role(b.role)} ·{" "}
                {b.id === room?.board.id || offline ? status : t("На сервере")}
              </small>
            </div>
            <button
              title={t("Открыть")}
              onClick={() => void run(() => openRoom(ed, api, b))}
            >
              <ArrowRight />
            </button>
            <button
              title={t("Действия с доской")}
              onClick={() =>
                navigate(b.id, b.role === "owner" ? "access" : "boards")
              }
            >
              <Users />
            </button>
            {admin && (
              <button
                title={t("Убрать из команды")}
                onClick={() =>
                  check(
                    b.name +
                      " · " +
                      t(
                        "Прямой доступ сохранится. Участники и MCP-ключи команды потеряют доступ через команду.",
                      ),
                    () => manage("detach", { board: b.id }),
                  )
                }
              >
                <X />
              </button>
            )}
          </div>
        ))}
        {!visible.length && (
          <p>
            {query || filter !== "all"
              ? t("Доски не найдены")
              : t("Доступных досок пока нет")}
          </p>
        )}
        {(team ? team.role !== "viewer" : login.admin) && (
          <>
            <form
              className="createBoard"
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
            {source && (
              <button
                className={offer ? "primary" : ""}
                onClick={() =>
                  check(
                    source.name +
                      " · " +
                      copyMessage +
                      (team ? " " + everyone : ""),
                    () => create(true),
                  )
                }
              >
                <Copy />
                {t("Создать общую копию")} · {source.name}
              </button>
            )}
          </>
        )}
        {team && (
          <>
            <section>
              <select
                aria-label={t("Добавить существующую доску")}
                value={target}
                onChange={(e) => destination(e.target.value)}
              >
                <option value="">{t("Добавить существующую доску")}</option>
                {boards
                  .filter(
                    (b) =>
                      !b.team &&
                      (b.direct ?? (!login?.teams ? b.role : undefined)) ===
                        "owner",
                  )
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
              <button
                disabled={!target}
                onClick={() =>
                  check(
                    everyone +
                      (admin ? "" : " " + t("Потребуется согласование.")),
                    () =>
                      manage("propose", {
                        board: target,
                      }),
                  )
                }
              >
                <Plus />
              </button>
            </section>
            {info?.proposals?.map((b) => (
              <section key={b.id}>
                {b.name}
                <button
                  onClick={() =>
                    check(everyone, () => manage("approve", { board: b.id }))
                  }
                >
                  {t("Принять")}
                </button>
                <button onClick={() => act("reject", { board: b.id })}>
                  {t("Отклонить")}
                </button>
              </section>
            ))}
          </>
        )}
      </>
    );
  }
  function accessView() {
    if (!login || !info) return null;
    return (
      <>
        {info.tickets.map((v) => (
          <section key={v.id}>
            <small>
              {role(v.role)} × {v.uses} ·{" "}
              {new Date(v.expires).toLocaleString(
                document.documentElement.lang,
              )}
            </small>
            <button onClick={() => act("cancel", { id: v.id })}>
              {t("Отозвать")}
            </button>
          </section>
        ))}
        <h4>{t("Устройства")}</h4>
        {info.members.map((m) => (
          <section key={m.device}>
            <div>
              {m.name}
              <small>
                {" "}
                · {m.device.slice(0, 6)} · {role(m.role)}
                <br />
                {m.direct && t("Напрямую") + " · " + role(m.direct)}{" "}
                {m.inherited && t("Через команду") + " · " + role(m.inherited)}
              </small>
            </div>
            {team && admin && !isSelf(m.device) && m.role !== "owner" && (
              <select
                aria-label={t("Роль")}
                value={m.role}
                onChange={(e) =>
                  act("setRole", {
                    device: m.device,
                    role: e.target.value,
                  })
                }
              >
                <Roles team />
              </select>
            )}
            {(team
              ? admin && !isSelf(m.device) && m.role !== "owner"
              : login.teams
                ? !!m.direct && m.direct !== "owner"
                : m.role !== "owner") && (
              <button
                onClick={() =>
                  check(
                    m.name +
                      " · " +
                      t("Отозвать доступ?") +
                      (m.inherited
                        ? " " + t("Доступ через команду сохранится.")
                        : "") +
                      (m.retained?.length
                        ? " " +
                          t("Останется прямой доступ") +
                          " · " +
                          m.retained.join(", ")
                        : ""),
                    () =>
                      manage(team ? "removeMember" : "revoke", {
                        device: m.device,
                      }),
                  )
                }
              >
                {t("Отозвать")}
              </button>
            )}
          </section>
        ))}
      </>
    );
  }
  function keysView() {
    if (!login) return null;
    return (
      <>
        {" "}
        {manager ? (
          <>
            <p>
              {warning}.{" "}
              {login.teams
                ? t("Новые ключи действуют до отзыва.")
                : t("Доступ MCP на 30 дней")}
            </p>
            <KeyForm
              modern={!!login.teams}
              submit={(args) =>
                team
                  ? check(warning, () => manage("agentKey", args))
                  : act("agentKey", args)
              }
            />
          </>
        ) : (
          <p>{t("Ключами управляют владелец и администраторы.")}</p>
        )}
        {link && <Secret value={link} />}
        {info?.agents?.map((k) => (
          <section key={k.id}>
            <div>
              {k.name || "MCP"} · {role(k.role || "editor")} · {t("Активен")}
              <br />
              <small>
                {team ? t("Общая команда") : t("Доски")} ·{" "}
                {team?.name || entry?.name} ·{" "}
                {k.expires
                  ? new Date(k.expires).toLocaleString(
                      document.documentElement.lang,
                    )
                  : t("До отзыва")}
                <br />
                {k.created &&
                  t("Создан") +
                    " " +
                    new Date(k.created).toLocaleString(
                      document.documentElement.lang,
                    )}{" "}
                {k.used &&
                  " · " +
                    t("Последнее использование") +
                    " " +
                    new Date(k.used).toLocaleString(
                      document.documentElement.lang,
                    )}
              </small>
            </div>
            <button
              onClick={() =>
                check(t("Отозвать доступ?") + " " + (k.name || "MCP"), () =>
                  manage("revokeAgent", { id: k.id }),
                )
              }
            >
              {t("Отозвать")}
            </button>
          </section>
        ))}
      </>
    );
  }
  function teamSettings() {
    if (!team) return null;
    return (
      <>
        <small className="selectable">
          {t("ID команды")} · {team.id}
        </small>
        {admin && (
          <TeamForm
            initial={team}
            onSave={(values) => act("editTeam", values)}
          />
        )}
        {team.role === "owner" ? (
          <>
            <h4>{t("Передать владение")}</h4>
            <section>
              <select
                value={target}
                onChange={(e) => destination(e.target.value)}
              >
                <option value="">{t("Устройства")}</option>
                {info?.members
                  .filter((m) => m.role !== "owner")
                  .map((m) => (
                    <option key={m.device} value={m.device}>
                      {m.name} · {m.device.slice(0, 6)}
                    </option>
                  ))}
              </select>
              <button
                disabled={!target}
                onClick={() =>
                  check(t("Передать владение") + "?", () =>
                    manage("transfer", { device: target }),
                  )
                }
              >
                {t("Передать владение")}
              </button>
            </section>
            <button
              className="danger"
              onClick={() =>
                check(
                  t(
                    "Удалить команду? Доски останутся у владельцев. Командные приглашения, ключи и доступ перестанут действовать.",
                  ) +
                    " " +
                    teamBoards.map((b) => b.name).join(", "),
                  () => manage("deleteTeam", {}, ""),
                )
              }
            >
              {t("Удалить команду")}
            </button>
          </>
        ) : (
          <button
            className="danger"
            onClick={() =>
              check(
                t("Выйти из команды? Прямой доступ сохранится.") +
                  " " +
                  teamBoards
                    .filter((b) => b.direct)
                    .map((b) => b.name)
                    .join(", "),
                () => manage("leaveTeam", {}, ""),
              )
            }
          >
            {t("Выйти из команды")}
          </button>
        )}
      </>
    );
  }
  return (
    <div className="shade">
      <div
        role="dialog"
        aria-label={t("Совместная работа")}
        className={"panel dialog serverPanel" + (form ? "" : " collaboration")}
      >
        <div>
          <h3>
            <Users />
            {t("Совместная работа")}
          </h3>
          <button disabled={busy} onClick={close} title={t("Закрыть")}>
            <X />
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {busy && <progress />}
        {ask && (
          <div className="confirmBox" role="alertdialog">
            <div className="panel">
              <p>{ask.message}</p>
              <section>
                <button onClick={() => confirm(undefined)}>
                  {t("Отмена")}
                </button>
                <button
                  className="primary"
                  onClick={() => void run(ask.action)}
                >
                  {t("Подтвердить")}
                </button>
              </section>
            </div>
          </div>
        )}
        <fieldset disabled={busy || !!ask}>
          {form ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(connect);
              }}
            >
              {offer && <p>{copyMessage}</p>}
              <div className="tabs">
                <button
                  type="button"
                  className={!manual ? "chosen" : ""}
                  onClick={() => setManual(false)}
                >
                  {t("Подключиться по приглашению")}
                </button>
                <button
                  type="button"
                  className={manual ? "chosen" : ""}
                  onClick={() => setManual(true)}
                >
                  {t("Подключиться к серверу вручную")}
                </button>
              </div>
              {manual && (
                <input
                  aria-label={t("Сервер")}
                  value={origin}
                  onChange={(e) => address(e.target.value)}
                  placeholder="https://…"
                  autoCapitalize="none"
                />
              )}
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
              {manual && (
                <small>
                  {t("Для повторного входа достаточно адреса.")}{" "}
                  {origin.startsWith("http:") &&
                    t("HTTP подходит только для доверенной сети.")}
                </small>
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
            api &&
            login && (
              <div className="collabGrid">
                <nav>
                  <button
                    className={!scope && tab !== "new" ? "chosen" : ""}
                    onClick={() => navigate()}
                  >
                    <Server />
                    {t("Все доски")}
                  </button>
                  <h4>{t("Команды")}</h4>
                  {teams.map((v) => (
                    <button
                      key={v.id}
                      className={scope === v.id ? "chosen" : ""}
                      onClick={() => navigate(v.id)}
                    >
                      <BoardIcon icon={v.icon} />
                      {v.name}
                    </button>
                  ))}
                  {login.admin && login.teams && (
                    <button onClick={() => navigate("", "new")}>
                      <Plus />
                      {t("Создать команду")}
                    </button>
                  )}
                  <hr />
                  <small>
                    {login.name} · {api.origin}
                    <br />
                    {status}
                  </small>
                  {cursor}
                  <button
                    onClick={() => {
                      show(true);
                      ticket("");
                    }}
                  >
                    {t("Другой вход")}
                  </button>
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
                        onClick={() =>
                          room.dirty
                            ? check(
                                t("Есть неподтверждённые правки") +
                                  " · " +
                                  t("Выйти без сохранения") +
                                  "?",
                                async () => {
                                  room.stop();
                                  ed.room = undefined;
                                  ed.switchBoard(ed.data.active);
                                },
                              )
                            : ed.switchBoard(ed.data.active)
                        }
                      >
                        {t("Вернуться к локальной доске")}
                      </button>
                    </>
                  )}
                </nav>
                <article key={scope + page}>
                  {!login.teams && (
                    <small>
                      {t(
                        "Для команд и новых статусов обновите сервер до версии 1.2.18.",
                      )}
                    </small>
                  )}
                  {offer && source && (
                    <div className="copyNotice">
                      <strong>
                        <Copy />
                        {source.name}
                      </strong>
                      <p>{copyMessage}</p>
                      <button onClick={() => share(false)}>
                        {t("Отмена")}
                      </button>
                    </div>
                  )}
                  {page === "new" ? (
                    <TeamForm onSave={(values) => act("createTeam", values)} />
                  ) : (
                    <>
                      <strong className="scopeTitle">
                        {team || entry ? (
                          <>
                            <BoardIcon icon={(team || entry)!.icon} />
                            {(team || entry)!.name}
                            <small>
                              {team ? t("Общая команда") : entry?.teamName} ·{" "}
                              {role((team || entry)!.role)}
                            </small>
                          </>
                        ) : (
                          t("Все доски")
                        )}
                      </strong>
                      {!!tabs.length && (
                        <div className="tabs">
                          {tabs.map((id) => (
                            <button
                              key={id}
                              className={id === page ? "chosen" : ""}
                              onClick={() => changeTab(id)}
                            >
                              {names[id]}
                            </button>
                          ))}
                        </div>
                      )}
                      {created && (
                        <section>
                          <button
                            className="primary"
                            onClick={() => changeTab("members")}
                          >
                            {t("Пригласить участников")}
                          </button>
                          <button onClick={() => changeTab("boards")}>
                            {t("Добавить доски")}
                          </button>
                        </section>
                      )}

                      {page === "boards" &&
                        (entry ? boardDetails() : catalogView())}
                      {accessPage && (
                        <>
                          {invite}
                          {link && <Secret value={link} />}
                          {accessView()}
                        </>
                      )}
                      {page === "mcp" && keysView()}
                      {page === "history" && info && (
                        <>
                          <button
                            className="primary"
                            onClick={() => act("checkpoint")}
                          >
                            <History />
                            {t("Создать снимок")}
                          </button>
                          {info.history.map((v) => (
                            <section key={v.rev}>
                              <small>
                                #{v.rev} ·{" "}
                                {new Date(v.time).toLocaleString(
                                  document.documentElement.lang,
                                )}{" "}
                                {v.manual ? "★" : ""}
                              </small>
                              <button
                                onClick={() =>
                                  check(
                                    t("Восстановить") + " #" + v.rev + "?",
                                    () => manage("restore", { rev: v.rev }),
                                  )
                                }
                              >
                                {t("Восстановить")}
                              </button>
                            </section>
                          ))}
                        </>
                      )}

                      {page === "settings" && teamSettings()}
                    </>
                  )}
                </article>
              </div>
            )
          )}
        </fieldset>
      </div>
    </div>
  );
}
function Roles({ team = false }: { team?: boolean }) {
  return (
    <>
      <option value="editor">{role("editor")}</option>
      <option value="viewer">{role("viewer")}</option>
      {team && <option value="admin">{role("admin")}</option>}
    </>
  );
}
function Invite({
  team,
  submit,
}: {
  team: boolean;
  submit: (value: object) => void;
}) {
  const [access, choose] = useState("editor"),
    [hours, duration] = useState(24),
    [uses, count] = useState(1);
  return (
    <>
      <section>
        <select
          aria-label={t("Роль")}
          value={access}
          onChange={(e) => choose(e.target.value)}
        >
          <Roles team={team} />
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
        <button
          className="primary"
          onClick={() => submit({ role: access, hours, uses })}
        >
          {t("Пригласить")}
        </button>
      </section>
      {connection &&
        ["127.0.0.1", "localhost", "[::1]"].includes(
          new URL(connection.origin).hostname,
        ) && (
          <small>
            {t(
              "Адрес этого устройства. Для других устройств подключитесь по адресу сервера в сети.",
            )}
          </small>
        )}
    </>
  );
}
function KeyForm({
  modern,
  submit,
}: {
  modern: boolean;
  submit: (args: object) => void;
}) {
  const [name, rename] = useState(""),
    [access, choose] = useState("viewer");
  return (
    <section>
      {modern && (
        <>
          <input
            value={name}
            onChange={(e) => rename(e.target.value)}
            placeholder={t("Название ключа")}
            maxLength={80}
          />
          <select
            aria-label={t("Роль")}
            value={access}
            onChange={(e) => choose(e.target.value)}
          >
            <Roles />
          </select>
        </>
      )}
      <button
        className="primary"
        disabled={modern && !name.trim()}
        onClick={() => submit(modern ? { name, role: access } : {})}
      >
        {t("Выдать ключ MCP")}
      </button>
    </section>
  );
}
function TeamForm({
  initial,
  onSave,
}: {
  initial?: { name: string; icon: string };
  onSave: (values: object) => void;
}) {
  const [name, rename] = useState(initial?.name || ""),
    [icon, choose] = useState(initial?.icon || "👥");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ name, icon });
      }}
    >
      <h4>{t("Общая команда")}</h4>
      <input
        maxLength={150}
        value={name}
        placeholder={t("Название команды")}
        onChange={(e) => rename(e.target.value)}
      />
      <div className="teamIcons">
        {boardEmoji.map((i) => (
          <button
            type="button"
            className={icon === i ? "chosen" : ""}
            key={i}
            title={i}
            onClick={() => choose(i)}
          >
            <BoardIcon icon={i} />
          </button>
        ))}
      </div>
      <button className="primary" disabled={!name.trim()}>
        {initial ? t("Сохранить") : t("Создать команду")}
      </button>
    </form>
  );
}
function Secret({ value }: { value: string }) {
  const [copied, mark] = useState("");
  return (
    <>
      {value.startsWith("jm_") && <small>{t("Скопируйте ключ сейчас")}</small>}
      <section>
        <input readOnly value={value} onFocus={(e) => e.target.select()} />
        <button
          title={t("Копировать")}
          onClick={async () => {
            if (window.JmiroAndroid) window.JmiroAndroid.copy(value);
            else
              try {
                await navigator.clipboard.writeText(value);
              } catch {
                document
                  .querySelector<HTMLInputElement>(
                    ".serverPanel input[readonly]",
                  )!
                  .select();
                if (!document.execCommand("copy")) return;
              }
            mark(value);
          }}
        >
          {copied === value ? <Check /> : <Copy />}
        </button>
      </section>
    </>
  );
}
