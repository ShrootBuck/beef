import {
  ArrowUp,
  CircleCheck,
  FastForward,
  Paperclip,
  RefreshCw,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type Action,
  fileKind,
  HOST_PASS_DELAY_MS,
  type Person,
  type Room,
  uploadError,
} from "@/lib/types";
import { sizeLabel } from "./attachment";
import { Mark } from "./graphics";
import { ConfirmAction } from "./modal";

type Controls = {
  room: Room;
  busy: boolean;
  act: (action: Action, files?: File[]) => Promise<boolean>;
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
  const picker = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Record<string, File[]>>({});
  const [problem, setProblem] = useState("");
  const files = pending[actor] ?? [];
  function choose(items: File[]) {
    items = items.filter(
      (file, i) =>
        items.findIndex(
          (other) =>
            other.name === file.name &&
            other.size === file.size &&
            other.lastModified === file.lastModified,
        ) === i,
    );
    const issue = uploadError(items);
    setProblem(issue ?? "");
    if (!issue) setPending((old) => ({ ...old, [actor]: items }));
  }
  const mine = room.currentId === actor;
  const index = room.members.findIndex((m) => m.id === room.currentId);
  const speaker = room.members[index];
  const next = room.members[index + 1] ?? room.members[0];
  useEffect(() => {
    if (!mine || room.links) return;
    const previous = document.title;
    document.title = "Your turn · Beef";
    return () => {
      document.title = previous;
    };
  }, [mine, room.links]);
  const canSend = mine && !busy && (!!draft.trim() || files.length > 0);
  function edit(text: string) {
    setDrafts((previous) => ({ ...previous, [actor]: text }));
  }
  async function send() {
    if (canSend && (await act({ type: "send", text: draft }, files))) {
      edit("");
      choose([]);
    }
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
                <>
                  <b className={mine ? "active" : ""}>
                    {mine
                      ? room.links
                        ? `Replying as ${speaker?.name}`
                        : "Your turn"
                      : `Waiting for ${speaker?.name}`}
                  </b>
                  <span>· Next up {next.name}</span>
                </>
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
          {problem && (
            <p role="alert" className="error">
              {problem}
            </p>
          )}
          {files.length > 0 && (
            <div className="queued-files">
              {files.map((f, i) => (
                <button
                  className="file-row"
                  type="button"
                  disabled={busy}
                  key={`${f.name}-${f.size}-${f.lastModified}`}
                  aria-label={`Remove ${f.name}`}
                  onClick={() => choose(files.filter((_, j) => i !== j))}
                >
                  <span>{f.name}</span>
                  <small>{sizeLabel(f.size)}</small>
                  <X size={15} />
                </button>
              ))}
              <p>
                {busy
                  ? "Sending…"
                  : files.some((f) =>
                        ["image", "text"].includes(fileKind(f.type)),
                      )
                    ? "Beef can review images and text files."
                    : "Shared with the room. Beef can only see file details."}
              </p>
            </div>
          )}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: The paperclip provides keyboard access to the drop zone. */}
          <div
            className="composer"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!busy) choose([...files, ...e.dataTransfer.files]);
            }}
          >
            <input
              hidden
              type="file"
              multiple
              ref={picker}
              onChange={(e) => {
                choose([...files, ...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              aria-label="Attach files"
              title="Attach up to 5 files · 25 MB total"
              disabled={busy}
              onClick={() => picker.current?.click()}
            >
              <Paperclip />
            </button>
            <textarea
              aria-label="Message"
              onPaste={(e) => {
                if (!busy && e.clipboardData.files.length) {
                  e.preventDefault();
                  choose([...files, ...e.clipboardData.files]);
                }
              }}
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
