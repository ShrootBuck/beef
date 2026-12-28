export const HOST_PASS_DELAY_MS = 60_000;

export const maxBytes = 25 * 1024 * 1024;
export type Attachment = {
  id: string;
  name: string;
  mime: string;
  size: number;
};
export function uploadError(files: { size: number }[]) {
  if (files.length > 5 || files.reduce((sum, f) => sum + f.size, 0) > maxBytes)
    return "Choose up to 5 files totaling 25 MB or less.";
  if (files.some((f) => !f.size)) return "Empty files can’t be attached.";
}
export type Person = { id: string; name: string };
export type Verdict = { message: string };
export type Entry = { round: number; at: number } & (
  | {
      kind: "turn";
      userId: string;
      text: string | null;
      hostPassed?: true;
      attachments?: Attachment[];
    }
  | { kind: "verdict"; verdict: Verdict }
);
export type RoomSummary = {
  id: string;
  title: string;
  members: Person[];
  round: number;
  currentId: string | null;
  state: "lobby" | "active" | "pending" | "failed" | "closed";
  test?: boolean;
  updated: number;
};
export type Room = RoomSummary & {
  serverTime?: number;
  links?: Record<string, string>;
  seat?: string;
  history: Entry[];
  invite?: string;
  version: number;
};
export type Action =
  | {
      type:
        | "start"
        | "rotate"
        | "close"
        | "reopen"
        | "retry"
        | "skip"
        | "pass"
        | "leave";
    }
  | { type: "kick"; userId: string }
  | { type: "send"; text: string };
export type Preview = {
  id: string;
  title: string;
  host: string;
  joined: boolean;
};
export type Profile = {
  user: Person | null;
  owner: boolean;
  canCreate: boolean;
  configured: boolean;
  dev: boolean;
  rooms: RoomSummary[];
};

export function fileKind(mime: string) {
  if (/^image\/(png|jpeg|webp|gif|avif|heic)$/.test(mime)) return "image";
  if (/^audio\/(mpeg|mp4|aac|ogg|wav|webm|flac|x-wav)$/.test(mime))
    return "audio";
  if (/^video\/(mp4|webm|ogg|quicktime)$/.test(mime)) return "video";
  if (mime.startsWith("text/") || mime === "application/json") return "text";
  return "file";
}
