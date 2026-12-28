import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import type { Room } from "../lib/types";

async function localLogin(page: Page, name: string, email: string) {
  const headers = { origin: new URL(page.url()).origin };
  const credentials = { email, password: "beef-local-test-only" };
  let response = await page.request.post("/api/auth/sign-up/email", {
    headers,
    data: { name, ...credentials },
  });
  if ([409, 422].includes(response.status())) {
    response = await page.request.post("/api/auth/sign-in/email", {
      headers,
      data: credentials,
    });
  }
  await expect(response).toBeOK();
}

async function capture(page: Page, view: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: `/tmp/beef-${view}.png`,
    animations: "disabled",
    caret: "hide",
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });

async function send(page: Page, text: string) {
  await expect(composer(page)).toBeEditable({ timeout: 15_000 });
  await composer(page).fill(text);
  await button(page, "Send").click();
}

test("a private invite connects two people with a reply per round and instant passes", async ({
  page: host,
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const email = process.env.BEEF_OWNER_EMAIL;
  if (
    !baseURL ||
    !email ||
    !["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname)
  ) {
    throw new Error(
      "Set a local Playwright baseURL and BEEF_OWNER_EMAIL for this test.",
    );
  }
  const { origin } = new URL(baseURL);
  const mobile = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const guest = await mobile.newPage();
    await host.setViewportSize({ width: 1440, height: 900 });
    await host
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"], { origin });
    for (const page of [host, guest]) {
      await page.goto("/");
      await expect(button(page, "Sign in with Apple")).toBeEnabled();
      await capture(page, page === host ? "home" : "phone");
    }
    await localLogin(host, "Jay", email);
    await localLogin(guest, "Mia", `mia-${randomUUID()}@example.com`);
    await host.bringToFront();
    await host.reload();
    await button(host, "New room").click();
    await host.getByLabel("Topic").fill("Should we split rent equally?");
    await host.getByLabel("Your name").fill("Jay");
    const created = host.waitForResponse(
      (response) =>
        response.url() === `${origin}/api/rooms` &&
        response.request().postDataJSON()?.op === "create",
    );
    await button(host, "Create room").click();
    const initial: Room = await (await created).json();
    expect(initial.invite).toBeTruthy();
    await button(host, "Reset invite link").click();
    const rotated = host.waitForResponse(
      (response) =>
        response.url() === `${origin}/api/rooms` &&
        response.request().postDataJSON()?.action?.type === "rotate",
    );
    await button(host, "Reset link").click();
    const { id, invite }: Room = await (await rotated).json();
    expect(invite).toBeTruthy();
    expect(invite).not.toBe(initial.invite);
    await button(host, "Copy invite").click();
    const readClipboard = () =>
      host.evaluate(() => navigator.clipboard.readText());
    await expect.poll(readClipboard).toContain(invite);
    const link = await readClipboard();
    expect(new URL(link).origin).toBe(origin);
    await guest.goto(link);
    await expect(guest.getByLabel("Your name")).toHaveValue("Mia");
    await button(guest, "Join room").click();
    const start = button(host, "Start chat");
    await expect(start).toBeEnabled({ timeout: 15_000 });
    await capture(host, "lobby");
    await button(host, "Remove Mia").click();
    await button(host, "Cancel").click();
    await start.click();

    const first =
      "I found the apartment, so I took the bigger room. We both use the rest of the place. I think we should split rent **50/50**.";
    const second =
      "Your room is twice the size of mine and has its own bathroom. Why should we pay the same?";
    await expect(guest.getByText("Waiting for Jay")).toBeVisible({
      timeout: 15_000,
    });
    await composer(guest).fill(second);
    await expect(button(guest, "Send")).toBeDisabled();
    await button(guest, "Room details").click();
    await expect(button(guest, "Room details")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(composer(guest)).toBeHidden();
    await button(guest, "Room details").click();
    await expect(composer(guest)).toHaveValue(second);
    await expect(guest.locator("input[type=file]")).toBeHidden();
    expect(
      await composer(guest).evaluate((el) => el.clientWidth),
    ).toBeGreaterThan(150);
    const receipt = await browser.newPage({
      viewport: { width: 300, height: 96 },
    });
    await receipt.setContent(
      '<body style="background:#ebe8dc;color:#24232a;font:16px monospace;margin:18px"><b>JUNE RENT</b><hr>Amount paid &nbsp;&nbsp; $1,500.00</body>',
    );
    const photo = await receipt.screenshot();
    await receipt.close();
    await host.locator("input[type=file]").setInputFiles([
      { name: "receipt.png", mimeType: "image/png", buffer: photo },
      {
        name: "rent.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("Rent is 1500"),
      },
    ]);
    await capture(host, "queued");
    await send(host, first);
    await expect(guest.getByRole("link", { name: /rent.txt/ })).toHaveAttribute(
      "href",
      /^blob:/,
      { timeout: 15000 },
    );
    await expect(guest.locator("article img")).toHaveJSProperty(
      "complete",
      true,
    );
    await expect(
      guest.locator("article strong").filter({ hasText: "50/50" }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(guest.getByText("· Next up Jay")).toBeVisible();
    await expect(composer(guest)).toHaveValue(second);
    await expect(button(guest, "Send")).toBeEnabled();
    await capture(guest, "attachments");
    await button(guest, "Send").click();
    const reply =
      "Mia’s got a point. Jay, would you take the smaller room at the same price?";
    for (const page of [host, guest]) {
      await expect(page.getByText(second)).toBeVisible({ timeout: 15_000 });
      await expect(page.locator(".beef-post .chat-message")).toContainText(
        reply,
        { timeout: 60_000 },
      );
      await expect(page.locator(".beef-post .chat-message em")).toHaveText(
        "same price",
      );
      await expect(page.getByText(/^Round \d+$/)).toHaveCount(0);
    }
    await expect(composer(host)).toBeEditable();
    await capture(host, "chat");
    await capture(guest, "mobile");

    await composer(host).fill("Saving this for later.");
    await button(host, "Skip turn").click();
    await expect(button(guest, "Skip turn")).toBeVisible({ timeout: 15_000 });
    await expect(composer(guest)).toHaveValue("");
    await expect(button(host, "Pass turn")).toBeHidden();
    await expect(button(host, "Send")).toBeDisabled();
    await button(guest, "Skip turn").click();
    await expect(button(host, "Send")).toBeEnabled({ timeout: 15_000 });
    await expect(composer(host)).toHaveValue("Saving this for later.");
    await host.reload();
    await expect(composer(host)).toBeEditable();
    await expect(
      host.locator(".beef-post .chat-message").filter({ hasText: reply }),
    ).toHaveCount(1);
    const result = await host.request.post("/api/rooms", {
      headers: { origin },
      data: { op: "read", id },
    });
    await expect(result).toBeOK();
    const room: Room = await result.json();
    expect(room.state).toBe("active");
    expect(room.round).toBe(3);
    expect(room.currentId).toBe(room.members[0].id);
    expect(room.history).toMatchObject([
      { kind: "turn", round: 1, text: first },
      { kind: "turn", round: 1, text: second },
      { kind: "verdict", round: 1 },
      { kind: "turn", round: 2, text: null },
      { kind: "turn", round: 2, text: null },
    ]);
  } finally {
    await mobile.close();
  }
});

test("test owners follow the speaker automatically while participant links stay fixed", async ({
  page,
  browser,
  baseURL,
}) => {
  const origin = new URL(baseURL ?? "").origin;
  if (new URL(origin).hostname !== "localhost") throw Error("Local only");
  await page.goto("/");
  await localLogin(
    page,
    "Jay",
    process.env.BEEF_OWNER_EMAIL ?? "jay@example.com",
  );
  await page.reload();
  await button(page, "New room").click();
  await page.getByLabel("Topic").fill("Should we split rent equally?");
  await page.getByLabel("Test room").check();
  await page.getByLabel("Participant 2").fill("Mia");
  await capture(page, "test-create");
  await button(page, "Create room").click();
  const select = page.getByLabel("Switch participant");
  await expect(select).toBeVisible();
  await page
    .context()
    .grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await button(page, "Copy link").click();
  const first = await page.evaluate(() => navigator.clipboard.readText());
  const [, id, seat] = first.split("#play/").join("/").split("/").slice(-3);
  const guest = await browser.newPage();
  const post = (data: object) =>
    guest.request.post(`${origin}/api/rooms`, { headers: { origin }, data });
  const view = await (await post({ op: "read", id, seat })).json();
  expect(view.links).toBeUndefined();
  expect((await post({ op: "read", id })).status()).toBe(401);
  expect(
    (
      await post({
        op: "act",
        id,
        seat,
        version: view.version,
        action: { type: "close" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await post({
        op: "act",
        id,
        seat,
        version: view.version,
        action: { type: "pass" },
      })
    ).status(),
  ).toBe(403);
  const selected = select.locator("option:checked");
  await composer(page).fill("Jay’s draft");
  await select.selectOption({ label: "Mia" });
  await expect(composer(page)).toHaveValue("");
  await composer(page).fill("Mia’s draft");
  await expect(button(page, "Send")).toBeDisabled();
  await select.selectOption({ label: "Jay" });
  await expect(composer(page)).toHaveValue("Jay’s draft");
  await send(page, "Rent is unfair.");
  await expect(selected).toHaveText("Mia", { timeout: 15000 });
  await expect(composer(page)).toHaveValue("Mia’s draft");
  await page.reload();
  await expect(selected).toHaveText("Mia");
  await expect(composer(page)).toBeEditable();
  await button(page, "Copy link").click();
  await expect(button(page, "Copied")).toBeVisible();
  const second = await page.evaluate(() => navigator.clipboard.readText());
  expect(second).not.toBe(first);
  await guest.goto(second);
  await expect(guest.getByText("Playing as Mia")).toBeVisible();
  await send(guest, "My room is half the size.");
  await expect(page.getByText(/Mia’s got a point/)).toBeVisible({
    timeout: 15000,
  });
  await expect(selected).toHaveText("Jay");
  await expect(guest.getByText(/Mia’s got a point/)).toBeVisible({
    timeout: 15000,
  });
  await expect(guest.getByText("Playing as Mia")).toBeVisible();
  await expect(button(guest, "Skip turn")).toHaveCount(0);
  await expect(composer(page)).toBeEditable();
  await capture(page, "test-room");
  await button(page, "Skip turn").click();
  await expect(selected).toHaveText("Mia");
  await expect(page.getByText("Replying as Mia")).toBeVisible();
  await guest.close();
});
