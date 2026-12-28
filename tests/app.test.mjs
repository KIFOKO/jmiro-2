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
    await page.waitForFunction(
      (left) =>
        document.querySelector('[data-kind="sticky"]').getBoundingClientRect()
          .x > left,
      after.x + 60,
    );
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
    await page.locator("input[type=file]").setInputFiles({
      name: "slides.pdf",
      mimeType: "application/pdf",
      buffer,
    });
    await page.locator(".paper canvas").waitFor({ timeout: 10000 });
    await click("На весь экран");
    await page.waitForFunction(() =>
      document.fullscreenElement?.classList.contains("document"),
    );
    await page.locator(".presenting").waitFor();
    assert.equal(await page.locator(".presenting .tools button").count(), 3);
    await click("Кисть (B)");
    await drag(695, 340, 750, 445);
    const marks = page.locator(".pageInk path");
    assert.equal(await marks.count(), 1);
    const first = await marks.first().getAttribute("d");
    await key("ArrowRight");
    await page.getByText("2 / 2").waitFor();
    assert.equal(await marks.count(), 0);
    await drag(691, 334, 762, 422);
    assert.equal(await marks.count(), 1);
    assert.notEqual(await marks.first().getAttribute("d"), first);
    await key("ArrowLeft");
    await page.getByText("1 / 2").waitFor();
    assert.equal(await marks.first().getAttribute("d"), first);
    await key("ArrowRight");
    await click("Свернуть");
    await page.waitForFunction(() => !document.fullscreenElement);
    await click("Назад");
    await click("Вперёд");
    await page.getByText("2 / 2").waitFor();
    await click("Листать колёсиком");
    const box = await item("pdf").boundingBox();
    await mouse.move(box.x + 80, box.y + 80);
    const paper = page.locator(".paper.continuous");
    assert.equal(await paper.locator(".sheet").count(), 2);
    const initial = await paper.evaluate((el) => el.scrollTop);
    assert.ok(initial > 120);
    await mouse.wheel(0, -120);
    await page.waitForFunction(
      (start) => document.querySelector(".paper").scrollTop < start,
      initial,
    );
    assert.ok((await paper.evaluate((el) => el.scrollTop)) > 0);
    await mouse.wheel(0, -500);
    await page.getByText("1 / 2").waitFor();
    await click("Листать колёсиком");
    await page.getByText("Сохранено").waitFor();
    await page.reload();
    await page.locator(".paper canvas").waitFor();
    assert.equal(await marks.first().getAttribute("d"), first);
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
    await page.locator(".brush").waitFor();
    await click("Текст (T)");
    await mouse.click(630, 210);
    await input("Наброски");
    await item("text").dblclick();
    await input("Новый заголовок");
    assert.equal(await item("text").innerText(), "Новый заголовок");
    await click("Комментарий (C)");
    await mouse.click(480, 600);
    assert.equal(await page.locator("textarea").count(), 0);
    await item("comment").click();
    await input("Обсудить");
    await item("comment").click();
    assert.equal(
      await page.locator(".comment textarea").inputValue(),
      "Обсудить",
    );
    await key("Escape");
    await click("Эмодзи и стикеры");
    await click("Стикеры");
    await page.locator(".stickers button").first().click();
    await mouse.click(370, 470);
    assert.ok(
      await item("image")
        .locator("img")
        .evaluate((img) => img.naturalWidth > 0),
    );
    await key("Delete");
    await click("Эмодзи и стикеры");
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

test("Меню доски, сетка, углы, привязка комментариев и форматирование", async (t) => {
  const profile = await mkdtemp(path.join(os.tmpdir(), "jmiro-test-"));
  const { app, page } = await open(t, profile);
  const { mouse, key, click, item, drag, input } = helpers(page);
  try {
    await click("Мои доски");
    await page.getByText("Новая доска").click();
    await page.getByPlaceholder("Название доски").fill("Сетка");
    await page.getByText("Создать доску").click();
    await mouse.click(550, 340, { button: "right" });
    await click("Без сетки");
    await page.locator(".stage.none").waitFor();
    await click("Сетка");
    await page.locator(".stage.lines").waitFor();
    await page.getByText("Движение блоков по сетке").click();
    await page.getByText("Масштабирование по сетке").click();
    await key("Escape");
    await key("r");
    await drag(500, 350, 743, 520);
    const rect = item("rect");
    const corner = page.locator('[data-resize="0"]');
    assert.equal(await page.locator("[data-resize]").count(), 4);
    const pin = await page.locator('[data-pin="0"]').boundingBox();
    assert.ok(pin.x < 485 && pin.y < 335);
    await drag(500, 350, 450, 306);
    const box = await rect.boundingBox();
    assert.equal(box.width % 24, 0);
    assert.equal(box.height % 24, 0);
    assert.equal(box.x + box.width, 740);
    assert.equal(box.y + box.height, 518);
    await key("c");
    await mouse.click(600, 415);
    const avatar = item("comment");
    const original = await avatar.boundingBox();
    await drag(510, 360, 596, 382);
    const moved = await rect.boundingBox();
    const screen = await page.evaluate(() => ({
      x: innerWidth / 2,
      y: innerHeight / 2,
    }));
    assert.equal(Math.abs(moved.x - screen.x) % 24, 0);
    assert.equal(Math.abs(moved.y - screen.y) % 24, 0);
    assert.equal((await avatar.boundingBox()).x - original.x, moved.x - box.x);
    const c = await corner.boundingBox();
    await drag(c.x - 6, c.y + 5, c.x + 55, c.y - 92);
    const transform = await rect.evaluate((el) => el.style.transform);
    assert.match(transform, /rotate/);
    assert.notEqual(
      (await avatar.boundingBox()).x,
      original.x + moved.x - box.x,
    );
    await key("Control+d");
    assert.equal(await avatar.count(), 2);
    await key("Delete");
    assert.equal(await avatar.count(), 1);
    await key("t");
    await mouse.click(550, 665);
    await input("Стиль");
    await page.getByTitle("Шрифт", { exact: true }).selectOption("Mono");
    for (const label of [
      "Курсив",
      "Полужирный",
      "Выравнивание по горизонтали",
      "Выравнивание по вертикали",
      "Обводка",
    ])
      await click(label);
    await page.locator(".colors .palette button").nth(4).click();
    const style = await page
      .locator(".letter.text")
      .evaluate((el) => el.style.cssText);
    assert.match(style, /Mono/);
    assert.match(style, /italic/);
    assert.match(style, /text-align: center/);
    assert.match(style, /justify-content: center/);
    assert.match(style, /text-stroke/);
    await page.getByText("Сохранено").waitFor();
    await page.reload();
    await page.locator(".stage.lines").waitFor();
    assert.equal(await rect.evaluate((el) => el.style.transform), transform);
    assert.equal(await avatar.count(), 1);
    await mouse.click(900, 410, { button: "right" });
    assert.equal(await page.locator("[aria-checked=true]").count(), 2);
    // Stub the system clipboard in the test process without touching the user's clipboard.
    await app.evaluate(({ clipboard, nativeImage }) => {
      clipboard.readText = () => "Вставка из меню";
      clipboard.readImage = () => nativeImage.createEmpty();
    });
    await page.locator(".context").getByText("Вставить").click();
    await page.getByText("Вставка из меню").waitFor();
    await mouse.click(1030, 660, { button: "right" });
    await page.locator(".context").getByText("Показать всё").click();
    await page.locator(".context").waitFor({ state: "detached" });
  } finally {
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});
