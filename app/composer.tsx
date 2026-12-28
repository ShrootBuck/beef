import { ArrowUp, CircleCheck, FastForward, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import {
  type Action,
  HOST_PASS_DELAY_MS,
  type Person,
  type Room,
} from "@/lib/types";
import { Mark } from "./graphics";
import { ConfirmAction } from "./modal";

type Controls = {
  room: Room;
  busy: boolean;
  act: (action: Action) => Promise<boolean>;
};

export function HostPass({
  room,
  speaker,
  act,
  busy,
}: Controls & { speaker: Person }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const delay =
      room.updated + HOST_PASS_DELAY_MS - (room.serverTime ?? Date.now());
    const timer = setTimeout(() => setReady(true), Math.max(0, delay));
    return () => clearTimeout(timer);
  }, [room.updated, room.serverTime]);
  if (!ready) return null;
  const next =
    room.members[(room.members.indexOf(speaker) + 1) % room.members.length];
  return (
    <ConfirmAction
      className={room.test ? "secondary wide" : undefined}
      disabled={busy}
      question={`Pass ${speaker.name}’s turn?`}
      description={`${next.name} will go next. Everyone will see that you passed ${speaker.name}’s turn.`}
      actionLabel="Pass turn"
      onConfirm={() => void act({ type: "pass" })}
    >
      {room.test ? "Pass as host" : "Pass turn"} <FastForward />
    </ConfirmAction>
  );
}

const messageLimit = 5000;

export function Composer({
  room,
  actor,
  host,
  busy,
  act,
}: Controls & { actor: string; host: boolean }) {
  // Keep unsent text local to this open room, including across test-role changes.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[actor] ?? "";
  const mine = room.currentId === actor;
  const speaker = room.members.find((m) => m.id === room.currentId);
  useEffect(() => {
    if (!mine || room.links) return;
    const previous = document.title;
    document.title = "Your turn · Beef";
    return () => {
      document.title = previous;
    };
  }, [mine, room.links]);
  const canSend = mine && !busy && !!draft.trim();
  function edit(text: string) {
    setDrafts((previous) => ({ ...previous, [actor]: text }));
  }
  async function send() {
    if (canSend && (await act({ type: "send", text: draft }))) edit("");
  }
  return (
    <div className="compose">
      {room.state === "closed" ? (
        <div className="notice" aria-live="polite">
          <CircleCheck /> Room closed
        </div>
      ) : (
        <>
          <div className="turn-label">
            <div className="turn-status" aria-live="polite">
              {room.state === "pending" ? (
                <>
                  <Mark size={20} /> Beef is thinking…
                </>
              ) : room.state === "failed" ? (
                <>Beef couldn’t respond.</>
              ) : (
                <b className={mine ? "active" : ""}>
                  {mine
                    ? room.links
                      ? `Replying as ${speaker?.name}`
                      : "Your turn"
                    : `Waiting for ${speaker?.name}`}
                </b>
              )}
            </div>
            {room.state === "failed" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void act({ type: "retry" })}
              >
                <RefreshCw /> Retry
              </button>
            )}
            {mine && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void act({ type: "skip" })}
              >
                Skip turn <FastForward />
              </button>
            )}
            {host && !room.test && speaker && !mine && (
              <HostPass
                key={room.version}
                room={room}
                act={act}
                busy={busy}
                speaker={speaker}
              />
            )}
          </div>
          <div className="composer">
            <textarea
              aria-label="Message"
              placeholder={mine ? "Say your piece…" : "Draft a reply…"}
              rows={1}
              maxLength={messageLimit}
              value={draft}
              readOnly={busy}
              onChange={(e) => edit(e.target.value)}
              onKeyDown={(e) => {
                if (
                  mine &&
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  matchMedia("(pointer:fine)").matches
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            {draft.length >= messageLimit - 250 && (
              <small className="remaining" aria-live="polite">
                {messageLimit - draft.length} left
              </small>
            )}
            <button
              type="button"
              aria-label="Send"
              title={mine ? "Send" : "Send when it’s your turn"}
              className="primary"
              onClick={() => void send()}
              disabled={!canSend}
            >
              <ArrowUp />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
