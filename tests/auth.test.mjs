import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { exportPKCS8, generateKeyPair } from "jose";

async function fixture(t, mode) {
  const folder = mkdtempSync(join(tmpdir(), "beef-auth-"));
  const env = process.env;
  process.env = {
    ...env,
    NODE_ENV: mode,
    BETTER_AUTH_URL:
      mode === "production" ? "https://beef.example" : "http://localhost:3000",
    BETTER_AUTH_SECRET: "",
    BEEF_DEV_AUTH: "1",
    BEEF_DATA_DIR: folder,
    APPLE_CLIENT_ID: "",
    APPLE_TEAM_ID: "",
    APPLE_KEY_ID: "",
    APPLE_PRIVATE_KEY: "",
  };
  t.after(() => {
    process.env = env;
    rmSync(folder, { recursive: true, force: true });
  });
  const auth = await import(`../lib/auth.ts?${mode}`);
  const origin = auth.authOrigin();
  const post = async (path, body, headers = {}) =>
    (await auth.getAuth()).handler(
      new Request(`${origin}/api/auth/${path}`, {
        method: "POST",
        headers: {
          origin,
          "x-forwarded-for": "127.0.0.1",
          "content-type": "application/json",
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    );
  return { auth, origin, post };
}

const sample = {
  name: "Tester",
  email: "tester@example.com",
  password: "local-test-only",
};
function cookies(response) {
  return response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
}

test("local sign-in creates a revocable session and rejects cross-origin requests", async (t) => {
  const { auth, post } = await fixture(t, "development");
  assert.equal(auth.devAuthEnabled(), true);
  const response = await post("sign-up/email", sample);
  assert.equal(response.status, 200);
  const cookie = cookies(response);
  const headers = new Headers({ cookie });
  assert.equal((await auth.currentUser(headers))?.name, sample.name);
  const crossOrigin = await post(
    "sign-out",
    {},
    { cookie, origin: "https://example.net" },
  );
  assert.equal(crossOrigin.status, 403);
  assert.equal((await post("sign-out", {}, { cookie })).status, 200);
  assert.equal(await auth.currentUser(headers), null);
  process.env.BETTER_AUTH_URL = "https://beef.example";
  assert.equal(auth.devAuthEnabled(), false);
});

test("production rejects dev login and initiates Apple web OAuth without sending credentials", async (t) => {
  const { auth, origin, post } = await fixture(t, "production");
  assert.equal(auth.devAuthEnabled(), false);
  assert.equal(auth.authConfigured(), false);
  const { privateKey } = await generateKeyPair("ES256", { extractable: true });
  Object.assign(process.env, {
    APPLE_PRIVATE_KEY: (await exportPKCS8(privateKey)).replaceAll("\n", "\\n"),
    APPLE_KEY_ID: "test",
    APPLE_TEAM_ID: "test",
    APPLE_CLIENT_ID: "com.example.beef",
  });
  assert.equal(auth.authConfigured(), true);
  assert.equal((await post("sign-up/email", sample)).ok, false);
  const response = await post("sign-in/social", {
    provider: "apple",
    callbackURL: `${origin}/?invite=sample`,
  });
  assert.equal(response.status, 200);
  const url = new URL((await response.json()).url);
  assert.equal(url.origin, "https://appleid.apple.com");
  assert.equal(url.searchParams.get("client_id"), "com.example.beef");
  assert.equal(
    url.searchParams.get("redirect_uri"),
    `${origin}/api/auth/callback/apple`,
  );
  assert.equal(url.searchParams.get("response_mode"), "form_post");
  assert.match(response.headers.get("set-cookie"), /Secure/);
  const app = await auth.getAuth();
  const callback = await app.handler(
    new Request(url.searchParams.get("redirect_uri"), {
      method: "POST",
      headers: { origin: url.origin, "x-forwarded-for": "127.0.0.1" },
      body: new URLSearchParams({
        state: url.searchParams.get("state"),
        error: "user_cancelled_authorize",
      }),
    }),
  );
  assert.equal(callback.status, 302);
  const result = await app.handler(
    new Request(callback.headers.get("location"), {
      headers: { cookie: cookies(response), "x-forwarded-for": "127.0.0.1" },
    }),
  );
  assert.equal(
    new URL(result.headers.get("location")).searchParams.get("error"),
    "user_cancelled_authorize",
  );
});
