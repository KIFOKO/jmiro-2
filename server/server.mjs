// Node 24, no external services or dependencies. One process per data directory.
import { agentCall, statuses } from "./agent.mjs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import {
  createHash,
  createPublicKey,
  randomBytes,
  randomUUID,
  verify,
} from "node:crypto";
import {
  mkdirSync,
  existsSync,
  writeFileSync,
  readFileSync,
  renameSync,
  unlinkSync,
  readdirSync,
  statSync,
  openSync,
  readSync,
  closeSync,
} from "node:fs";
import { resolve, join } from "node:path";

process.umask(0o077);
const root = resolve(process.env.JMIRO_DATA || "jmiro-data");
const files = join(root, "files"),
  copies = join(root, "backups");
for (const dir of [files, copies]) mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(join(root, "boards.sqlite"));
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA synchronous=FULL;
CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, name TEXT, admin INTEGER);
CREATE TABLE IF NOT EXISTS boards(id TEXT PRIMARY KEY, name TEXT, icon TEXT, rev INTEGER, epoch INTEGER, blocks TEXT);
CREATE TABLE IF NOT EXISTS access(board TEXT, device TEXT, role TEXT, PRIMARY KEY(board,device));
CREATE TABLE IF NOT EXISTS invites(id TEXT PRIMARY KEY, hash TEXT UNIQUE, board TEXT, role TEXT, expires INTEGER, uses INTEGER);
CREATE TABLE IF NOT EXISTS history(board TEXT, rev INTEGER, time INTEGER, manual INTEGER, blocks TEXT, PRIMARY KEY(board,rev));
CREATE TABLE IF NOT EXISTS assets(board TEXT, hash TEXT, mime TEXT, PRIMARY KEY(board,hash));
CREATE TABLE IF NOT EXISTS agents(id TEXT PRIMARY KEY, board TEXT, hash TEXT UNIQUE, expires INTEGER);
CREATE TABLE IF NOT EXISTS receipts(board TEXT, device TEXT, request TEXT, PRIMARY KEY(board,device));
`);
const run = (sql, ...args) => db.prepare(sql).run(...args);
const get = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = fn();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
const secret = () => randomBytes(32).toString("base64url");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const day = 86400000;
function check(value, error = "invalid") {
  if (!value) throw new Error(error);
}
function invite(board, role, hours = 24, uses = 1) {
  const code = secret();
  run(
    "INSERT INTO invites VALUES(?,?,?,?,?,?)",
    randomUUID(),
    hash(code),
    board,
    role,
    Date.now() + hours * 3600000,
    uses,
  );
  return { code };
}
function backup(now = new Date()) {
  if (!get("SELECT id FROM boards LIMIT 1")) return;
  const path = join(copies, now.toISOString().slice(0, 10) + ".sqlite");
  if (existsSync(path)) return;
  const tmp = path + ".tmp";
  if (existsSync(tmp)) unlinkSync(tmp);
  run("VACUUM INTO ?", tmp);
  renameSync(tmp, path);
  const keep = Number(process.env.JMIRO_BACKUPS || 30);
  if (Number.isInteger(keep) && keep > 0) {
    for (const f of readdirSync(copies)
      .filter((f) => /^\d{4}-\d\d-\d\d\.sqlite$/.test(f))
      .sort()
      .slice(0, -keep))
      unlinkSync(join(copies, f));
  }
}
if (process.argv.includes("--backup")) {
  backup();
  process.exit(0);
}
const challenges = new Map(),
  sessions = new Map(),
  presence = new Map(),
  reactions = new Map(),
  limits = new Map(),
  uploads = new Map();
function cleanup() {
  const now = Date.now();
  for (const map of [
    sessions,
    challenges,
    presence,
    reactions,
    limits,
    uploads,
  ])
    for (const [key, value] of map) if (value.expires <= now) map.delete(key);
  run("DELETE FROM agents WHERE expires<=?", now);
  run("DELETE FROM invites WHERE expires<=?", now);
}
function maintenance() {
  try {
    backup();
    for (const name of readdirSync(files))
      if (
        name.endsWith(".part") &&
        statSync(join(files, name)).mtimeMs < Date.now() - day
      )
        unlinkSync(join(files, name));
  } catch {
    console.error("Maintenance failed. Check free space and permissions.");
  }
}
setInterval(cleanup, 10000).unref();
setInterval(maintenance, 60000).unref();
const list = (device) =>
  all(
    "SELECT id,name,icon,role FROM boards JOIN access ON id=board WHERE device=?",
    device,
  );
function login(p) {
  const challenge = challenges.get(p.nonce);
  challenges.delete(p.nonce);
  check(
    challenge?.expires > Date.now() &&
      typeof p.key === "string" &&
      p.key.length < 200,
    "auth",
  );
  const key = createPublicKey({
    key: Buffer.from(p.key, "base64"),
    format: "der",
    type: "spki",
  });
  const device = hash(key.export({ format: "der", type: "spki" }));
  check(
    key.asymmetricKeyDetails?.namedCurve === "prime256v1" &&
      verify(
        "sha256",
        Buffer.from("Jmiro 2 " + p.nonce),
        { key, dsaEncoding: "ieee-p1363" },
        Buffer.from(p.signature, "base64"),
      ),
    "auth",
  );
  let member = get("SELECT * FROM devices WHERE id=?", device);
  let joined;
  if (p.code) {
    const ticket = get(
      "SELECT * FROM invites WHERE hash=? AND expires>?",
      hash(p.code),
      Date.now(),
    );
    check(ticket, "invite");
    check(typeof p.name === "string" && p.name.trim() && p.name.length <= 60);
    transaction(() => {
      run(
        "INSERT INTO devices VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name",
        device,
        p.name.trim(),
        0,
      );
      if (ticket.role === "admin") {
        // A console recovery code transfers ownership and invalidates the old administrator.
        run(
          "DELETE FROM access WHERE device=? AND board IN (SELECT board FROM access WHERE role='owner')",
          device,
        );
        run("UPDATE access SET device=? WHERE role='owner'", device);
        run("UPDATE devices SET admin=(id=?)", device);
      } else {
        joined = ticket.board;
        check(
          !get(
            "SELECT 1 FROM access WHERE board=? AND device=? AND role='owner'",
            joined,
            device,
          ),
          "invite",
        );
        run(
          "INSERT OR REPLACE INTO access VALUES(?,?,?)",
          joined,
          device,
          ticket.role,
        );
      }
      if (ticket.uses === 1) run("DELETE FROM invites WHERE id=?", ticket.id);
      else run("UPDATE invites SET uses=uses-1 WHERE id=?", ticket.id);
    });
    member = get("SELECT * FROM devices WHERE id=?", device);
  }
  check(member, "invite");
  const token = secret();
  sessions.set(token, { device, expires: Date.now() + day });
  return {
    token,
    device: device.slice(0, 16),
    admin: !!member.admin,
    name: member.name,
    boards: list(device),
    joined,
  };
}
const kinds = new Set(
  "text sticky task group comment emoji image gif audio video pdf slides model link rect ellipse diamond triangle line arrow draw".split(
    " ",
  ),
);
function validate(board, blocks) {
  check(Array.isArray(blocks) && blocks.length <= 20000);
  const ids = new Set();
  const data = JSON.stringify(blocks);
  check(Buffer.byteLength(data) <= 8 * 1024 * 1024, "size");
  for (const b of blocks) {
    check(
      typeof b.id === "string" &&
        b.id.length &&
        b.id.length <= 100 &&
        !ids.has(b.id) &&
        kinds.has(b.kind),
    );
    ids.add(b.id);
    check(
      [b.x, b.y, b.w, b.h].every(
        (n) => Number.isFinite(n) && Math.abs(n) < 1e8,
      ),
    );
    for (const key of [
      "text",
      "author",
      "assignee",
      "createdAt",
      "closedBy",
      "result",
      "resultVersion",
      "description",
      "path",
      "color",
      "font",
      "viewBox",
    ])
      check(b[key] == null || typeof b[key] === "string");
    if (b.kind === "task") check(statuses.includes(b.status));
    if (b.reactions != null) {
      check(typeof b.reactions === "object" && !Array.isArray(b.reactions));
      for (const [emoji, users] of Object.entries(b.reactions)) {
        check(
          ["👍", "❤️", "🔥", "👀", "🎉", "😂", "✅", "🤔", "👏", "💡"].includes(
            emoji,
          ) &&
            Array.isArray(users) &&
            users.every(validId),
        );
      }
    }
    if (b.kind === "link") {
      const u = new URL(b.url);
      check(
        ["http:", "https:"].includes(u.protocol) && !u.username && !u.password,
      );
    }
    for (const pin of [b.from, b.to, b.anchor, ...(b.bends ?? [])])
      if (pin)
        check(
          Number.isFinite(pin.x) &&
            Number.isFinite(pin.y) &&
            (pin.index == null ||
              (Number.isInteger(pin.index) && pin.index >= 0 && pin.index < 8)),
        );
    if (["line", "arrow"].includes(b.kind)) check(b.from && b.to);
    if (b.marks)
      for (const marks of Object.values(b.marks))
        check(
          Array.isArray(marks) &&
            marks.every(
              (m) =>
                typeof m.path === "string" &&
                (!m.cuts || Array.isArray(m.cuts)),
            ),
        );
    check(
      !b.cuts ||
        (Array.isArray(b.cuts) &&
          b.cuts.every((c) => typeof c.path === "string")),
    );
    for (const key of [b.src, b.thumb])
      if (key != null) {
        if (
          ["./kirkjufell.webp", "./puffin.webp", "./aurora.webp"].includes(key)
        )
          continue;
        check(
          typeof key === "string" &&
            key.startsWith("remote:" + board + ":") &&
            get(
              "SELECT 1 FROM assets WHERE board=? AND hash=?",
              board,
              key.split(":")[2],
            ),
          "file",
        );
      }
  }
  return data;
}
const reactionValues = new Set(["👍", "❤️", "🔥", "🤯", "🎉", "👋"]);
const validId = (id) =>
  typeof id === "string" && id.length > 0 && id.length <= 100;
const validStroke = (s) =>
  s &&
  validId(s.id) &&
  typeof s.path === "string" &&
  s.path.length <= 48000 &&
  Number.isFinite(s.stroke) &&
  s.stroke > 0 &&
  s.stroke <= 500;
function updatePresence(p, device, role, epoch, locked, now) {
  const { board, x, y } = p;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const previous = presence.get(device);
  const editing = role !== "viewer" && p.epoch === epoch;
  const locks =
    editing && Array.isArray(p.locks)
      ? [
          ...new Set(
            p.locks
              .slice(0, 20000)
              .filter((id) => validId(id) && !locked.has(id)),
          ),
        ]
      : [];
  let preview;
  if (editing) {
    if (
      p.preview === undefined &&
      previous?.board === board &&
      previous.epoch === epoch
    )
      preview = previous.preview;
    else if (
      p.preview &&
      Array.isArray(p.preview.blocks) &&
      Buffer.byteLength(JSON.stringify(p.preview)) <= 480 * 1024
    ) {
      try {
        validate(board, p.preview.blocks);
        const pencil = p.preview.pencil;
        preview = {
          blocks: p.preview.blocks,
          pencil:
            validStroke(pencil) &&
            typeof pencil.color === "string" &&
            pencil.color.length <= 40
              ? pencil
              : undefined,
        };
      } catch {
        // A transient preview can refer to an attachment still being uploaded.
      }
    }
    if (preview) {
      const held = new Set(locks);
      preview = {
        ...preview,
        blocks: preview.blocks.filter((b) => held.has(b.id)),
      };
    }
  }
  const laser =
    editing && Array.isArray(p.laser)
      ? p.laser
          .slice(0, 4)
          .filter(validStroke)
          .map(({ id, path, stroke, fading }) => ({
            id,
            path,
            stroke,
            fading: fading === true,
          }))
      : [];
  presence.set(device, {
    board,
    epoch,
    x,
    y,
    locks,
    color:
      typeof p.color === "string" && /^#[a-f0-9]{6}$/i.test(p.color)
        ? p.color
        : undefined,
    preview,
    laser,
    expires: now + 3000,
    name:
      previous?.name ?? get("SELECT name FROM devices WHERE id=?", device).name,
  });
  if (Array.isArray(p.reactions)) {
    const previous = reactions.get(device);
    const events =
      previous?.events.filter((event) => event.expires > now) ?? [];
    for (const event of p.reactions.slice(0, 16))
      if (
        event &&
        validId(event.id) &&
        reactionValues.has(event.value) &&
        !events.some(({ id }) => id === event.id)
      )
        events.push({
          id: event.id,
          value: event.value,
          board,
          expires: now + 3000,
        });
    reactions.set(device, { events: events.slice(-16), expires: now + 3000 });
  }
}
const maxFile = 25 * 1024 * 1024,
  chunk = 512 * 1024;
function upload(p, device) {
  let state = uploads.get(p.upload);
  if (!p.upload) {
    check(uploads.size < 128, "busy");
    const id = randomUUID();
    state = {
      id,
      device,
      board: p.board,
      path: join(files, id + ".part"),
      size: 0,
      digest: createHash("sha256"),
    };
    uploads.set(id, state);
  }
  check(
    state?.device === device &&
      state.board === p.board &&
      p.offset === state.size,
  );
  const data = Buffer.from(p.content, "base64");
  check(data.length <= chunk && state.size + data.length <= maxFile, "size");
  writeFileSync(state.path, data, { flag: state.size ? "a" : "wx" });
  state.digest.update(data);
  state.size += data.length;
  state.expires = Date.now() + 300000;
  if (!p.done) return { upload: state.id };
  uploads.delete(state.id);
  const digest = state.digest.digest("hex"),
    dest = join(files, digest);
  if (existsSync(dest)) unlinkSync(state.path);
  else renameSync(state.path, dest);
  const mime =
    typeof p.mime === "string" && /^[\w.+-]+\/[\w.+-]{1,100}$/.test(p.mime)
      ? p.mime
      : "application/octet-stream";
  run("INSERT OR IGNORE INTO assets VALUES(?,?,?)", p.board, digest, mime);
  return { key: "remote:" + p.board + ":" + digest };
}
function download(p) {
  check(
    /^[0-9a-f]{64}$/.test(p.hash) &&
      Number.isSafeInteger(p.offset) &&
      p.offset >= 0,
  );
  const asset = get(
    "SELECT mime FROM assets WHERE board=? AND hash=?",
    p.board,
    p.hash,
  );
  check(asset, "file");
  const path = join(files, p.hash),
    size = statSync(path).size;
  check(p.offset <= size);
  const buf = Buffer.alloc(Math.min(chunk, size - p.offset)),
    fd = openSync(path, "r");
  try {
    check(readSync(fd, buf, 0, buf.length, p.offset) === buf.length, "file");
  } finally {
    closeSync(fd);
  }
  return { mime: asset.mime, content: buf.toString("base64"), size };
}
function snapshot(board, manual) {
  run(
    "INSERT INTO history SELECT id,rev,?,?,blocks FROM boards WHERE id=? ON CONFLICT(board,rev) DO UPDATE SET manual=max(manual,excluded.manual)",
    Date.now(),
    manual,
    board,
  );
  run(
    "DELETE FROM history WHERE board=? AND manual=? AND rev NOT IN (SELECT rev FROM history WHERE board=? AND manual=? ORDER BY rev DESC LIMIT 50)",
    board,
    manual,
    board,
    manual,
  );
}
function action(p, token) {
  const { op, board } = p;
  if (op === "challenge") {
    check(challenges.size < 2048, "busy");
    const nonce = secret();
    challenges.set(nonce, { expires: Date.now() + 30000 });
    return { nonce };
  }
  if (op === "login") return login(p);
  if (op === "agent" || op === "agentUpload") {
    check(typeof token === "string" && token.startsWith("jm_"), "denied");
    const key = get(
      "SELECT id,board FROM agents WHERE hash=? AND expires>?",
      hash(token),
      Date.now(),
    );
    check(key && (!board || key.board === board), "denied");
    if (op === "agentUpload")
      return upload({ ...p, board: key.board }, "agent:" + key.id);
    const current = get("SELECT * FROM boards WHERE id=?", key.board);
    return agentCall(
      current,
      p.name,
      p.args,
      (id) =>
        [...presence.values()].some(
          (peer) =>
            peer.board === key.board &&
            peer.epoch === current.epoch &&
            peer.expires > Date.now() &&
            peer.locks.includes(id),
        ),
      (blocks) =>
        transaction(() => {
          const body = validate(key.board, blocks);
          snapshot(key.board, 0);
          run(
            "UPDATE boards SET rev=rev+1,blocks=? WHERE id=?",
            body,
            key.board,
          );
        }),
    );
  }
  const session = sessions.get(token);
  check(session?.expires > Date.now(), "auth");
  const { device } = session;
  if (op === "list") return { boards: list(device) };
  if (op === "create") {
    check(get("SELECT admin FROM devices WHERE id=?", device)?.admin, "denied");
    check(typeof p.name === "string" && p.name.trim() && p.name.length <= 150);
    check(typeof p.icon === "string" && p.icon.length <= 40);
    const id = randomUUID();
    transaction(() => {
      run(
        "INSERT INTO boards VALUES(?,?,?,0,0,'[]')",
        id,
        p.name.trim(),
        p.icon,
      );
      run("INSERT INTO access VALUES(?,?,'owner')", id, device);
    });
    return { id };
  }
  const role = get(
    "SELECT role FROM access WHERE board=? AND device=?",
    board,
    device,
  )?.role;
  check(role, "denied");
  if (op === "download") return download(p);
  if (op === "leave") {
    if (presence.get(device)?.board === board) presence.delete(device);
    return {};
  }
  if (op === "sync") {
    const current = get("SELECT rev,epoch FROM boards WHERE id=?", board);
    const now = Date.now();
    const others = [...presence].filter(
      ([id, peer]) =>
        id !== device && peer.board === board && peer.expires > now,
    );
    const locked = new Set(
      others.flatMap(([, peer]) =>
        peer.epoch === current.epoch ? peer.locks : [],
      ),
    );
    if (p.blocks !== undefined) {
      check(role !== "viewer", "denied");
      check(typeof p.request === "string" && p.request.length <= 64);
      const seen =
        get(
          "SELECT request FROM receipts WHERE board=? AND device=?",
          board,
          device,
        )?.request === p.request;
      if (!seen && current.rev === p.rev && current.epoch === p.epoch) {
        const body = validate(board, p.blocks);
        if (locked.size) {
          const before = new Map(
            JSON.parse(
              get("SELECT blocks FROM boards WHERE id=?", board).blocks,
            )
              .filter((b) => locked.has(b.id))
              .map((b) => [b.id, JSON.stringify(b)]),
          );
          const after = new Map(
            p.blocks
              .filter((b) => locked.has(b.id))
              .map((b) => [b.id, JSON.stringify(b)]),
          );
          const blocked = [...locked].filter(
            (id) => before.get(id) !== after.get(id),
          );
          if (blocked.length) current.blocked = blocked;
        }
        if (!current.blocked) {
          transaction(() => {
            const last = get(
              "SELECT max(time) AS time FROM history WHERE board=?",
              board,
            );
            if (!last.time || last.time < Date.now() - 60000)
              snapshot(board, 0);
            run("UPDATE boards SET rev=rev+1,blocks=? WHERE id=?", body, board);
            run(
              "INSERT OR REPLACE INTO receipts VALUES(?,?,?)",
              board,
              device,
              p.request,
            );
          });
          current.rev++;
        }
      } else if (!seen) current.conflict = true;
    }
    updatePresence(p, device, role, current.epoch, locked, now);
    const peers = others.map(
      ([id, { name, color, x, y, epoch, locks, preview, laser }]) =>
        epoch === current.epoch
          ? { id: id.slice(0, 8), name, color, x, y, locks, preview, laser }
          : { id: id.slice(0, 8), name, color, x, y },
    );
    const bursts = [];
    for (const [id, { events }] of reactions)
      if (id !== device)
        for (const event of events)
          if (event.board === board && event.expires > now)
            bursts.push({ id: id.slice(0, 8) + event.id, value: event.value });
    const changed =
      current.conflict ||
      current.blocked ||
      current.rev !== p.rev + (p.blocks ? 1 : 0);
    return {
      ...current,
      role,
      peers,
      reactions: bursts,
      blocks: changed
        ? JSON.parse(get("SELECT blocks FROM boards WHERE id=?", board).blocks)
        : undefined,
    };
  }
  check(role !== "viewer", "denied");
  if (op === "upload") return upload(p, device);
  check(role === "owner", "denied");
  switch (op) {
    case "agentKey": {
      const code = "jm_" + secret();
      run(
        "INSERT INTO agents VALUES(?,?,?,?)",
        randomUUID(),
        board,
        hash(code),
        Date.now() + 30 * day,
      );
      return { code };
    }
    case "revokeAgent":
      run("DELETE FROM agents WHERE board=? AND id=?", board, p.id);
      return {};
    case "manage":
      return {
        agents: all(
          "SELECT id,expires FROM agents WHERE board=? AND expires>?",
          board,
          Date.now(),
        ),
        members: all(
          "SELECT device,name,role FROM access JOIN devices ON device=id WHERE board=?",
          board,
        ),
        tickets: all(
          "SELECT id,role,uses,expires FROM invites WHERE board=? AND expires>?",
          board,
          Date.now(),
        ),
        history: all(
          "SELECT time,rev,manual FROM history WHERE board=? ORDER BY rev DESC",
          board,
        ),
      };
    case "invite":
      check(
        ["viewer", "editor"].includes(p.role) &&
          [1, 24, 168].includes(p.hours) &&
          Number.isInteger(p.uses) &&
          p.uses >= 1 &&
          p.uses <= 10,
      );
      return invite(board, p.role, p.hours, p.uses);
    case "cancel":
      run("DELETE FROM invites WHERE board=? AND id=?", board, p.id);
      return {};
    case "revoke":
      run(
        "DELETE FROM access WHERE board=? AND device=? AND role!='owner'",
        board,
        p.device,
      );
      if (presence.get(p.device)?.board === board) presence.delete(p.device);
      return {};
    case "checkpoint":
      snapshot(board, 1);
      return {};
    case "restore":
      return transaction(() => {
        const old = get(
          "SELECT blocks FROM history WHERE board=? AND rev=?",
          board,
          p.rev,
        );
        check(old);
        snapshot(board, 1);
        run(
          "UPDATE boards SET rev=rev+1,epoch=epoch+1,blocks=? WHERE id=?",
          old.blocks,
          board,
        );
        return {};
      });
    default:
      throw Error("invalid");
  }
}
const server = createServer(
  { requestTimeout: 30000, headersTimeout: 10000 },
  async (req, res) => {
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    try {
      check(
        req.method === "POST" &&
          req.url === "/jmiro" &&
          !req.headers.origin &&
          req.headers["x-jmiro"] === "1",
        "denied",
      );
      const ip = req.socket.remoteAddress,
        now = Date.now();
      let rate = limits.get(ip);
      if (!rate || rate.expires < now) {
        rate = { count: 0, expires: now + 1000 };
        limits.set(ip, rate);
      }
      check(++rate.count <= 300, "busy");
      const token = req.headers.authorization?.slice(7);
      const length = Number(req.headers["content-length"]);
      check(
        length > 0 &&
          length <=
            (sessions.has(token)
              ? 9 * 1024 * 1024
              : token?.startsWith("jm_")
                ? 800 * 1024
                : 4096),
        "size",
      );
      const parts = [];
      for await (const part of req) parts.push(part);
      const value = action(JSON.parse(Buffer.concat(parts)), token);
      res.end(JSON.stringify(value));
    } catch (e) {
      const code = [
        "denied",
        "stale",
        "locked",
        "closed",
        "missing",
        "auth",
        "invite",
        "invalid",
        "size",
        "busy",
        "file",
      ].includes(e.message)
        ? e.message
        : "invalid";
      res.writeHead(
        { denied: 403, auth: 401, size: 413, busy: 429 }[code] || 400,
      );
      res.end(JSON.stringify({ error: code }));
    }
  },
);
server.maxConnections = 128;
server.listen(
  Number(process.env.PORT ?? 8787),
  process.env.HOST || "127.0.0.1",
  () => {
    console.log("Jmiro port", server.address().port);
    if (
      !get("SELECT 1 FROM devices WHERE admin=1") ||
      process.argv.includes("--recover")
    ) {
      run("DELETE FROM invites WHERE role='admin'");
      console.log("Admin code:", invite(null, "admin").code);
    }
    maintenance();
  },
);
