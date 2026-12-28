import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";

// Local OpenAI-compatible provider for exercising the real CLI without a login.
export async function configureProvider(home, port) {
  const config = join(home, ".config", "opencode");
  await mkdir(config, { recursive: true, mode: 0o700 });
  await writeFile(
    join(config, "opencode.json"),
    JSON.stringify({
      providers: {
        localtest: {
          name: "Local test",
          package: "@opencode/ai/providers/openai-compatible",
          settings: {
            baseURL: `http://127.0.0.1:${port}/v1`,
            apiKey: "local-test-only",
          },
          models: {
            mock: {
              name: "Mock",
              capabilities: { tools: true, input: ["text"], output: ["text"] },
              limit: { context: 100000, output: 10000 },
            },
          },
        },
      },
    }),
  );
  return "localtest/mock";
}

export function respond(res, submission, content = "Done.") {
  const id = randomUUID();
  const delta = submission
    ? {
        role: "assistant",
        tool_calls: [
          {
            index: 0,
            id: `call_${id}`,
            type: "function",
            function: {
              name: "beef_submit",
              arguments: JSON.stringify(submission),
            },
          },
        ],
      }
    : { role: "assistant", content };
  const event = (delta, finish_reason) =>
    `data: ${JSON.stringify({
      id: `chatcmpl_${id}`,
      object: "chat.completion.chunk",
      created: 1,
      model: "mock",
      choices: [{ index: 0, delta, finish_reason }],
    })}\n\n`;
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.end(
    event(delta, null) +
      event({}, submission ? "tool_calls" : "stop") +
      "data: [DONE]\n\n",
  );
}

if (import.meta.main) {
  const home = "/private/tmp/beef-e2e-home";
  const port = 4228;
  const model = await configureProvider(home, port);
  const message =
    "Mia’s got a point. Jay, would you take the smaller room at the same price? If you’d rather keep the bigger one, figure out what you’d pay to keep it and knock that amount off Mia’s share.";
  createServer(async (req, res) => {
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { messages } = JSON.parse(raw);
      const done = messages.some(({ role }) => role === "tool");
      if (done) return respond(res, null);
      const { transcript } = JSON.parse(
        messages.find((m) => m.role === "user").content,
      );
      const latest = transcript.at(-1);
      if (latest.message === "Rent is unfair.")
        return respond(res, {
          message: "Jay, what split do you want?",
          nextSpeaker: "p1",
        });
      respond(
        res,
        latest.speaker === "p1"
          ? { message: "Mia, how do the two rooms compare?", nextSpeaker: "p2" }
          : { message, nextSpeaker: "p1" },
      );
    } catch {
      res.writeHead(400).end();
    }
  }).listen(port, "127.0.0.1", () => {
    console.log(`OPENCODE_HOME=${home} OPENCODE_MODEL=${model}`);
  });
}
