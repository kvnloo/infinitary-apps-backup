import * as m from "@shared/i18n/messages.generated";
import type { PersonalExtensionView } from "@shared/personal/manifest";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import { collapsedHeaders, layoutBreaches, transcribingLines } from "./transcribingLine";
import { openSize, openWindow } from "./window";

/**
 * Issue #2163's transcribing line in a crowded window: where it would cover
 * a collapsed panel header at the rail's foot, the rail gathers that header
 * into More instead (docs/renderer.md, "Collapsed headers under the input").
 */

/** A panel collapsed to its header at the foot of the left rail. */
function footPanel(id: string): PersonalExtensionView {
  return {
    id,
    source: "yours",
    by: null,
    title: id,
    placement: { x: "left", y: "bottom" },
    order: 0,
    size: "content",
    present: true,
    ownPresence: false,
    moves: false,
    running: false,
    reads: [],
    sql: [],
    panel: null,
    frame: { version: "0123456789abcdef" },
    server: null,
    cardViews: [],
    cards: {},
    header: [],
    commands: [],
    error: null,
  };
}

test("the transcribing line gathers the headers it would cover into More, each still reachable", async () => {
  const stack = ["one", "two", "three", "four", "five"].map(footPanel);
  const bridge = fakeBridge({
    ...subscribed(freshHome()),
    "inf:plugins:personal:list": { extensions: stack },
  });
  bridge.answer("inf:settings:layout:set", (layout) => layout);
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);
  const chevron = (id: string) =>
    document.querySelector<HTMLElement>(
      `[data-side-panel="${id}"]:not([hidden]) header [data-side-panel-chevron]`,
    );
  for (const panel of stack) {
    await expect.poll(() => chevron(panel.id) !== null).toBe(true);
    await userEvent.click(page.elementLocator(chevron(panel.id)!));
  }
  // 960 × 640 at 150% Size: the five collapsed headers and Activity fit
  // under a three-line draft until the line under it needs room too.
  const crowded = { width: 640, height: 427 };
  await page.viewport(crowded.width, crowded.height);
  await userEvent.click(messageBoxLocator());
  await userEvent.keyboard("Look at{Shift>}{Enter}{/Shift}the failing{Shift>}{Enter}{/Shift}build");
  await expect.poll(() => collapsedHeaders().length).toBe(stack.length + 1);
  expect(document.querySelector("[data-rail-more]")).toBeNull();

  useShellStore.setState({ recording: false, transcribing: true, voiceField: null });
  await expect.poll(transcribingLines).toEqual([m.shellPromptTranscribing()]);
  await expect.poll(() => document.querySelector("[data-rail-more]") !== null).toBe(true);
  await expect.poll(() => layoutBreaches(crowded)).toEqual([]);

  const gathered = stack.find((panel) =>
    document.querySelector(`[data-side-panel="${panel.id}"]`)?.hasAttribute("hidden"),
  );
  if (!gathered) throw new Error("More holds none of the five panels");
  await userEvent.click(page.elementLocator(document.querySelector("[data-rail-more] button")!));
  await userEvent.click(page.getByRole("menuitem", { name: gathered.title, exact: true }));
  await expect.poll(() => chevron(gathered.id) !== null).toBe(true);
  await expect.poll(() => layoutBreaches(crowded)).toEqual([]);
  await expect
    .poll(() => {
      const control = chevron(gathered.id);
      if (!control) return false;
      const box = control.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return hit !== null && control.contains(hit);
    })
    .toBe(true);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
