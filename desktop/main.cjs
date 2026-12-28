const {
  app,
  BrowserWindow,
  ipcMain,
  clipboard,
  protocol,
  net,
  shell,
  session,
} = require("electron");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { preview, webURL } = require("./preview.cjs");
const dist = path.resolve(__dirname, "../dist");
const origin = "jmiro://app";
app.setName("Jmiro 2");
app.setDesktopName("jmiro-2.desktop");
app.setPath(
  "userData",
  process.env.JMIRO_PROFILE || path.join(app.getPath("appData"), "jmiro-2"),
);
protocol.registerSchemesAsPrivileged([
  {
    scheme: "jmiro",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);
let win;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    win?.restore();
    win?.focus();
  });
  app.whenReady().then(() => {
    protocol.handle("jmiro", (req) => {
      const url = new URL(req.url);
      const file = path.resolve(dist, "." + decodeURIComponent(url.pathname));
      if (url.host !== "app" || !file.startsWith(dist + path.sep))
        return new Response(null, { status: 403 });
      return net.fetch(pathToFileURL(file).href);
    });
    session.defaultSession.setPermissionRequestHandler((_w, p, cb) =>
      cb(p === "fullscreen"),
    );
    session.defaultSession.setPermissionCheckHandler(
      (_w, p) => p === "fullscreen",
    );
    win = new BrowserWindow({
      width: 1440,
      height: 940,
      minWidth: 720,
      minHeight: 520,
      title: "Jmiro 2",
      icon: path.join(dist, "logo.png"),
      backgroundColor: "#191a1e",
      show: false,
      webPreferences: {
        offscreen: !!process.env.JMIRO_PROFILE,
        backgroundThrottling: !process.env.JMIRO_PROFILE,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        preload: path.join(__dirname, "preload.cjs"),
      },
    });
    win.removeMenu();
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    for (const [name, fn] of Object.entries({
      preview,
      clipboard: () => {
        const image = clipboard.readImage();
        return {
          text: clipboard.readText(),
          image: image.isEmpty() ? undefined : image.toPNG(),
        };
      },
      convert,
      open: (value) => shell.openExternal(webURL(value).href),
    })) {
      ipcMain.handle(name, (event, ...args) => {
        if (
          event.senderFrame !== win.webContents.mainFrame ||
          event.senderFrame.url !== origin + "/index.html"
        )
          throw Error("Invalid origin");
        return fn(...args);
      });
    }
    win.once("ready-to-show", () => {
      if (!process.env.JMIRO_PROFILE) {
        win.maximize();
        win.show();
      }
    });
    win.loadURL(origin + "/index.html");
  });
  app.on("window-all-closed", () => app.quit());
}

async function convert(ext, bytes) {
  if (!/^(docx?|pptx?|odt|odp|rtf|txt)$/.test(ext))
    throw Error("Формат не поддерживается");
  const dir = await fs.mkdtemp(path.join(app.getPath("temp"), "jmiro-"));
  try {
    const input = path.join(dir, "source." + ext);
    await fs.writeFile(input, bytes);
    await promisify(execFile)(
      "libreoffice",
      [
        "-env:UserInstallation=" +
          pathToFileURL(path.join(dir, "profile")).href,
        "--headless",
        "--norestore",
        "--convert-to",
        "pdf",
        "--outdir",
        dir,
        input,
      ],
      { timeout: 90000 },
    );
    return new Uint8Array(await fs.readFile(path.join(dir, "source.pdf")));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
