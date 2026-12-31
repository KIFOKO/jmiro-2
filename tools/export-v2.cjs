// One-time exporter. Run with the 0.2 Electron executable and a COPY of the profile.
const { app, BrowserWindow, protocol } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const [profile, destination] = process.argv.slice(2);
if (!profile || !destination)
  throw Error("Expected profile copy and new export directory");
app.setPath("userData", path.resolve(profile));
protocol.registerSchemesAsPrivileged([
  {
    scheme: "jmiro",
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);
app
  .whenReady()
  .then(async () => {
    const files = path.join(destination, "files");
    await fs.mkdir(destination, { mode: 0o700 });
    await fs.mkdir(files);
    protocol.handle(
      "jmiro",
      () =>
        new Response("<!doctype html>", {
          headers: { "Content-Type": "text/html" },
        }),
    );
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    await win.loadURL("jmiro://app/index.html");
    const read = (key) =>
      win.webContents.executeJavaScript(`(async()=>{
    const db=await new Promise((ok,fail)=>{
      const r=indexedDB.open("jmiro",1);
      r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);
    });
    try {
      const item=await new Promise((ok,fail)=>{
        const r=db.transaction("data").objectStore("data").get(${JSON.stringify(key)});
        r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);
      });
      if(item instanceof Blob) return {type:item.type,bytes:await item.arrayBuffer()};
      return item;
    }finally{db.close()}
  })()`);
    const workspace = await read("workspace");
    const refs = new Set(
      workspace.boards
        .flatMap((b) => b.blocks.flatMap((i) => [i.src, i.thumb]))
        .filter((k) => k?.startsWith("file:")),
    );
    for (const key of refs) {
      if (!/^file:[a-f0-9-]+$/.test(key)) throw Error("Invalid key");
      const { type, bytes } = await read(key);
      if (!(bytes instanceof ArrayBuffer) || /[\r\n]/.test(type))
        throw Error("Bad attachment");
      const file = path.join(files, key.slice(5));
      await fs.writeFile(file, type + "\n");
      await fs.appendFile(file, new Uint8Array(bytes));
    }
    await fs.writeFile(
      path.join(destination, "workspace.json"),
      JSON.stringify({ version: 1, workspace }),
    );
    console.log(workspace.boards.length, "boards,", refs.size, "attachments");
    app.exit(0);
  })
  .catch((err) => {
    console.error(err);
    app.exit(1);
  });
