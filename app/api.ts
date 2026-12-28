export class RequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
export async function api<T>(data: object): Promise<T> {
  const res = await fetch("/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(12000),
  });
  if (res.status === 401) window.location.reload();
  const body = await res.json();
  if (!res.ok) throw new RequestError(body.error, res.status);
  return body;
}
export function feedback(e: unknown) {
  return e instanceof RequestError ? e.message : "Connection lost. Try again.";
}
