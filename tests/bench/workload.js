// Run inside either webview, against a pre-populated disposable profile.
(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const find = (selector) => document.querySelector(selector);
  const until = async (test) => {
    for (let i = 0; i < 500; i++) {
      if (test()) return;
      await wait(20);
    }
    throw Error("Load timeout: " + document.body.innerText.slice(0, 300));
  };
  await until(() => find(".world"));
  const board = find(".boardTitle b").textContent;
  if (board === "media") {
    await until(
      () =>
        find(".paper canvas") &&
        find(".model canvas") &&
        [...document.querySelectorAll(".picture img")].filter(
          (i) => i.naturalWidth,
        ).length === 3,
    );
  } else if (board === "cards") await until(() => find(".sticky"));
  else if (board !== "empty") throw Error("Invalid board");
  await document.fonts.ready;
  await new Promise(requestAnimationFrame);
  report(
    "ready " +
      [
        board,
        innerWidth,
        innerHeight,
        document.querySelectorAll(".object").length,
      ].join(" "),
  );
  await wait(2500);
  report("idle");
  await wait(4000);
  const stage = find(".stage");
  const point = (type, x, y) =>
    stage.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        button: 1,
        buttons: 4,
        clientX: x,
        clientY: y,
      }),
    );
  const initial = find(".world").style.transform;
  let frames = 0,
    active = true;
  const frame = () => {
    if (active) {
      frames++;
      requestAnimationFrame(frame);
    }
  };
  report("pan");
  const start = performance.now();
  requestAnimationFrame(frame);
  point("pointerdown", 600, 400);
  for (let i = 1; i <= 240; i++) {
    await wait(Math.max(0, start + (i * 1000) / 30 - performance.now()));
    point(
      "pointermove",
      600 + Math.round(115 * Math.sin((i * Math.PI) / 40)),
      400 + Math.round(60 * Math.sin((i * Math.PI) / 30)),
    );
    if (i === 20 && find(".world").style.transform === initial)
      throw Error("Camera did not move");
  }
  point("pointerup", 600, 400);
  active = false;
  report("done " + frames);
})().catch((err) => report("error " + err));
