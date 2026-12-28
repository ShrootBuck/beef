import { ChevronRight, Plus, Search, X } from "lucide-react";
import { useState } from "react";
import type { Person, Profile, RoomSummary } from "@/lib/types";
import { Avatar, Mark, Waves } from "./graphics";

function status(room: RoomSummary, user: Person) {
  if (room.state === "active") {
    if (room.currentId === user.id) return "Your turn";
    const speaker = room.members.find((m) => m.id === room.currentId);
    return room.test ? `Reply as ${speaker?.name}` : `${speaker?.name}’s turn`;
  }
  if (room.state === "lobby" && room.members[0].id === user.id)
    return room.members.length > 1 ? "Ready to start" : "Invite someone";
  return {
    pending: "Beef is thinking",
    lobby: "Waiting for host",
    closed: "Closed",
    failed: "Needs retry",
  }[room.state];
}

function RoomRow({ room, user }: { room: RoomSummary; user: Person }) {
  const others = room.members.filter((m) => m.id !== user.id);
  const date = new Date(room.updated);
  const today = new Date();
  const recent = date.toDateString() === today.toDateString();
  const ready =
    room.currentId === user.id ||
    (room.test && room.state === "active") ||
    (room.state === "lobby" &&
      others.length > 0 &&
      room.members[0].id === user.id);
  return (
    <a className="room-row" href={`#room/${room.id}`}>
      <div className="room-icons">
        {(others.length ? others : room.members).slice(0, 2).map((person) => (
          <Avatar
            key={person.id}
            name={person.name}
            position={room.members.indexOf(person)}
          />
        ))}
      </div>
      <h2>{room.title}</h2>
      <small className="roster">
        {room.test && <span>Test</span>}
        <span>{others.map((m) => m.name).join(", ") || "Just you"}</span>
      </small>
      <span
        className={`room-status ${ready ? "active" : room.state === "failed" ? "failed" : ""}`}
      >
        {ready && <span className="dot" />}
        {status(room, user)}
      </span>
      <time dateTime={date.toISOString()} title={date.toLocaleString()}>
        {recent
          ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
          : date.toLocaleDateString([], {
              month: "short",
              day: "numeric",
              year:
                date.getFullYear() === today.getFullYear()
                  ? undefined
                  : "numeric",
            })}
      </time>
      <ChevronRight aria-hidden="true" />
    </a>
  );
}

export function Dashboard({
  profile,
  user,
  create,
}: {
  profile: Profile;
  user: Person;
  create: () => void;
}) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const matches = profile.rooms.filter(
    (room) =>
      room.title.toLowerCase().includes(query) ||
      room.members.some((person) => person.name.toLowerCase().includes(query)),
  );
  const open = matches.filter((room) => room.state !== "closed");
  const closed = matches.filter((room) => room.state === "closed");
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
              : "Open an invite from your host to join a room."}
          </p>
        </div>
      ) : (
        <div className="room-list">
          {(profile.rooms.length >= 5 || search) && (
            <div className="search">
              <Search aria-hidden="true" />
              <input
                type="text"
                aria-label="Search rooms"
                placeholder="Search by topic or name"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setSearch("");
                }}
              />
              {search && (
                <button
                  type="button"
                  className="icon"
                  aria-label="Clear search"
                  onClick={() => setSearch("")}
                >
                  <X />
                </button>
              )}
            </div>
          )}
          {matches.length === 0 && (
            <p className="no-results" aria-live="polite">
              No rooms match your search.
            </p>
          )}
          {open.map((room) => (
            <RoomRow key={room.id} room={room} user={user} />
          ))}
          {closed.length > 0 && (
            <details
              key={query ? "search" : "all"}
              open={!!query || !open.length}
            >
              <summary>Closed rooms ({closed.length})</summary>
              {closed.map((room) => (
                <RoomRow key={room.id} room={room} user={user} />
              ))}
            </details>
          )}
        </div>
      )}
    </main>
  );
}
