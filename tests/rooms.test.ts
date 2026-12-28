import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as joinPath } from "node:path";
import test, { after } from "node:test";
import { promisify } from "node:util";
import { conversationContext } from "../lib/mediator.ts";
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
const verdict = { message: "Go ahead." };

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
  return apply(
    apply(start(), host.id, { type: "send", text: "  Noon  " }),
    guest.id,
    { type: "skip" },
  );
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

test("conditional reads check membership before skipping unchanged rooms", () => {
  const { id, invite, version } = create(host, "Check for updates");
  assert(invite);
  assert.equal(get(host.id, id, version), null);
  assert.throws(() => get(guest.id, id, version), { status: 404 });
  const joined = join(guest, invite);
  assert.deepEqual(get(guest.id, id, version), joined);
  assert.equal(get(guest.id, id, joined.version), null);
  const kicked = apply(joined, host.id, { type: "kick", userId: guest.id });
  assert.throws(() => get(guest.id, id, kicked.version), { status: 404 });
});

test("names are distinct within each room, including the moderator", () => {
  const lobby = create({ ...host, name: "René M" }, "Who goes first?");
  const { invite } = lobby;
  assert(invite);
  assert.throws(
    () => join({ ...guest, name: " Rene\u0301  m " }, invite),
    /already in this room/,
  );
  assert.throws(() => join({ ...guest, name: "bEeF" }, invite), /moderator/);
  assert.deepEqual(get(host.id, lobby.id), lobby);

  const joined = join({ ...guest, name: " René J " }, invite);
  assert.equal(joined.members[1].name, "René J");
  assert.deepEqual(join({ ...guest, name: "René M" }, invite), joined);
  const other = create(host, "Another room");
  assert(other.invite);
  assert.equal(
    join({ ...guest, name: "René M" }, other.invite).members[1].name,
    "René M",
  );
});

test("duplicate and moderator names roll back creation for hosts and test participants", () => {
  const before = list(host.id);
  assert.throws(
    () => create({ ...host, name: " Beef " }, "Topic"),
    /moderator/,
  );
  assert.throws(() => create(host, "Topic", ["BEEF"]), /moderator/);
  assert.throws(
    () => create(host, "Topic", ["hector"]),
    /already in this room/,
  );
  assert.throws(
    () => create(host, "Topic", ["Mia", "MIA"]),
    /already in this room/,
  );
  assert.deepEqual(list(host.id), before);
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
  assert.equal(end.round, 2);
  assert.equal(end.currentId, host.id);
  assert.equal(end.history.length, 3);
  assert.equal(claim(), null);
});

test("only the host can pass another speaker at the one-minute mark", (t) => {
  const { invite } = create(host, "What should we do?");
  assert(invite);
  join(guest, invite);
  const lobby = join(third, invite);
  assert.throws(() => apply(lobby, host.id, { type: "pass" }), RoomError);
  const active = apply(lobby, host.id, { type: "start" });
  let now = active.updated + 60_000;
  t.mock.method(Date, "now", () => now);
  assert.throws(() => apply(active, host.id, { type: "pass" }), /another/);
  const waiting = apply(active, host.id, { type: "skip" });
  now += 59_999;
  assert.throws(() => apply(waiting, host.id, { type: "pass" }), /minute/);
  now++;
  assert.throws(() => apply(waiting, third.id, { type: "pass" }), {
    status: 403,
  });
  assert.deepEqual(get(host.id, waiting.id), waiting);
  const passed = apply(waiting, host.id, { type: "pass" });
  assert.equal(passed.currentId, third.id);
  assert.equal(passed.round, waiting.round);
  assert.equal(passed.version, waiting.version + 1);
  assert.equal(claim(), null);
  assert.deepEqual(get(guest.id, passed.id).history, [
    ...waiting.history,
    {
      kind: "turn",
      userId: guest.id,
      at: now,
      round: waiting.round,
      text: null,
      hostPassed: true,
    },
  ]);
  assert.throws(
    () => apply(waiting, guest.id, { type: "send", text: "I’m here" }),
    /changed/,
  );
  assert.throws(() => apply(passed, host.id, { type: "pass" }), /minute/);
  const skipped = apply(passed, third.id, { type: "skip" });
  assert.equal(skipped.currentId, host.id);
  now += 60_000;
  assert.throws(() => apply(passed, host.id, { type: "pass" }), /changed/);

  const { participants, transcript } = conversationContext(skipped);
  assert.equal(participants[0].skips, 1);
  assert.equal(participants[1].skips, 0);
  assert.equal(participants[1].turnsPassedByHost, 1);
  assert.deepEqual(transcript, [
    { speaker: "p1", message: null },
    { hostPassed: "p2" },
    { speaker: "p3", message: null },
  ]);
});

test("waiting for Beef and time spent closed do not count against a speaker", (t) => {
  const waiting = pending();
  let now = waiting.updated + 60_000;
  t.mock.method(Date, "now", () => now);
  assert.throws(
    () => apply(waiting, host.id, { type: "pass" }),
    /Wait for Beef/,
  );
  const job = claim();
  assert(job);
  finish(job.id, job.version, { message: "Gita?" });
  const active = apply(get(host.id, job.id), host.id, { type: "skip" });
  assert.throws(() => apply(active, host.id, { type: "pass" }), /minute/);
  now += 60_000;
  const closed = apply(active, host.id, { type: "close" });
  now += 60_000;
  assert.throws(() => apply(closed, host.id, { type: "pass" }), /closed/);
  const resumed = apply(closed, host.id, { type: "reopen" });
  assert.throws(() => apply(resumed, host.id, { type: "pass" }), /minute/);
  now += 60_000;
  assert.equal(apply(resumed, host.id, { type: "pass" }).currentId, host.id);
});

test("Beef waits for all speakers and questions never change join order", () => {
  const { invite } = create(host, "Which day works?");
  assert(invite);
  join(guest, invite);
  const active = apply(join(third, invite), host.id, { type: "start" });
  const waiting = apply(active, host.id, {
    type: "send",
    text: "Maybe Friday.",
  });
  assert.equal(waiting.currentId, guest.id);
  assert.equal(claim(), null);
  const last = apply(waiting, guest.id, { type: "send", text: "Thursday" });
  assert.equal(last.currentId, third.id);
  assert.equal(claim(), null);
  const done = apply(last, third.id, { type: "send", text: "Friday" });
  assert.equal(done.state, "pending");
  const job = claim();
  assert(job);
  finish(job.id, job.version, { message: "Gita?" });
  assert.equal(get(host.id, job.id).currentId, host.id);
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
      { round: 1, kind: "turn", userId: guest.id, text: null },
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

test("passing the last speaker still queues a reply to earlier messages", (t) => {
  const waiting = apply(start(), host.id, { type: "send", text: "Noon" });
  t.mock.method(Date, "now", () => waiting.updated + 60000);
  const passed = apply(waiting, host.id, { type: "pass" });
  assert.equal(passed.state, "pending");
  const job = claim();
  assert(job);
  finish(job.id, job.version, verdict);
  assert.equal(get(host.id, job.id).currentId, host.id);
});

test("file-only messages stay in the room, enforce membership and count as speech", async () => {
  const active = start();
  const upload = {
    name: "bill.txt",
    mime: "text/plain",
    bytes: Buffer.from("Total 42"),
  };
  const send = { type: "send", text: "" } as const;
  assert.throws(
    () => act(host.id, active.id, active.version, send, Array(6).fill(upload)),
    RoomError,
  );
  assert.throws(
    () => act(guest.id, active.id, active.version, send, [upload]),
    RoomError,
  );
  const room = act(host.id, active.id, active.version, send, [upload]);
  assert(room);
  const entry = room.history[0];
  assert(entry.kind === "turn" && entry.attachments);
  const file = entry.attachments[0];
  const { readAttachment } = await import("../lib/rooms.ts");
  assert.equal(
    Buffer.from(readAttachment(guest.id, room.id, file.id)).toString(),
    "Total 42",
  );
  assert.throws(() => readAttachment(third.id, room.id, file.id), RoomError);
  assert.throws(() => readAttachment(host.id, start().id, file.id), RoomError);
  assert(!JSON.stringify(room.history).includes("Total 42"));
  assert.equal(apply(room, guest.id, { type: "skip" }).state, "pending");
  const job = claim();
  assert(job);
  finish(job.id, job.version, verdict);
});
