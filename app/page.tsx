"use client";
import { createAuthClient } from "better-auth/react";
import {
  ArrowRight,
  CircleHelp,
  Link2,
  LockKeyhole,
  LogOut,
  MessagesSquare,
  RefreshCw,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import type { Person, Preview, Profile, Room } from "@/lib/types";
import { api, feedback, invalidLink, poll } from "./api";
import { Conversation } from "./conversation";
import { Dashboard } from "./dashboard";
import { Apple, Mark, Waves } from "./graphics";
import { Modal } from "./modal";

const auth = createAuthClient();
type Sheet = "guide" | "privacy" | "new" | "account" | null;
function Info({ sheet }: { sheet: "guide" | "privacy" }) {
  if (sheet === "privacy")
    return (
      <>
        <h2 id="modal-title">Room privacy</h2>
        <p>
          In a private room, signed-in invitees can see the topic and host name.
          Only members can read messages. Starting the chat locks the group. In
          a test room, anyone with a participant link can read and play that
          role.
        </p>
        <p>
          Beef stores messages on its server and sends the conversation to its
          AI provider (OpenAI by default), including file details, supported
          images and text excerpts. Search providers may receive web queries.
          Avoid sharing sensitive details.
        </p>
        <p>Closing a room pauses it and keeps its history for members.</p>
      </>
    );
  return (
    <>
      <h2 id="modal-title">How Beef works</h2>
      {[
        [
          Link2,
          "Join a private room",
          "The host picks a topic and shares a link. Sign in with Apple and choose your name.",
        ],
        [
          MessagesSquare,
          "Take turns",
          "The host starts, then everyone else goes in join order. You can write ahead and send on your turn, or skip. After a minute, the host can pass a turn. Everyone sees when that happens.",
        ],
        [
          Mark,
          "Hear from Beef",
          "Beef replies once everyone has spoken or passed. If everyone passes, it stays quiet. It can check facts, challenge an argument or ask you to clarify.",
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
  profile: Profile;
  invite: boolean;
  error: string;
}) {
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  async function login() {
    setBusy(true);
    try {
      if (/^#(join|room)\/[^/]+$/.test(location.hash))
        sessionStorage.setItem("beef-return", location.hash);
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
          disabled={!profile.configured || busy}
        >
          <Apple />
          {busy ? "Connecting…" : "Sign in with Apple"}
        </button>
        {(issue || error || !profile.configured) && (
          <p className="error" role="alert">
            {issue || error || "Apple sign-in is unavailable right now."}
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
    if (busy) return;
    setError("");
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
          <h2 id="modal-title">New room</h2>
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
                Starts immediately. You automatically switch to the next
                speaker. Anyone with a participant link can play that role.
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
        {busy
          ? preview
            ? "Joining…"
            : "Creating…"
          : preview
            ? "Join room"
            : "Create room"}
        <ArrowRight />
      </button>
    </form>
  );
}

export default function Home() {
  const [sheet, setSheet] = useState<Sheet>(null);
  const [profile, setProfile] = useState<Profile>();
  const [route, setRoute] = useState<{ hash: string }>();
  const [signInError, setSignInError] = useState("");
  const [failure, setFailure] = useState<{ message: string; retry: boolean }>();
  const [preview, setPreview] = useState<Preview>();
  const hash = route?.hash ?? "";
  const [kind, key, seat, extra] = hash.slice(1).split("/");
  const user = profile?.user;
  const broken =
    (kind === "play" && (!key || !seat || extra !== undefined)) ||
    ((kind === "room" || kind === "join") && (!key || seat !== undefined));
  const playing = kind === "play" && !broken;
  const inRoom = playing || (!!user && kind === "room" && !broken);
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("beef-return");
      if (!location.hash && saved && /^#(join|room)\/[^/]+$/.test(saved))
        history.replaceState(null, "", saved);
      sessionStorage.removeItem("beef-return");
    } catch {
      // Storage may be unavailable in restrictive browser modes.
    }
    function update() {
      setSheet(null);
      setPreview(undefined);
      setFailure(undefined);
      setRoute({ hash: location.hash });
      if (location.search) {
        if (new URLSearchParams(location.search).has("error"))
          setSignInError("Sign-in didn’t finish. Please try again.");
        history.replaceState(null, "", location.pathname + location.hash);
      }
    }
    update();
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  useEffect(() => {
    if (!route || broken) return;
    const dashboard = !route.hash || route.hash === "#rooms";
    return poll(async (signal) => {
      try {
        const next = await api<Profile>({ op: "profile" }, signal);
        if (signal.aborted) return false;
        setProfile(next);
        setFailure(undefined);
        if (next.user && kind === "join") {
          const info = await api<Preview>(
            { op: "preview", invite: key },
            signal,
          );
          if (signal.aborted) return false;
          if (info.joined) location.replace(`#room/${info.id}`);
          else setPreview(info);
        }
        return dashboard && !!next.user;
      } catch (e) {
        if (!signal.aborted)
          setFailure({ message: feedback(e), retry: !invalidLink(e) });
        return dashboard && !invalidLink(e);
      }
    }, 5500);
  }, [route, kind, key, broken]);
  const retry = failure?.retry && (
    <button
      type="button"
      className="secondary"
      onClick={() => {
        setFailure(undefined);
        setRoute({ hash });
      }}
    >
      <RefreshCw /> Try again
    </button>
  );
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
              {Array.from(user.name)[0]}
            </button>
          )}
        </nav>
      </header>
      {broken ? (
        <main className="join">
          <p role="alert">
            This link is incomplete. Ask the host for a new one.
          </p>
          <a href="#rooms">Back to rooms</a>
        </main>
      ) : playing ? (
        <Conversation
          key={hash}
          seat={seat}
          id={key}
          user={{ id: "", name: "" }}
          home={home}
        />
      ) : !profile ? (
        <main className="join">
          <Mark size={42} />
          <p aria-live="polite">{failure?.message || "Loading…"}</p>
          {retry}
        </main>
      ) : !user ? (
        <Landing
          profile={profile}
          invite={kind === "join"}
          error={signInError}
        />
      ) : inRoom ? (
        <Conversation
          key={`${key}-${user.id}`}
          id={key}
          user={user}
          home={home}
        />
      ) : kind === "join" ? (
        <main className="join">
          {preview ? (
            <RoomForm user={user} preview={preview} token={key} open={open} />
          ) : (
            <p aria-live="polite">{failure?.message || "Checking invite…"}</p>
          )}
          {retry}
          <a href="#rooms">Back to rooms</a>
        </main>
      ) : (
        <>
          {failure && (
            <div role="alert" className="notice">
              {failure.message} {retry}
            </div>
          )}
          <Dashboard
            profile={profile}
            user={user}
            create={() => setSheet("new")}
          />
        </>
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
              <h2 id="modal-title">{user.name}</h2>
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
