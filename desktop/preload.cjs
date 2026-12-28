const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desktop", {
  clipboard: () => ipcRenderer.invoke("clipboard"),
  preview: (url) => ipcRenderer.invoke("preview", url),
  open: (url) => ipcRenderer.invoke("open", url),
  convert: (ext, bytes) => ipcRenderer.invoke("convert", ext, bytes),
});
