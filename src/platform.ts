import { t } from "./i18n";
import { invoke, isTauri } from "@tauri-apps/api/core";

function decode(value?: string) {
  return value
    ? Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
    : undefined;
}

export function unpackFile(bytes: Uint8Array<ArrayBuffer>) {
  const end = bytes.indexOf(10);
  if (end < 0) throw Error(t("Повреждено вложение"));
  const type = new TextDecoder().decode(bytes.subarray(0, end));
  return new Blob([bytes.subarray(end + 1)], { type });
}
export type DroppedFile = { id: number; name: string };
export const desktop = isTauri()
  ? {
      async dropped({ id, name }: DroppedFile) {
        const bytes = await invoke<ArrayBuffer>("read_drop", { id });
        const blob = unpackFile(new Uint8Array(bytes));
        return new File([blob], name, { type: blob.type });
      },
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
