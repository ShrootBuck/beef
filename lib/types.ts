export const HOST_PASS_DELAY_MS = 60_000;

export type Person = { id: string; name: string };
export type Verdict = { message: string };
export type Entry = { round: number; at: number } & (
  | { kind: "turn"; userId: string; text: string | null; hostPassed?: true }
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
