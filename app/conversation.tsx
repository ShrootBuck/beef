"use client";
import { Markdown } from "@pierre/words/react";
import {
  ArrowLeft,
  Check,
  Copy,
  DoorOpen,
  LockKeyhole,
  RotateCcw,
  Share,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Action, Person, Room } from "@/lib/types";
import { api, feedback, invalidLink, poll, RequestError } from "./api";
import { SharedFile } from "./attachment";
import { Composer, HostPass } from "./composer";
import { Avatar, Mark, Waves } from "./graphics";
import { ConfirmAction } from "./modal";

type Act = (action: Action) => Promise<boolean>;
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
  const speaker = room.members.find((m) => m.id === room.currentId);
  return (
    <div className="members">
      <div className="mobile-topic">
        <small>Topic</small>
        <h3>{room.title}</h3>
      </div>
      <h3>Participants</h3>
      {room.members.map((person, i) => {
        const current = person.id === room.currentId;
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
                  ? i === 0
                    ? "Host · Speaking"
                    : "Speaking"
                  : i === 0
                    ? "Host"
                    : "Participant"}
              </small>
            </div>
            {lobby && host && i > 0 && (
              <ConfirmAction
                className="icon"
                aria-label={`Remove ${person.name}`}
                disabled={busy}
                question={`Remove ${person.name}?`}
                description="The current invite will stop working. Anyone else who hasn’t joined yet will need a new link."
                actionLabel="Remove"
                onConfirm={() => void act({ type: "kick", userId: person.id })}
              >
                <UserMinus />
              </ConfirmAction>
            )}
            {current && <span className="dot" />}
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
        <div className="host-actions">
          {room.test && speaker && speaker.id !== user.id && (
            <HostPass
              key={room.version}
              room={room}
              speaker={speaker}
              busy={busy}
              act={act}
            />
          )}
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
        </div>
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
  const url = `${location.origin}/#join/${room.invite}`;
  async function share() {
    try {
      await navigator.share({ url, title: "Join my room on Beef" });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setManual(url);
    }
  }
  async function copy() {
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
            {canStart
              ? "Once you start, no one else can join. You’ll go first."
              : "Send a private link to the people you want here. You can start as soon as someone joins."}
          </p>
          <div className="joined" aria-live="polite">
            {room.members.slice(1).map((person, i) => (
              <span key={person.id}>
                <Avatar name={person.name} position={i + 1} />
                {person.name}
              </span>
            ))}
          </div>
          <div className="actions">
            <button
              className={canStart ? "secondary" : "primary"}
              type="button"
              onClick={copy}
            >
              {copied ? <Check /> : <Copy />}
              {copied ? "Copied" : "Copy invite"}
            </button>
            {typeof navigator.share === "function" && (
              <button
                className="secondary share"
                type="button"
                aria-label="Share invite"
                onClick={share}
              >
                <Share />
              </button>
            )}
            {canStart && (
              <button
                className="primary"
                type="button"
                disabled={busy}
                onClick={() => void act({ type: "start" })}
              >
                Start chat
              </button>
            )}
          </div>
          {manual && (
            <input
              readOnly
              aria-label="Invite link"
              value={manual}
              onFocus={(e) => e.target.select()}
            />
          )}
          {!canStart && (
            <small className="waiting" aria-live="polite">
              <span className="dot" />
              Waiting for someone to join
            </small>
          )}
          <ConfirmAction
            className="muted"
            disabled={busy}
            question="Reset the invite link?"
            description="The old link will stop working. Everyone already here will stay in the room."
            actionLabel="Reset link"
            onConfirm={() => void act({ type: "rotate" })}
          >
            <RotateCcw />
            Reset invite link
          </ConfirmAction>
        </>
      ) : (
        <>
          <h2>You’re in</h2>
          <p>
            {room.members[0].name} will start the chat once everyone’s here.
            You’ll take turns in join order.
          </p>
        </>
      )}
    </div>
  );
}

function Timestamp({ at }: { at: number }) {
  const date = new Date(at);
  return (
    <time dateTime={date.toISOString()} title={date.toLocaleString()}>
      {date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
    </time>
  );
}

function Timeline({ room, seat }: { room: Room; seat?: string }) {
  const panel = useRef<HTMLDivElement>(null);
  const sticky = useRef(true);
  const [unread, setUnread] = useState(false);
  const length = room.history.length;
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    if (sticky.current || !length) el.scrollTop = el.scrollHeight;
    else setUnread(true);
  }, [length]);
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (sticky.current && el.clientHeight) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      className="timeline"
      ref={panel}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (!el.clientHeight) return;
        sticky.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
        if (sticky.current) setUnread(false);
      }}
    >
      <div role="log" aria-live="polite" aria-label="Conversation">
        {room.history.map((event) => {
          const pos =
            event.kind === "turn"
              ? room.members.findIndex((m) => m.id === event.userId)
              : -1;
          const name = room.members[pos]?.name;
          return (
            <Fragment key={`${event.round}-${pos}`}>
              {event.kind === "turn" && event.text === null ? (
                <p className="skip-line">
                  {event.hostPassed
                    ? `${room.members[0].name} (host) passed ${name}’s turn`
                    : `${name} skipped this turn`}
                  <Timestamp at={event.at} />
                </p>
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
                      <Timestamp at={event.at} />
                    </div>
                    {event.kind === "turn" &&
                      event.attachments?.map((file) => (
                        <SharedFile
                          key={file.id}
                          file={file}
                          id={room.id}
                          seat={seat}
                        />
                      ))}
                    <Markdown
                      mode="static"
                      className="chat-message"
                      disallowedElements={["img"]}
                      lineNumbers={false}
                      controls={{ code: { download: false, copy: true } }}
                    >
                      {event.kind === "turn"
                        ? (event.text ?? "")
                        : event.verdict.message}
                    </Markdown>
                  </div>
                </article>
              )}
            </Fragment>
          );
        })}
        {!length && (
          <div className="opening">
            <Mark size={40} />
            {room.state === "closed" ? (
              <h3>No messages yet</h3>
            ) : (
              <>
                <h3>Let’s hear it.</h3>
                <p>
                  The host starts. Take turns in join order, then Beef weighs
                  in.
                </p>
              </>
            )}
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
  const [details, setDetails] = useState(false);
  const [role, setRole] = useState(user.id);
  const [copied, setCopied] = useState("");
  const version = useRef(0);
  const update = useCallback((next: Room) => {
    if (next.version > version.current) {
      version.current = next.version;
      if (next.links && next.currentId) {
        setRole(next.currentId);
        setCopied("");
      }
      setRoom(next);
      setError("");
    }
  }, []);
  useEffect(
    () =>
      poll(async (signal) => {
        try {
          const next = await api<Room | null>(
            {
              op: "read",
              seat,
              id,
              version: version.current,
            },
            signal,
          );
          if (signal.aborted) return false;
          setOffline(false);
          if (next) update(next);
        } catch (e) {
          if (signal.aborted) return false;
          if (invalidLink(e)) {
            setRoom(undefined);
            setError(
              e instanceof RequestError && e.status === 400
                ? "This room link is invalid. Ask the host for a new one."
                : feedback(e),
            );
            return false;
          }
          setOffline(true);
        }
        return true;
      }, 1200),
    [id, update, seat],
  );
  async function act(action: Action, files?: File[]) {
    if (!room || busy) return false;
    setBusy(true);
    setError("");
    try {
      const acting =
        seat ??
        (["send", "skip"].includes(action.type)
          ? room.links?.[role]
          : undefined);
      const next = await api<Room | null>(
        {
          op: "act",
          seat: acting,
          id,
          version: room.version,
          action,
        },
        undefined,
        files,
      );
      if (!next) {
        home();
        return true;
      }
      update(
        room.links ? { ...next, links: room.links, seat: undefined } : next,
      );
      setDetails(false);
      return true;
    } catch (e) {
      setError(feedback(e));
      return false;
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
  const host = !room.seat && user.id === room.members[0].id;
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
  const lobby = room.state === "lobby";
  return (
    <main className="conversation">
      <div className="room-head">
        <a href="#rooms" aria-label="Back to rooms" className="icon">
          <ArrowLeft />
        </a>
        <h1 title={room.title}>{room.title}</h1>
        <small>
          <LockKeyhole />
          Private
        </small>
        <button
          type="button"
          className="secondary toggle"
          aria-label="Room details"
          aria-expanded={details}
          aria-controls="room-details"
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
      {(error || offline) && (
        <p role="alert" className="error connection">
          {error || "Reconnecting…"}
          {error && (
            <button
              type="button"
              className="icon"
              aria-label="Dismiss error"
              onClick={() => setError("")}
            >
              <X />
            </button>
          )}
        </p>
      )}
      <div className="room-body">
        <section className={details ? "covered" : ""}>
          {lobby ? (
            <Lobby key={room.invite} room={room} act={act} busy={busy} />
          ) : (
            <>
              <Timeline room={room} seat={seat} />
              <Composer
                room={room}
                actor={actor}
                host={host}
                act={act}
                busy={busy}
              />
            </>
          )}
        </section>
        <aside id="room-details" className={details ? "show" : ""}>
          <Members
            room={room}
            user={room.seat && person ? person : user}
            act={act}
            busy={busy}
          />
        </aside>
      </div>
    </main>
  );
}
