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
  readAttachment,
  seatFor,
  type Upload,
} from "@/lib/rooms";
import { maxBytes, type Profile, uploadError } from "@/lib/types";

const name = z.string().trim().min(1).max(32);
const invite = z.string().max(128);
const command = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("file"),
    id: z.uuid(),
    file: z.uuid(),
    seat: z.string().max(64).optional(),
  }),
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
        text: z.string().trim().max(5000),
      }),
    ]),
  }),
]);

async function handle(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  const multipart = type.startsWith("multipart/form-data");
  if (
    req.headers.get("origin") !== authOrigin() ||
    (!multipart && !type.startsWith("application/json"))
  )
    throw new RoomError("Invalid request origin.", 403);
  const length = Number(req.headers.get("content-length"));
  if ((multipart && !length) || length > (multipart ? maxBytes + 65536 : 40000))
    throw new RoomError("Request too large.", 413);
  const form = multipart ? await req.formData().catch(() => null) : null;
  const raw = form?.get("command");
  const payload = multipart
    ? typeof raw === "string" && raw.length <= 40000
      ? await new Response(raw).json().catch(() => null)
      : null
    : await req.json().catch(() => null);
  const parsed = command.safeParse(payload);
  if (!parsed.success)
    throw new RoomError("Check the details and try again.", 400);
  const input = parsed.data;
  const user = await currentUser(req.headers);
  if (input.op === "file") {
    const actor = input.seat ? seatFor(input.id, input.seat) : user?.id;
    if (!actor) throw new RoomError("Sign in to download.", 401);
    return new Response(
      new Uint8Array(readAttachment(actor, input.id, input.file)),
      {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": "attachment",
          "Cache-Control": "private, no-store",
        },
      },
    );
  }
  let uploads: Upload[] = [];
  if (form) {
    if (input.op !== "act" || input.action.type !== "send")
      throw new RoomError("Attach files to messages only.", 400);
    const files = form
      .getAll("file")
      .filter((f): f is File => typeof f !== "string");
    const error = uploadError(files);
    if (error || !files.length)
      throw new RoomError(error ?? "Missing file.", 400);
    uploads = await Promise.all(
      files.map(async (f) => ({
        name: f.name,
        mime: f.type.toLowerCase().slice(0, 100),
        bytes: new Uint8Array(await f.arrayBuffer()),
      })),
    );
  }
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
        : act(seat, input.id, input.version, input.action, uploads);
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
      return act(user.id, input.id, input.version, input.action, uploads);
  }
}
export async function POST(req: Request) {
  try {
    const result = await handle(req);
    if (result instanceof Response) return result;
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
