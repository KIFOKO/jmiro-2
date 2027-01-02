import { randomUUID } from "node:crypto";

const managers = ["admin", "owner"];
const roles = ["viewer", "editor", "admin"];
const directRoles = ["viewer", "editor"];
const permit = (ok) => {
  if (!ok) throw Error("denied");
};
function valid(ok) {
  if (!ok) throw Error("invalid");
}
function title(p) {
  valid(
    typeof p.name === "string" &&
      p.name.trim() &&
      p.name.length <= 150 &&
      typeof p.icon === "string" &&
      p.icon.length <= 40,
  );
  return p.name.trim();
}

export function collaboration({
  db,
  run,
  get,
  all,
  transaction,
  invite,
  secret,
  hash,
  presence,
}) {
  transaction(() => {
    db.exec(`
 CREATE TABLE IF NOT EXISTS teams(id TEXT PRIMARY KEY,name TEXT,icon TEXT);
 CREATE TABLE IF NOT EXISTS members(team TEXT,device TEXT,role TEXT,PRIMARY KEY(team,device));
 CREATE UNIQUE INDEX IF NOT EXISTS single_owner ON members(team) WHERE role='owner';
 CREATE TABLE IF NOT EXISTS shared(board TEXT PRIMARY KEY,team TEXT);
 CREATE TABLE IF NOT EXISTS proposals(board TEXT PRIMARY KEY,team TEXT,device TEXT);
 CREATE INDEX IF NOT EXISTS team_boards ON shared(team);
 `);
    if (!all("PRAGMA table_info(agents)").some((c) => c.name === "team"))
      db.exec(`ALTER TABLE agents ADD COLUMN team TEXT;
 ALTER TABLE agents ADD COLUMN name TEXT DEFAULT 'MCP';
 ALTER TABLE agents ADD COLUMN role TEXT DEFAULT 'editor';
 ALTER TABLE agents ADD COLUMN created INTEGER;
 ALTER TABLE agents ADD COLUMN used INTEGER;`);
  });
  const member = (team, device) =>
    get("SELECT role FROM members WHERE team=? AND device=?", team, device)
      ?.role;
  const owner = (board) =>
    get("SELECT device FROM access WHERE board=? AND role='owner'", board)
      ?.device;
  const admin = (device) =>
    !!get("SELECT admin FROM devices WHERE id=?", device)?.admin;
  const teams = (device) =>
    all(
      "SELECT id,name,icon,role FROM teams JOIN members ON id=team WHERE device=?",
      device,
    );
  const links = ` FROM boards b LEFT JOIN shared s ON b.id=s.board
 LEFT JOIN teams t ON t.id=s.team
 LEFT JOIN access a ON a.board=b.id AND a.device=?
 LEFT JOIN members m ON m.team=s.team AND m.device=?`;
  function rights({ direct, inherited }) {
    return direct === "owner" || managers.includes(inherited)
      ? "owner"
      : direct === "editor" || inherited === "editor"
        ? "editor"
        : direct || inherited;
  }
  function list(device) {
    return all(
      `SELECT b.id,b.icon,b.name,a.role direct,m.role inherited,s.team,t.name teamName,
 (SELECT team FROM proposals WHERE board=b.id AND device=a.device) pending` +
        links +
        " WHERE a.role IS NOT NULL OR m.role IS NOT NULL ORDER BY b.name",
      device,
      device,
    ).map((b) => ({ ...b, role: rights(b) }));
  }
  function access(board, device) {
    const b = get(
      "SELECT a.role direct,m.role inherited,s.team" + links + " WHERE b.id=?",
      device,
      device,
      board,
    );
    permit(b && (b.direct || b.inherited));
    return { ...b, role: rights(b) };
  }
  function join(ticket, device) {
    const team = ticket.board,
      role = ticket.role.slice(5);
    permit(
      roles.includes(role) && get("SELECT id FROM teams WHERE id=?", team),
    );
    const old = member(team, device);
    if (!old || (roles.indexOf(old) < roles.indexOf(role) && old !== "owner"))
      run("INSERT OR REPLACE INTO members VALUES(?,?,?)", team, device, role);
    return team;
  }
  function recover(device) {
    const prior = get("SELECT id FROM devices WHERE admin=1")?.id;
    if (!prior || prior === device) return;
    for (const { table, scope } of [
      { table: "access", scope: "board" },
      { table: "members", scope: "team" },
    ]) {
      run(
        `DELETE FROM ${table} WHERE device=? AND ${scope} IN (SELECT ${scope} FROM ${table} WHERE role='owner' AND device=?)`,
        device,
        prior,
      );
      run(
        `UPDATE ${table} SET device=? WHERE device=? AND role='owner'`,
        device,
        prior,
      );
    }
    run("DELETE FROM proposals WHERE device=?", prior);
  }
  // Invitations share the original one-time code table. Team roles are namespaced
  // so only a console code can ever enter administrator recovery.
  function manage(p, team) {
    const scope = team || p.board,
      field = team ? "team" : "board";
    const allowed = team ? roles : directRoles;
    switch (p.op) {
      case "agentKey": {
        const name = p.name === undefined ? "MCP" : p.name,
          role = p.role ?? "editor";
        valid(
          typeof name === "string" &&
            name.trim() &&
            name.length <= 80 &&
            directRoles.includes(role),
        );
        const code = "jm_" + secret();
        run(
          `INSERT INTO agents(id,${field},name,role,hash,created) VALUES(?,?,?,?,?,?)`,
          randomUUID(),
          scope,
          name.trim(),
          role,
          hash(code),
          Date.now(),
        );
        return { code };
      }
      case "revokeAgent":
        run(`DELETE FROM agents WHERE ${field}=? AND id=?`, scope, p.id);
        return {};
      case "invite":
        valid(
          allowed.includes(p.role) &&
            [1, 24, 168].includes(p.hours) &&
            Number.isInteger(p.uses) &&
            p.uses >= 1 &&
            p.uses <= 10,
        );
        return invite(scope, team ? "team:" + p.role : p.role, p.hours, p.uses);
      case "cancel":
        run(
          "UPDATE invites SET uses=-1 WHERE board=? AND id=? AND uses>0",
          scope,
          p.id,
        );
        return {};
      case "manage": {
        const agents = all(
          `SELECT id,name,role,created,used,expires FROM agents WHERE ${field}=? AND (expires IS NULL OR expires>?)`,
          scope,
          Date.now(),
        );
        const tickets = all(
          "SELECT id,role,uses,expires FROM invites WHERE board=? AND expires>? AND uses>0",
          scope,
          Date.now(),
        ).map((t) => ({ ...t, role: t.role.replace(/^team:/, "") }));
        if (team)
          return {
            agents,
            tickets,
            members: teamMembers(team),
            proposals: all(
              "SELECT b.id,b.name,b.icon FROM proposals p JOIN boards b ON b.id=p.board WHERE p.team=?",
              team,
            ),
            history: [],
          };
        const members = all(
          `SELECT d.id device,d.name,a.role direct,m.role inherited FROM devices d
 LEFT JOIN access a ON a.device=d.id AND a.board=?
 LEFT JOIN members m ON m.device=d.id AND m.team=(SELECT team FROM shared WHERE board=?)
 WHERE a.role IS NOT NULL OR m.role IS NOT NULL`,
          scope,
          scope,
        ).map((m) => ({ ...m, role: rights(m) }));
        return {
          agents,
          tickets,
          members,
          history: all(
            "SELECT time,rev,manual FROM history WHERE board=? ORDER BY rev DESC",
            scope,
          ),
        };
      }
    }
  }
  function teamMembers(team) {
    return all(
      `SELECT m.device,d.name,m.role FROM members m JOIN devices d ON m.device=d.id WHERE m.team=?`,
      team,
    ).map((m) => ({
      ...m,
      retained: all(
        "SELECT b.name FROM access a JOIN shared s ON a.board=s.board JOIN boards b ON b.id=a.board WHERE s.team=? AND a.device=?",
        team,
        m.device,
      ).map((b) => b.name),
    }));
  }
  function attach(team, board) {
    valid(!get("SELECT 1 FROM shared WHERE board=?", board));
    run("INSERT INTO shared VALUES(?,?)", board, team);
    run("DELETE FROM proposals WHERE board=?", board);
  }
  function teamAction(p, device) {
    const { team, op, board } = p;
    if (op === "createTeam") {
      permit(admin(device));
      const id = randomUUID();
      run("INSERT INTO teams VALUES(?,?,?)", id, title(p), p.icon);
      run("INSERT INTO members VALUES(?,?,'owner')", id, device);
      return { id };
    }
    if (op === "create") {
      if (team) permit([...managers, "editor"].includes(member(team, device)));
      else permit(admin(device));
      const id = randomUUID();
      run("INSERT INTO boards VALUES(?,?,?,0,0,'[]')", id, title(p), p.icon);
      // Authors do not acquire a permanent direct grant by creating a team board.
      const custodian = team
        ? get("SELECT device FROM members WHERE team=? AND role='owner'", team)
            .device
        : device;
      run("INSERT INTO access VALUES(?,?,'owner')", id, custodian);
      if (team) attach(team, id);
      return { id };
    }
    const role = member(team, device);
    if (op === "propose") {
      permit(
        owner(board) === device && get("SELECT 1 FROM teams WHERE id=?", team),
      );
      valid(!get("SELECT 1 FROM shared WHERE board=?", board));
      if (managers.includes(role)) attach(team, board);
      else
        run(
          "INSERT OR REPLACE INTO proposals VALUES(?,?,?)",
          board,
          team,
          device,
        );
      return {};
    }
    permit(role);
    if (op === "leaveTeam") {
      permit(role !== "owner");
      run("DELETE FROM members WHERE team=? AND device=?", team, device);
      presence.delete(device);
      return {};
    }
    if (op === "manage" && !managers.includes(role))
      return {
        members: teamMembers(team).map(({ retained, ...m }) => m),
        agents: [],
        history: [],
        tickets: [],
      };
    permit(managers.includes(role));
    switch (op) {
      case "editTeam":
        run(
          "UPDATE teams SET name=?,icon=? WHERE id=?",
          title(p),
          p.icon,
          team,
        );
        break;
      case "transfer": {
        permit(
          role === "owner" && member(team, p.device) && device !== p.device,
        );
        run(
          "UPDATE members SET role='admin' WHERE team=? AND device=?",
          team,
          device,
        );
        run(
          "UPDATE members SET role='owner' WHERE team=? AND device=?",
          team,
          p.device,
        );
        break;
      }
      case "deleteTeam":
        permit(role === "owner");
        run("DELETE FROM invites WHERE board=?", team);
        for (const table of ["members", "shared", "agents", "proposals"])
          run(`DELETE FROM ${table} WHERE team=?`, team);
        run("DELETE FROM teams WHERE id=?", team);
        break;
      case "setRole":
      case "removeMember":
        permit(
          member(team, p.device) &&
            member(team, p.device) !== "owner" &&
            device !== p.device,
        );
        if (op === "setRole") {
          valid(roles.includes(p.role));
          run(
            "UPDATE members SET role=? WHERE team=? AND device=?",
            p.role,
            team,
            p.device,
          );
        } else
          run("DELETE FROM members WHERE team=? AND device=?", team, p.device);
        presence.delete(p.device);
        break;
      case "approve":
        permit(
          get(
            "SELECT device FROM proposals WHERE board=? AND team=?",
            board,
            team,
          )?.device === owner(board) && owner(board),
        );
        attach(team, board);
        break;
      case "reject":
        run("DELETE FROM proposals WHERE board=? AND team=?", board, team);
        break;
      case "detach":
        run("DELETE FROM shared WHERE board=? AND team=?", board, team);
        break;
      default: {
        const result = manage(p, team);
        valid(result);
        return result;
      }
    }
    return {};
  }
  function boardAction(p, current) {
    const { board, op } = p;
    if (op === "deleteBoard") {
      permit(
        current.team
          ? managers.includes(current.inherited)
          : current.direct === "owner",
      );
      for (const table of [
        "agents",
        "invites",
        "receipts",
        "assets",
        "history",
        "access",
        "shared",
        "proposals",
      ])
        run(`DELETE FROM ${table} WHERE board=?`, board);
      run("DELETE FROM boards WHERE id=?", board);
      return {};
    }
    if (op === "withdraw") {
      permit(current.direct === "owner");
      run("DELETE FROM proposals WHERE board=?", board);
      return {};
    }
    if (op === "revoke") {
      run(
        "DELETE FROM access WHERE board=? AND device=? AND role!='owner'",
        board,
        p.device,
      );
      if (presence.get(p.device)?.board === board) presence.delete(p.device);
      return {};
    }
    return manage(p);
  }
  function authorizeAgent(p, token) {
    const key = get(
      "SELECT id,board,team,name,role FROM agents WHERE hash=? AND (expires IS NULL OR expires>?)",
      hash(token),
      Date.now(),
    );
    permit(key);
    const list = p.op === "agent" && p.name === "list_boards";
    if (!list) {
      const board = p.board ?? p.args?.boardId ?? key.board;
      permit(
        board &&
          (key.team
            ? get(
                "SELECT 1 FROM shared WHERE team=? AND board=?",
                key.team,
                board,
              )
            : board === key.board),
      );
      permit(
        key.role === "editor" ||
          (p.op === "agent" &&
            ["search_tasks", "list_blocks", "get_task"].includes(p.name)),
      );
      key.board = board;
    }
    run("UPDATE agents SET used=? WHERE id=?", Date.now(), key.id);
    if (list)
      return {
        boards: key.team
          ? all(
              "SELECT id,name FROM boards JOIN shared ON id=board WHERE team=?",
              key.team,
            )
          : all("SELECT id,name FROM boards WHERE id=?", key.board),
      };
    return key;
  }
  return {
    list,
    teams,
    access,
    join,
    recover,
    authorizeAgent,
    teamAction: (p, device) => transaction(() => teamAction(p, device)),
    boardAction: (p, current) => transaction(() => boardAction(p, current)),
  };
}
