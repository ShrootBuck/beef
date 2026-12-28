"use client";
import { createAuthClient } from "better-auth/react";
import {
  ArrowRight,
  ChevronRight,
  CircleHelp,
  Link2,
  LockKeyhole,
  LogOut,
  MessagesSquare,
  Plus,
  X,
} from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Person, Preview, Profile, Room, RoomSummary } from "@/lib/types";
import { api, feedback } from "./api";
import { Conversation } from "./conversation";
import { Apple, Mark, Waves } from "./graphics";

const auth = createAuthClient();
type Sheet = "guide" | "privacy" | "new" | "account" | null;
function Modal({
  children,
  close,
}: {
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} closedby="any" onClose={close}>
      <button
        type="button"
        aria-label="Close"
        className="icon dismiss"
        onClick={close}
      >
        <X />
      </button>
      {children}
    </dialog>
  );
}

function Info({ sheet }: { sheet: "guide" | "privacy" }) {
  if (sheet === "privacy")
    return (
      <>
        <h2>Room privacy</h2>
        <p>
          Only people signed in with an invite can join before the host starts.
          People with the link can see the topic and host name after signing in.
          Once the chat starts, the room locks.
        </p>
        <p>
          Beef stores messages on its server. It sends the conversation to
          OpenAI through OpenCode to moderate the chat. Web searches may send
          queries to search providers. Avoid sharing sensitive details.
        </p>
        <p>Closing a room pauses it and keeps its history for members.</p>
      </>
    );
  return (
    <>
      <h2>How Beef works</h2>
      {[
        [
          Link2,
          "Join a private room",
          "The host picks a topic and shares a link. Sign in with Apple and choose your name.",
        ],
        [
          MessagesSquare,
          "Take turns",
          "Go in the order you joined. Say your piece or skip. Everyone sees each turn as it happens.",
        ],
        [
          Mark,
          "Hear from Beef",
          "After everyone speaks or skips, your AI moderator weighs in. It can check the web, challenge a shaky argument, or suggest a way forward. Then you go again.",
        ],
      ].map(([Icon, title, body]) => (
        <div key={String(title)} className="step">
          <span>{typeof Icon !== "string" && <Icon size={22} />}</span>
          <div>
            <b>{String(title)}</b>
            <p>{String(body)}</p>
          </div>
        </div>
      ))}
    </>
  );
}

function Landing({
  profile,
  invite,
  error,
}: {
  profile?: Profile;
  invite: boolean;
  error: string;
}) {
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  async function login() {
    setBusy(true);
    try {
      if (!profile?.configured) throw new Error();
      if (invite) sessionStorage.setItem("beef-invite", location.hash);
      const res = await auth.signIn.social({
        provider: "apple",
        callbackURL: `${location.origin}/`,
        errorCallbackURL: `${location.origin}/?error=apple`,
      });
      if (res.error) throw res.error;
    } catch {
      setIssue("Apple sign-in is unavailable right now. Try again soon.");
      setBusy(false);
    }
  }
  return (
    <main className="landing">
      <Waves />
      <div className="intro">
        <h1>{invite ? "You’re invited." : "Settle the beef."}</h1>
        <p>
          {invite
            ? "Sign in to see who invited you and what’s up for discussion."
            : "A private chat with an AI moderator that checks facts, calls out bad arguments, and helps you talk it out."}
        </p>
        <button
          className="apple"
          type="button"
          onClick={login}
          disabled={!profile || busy}
        >
          <Apple />
          {busy ? "Connecting…" : "Sign in with Apple"}
        </button>
        {(issue || error) && (
          <p className="error" role="alert">
            {issue || error}
          </p>
        )}
      </div>
    </main>
  );
}

function RoomForm({
  owner,
  user,
  preview,
  token,
  open,
}: {
  owner?: boolean;
  user: Person;
  preview?: Preview;
  token?: string;
  open: (r: Room) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [testing, setTesting] = useState(false);
  const [names, setNames] = useState([""]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const data = Object.fromEntries(new FormData(e.currentTarget));
    try {
      open(
        await api<Room>({
          ...data,
          others: testing ? names : undefined,
          op: preview ? "join" : "create",
          invite: token,
        }),
      );
    } catch (e) {
      setError(feedback(e));
      setBusy(false);
    }
  }
  return (
    <form className="room-form" onSubmit={submit}>
      {preview ? (
        <>
          <small>{preview.host} invited you to</small>
          <h2>{preview.title}</h2>
        </>
      ) : (
        <>
          <h2>New room</h2>
          <label>
            Topic
            <input
              name="title"
              placeholder="What’s the disagreement?"
              required
              maxLength={120}
              pattern=".*\S.*"
            />
          </label>
        </>
      )}
      <label>
        Your name
        <input
          name="name"
          required
          defaultValue={user.name}
          maxLength={32}
          pattern=".*\S.*"
        />
      </label>
      {owner && (
        <>
          <label className="test-mode">
            <input
              type="checkbox"
              checked={testing}
              onChange={(e) => setTesting(e.target.checked)}
            />
            Test room
          </label>
          {testing && (
            <>
              {names.map((name, i) => (
                <label key={`seat-${i + 2}`}>
                  Participant {i + 2}
                  <input
                    required
                    maxLength={32}
                    pattern=".*\S.*"
                    value={name}
                    onChange={(e) =>
                      setNames(
                        names.map((n, j) => (i === j ? e.target.value : n)),
                      )
                    }
                  />
                </label>
              ))}
              <div className="test-actions">
                <button type="button" onClick={() => setNames([...names, ""])}>
                  + Add participant
                </button>
                {names.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setNames(names.slice(0, -1))}
                  >
                    Remove last
                  </button>
                )}
              </div>
              <p>
                Starts immediately. Switch participants or copy a link for each
                one. Anyone with a link can play that role.
              </p>
            </>
          )}
        </>
      )}
      <p className="hint">
        Everyone in this room can see your name and messages. Beef uses AI and
        can search the web.
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="primary wide" disabled={busy} type="submit">
        {preview ? "Join room" : "Create room"}
        <ArrowRight />
      </button>
    </form>
  );
}

function status(room: RoomSummary, user: Person) {
  if (room.state === "active")
    return room.currentId === user.id
      ? "Your turn"
      : `${room.members.find((m) => m.id === room.currentId)?.name}’s turn`;
  return {
    pending: "Beef is thinking",
    lobby: "Waiting to start",
    closed: "Closed",
    failed: "Needs retry",
  }[room.state];
}
function Dashboard({
  profile,
  user,
  create,
}: {
  profile: Profile;
  user: Person;
  create: () => void;
}) {
  return (
    <main className="dashboard">
      <div className="section-heading">
        <h1>Your rooms</h1>
        {profile.canCreate && (
          <button type="button" className="primary" onClick={create}>
            <Plus />
            New room
          </button>
        )}
      </div>
      {profile.rooms.length === 0 ? (
        <div className="empty">
          <div className="mini-art">
            <Waves />
            <Mark size={56} />
          </div>
          <h2>
            {profile.canCreate ? "What’s the beef?" : "Waiting for an invite?"}
          </h2>
          <p>
            {profile.canCreate
              ? "Start a room, then share a private link with the people you want to talk to."
              : "Open a room link from your host to join. Only the site owner can create new rooms right now."}
          </p>
        </div>
      ) : (
        <div className="room-list">
          {profile.rooms.map((room) => (
            <a key={room.id} href={`#room/${room.id}`}>
              <div>
                <h3>{room.title}</h3>
                <small>
                  {room.test && "Test room · "}
                  {room.members.length}{" "}
                  {room.members.length === 1 ? "person" : "people"}
                </small>
              </div>
              <span className={room.currentId === user.id ? "active" : ""}>
                {status(room, user)}
              </span>
              <ChevronRight />
            </a>
          ))}
        </div>
      )}
    </main>
  );
}

export default function Home() {
  const [sheet, setSheet] = useState<Sheet>(null);
  const [profile, setProfile] = useState<Profile>();
  const [route, setRoute] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [kind, key, seat] = route.slice(1).split("/");
  const user = profile?.user;
  const loggedIn = !!user;
  const playing = kind === "play" && key && seat;
  const inRoom = playing || (user && kind === "room" && key);
  useEffect(() => {
    const saved = sessionStorage.getItem("beef-invite");
    if (!location.hash && saved?.startsWith("#join/"))
      history.replaceState(null, "", saved);
    sessionStorage.removeItem("beef-invite");
    function update() {
      setSheet(null);
      setPreview(undefined);
      setRoute(location.hash);
      setError(
        location.search.includes("error=")
          ? "Sign-in didn’t finish. Please try again."
          : "",
      );
      if (location.search)
        history.replaceState(null, "", location.pathname + location.hash);
    }
    update();
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  useEffect(() => {
    let stopped = false;
    async function refresh() {
      try {
        const next = await api<Profile>({ op: "profile" });
        if (stopped) return;
        setProfile(next);
        if (next.user && kind === "join" && key) {
          const info = await api<Preview>({ op: "preview", invite: key });
          if (stopped) return;
          if (info.joined) location.replace(`#room/${info.id}`);
          else setPreview(info);
        }
      } catch (e) {
        if (!stopped) setError(feedback(e));
      }
    }
    void refresh();
    const interval = setInterval(() => {
      if (
        !document.hidden &&
        (!location.hash || location.hash === "#rooms") &&
        loggedIn
      )
        void refresh();
    }, 5500);
    return () => {
      stopped = true;
      clearInterval(interval);
    };
  }, [kind, key, loggedIn]);
  function open(room: Room) {
    setSheet(null);
    location.replace(`#room/${room.id}`);
  }
  const home = () => {
    location.hash = "";
  };
  return (
    <div className={inRoom ? "shell chat-shell" : "shell"}>
      <header className="top">
        <a href="#rooms" className="brand" aria-label="Beef home">
          <Mark />
          beef
        </a>
        <nav>
          <button
            className="help"
            type="button"
            onClick={() => setSheet("guide")}
          >
            <CircleHelp />
            How it works
          </button>
          {user && (
            <button
              type="button"
              className="avatar"
              aria-label="Account"
              onClick={() => setSheet("account")}
            >
              {user.name.slice(0, 1)}
            </button>
          )}
        </nav>
      </header>
      {playing ? (
        <Conversation
          key={seat}
          seat={seat}
          id={key}
          user={{ id: "", name: "" }}
          home={home}
        />
      ) : !user ? (
        <Landing profile={profile} invite={kind === "join"} error={error} />
      ) : inRoom ? (
        <Conversation key={key} id={key} user={user} home={home} />
      ) : kind === "join" ? (
        <main className="join">
          {preview ? (
            <RoomForm user={user} preview={preview} token={key} open={open} />
          ) : (
            <p>{error || "Checking invite…"}</p>
          )}
          <a href="#rooms">Back to rooms</a>
        </main>
      ) : (
        <Dashboard
          profile={profile}
          user={user}
          create={() => setSheet("new")}
        />
      )}
      {!inRoom && (
        <footer>
          <span>
            <LockKeyhole />
            Invite-only rooms
          </span>
          <button type="button" onClick={() => setSheet("privacy")}>
            Privacy
          </button>
        </footer>
      )}
      {sheet && (
        <Modal close={() => setSheet(null)}>
          {sheet === "new" && user ? (
            <RoomForm owner={profile.owner} user={user} open={open} />
          ) : sheet === "account" && user ? (
            <>
              <h2>{user.name}</h2>
              <button
                type="button"
                className="secondary wide"
                onClick={async () => {
                  const r = await auth.signOut();
                  if (!r.error) location.assign("/");
                }}
              >
                <LogOut />
                Sign out
              </button>
            </>
          ) : sheet === "guide" || sheet === "privacy" ? (
            <Info sheet={sheet} />
          ) : null}
        </Modal>
      )}
    </div>
  );
}
