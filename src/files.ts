import { t, translateError } from "./i18n";
import { desktop } from "./platform";
import { block, uid, type Kind, type Point } from "./geometry";
import { save, rememberFile } from "./storage";
const formats = {
  image: ".png,.jpg,.jpeg,.webp,.avif,.bmp,.svg",
  gif: ".gif",
  audio: ".mp3,.ogg,.oga,.opus,.wav,.flac,.aac,.m4a,.weba",
  video: ".mp4,.webm,.mov,.m4v,.ogv",
  model: ".glb,.gltf,.obj,.stl",
  pdf: ".pdf,.doc,.docx,.odt,.rtf,.txt",
  slides: ".ppt,.pptx,.odp",
};
export async function asset(blob: Blob) {
  const key = "file:" + uid();
  await save(key, blob);
  rememberFile(key, blob);
  return key;
}
export async function thumbnail(
  input: CanvasImageSource,
  w: number,
  h: number,
) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 360 / Math.max(w, h));
  canvas.width = Math.max(1, w * scale);
  canvas.height = Math.max(1, h * scale);
  canvas.getContext("2d")!.drawImage(input, 0, 0, canvas.width, canvas.height);
  return asset(
    await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(Error(t("Миниатюра недоступна")))),
        "image/webp",
        0.82,
      ),
    ),
  );
}
export async function pdfTask(blob: Blob) {
  const pdf = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  return pdf.getDocument({
    data: await blob.arrayBuffer(),
    useSystemFonts: true,
    useWasm: false,
  });
}
export async function importFile(file: File, p: Point) {
  const ext = file.name.split(".").pop()!.toLowerCase();
  let kind = Object.entries(formats).find(([, accept]) =>
    accept.split(",").includes("." + ext),
  )?.[0] as Kind | undefined;
  if (!kind && file.type.startsWith("video/")) kind = "video";
  if (!kind && file.type.startsWith("image/")) kind = "image";
  if (!kind && file.type.startsWith("audio/")) kind = "audio";
  if (!kind)
    throw Error(t("Формат файла «") + file.name + t("» не поддерживается"));
  let blob: Blob = file;
  let width = 400,
    height = 310,
    thumb;
  if (kind === "pdf" || kind === "slides") {
    if (ext !== "pdf") {
      if (!desktop) throw Error(t("Для импорта нужен Jmiro 2 с LibreOffice"));
      try {
        blob = new Blob(
          [
            await desktop.convert(
              ext,
              new Uint8Array(await file.arrayBuffer()),
            ),
          ],
          { type: "application/pdf" },
        );
      } catch (error) {
        throw Error(
          typeof error === "string"
            ? translateError(error)
            : t(
                "Не удалось преобразовать файл. Проверьте установку LibreOffice.",
              ),
        );
      }
    }
    const task = await pdfTask(blob);
    try {
      const doc = await task.promise;
      const page = await doc.getPage(1);
      const initial = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: 360 / Math.max(initial.width, initial.height),
      });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvas, viewport }).promise;
      thumb = await thumbnail(canvas, canvas.width, canvas.height);
      const scale = Math.min(560 / initial.width, 460 / initial.height);
      width = initial.width * scale;
      height = initial.height * scale + 40;
    } finally {
      await task.destroy();
    }
  } else if (kind === "audio") {
    width = 370;
    height = 106;
    if (!file.type.startsWith("audio/")) {
      const mime: Record<string, string> = {
        mp3: "mpeg",
        m4a: "mp4",
        opus: "ogg",
        oga: "ogg",
        weba: "webm",
      };
      blob = file.slice(0, file.size, "audio/" + (mime[ext] || ext));
    }
  } else if (kind !== "model") {
    const url = URL.createObjectURL(file);
    try {
      let source: HTMLVideoElement | HTMLImageElement;
      if (kind === "video") {
        const video = document.createElement("video");
        video.muted = true;
        await new Promise<void>((res, rej) => {
          video.onloadeddata = () => res();
          video.onerror = () =>
            rej(Error(t("Не удалось открыть видео. Проверьте кодек.")));
          video.src = url;
        });
        source = video;
        width = video.videoWidth;
        height = video.videoHeight;
      } else {
        const img = new Image();
        img.src = url;
        await img.decode();
        source = img;
        width = img.naturalWidth;
        height = img.naturalHeight;
      }
      thumb = await thumbnail(source, width, height);
      const scale = Math.min(1, 520 / width, 420 / height);
      width *= scale;
      height *= scale;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return block(kind, p.x - width / 2, p.y - height / 2, width, height, {
    text: file.name,
    src: await asset(blob),
    thumb,
  });
}
export async function linkBlock(value: string, p: Point) {
  const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password)
    throw Error(t("Некорректная ссылка"));
  const data = await desktop?.preview(url.href).catch(() => undefined);
  let thumb;
  if (data?.image) {
    try {
      const bitmap = await createImageBitmap(new Blob([data.image]));
      thumb = await thumbnail(bitmap, bitmap.width, bitmap.height);
      bitmap.close();
    } catch {}
  }
  const h = thumb ? 288 : 145;
  return block("link", p.x - 170, p.y - h / 2, 340, h, {
    url: url.href,
    thumb,
    text: data?.text || url.hostname,
    description: data?.description || url.href,
  });
}
