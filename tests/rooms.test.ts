import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as joinPath } from "node:path";
import test, { after } from "node:test";
import { promisify } from "node:util";
import type { Action, Room } from "../lib/types";

const {
  act,
  claim,
  create,
  finish,
  get,
  join,
  list,
  preview,
  RoomError,
}: typeof import("../lib/rooms") = await import(
  new URL("../lib/rooms.ts", import.meta.url).href
);

const dir = mkdtempSync(joinPath(tmpdir(), "beef-rooms-"));
process.env.BEEF_DATA_DIR = dir;
after(() => rmSync(dir, { recursive: true, force: true }));

const host = { id: "h", name: "Hector" };
const guest = { id: "g", name: "Gita" };
const third = { id: "t", name: "Tess" };
const verdict = { message: "Go ahead.", nextId: host.id };

function apply(room: Room, userId: string, action: Action): Room {
  const updated = act(userId, room.id, room.version, action);
  assert(updated);
  return updated;
}

function start() {
  const lobby = create(host, "What time should we start?");
  assert(lobby.invite);
  const joined = join(guest, lobby.invite);
  return apply(joined, host.id, { type: "start" });
}

function pending() {
  return apply(start(), host.id, { type: "send", text: "  Noon  " });
}

test("workers in separate Node processes cannot claim the same message", async () => {
  const room = pending();
  const run = () =>
    promisify(execFile)(process.execPath, [
      "--experimental-strip-types",
      "--input-type=module",
      "--eval",
      'import { claim } from "./lib/rooms.ts"; console.log(JSON.stringify(claim()))',
    ]);
  const results = await Promise.all([run(), run()]);
  const claimed = results
    .map(({ stdout }) => JSON.parse(stdout))
    .filter(Boolean);
  assert.equal(claimed.length, 1);
  assert.equal(claimed[0].id, room.id);
  assert.equal(claimed[0].version, room.version + 1);
  finish(room.id, claimed[0].version, verdict);
  assert.equal(get(guest.id, room.id).round, 2);
});

test("room IDs cannot grant access and only the lobby host sees the invite", () => {
  const lobby = create(host, "  Plans  ");
  const { id, invite } = lobby;
  assert(invite && invite !== id);
  assert.equal(lobby.title, "Plans");
  assert.deepEqual(preview(guest.id, invite), {
    id,
    title: "Plans",
    host: host.name,
    joined: false,
  });
  assert.throws(() => join(guest, id), RoomError);
  assert.throws(() => get(guest.id, id), { status: 404 });
  assert.throws(() => apply(lobby, guest.id, { type: "start" }), {
    status: 404,
  });
  assert.throws(() => apply(lobby, host.id, { type: "start" }), RoomError);
  assert(!list(guest.id).some((room) => room.id === id));
  const member = join(guest, invite);
  assert(!("invite" in member));
  assert.deepEqual(join(guest, invite), member);
  assert.equal(preview(guest.id, invite).joined, true);
  assert(!("invite" in list(host.id)[0]));
  assert.deepEqual(list(guest.id)[0].members, [host, guest]);
  assert.throws(() => apply(member, guest.id, { type: "start" }), {
    status: 403,
  });
  assert.throws(() => apply(member, guest.id, { type: "rotate" }), {
    status: 403,
  });
  assert.throws(() => apply(member, host.id, { type: "leave" }), RoomError);
  assert.throws(
    () => apply(member, host.id, { type: "kick", userId: host.id }),
    RoomError,
  );
  const rotated = apply(member, host.id, { type: "rotate" });
  assert(rotated.invite && rotated.invite !== invite);
  assert.throws(() => preview(third.id, invite), { status: 404 });
  const kicked = apply(rotated, host.id, { type: "kick", userId: guest.id });
  assert(kicked.invite && kicked.invite !== rotated.invite);
  assert.throws(() => join(guest, rotated.invite ?? ""), { status: 404 });
  assert.throws(() => get(guest.id, id), { status: 404 });
  assert(!list(guest.id).some((room) => room.id === id));
  const rejoined = join(guest, kicked.invite);
  assert.equal(act(guest.id, id, rejoined.version, { type: "leave" }), null);
  assert.throws(() => get(guest.id, id), { status: 404 });
});

test("only the current person can skip and passes go in join order without mediation", () => {
  const { invite } = create(host, "Choose a day");
  assert(invite);
  join(guest, invite);
  const joined = join(third, invite);
  const active = apply(joined, host.id, { type: "start" });
  assert.equal(active.round, 1);
  assert.equal(active.currentId, host.id);
  assert(!active.invite);
  assert.throws(() => join({ id: "x", name: "Late" }, invite), RoomError);
  assert.throws(
    () => apply(active, host.id, { type: "kick", userId: guest.id }),
    RoomError,
  );
  assert.throws(() => apply(active, third.id, { type: "leave" }), RoomError);
  assert.throws(() => apply(active, guest.id, { type: "skip" }), RoomError);
  const first = apply(active, host.id, { type: "skip" });
  assert.throws(() => apply(active, host.id, { type: "skip" }), /changed/);
  assert.throws(
    () => apply(first, host.id, { type: "send", text: "Hi" }),
    /turn/,
  );
  assert.equal(first.currentId, guest.id);
  const second = apply(first, guest.id, { type: "skip" });
  assert.equal(second.currentId, third.id);
  const end = apply(second, third.id, { type: "skip" });
  assert.equal(end.round, 4);
  assert.equal(end.currentId, host.id);
  assert.equal(end.history.length, 3);
  assert.equal(claim(), null);
});

test("Beef can ask for clarification, then call on someone out of order", () => {
  const { invite } = create(host, "Which day works?");
  assert(invite);
  join(guest, invite);
  const active = apply(join(third, invite), host.id, { type: "start" });
  const waiting = apply(active, host.id, {
    type: "send",
    text: "Maybe Friday.",
  });
  assert.equal(waiting.state, "pending");
  assert.equal(waiting.currentId, null);
  assert.throws(
    () => apply(waiting, guest.id, { type: "send", text: "Okay" }),
    /Wait for Beef/,
  );
  const first = claim();
  assert(first);
  finish(first.id, first.version, {
    message: "Hector, what time?",
    nextId: host.id,
  });
  const followUp = get(host.id, active.id);
  assert.equal(followUp.currentId, host.id);
  apply(followUp, host.id, { type: "send", text: "Four." });
  const second = claim();
  assert(second);
  finish(second.id, second.version, {
    message: "Tess, does that work?",
    nextId: third.id,
  });
  const next = get(guest.id, active.id);
  assert.equal(next.currentId, third.id);
  assert.equal(next.history.length, 4);
  assert.throws(
    () => apply(next, guest.id, { type: "send", text: "Yes" }),
    /turn/,
  );
});

test("an invalid speaker fails without publishing a mismatched reply", () => {
  const room = pending();
  const job = claim();
  assert(job);
  finish(job.id, job.version, { message: "Tess?", nextId: third.id });
  const failed = get(host.id, room.id);
  assert.equal(failed.state, "failed");
  assert.deepEqual(failed.history, room.history);
});

test("closed rooms resume at the same turn or in the original lobby", () => {
  const lobby = create(host, "Wedding");
  const closed = apply(lobby, host.id, { type: "close" });
  assert(!closed.invite);
  assert.throws(() => join(guest, lobby.invite ?? ""), RoomError);
  const open = apply(closed, host.id, { type: "reopen" });
  assert(open.invite);
  const active = apply(join(guest, open.invite), host.id, { type: "start" });
  const first = apply(active, host.id, { type: "skip" });
  assert.throws(() => apply(first, guest.id, { type: "close" }), {
    status: 403,
  });
  const stopped = apply(first, host.id, { type: "close" });
  assert.equal(stopped.currentId, null);
  assert.throws(() => apply(stopped, guest.id, { type: "skip" }), RoomError);
  assert.throws(() => apply(stopped, guest.id, { type: "reopen" }), {
    status: 403,
  });
  const resumed = apply(stopped, host.id, { type: "reopen" });
  assert.equal(resumed.currentId, guest.id);
  assert.deepEqual(resumed.history, first.history);
});

test("retry and lease recovery fence stale completions without losing a turn", (t) => {
  const room = pending();
  assert.equal(room.state, "pending");
  assert.equal(room.currentId, null);
  assert.throws(() => apply(room, host.id, { type: "close" }), RoomError);
  finish(room.id, room.version, verdict);
  const first = claim();
  assert(first && first.version > room.version);
  assert.equal(claim(), null);
  finish(first.id, first.version, null);
  const failed = get(guest.id, first.id);
  assert.equal(failed.state, "failed");
  assert.deepEqual(failed.history, first.history);
  assert.throws(
    () => apply(failed, host.id, { type: "send", text: "Hi" }),
    RoomError,
  );
  const retry = apply(failed, guest.id, { type: "retry" });
  const second = claim();
  assert(second && second.version > retry.version);
  const later = Date.now() + 150_001;
  t.mock.method(Date, "now", () => later);
  const third = claim();
  assert(third && third.version > second.version);
  finish(second.id, second.version, null);
  finish(second.id, second.version, verdict);
  assert.deepEqual(get(host.id, room.id), third);
  finish(third.id, third.version, verdict);
  finish(third.id, third.version, null);
  const next = get(host.id, room.id);
  assert.equal(next.round, 2);
  assert.equal(next.currentId, host.id);
  assert.deepEqual(
    next.history.map(({ at, ...entry }) => entry),
    [
      { round: 1, kind: "turn", userId: host.id, text: "Noon" },
      { round: 1, kind: "verdict", verdict: { message: verdict.message } },
    ],
  );
  assert.equal(claim(), null);
});

test("invalid fields roll back without consuming a turn or changing room version", () => {
  const before = list(host.id);
  assert.throws(() => create(host, " ".repeat(24)), { status: 400 });
  assert.throws(() => create(host, "a".repeat(121)), { status: 400 });
  assert.throws(() => create({ ...host, name: "a".repeat(33) }, "Title"), {
    status: 400,
  });
  assert.deepEqual(list(host.id), before);
  const active = start();
  for (const text of ["", "  ", "a".repeat(5001), "a\0b"]) {
    assert.throws(() => apply(active, host.id, { type: "send", text }), {
      status: 400,
    });
  }
  assert.deepEqual(get(host.id, active.id), active);
});
