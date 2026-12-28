import { mediate } from "./mediator";
import { warmOpenCode } from "./opencode";
import { claim, finish } from "./rooms";

const worker = globalThis as typeof globalThis & { beefPoll?: NodeJS.Timeout };

export function startWorker() {
  if (worker.beefPoll) return;
  if (process.env.OPENCODE_HOME) {
    void warmOpenCode().then(
      () => console.info("OpenCode ready"),
      () =>
        console.warn("OpenCode could not start. Retrying in the background."),
    );
  }
  let running = 0;
  async function poll() {
    if (running >= 3) return;
    const room = claim();
    if (!room) return;
    running++;
    try {
      const result = await mediate(room).catch(() => {
        console.warn(
          "Mediation failed. Check OpenCode provider login and model.",
        );
        return null;
      });
      finish(room.id, room.version, result);
    } finally {
      running--;
    }
  }
  worker.beefPoll = setInterval(() => {
    void poll().catch(() => console.error("Mediation queue unavailable"));
  }, 800);
  worker.beefPoll.unref();
}
