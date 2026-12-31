import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { chromium } from "playwright-core";

async function open(t, profile) {
  const app = await chromium.launchPersistentContext(profile, {
    viewport: { width: 1440, height: 940 },
    headless: true,
  });
  const page = app.pages()[0];
  await page.route("http://localhost/**", async (route) => {
    const file = new URL(route.request().url()).pathname;
    await route.fulfill({
      path: path.join("dist", file === "/" ? "index.html" : file),
    });
  });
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
  await page.goto("http://localhost/");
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
    assert.equal(await page.locator("[data-pin]").count(), 4);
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
    await page
      .locator("input[type=file]")
      .setInputFiles("tests/bench/slides.pdf");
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
    assert.equal(await page.locator("[data-resize]").count(), 8);
    const pin = await page.locator('[data-pin="7"]').boundingBox();
    assert.ok(pin.x < 485 && pin.y > 420);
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
    assert.equal(await page.locator("[aria-checked=true]").count(), 3);
    // Stub the system clipboard in the test process without touching the user's clipboard.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          read: async () => [
            new ClipboardItem({
              "text/plain": new Blob(["Вставка из меню"], {
                type: "text/plain",
              }),
            }),
          ],
        },
      });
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

async function blank(t) {
  const { page } = await open(t, "");
  const actions = helpers(page);
  await actions.click("Мои доски");
  await page.getByText("Новая доска").click();
  await page.getByPlaceholder("Название доски").fill("Проверка");
  await page.getByText("Создать доску").click();
  return { page, ...actions };
}

test("Карточки, оси, диагонали, изменение размера по краю и поворот с Shift", async (t) => {
  const { page, mouse, key, drag, item, input, click } = await blank(t);
  await key("n");
  await mouse.click(370, 300);
  await input("карточка");
  const first = item("sticky").first();
  const letter = first.locator(".letter");
  assert.deepEqual(
    await letter.evaluate((el) => [
      el.style.textAlign,
      el.style.justifyContent,
    ]),
    ["center", "center"],
  );
  const size = () =>
    letter.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const large = await size();
  await key("Enter");
  await input("Несколько слов на карточке с переносом текста на другую строку");
  assert.ok((await size()) < large);
  assert.equal((await first.boundingBox()).height, 188);
  await click("Увеличить шрифт");
  await click("Автоматический размер");
  await key("n");
  await mouse.click(800, 510);
  await input("Вторая");
  const card = item("sticky").last();
  await mouse.move(800, 510);
  await mouse.down();
  await mouse.move(801, 304);
  await page.locator(".guide").waitFor({ state: "attached" });
  assert.equal((await card.boundingBox()).y, 206);
  await page.keyboard.down("Shift");
  assert.equal((await card.boundingBox()).x, 700);
  await mouse.move(923, 430);
  assert.equal((await card.boundingBox()).y, 416);
  await mouse.up();
  await page.keyboard.up("Shift");
  assert.equal(await page.locator(".guide").count(), 0);
  await mouse.click(1120, 790, { button: "right" });
  assert.equal(await page.locator("[aria-checked=true]").count(), 1);
  await page.getByText("Диагональные", { exact: true }).click();
  await page.getByText("Только в пределах экрана").click();
  await key("Escape");
  await drag(923, 510, 674, 600);
  const a = await card.boundingBox();
  assert.equal(a.x + 100 - 370, a.y + 94 - 300);
  await drag(a.x + a.width, a.y + 45, a.x + a.width + 37, a.y + 102);
  const resized = await card.boundingBox();
  assert.equal(resized.width, 237);
  assert.equal(resized.height, a.height);
  assert.equal(resized.y, a.y);
  await page.keyboard.down("Shift");
  await drag(a.x - 10, a.y, a.x + 119, a.y - 46);
  await page.keyboard.up("Shift");
  assert.match(
    await card.evaluate((el) => el.style.transform),
    /rotate\(45deg\)/,
  );
  await page.getByText("Сохранено").waitFor();
  await page.reload();
  await card.waitFor();
  await mouse.click(1100, 820, { button: "right" });
  await page.locator(".context").waitFor();
  assert.equal(await page.locator("[aria-checked=true]").count(), 3);
});

test("Быстрая связь, выбор блока, редактирование пути и подписи стрелки", async (t) => {
  const { page, mouse, key, drag, item, input, click } = await blank(t);
  await key("n");
  await mouse.click(330, 410);
  await input("карточка");
  const pin = page.locator('[data-pin="3"]');
  await pin.hover();
  await page.locator(".ghost > div").waitFor();
  await pin.click();
  await input("Шаг 2");
  assert.equal(await item("sticky").count(), 2);
  const second = await item("sticky").last().boundingBox();
  await drag(second.x + second.width + 27, 410, 1060, 530);
  await page.locator(".connect").waitFor();
  await page.locator(".connect").getByTitle("Эллипс").click();
  assert.equal((await item("ellipse").boundingBox()).x, 1060);
  const path = page.locator("svg[data-id] >path:nth-child(2)").last();
  assert.match(await path.getAttribute("d"), /C/);
  assert.equal(await path.getAttribute("stroke"), "var(--ink)");
  await mouse.click(920, 470);
  await page.locator('[data-handle="0"]').waitFor();
  const original = await path.getAttribute("d");
  await drag(920, 470, 918, 563);
  assert.notEqual(await path.getAttribute("d"), original);
  assert.equal(await page.locator(".knot").count(), 5);
  await click("Тип линии");
  await click("Прямые углы");
  await click("Пунктир");
  await page.getByTitle("Толщина").fill("6");
  assert.equal(await path.getAttribute("stroke-width"), "6");
  assert.ok(await path.getAttribute("stroke-dasharray"));
  assert.match(await path.getAttribute("d"), /L.*L.*L/);
  await click("Наконечник");
  await click("Круг");
  await click("Текст на линии");
  await input("переход");
  await page.getByText("Сохранено").waitFor();
  await page.reload();
  await page.locator(".arrowLabel").getByText("переход").waitFor();
  assert.equal(await page.locator("svg[data-id] g circle").count(), 1);
});

test("У группы независимы заливка, толщина, скругление и тип обводки", async (t) => {
  const { page, key, drag, item, click } = await blank(t);
  await key("g");
  await drag(340, 280, 890, 660);
  await click("Заливка");
  await click("Сплошная");
  await page.locator(".lineSettings .palette button").nth(2).click();
  await click("Обводка группы");
  await click("Без обводки");
  const group = item("group");
  assert.equal(await group.evaluate((el) => el.style.borderStyle), "none");
  await click("Тонкий пунктир");
  await page.getByTitle("Толщина").fill("7");
  await page.getByTitle("Скругление").fill("30");
  await page.locator(".props > .palette button").nth(3).click();
  assert.deepEqual(
    await group.evaluate((el) => [
      el.style.borderStyle,
      el.style.borderWidth,
      el.style.borderRadius,
      el.style.backgroundColor,
      el.style.borderColor,
    ]),
    ["dotted", "7px", "30px", "rgb(119, 175, 255)", "rgb(186, 147, 255)"],
  );
});

test("Во время движения новые файлы ждут, а возвращённое превью использует кеш", async (t) => {
  const { page, mouse, key, item, drag } = await blank(t);
  await page.locator("input[type=file]").setInputFiles("public/logo.png");
  const picture = item("image");
  await picture.locator(".ready").waitFor();
  await key("Escape");
  const src = () => picture.locator("img").getAttribute("src");
  const url = await src();
  await drag(100, 300, 1050, 300, "middle");
  await drag(1050, 300, 100, 300, "middle");
  assert.equal(await src(), url);
  await drag(10, 300, 1410, 300, "middle");
  assert.equal(await picture.count(), 0);
  await page.evaluate(() => {
    window.reads = 0;
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (k) {
      if (String(k).startsWith("file:")) window.reads++;
      return get.call(this, k);
    };
  });
  await mouse.move(1410, 300);
  await mouse.down({ button: "middle" });
  await mouse.move(10, 300);
  await picture.locator(".placeholder svg").waitFor();
  assert.equal(await picture.locator("img").count(), 0);
  await mouse.up({ button: "middle" });
  await picture.locator(".ready img").waitFor();
  assert.equal(await page.evaluate(() => window.reads), 0);
});

test("Область поиска, край без выделения и Shift до начала перетаскивания", async (t) => {
  const { page, key, mouse, item, drag, input } = await blank(t);
  await key("n");
  await mouse.click(260, 300);
  await input("Слева");
  await key("n");
  await mouse.click(1200, 630);
  await input("Справа");
  await drag(161, 300, 120, 350);
  assert.equal((await item("sticky").first().boundingBox()).height, 188);
  assert.equal((await item("sticky").first().boundingBox()).width, 241);
  await page.keyboard.down("Shift");
  await drag(1200, 630, 1150, 600);
  await page.keyboard.up("Shift");
  assert.equal((await item("sticky").first().boundingBox()).x, 119);
  await drag(800, 720, 290, 720, "middle");
  assert.equal(await item("sticky").count(), 1);
  await mouse.move(640, 630);
  await mouse.down();
  await mouse.move(640, 305);
  assert.equal((await item("sticky").boundingBox()).y, 206);
  await key("Escape");
  await mouse.up();
  await mouse.click(950, 700, { button: "right" });
  await page.getByText("Только в пределах экрана").click();
  await key("Escape");
  await drag(640, 630, 640, 305);
  assert.equal((await item("sticky").boundingBox()).y, 211);
});
