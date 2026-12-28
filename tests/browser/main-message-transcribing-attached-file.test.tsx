import * as m from "@shared/i18n/messages.generated";
import { TOP_BAR_HEIGHT } from "@shared/macWindowButtons";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import {
  collapse,
  footPanel,
  layoutBreaches,
  requireElement,
  transcribingLines,
} from "./transcribingLine";
import { openSize, openWindow } from "./window";

/**
 * Issue #2163's transcribing line under a main message holding a file: the
 * room the rail keeps counts the file's row, so its Remove control stays
 * below the top bar, which drags the window, and takes clicks (docs/renderer.md,
 * "Collapsed headers under the input").
 */

test("an attached file's Remove stays clear of the top bar while the line shows", async () => {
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
  // 960 × 690 at 150% Size.
  const size = { width: 640, height: 460 };
  await page.viewport(size.width, size.height);
  useShellStore.setState({
    attachedFiles: [{ id: "report", name: "report.pdf", bytes: 48_000, data: "" }],
  });
  await userEvent.click(messageBoxLocator());
  await userEvent.keyboard("Read this");

  useShellStore.setState({ recording: false, transcribing: true, voiceField: null });
  await expect.poll(transcribingLines).toEqual([m.shellPromptTranscribing()]);
  await expect.poll(() => layoutBreaches(size)).toEqual([]);
  const removeSelector = '[data-prompt-dock] button[aria-label*="report.pdf"]';
  const remove = requireElement(removeSelector);
  expect(remove.getBoundingClientRect().top).toBeGreaterThanOrEqual(TOP_BAR_HEIGHT);
  const box = remove.getBoundingClientRect();
  const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  expect(hit !== null && remove.contains(hit)).toBe(true);
  await userEvent.click(page.elementLocator(remove));
  await expect.poll(() => document.querySelector(removeSelector)).toBeNull();
  expect(messageBox()?.value).toBe("Read this");
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
