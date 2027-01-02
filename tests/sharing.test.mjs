import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdtemp, rm, readdir, stat, copyFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createInterface } from "node:readline";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { rebase } from "../src/merge.ts";

async function start(t, dir, port = 0) {
  const child = spawn(process.execPath, ["server/server.mjs"], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      JMIRO_DATA: dir,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => stop(child));
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  const origin =
    "http://127.0.0.1:" + (await lines.next()).value.split(" ").pop();
  return {
    child,
    origin,
    code: async () => (await lines.next()).value.split(" ").pop(),
  };
}
async function stop(child) {
  if (child.exitCode === null && !child.killed) {
    child.kill();
    await once(child, "exit");
  }
}
async function setup(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "jmiro-network-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, ...(await start(t, dir)) };
}

function device(origin) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  let token = "";
  async function call(op, values = {}, headers = {}) {
    const response = await fetch(origin + "/jmiro", {
      method: "POST",
      headers: { "x-jmiro": "1", authorization: "Bearer " + token, ...headers },
      body: JSON.stringify({ op, ...values }),
    });
    return response.json();
  }
  return {
    call,
    async login(code, inviteDetails = false) {
      const { nonce } = await call("challenge");
      const signature = sign("sha256", Buffer.from("Jmiro 2 " + nonce), {
        key: privateKey,
        dsaEncoding: "ieee-p1363",
      }).toString("base64");
      const result = await call("login", {
        nonce,
        signature,
        inviteDetails,
        key: publicKey
          .export({ format: "der", type: "spki" })
          .toString("base64"),
        name: "test",
        code,
      });
      token = result.token;
      return result;
    },
  };
}
test("Доступ, граница 25 МБ, один экземпляр файла, восстановление из суточной копии", async (t) => {
  const { dir, child, origin, code } = await setup(t);
  const owner = device(origin),
    viewer = device(origin),
    other = device(origin);
  const first = await code();
  assert.ok((await owner.login(first)).admin);
  assert.equal((await other.login(first)).error, "invite");
  assert.equal(
    (await owner.call("challenge", {}, { Origin: "https://example.net" }))
      .error,
    "denied",
  );
  const { id: board } = await owner.call("create", {
    name: "board",
    icon: "📌",
  });
  const { id: privateBoard } = await owner.call("create", {
    name: "private",
    icon: "⭐",
  });
  const invite = () =>
    owner.call("invite", { board, role: "viewer", hours: 1, uses: 1 });
  const ticket = await invite();
  assert.equal((await viewer.login(ticket.code)).joined, board);
  assert.equal((await other.login(ticket.code)).error, "invite");
  assert.equal(
    (await viewer.call("sync", { board: privateBoard })).error,
    "denied",
  );
  for (const op of [
    "sync",
    "manage",
    "invite",
    "upload",
    "restore",
    "checkpoint",
    "revoke",
  ])
    assert.equal(
      (await viewer.call(op, { board, blocks: [] })).error,
      "denied",
    );
  let upload;
  const content = Buffer.alloc(512 * 1024, 65).toString("base64");
  const chunk = (offset, done = false, data = content) =>
    owner.call("upload", {
      board,
      upload,
      offset,
      content: data,
      done,
      mime: "audio/wav",
    });
  for (let i = 0; i < 50; i++) {
    upload = (await chunk(i * 524288)).upload;
    assert.ok(upload);
  }
  assert.equal((await chunk(25 * 1024 * 1024, true, "AA==")).error, "size");
  const { key } = await chunk(25 * 1024 * 1024, true, "");
  const hash = key.split(":")[2];
  assert.equal(
    (await stat(path.join(dir, "files", hash))).size,
    25 * 1024 * 1024,
  );
  assert.equal(
    (await viewer.call("download", { board, hash, offset: 0 })).content,
    content,
  );
  assert.equal(
    (await owner.call("download", { board: privateBoard, hash, offset: 0 }))
      .error,
    "file",
  );
  for (let i = 0; i < 2; i++) {
    upload = undefined;
    assert.ok((await chunk(0, true)).key);
  }
  assert.equal((await readdir(path.join(dir, "files"))).length, 2);
  const blocks = [
    {
      id: "a",
      kind: "audio",
      src: key,
      x: 10,
      y: 15,
      w: 100,
      h: 100,
      text: "audio.wav",
    },
  ];
  const sync = { board, rev: 0, epoch: 0, request: randomUUID(), blocks };
  assert.equal((await owner.call("sync", sync)).rev, 1);
  assert.equal((await owner.call("sync", sync)).rev, 1);
  assert.ok(
    (await owner.call("sync", { ...sync, request: randomUUID() })).conflict,
  );
  const editorTicket = await owner.call("invite", {
    board,
    role: "editor",
    hours: 1,
    uses: 1,
  });
  assert.equal((await other.login(editorTicket.code)).joined, board);
  const presence = { board, rev: 1, epoch: 0, x: 10, y: 15 };
  await owner.call("sync", { ...presence, locks: ["a"] });
  const blocked = await other.call("sync", {
    ...presence,
    request: randomUUID(),
    locks: ["a"],
    blocks: [],
  });
  assert.deepEqual(blocked.blocked, ["a"]);
  assert.deepEqual(blocked.blocks, blocks);
  assert.deepEqual((await owner.call("sync", presence)).peers[0].locks, []);
  await owner.call("leave", { board });
  assert.equal((await other.call("sync", presence)).peers.length, 0);
  await owner.call("checkpoint", { board });
  await owner.call("sync", {
    ...sync,
    rev: 1,
    request: randomUUID(),
    blocks: [],
  });
  await owner.call("restore", { board, rev: 1 });
  assert.deepEqual(
    (await viewer.call("sync", { board, rev: -1 })).blocks,
    blocks,
  );
  const { members } = await owner.call("manage", { board });
  await owner.call("revoke", {
    board,
    device: members.find((m) => m.role === "viewer").device,
  });
  assert.equal(
    (await viewer.call("download", { board, hash, offset: 0 })).error,
    "denied",
  );
  assert.equal((await viewer.call("sync", { board, rev: -1 })).error, "denied");
  for (let n = 0; n < 2; n++)
    execFileSync(process.execPath, ["server/server.mjs", "--backup"], {
      env: { ...process.env, JMIRO_DATA: dir },
    });
  const files = await readdir(path.join(dir, "backups"));
  assert.equal(files.length, 1);
  const backup = path.join(dir, "backups", files[0]);
  assert.ok((await stat(backup)).size < 1000000);
  await stop(child);
  await copyFile(backup, path.join(dir, "boards.sqlite"));
  const restarted = await start(t, dir, new URL(origin).port);
  assert.equal(restarted.origin, origin);
  assert.ok((await owner.login()).admin);
  assert.deepEqual(
    (await owner.call("sync", { board, rev: -1 })).blocks,
    blocks,
  );
  assert.equal(
    (await owner.call("download", { board, hash, offset: 0 })).content,
    content,
  );
});
test("Совместная правка полей, конфликт и отмена", () => {
  const original = { id: "a", x: 10, text: "first" },
    remote = { ...original, text: "new" },
    local = { ...original, x: 20 };
  const both = { ...remote, x: 20 };
  assert.deepEqual(rebase([original], [remote], [local]), [both]);
  assert.deepEqual(rebase([local], [both], [original]), [remote]);
  assert.deepEqual(rebase([original], [], [local]), []);
  let conflict = false;
  assert.deepEqual(
    rebase(
      [original],
      [remote],
      [{ ...original, text: "second" }],
      () => (conflict = true),
    ),
    [remote],
  );
  assert.ok(conflict);
});
async function connectedPage(browser, origin) {
  const p = await browser.newPage({
    viewport: { width: 1280, height: 850 },
  });
  p.setDefaultTimeout(15000);
  await p.route("http://localhost/**", (r) =>
    r.fulfill({
      path: path.join(
        "dist",
        new URL(r.request().url()).pathname === "/"
          ? "index.html"
          : new URL(r.request().url()).pathname,
      ),
    }),
  );
  await p.exposeFunction("nativeRequest", async (raw, body, token) => {
    assert.equal(raw, origin);
    try {
      return await (
        await fetch(raw + "/jmiro", {
          method: "POST",
          body,
          headers: { "x-jmiro": "1", authorization: "Bearer " + token },
        })
      ).text();
    } catch {
      return "";
    }
  });
  await p.addInitScript(() => {
    window.JmiroAndroid = {
      async request(id, ...args) {
        window.jmiroResponse(id, await window.nativeRequest(...args));
      },
    };
  });
  await p.goto("http://localhost/");
  await p.getByTitle("Все доски", { exact: true }).click();
  await p.getByText("Совместная работа", { exact: true }).click();
  return p;
}
async function connect(origin, p, name, ticket) {
  await p.getByLabel("Сервер", { exact: true }).fill(origin);
  await p.getByPlaceholder("Имя устройства").fill(name);
  await p.getByPlaceholder("Приглашение или код").fill(ticket);
  await p.getByText("Подключиться", { exact: true }).click();
}

// Independent WebView profiles. Only replace the platform bridge, never the editor or server.
test("10 одновременных участников, курсоры, правки, отмена, вложение и перезапуск", async (t) => {
  const { origin, code, dir, child } = await setup(t);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const pages = await Promise.all(
    Array.from({ length: 10 }, () => connectedPage(browser, origin)),
  );
  const admin = pages[0];
  await admin.getByLabel("Цвет курсора").fill("#6c23bd");
  await connect(origin, admin, "A", await code());
  await admin.getByPlaceholder("Название доски").fill("Together");
  await admin.getByText("Создать общую доску", { exact: true }).click();
  await admin.locator(".roomStatus.online").click();
  await admin.getByText("Доступ", { exact: true }).click();
  await admin.getByLabel("Число входов").selectOption("9");
  await admin.getByText("Пригласить", { exact: true }).click();
  const ticket = await admin.locator("input[readonly]").inputValue();
  await admin.locator('.serverPanel [title="Закрыть"]').click();
  await Promise.all(
    pages.slice(1).map((p, i) => connect(origin, p, "device " + i, ticket)),
  );
  const all = (fn) => Promise.all(pages.map(fn));
  await all((p) => p.locator(".peer").nth(8).waitFor({ state: "attached" }));
  await all(async (p, i) => {
    await p.keyboard.press("n");
    await p.mouse.click(230 + (i % 5) * 195, i < 5 ? 240 : 530);
    await p.locator("textarea").fill("Card " + i);
    await p.keyboard.press("Control+Enter");
  });
  const check = async (n) =>
    all(async (p) => {
      await p.waitForFunction(
        (count) =>
          document.querySelectorAll("[data-kind=sticky]").length === count,
        n,
      );
      const result = await p.locator("[data-kind=sticky]").allInnerTexts();
      assert.deepEqual(
        result.sort(),
        Array.from({ length: n }, (_, i) => "Card " + (10 - n + i)),
      );
    });
  await check(10);
  const peer = pages[1];
  await peer.getByTitle("Все доски", { exact: true }).click();
  const shared = peer
    .locator(".boards nav")
    .getByRole("button", { name: "Together" });
  await shared.waitFor();
  await peer.getByRole("button", { name: "Сторонние", exact: true }).click();
  await shared.waitFor();
  await peer.getByRole("button", { name: "Мои", exact: true }).click();
  assert.equal(await shared.count(), 0);
  await peer.getByRole("button", { name: "Сторонние", exact: true }).click();
  await shared.click();

  const card = (p) =>
    p.locator(".object[data-kind=sticky]").filter({ hasText: /^Card 0$/ });
  await card(admin).dblclick();
  await admin.locator("textarea").fill("Live draft");
  const remoteDraft = peer
    .locator(".object.remoteLocked")
    .filter({ hasText: "Live draft" });
  await remoteDraft.waitFor();
  await remoteDraft.dispatchEvent("dblclick");
  assert.equal(await peer.locator("textarea").count(), 0);
  const db = new DatabaseSync(path.join(dir, "boards.sqlite"), {
    readOnly: true,
  });
  const saved = () =>
    JSON.parse(db.prepare("SELECT blocks FROM boards").get().blocks);
  assert.ok(saved().some((b) => b.text === "Card 0"));
  assert.ok(!saved().some((b) => b.text === "Live draft"));
  await admin.locator("textarea").fill("Card 0");
  await admin.keyboard.press("Control+Enter");
  await remoteDraft.waitFor({ state: "detached" });
  await card(peer).waitFor();

  await admin.getByTitle("Реакции на весь экран", { exact: true }).click();
  await admin.getByTitle("Реакция 🎉", { exact: true }).click();
  await all((p) => p.getByRole("status", { name: "Реакция 🎉" }).waitFor());

  await admin.keyboard.press("p");
  await admin.mouse.move(350, 735);
  await admin.mouse.down();
  await admin.mouse.move(420, 755, { steps: 4 });
  const laser = peer.locator(".remoteLaser:not(.fading)");
  await laser.waitFor({ state: "attached" });
  const laserPath = await laser.getAttribute("d");
  await admin.mouse.move(530, 770, { steps: 4 });
  await peer.waitForFunction((first) => {
    const current = document.querySelector(".remoteLaser:not(.fading)");
    return current && current.getAttribute("d") !== first;
  }, laserPath);
  await admin.mouse.up();
  await peer.locator(".remoteLaser.fading").waitFor({ state: "attached" });

  await admin.keyboard.press("Control+z");
  await check(9);
  await admin.locator("input[type=file]").setInputFiles("public/logo.png");
  await all((p) =>
    p.waitForFunction(
      () => document.querySelector("img[src^=blob]")?.naturalWidth,
    ),
  );
  await stop(child);
  await all((p) => p.locator(".roomStatus.offline").waitFor());
  await admin.keyboard.press("n");
  await admin.mouse.click(200, 250);
  assert.equal(await admin.locator("textarea").count(), 0);
  await start(t, dir, new URL(origin).port);
  await all((p) => p.locator(".roomStatus.online").waitFor());
  await check(9);
  const finalDb = new DatabaseSync(path.join(dir, "boards.sqlite"), {
    readOnly: true,
  });
  assert.equal(finalDb.prepare("SELECT count(*) n FROM devices").get().n, 10);
  assert.equal(
    JSON.parse(finalDb.prepare("SELECT blocks FROM boards").get().blocks)
      .length,
    10,
  );
  const movable = (p) =>
    p.locator(".object[data-kind=sticky]").filter({ hasText: /^Card 1$/ });
  const { x, y, width, height } = await movable(admin).boundingBox();
  const original = await movable(peer).boundingBox();
  await admin.keyboard.press("v");
  await admin.mouse.move(x + width / 2, y + height / 2);
  await admin.mouse.down();
  await admin.mouse.move(x + width / 2 + 25, y + height / 2 + 32, { steps: 6 });
  await peer.waitForFunction((initial) => {
    const card = [...document.querySelectorAll(".object.remoteLocked")].find(
      (b) => b.textContent === "Card 1",
    );
    const rect = card?.getBoundingClientRect();
    return rect && Math.abs(rect.x - initial.x - 25) < 1;
  }, original);
  await admin.mouse.up();
  await peer.locator(".object.remoteLocked").waitFor({ state: "detached" });

  await admin.keyboard.press("b");
  await admin.mouse.move(350, 735);
  await admin.mouse.down();
  await admin.mouse.move(525, 735, { steps: 12 });
  await peer.locator(".remotePencil").waitFor({ state: "attached" });
  assert.equal(await peer.locator(".object[data-kind=draw]").count(), 0);
  await admin.mouse.up();
  await peer.locator(".object[data-kind=draw]").waitFor();
  await admin.keyboard.press("e");
  await admin.mouse.move(440, 715);
  await admin.mouse.down();
  await admin.mouse.move(440, 755, { steps: 10 });
  const erased = peer.locator(".object[data-kind=draw].remoteLocked");
  await erased.locator("mask").waitFor({ state: "attached" });
  assert.ok(!saved().find((b) => b.kind === "draw").cuts);
  await admin.mouse.up();
  await erased.waitFor({ state: "detached" });
  assert.ok(saved().find((b) => b.kind === "draw").cuts?.length);
  await peer.waitForFunction(() =>
    [...document.querySelectorAll(".peer")].some(
      (e) => e.textContent === "A" && e.style.color === "rgb(108, 35, 189)",
    ),
  );
  await admin.keyboard.press("v");
  await admin.locator(".object[data-kind=image]").click();
  await admin.getByTitle("Реакция на блок").click();
  await admin.getByTitle("Реакция 👍").click();
  await peer.locator(".blockReactions").filter({ hasText: "👍" }).waitFor();
  await admin.evaluate(() => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + 601000;
  });
  await admin.locator(".idle").waitFor();
  await peer.waitForFunction(
    () => document.querySelectorAll(".peer").length === 8,
  );
  await admin.mouse.move(150, 180);
  await admin.locator(".roomStatus.online").waitFor();
  await peer.waitForFunction(
    () => document.querySelectorAll(".peer").length === 9,
  );
  db.close();
  finalDb.close();
});

test("MCP stdio — одна живая доска, группы, блокировки, версия, отзыв ключа", async (t) => {
  const { origin, code } = await setup(t);
  const owner = device(origin);
  await owner.login(await code());
  const { id: board } = await owner.call("create", { name: "MCP", icon: "📌" });
  const { code: key } = await owner.call("agentKey", { board });
  const group = {
    kind: "group",
    id: "frame",
    text: "A",
    x: 0,
    y: 0,
    w: 600,
    h: 500,
    angle: 15,
  };
  await owner.call("sync", {
    board,
    rev: 0,
    epoch: 0,
    request: randomUUID(),
    blocks: [group],
  });
  const child = spawn(process.execPath, ["server/mcp.mjs"], {
    env: { ...process.env, JMIRO_URL: origin, JMIRO_MCP_KEY: key },
    stdio: ["pipe", "pipe", "inherit"],
  });
  t.after(() => stop(child));
  const read = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function rpc(method, params) {
    child.stdin.write(
      JSON.stringify({ id: ++id, jsonrpc: "2.0", method, params }) + "\n",
    );
    const resp = JSON.parse((await read.next()).value);
    assert.equal(resp.id, id);
    assert.ok(!resp.error);
    return resp.result;
  }
  async function call(name, args = {}) {
    const res = await rpc("tools/call", { name, arguments: args });
    return res.isError ? res.content[0].text : JSON.parse(res.content[0].text);
  }
  assert.equal(
    (await rpc("initialize", { protocolVersion: "2025-11-25" })).serverInfo
      .name,
    "jmiro",
  );
  assert.equal((await rpc("tools/list")).tools.length, 6);
  const task = await call("add_block", {
    kind: "task",
    text: "first",
    description: "**Контекст**",
    x: 150,
    y: 145,
  });
  assert.equal(task.boardId, board);
  assert.deepEqual(task.groups, [{ id: "frame", title: "A" }]);
  const taskId = task.taskId;
  assert.equal(
    (await call("search_tasks", { query: "контекст", groupId: "frame" }))
      .items[0].taskId,
    taskId,
  );
  assert.equal(await call("list_blocks", { boardId: randomUUID() }), "denied");
  const sync = { board, epoch: 0, rev: -1, x: 0, y: 0 };
  const { blocks, rev } = await owner.call("sync", {
    ...sync,
    locks: [taskId],
  });
  const write = {
    taskId,
    version: task.version,
    previousStatus: "todo",
    status: "active",
  };
  assert.equal(await call("update_task", write), "locked");
  blocks[1].description = "Новая постановка";
  await owner.call("sync", { ...sync, rev, blocks, request: randomUUID() });
  assert.equal(await call("update_task", write), "stale");
  write.version = (await call("get_task", { taskId })).version;
  assert.equal((await call("update_task", write)).status, "active");
  Object.assign(write, {
    status: "review",
    previousStatus: "active",
    result: "Проверено",
  });
  assert.equal((await call("update_task", write)).result, "Проверено");
  const current = await owner.call("sync", sync);
  assert.equal(current.blocks[1].status, "review");
  await call("update_task", write);
  assert.equal((await owner.call("sync", sync)).rev, current.rev);
  assert.equal(
    await call("update_task", { ...write, status: "done" }),
    "invalid",
  );
  const img = await call("add_block", {
    kind: "image",
    text: "example.webp",
    x: 500,
    y: 500,
    mime: "image/webp",
    content: (await import("node:fs"))
      .readFileSync("public/puffin.webp")
      .toString("base64"),
  });
  assert.equal((await owner.call("sync", sync)).blocks.at(-1).id, img.id);
  const { agents } = await owner.call("manage", { board });
  await owner.call("revokeAgent", { board, id: agents[0].id });
  assert.equal(await call("search_tasks"), "denied");
});

test("Одновременные реакции двух устройств сохраняются при слиянии", () => {
  const b = { id: "block" };
  const [merged] = rebase(
    [b],
    [{ ...b, reactions: { "👍": ["a"] } }],
    [{ ...b, reactions: { "👍": ["b"] } }],
  );
  assert.deepEqual(merged.reactions, { "👍": ["a", "b"] });
});

test("Команды, прямые роли, согласование, отзыв и границы ключей MCP", async (t) => {
  const { origin, code } = await setup(t);
  const root = device(origin),
    editor = device(origin),
    third = device(origin);
  const login = await root.login(await code());
  const name = { name: "Studio", icon: "⭐" };
  const { id: team } = await root.call("createTeam", name);
  const { id: board } = await root.call("create", { ...name, team });
  const { id: outside } = await root.call("create", name);
  const ticket = async (scope, role) =>
    (await root.call("invite", { ...scope, role, hours: 24, uses: 1 })).code;
  const entry = await editor.login(await ticket({ team }, "viewer"));
  assert.equal(entry.joinedTeam, team);
  assert.equal(entry.admin, false);
  assert.equal(
    (await editor.call("create", { team, ...name })).error,
    "denied",
  );
  assert.equal((await editor.call("createTeam", name)).error, "denied");
  const direct = await editor.login(await ticket({ board }, "editor"));
  assert.equal(direct.boards.length, 1);
  assert.equal(direct.boards[0].role, "editor");
  const members = (await root.call("manage", { team })).members;
  const id = members.find((m) => m.device.startsWith(entry.device)).device;
  const old = members.find((m) => m.device.startsWith(login.device)).device;
  await root.call("revoke", { board, device: id });
  assert.equal((await editor.call("sync", { board })).role, "viewer");
  const agent = (key, name, args = {}) =>
    root.call("agent", { name, args }, { authorization: "Bearer " + key });
  const createKey = async (scope, role) =>
    (await root.call("agentKey", { ...scope, role, name: "Desk" })).code;
  const read = await createKey({ team }, "viewer");
  const write = await createKey({ team }, "editor");
  const single = await createKey({ board }, "editor");
  const add = { boardId: board, kind: "task", text: "X", x: 1, y: 1 };
  assert.equal((await agent(read, "list_blocks")).error, "denied");
  assert.equal((await agent(read, "list_blocks", { boardId: board })).total, 0);
  assert.equal((await agent(read, "add_block", add)).error, "denied");
  assert.equal((await agent(write, "add_block", add)).author, "Desk");
  assert.equal(
    (await agent(write, "list_blocks", { boardId: outside })).error,
    "denied",
  );
  assert.equal((await agent(single, "list_blocks")).total, 1);
  assert.equal((await root.call("leaveTeam", { team })).error, "denied");
  await root.call("setRole", { team, device: id, role: "editor" });
  const next = await editor.call("create", { ...name, team });
  assert.ok(next.id);
  assert.equal(
    (await editor.call("deleteBoard", { board: next.id })).error,
    "denied",
  );
  assert.equal((await agent(read, "list_boards")).boards.length, 2);
  await root.call("transfer", { team, device: id });
  assert.equal(
    (await root.call("removeMember", { team, device: id })).error,
    "denied",
  );
  assert.equal(
    (await root.call("setRole", { team, device: id, role: "viewer" })).error,
    "denied",
  );
  await editor.call("removeMember", { team, device: old });
  assert.equal(
    (await root.call("propose", { team, board: outside })).error,
    undefined,
  );
  assert.equal(
    (await editor.call("manage", { team })).proposals[0].id,
    outside,
  );
  assert.equal((await agent(read, "list_boards")).boards.length, 2);
  await editor.call("approve", { team, board: outside });
  assert.equal((await agent(read, "list_boards")).boards.length, 3);
  const joined = await third.login(
    (await editor.call("invite", { team, role: "admin", hours: 1, uses: 1 }))
      .code,
  );
  assert.equal(joined.admin, false);
  assert.equal(
    (await third.call("transfer", { team, device: old })).error,
    "denied",
  );
  await third.call("detach", { team, board });
  assert.equal(
    (await agent(read, "list_blocks", { boardId: board })).error,
    "denied",
  );
  assert.equal((await agent(single, "list_blocks")).total, 1);
  assert.equal((await editor.call("sync", { board })).error, "denied");
  const keys = (await editor.call("manage", { team })).agents;
  assert.ok(keys.every((k) => k.used && k.created && !k.expires && !k.hash));
  for (const k of keys) await third.call("revokeAgent", { team, id: k.id });
  assert.equal((await agent(write, "list_boards")).error, "denied");
  assert.equal((await third.call("deleteTeam", { team })).error, "denied");
  await third.call("leaveTeam", { team });
  assert.equal((await third.call("sync", { board: outside })).error, "denied");
  await editor.call("deleteTeam", { team });
  assert.equal((await root.call("list")).boards.length, 3);
  assert.equal((await editor.call("list")).boards.length, 0);
  await root.call("deleteBoard", { board });
  assert.equal((await agent(single, "list_blocks")).error, "denied");
});

test("Обновление базы 1.1 сохраняет старые сроки ключей и приглашения", async (t) => {
  const { origin, code, dir, child } = await setup(t),
    owner = device(origin);
  await owner.login(await code());
  const { id: board } = await owner.call("create", {
    name: "Legacy",
    icon: "📌",
  });
  const invitation = await owner.call("invite", {
    board,
    role: "viewer",
    hours: 1,
    uses: 1,
  });
  const { code: key } = await owner.call("agentKey", { board });
  await stop(child);
  const db = new DatabaseSync(path.join(dir, "boards.sqlite"));
  const expires = Date.now() + 3600000;
  db.exec(`ALTER TABLE agents RENAME TO temp_keys;
 CREATE TABLE agents(id TEXT PRIMARY KEY, board TEXT, hash TEXT UNIQUE, expires INTEGER);
 INSERT INTO agents SELECT id,board,hash,${expires} FROM temp_keys;
 DROP TABLE temp_keys; DROP TABLE teams; DROP TABLE members; DROP TABLE shared; DROP TABLE proposals;`);
  db.close();
  await start(t, dir, new URL(origin).port);
  assert.equal((await owner.login()).boards[0].role, "owner");
  assert.equal(
    (await owner.call("manage", { board })).agents[0].expires,
    expires,
  );
  assert.equal((await device(origin).login(invitation.code)).joined, board);
  assert.equal(
    (
      await owner.call(
        "agent",
        { name: "list_blocks", args: {} },
        { authorization: "Bearer " + key },
      )
    ).boardId,
    board,
  );
});
test("Клиент различает отозванные, просроченные и использованные приглашения", async (t) => {
  const { origin, code, dir } = await setup(t);
  const owner = device(origin);
  await owner.login(await code());
  const { id: team } = await owner.call("createTeam", {
    name: "Studio",
    icon: "📌",
  });
  const invite = async () =>
    (await owner.call("invite", { team, role: "viewer", hours: 1, uses: 1 }))
      .code;
  const guest = device(origin);
  const used = await invite();
  await guest.login(used);
  assert.equal((await guest.login(used, true)).error, "consumed");
  const cancelled = await invite();
  const { tickets } = await owner.call("manage", { team });
  await owner.call("cancel", { team, id: tickets[0].id });
  assert.equal((await guest.login(cancelled, true)).error, "revoked");
  const expired = await invite();
  const db = new DatabaseSync(path.join(dir, "boards.sqlite"));
  db.exec("UPDATE invites SET expires=0");
  db.close();
  assert.equal((await guest.login(expired, true)).error, "expired");
});

test("Общая команда в интерфейсе, приглашение, копия и выдача ключа", async (t) => {
  const { origin, code } = await setup(t);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const [admin, guest] = await Promise.all([
    connectedPage(browser, origin),
    connectedPage(browser, origin),
  ]);
  await connect(origin, admin, "A", await code());
  const panel = admin.locator(".serverPanel");
  const button = (name) =>
    panel.getByRole("button", { name, exact: true }).click();
  await button("Создать команду");
  await panel.getByPlaceholder("Название команды").fill("Studio");
  await panel.locator("article button.primary").click();
  await button("Пригласить участников");
  await button("Пригласить");
  const ticket = await panel.locator("input[readonly]").inputValue();
  await button("MCP");
  await panel.getByPlaceholder("Название ключа").fill("Agent");
  await button("Выдать ключ MCP");
  await button("Подтвердить");
  assert.match(await panel.locator("input[readonly]").inputValue(), /^jm_/);
  await button("Доски");
  await button("MCP");
  assert.equal(await panel.locator("input[readonly]").count(), 0);
  await panel.getByText(/Agent · Только просмотр/).waitFor();
  await button("Доски");
  await panel.getByText(/Создать общую копию/).click();
  await button("Подтвердить");
  await admin.locator(".roomStatus.online").waitFor();
  await guest.getByText("Подключиться по приглашению").click();
  await guest.getByPlaceholder("Имя устройства").fill("B");
  await guest.getByPlaceholder("Приглашение или код").fill(ticket);
  await guest.getByText("Подключиться", { exact: true }).click();
  const catalog = guest.locator(".serverPanel");
  await catalog.getByText(/Общая команда · Редактор/).waitFor();
  await catalog.getByTitle("Открыть", { exact: true }).click();
  await guest.locator(".roomStatus.online").waitFor();
  await guest.locator("[data-kind=sticky]").first().waitFor();
  await guest.keyboard.press("n");
  await guest.mouse.click(410, 440);
  await guest.locator("textarea").fill("X");
  await guest.keyboard.press("Control+Enter");
  await guest.getByTitle("Преобразовать в задачу").click();
  await admin.locator(".cardAuthor").getByText("B").waitFor();
});
