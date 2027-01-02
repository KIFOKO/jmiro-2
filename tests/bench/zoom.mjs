import { chromium } from "playwright-core";
// Run with node tests/bench/zoom.mjs [dist directory] after pnpm build.
// The persistent workspace is simulated inside a fresh browser context.
const browser = await chromium.launch();
const p = await browser.newPage({ viewport: { width: 1300, height: 850 } });
await p.route("http://localhost/**", (r) =>
  r.fulfill({
    path:
      (process.argv[2] || "dist") +
      (new URL(r.request().url()).pathname === "/"
        ? "/index.html"
        : new URL(r.request().url()).pathname),
  }),
);
await p.goto("http://localhost/");
await p.waitForSelector(".stage");
await p.evaluate(async () => {
  const db = await new Promise((r) => {
    let q = indexedDB.open("jmiro");
    q.onsuccess = () => r(q.result);
  });
  const tx = db.transaction("data", "readwrite");
  const blocks = Array.from({ length: 1600 }, (_, i) => ({
    x: ((i % 40) - 20) * 224,
    y: (Math.floor(i / 40) - 20) * 224,
    w: 196,
    h: 185,
    id: "n" + i,
    ...(i % 4
      ? { kind: "sticky", text: "Карточка " + i, color: "#ffdd66" }
      : { kind: "image", src: "./puffin.webp" }),
  }));
  tx.objectStore("data").put(
    {
      active: "foo",
      boards: [
        {
          id: "foo",
          blocks,
          cam: { x: 0, y: 0, z: 1 },
          name: "test",
          icon: "X",
        },
      ],
    },
    "workspace",
  );
  await new Promise((r) => (tx.oncomplete = r));
});
await p.reload();
await p.waitForSelector(".stage");
await p.waitForTimeout(500);
console.log(
  await p.evaluate(async () => {
    let dt = [],
      last = performance.now(),
      stage = document.querySelector(".stage");
    for (let i = 0; i < 60; i++) {
      if (i < 14)
        stage.dispatchEvent(
          new WheelEvent("wheel", {
            bubbles: true,
            deltaY: 160,
            clientX: 650,
            clientY: 425,
          }),
        );
      await new Promise(requestAnimationFrame);
      let now = performance.now();
      dt.push(Math.round(now - last));
      last = now;
    }
    return {
      maxFrameMs: Math.max(...dt),
      zoom: document.querySelector(".zoom").textContent,
      dt,
      images: document.images.length,
      objects: document.querySelectorAll(".object").length,
    };
  }),
);
await browser.close();
