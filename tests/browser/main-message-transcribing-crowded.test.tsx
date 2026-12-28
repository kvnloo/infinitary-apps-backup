import * as m from "@shared/i18n/messages.generated";
import type { PersonalExtensionView } from "@shared/personal/manifest";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import { layoutBreaches, transcribingLines } from "./transcribingLine";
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

test("the transcribing line gathers the headers it would cover into More", async () => {
  const stack = ["one", "two", "three", "four", "five", "six"].map(footPanel);
  const bridge = fakeBridge({
    ...subscribed(freshHome()),
    "inf:plugins:personal:list": { extensions: stack },
  });
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);
  await userEvent.click(messageBoxLocator());
  await userEvent.keyboard("Look at{Shift>}{Enter}{/Shift}the failing{Shift>}{Enter}{/Shift}build");

  // A three-line draft standing on six headers leaves no room under it for
  // the line: the headers it would cover go into More instead.
  const crowded = { width: 960, height: 260 };
  await page.viewport(crowded.width, crowded.height);
  useShellStore.setState({ recording: false, transcribing: true, voiceField: null });
  await expect.poll(transcribingLines).toEqual([m.shellPromptTranscribing()]);
  await expect.poll(() => document.querySelector("[data-rail-more]") !== null).toBe(true);
  await expect.poll(() => layoutBreaches(crowded)).toEqual([]);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
