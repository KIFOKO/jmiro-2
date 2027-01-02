import { createHash, randomUUID } from "node:crypto";

export const statuses = [
  "idea",
  "todo",
  "active",
  "review",
  "blocked",
  "done",
  "rejected",
];
export const media = [
  "image",
  "gif",
  "audio",
  "video",
  "pdf",
  "model",
  "slides",
];
function check(ok, error = "invalid") {
  if (!ok) throw Error(error);
}
function inside(group, block) {
  const dx = block.x + block.w / 2 - group.x - group.w / 2;
  const dy = block.y + block.h / 2 - group.y - group.h / 2;
  const angle = ((group.angle || 0) * Math.PI) / 180;
  return (
    Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)) <= group.w / 2 &&
    Math.abs(dy * Math.cos(angle) - dx * Math.sin(angle)) <= group.h / 2
  );
}

// All calls use the live board. A version follows the brief across unrelated
// board revisions, but cannot be reused after a snapshot restore.
export function agentCall(board, name, args, locked, save, author = "MCP") {
  const { id: boardId, epoch } = board;
  check(args && (!args.boardId || args.boardId === boardId), "denied");
  const blocks = JSON.parse(board.blocks);
  const groups = blocks.filter((b) => b.kind === "group");
  const version = (b) =>
    createHash("sha256")
      .update(JSON.stringify([epoch, b.id, b.text || "", b.description || ""]))
      .digest("hex");
  const summary = (b) => ({
    boardId,
    taskId: b.id,
    title: b.text || "",
    status: b.status || "todo",
    author: b.author,
    createdAt: b.createdAt,
    assignee: b.assignee,
    closedBy: b.closedBy,
    version: version(b),
    hasDescription: !!b.description?.trim(),
    groups: groups
      .filter((g) => inside(g, b))
      .map((g) => ({ id: g.id, title: g.text })),
  });
  function detail(b) {
    const links = new Set();
    for (const c of blocks) {
      if (c.from?.id === b.id) links.add(c.to?.id);
      if (c.to?.id === b.id) links.add(c.from?.id);
      if (c.anchor?.id === b.id) links.add(c.id);
    }
    return {
      ...summary(b),
      description: b.description || "",
      result: b.result,
      resultVersion: b.resultVersion,
      related: blocks
        .filter((item) => links.has(item.id))
        .map(({ id, kind, text, url }) => ({ id, kind, text, url })),
    };
  }
  if (name === "search_tasks" || name === "list_blocks") {
    const {
      offset = 0,
      query = "",
      status,
      groupId,
      withoutDescription,
      open,
    } = args;
    check(
      Number.isSafeInteger(offset) && offset >= 0 && typeof query === "string",
    );
    const group = groupId && groups.find((g) => g.id === groupId);
    if (groupId) check(group);
    const matching = blocks.filter(
      (b) =>
        (name === "list_blocks" || b.kind === "task") &&
        (!group || inside(group, b)) &&
        (!status || b.status === status) &&
        (!open || !["done", "rejected"].includes(b.status)) &&
        (!withoutDescription || !b.description?.trim()) &&
        (!query ||
          [b.text, b.description, b.author, b.assignee, b.result]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase())),
    );
    return {
      boardId,
      board: board.name,
      revision: board.rev,
      total: matching.length,
      items: matching.slice(offset, offset + 50).map((b) =>
        name === "search_tasks"
          ? summary(b)
          : {
              id: b.id,
              kind: b.kind,
              text: b.text,
              x: b.x,
              y: b.y,
              w: b.w,
              h: b.h,
              url: b.url,
            },
      ),
    };
  }
  if (name === "add_block") {
    const {
      kind,
      text = "",
      description = "",
      x,
      y,
      w = 200,
      h = 188,
      src,
    } = args;
    check(
      ["task", "sticky", "text", ...media].includes(kind) &&
        w > 0 &&
        h > 0 &&
        typeof text === "string",
    );
    const b = { id: randomUUID(), kind, x, y, w, h, text };
    if (media.includes(kind)) {
      check(
        typeof src === "string" && src.startsWith("remote:" + boardId + ":"),
      );
      b.src = src;
    } else if (kind === "task") {
      check(text.trim());
      Object.assign(b, {
        description,
        status: "todo",
        author,
        createdAt: new Date().toISOString(),
      });
    } else if (kind === "sticky")
      Object.assign(b, { color: "#ffefa1", author });
    blocks.push(b);
    save(blocks);
    return kind === "task" ? detail(b) : { boardId, id: b.id };
  }
  const b = blocks.find((b) => b.kind === "task" && b.id === args.taskId);
  check(b, "missing");
  if (name === "get_task") return detail(b);
  check(name === "update_task");
  check(!locked(b.id), "locked");
  check(args.version === version(b), "stale");
  check(!["done", "rejected"].includes(b.status), "closed");
  check(["active", "review", "blocked"].includes(args.status));
  check(args.result === undefined || typeof args.result === "string");
  if (args.status === "review") check(args.result?.trim());
  if (
    b.status === args.status &&
    (args.result === undefined || b.result === args.result)
  )
    return detail(b);
  check(args.previousStatus === b.status, "stale");
  b.status = args.status;
  if (args.result !== undefined) {
    b.result = args.result;
    b.resultVersion = args.version;
  }
  save(blocks);
  return detail(b);
}
