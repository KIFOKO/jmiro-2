export type ListStyle = "bullet" | "number";
const marker = /^(\s*)([-•]|\d+\.)[ \t]+/;

export function listStyle(text: string): ListStyle | undefined {
  const match = marker.exec(text);
  return match ? (match[2].endsWith(".") ? "number" : "bullet") : undefined;
}

export function formatList(text: string, style: ListStyle) {
  const lines = text.split("\n");
  const clear =
    lines.every((line) => !line.trim() || listStyle(line) === style) &&
    !!text.trim();
  let index = 1;
  return lines
    .map((line) => {
      if (!line.trim() && lines.length > 1) return line;
      const body = line.replace(marker, "$1");
      return clear
        ? body
        : body.replace(
            /^(\s*)/,
            "$1" + (style === "bullet" ? "• " : index++ + ". "),
          );
    })
    .join("\n");
}

function replace(
  input: HTMLTextAreaElement,
  value: string,
  start: number,
  end: number,
  select = false,
) {
  input.setRangeText(value, start, end, select ? "select" : "end");
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function toggleList(input: HTMLTextAreaElement, style: ListStyle) {
  const { value, selectionStart: a, selectionEnd: b } = input;
  const start = value.slice(0, a).lastIndexOf("\n") + 1;
  const stop = value.indexOf("\n", b > a && value[b - 1] === "\n" ? b - 1 : b);
  const end = stop < 0 ? value.length : stop;
  replace(
    input,
    formatList(value.slice(start, end), style),
    start,
    end,
    a !== b,
  );
}

export function continueList(input: HTMLTextAreaElement) {
  const { value, selectionStart: a, selectionEnd: b } = input;
  if (a !== b) return false;
  const start = value.slice(0, a).lastIndexOf("\n") + 1;
  const line = value.slice(start, a);
  const match = marker.exec(line);
  if (!match) return false;
  const [, indent, prefix] = match;
  if (!line.slice(match[0].length).trim() && (!value[a] || value[a] === "\n"))
    replace(input, "", start, a);
  else {
    const next = prefix.endsWith(".") ? parseInt(prefix, 10) + 1 + "." : prefix;
    replace(input, "\n" + indent + next + " ", a, a);
  }
  return true;
}
