import { useLayoutEffect } from "react";
import type { Editor } from "./editor";

// Only the editor routes keyboard events. Mounted previews register their own actions.
export function useFileKeys(
  ed: Editor,
  id: string | undefined,
  handler: (event: KeyboardEvent) => boolean,
) {
  useLayoutEffect(() => {
    if (!id) return;
    ed.fileKeys.set(id, handler);
    return () => {
      ed.fileKeys.delete(id);
    };
  }, [ed, id, handler]);
}
