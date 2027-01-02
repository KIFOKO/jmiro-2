import { UpdateNotice } from "./UpdateNotice";
import { touchNavigation } from "./touch";
import { t } from "./i18n";
import { theme } from "./Boards";
import { desktop, type DroppedFile } from "./platform";
import { useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource-variable/caveat";
import "./style.css";
import { Editor } from "./editor";
import { UI } from "./UI";
import { Canvas } from "./Canvas";
import { cleanup, load, save } from "./storage";

function App({ ed }: { ed: Editor }) {
  useSyncExternalStore(ed.subscribe, () => ed.uiVersion);
  return (
    <main
      style={theme(ed)}
      className={ed.data.gray ? "gray" : ed.data.light ? "light" : ""}
    >
      <Canvas ed={ed} />
      <UI ed={ed} />
      <UpdateNotice />
    </main>
  );
}
load()
  .then((data) => {
    document.documentElement.lang = data.language || "ru";
    void cleanup(data);
    const ed = new Editor(data);
    touchNavigation(ed);
    const api = desktop;
    if (api) {
      Object.assign(window, {
        jmiroDrop({
          files,
          x,
          y,
        }: {
          files: DroppedFile[];
          x: number;
          y: number;
        }) {
          if (ed.dialog || ed.fullDocument || ed.menu === "boards") return;
          if (document.activeElement instanceof HTMLElement)
            document.activeElement.blur();
          ed.addFiles(files, ed.world(x, y));
        },
        async jmiroClose() {
          if (document.activeElement instanceof HTMLElement)
            document.activeElement.blur();
          ed.stopPan();
          try {
            try {
              await ed.room?.flush();
            } catch {
              ed.notify(t("Есть неподтверждённые правки"));
              return;
            }
            await save("workspace", ed.data);
            await api.close();
          } catch {
            ed.notify(
              t(
                "Запись не удалась. Проверьте свободное место и повторите закрытие",
              ),
            );
          }
        },
      });
    }
    window.addEventListener("pointermove", ed.movePointer);
    window.addEventListener("pointerup", ed.up);
    window.addEventListener("keydown", ed.key);
    window.addEventListener("keyup", ed.shiftChanged);
    window.addEventListener("copy", ed.onCopy);
    window.addEventListener("paste", ed.onPaste);
    window.addEventListener("wheel", ed.wheel, { passive: false });
    window.addEventListener("resize", ed.redraw);
    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") {
        ed.space = false;
        ed.redraw();
      }
    });
    window.addEventListener("pointercancel", () => {
      if (ed.gesture?.mode !== "pan" && ed.gesture?.mode !== "eraser") return;
      ed.stopPan();
      ed.gesture = undefined;
      ed.persist();
    });
    window.addEventListener("blur", () => {
      ed.stopPan();
      if (document.activeElement instanceof HTMLTextAreaElement)
        document.activeElement.blur();
      ed.space = false;
      if (ed.gesture) {
        ed.gesture = undefined;
        ed.draft = undefined;
        ed.marquee = undefined;
        ed.persist();
      }
    });
    createRoot(document.getElementById("root")!).render(<App ed={ed} />);
    ed.persist();
  })
  .catch((error) => {
    const root = document.getElementById("root")!;
    root.style.color = "white";
    root.textContent = t("Не удалось открыть хранилище. ") + String(error);
  });
