import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer, type RequestListener } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { z } from "zod";
import {
  closeOpenCode,
  generateOpenCode,
  searchEnvironment,
  warmOpenCode,
} from "../lib/opencode.ts";
import { configureProvider, respond } from "./mock-provider.mjs";

type RequestData = {
  messages: { role: string; content: string }[];
  tools?: { function: { name: string } }[];
};

async function localProvider(t: TestContext, handler: RequestListener) {
  const home = await mkdtemp(join(tmpdir(), "beef-test-"));
  const api = createServer(handler);
  const { OPENCODE_HOME, OPENCODE_MODEL } = process.env;
  t.after(async () => {
    await closeOpenCode();
    api.close();
    api.closeAllConnections();
    if (OPENCODE_HOME) process.env.OPENCODE_HOME = OPENCODE_HOME;
    else delete process.env.OPENCODE_HOME;
    if (OPENCODE_MODEL) process.env.OPENCODE_MODEL = OPENCODE_MODEL;
    else delete process.env.OPENCODE_MODEL;
    await rm(home, { recursive: true, force: true });
  });

  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  const address = api.address();
  assert(address && typeof address === "object");
  process.env.OPENCODE_MODEL = await configureProvider(home, address.port);
  process.env.OPENCODE_HOME = home;
  await warmOpenCode();
  return home;
}

test("the real CLI isolates rooms and only sees permitted tools", async (t) => {
  const requests: RequestData[] = [];
  const home = await localProvider(t, async (req, res) => {
    let raw = "";
    for await (const data of req) raw += data;
    const request = JSON.parse(raw) as RequestData;
    requests.push(request);
    const prompt = request.messages.find(
      (message) => message.role === "user",
    )?.content;
    // Ignore the first structured request, then send an invalid payload and
    // check that OpenCode gives the model a chance to fix both mistakes.
    const previous = request.messages.filter(
      ({ role }) => role === "tool",
    ).length;
    // The model never ends the turn on its own after successful submission.
    // The adapter must stop this generation and still return the valid reply.
    if (previous >= 2) return;
    const submit =
      prompt === "second" &&
      previous < 2 &&
      request.messages.filter(({ role }) => role === "user").length > 1;
    respond(
      res,
      submit ? { message: previous === 0 ? 123 : "second result" } : null,
      "first result",
    );
  });
  const [first, second] = await Promise.all([
    generateOpenCode({ system: "Room A", prompt: "first" }),
    generateOpenCode({
      system: "Room B",
      signal: AbortSignal.timeout(8000),
      prompt: "second",
      webSearch: true,
      schema: z.toJSONSchema(z.object({ message: z.string() })),
    }),
  ]);
  assert.equal(first.text, "first result");
  assert.deepEqual(JSON.parse(second.text), { message: "second result" });
  assert(requests.length === 4 || requests.length === 5);
  for (const { messages, tools } of requests) {
    const roomA = messages.some((message) => message.content === "first");
    assert(JSON.stringify(messages).includes(roomA ? "Room A" : "Room B"));
    assert(!JSON.stringify(messages).includes(roomA ? "Room B" : "Room A"));
    assert.deepEqual(
      (tools ?? []).map((tool) => tool.function.name).sort(),
      roomA ? [] : ["beef_submit", "websearch"],
    );
  }
  assert(!(await readdir(home)).some((path) => path.startsWith("room-")));
});

test("a lost wait response recovers only validated, uncancelled submissions", async (t) => {
  const send = globalThis.fetch;
  let lost = 0;
  let cancel: AbortController | undefined;
  t.mock.method(
    globalThis,
    "fetch",
    async (...args: Parameters<typeof fetch>) => {
      const response = await send(...args);
      if (response.url.endsWith("/wait")) {
        lost++;
        cancel?.abort();
        throw new Error("lost response");
      }
      return response;
    },
  );
  let submission: { message: string } | null = { message: "accepted" };
  const home = await localProvider(t, (req, res) => {
    req.resume();
    respond(res, submission, "unvalidated reply");
  });
  const input = {
    system: "Room",
    prompt: "question",
    schema: z.toJSONSchema(z.object({ message: z.string() })),
    signal: AbortSignal.timeout(8000),
  };
  const result = await generateOpenCode(input);
  assert.deepEqual(JSON.parse(result.text), submission);

  submission = null;
  await assert.rejects(generateOpenCode(input), {
    message: "OpenCode generation failed. Check the model and provider login.",
  });

  submission = { message: "cancelled" };
  cancel = new AbortController();
  const signal = AbortSignal.any([cancel.signal, input.signal]);
  await assert.rejects(generateOpenCode({ ...input, signal }), {
    name: "AbortError",
  });
  assert.equal(lost, 3);
  assert(!(await readdir(home)).some((path) => path.startsWith("room-")));
});

test("only the five search keys pass through the provider allowlist", () => {
  const keys = {
    EXA_API_KEY: "exa",
    FIRECRAWL_API_KEY: "firecrawl",
    PARALLEL_API_KEY: "parallel",
    TAVILY_API_KEY: "tavily",
    TINYFISH_API_KEY: "tinyfish",
  };
  assert.deepEqual(
    searchEnvironment({
      ...keys,
      NODE_ENV: "test",
      BETTER_AUTH_SECRET: "private",
      APPLE_PRIVATE_KEY: "private",
      OPENAI_API_KEY: "use the logged-in account instead",
      PERPLEXITY_API_KEY: "not selected",
    }),
    keys,
  );
});

test("OpenCode forwards inline image data to a multimodal provider", async (t) => {
  let payload = "";
  await localProvider(t, async (req, res) => {
    for await (const chunk of req) payload += chunk;
    respond(res, null, "ok");
  });
  const uri =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFElEQVQYlWP4z8CABzGMSjNgCQMAt8pjnanKDKUAAAAASUVORK5CYII=";
  await generateOpenCode({
    system: "Review",
    prompt: "photo",
    files: [{ name: "pic.png", uri }],
    signal: AbortSignal.timeout(8000),
  });
  assert.ok(payload.includes(uri), payload.slice(-700));
});
