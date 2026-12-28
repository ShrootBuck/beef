import { expect, test } from "@playwright/test";
import type { Preview, Profile } from "../lib/types";

const profile: Profile = {
  user: { id: "guest", name: "Mia" },
  owner: false,
  canCreate: false,
  configured: true,
  dev: false,
  rooms: [],
};

test("a failed profile load can be retried without reloading the page", async ({
  page,
}) => {
  let available = false;
  await page.route("/api/rooms", (route) =>
    available
      ? route.fulfill({ json: profile })
      : route.fulfill({ status: 503, json: { error: "Service unavailable." } }),
  );
  await page.goto("/");
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  available = true;
  await retry.click();
  await expect(page.getByRole("heading", { name: "Your rooms" })).toBeVisible();
  await expect(retry).toHaveCount(0);
});

for (const hash of ["#join/", "#room/bad"]) {
  test(`a broken ${hash} link shows an error and a way back to rooms`, async ({
    page,
  }) => {
    await page.route("/api/rooms", (route) =>
      route.request().postDataJSON().op === "profile"
        ? route.fulfill({ json: profile })
        : route.fulfill({ status: 400, json: { error: "Invalid room link." } }),
    );
    await page.goto(`/${hash}`);
    await expect(page.getByRole("main")).toContainText(
      /invalid|incomplete|not valid|missing|expired|no longer valid/i,
    );
    await page.getByRole("link", { name: "Back to rooms" }).click();
    await expect(
      page.getByRole("heading", { name: "Your rooms" }),
    ).toBeVisible();
  });
}

test("a failed invite preview can be retried once without losing the invite", async ({
  page,
}) => {
  const invite = "0123456789abcdef0123456789abcdef";
  const preview: Preview = {
    id: "e3310210-5ff4-4d50-86cf-73e111d76135",
    host: "Jay",
    title: "Should we split rent equally?",
    joined: false,
  };
  let previews = 0;
  await page.route("/api/rooms", (route) => {
    const body = route.request().postDataJSON();
    if (body.op === "profile") return route.fulfill({ json: profile });
    if (body.op !== "preview" || body.invite !== invite)
      return route.fulfill({ status: 400, json: { error: "Invalid invite." } });
    previews++;
    if (previews === 1) return route.abort("failed");
    return route.fulfill({ json: preview });
  });

  await page.goto(`/#join/${invite}`);
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  expect(previews).toBe(1);
  await retry.click();
  await expect(
    page.getByRole("heading", { name: preview.title }),
  ).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Your name" })).toHaveValue(
    "Mia",
  );
  await expect(page.getByRole("button", { name: "Join room" })).toBeEnabled();
  expect(previews).toBe(2);
});

test("the dashboard shows next actions and finds open and closed rooms by person or topic", async ({
  page,
}) => {
  const jay = { id: "owner", name: "Jay" };
  const mia = { id: "guest", name: "Mia" };
  const kai = { id: "friend", name: "Kai" };
  const base = {
    updated: Date.now(),
    round: 0,
    currentId: null,
    members: [jay, kai],
  };
  const dashboard: Profile = {
    ...profile,
    owner: true,
    canCreate: true,
    user: jay,
    rooms: [
      { ...base, id: "1", title: "Weekly meals", state: "lobby" },
      {
        ...base,
        id: "2",
        title: "Rent split",
        state: "active",
        test: true,
        members: [jay, mia],
        round: 2,
        currentId: mia.id,
      },
      {
        ...base,
        id: "3",
        title: "Road trip",
        state: "active",
        round: 1,
        currentId: jay.id,
      },
      {
        ...base,
        id: "4",
        title: "Playlist debate",
        state: "lobby",
        members: [jay],
      },
      {
        ...base,
        id: "5",
        title: "Movie tickets",
        state: "closed",
        round: 3,
        members: [jay, mia],
      },
    ],
  };
  await page.route("/api/rooms", (route) => route.fulfill({ json: dashboard }));
  await page.goto("/");

  const search = page.getByRole("textbox", { name: "Search rooms" });
  const rooms = page.getByRole("main").getByRole("link");
  const closed = page.getByText("Closed rooms (1)", { exact: true });
  const tickets = page.getByRole("link", { name: /Movie tickets/ });
  await expect(rooms).toHaveCount(4);
  await expect(rooms.filter({ hasText: "Weekly meals" })).toContainText(
    "Ready to start",
  );
  await expect(rooms.filter({ hasText: "Rent split" })).toContainText(
    "Reply as Mia",
  );
  await expect(rooms.filter({ hasText: "Road trip" })).toContainText(
    "Your turn",
  );
  await expect(closed).toBeVisible();
  await expect(tickets).toBeHidden();

  await search.fill("mia");
  await expect(rooms).toHaveCount(2);
  await expect(page.getByRole("link", { name: /Rent split/ })).toBeVisible();
  await expect(tickets).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(search).toHaveValue("");
  await expect(tickets).toBeHidden();

  await search.fill("TRIP");
  await expect(rooms).toHaveCount(1);
  await expect(rooms).toContainText("Road trip");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(rooms).toHaveCount(4);
  await closed.click();
  await expect(tickets).toBeVisible();
});

test("sign-in returns a member to the original room without sending the fragment to the auth service", async ({
  page,
  baseURL,
}) => {
  const id = "68250a84-a8a2-4901-9a01-775528ce9664";
  const hash = `#room/${id}`;
  let signedIn = false;
  let requestBody = "";
  await page.route("/api/auth/sign-in/social", (route) => {
    requestBody = route.request().postData() ?? "";
    signedIn = true;
    return route.fulfill({
      json: { redirect: true, url: new URL("/", baseURL).href },
    });
  });
  await page.route("/api/rooms", (route) => {
    const data = route.request().postDataJSON();
    if (data.op === "profile")
      return route.fulfill({
        json: signedIn ? profile : { ...profile, user: null },
      });
    return route.fulfill({ status: 404, json: { error: "Room not found." } });
  });
  await page.goto(`/${hash}`);
  await page.getByRole("button", { name: "Sign in with Apple" }).click();
  await expect(page.getByText("Room not found.")).toBeVisible();
  expect(requestBody).toContain("apple");
  expect(requestBody).not.toContain(id);
  expect(new URL(page.url()).hash).toBe(hash);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your rooms" })).toBeVisible();
});
