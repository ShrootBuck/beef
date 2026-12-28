import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type BetterAuthOptions, betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { importPKCS8, SignJWT } from "jose";

export function authOrigin() {
  return new URL(
    process.env.BETTER_AUTH_URL ||
      (process.env.NODE_ENV === "production"
        ? "https://beef.zaydkrunz.com"
        : `http://localhost:${process.env.PORT || 3000}`),
  ).origin;
}

export function devAuthEnabled() {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.BEEF_DEV_AUTH === "1" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(authOrigin()).hostname)
  );
}

function appleConfig() {
  const {
    APPLE_CLIENT_ID: clientId,
    APPLE_TEAM_ID: teamId,
    APPLE_KEY_ID: keyId,
    APPLE_PRIVATE_KEY: privateKey,
  } = process.env;
  if (!clientId || !teamId || !keyId || !privateKey) return;
  return { clientId, teamId, keyId, privateKey };
}

export function authConfigured() {
  return !!appleConfig() || devAuthEnabled();
}

async function providers() {
  const apple = appleConfig();
  if (!apple) return {};
  const key = await importPKCS8(
    apple.privateKey.replaceAll("\\n", "\n"),
    "ES256",
  );
  const clientSecret = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: apple.keyId })
    .setIssuer(apple.teamId)
    .setIssuedAt()
    .setExpirationTime("48h")
    .setAudience("https://appleid.apple.com")
    .setSubject(apple.clientId)
    .sign(key);
  return { apple: { clientId: apple.clientId, clientSecret } };
}

function authSecret(dir: string) {
  if (process.env.BETTER_AUTH_SECRET) return process.env.BETTER_AUTH_SECRET;
  const file = join(dir, "auth.secret");
  try {
    writeFileSync(file, randomBytes(48).toString("base64url"), {
      mode: 0o600,
      flag: "wx",
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const secret = readFileSync(file, "utf8").trim();
  if (secret.length < 32) throw new Error("Invalid stored auth secret");
  return secret;
}

let db: DatabaseSync | undefined;

async function initialize() {
  const dir = process.env.BEEF_DATA_DIR || "./data";
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  db ??= new DatabaseSync(join(dir, "auth.sqlite"));
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
  const options = {
    appName: "Beef",
    baseURL: authOrigin(),
    secret: authSecret(dir),
    database: db,
    trustedOrigins: ["https://appleid.apple.com"],
    socialProviders: await providers(),
    emailAndPassword: { enabled: devAuthEnabled() },
    account: { encryptOAuthTokens: true, accountLinking: { enabled: false } },
    advanced: {
      cookiePrefix: "beef",
      useSecureCookies: authOrigin().startsWith("https:"),
    },
    rateLimit: { enabled: true },
    telemetry: { enabled: false },
  } satisfies BetterAuthOptions;
  const migration = await getMigrations(options);
  await migration.runMigrations();
  return betterAuth(options);
}

let instance: ReturnType<typeof initialize> | undefined;
let refreshAt = 0;

// Better Auth reads the signed Apple client secret once on startup. Refresh
// the instance a day before expiry so long-lived deployments stay signed in.
export function getAuth() {
  if (!instance || Date.now() >= refreshAt) {
    refreshAt = Date.now() + 86_400_000;
    instance = initialize().catch((error) => {
      instance = undefined;
      throw error;
    });
  }
  return instance;
}

export async function currentUser(headers: Headers) {
  if (!headers.has("cookie") || !authConfigured()) return null;
  const auth = await getAuth();
  const session = await auth.api.getSession({ headers });
  if (!session || (!devAuthEnabled() && !session.user.emailVerified))
    return null;
  const { id, name, email } = session.user;
  return { id, name: name.trim() || "Participant", email };
}
