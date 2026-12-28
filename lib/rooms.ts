import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join as joinPath } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  type Action,
  type Attachment,
  type Entry,
  HOST_PASS_DELAY_MS,
  type Person,
  type Preview,
  type Room,
  type RoomSummary,
  uploadError,
  type Verdict,
} from "./types.ts";

export class RoomError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

type Row = {
  id: string;
  title: string;
  invite: string;
  round: number;
  turn: number;
  state: Exclude<Room["state"], "closed">;
  closed: number;
  version: number;
  updated: number;
};

let connection: DatabaseSync | undefined;
function database() {
  if (connection) return connection;
  const dir = process.env.BEEF_DATA_DIR || "./data";
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(joinPath(dir, "rooms.sqlite"));
  try {
    db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, invite TEXT UNIQUE NOT NULL,
      round INTEGER NOT NULL DEFAULT 0, turn INTEGER NOT NULL DEFAULT 0,
      state TEXT NOT NULL DEFAULT 'lobby', closed INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1, updated INTEGER NOT NULL,
      leasedUntil INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX IF NOT EXISTS pending ON rooms(leasedUntil, updated) WHERE state='pending';
    CREATE TABLE IF NOT EXISTS members (
      position INTEGER PRIMARY KEY,
      roomId TEXT NOT NULL REFERENCES rooms(id),
      id TEXT NOT NULL, name TEXT NOT NULL,
      UNIQUE(id, roomId)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS joinOrder ON members(roomId, position);
    CREATE TABLE IF NOT EXISTS seats (
      roomId TEXT NOT NULL REFERENCES rooms(id), member TEXT NOT NULL, token TEXT UNIQUE NOT NULL,
      PRIMARY KEY(roomId,member)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS entries (
      position INTEGER PRIMARY KEY,
      roomId TEXT NOT NULL REFERENCES rooms(id),
      round INTEGER NOT NULL, at INTEGER NOT NULL,
      userId TEXT, message TEXT, verdict TEXT,
      hostPassed INTEGER NOT NULL DEFAULT 0,
      CHECK ((userId IS NULL) = (verdict IS NOT NULL)),
      UNIQUE(roomId, round, userId)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS attachments(
      id TEXT PRIMARY KEY, entry INTEGER NOT NULL REFERENCES entries(position),
      name TEXT NOT NULL,mime TEXT NOT NULL,content BLOB NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS byEntry ON attachments(entry);
    CREATE UNIQUE INDEX IF NOT EXISTS oneVerdict ON entries(roomId, round) WHERE userId IS NULL;
    CREATE INDEX IF NOT EXISTS timeline ON entries(roomId, position);
  `);
    // Keep the column check and upgrade under the same lock across workers.
    if (
      !db
        .prepare(
          "SELECT 1 FROM pragma_table_info('entries') WHERE name='hostPassed'",
        )
        .get()
    ) {
      db.exec(
        "ALTER TABLE entries ADD COLUMN hostPassed INTEGER NOT NULL DEFAULT 0",
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.close();
    throw error;
  }
  connection = db;
  return db;
}

// Acquire the write lock before checking membership, room version or turn.
// Readers use one consistent snapshot, including during rolling deploys.
function transaction<T>(
  mode: "read" | "write",
  fn: (db: DatabaseSync) => T,
): T {
  const db = database();
  db.exec(mode === "write" ? "BEGIN IMMEDIATE" : "BEGIN");
  try {
    const result = fn(db);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function token() {
  return randomBytes(24).toString("base64url");
}

function field(value: string, label: string, max: number) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > max || text.includes("\0")) {
    throw new RoomError(`${label} must be 1–${max} characters.`, 400);
  }
  return text;
}

function nameKey(name: string) {
  return name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
}

function addMember(
  db: DatabaseSync,
  id: string,
  user: Person,
  taken: Set<string>,
) {
  const name = field(user.name, "Name", 32);
  const key = nameKey(name);
  if (key === "beef")
    throw new RoomError("Beef is the moderator. Choose a different name.", 400);
  if (taken.has(key))
    throw new RoomError(
      "That name is already in this room. Try adding an initial.",
      400,
    );
  taken.add(key);
  db.prepare("INSERT INTO members(roomId,id,name) VALUES(?,?,?)").run(
    id,
    user.id,
    name,
  );
}

function participants(db: DatabaseSync, id: string): Person[] {
  return db
    .prepare("SELECT id, name FROM members WHERE roomId=? ORDER BY position")
    .all(id)
    .map((m) => ({ id: String(m.id), name: String(m.name) }));
}

function forMember(db: DatabaseSync, userId: string, id: string) {
  const row = db
    .prepare(`
    SELECT r.* FROM rooms r JOIN members m ON r.id=m.roomId
    WHERE r.id=? AND m.id=?
  `)
    .get(id, userId) as Row | undefined;
  if (!row) throw new RoomError("Room not found.", 404);
  return row;
}

function byInvite(db: DatabaseSync, userId: string, invite: string) {
  const row = db.prepare("SELECT * FROM rooms WHERE invite=?").get(invite) as
    | Row
    | undefined;
  if (!row) throw new RoomError("This invite is no longer valid.", 404);
  const members = participants(db, row.id);
  const joined = members.some((m) => m.id === userId);
  if (!joined && (row.closed || row.state !== "lobby")) {
    throw new RoomError("This room is no longer accepting people.");
  }
  return { row, members, joined };
}

function summary(row: Row, members: Person[]): RoomSummary {
  const state = row.closed ? "closed" : row.state;
  return {
    id: row.id,
    title: row.title,
    members,
    state,
    round: row.round,
    currentId: state === "active" ? members[row.turn].id : null,
    ...(database().prepare("SELECT 1 FROM seats WHERE roomId=?").get(row.id)
      ? { test: true }
      : {}),
    updated: row.updated,
  };
}

function room(db: DatabaseSync, row: Row, viewer: string | null): Room {
  const members = participants(db, row.id);
  const info = summary(row, members);
  const files = new Map<number, Attachment[]>();
  for (const attachment of db
    .prepare(
      "SELECT a.id,entry,name,mime,length(content) AS size FROM attachments a JOIN entries e ON a.entry=e.position WHERE e.roomId=? ORDER BY a.rowid",
    )
    .all(row.id) as (Attachment & { entry: number })[]) {
    const { entry, ...file } = attachment;
    const group = files.get(entry) ?? [];
    group.push(file);
    files.set(entry, group);
  }
  const history = db
    .prepare(`
    SELECT position, round, at, userId, message, verdict, hostPassed FROM entries WHERE roomId=? ORDER BY position
  `)
    .all(row.id)
    .map(
      ({
        position,
        round,
        at,
        userId,
        message,
        verdict,
        hostPassed,
      }): Entry => {
        const stamp = { round: Number(round), at: Number(at) };
        return userId === null
          ? { ...stamp, kind: "verdict", verdict: JSON.parse(String(verdict)) }
          : {
              ...stamp,
              kind: "turn",
              ...(files.has(Number(position))
                ? { attachments: files.get(Number(position)) }
                : {}),
              userId: String(userId),
              text: message as string | null,
              ...(hostPassed ? { hostPassed: true } : {}),
            };
      },
    );
  return {
    ...info,
    ...(info.test && members[0].id === viewer
      ? {
          links: Object.fromEntries(
            db
              .prepare("SELECT member,token FROM seats WHERE roomId=?")
              .all(row.id)
              .map((s) => [String(s.member), String(s.token)]),
          ),
        }
      : {}),
    version: row.version,
    history,
    ...(info.state === "lobby" && members[0].id === viewer
      ? { invite: row.invite }
      : {}),
  };
}

export function list(userId: string): RoomSummary[] {
  return transaction("read", (db) => {
    const rows = db
      .prepare(`
      SELECT r.* FROM rooms r JOIN members m ON r.id=m.roomId
      WHERE m.id=? ORDER BY r.updated DESC, r.rowid DESC
    `)
      .all(userId) as Row[];
    return rows.map((row) => summary(row, participants(db, row.id)));
  });
}

export function get(userId: string, id: string): Room;
export function get(
  userId: string,
  id: string,
  version: number | undefined,
): Room | null;
export function get(userId: string, id: string, version?: number) {
  return transaction("read", (db) => {
    // Always check access, even on polls that can skip loading the timeline.
    const row = forMember(db, userId, id);
    return row.version === version ? null : room(db, row, userId);
  });
}

export function create(user: Person, title: string, others?: string[]): Room {
  return transaction("write", (db) => {
    const id = randomUUID();
    db.prepare(
      "INSERT INTO rooms(id,title,invite,updated) VALUES(?,?,?,?)",
    ).run(id, field(title, "Title", 120), token(), Date.now());
    if (others?.length === 0)
      throw new RoomError("Add at least one other participant.", 400);
    const people = [
      user,
      ...(others ?? []).map((name) => ({ id: randomUUID(), name })),
    ];
    const taken = new Set<string>();
    for (const person of people) {
      addMember(db, id, person, taken);
      if (others)
        db.prepare("INSERT INTO seats VALUES(?,?,?)").run(
          id,
          person.id,
          token(),
        );
    }
    if (others)
      db.prepare("UPDATE rooms SET state='active',round=1 WHERE id=?").run(id);
    return room(db, forMember(db, user.id, id), user.id);
  });
}

export function seatFor(id: string, key: string) {
  const row = database()
    .prepare("SELECT member FROM seats WHERE roomId=? AND token=?")
    .get(id, key);
  if (!row) throw new RoomError("Invalid participant link.", 404);
  return String(row.member);
}
export function preview(userId: string, invite: string): Preview {
  return transaction("read", (db) => {
    const { row, members, joined } = byInvite(db, userId, invite);
    return { id: row.id, title: row.title, host: members[0].name, joined };
  });
}

function save(db: DatabaseSync, row: Row) {
  row.updated = Date.now();
  row.version++;
  db.prepare(`
    UPDATE rooms SET round=?, turn=?, state=?, closed=?, invite=?, updated=?, version=?, leasedUntil=0
    WHERE id=?
  `).run(
    row.round,
    row.turn,
    row.state,
    row.closed,
    row.invite,
    row.updated,
    row.version,
    row.id,
  );
}

export function join(user: Person, invite: string): Room {
  return transaction("write", (db) => {
    const { row, members, joined } = byInvite(db, user.id, invite);
    if (!joined) {
      addMember(db, row.id, user, new Set(members.map((m) => nameKey(m.name))));
      save(db, row);
    }
    return room(db, row, user.id);
  });
}

function beginRound(row: Row) {
  row.round++;
  row.turn = 0;
  row.state = "active";
}

export function readAttachment(userId: string, id: string, file: string) {
  return transaction("read", (db) => {
    forMember(db, userId, id);
    const item = db
      .prepare(
        "SELECT content FROM attachments a JOIN entries e ON a.entry=e.position WHERE a.id=? AND e.roomId=?",
      )
      .get(file, id);
    if (!item) throw new RoomError("File not found.", 404);
    return item.content as Uint8Array;
  });
}
export type Upload = { name: string; mime: string; bytes: Uint8Array };
export function act(
  userId: string,
  id: string,
  version: number,
  action: Action,
  uploads: Upload[] = [],
): Room | null {
  return transaction("write", (db) => {
    const row = forMember(db, userId, id);
    if (version !== row.version)
      throw new RoomError("The room changed. Try again.");
    if (row.state === "pending")
      throw new RoomError("Wait for Beef to finish.");
    if (row.closed && action.type !== "reopen")
      throw new RoomError("This room is closed.");
    const members = participants(db, id);
    const host = members[0].id === userId;
    function requireHost() {
      if (!host) throw new RoomError("Only the host can do that.", 403);
    }
    function requireLobby() {
      if (row.state !== "lobby")
        throw new RoomError("This room has already started.");
    }
    switch (action.type) {
      case "start":
        requireHost();
        requireLobby();
        if (members.length < 2)
          throw new RoomError("Wait for someone else to join.");
        beginRound(row);
        break;
      case "rotate":
        requireHost();
        requireLobby();
        row.invite = token();
        break;
      case "kick":
      case "leave": {
        requireLobby();
        if (action.type === "kick") requireHost();
        const target = action.type === "kick" ? action.userId : userId;
        if (target === members[0].id)
          throw new RoomError("The host must stay in the room.");
        const result = db
          .prepare("DELETE FROM members WHERE roomId=? AND id=?")
          .run(id, target);
        if (!result.changes)
          throw new RoomError("That person isn't in this room.", 404);
        if (action.type === "kick") row.invite = token();
        break;
      }
      case "send":
      case "skip":
      case "pass": {
        const now = Date.now();
        const speaker = members[row.turn].id;
        const hostPassed = action.type === "pass";
        if (hostPassed) {
          requireHost();
          if (row.state !== "active" || speaker === userId)
            throw new RoomError(
              "You can only pass another person’s active turn.",
            );
          if (now - row.updated < HOST_PASS_DELAY_MS)
            throw new RoomError(
              "Give them a full minute before passing their turn.",
            );
        } else if (row.state !== "active" || userId !== speaker) {
          throw new RoomError("It's not your turn.");
        }
        const error = uploadError(
          uploads.map((f) => ({ size: f.bytes.byteLength })),
        );
        if (error) throw new RoomError(error, 400);
        const text =
          action.type === "send"
            ? uploads.length && !action.text.trim()
              ? ""
              : field(action.text, "Message", 5000)
            : null;
        const entry = db
          .prepare(
            "INSERT INTO entries(roomId,round,at,userId,message,hostPassed) VALUES(?,?,?,?,?,?)",
          )
          .run(row.id, row.round, now, speaker, text, Number(hostPassed));
        if (action.type === "send")
          for (const file of uploads) {
            db.prepare("INSERT INTO attachments VALUES(?,?,?,?,?)").run(
              randomUUID(),
              entry.lastInsertRowid,
              field(file.name, "Filename", 255),
              file.mime,
              file.bytes,
            );
          }
        if (row.turn + 1 < members.length) {
          row.turn++;
        } else if (
          text !== null ||
          db
            .prepare(
              "SELECT 1 FROM entries WHERE roomId=? AND round=? AND message IS NOT NULL LIMIT 1",
            )
            .get(row.id, row.round)
        ) {
          row.state = "pending";
        } else {
          beginRound(row);
        }
        break;
      }
      case "close":
        requireHost();
        row.closed = 1;
        break;
      case "reopen":
        requireHost();
        if (!row.closed) throw new RoomError("This room is already open.");
        row.closed = 0;
        break;
      case "retry":
        if (row.state !== "failed")
          throw new RoomError("There is nothing to retry.");
        row.state = "pending";
        break;
      default:
        throw new RoomError("Unknown action.", 400);
    }
    save(db, row);
    return action.type === "leave" ? null : room(db, row, userId);
  });
}

// Each claim changes the version. A late reply from an expired worker cannot
// overwrite its successor's result, even if both workers are still running.
export function claim(): Room | null {
  return transaction("write", (db) => {
    const now = Date.now();
    const row = db
      .prepare(`
      UPDATE rooms SET version=version+1, leasedUntil=?
      WHERE id=(
        SELECT id FROM rooms WHERE state='pending' AND leasedUntil<=?
        ORDER BY updated, rowid LIMIT 1
      ) RETURNING *
    `)
      .get(now + 150_000, now) as Row | undefined;
    return row ? room(db, row, null) : null;
  });
}

export function finish(
  id: string,
  version: number,
  verdict: Verdict | null,
): void {
  transaction("write", (db) => {
    const row = db
      .prepare(
        "SELECT * FROM rooms WHERE id=? AND version=? AND state='pending' AND leasedUntil>0",
      )
      .get(id, version) as Row | undefined;
    if (!row) return;
    if (verdict) {
      db.prepare(
        "INSERT INTO entries(roomId,round,at,verdict) VALUES(?,?,?,?)",
      ).run(
        id,
        row.round,
        Date.now(),
        JSON.stringify({ message: verdict.message }),
      );
      beginRound(row);
    } else {
      row.state = "failed";
    }
    save(db, row);
  });
}
