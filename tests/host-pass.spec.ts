import { expect, test } from "@playwright/test";
import type { Room } from "../lib/types";

test("host pass uses the server clock, asks first and preserves a waiting draft", async ({
  page,
}) => {
  const host = { id: "host", name: "Jay" };
  const guest = { id: "guest", name: "Mia" };
  const room: Room = {
    id: "908044bd-b89c-42e4-a024-d4a5b57b963b",
    title: "Who takes the early shift?",
    state: "active",
    members: [host, guest],
    currentId: guest.id,
    history: [],
    round: 2,
    version: 4,
    updated: 100_000,
    serverTime: 115_000,
  };
  await page.clock.install({ time: new Date("2026-01-01T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T12:00:01Z"));
  await page.setViewportSize({ width: 375, height: 640 });
  const actions: unknown[] = [];
  await page.route("/api/rooms", (route) => {
    const data = route.request().postDataJSON();
    if (data.op === "profile")
      return route.fulfill({ json: { user: host, rooms: [room] } });
    if (data.op === "act") {
      actions.push(data);
      room.history.push({
        kind: "turn",
        round: room.round,
        userId: guest.id,
        text: null,
        at: 160_000,
        hostPassed: true,
      });
      room.round++;
      room.version++;
      room.currentId = host.id;
    }
    return route.fulfill({ json: data.version === room.version ? null : room });
  });
  await page.goto(`/#room/${room.id}`);
  const draft = page.getByRole("textbox", { name: "Message" });
  const pass = page.getByRole("button", { name: "Pass turn", exact: true });
  await draft.fill("I can do Saturday.");
  await page.clock.fastForward(44_999);
  await expect(pass).toHaveCount(0);
  await page.clock.fastForward(1);
  await pass.click();
  const dialog = page.getByRole("dialog", { name: "Pass Mia’s turn?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(actions).toEqual([]);
  await pass.click();
  await dialog.getByRole("button", { name: "Pass turn" }).click();
  await expect(page.getByText("Jay (host) passed Mia’s turn")).toBeVisible();
  await expect(pass).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
  await expect(draft).toHaveValue("I can do Saturday.");
  expect(actions).toEqual([
    { op: "act", id: room.id, version: 4, action: { type: "pass" } },
  ]);
});
