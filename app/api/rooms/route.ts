import { z } from "zod";
import { canCreate, isOwner } from "@/lib/access";
import {
  authConfigured,
  authOrigin,
  currentUser,
  devAuthEnabled,
} from "@/lib/auth";
import {
  act,
  create,
  get,
  join,
  list,
  preview,
  RoomError,
  seatFor,
} from "@/lib/rooms";
import type { Profile } from "@/lib/types";

const name = z.string().trim().min(1).max(32);
const invite = z.string().max(128);
const command = z.discriminatedUnion("op", [
  z.object({ op: z.literal("profile") }),
  z.object({
    op: z.literal("create"),
    name,
    others: z.array(name).min(1).optional(),
    title: z.string().trim().min(1).max(120),
  }),
  z.object({ op: z.literal("preview"), invite }),
  z.object({ op: z.literal("join"), invite, name }),
  z.object({
    op: z.literal("read"),
    id: z.uuid(),
    seat: z.string().min(1).max(64).optional(),
    version: z.int().optional(),
  }),
  z.object({
    op: z.literal("act"),
    id: z.uuid(),
    seat: z.string().min(1).max(64).optional(),
    version: z.int(),
    action: z.discriminatedUnion("type", [
      z.object({
        type: z.enum([
          "start",
          "close",
          "reopen",
          "retry",
          "skip",
          "pass",
          "rotate",
          "leave",
        ]),
      }),
      z.object({ type: z.literal("kick"), userId: z.string().max(128) }),
      z.object({
        type: z.literal("send"),
        text: z.string().trim().min(1).max(5000),
      }),
    ]),
  }),
]);

async function handle(req: Request) {
  if (
    req.headers.get("origin") !== authOrigin() ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    throw new RoomError("Invalid request origin.", 403);
  if (Number(req.headers.get("content-length")) > 40000)
    throw new RoomError("Request too large.", 413);
  const parsed = command.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    throw new RoomError("Check the details and try again.", 400);
  const input = parsed.data;
  const user = await currentUser(req.headers);
  if (input.op === "profile")
    return {
      user: user ? { id: user.id, name: user.name.slice(0, 32) } : null,
      owner: !!user && isOwner(user.email),
      canCreate: !!user && canCreate(user.email),
      configured: authConfigured(),
      dev: devAuthEnabled(),
      rooms: user ? list(user.id) : [],
    } satisfies Profile;
  if ((input.op === "read" || input.op === "act") && input.seat) {
    const seat = seatFor(input.id, input.seat);
    if (
      input.op === "act" &&
      !["send", "skip", "retry"].includes(input.action.type)
    )
      throw new RoomError("Host access required.", 403);
    const room =
      input.op === "read"
        ? get(seat, input.id, input.version)
        : act(seat, input.id, input.version, input.action);
    if (!room) return null;
    delete room.links;
    return { ...room, seat };
  }
  if (!user) throw new RoomError("Sign in again to continue.", 401);
  switch (input.op) {
    case "create":
      if (!canCreate(user.email))
        throw new RoomError("Only the site owner can create rooms.", 403);
      if (input.others && !isOwner(user.email))
        throw new RoomError("Only the owner can create test rooms.", 403);
      return create(
        { id: user.id, name: input.name },
        input.title,
        input.others,
      );
    case "preview":
      return preview(user.id, input.invite);
    case "join":
      return join({ id: user.id, name: input.name }, input.invite);
    case "read":
      return get(user.id, input.id, input.version);
    case "act":
      return act(user.id, input.id, input.version, input.action);
  }
}
export async function POST(req: Request) {
  try {
    const result = await handle(req);
    if (result && "history" in result) result.serverTime = Date.now();
    return Response.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof RoomError)
      return Response.json({ error: error.message }, { status: error.status });
    console.error(
      "Room request failed",
      error instanceof Error ? error.name : "unknown",
    );
    return Response.json(
      { error: "Couldn’t reach the room. Try again." },
      { status: 500 },
    );
  }
}
