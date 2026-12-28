import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import {
  type ConfigEntry,
  OpenCode,
  type OpenCodeClient,
  type PermissionRuleset,
  type SessionTransferData,
} from "@opencode/client";

type Generation = {
  /** Trusted application instructions only. Pass all room data via prompt. */
  system: string;
  prompt: string;
  files?: { name: string; uri: string }[];
  signal?: AbortSignal;
  webSearch?: boolean;
  schema?: Record<string, unknown>;
};

type Config = Extract<ConfigEntry, { type: "document" }>["info"];

const baseConfig: Config = {
  share: "disabled",
  update: "disable",
  snapshots: false,
  formatter: false,
  lsp: false,
  automations: false,
  warming: false,
  permissions: [{ action: "*", resource: "*", effect: "deny" }],
  // OpenCode pins a random choice per session. On 429 it cools that
  // provider down and retries the query with another available provider.
  websearch: { provider: "random" },
  default_agent: "beef",
};

function requestConfig({ system, webSearch, schema }: Generation) {
  const permissions: PermissionRuleset = [
    { action: "*", resource: "*", effect: "deny" },
  ];
  if (webSearch)
    permissions.push({ action: "websearch", resource: "*", effect: "allow" });
  if (schema) {
    permissions.push({ action: "beef_submit", resource: "*", effect: "allow" });
    system +=
      "\nUse beef_submit once to submit your complete answer. Correct validation errors and retry if needed. After acceptance, end the turn. Never submit a plain text answer.";
  }
  return {
    agents: {
      beef: { system, mode: "primary", steps: 6, permissions },
    },
    permissions,
    plugins: schema
      ? [
          {
            package: join(process.cwd(), "lib", "opencode-plugin"),
            options: { schema },
          },
        ]
      : [],
  };
}

function modelRef() {
  const match = /^([^/\s#]+)\/([^\s#]+)(?:#([^\s#]+))?$/.exec(
    process.env.OPENCODE_MODEL?.trim() ?? "openai/gpt-6.3-astra#high",
  );
  if (!match) throw new Error("Set OPENCODE_MODEL to provider/model[#variant]");
  const [, providerID, id, variant] = match;
  return { providerID, id, variant };
}

export function searchEnvironment(env: NodeJS.ProcessEnv) {
  return {
    EXA_API_KEY: env.EXA_API_KEY,
    FIRECRAWL_API_KEY: env.FIRECRAWL_API_KEY,
    PARALLEL_API_KEY: env.PARALLEL_API_KEY,
    TAVILY_API_KEY: env.TAVILY_API_KEY,
    TINYFISH_API_KEY: env.TINYFISH_API_KEY,
  };
}

function startServer(home: string) {
  const password = randomBytes(32).toString("base64url");
  // A private --stdio process exits on EOF, including when its parent dies.
  // Never inherit database credentials, session keys or the operator's profile.
  const child = spawn(
    join(process.cwd(), "node_modules", ".bin", "opencode"),
    [
      "serve",
      "--stdio",
      "--hostname",
      "127.0.0.1",
      "--port",
      "0",
      "--log-level",
      "none",
    ],
    {
      cwd: home,
      env: {
        ...searchEnvironment(process.env),
        NODE_ENV: process.env.NODE_ENV,
        PATH: process.env.PATH,
        HOME: home,
        OPENCODE_CONFIG_CONTENT: JSON.stringify(baseConfig),
        OPENCODE_PASSWORD: password,
        OPENCODE_SERVER_PASSWORD: password,
        OPENCODE_DISABLE_AUTOUPDATE: "1",
        OPENCODE_DISABLE_FILEWATCHER: "1",
        OPENCODE_DISABLE_PROJECT_CONFIG: "0",
        OPENCODE_CONFIG_PROJECT_DISABLE: "0",
      },
      stdio: ["pipe", "pipe", "ignore"],
    },
  );
  const closed = new Promise<void>((resolve) =>
    child.once("close", () => resolve()),
  );
  child.stdin.on("error", () => {}); // The process may exit just before EOF.
  const connected = new Promise<OpenCodeClient>((resolve, reject) => {
    child.on("error", () => reject(new Error("OpenCode CLI failed to start")));
    child.once("close", () => reject(new Error("OpenCode server exited")));
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      try {
        const { url } = JSON.parse(line);
        if (!/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(url)) return;
        const token = Buffer.from(`opencode:${password}`).toString("base64");
        resolve(
          OpenCode.make({
            baseUrl: url,
            headers: { authorization: `Basic ${token}` },
          }),
        );
      } catch {
        // Startup diagnostics may precede the JSON announcement.
      }
    });
  });
  return {
    connected,
    closed,
    async close() {
      child.stdin.end();
      const kill = setTimeout(() => child.kill("SIGKILL"), 3000);
      await closed;
      clearTimeout(kill);
    },
  };
}

// The V2 endpoint comes up before agent and policy plugins finish loading.
async function waitForPlugins(
  client: OpenCodeClient,
  directory: string,
  signal: AbortSignal,
  structured = false,
) {
  const required = [
    "opencode.config.agent",
    "opencode.config.policy",
    "opencode.config.provider",
  ];
  if (structured) required.push("beef.result");
  for (;;) {
    const { data } = await client.plugin.list(
      { location: { directory } },
      { signal },
    );
    const plugins = required.map((id) => data.find((p) => p.id === id));
    if (plugins.some((p) => p?.state.status === "failed"))
      throw new Error("OpenCode plugin failed");
    if (plugins.every((p) => p?.state.status === "active")) return;
    await delay(100, undefined, { signal });
  }
}

async function connect() {
  const home = process.env.OPENCODE_HOME;
  if (!home || !isAbsolute(home))
    throw new Error("Set OPENCODE_HOME to an isolated absolute directory");
  await mkdir(home, { recursive: true, mode: 0o700 });
  const server = startServer(home);
  try {
    const signal = AbortSignal.timeout(20_000);
    const aborted = new Promise<never>((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      }),
    );
    const client = await Promise.race([server.connected, aborted]);
    await waitForPlugins(client, home, signal);
    return { home, client, server };
  } catch {
    await server.close();
    throw new Error("OpenCode startup failed");
  }
}

// Next.js can load instrumentation and route bundles separately. Share one
// authenticated process per Node worker, never a session or room transcript.
const state = globalThis as typeof globalThis & {
  beefOpenCode?: ReturnType<typeof connect>;
  beefOpenCodeWarm?: boolean;
  beefOpenCodeRetry?: ReturnType<typeof setTimeout>;
};

function runtime() {
  if (state.beefOpenCode) return state.beefOpenCode;
  const instance = connect();
  state.beefOpenCode = instance;
  void instance
    .then(({ server }) => server.closed)
    .finally(() => {
      if (state.beefOpenCode !== instance) return;
      delete state.beefOpenCode;
      if (state.beefOpenCodeWarm) {
        clearTimeout(state.beefOpenCodeRetry);
        state.beefOpenCodeRetry = setTimeout(() => {
          void runtime().catch(() => console.warn("OpenCode restart failed"));
        }, 5000);
        state.beefOpenCodeRetry.unref();
      }
    })
    .catch(() => {});
  return instance;
}

export async function warmOpenCode() {
  state.beefOpenCodeWarm = true;
  await runtime();
}

export async function closeOpenCode() {
  state.beefOpenCodeWarm = false;
  clearTimeout(state.beefOpenCodeRetry);
  const instance = state.beefOpenCode;
  delete state.beefOpenCode;
  if (instance) await (await instance).server.close();
}

function submitted({ messages }: SessionTransferData) {
  for (const reply of messages) {
    if (reply.type !== "assistant") continue;
    for (const part of reply.content) {
      if (
        part.type === "tool" &&
        part.name === "beef_submit" &&
        part.state.status === "completed"
      )
        return { text: JSON.stringify(part.state.input) };
    }
  }
  return null;
}

// Don't pay for a second answer after the validated tool has already
// delivered one. If the stream disconnects, session.wait + export still work.
async function stopAfterSubmission(
  client: OpenCodeClient,
  sessionID: string,
  signal: AbortSignal,
) {
  for await (const event of client.event.subscribe({
    signal,
    types: ["session.tool.success"],
  })) {
    if (
      event.type !== "session.tool.success" ||
      event.data.sessionID !== sessionID
    )
      continue;
    const snapshot = await client.experimental.session.export(
      { sessionID },
      { signal },
    );
    if (!submitted(snapshot)) continue;
    await client.session.interrupt({ sessionID }, { signal });
    return;
  }
}

function readResult(snapshot: SessionTransferData, structured: boolean) {
  if (structured) {
    const result = submitted(snapshot);
    if (result) return result;
  }
  if (snapshot.info.outcome !== "succeeded")
    throw new Error("OpenCode generation failed");
  if (structured) return null;
  const replies = snapshot.messages.filter(
    (message) => message.type === "assistant",
  );
  const final = replies.at(-1);
  const text = final?.content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n")
    .trim();
  if (!text || final?.finish === "length")
    throw new Error("OpenCode response incomplete");
  return { text };
}

export async function generateOpenCode(input: Generation) {
  const model = modelRef();
  const config = requestConfig(input);
  const timeout = AbortSignal.timeout(120_000);
  const signal = input.signal
    ? AbortSignal.any([timeout, input.signal])
    : timeout;
  signal.throwIfAborted();
  const { client, home } = await runtime();
  const directory = await mkdtemp(join(home, "room-"));
  const location = { directory };
  let sessionID: string | undefined;
  const events = new AbortController();
  try {
    await writeFile(join(directory, "opencode.json"), JSON.stringify(config));
    await waitForPlugins(
      client,
      directory,
      AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      Boolean(input.schema),
    );
    const session = await client.session.create(
      {
        location,
        title: "Beef",
        agent: "beef",
        model,
        permissions: config.permissions,
      },
      { signal },
    );
    sessionID = session.id;
    if (input.schema) {
      void stopAfterSubmission(
        client,
        sessionID,
        AbortSignal.any([events.signal, signal]),
      ).catch(() => {});
    }
    for (const text of [
      input.prompt,
      "No valid result received. Submit your complete response using beef_submit now.",
    ]) {
      await client.session.prompt(
        {
          sessionID,
          text,
          files: text === input.prompt ? input.files : undefined,
        },
        { signal },
      );
      await client.experimental.session.wait({ sessionID }, { signal });
      const snapshot = await client.experimental.session.export(
        { sessionID },
        { signal },
      );
      const result = readResult(snapshot, Boolean(input.schema));
      if (result) return result;
    }
    throw new Error("Missing structured output");
  } catch {
    if (sessionID) {
      await client.session
        .interrupt({ sessionID }, { signal: AbortSignal.timeout(2000) })
        .catch(() => {});
      // A disconnected wait or a timeout can race a successful submission.
      // Recover only validated tool input, never a partial text response.
      if (input.schema && !input.signal?.aborted) {
        const result = await client.experimental.session
          .export({ sessionID }, { signal: AbortSignal.timeout(2000) })
          .then(submitted)
          .catch(() => null);
        if (result && !input.signal?.aborted) return result;
      }
    }
    signal.throwIfAborted();
    // Raw provider and CLI errors can quote private messages or HTTP headers.
    throw new Error(
      "OpenCode generation failed. Check the model and provider login.",
    );
  } finally {
    events.abort();
    if (sessionID) {
      await client.session
        .remove({ sessionID }, { signal: AbortSignal.timeout(3000) })
        .catch(() => console.warn("OpenCode session cleanup failed"));
    }
    await client.debug.location
      .evict({ location }, { signal: AbortSignal.timeout(3000) })
      .catch(() => {});
    await rm(directory, { force: true, recursive: true });
  }
}
