import type { Block } from "./geometry";

const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);
const index = (blocks: Block[]) => new Map(blocks.map((b) => [b.id, b]));
// Apply only changes made by peers to the working copy AND each undo snapshot.
// Server wins concurrent edits of one field. Deletions win over edits.
export function rebase(
  base: Block[],
  remote: Block[],
  local: Block[],
  conflict = () => {},
) {
  const before = index(base),
    incoming = index(remote),
    mine = index(local);
  const result = new Map(mine);
  for (const old of base) {
    const next = incoming.get(old.id),
      current = mine.get(old.id);
    if (!next) {
      if (current && !same(old, current)) conflict();
      result.delete(old.id);
    } else if (!same(old, next)) {
      if (!current) {
        conflict();
        continue;
      }
      const updated = { ...current };
      for (const field of new Set([
        ...Object.keys(old),
        ...Object.keys(next),
      ]) as Set<keyof Block>) {
        if (same(old[field], next[field])) continue;
        if (field === "reactions") {
          const merged = { ...current.reactions };
          for (const emoji of new Set([
            ...Object.keys(old.reactions ?? {}),
            ...Object.keys(next.reactions ?? {}),
          ])) {
            const was = old.reactions?.[emoji] ?? [],
              now = next.reactions?.[emoji] ?? [];
            const users = new Set(merged[emoji]);
            for (const user of was) if (!now.includes(user)) users.delete(user);
            for (const user of now) if (!was.includes(user)) users.add(user);
            if (users.size) merged[emoji] = [...users].sort();
            else delete merged[emoji];
          }
          if (Object.keys(merged).length) updated.reactions = merged;
          else delete updated.reactions;
          continue;
        }
        if (
          !same(current[field], old[field]) &&
          !same(current[field], next[field])
        )
          conflict();
        if (next[field] === undefined) delete updated[field];
        else Object.assign(updated, { [field]: next[field] });
      }
      result.set(old.id, updated);
    }
  }
  for (const item of remote)
    if (!before.has(item.id)) result.set(item.id, item);
  const reordered = !same(
    base.filter((b) => incoming.has(b.id)).map((b) => b.id),
    remote.filter((b) => before.has(b.id)).map((b) => b.id),
  );
  const movedLocally = !same(
    base.filter((b) => mine.has(b.id)).map((b) => b.id),
    local.filter((b) => before.has(b.id)).map((b) => b.id),
  );
  const order = reordered || !movedLocally ? remote : local;
  const rest = order === remote ? local : remote;
  const out = order
    .filter((b) => result.has(b.id))
    .map((b) => result.get(b.id)!);
  const placed = new Set(out.map((b) => b.id));
  for (const b of rest)
    if (!placed.has(b.id) && result.has(b.id)) {
      if (b.kind === "group") out.unshift(result.get(b.id)!);
      else out.push(result.get(b.id)!);
    }
  return out;
}
