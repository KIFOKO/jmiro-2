import { useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource-variable/caveat";
import "./style.css";
import { Editor } from "./editor";
import { UI } from "./UI";
import { Canvas } from "./Canvas";
import { cleanup, load } from "./storage";

function App({ ed }: { ed: Editor }) {
  useSyncExternalStore(ed.subscribe, () => ed.version);
  return (
    <main className={ed.data.light ? "light" : ""}>
      <Canvas ed={ed} />
      <UI ed={ed} />
    </main>
  );
}
load()
  .then((data) => {
    cleanup(data);
    const ed = new Editor(data);
    window.addEventListener("pointermove", ed.movePointer);
    window.addEventListener("pointerup", ed.up);
    window.addEventListener("keydown", ed.key);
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
    window.addEventListener("blur", () => {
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
    root.textContent = "Не удалось открыть хранилище. " + String(error);
  });
