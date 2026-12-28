export class RequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
export async function api<T>(
  data: object,
  signal?: AbortSignal,
  files?: File[],
): Promise<T> {
  const form = files?.length ? new FormData() : null;
  if (form) {
    form.set("command", JSON.stringify(data));
    for (const file of files ?? []) form.append("file", file);
  }
  const timeout = AbortSignal.timeout(form ? 120000 : 12000);
  const res = await fetch("/api/rooms", {
    method: "POST",
    headers: form ? undefined : { "Content-Type": "application/json" },
    body: form ?? JSON.stringify(data),
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
  if (res.status === 401) window.location.reload();
  const body = await res.json();
  if (!res.ok) throw new RequestError(body.error, res.status);
  return body;
}
export function feedback(e: unknown) {
  return e instanceof RequestError ? e.message : "Connection lost. Try again.";
}

export function invalidLink(e: unknown) {
  return e instanceof RequestError && [400, 403, 404, 409].includes(e.status);
}

// One read at a time. Catch up immediately on returning to a tab or reconnecting.
export function poll(
  read: (signal: AbortSignal) => Promise<boolean>,
  interval: number,
) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function run() {
    clearTimeout(timer);
    timer = undefined;
    if ((await read(signal)) && !signal.aborted)
      timer = setTimeout(run, document.hidden ? 15000 : interval);
  }
  function resume() {
    if (timer && !document.hidden) void run();
  }
  document.addEventListener("visibilitychange", resume, { signal });
  window.addEventListener("online", resume, { signal });
  void run();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
