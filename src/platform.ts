import { invoke, isTauri } from "@tauri-apps/api/core";

function decode(value?: string) {
  return value
    ? Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
    : undefined;
}

export const desktop = isTauri()
  ? {
      async clipboard() {
        const data = await invoke<{ text: string; image?: string }>(
          "clipboard",
        );
        return { text: data.text, image: decode(data.image) };
      },
      async preview(url: string) {
        const card = await invoke<{
          text: string;
          description: string;
          image?: string;
        }>("preview", { url });
        return { ...card, image: decode(card.image) };
      },
      open: (url: string) => invoke<void>("open", { url }),
      convert: (ext: string, data: Uint8Array) =>
        invoke<ArrayBuffer>("convert", data, {
          headers: { "x-extension": ext },
        }),
      read: (key: string) => invoke<ArrayBuffer>("read_data", { key }),
      write: (key: string, data: Uint8Array) =>
        invoke<void>("write_data", data, { headers: { "x-key": key } }),
      close: () => invoke<void>("finish_close"),
    }
  : undefined;
