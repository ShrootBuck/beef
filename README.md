# Beef

Private, turn-based group chat with an opinionated AI moderator. The host opens each round. Everyone gets one turn in join order. Beef can search the web and replies once after the last turn unless everyone passed. Its questions never change the order.

## Taking turns

- Choose a distinct name in each room. Beef is reserved for the moderator.
- Anyone can draft a reply. Only the current speaker can send or skip immediately. Drafts stay in memory while the room is open, separately for each test role. Leaving the room or reloading clears them.
- After one minute, the host can confirm **Pass turn** to move past another speaker. The clock starts when the person gets the turn and restarts if the room reopens. Nothing happens automatically.
- Both kinds of pass count as a turn. The transcript and Beef distinguish a host pass from a voluntary skip.
- In test rooms the owner follows the current speaker while participant links stay fixed. **Skip turn** acts as the selected speaker. **Pass as host** is in the participants panel.

## Attachments

Use the paperclip, paste, or drop files into the composer. Each message can contain up to five nonempty files totaling 25 MiB, with or without text. Drafts stay local until send. Original files persist with room history in SQLite. Downloads require room membership or a valid test participant link. Allow at least 26 MiB per request through the proxy and monitor volume usage. Closing a room retains its files.

The model receives file names, types and sizes. For each reply, the worker also sends recent supported images as resized JPEGs and text or JSON excerpts through OpenCode. Use a vision-capable model. The worker considers newest messages first, with limits of five images, 24,000 text characters, ten sources and 50 MiB of input per reply. Audio, video, PDFs and other binary files are shared with participants without forwarding their contents to the model.

## Hosting

Run the Dockerfile as a single Next.js application on port 3000 behind HTTPS. Mount a persistent volume on `/data`, writable by the Node user (UID 1000). It holds the rooms and Better Auth SQLite databases, generated authentication secret, and a dedicated OpenCode profile. Treat the volume and backups as sensitive. Don't share it with other apps.

Set the following as **runtime only** variables:

- `BETTER_AUTH_URL` — public HTTPS origin, without a trailing slash.
- `BEEF_OWNER_EMAIL` — verified Apple email allowed to host. Select Share My Email when signing in. To allow all signed-in users to host, change `OWNER_ONLY` in [lib/access.ts](lib/access.ts).
- `APPLE_TEAM_ID`, `APPLE_CLIENT_ID` (web Services ID), `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` (PKCS#8 PEM, literal or escaped newlines). Register `/api/auth/callback/apple` on the public origin as the return URL. Beef refreshes the signed client secret automatically.
- Optional `BETTER_AUTH_SECRET` — by default generated once on disk. Changing it invalidates sessions.
- Optional `OPENCODE_MODEL` — defaults to `openai/gpt-6.3-astra#high`. Use a model that supports tools.
- Search keys: `EXA_API_KEY`, `FIRECRAWL_API_KEY`, `PARALLEL_API_KEY`, `TAVILY_API_KEY`, and `TINYFISH_API_KEY`. Set these on the app at runtime. The OpenCode child process receives only these five provider keys. OpenCode picks a random search provider for each session. On HTTP 429 it temporarily skips that provider and tries another for the same query.

After deploying, open a terminal inside the container as the Node user and connect the provider. Choose ChatGPT headless for a remote host.

```sh
cd /tmp
HOME=/data/opencode /app/node_modules/.bin/opencode auth login --standalone openai
```

Restart the application after login. The Next.js instrumentation hook starts the authenticated loopback server and queue worker. Check server logs for “OpenCode ready”. That verifies process startup only. Test a two-person conversation to verify inference. The worker leases a turn for 150 seconds, and a failed generation can be retried in the room.

## Local checks

Use Node 22.22+ or 24 and Bun 1.5. Run `bun install --frozen-lockfile` and `bun run check` for lint, type checking, and tests. Run `bun run build` for a production build.

For a two-browser test with a fake model, run these in three separate terminals on macOS. Use a scratch database directory.

```sh
node tests/mock-provider.mjs

BEEF_DEV_AUTH=1 BEEF_OWNER_EMAIL=jay@example.com BEEF_DATA_DIR=/private/tmp/beef-test-data BETTER_AUTH_URL=http://localhost:3271 OPENCODE_HOME=/private/tmp/beef-e2e-home OPENCODE_MODEL=localtest/mock bun run dev --hostname 127.0.0.1 --port 3271

bunx playwright install chromium
BEEF_OWNER_EMAIL=jay@example.com bunx playwright test
```

Development email login is only available with explicit opt-in on loopback in nonproduction. Production uses Apple only. Invite tokens are carried in URL fragments, exchanged in authenticated POST requests, and never included in third-party referrers. Rooms stop accepting new participants when the host starts. Closing a room retains history.

## Mediation

[lib/mediator.ts](lib/mediator.ts) defines the voice, builds recent context and validates a single message. Each generation uses a fresh OpenCode session. Only web search and the structured response tool are allowed. The server sends the transcript to the configured model provider. Search queries can reach external providers. This is not end-to-end encrypted.
