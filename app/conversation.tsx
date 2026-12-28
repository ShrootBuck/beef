"use client";
import {
  ArrowLeft,
  ArrowUp,
  Check,
  CircleCheck,
  Copy,
  DoorOpen,
  FastForward,
  LockKeyhole,
  RefreshCw,
  RotateCcw,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { Action, Person, Room } from "@/lib/types";
import { api, feedback, RequestError } from "./api";
import { Mark, Waves } from "./graphics";

function Avatar({ name, position }: { name: string; position: number }) {
  return (
    <span className={`avatar color${position % 5}`}>{name.slice(0, 1)}</span>
  );
}
type Act = (action: Action) => Promise<void>;
function Members({
  room,
  user,
  act,
  busy,
}: {
  room: Room;
  user: Person;
  act: Act;
  busy: boolean;
}) {
  const lobby = room.state === "lobby";
  const host = !room.seat && room.members[0].id === user.id;
  const turns = room.history.filter(
    (e) => e.round === room.round && e.kind === "turn",
  );
  return (
    <div className="members">
      <h3>Speaking order</h3>
      {room.members.map((person, i) => {
        const current = person.id === room.currentId;
        const entry = turns[i];
        return (
          <div className="member" key={person.id}>
            <Avatar name={person.name} position={i} />
            <div className="who">
              <b>
                {person.name}
                {!room.links && user.id === person.id && " (you)"}
              </b>
              <small className={current ? "active" : ""}>
                {current
                  ? "Speaking"
                  : entry?.kind === "turn"
                    ? entry.text
                      ? "Spoke"
                      : "Skipped"
                    : i === 0
                      ? "Host"
                      : `Turn ${i + 1}`}
              </small>
            </div>
            {lobby && host && i > 0 && (
              <button
                type="button"
                className="icon"
                aria-label={`Remove ${person.name}`}
                disabled={busy}
                onClick={() => {
                  if (confirm("Remove this person and reset the invite link?"))
                    void act({ type: "kick", userId: person.id });
                }}
              >
                <UserMinus />
              </button>
            )}
            {current ? <span className="dot" /> : entry && <Check size={15} />}
          </div>
        );
      })}
      <div className="member ai">
        <span className="avatar">
          <Mark size={24} />
        </span>
        <div className="who">
          <b>Beef</b>
          <small>
            {room.state === "pending" ? "Thinking…" : "AI moderator"}
          </small>
        </div>
      </div>
      {host && (
        <button
          className="secondary wide"
          type="button"
          disabled={busy || room.state === "pending"}
          onClick={() =>
            void act({ type: room.state === "closed" ? "reopen" : "close" })
          }
        >
          <DoorOpen />
          {room.state === "closed" ? "Reopen room" : "Close room"}
        </button>
      )}
      {lobby && !host && (
        <button
          type="button"
          className="secondary wide"
          disabled={busy}
          onClick={() => void act({ type: "leave" })}
        >
          Leave room
        </button>
      )}
    </div>
  );
}

function Lobby({ room, act, busy }: { room: Room; act: Act; busy: boolean }) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");
  const canStart = room.members.length > 1;
  async function copy() {
    const url = `${location.origin}/#join/${room.invite}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setManual(url);
    }
  }
  return (
    <div className="lobby">
      <div className="mini-art">
        <Waves />
        <Mark size={54} />
      </div>
      {room.invite ? (
        <>
          <h2>{canStart ? "Everyone here?" : "Invite someone"}</h2>
          <p>
            Share the link with everyone you want in the room. Once you start,
            the group is locked and you speak first.
          </p>
          <div className="actions">
            <button className="secondary" type="button" onClick={copy}>
              {copied ? <Check /> : <Copy />}
              {copied ? "Copied" : "Copy invite"}
            </button>
            <button
              className="primary"
              type="button"
              disabled={!canStart || busy}
              onClick={() => void act({ type: "start" })}
            >
              Start chat
            </button>
          </div>
          {manual && (
            <input
              readOnly
              aria-label="Invite link"
              value={manual}
              onFocus={(e) => e.target.select()}
            />
          )}
          <button
            type="button"
            className="muted"
            disabled={busy}
            onClick={() => {
              if (confirm("Disable the previous link and get a new invite?"))
                void act({ type: "rotate" });
            }}
          >
            <RotateCcw />
            Reset invite link
          </button>
        </>
      ) : (
        <>
          <h2>You’re in</h2>
          <p>
            {room.members[0].name} will start the chat once everyone’s here.
            You’ll speak in the order you joined.
          </p>
        </>
      )}
    </div>
  );
}

function Timeline({ room }: { room: Room }) {
  const panel = useRef<HTMLDivElement>(null);
  const sticky = useRef(true);
  const [unread, setUnread] = useState(false);
  const length = room.history.length;
  const round = room.round;
  useEffect(() => {
    const el = panel.current;
    if (!el || !round) return;
    if (sticky.current || !length) el.scrollTop = el.scrollHeight;
    else setUnread(true);
  }, [length, round]);
  return (
    <div
      className="timeline"
      ref={panel}
      onScroll={(e) => {
        const el = e.currentTarget;
        sticky.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
        if (sticky.current) setUnread(false);
      }}
    >
      <div role="log" aria-live="polite">
        {room.history.map((event) => {
          const pos =
            event.kind === "turn"
              ? room.members.findIndex((m) => m.id === event.userId)
              : -1;
          const name = room.members[pos]?.name;
          return (
            <Fragment key={`${event.round}-${pos}`}>
              {event.kind === "turn" && !event.text ? (
                <p className="skip-line">{name} skipped this turn</p>
              ) : (
                <article className={pos === -1 ? "beef-post" : ""}>
                  {name ? (
                    <Avatar name={name} position={pos} />
                  ) : (
                    <span className="avatar">
                      <Mark size={26} />
                    </span>
                  )}
                  <div>
                    <div className="byline">
                      <b>{name || "Beef"}</b>
                      {!name && <em>AI</em>}
                      <time>
                        {new Date(event.at).toLocaleTimeString([], {
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </time>
                    </div>
                    <p>
                      {event.kind === "turn"
                        ? event.text
                        : event.verdict.message}
                    </p>
                  </div>
                </article>
              )}
            </Fragment>
          );
        })}
        {!length && (
          <div className="opening">
            <Mark size={40} />
            <h3>Let’s hear it.</h3>
            <p>
              Everyone gets one turn. Beef weighs in after the last person
              speaks or skips.
            </p>
          </div>
        )}
      </div>
      {unread && (
        <button
          type="button"
          className="latest secondary"
          onClick={() => {
            const el = panel.current;
            if (el) el.scrollTop = el.scrollHeight;
          }}
        >
          Latest messages ↓
        </button>
      )}
    </div>
  );
}

export function Conversation({
  seat,
  id,
  user,
  home,
}: {
  seat?: string;
  id: string;
  user: Person;
  home: () => void;
}) {
  const [room, setRoom] = useState<Room>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [draft, setDraft] = useState("");
  const [details, setDetails] = useState(false);
  const [role, setRole] = useState(user.id);
  const [copied, setCopied] = useState("");
  const version = useRef(0);
  const update = useCallback((next: Room) => {
    if (next.version > version.current) {
      version.current = next.version;
      setRoom(next);
      setError("");
    }
  }, []);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await api<Room | null>({
          op: "read",
          seat,
          id,
          version: version.current,
        });
        if (stopped) return;
        setOffline(false);
        if (next) update(next);
      } catch (e) {
        if (stopped) return;
        if (e instanceof RequestError && e.status === 404) {
          setRoom(undefined);
          setError(e.message);
          return;
        }
        setOffline(true);
      }
      timer = setTimeout(poll, document.hidden ? 4000 : 1200);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id, update, seat]);
  async function act(action: Action) {
    if (!room || busy) return;
    setBusy(true);
    setError("");
    try {
      const acting =
        seat ??
        (["send", "skip"].includes(action.type)
          ? room.links?.[role]
          : undefined);
      const next = await api<Room | null>({
        op: "act",
        seat: acting,
        id,
        version: room.version,
        action,
      });
      if (!next) {
        home();
        return;
      }
      update(
        room.links ? { ...next, links: room.links, seat: undefined } : next,
      );
      if (action.type === "send" || action.type === "skip") setDraft("");
      setDetails(false);
    } catch (e) {
      setError(feedback(e));
    } finally {
      setBusy(false);
    }
  }
  if (!room)
    return (
      <main className="join">
        <p>{error || (offline ? "Reconnecting…" : "Opening room…")}</p>
        <a href="#rooms">Back to rooms</a>
      </main>
    );
  const actor = room.seat ?? role;
  const mine = room.currentId === actor;
  const person = room.members.find((m) => m.id === actor);
  async function copyRole() {
    const url = `${location.origin}/#play/${id}/${room?.links?.[actor]}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(actor);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      window.prompt("Copy participant link", url);
    }
  }
  const speaker = room.members.find((m) => m.id === room.currentId);
  const lobby = room.state === "lobby";
  function send() {
    if (mine && draft.trim() && !busy) void act({ type: "send", text: draft });
  }
  return (
    <main className="conversation">
      <div className="room-head">
        <a href="#rooms" aria-label="Back to rooms" className="icon">
          <ArrowLeft />
        </a>
        <h1>{room.title}</h1>
        <small>
          <LockKeyhole />
          Private
        </small>
        <button
          type="button"
          className="secondary toggle"
          aria-label="Room details"
          onClick={() => setDetails(!details)}
        >
          {details ? (
            <X />
          ) : (
            <>
              <Users />
              {room.members.length}
            </>
          )}
        </button>
      </div>
      {room.test && (
        <div className="role-bar">
          <span>Test room</span>
          {room.links ? (
            <>
              <select
                aria-label="Switch participant"
                disabled={busy}
                value={role}
                onChange={(e) => {
                  setRole(e.target.value);
                  setDraft("");
                  setCopied("");
                }}
              >
                {room.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <button type="button" onClick={copyRole}>
                <Copy />
                {copied === role ? "Copied" : "Copy link"}
              </button>
            </>
          ) : (
            <b>Playing as {person?.name}</b>
          )}
        </div>
      )}
      <div className="room-body">
        <section className={details ? "covered" : ""}>
          {lobby ? (
            <Lobby key={room.invite} room={room} act={act} busy={busy} />
          ) : (
            <>
              <Timeline room={room} />
              <div className="compose" aria-live="polite">
                {room.state === "active" ? (
                  <>
                    <div className="turn-label">
                      <b className={mine ? "active" : ""}>
                        {mine ? "Your turn" : `Waiting for ${speaker?.name}`}
                      </b>
                      {mine && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void act({ type: "skip" })}
                        >
                          Skip turn
                          <FastForward />
                        </button>
                      )}
                    </div>
                    <div className="composer">
                      <textarea
                        aria-label="Message"
                        placeholder={
                          mine ? "Say your piece…" : "Wait for your turn…"
                        }
                        maxLength={5000}
                        value={draft}
                        readOnly={!mine}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (
                            e.key === "Enter" &&
                            !e.shiftKey &&
                            !e.nativeEvent.isComposing &&
                            matchMedia("(pointer:fine)").matches
                          ) {
                            e.preventDefault();
                            send();
                          }
                        }}
                      />
                      <button
                        type="button"
                        aria-label="Send"
                        className="primary"
                        onClick={send}
                        disabled={busy || !mine || !draft.trim()}
                      >
                        <ArrowUp />
                      </button>
                    </div>
                  </>
                ) : room.state === "pending" ? (
                  <div className="notice">
                    <Mark size={24} />
                    Beef is thinking…
                  </div>
                ) : room.state === "closed" ? (
                  <div className="notice">
                    <CircleCheck />
                    Room closed
                  </div>
                ) : (
                  <div className="notice">
                    Beef couldn’t respond.
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={() => void act({ type: "retry" })}
                    >
                      <RefreshCw />
                      Retry
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
        <aside className={details ? "show" : ""}>
          <Members
            room={room}
            user={room.seat && person ? person : user}
            act={act}
            busy={busy}
          />
        </aside>
      </div>
      {(error || offline) && (
        <p role="alert" className="error toast">
          {error || "Reconnecting…"}
        </p>
      )}
    </main>
  );
}
