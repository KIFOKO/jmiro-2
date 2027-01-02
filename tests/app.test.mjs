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
    await click("Все доски");
    await page.getByText("Новая доска").click();
    await page.getByPlaceholder("Название доски").fill("Идеи");
    await page.getByRole("button", { name: "🚀", exact: true }).click();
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
    assert.equal(await page.locator(".outline").count(), 1);
    assert.equal(await page.locator(".multiple [data-resize]").count(), 4);
    assert.equal(await page.locator("[data-handle],[data-pin]").count(), 0);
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
    await click("Рисование (B)");
    await drag(695, 340, 750, 445);
    const marks = page.locator(".pageInk path");
    assert.equal(await marks.count(), 1);
    const first = await marks.first().getAttribute("d");
    await key("e");
    await mouse.click(720, 388);
    await page.locator(".pageInk mask path").waitFor({ state: "attached" });
    await key("Control+z");
    assert.equal(await marks.count(), 1);
    assert.equal(await marks.first().getAttribute("d"), first);
    await key("b");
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
    await click("Все доски");
    await page.getByText("Новая доска").click();
    await page.getByPlaceholder("Название доски").fill("Доска");
    await page.getByText("Создать доску").click();
    await click("Рисование (B)");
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
    assert.ok(
      await page
        .locator(".comment textarea")
        .evaluate((el) => el === document.activeElement),
    );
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
    await page.getByText("Файл", { exact: true }).waitFor();
    const choice = page.waitForEvent("filechooser");
    await page.getByText("Файл", { exact: true }).click();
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
    await click("Все доски");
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
    await drag(504, 350, 450, 306);
    const box = await rect.boundingBox();
    assert.equal(box.width % 24, 0);
    assert.equal(box.height % 24, 0);
    assert.equal(box.x + box.width, 744);
    assert.equal(box.y + box.height, 518);
    await key("c");
    await mouse.click(600, 415);
    const avatar = item("comment");
    await page.locator(".outline.attached").waitFor();
    await input("Здесь");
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
    assert.match(style, /text-align: right/);
    assert.match(style, /justify-content: end/);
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
  await actions.click("Все доски");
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
    ["dotted", "7px", "30px", "rgb(20, 184, 135)", "rgb(186, 147, 255)"],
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

test("Масштаб ссылки меняет разрешение отрисовки и сохраняет точку под курсором", async (t) => {
  const { page, item } = await blank(t);
  await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "https://example.org/");
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData }));
  });
  const title = item("link").locator("strong");
  await title.waitFor();
  const card = item("link");
  const initial = await card.boundingBox();
  const x = initial.x + 75,
    y = Math.round(initial.y + 32);
  for (const z of [1.35, 8, 1, 0.25]) {
    await page.locator(".stage").dispatchEvent("wheel", {
      clientX: x,
      clientY: y,
      ctrlKey: true,
      deltaY:
        -Math.log((z * initial.width) / (await card.boundingBox()).width) /
        0.009,
    });
    await page.getByText(Math.round(z * 100) + "%", { exact: true }).waitFor();
    const box = await card.boundingBox();
    assert.ok(Math.abs(box.width - initial.width * z) < 0.1);
    assert.ok(Math.abs(box.x + 75 * z - x) < 0.1);
    assert.ok(Math.abs(box.y + (y - initial.y) * z - y) < 0.1);
    assert.ok((await title.evaluate((el) => el.currentCSSZoom)) >= z);
  }
});

test("Инерция ПКМ зависит от скорости, останавливается по нажатию и после паузы", async (t) => {
  const { page } = await blank(t);
  await page.clock.install({ time: new Date("2026-01-01T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T10:00:01Z"));
  const position = () =>
    page
      .locator(".world")
      .evaluate((el) => new DOMMatrix(el.style.transform).e);
  const point = (type, x, time) =>
    page.evaluate(
      ({ type, x, time }) => {
        const event = new PointerEvent(type, {
          bubbles: true,
          button: 2,
          clientX: x,
          clientY: 400,
        });
        Object.defineProperty(event, "timeStamp", { value: time });
        document.querySelector(".stage").dispatchEvent(event);
      },
      { type, x, time },
    );
  const initial = await position();
  await point("pointerdown", 300, 0);
  for (let i = 1; i <= 48; i++) await point("pointermove", 300 + i * 5, i);
  await point("pointerup", 540, 48);
  const released = await position();
  assert.equal(released - initial, 240);
  await page.clock.runFor(250);
  const mid = await position();
  await page.clock.runFor(250);
  const late = await position();
  assert.ok(mid - released > 740 && mid - released < 840);
  assert.ok(late - mid > 150 && late - mid < 300);
  await page.clock.runFor(700);
  assert.equal((await position()) - released, 1050);

  await point("pointerdown", 540, 1200);
  await point("pointermove", 300, 1248);
  await point("pointerup", 300, 1248);
  await page.clock.runFor(96);
  const caught = await position();
  assert.ok(caught < late - 240);
  await point("pointerdown", 300, 1344);
  await page.clock.runFor(150);
  assert.equal(await position(), caught);
  await point("pointermove", 410, 1510);
  await point("pointerup", 410, 1640);
  await page.clock.runFor(900);
  assert.ok(Math.abs((await position()) - caught - 110) < 0.01);

  await point("pointerdown", 410, 2600);
  await point("pointermove", 550, 2632);
  await point("pointermove", 514, 2648);
  await point("pointerup", 514, 2648);
  const turned = await position();
  await page.clock.runFor(100);
  assert.ok((await position()) < turned);
});

test("Очередь превью ограничивает одновременные загрузки и ждёт окончания жеста", async (t) => {
  const { page, mouse } = await blank(t);
  let requests = 0;
  let resume;
  const gate = new Promise((resolve) => {
    resume = resolve;
  });
  await page.route("http://localhost/preview-*.png", async (route) => {
    requests++;
    await gate;
    await route.fulfill({ path: "public/logo.png" });
  });
  await page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const req = indexedDB.open("jmiro");
      req.onsuccess = () => resolve(req.result);
    });
    const blocks = Array.from({ length: 9 }, (_, i) => ({
      id: String(i),
      kind: "image",
      x: -300 + (i % 3) * 160,
      y: -250 + Math.floor(i / 3) * 160,
      w: 150,
      h: 150,
      src: "./preview-" + i + ".png",
    }));
    const tx = db.transaction("data", "readwrite");
    tx.objectStore("data").put(
      {
        active: "test",
        light: false,
        boards: [
          {
            id: "test",
            name: "Картинки",
            icon: "📌",
            blocks,
            cam: { x: 0, y: 0, z: 1 },
          },
        ],
      },
      "workspace",
    );
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
  });
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => document.querySelectorAll(".picture img").length >= 4,
    );
    await mouse.move(200, 300);
    await mouse.down({ button: "middle" });
    await mouse.move(300, 300);
    resume();
    await page.waitForFunction(
      () => document.querySelectorAll(".preview.ready").length >= 4,
    );
    assert.equal(requests, 4);
    await mouse.up({ button: "middle" });
    await page.waitForFunction(
      () => document.querySelectorAll(".preview.ready").length === 9,
    );
    assert.equal(requests, 9);
  } finally {
    resume();
  }
});

test("Импорт не прерывает перемещение камеры", async (t) => {
  const { page, mouse, item } = await blank(t);
  const x = () =>
    page
      .locator(".world")
      .evaluate((el) => new DOMMatrix(el.style.transform).e);
  const initial = await x();
  await mouse.move(150, 300);
  await mouse.down({ button: "middle" });
  await mouse.move(250, 300);
  await page.locator("input[type=file]").setInputFiles("public/logo.png");
  await mouse.move(360, 300);
  await mouse.up({ button: "middle" });
  await item("image").locator(".ready").waitFor();
  assert.equal((await x()) - initial, 210);
});

test("Категории, поиск, профиль и оформление переживают перезапуск", async (t) => {
  const { page, click } = await blank(t);
  await page.locator(".brand .logo").click();
  await click("Действия с доской");
  await page.getByText("Название и значок").click();
  await page.getByTitle("Категория").selectOption("team");
  await page.getByTitle("Владелец").selectOption("shared");
  await page.getByText("Сохранить", { exact: true }).click();
  await click("Все доски");
  await click("Профиль");
  await page.getByPlaceholder("Ваше имя").fill("Тест");
  await page.getByText("Сохранить", { exact: true }).click();
  await click("Все доски");
  await click("Настройки");
  await page.getByRole("tab", { name: "Оформление" }).click();
  await page.getByText("Светлая", { exact: true }).click();
  await page.getByRole("tab", { name: "Оформление" }).click();
  await page.getByText("Тёплый", { exact: true }).click();
  await page.getByRole("switch").click();
  await page.getByLabel("Контраст сетки").fill("75");
  await page.getByTitle("Свой акцент").fill("#8b33ee");
  await click("Закрыть");
  await page.getByText("Сохранено").waitFor();
  await page.reload();
  await page.locator("main.light").waitFor();
  assert.equal(
    await page
      .locator("main")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(255, 237, 207)",
  );
  assert.equal(
    await page
      .locator(".titlebar")
      .evaluate((el) => getComputedStyle(el).boxShadow),
    "none",
  );
  assert.equal(await page.locator(".gridBackground path").count(), 2);
  assert.equal(
    Number(
      await page
        .locator(".gridBackground path")
        .first()
        .getAttribute("opacity"),
    ),
    0.048 * 0.75,
  );
  assert.equal(
    await page
      .locator(".brand .logo")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(139, 51, 238)",
  );
  await click("Все доски");
  await page.getByText("Сторонние", { exact: true }).click();
  assert.equal(await page.locator("nav .boardRow").count(), 1);
  await page
    .locator("nav section")
    .filter({ hasText: "В папках" })
    .getByText("Проверка")
    .waitFor();
  await page.getByPlaceholder("Поиск по доскам").fill("нет такой");
  assert.equal(await page.locator("nav .boardRow").count(), 0);
  await click("Профиль");
  assert.equal(await page.getByPlaceholder("Ваше имя").inputValue(), "Тест");
});

test("Пустые комментарии не остаются на доске и в истории", async (t) => {
  const { page, key, mouse, input, item, click } = await blank(t);
  await key("n");
  await mouse.click(600, 415);
  assert.equal(
    await page
      .locator(".sticky textarea")
      .evaluate((el) => getComputedStyle(el).overflowX),
    "hidden",
  );
  await input("Блок");
  await key("c");
  await mouse.click(600, 415);
  await page.locator(".attachment").getByText(/Блок/).waitFor();
  await input("  \n ");
  assert.equal(await item("comment").count(), 0);
  await key("c");
  await mouse.click(300, 600);
  await input("Черновик");
  await item("comment").click();
  await page.locator(".comment textarea").fill("");
  await click("Закрыть");
  assert.equal(await item("comment").count(), 0);
  await key("Control+z");
  await item("comment").click();
  assert.equal(
    await page.locator(".comment textarea").inputValue(),
    "Черновик",
  );
  await click("Удалить комментарий");
  await page.getByText("Сохранено").waitFor();
  await page.reload();
  await item("sticky").waitFor();
  assert.equal(await item("comment").count(), 0);
});

test("Текст внутри фигур, поворот и сплошной фон текста", async (t) => {
  const { page, key, mouse, input, click, item, drag } = await blank(t);
  await key("r");
  await mouse.click(550, 340);
  const cursors = await page
    .locator("[data-rotate]")
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).cursor));
  assert.equal(new Set(cursors).size, 4);
  await item("rect").dblclick();
  await input("Блок");
  await click("Зачёркнутый");
  await click("Полужирный");
  await click("Цвет текста");
  await page.locator(".colors .palette button").nth(2).click();
  const letter = item("rect").locator(".letter");
  assert.equal(await letter.innerText(), "Блок");
  await click("Фон");
  await page.locator(".colors .palette button").last().click();
  assert.equal(
    await letter.evaluate((el) => el.style.backgroundClip),
    "content-box",
  );
  assert.deepEqual(
    await letter.evaluate((el) => [
      el.style.textDecoration,
      el.style.fontWeight,
      el.style.color,
    ]),
    ["line-through", "700", "rgb(20, 184, 135)"],
  );
  assert.equal(
    await item("rect").locator("svg").getAttribute("stroke"),
    "var(--accent)",
  );
  await key("t");
  await mouse.click(400, 630);
  await input("Заголовок");
  await click("Фон");
  await page.locator(".colors .palette button").last().click();
  const text = item("text").locator(".letter");
  const size = () =>
    text.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const before = await size();
  await drag(660, 667, 850, 774);
  assert.ok((await size()) > before);
  await page.getByText("Сохранено").waitFor();
  await page.reload();
  assert.equal(
    await text.evaluate((el) => el.style.backgroundColor),
    "rgb(38, 37, 41)",
  );
});

test("Перетаскивание толщины даёт один шаг отмены, заголовок уходит за экран вместе с группой", async (t) => {
  const { page, drag, key, click, item } = await blank(t);
  await key("g");
  await drag(330, 260, 1050, 680);
  await click("Обводка группы");
  const range = await page.getByTitle("Толщина").boundingBox();
  const y = range.y + range.height / 2;
  await drag(range.x + 19, y, range.x + range.width - 5, y);
  const width = () =>
    item("group").evaluate((el) => parseFloat(el.style.borderWidth));
  assert.ok((await width()) >= 22);
  await key("Control+z");
  assert.equal(await width(), 4);
  await page.locator(".stage").dispatchEvent("wheel", {
    ctrlKey: true,
    clientX: 720,
    clientY: 470,
    deltaY: -240,
  });
  await page.getByText("800%").waitFor();
  const title = await page.locator(".groupTitle").boundingBox();
  assert.ok(title.y + title.height < 0);
});

test("Клавиши выделенного аудио, видео, GIF, изображения, PDF и презентации", async (t) => {
  const { page, key, click, item, drag } = await blank(t);
  const file = page.locator("input[type=file]");
  // Twelve seconds of silent PCM with a small RIFF header.
  const size = 8000 * 12;
  const wav = Buffer.alloc(size + 44, 128);
  wav.write("RIFF");
  wav.writeUInt32LE(36 + size, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(size, 40);
  await file.setInputFiles({
    name: "test.wav",
    mimeType: "audio/wav",
    buffer: wav,
  });
  await item("audio").locator(".ready").waitFor();
  await key("ArrowRight");
  await key("ArrowDown");
  assert.deepEqual(
    await page.locator("audio").evaluate((el) => [el.currentTime, el.volume]),
    [5, 0.9],
  );
  await key("Space");
  await page.waitForFunction(() => !document.querySelector("audio").paused);
  await drag(1390, 170, 30, 170, "middle");
  assert.ok(
    await page
      .locator("audio")
      .evaluate((el) => !el.paused && el.getBoundingClientRect().right < 0),
  );
  await drag(30, 170, 1390, 170, "middle");
  await key("Space");
  await page.waitForFunction(() => document.querySelector("audio").paused);
  await file.setInputFiles("tests/media/test.webm");
  await item("video").locator(".ready").waitFor();
  await key("Space");
  await page.waitForFunction(() => !document.querySelector("video").paused);
  await key("Space");
  await key("ArrowLeft");
  assert.deepEqual(
    await page.locator("video").evaluate((el) => [el.paused, el.currentTime]),
    [true, 0],
  );
  await file.setInputFiles("tests/media/test.gif");
  await item("gif").locator(".ready").waitFor();
  await key("Space");
  await item("gif").locator("canvas").waitFor();
  await file.setInputFiles("public/logo.png");
  await item("image").locator(".ready").waitFor();
  await key("ArrowRight");
  assert.match(
    await item("image").evaluate((el) => el.style.transform),
    /rotate\(90deg\)/,
  );
  await file.setInputFiles("tests/bench/slides.pdf");
  await item("pdf").locator(".ready").waitFor();
  await key("ArrowRight");
  await page.getByText("2 / 2").waitFor();
  await click("Как презентация");
  await key("ArrowLeft");
  await item("slides").getByText("1 / 2").waitFor();
  await key("End");
  await page.getByText("2 / 2").waitFor();
  await page.getByText("Сохранено").waitFor();
  await page.reload();
  await item("audio").locator(".ready").waitFor();
});

test("Тёрка удаляет только часть карандашного штриха и поддерживает отмену", async (t) => {
  const { page, key, drag, item, mouse, click } = await blank(t);
  await key("r");
  await drag(430, 360, 760, 490);
  const rect = await item("rect").boundingBox();
  await key("b");
  await page.locator(".brush input").fill("14");
  await drag(330, 410, 950, 410);
  await click("Тёрка (E)");
  const slider = page.locator(".brush input");
  assert.equal(await slider.inputValue(), "32");
  assert.equal(await page.locator(".brush .palette").count(), 0);
  const cuts = item("draw").locator("mask path");
  await mouse.move(530, 250);
  await mouse.down();
  await mouse.move(530, 530);
  await cuts.waitFor({ state: "attached" });
  await mouse.up();
  assert.equal(await item("draw").count(), 1);
  assert.deepEqual(await item("rect").boundingBox(), rect);
  assert.equal(await cuts.getAttribute("stroke-width"), "32");
  await key("Control+z");
  assert.equal(await cuts.count(), 0);
  await key("Control+Shift+z");
  assert.equal(await cuts.count(), 1);
  await key("e");
  await mouse.click(680, 410);
  assert.equal(await cuts.count(), 2);
  await page.getByText("Сохранено").waitFor();
  await page.reload();
  await item("draw").waitFor();
  assert.equal(await cuts.count(), 2);
  await key("e");
  await drag(310, 410, 980, 410);
  assert.equal(await item("draw").count(), 0);
  assert.deepEqual(await item("rect").boundingBox(), rect);
});

test("Центрирование, списки для выделенных строк и продолжение ввода", async (t) => {
  const { page, key, mouse, click, item } = await blank(t);
  await key("t");
  await mouse.click(555, 360);
  const field = page.locator("textarea");
  await click("Нумерованный список");
  await page.keyboard.insertText("Первая");
  await key("Enter");
  await page.keyboard.insertText("Вторая");
  assert.equal(await field.inputValue(), "1. Первая\n2. Вторая");
  await key("Enter");
  await key("Enter");
  await page.keyboard.insertText("Итог");
  await field.evaluate((el) =>
    el.setSelectionRange(0, el.value.lastIndexOf("\n")),
  );
  await key("Control+Shift+8");
  assert.equal(await field.inputValue(), "• Первая\n• Вторая\nИтог");
  await key("Control+Enter");
  const text = item("text").locator(".letter");
  assert.deepEqual(
    await text.evaluate((el) => [el.style.textAlign, el.style.justifyContent]),
    ["center", "center"],
  );
  await click("Нумерованный список");
  assert.equal(await text.innerText(), "1. Первая\n2. Вторая\n3. Итог");
  await click("Нумерованный список");
  assert.equal(await text.innerText(), "Первая\nВторая\nИтог");
  await key("Enter");
  await field.fill("- пункт");
  await key("Enter");
  assert.equal(await field.inputValue(), "- пункт\n- ");
});

test("Перенос файлов, статистика, участники и контекстное меню доски", async (t) => {
  const { page, mouse, key, click, item, input } = await blank(t);
  assert.equal(
    await page.locator("input[type=file]").getAttribute("accept"),
    null,
  );
  await key("n");
  await mouse.click(930, 655);
  await input("Карточка");
  await page.evaluate(async () => {
    const dataTransfer = new DataTransfer();
    const blob = await (await fetch("/logo.png")).blob();
    dataTransfer.items.add(
      new File([blob], "картинка.PNG", { type: "image/png" }),
    );
    document.querySelector(".stage").dispatchEvent(
      new DragEvent("drop", {
        dataTransfer,
        clientX: 440,
        clientY: 360,
        bubbles: true,
      }),
    );
  });
  const image = await item("image").boundingBox();
  assert.equal(image.x + image.width / 2, 440);
  assert.equal(image.y + image.height / 2, 360);
  await click("О доске");
  const counts = page.locator(".boardInfo b");
  assert.deepEqual(await counts.allInnerTexts(), ["2", "1", "1", "0"]);
  await page.getByText("Локальный список имён").click();
  await page.getByPlaceholder("Имя участника").fill("Анна");
  await key("Enter");
  assert.deepEqual(await counts.allInnerTexts(), ["2", "1", "1", "1"]);
  await page.getByText("Сохранено").waitFor();
  await page.reload();
  await click("О доске");
  assert.deepEqual(await counts.allInnerTexts(), ["2", "1", "1", "1"]);
  await click("Все доски");
  await page.locator(".boardRow.current").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Название и значок" }).click();
  assert.equal(await page.getByTitle("Категория").locator("option").count(), 2);
  await page.getByPlaceholder("Название доски").fill("Новая");
  await page.getByText("Сохранить", { exact: true }).click();
  assert.equal(await page.locator(".boardTitle b").innerText(), "Новая");
});

test("ПКМ на неактивной доске, локальная видимость и удаление", async (t) => {
  const { page, click } = await blank(t);
  const inactive = page.locator(".boardRow:not(.current)");
  const menu = async (name) => {
    await click("Все доски");
    assert.equal(await page.locator(".boards > .danger").count(), 0);
    await inactive.click({ button: "right" });
    await page.getByRole("menuitem", { name }).click();
  };
  await menu("Название и значок");
  await page.getByPlaceholder("Название доски").fill("Другая");
  await page.getByText("Сохранить", { exact: true }).click();
  assert.equal(await page.locator(".boardTitle b").innerText(), "Проверка");
  await menu("Локальные отметки");
  await page.getByRole("button", { name: "Публичная" }).click();
  await click("Закрыть");
  await page.getByText("Сохранено").waitFor();
  await page.reload();
  await click("Все доски");
  await inactive.locator('[aria-label="Локальные отметки"]').waitFor();
  await inactive.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Удалить доску" }).click();
  assert.match(await page.getByRole("dialog").innerText(), /Другая/);
  await page.getByRole("button", { name: "Удалить", exact: true }).click();
  await click("Все доски");
  assert.equal(await page.locator(".boardRow").count(), 1);
  assert.match(await page.locator(".boardRow").innerText(), /Проверка/);
});

test("Палитра, видимый цвет заливки и несколько действий со слоями в одном меню", async (t) => {
  const { page, click, key, mouse, input, item } = await blank(t);
  for (const [i, name] of ["А", "Б", "В"].entries()) {
    await key("n");
    await mouse.click(400 + i * 160, 430);
    await input(name);
  }
  await click("Фон");
  const colors = page.locator(".colors .palette button");
  assert.equal(await colors.count(), 30);
  assert.equal(await colors.last().getAttribute("title"), "#262529");
  await colors.nth(10).click();
  assert.equal(
    await page
      .locator('[title="Фон"] .colorDot')
      .evaluate((el) => el.style.backgroundColor),
    await item("sticky")
      .last()
      .locator(".letter")
      .evaluate((el) => el.style.backgroundColor),
  );
  assert.equal(
    await page
      .locator(".props [title=Удалить],.props [title=Дублировать]")
      .count(),
    0,
  );
  await mouse.click(740, 420, { button: "right" });
  const action = (name) => page.getByRole("menuitem", { name }).click();
  const order = async () => (await item("sticky").allInnerTexts()).join("");
  await action("На слой ниже");
  assert.equal(await order(), "АВБ");
  await action("На слой ниже");
  assert.equal(await order(), "ВАБ");
  await action("На слой выше");
  assert.equal(await order(), "АВБ");
  await action("На передний план");
  assert.equal(await order(), "АБВ");
  await action("На задний план");
  assert.equal(await order(), "ВАБ");
  await action("Дублировать");
  assert.equal(await order(), "ВАБВ");
  await mouse.click(790, 480, { button: "right" });
  await action("Удалить");
  assert.equal(await order(), "ВАБ");
});

test("Выделение внутри группы вблизи, общий поворот и перенос издалека", async (t) => {
  const { page, mouse, key, drag, item, input } = await blank(t);
  await key("g");
  await drag(220, 200, 1220, 740);
  for (const x of [500, 920]) {
    await key("n");
    await mouse.click(x, 450);
    await input("Блок");
  }
  await key("Escape");
  await drag(304, 299, 1070, 590);
  assert.equal(
    await page.locator(".object.selected[data-kind=sticky]").count(),
    2,
  );
  assert.equal(await page.locator(".object.selected.frame").count(), 0);
  await key("Escape");
  await mouse.click(310, 660);
  await page.keyboard.down("Shift");
  await drag(211, 200, 990, -39);
  await page.keyboard.up("Shift");
  const angles = await page
    .locator(".object")
    .evaluateAll((els) => els.map((el) => el.style.transform));
  assert.deepEqual(angles, Array(3).fill("rotate(90deg)"));
  const first = await item("sticky").first().boundingBox();
  assert.ok(
    Math.abs(first.x + first.width / 2 - 740) < 1 &&
      Math.abs(first.y + first.height / 2 - 250) < 1,
  );
  await key("Control+z");
  await key("Escape");
  await page.locator(".stage").dispatchEvent("wheel", {
    ctrlKey: true,
    clientX: 720,
    clientY: 470,
    deltaY: 115,
  });
  const group = await item("group").boundingBox(),
    card = await item("sticky").first().boundingBox();
  const title = await page.locator(".groupTitle").boundingBox();
  assert.ok(title.width <= group.width);
  await drag(card.x + 30, card.y + 30, card.x + 110, card.y + 65);
  assert.ok(
    Math.abs((await item("group").boundingBox()).x - group.x - 80) < 0.1,
  );
});

test("Равные интервалы, размеры, направляющие при растягивании и приоритет сетки", async (t) => {
  const { page, mouse, key, drag, item } = await blank(t);
  for (const x of [180, 380, 580, 1050]) {
    await key("r");
    await drag(x, 300, x + 130, 430);
  }
  await mouse.click(1200, 660, { button: "right" });
  await page.getByText("Показывать расстояния").click();
  await key("Escape");
  await mouse.move(1100, 360);
  await mouse.down();
  await mouse.move(834, 360);
  const rect = item("rect").last();
  assert.equal((await rect.boundingBox()).x, 780);
  assert.deepEqual(await page.locator(".dimension output").allInnerTexts(), [
    "70",
    "70",
    "70",
  ]);
  await mouse.up();
  await mouse.move(910, 430);
  await page.locator(".blockSize").waitFor();
  assert.equal(await page.locator(".blockSize").innerText(), "130 × 130");
  await mouse.down();
  await mouse.move(960, 434);
  assert.equal((await rect.boundingBox()).height, 130);
  assert.ok((await page.locator(".guide").count()) > 0);
  await mouse.up();
  await mouse.click(1200, 660, { button: "right" });
  for (const title of [
    "Движение блоков по сетке",
    "Масштабирование по сетке",
    "Диагональные",
  ])
    await page.getByText(title, { exact: true }).click();
  await key("Escape");
  await drag(812, 350, 817, 353);
  const pos = await rect.boundingBox();
  assert.equal((pos.x - 720) % 24, 0);
  assert.equal(Math.abs(pos.y - 470) % 24, 0);
  await drag(
    pos.x + pos.width,
    pos.y + pos.height,
    pos.x + pos.width + 27,
    430,
  );
  const scaled = await rect.boundingBox();
  assert.equal(scaled.width % 24, 0);
  assert.equal(scaled.height % 24, 0);
});

test("Поиск по тексту, названиям и содержимому PDF и слайдов, локальные реакции", async (t) => {
  const { page, click, key, mouse, input, item } = await blank(t);
  await key("n");
  await mouse.click(300, 300);
  await input("Зелёный берег");
  await key("g");
  await mouse.click(960, 300);
  await key("Enter");
  await input("Зеленый");
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/bench/slides.pdf");
  await page.locator(".paper canvas").waitFor();
  await click("Поиск на доске");
  const field = page.getByPlaceholder("Найти текст на доске");
  await field.fill("зеленый");
  const results = page.locator(".boardSearch nav button");
  assert.equal(await results.count(), 2);
  await field.fill("СЛАЙД 2");
  await results.click();
  await page.getByText("2 / 2").waitFor();
  await click("Закрыть поиск");
  await click("Как презентация");
  await key("Control+f");
  await field.fill("Проверка");
  await results.click();
  await page.getByText("1 / 2").waitFor();
  assert.equal(await item("slides").count(), 1);
  await click("Закрыть поиск");
  await click("Реакции на весь экран");
  await click("Реакция 🔥");
  await page.locator(".burst").waitFor();
  await page.locator(".burst").waitFor({ state: "detached" });
  assert.equal(await item("emoji").count(), 0);
});

test("Жёсткая сетка для всех типов блоков, включая медиа, линии и повёрнутые фигуры", async (t) => {
  const { page, mouse, key, drag } = await blank(t);
  const kinds = [
    "group",
    "sticky",
    "text",
    "rect",
    "ellipse",
    "diamond",
    "triangle",
    "draw",
    "emoji",
    "image",
    "gif",
    "audio",
    "video",
    "model",
    "pdf",
    "slides",
    "link",
  ];
  await page.getByText("Сохранено").waitFor();
  await page.evaluate(async (kinds) => {
    const db = await new Promise((resolve) => {
      const req = indexedDB.open("jmiro");
      req.onsuccess = () => resolve(req.result);
    });
    const blocks = kinds.map((kind, i) => ({
      kind,
      id: kind,
      w: 123,
      h: 93,
      x: -576 + (i % 6) * 192 + 5,
      y: -288 + Math.floor(i / 6) * 192 + 5,
      angle: kind === "diamond" ? 35 : 0,
      text: "X",
      url: "https://example.com",
      path: "M0 0 L123 93",
    }));
    const tx = db.transaction("data", "readwrite");
    tx.objectStore("data").put(
      {
        active: "grid",
        light: false,
        boards: [
          {
            id: "grid",
            name: "Тест",
            icon: "📌",
            cam: { x: 0, y: 0, z: 1 },
            snapMove: true,
            snapSize: true,
            guides: true,
            diagonals: true,
            blocks,
          },
        ],
      },
      "workspace",
    );
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
  }, kinds);
  await page.reload();
  await page.locator(".frame").waitFor();
  for (const kind of kinds) {
    await key("Escape");
    const el = page.locator('[data-kind="' + kind + '"]');
    const before = await el.boundingBox();
    const x = before.x + before.width / 2,
      y = before.y + before.height / 2;
    await drag(x, y, x + 25, y + 27);
    const handle = await page.locator('[data-resize="4"]').boundingBox();
    await drag(handle.x + 5, handle.y + 5, handle.x + 26, handle.y + 25);
    const dims = await el.evaluate((el) =>
      ["left", "top", "width", "height"].map((k) => parseFloat(el.style[k])),
    );
    assert.ok(
      dims.every((v) => v % 24 === 0),
      kind + " " + dims,
    );
  }
  for (const kind of ["l", "a"]) {
    await key(kind);
    await drag(305, 803, 556, 861);
    const pin = page.locator('[data-handle="to"]');
    const p = await pin.boundingBox();
    await drag(p.x + 5, p.y + 5, p.x + 46, p.y + 12);
    const ends = await page
      .locator('[data-handle="from"],[data-handle="to"]')
      .evaluateAll((els) =>
        els.flatMap((el) => [el.cx.baseVal.value, el.cy.baseVal.value]),
      );
    assert.equal(ends.length, 4);
    assert.ok(
      ends.every((v) => v % 24 === 0),
      kind + " " + ends,
    );
    await key("Delete");
  }
});

test("Общая рамка, сортировка, пропорциональное масштабирование и отмена", async (t) => {
  const { page, key, drag, item, click } = await blank(t);
  for (const [x, y] of [
    [320, 220],
    [865, 250],
    [510, 600],
  ]) {
    await key("r");
    await drag(x, y, x + 144, y + 120);
  }
  await key("Control+a");
  assert.equal(await page.locator(".outline").count(), 1);
  assert.equal(await page.locator("[data-pin]").count(), 0);
  const positions = () =>
    item("rect").evaluateAll((els) =>
      els.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x, y, width, height];
      }),
    );
  const original = await positions();
  await click("Упорядочить блоки");
  const sorted = await positions();
  assert.equal(sorted[0][0], sorted[2][0]);
  assert.equal(sorted[0][1], sorted[1][1]);
  assert.equal(sorted[1][0] - sorted[0][0], 192);
  const { x, y } = await page
    .locator('.multiple [data-resize="4"]')
    .boundingBox();
  await drag(x + 5, y + 5, x + 173, y + 149);
  assert.deepEqual(await positions(), [
    [320, 220, 216, 180],
    [608, 220, 216, 180],
    [320, 472, 216, 180],
  ]);
  await key("Control+z");
  assert.deepEqual(await positions(), sorted);
  await key("Control+z");
  assert.deepEqual(await positions(), original);
});

test("Команды, значки, серый интерфейс и два языка после перезапуска", async (t) => {
  const { page, click } = await blank(t);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Все доски");
  await button("Новая папка");
  await page.getByPlaceholder("Название папки").fill("Лаборатория");
  assert.equal(await page.locator(".boardIcons svg").count(), 48);
  await button("⚛️");
  await button("Создать папку");
  await click("Добавить доску в папку");
  await page.getByPlaceholder("Название доски").fill("Эксперимент");
  await button("🎮");
  await button("Создать доску");
  await click("Все доски");
  await click("Настройки");
  await page.getByRole("tab", { name: "Оформление" }).click();
  await button("Серая");
  await page.getByRole("tab", { name: "Глобальные" }).click();
  await button("English");
  await page.getByText("Release date").waitFor();
  assert.equal(
    await page.locator("#global time").getAttribute("datetime"),
    "2027-01-02",
  );
  await click("Close");
  await page.getByText("Saved").waitFor();
  await page.reload();
  await page.locator("main.gray").waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
  await click("All boards");
  const section = page
    .locator("nav section")
    .filter({ hasText: "Лаборатория" });
  assert.equal(await section.locator(".boardRow b").innerText(), "Эксперимент");
  assert.equal(await section.locator("svg.boardSymbol").count(), 2);
  await click("Settings");
  await page.getByRole("tab", { name: "General" }).click();
  await button("Русский");
  await click("Закрыть");
  await click("Все доски");
  await click("Изменить папку");
  await page.getByPlaceholder("Название папки").fill("Группа 2");
  await button("Сохранить");
  await page
    .locator("nav section")
    .filter({ hasText: "Группа 2" })
    .getByText("Эксперимент")
    .waitFor();
});

async function enableSnap(page) {
  await page.mouse.click(1250, 730, { button: "right" });
  for (const name of ["Движение блоков по сетке", "Масштабирование по сетке"])
    await page.getByText(name).click();
  await page.keyboard.press("Escape");
}
test("Сетка показывает только точные направляющие при переносе и растягивании", async (t) => {
  const { page, key, drag, mouse, item } = await blank(t);
  // One aligned target, another three pixels off.
  for (const x of [336, 723]) {
    await key("r");
    await drag(x, 182, x + 144, 302);
  }
  await enableSnap(page);
  await key("r");
  await drag(912, 542, 1056, 662);
  await mouse.move(982, 602);
  await mouse.down();
  await mouse.move(407, 602);
  const guide = page.locator(".guide");
  assert.equal(await guide.count(), 1);
  await mouse.move(791, 602);
  assert.equal(await guide.count(), 0);
  await mouse.move(310, 602);
  await mouse.up();
  const h = await page.locator('[data-resize="4"]').boundingBox();
  await mouse.move(h.x + 5, h.y + 5);
  await mouse.down();
  await mouse.move(481, 663);
  assert.equal(await guide.count(), 1);
  await mouse.move(723, 663);
  assert.equal(await guide.count(), 0);
  await mouse.up();
  const box = await item("rect").last().boundingBox();
  assert.equal(box.x + box.width, 720);
});

test("Карандаш с сеткой не растягивает точки и узкие штрихи", async (t) => {
  const { page, key, drag, mouse, item } = await blank(t);
  await enableSnap(page);
  await key("b");
  await page.getByLabel("Толщина").fill("11");
  await mouse.click(301, 242);
  await drag(430, 308, 662, 308);
  await drag(705, 341, 705, 345);
  await page.getByText("Сохранено").waitFor();
  await page.reload();
  await item("draw").first().waitFor();
  const strokes = await item("draw")
    .locator("svg")
    .evaluateAll((els) =>
      els.map((svg) => {
        const m = svg.querySelector("path").getScreenCTM();
        return [
          m.a,
          m.d,
          svg.getAttribute("stroke-width"),
          svg.width.baseVal.value % 24,
          svg.height.baseVal.value % 24,
        ];
      }),
    );
  assert.deepEqual(strokes, Array(3).fill([1, 1, "11", 0, 0]));
});

test("Задача, Markdown, статусы, поиск, реакции и преобразование", async (t) => {
  const { page, mouse, click, key, input, item } = await blank(t);
  await click("Вставить блок");
  await page.getByText("Задача", { exact: true }).click();
  await mouse.click(470, 400);
  await input("Экран загрузки");
  const task = item("task"),
    panel = page.locator(".taskPanel");
  const outline = () =>
    task.locator(".letter").evaluate((e) => getComputedStyle(e).outlineColor);
  const empty = await outline();
  const desc = panel.locator(".cm-content");
  await desc.fill("  ");
  assert.equal(await outline(), empty);
  await desc.fill("# Проверить\n- Старт\n\n---\n\n1. Звук");
  await panel.locator(".mdH1").waitFor();
  await desc.evaluate((e) => {
    const word = e.querySelector(".mdH1").lastChild;
    window.getSelection().setBaseAndExtent(word, 0, word, 9);
  });
  await page.waitForTimeout(80);
  await panel.getByTitle("Полужирный").click();
  await panel.getByText("Просмотр").click();
  assert.equal(await panel.locator("h1 strong").textContent(), "Проверить");
  for (const s of ["hr", "ul", "ol"])
    assert.equal(await panel.locator(".taskPreview " + s).count(), 1);
  assert.match(await task.innerText(), /Экран загрузки/);
  const accent = await outline();
  assert.notEqual(accent, empty);
  assert.equal(await page.locator('.props [title="Фон"]').count(), 0);
  const colors = new Set();
  for (const status of ["active", "idea", "rejected", "done", "todo"]) {
    await panel.locator('[data-status="' + status + '"]').click();
    colors.add(
      await task
        .locator(".letter")
        .evaluate((e) => getComputedStyle(e).backgroundColor),
    );
    assert.equal(await outline(), accent);
  }
  assert.equal(colors.size, 5);
  await panel.getByText("Выполнено").click();
  await click("Реакция на блок");
  await click("Реакция 👍");
  await key("Escape");
  await key("n");
  await mouse.click(765, 405);
  await input("Проверка");
  const before = await item("sticky").boundingBox();
  await click("Преобразовать в задачу");
  assert.deepEqual(await item("task").last().boundingBox(), before);
  await page.getByText("Сохранено", { exact: true }).first().waitFor();
  await page.reload();
  await task.nth(1).waitFor();
  assert.match(
    await page.locator(".blockReactions").first().innerText(),
    /👍\s*1/,
  );
  await click("Поиск на доске");
  await page.locator(".boardSearch select").selectOption("open");
  assert.equal(await page.locator(".boardSearch nav button").count(), 1);
  await page.locator(".boardSearch select").selectOption("tasks");
  assert.equal(await page.locator(".boardSearch nav button").count(), 2);
  await page.locator(".boardSearch input").fill("Звук");
  assert.equal(await page.locator(".boardSearch nav button").count(), 1);
});

test("Телефон — свайп, тап, углы, поворот, pinch, меню и панель задачи", async (t) => {
  const { page, key, input, item } = await blank(t);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 5,
  });
  await page.setViewportSize({ width: 390, height: 815 });
  const send = async (type, ...points) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  const tap = async (x, y) => {
    await send("touchStart", [x, y]);
    await send("touchEnd");
  };
  const drag = async (x, y, dx, dy) => {
    await send("touchStart", [x, y]);
    await send("touchMove", [x + dx, y + dy]);
    await send("touchEnd");
  };
  const handle = async (sel, dx, dy) => {
    const box = await page.locator(sel).boundingBox();
    await drag(box.x + box.width / 2, box.y + box.height / 2, dx, dy);
  };
  await key("n");
  await tap(195, 350);
  await page.locator(".mobileInput textarea").fill("Телефон");
  await page.setViewportSize({ width: 390, height: 360 });
  const field = await page.locator(".mobileInput").boundingBox();
  assert.ok(field.y >= 0 && field.y + field.height <= 360);
  await page.getByTitle("Завершить ввод", { exact: true }).click();
  await page.setViewportSize({ width: 390, height: 815 });
  await key("Escape");
  const b = item("sticky");
  const before = await b.boundingBox();
  await drag(192, 350, 28, 40);
  assert.equal(await page.locator(".selected.object").count(), 0);
  assert.equal((await b.boundingBox()).x, before.x + 28);
  await tap(220, 390);
  await page.locator(".selected.object").waitFor();
  assert.equal(await page.locator("[data-resize]").count(), 4);
  assert.equal(await page.locator("[data-rotate]").count(), 1);
  await page.setViewportSize({ width: 840, height: 352 });
  const bar = await page.locator(".props").boundingBox();
  assert.ok(
    bar.y >= 285 &&
      bar.x + bar.width <= (await page.locator(".rightBottom").boundingBox()).x,
  );
  await page.setViewportSize({ width: 390, height: 815 });
  await drag(220, 390, -30, 0);
  const moved = await b.boundingBox();
  assert.equal(moved.width, before.width);
  assert.equal(moved.x, before.x - 2);
  await handle('[data-resize="4"]', 15, 24);
  assert.ok((await b.boundingBox()).width > before.width);
  await handle("[data-rotate]", -58, 23);
  assert.match(await b.evaluate((e) => e.style.transform), /rotate/);
  const rotated = await b.boundingBox();
  const turn = await page.locator("[data-rotate]").boundingBox();
  assert.ok(
    turn.x + turn.width / 2 > rotated.x + rotated.width &&
      turn.y + turn.height / 2 > rotated.y + rotated.height,
  );
  await send("touchStart", [100, 340], [270, 340]);
  await send("touchMove", [70, 300], [310, 384]);
  await send("touchEnd");
  await page.waitForFunction(
    () => document.querySelector(".zoom").textContent !== "100%",
  );
  await page.getByTitle("Меню доски").click();
  await page.locator(".context").waitFor();
  await key("Escape");
  await tap(200, 380);
  await page.getByTitle("Преобразовать в задачу").click();
  await page.locator(".taskPanel .cm-content").fill("Мобильная задача");
  await page.setViewportSize({ width: 390, height: 360 });
  await page.locator(".taskPanel header button").click();
  for (const sel of [".top", ".rightTop", ".leftbar .tools:not(.history)"]) {
    const box = await page.locator(sel).boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 361, JSON.stringify(box));
  }
});

test("Автор, общая смена цвета, преобразование с потерей метаданных и полный экран", async (t) => {
  const { page, key, mouse, input, item, click } = await blank(t);
  await click("Все доски");
  await click("Профиль");
  await page.getByPlaceholder("Ваше имя").fill("Тест");
  await page.getByText("Сохранить", { exact: true }).click();
  for (const x of [300, 600]) {
    await key("n");
    await mouse.click(x, 450);
    await input("Блок " + x);
  }
  await click("Показать автора");
  assert.equal(await page.locator(".cardAuthor").textContent(), "Тест");
  await click("Скрыть автора");
  await key("Control+a");
  await page.locator('.batchCards [title="#7ae1ce"]').click();
  assert.deepEqual(
    await item("sticky")
      .locator(".letter")
      .evaluateAll((els) => els.map((e) => e.style.backgroundColor)),
    ["rgb(122, 225, 206)", "rgb(122, 225, 206)"],
  );
  await click("Преобразовать в задачу");
  assert.deepEqual(await page.locator(".cardAuthor").allTextContents(), [
    "Тест",
    "Тест",
  ]);
  await key("Escape");
  await item("task").first().click();
  await click("Развернуть редактор");
  const editor = page.locator(".cm-content");
  await editor.click();
  await page.keyboard.type("# Example");
  await key("Enter");
  await page.keyboard.type("**Important**");
  await page.locator(".mdStrongEmphasis").waitFor();
  assert.ok(
    await page
      .locator(".mdH1")
      .evaluate((e) => parseFloat(getComputedStyle(e).fontSize) > 24),
  );
  assert.ok((await editor.boundingBox()).height > 600);
  await click("Свернуть редактор");
  await click("Преобразовать в карточку");
  await page.getByText("Отмена", { exact: true }).click();
  assert.equal(await item("task").count(), 2);
  await click("Преобразовать в карточку");
  await page.getByText("Подтвердить").click();
  assert.equal(await item("sticky").count(), 1);
  await click("Преобразовать в задачу");
  assert.equal((await editor.innerText()).trim(), "");
  await click("Реакция на блок");
  await click("Реакция 👍");
  await click("Реакция на блок");
  await click("Реакция 🎉");
  await key("Escape");
  await mouse.move(350, 400);
  await mouse.wheel(0, 2000);
  for (let n = 0; n < 6; n++) await click("Отдалить");
  await page.locator(".blockReactions").waitFor();
  const strip = await page.locator(".blockReactions").boundingBox();
  assert.ok(strip.width <= (await item("task").first().boundingBox()).width);
});

test("Напоминание о выпуске только для новой версии, переход вручную", async (t) => {
  const { page } = await open(t, "");
  await page.addInitScript(() => {
    window.JmiroAndroid = {
      latestRelease() {
        window.jmiroRelease(
          "https://github.com/KIFOKO/jmiro-2/releases/tag/v1.1.99",
        );
      },
      open(url) {
        window.opened = url;
      },
    };
  });
  await page.reload();
  await page.locator(".world").waitFor({ state: "attached" });
  assert.equal(await page.locator(".updateNotice").count(), 0);
  await page.evaluate(() =>
    window.jmiroRelease(
      "https://github.com/KIFOKO/jmiro-2/releases/tag/v1.3.2",
    ),
  );
  await page.getByText("Открыть выпуск").click();
  assert.equal(
    await page.evaluate(() => window.opened),
    "https://github.com/KIFOKO/jmiro-2/releases/tag/v1.3.2",
  );
});
