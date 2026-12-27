import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { _electron as electron } from "playwright-core";

async function open(t, profile) {
  const app = await electron.launch({
    args: ["."],
    env: { ...process.env, JMIRO_PROFILE: profile },
    timeout: 15000,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.log(msg.text());
  });
  t.after(async () => {
    if (!page.isClosed()) await app.close();
    assert.deepEqual(errors, []);
  });
  await page.locator(".world").waitFor({ state: "attached" });
  return { page, app };
}
function helpers(page) {
  const mouse = page.mouse,
    key = (s) => page.keyboard.press(s);
  const click = (label) => page.getByTitle(label, { exact: true }).click();
  const item = (kind) => page.locator('[data-kind="' + kind + '"]');
  const drag = async (x, y, x1, y1, button = "left") => {
    await mouse.move(x, y);
    await mouse.down({ button });
    await mouse.move(x1, y1, { steps: 5 });
    await mouse.up({ button });
  };
  const input = async (value) => {
    await page.locator("textarea").fill(value);
    await key("Control+Enter");
  };
  return { mouse, key, click, item, drag, input };
}

test("Доски, мышь, история, темы и сохранение", async (t) => {
  const profile = await mkdtemp(path.join(os.tmpdir(), "jmiro-test-"));
  try {
    const { page, app } = await open(t, profile);
    const { mouse, key, click, item, drag, input } = helpers(page);
    await click("Светлая тема");
    await click("Мои доски");
    await page.getByText("Новая доска").click();
    await page.getByPlaceholder("Название доски").fill("Идеи");
    await page.getByText("🚀", { exact: true }).click();
    await page.getByText("Создать доску").click();
    await key("g");
    await drag(250, 190, 690, 540);
    await key("n");
    await mouse.click(465, 340);
    await input("Запись");
    assert.equal(await item("sticky").innerText(), "Запись");
    assert.equal(await page.locator("[data-pin]").count(), 8);
    const before = await item("sticky").boundingBox();
    await drag(305, 240, 365, 260);
    const after = await item("sticky").boundingBox();
    assert.equal(after.x - before.x, 60);
    await key("Control+z");
    assert.equal((await item("sticky").boundingBox()).x, before.x);
    await key("Control+Shift+z");
    await key("r");
    await drag(820, 250, 1010, 420);
    const handle = await page.locator('[data-pin="7"]').boundingBox();
    await drag(handle.x + 5, handle.y + 5, 620, 360);
    const path = page.locator("svg[data-id] path").first();
    const d = await path.getAttribute("d");
    await drag(530, 365, 540, 370);
    assert.notEqual(await path.getAttribute("d"), d);
    await drag(160, 115, 1130, 650);
    assert.equal(await page.locator(".outline").count(), 3);
    await key("Escape");
    await key("b");
    await drag(710, 600, 860, 720);
    assert.equal(await item("draw").count(), 1);
    await key("p");
    await drag(620, 520, 765, 660);
    assert.equal(await page.locator(".laser").count(), 1);
    await key("v");
    await drag(402, 420, 452, 460, "right");
    assert.equal((await item("sticky").boundingBox()).x, after.x + 60);
    await mouse.wheel(0, -120);
    await page.waitForFunction(
      () => document.querySelector(".zoom").textContent !== "100%",
    );
    await page.locator(".laser").waitFor({ state: "detached" });
    await click("Показать всё (Ctrl+0)");
    await page.getByText("Сохранено").waitFor();
    await app.close();
    const reopened = await open(t, profile);
    assert.equal(
      await reopened.page.locator(".boardTitle b").innerText(),
      "Идеи",
    );
    assert.equal(await reopened.page.locator(".sticky").innerText(), "Запись");
    assert.equal(await reopened.page.locator("main.light").count(), 1);
    await reopened.app.close();
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});

test("Импорт, миниатюры, просмотр PDF и удаление блоков за пределами камеры", async (t) => {
  const profile = await mkdtemp(path.join(os.tmpdir(), "jmiro-test-"));
  const { app, page } = await open(t, profile);
  const { item, drag, click, key, mouse } = helpers(page);
  try {
    await page.locator("input[type=file]").setInputFiles("public/logo.png");
    await page.locator('[data-kind=image] img[src^="blob:"]').waitFor();
    await key("Delete");
    assert.equal(await item("image").count(), 3);
    const buffer = Buffer.from(
      await app.evaluate(async ({ BrowserWindow }) => {
        const w = new BrowserWindow({ show: false });
        await w.loadURL(
          'data:text/html,<h1>One</h1><h1 style="break-before:page">Two</h1>',
        );
        const pdf = await w.webContents.printToPDF({});
        w.destroy();
        return pdf.toString("base64");
      }),
      "base64",
    );
    await page
      .locator("input[type=file]")
      .setInputFiles({
        name: "slides.pdf",
        mimeType: "application/pdf",
        buffer,
      });
    await page.locator(".paper canvas").waitFor({ timeout: 10000 });
    await click("На весь экран");
    await page.waitForFunction(() =>
      document.fullscreenElement?.classList.contains("document"),
    );
    await key("ArrowRight");
    await page.getByText("2 / 2").waitFor();
    await click("Свернуть");
    await page.waitForFunction(() => !document.fullscreenElement);
    await click("Назад");
    await click("Вперёд");
    await page.getByText("2 / 2").waitFor();
    await click("Листать колёсиком");
    const box = await item("pdf").boundingBox();
    await mouse.move(box.x + 80, box.y + 80);
    await mouse.wheel(0, -120);
    await page.getByText("1 / 2").waitFor();
    await drag(180, 240, 2200, 800, "right");
    assert.equal(await page.locator(".object").count(), 0);
    await click("Показать всё (Ctrl+0)");
    await page.locator(".paper canvas").waitFor();
  } finally {
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});

test("Кисть, текст, комментарии, эмодзи и выбор файлов через меню", async (t) => {
  const profile = await mkdtemp(path.join(os.tmpdir(), "jmiro-test-"));
  const { app, page } = await open(t, profile);
  const { mouse, key, click, item, input, drag } = helpers(page);
  try {
    await click("Мои доски");
    await page.getByText("Новая доска").click();
    await page.getByPlaceholder("Название доски").fill("Доска");
    await page.getByText("Создать доску").click();
    await click("Кисть (B)");
    await page.locator(".brush .palette button").nth(3).click();
    await page.locator(".slider input").fill("12");
    await drag(430, 380, 520, 420);
    assert.equal(
      await item("draw").locator("svg").getAttribute("stroke-width"),
      "12",
    );
    await click("Текст (T)");
    await mouse.click(630, 210);
    await input("Наброски");
    await item("text").dblclick();
    await input("Новый заголовок");
    assert.equal(await item("text").innerText(), "Новый заголовок");
    await click("Комментарий (C)");
    await mouse.click(480, 600);
    await input("Обсудить");
    assert.match(await item("comment").innerText(), /Обсудить/);
    await click("Стикеры и эмодзи (N)");
    await click("Эмодзи");
    await page.locator(".emojis").getByText("🔥", { exact: true }).click();
    await mouse.click(920, 505);
    assert.equal(await item("emoji").innerText(), "🔥");
    await page.getByTitle("Вставить блок").hover();
    await page.getByText("Изображение", { exact: true }).waitFor();
    const choice = page.waitForEvent("filechooser");
    await page.getByText("Изображение", { exact: true }).click();
    await (await choice).setFiles("public/logo.png");
    await item("image").waitFor();
    await key("Control+d");
    assert.equal(await item("image").count(), 2);
    await key("Control+z");
    assert.equal(await item("image").count(), 1);
    await click("Отдалить");
    await mouse.move(830, 510);
    await mouse.wheel(0, 1250);
    await page.getByText("Сохранено").waitFor();
  } finally {
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});
