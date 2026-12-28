import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import {
  collapse,
  collapsedHeaders,
  footPanel,
  layoutBreaches,
  requireElement,
  steadyFrames,
  transcribingLines,
} from "./transcribingLine";
import { openSize, openWindow } from "./window";

/**
 * Issue #2163's transcribing line where the other column lifts the main
 * message toward a column's top headers: while the line shows, that column
 * stacks its headers at its foot, as the header-only fallback does, and
 * gives them back when the line goes (docs/renderer.md, "Collapsed headers
 * under the input").
 */

const DRAFT = "Please look at the failing build and";

test("while the line shows, a column's top headers the lifted box would cover join its foot", async () => {
  const top = ["first", "second"].map((id) => footPanel(id, { x: "left", y: "top" }));
  const right = ["one", "two", "three", "four"].map((id) =>
    footPanel(id, { x: "right", y: "bottom" }),
  );
  const bridge = fakeBridge({
    ...subscribed(freshHome()),
    "inf:plugins:personal:list": { extensions: [...top, ...right] },
  });
  bridge.answer("inf:settings:layout:set", (layout) => layout);
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);
  await collapse([...top, ...right]);
  // 960 × 640 at 150% Size: the right column's four headers lift the box to
  // just under the left column's top two.
  const crowded = { width: 640, height: 427 };
  await page.viewport(crowded.width, crowded.height);
  await userEvent.click(messageBoxLocator());
  await userEvent.keyboard(DRAFT);
  const left = () => requireElement('[data-rail="left"]');
  await expect.poll(() => collapsedHeaders().length).toBe(top.length + right.length + 1);
  expect(left().hasAttribute("data-rail-headers-only")).toBe(false);

  useShellStore.setState({ recording: false, transcribing: true, voiceField: null });
  await expect.poll(transcribingLines).toEqual([m.shellPromptTranscribing()]);
  await expect.poll(() => layoutBreaches(crowded)).toEqual([]);
  expect(left().hasAttribute("data-rail-headers-only")).toBe(true);
  expect(await steadyFrames()).toEqual([]);

  useShellStore.setState({ transcribing: false });
  await expect.poll(transcribingLines).toEqual([]);
  await expect.poll(() => left().hasAttribute("data-rail-headers-only")).toBe(false);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
