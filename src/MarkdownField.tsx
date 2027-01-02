import { useLayoutEffect, useRef, type RefObject } from "react";
import {
  EditorView,
  keymap,
  Decoration,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { Transaction, type Range } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { markdown, markdownKeymap } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { t } from "./i18n";

// Keep Markdown as the source of truth, including tables and pasted code.
// Show delimiters only when the caret is next to them, so they remain editable.
function decorate(view: EditorView) {
  const { state } = view,
    ranges: Range<Decoration>[] = [];
  const caret = state.selection.main;
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        const { name, from: a, to: b } = node;
        if (a === b) return;
        if (/^ATXHeading/.test(name)) {
          ranges.push(
            Decoration.line({ class: "mdHeading mdH" + name.slice(-1) }).range(
              a,
            ),
          );
        } else if (
          [
            "HeaderMark",
            "EmphasisMark",
            "StrikethroughMark",
            "CodeMark",
          ].includes(name)
        ) {
          const end =
            name === "HeaderMark" && state.sliceDoc(b, b + 1) === " "
              ? b + 1
              : b;
          if (caret.empty && caret.head >= a && caret.head < end) return;
          ranges.push(Decoration.mark({ class: "mdSyntax" }).range(a, end));
        } else if (
          [
            "Emphasis",
            "StrongEmphasis",
            "Strikethrough",
            "InlineCode",
            "FencedCode",
            "Blockquote",
            "Link",
            "ListMark",
            "TaskMarker",
            "TableHeader",
            "HorizontalRule",
          ].includes(name)
        ) {
          ranges.push(Decoration.mark({ class: "md" + name }).range(a, b));
        }
      },
    });
  }
  return Decoration.set(ranges, true);
}
const live = ViewPlugin.fromClass(
  class {
    decorations;
    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }
    update(u: ViewUpdate) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.selectionSet ||
        syntaxTree(u.startState) !== syntaxTree(u.state)
      )
        this.decorations = decorate(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);
export function MarkdownField(props: {
  field: RefObject<EditorView | null>;
  value: string;
  change: (s: string) => void;
  begin: () => void;
  end: () => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const callbacks = useRef(props);
  callbacks.current = props;
  const { field, value } = props;
  useLayoutEffect(() => {
    const view = (field.current = new EditorView({
      parent: mount.current!,
      doc: value,
      extensions: [
        history(),
        keymap.of([...markdownKeymap, ...historyKeymap, ...defaultKeymap]),
        markdown({ extensions: GFM, addKeymap: false }),
        live,
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          "aria-label": t("Описание"),
          "aria-multiline": "true",
          spellcheck: "true",
        }),
        EditorView.domEventHandlers({
          focus() {
            callbacks.current.begin();
          },
          blur() {
            callbacks.current.end();
          },
        }),
        EditorView.updateListener.of((u) => {
          if (
            u.docChanged &&
            !u.transactions.some((tr) => tr.annotation(Transaction.remote))
          )
            callbacks.current.change(u.state.doc.toString());
        }),
      ],
    }));
    return () => {
      field.current = null;
      view.destroy();
    };
  }, [field]);
  useLayoutEffect(() => {
    const v = field.current!;
    if (v.state.doc.toString() !== value)
      v.dispatch({
        changes: { from: 0, to: v.state.doc.length, insert: value },
        annotations: [
          Transaction.remote.of(true),
          Transaction.addToHistory.of(false),
        ],
      });
  }, [field, value]);
  return <div className="mdField" ref={mount} />;
}
export function format(view: EditorView, prefix: string, suffix?: string) {
  const { state } = view,
    { from, to } = state.selection.main;
  const a = suffix === undefined ? state.doc.lineAt(from).from : from;
  const text = state.sliceDoc(a, to);
  const insert =
    suffix === undefined
      ? text
          .split("\n")
          .map(
            (line, i) =>
              (prefix === "1. " ? String(i + 1) + ". " : prefix) + line,
          )
          .join("\n")
      : prefix + text + suffix;
  view.focus();
  view.dispatch({
    changes: { from: a, to, insert },
    selection: {
      anchor: a + prefix.length,
      head: a + insert.length - (suffix?.length || 0),
    },
    scrollIntoView: true,
    userEvent: "input",
  });
}
