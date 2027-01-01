import { chromium } from "playwright-core";
import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const dir = await mkdtemp(path.join(tmpdir(), "jmiro-"));
const server = spawn(process.execPath, ["server/server.mjs"], {
  env: { ...process.env, JMIRO_DATA: dir, PORT: "0" },
});
const app = spawn(path.resolve("src-tauri/target/release/jmiro-2.exe"), [], {
  stdio:"inherit",
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
      "--remote-debugging-port=9222 --disable-gpu",
    WEBVIEW2_USER_DATA_FOLDER: path.join(dir, "webview"),
  },
});
console.log("Started Jmiro pid",app.pid);
app.on("exit",(code,signal)=>console.log("App exited",code,signal));
let browser;
try {
  const lines = createInterface({ input: server.stdout })[
    Symbol.asyncIterator
  ]();
  const port = (await lines.next()).value.split(" ").pop();
  const code = (await lines.next()).value.split(" ").pop();
  for (let i = 0; i < 60 && !browser; i++) {
    await delay(500);
    if (i === 14)
      console.log(
        execFileSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            `
    Get-Process -Id ${app.pid} | Format-List Name,Path,MainWindowTitle,Id,Responding,CPU
    Get-CimInstance Win32_Process | Where-Object { $_.ParentProcessId -eq ${app.pid} } | Format-Table Name,ProcessId
    Get-CimInstance Win32_Process -Filter "name='msedgewebview2.exe'" | Select-Object -First 1 -ExpandProperty CommandLine
    netstat -an | Select-String '9222'
    exit 0`,
          ],
          { encoding: "utf8" },
        ),
      );
    browser = await chromium
      .connectOverCDP(i % 2 ? "http://[::1]:9222" : "http://127.0.0.1:9222", {
        timeout: 3000,
      })
      .catch((e) => {
        if (i === 15 || i === 59) console.error(e.message);
      });
    if (app.exitCode != null) throw Error("Application exited " + app.exitCode);
  }
  if (!browser) throw Error("WebView2 unavailable");
  const context = browser.contexts()[0];
  const page = context.pages()[0] || (await context.waitForEvent("page"));
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => console.error(e.message));
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  try {
    await page.locator(".world").waitFor({ state: "attached" });
    await page.getByTitle("Все доски", { exact: true }).click();
    await click("Общие доски");
    await page
      .getByLabel("Сервер", { exact: true })
      .fill("http://127.0.0.1:" + port);
    await page.getByPlaceholder("Имя устройства").fill("Windows");
    await page.getByPlaceholder("Приглашение или код").fill(code);
    await click("Подключиться");
    await page.getByPlaceholder("Название доски").fill("Shared");
    await click("Создать общую доску");
    await page.locator(".roomStatus.online").waitFor();
    await page.keyboard.press("n");
    await page.mouse.click(410, 320);
    await page.locator("textarea").fill("Windows WebView2");
    await page.keyboard.press("Control+Enter");
    await page
      .locator(".roomStatus")
      .filter({ hasText: "Подключено" })
      .waitFor();
    await page.locator(".roomStatus").click();
    await click("Доступ");
    await click("Пригласить");
    await page.locator("input[readonly]").waitFor();
    await page.locator('.serverPanel [title="Закрыть"]').click();
    server.kill();
    await page.locator(".roomStatus.offline").waitFor();
    await page.keyboard.press("n");
    await page.mouse.click(620, 400);
    if (
      (await page.locator("textarea").count()) ||
      (await page.locator("[data-kind=sticky]").count()) !== 1
    )
      throw Error("Offline state");
    console.log(
      "Windows WebView2 OK: connection, edit, invite, read-only on disconnect",
    );
  } catch (e) {
    console.error(
      page.url(),
      (await page.locator("body").innerText()).slice(-400),
    );
    throw e;
  }
} finally {
  await browser?.close();
  app.kill();
  server.kill();
}
