import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import {
  chevronReachable,
  collapse,
  collapsedHeaders,
  footPanel,
  layoutBreaches,
  pickFromMore,
  steadyFrames,
  transcribingLines,
} from "./transcribingLine";
import { openSize, openWindow } from "./window";

/**
 * Issue #2163's transcribing line in a crowded window: where it would cover
 * a collapsed panel header at the rail's foot, the rail gathers that header
 * into More instead (docs/renderer.md, "Collapsed headers under the input").
 */

test("the transcribing line gathers the headers it would cover into More, each still reachable", async () => {
  const stack = ["one", "two", "three", "four", "five"].map((id) => footPanel(id));
  const bridge = fakeBridge({
    ...subscribed(freshHome()),
    "inf:plugins:personal:list": { extensions: stack },
  });
  bridge.answer("inf:settings:layout:set", (layout) => layout);
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);
  await collapse(stack);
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
  expect(await steadyFrames()).toEqual([]);

  const gathered = stack.find((panel) =>
    document.querySelector(`[data-side-panel="${panel.id}"]`)?.hasAttribute("hidden"),
  );
  if (!gathered) throw new Error("More holds none of the five panels");
  await pickFromMore(gathered);
  await expect.poll(() => layoutBreaches(crowded)).toEqual([]);
  await expect.poll(() => chevronReachable(gathered.id)).toBe(true);
  expect(await steadyFrames()).toEqual([]);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
