import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import { collapse, footPanel, steadyFrames, transcribingLines } from "./transcribingLine";
import { openSize, openWindow } from "./window";

/**
 * Issue #2163's transcribing line beside a tall draft: the room a rail keeps
 * for the line and the main message must not depend on how tall the draft's
 * box is drawn, which the headers' lift itself caps, or gathering headers
 * into More would add a More row that raises the lift and shrinks the box,
 * which gives them back, frame after frame (docs/renderer.md, "Collapsed
 * headers under the input").
 */

test("a tall draft beside a column of top headers holds still while the line shows", async () => {
  const top = ["one", "two", "three", "four", "five", "six", "seven"].map((id) =>
    footPanel(id, { x: "left", y: "top" }),
  );
  const bridge = fakeBridge({
    ...subscribed(freshHome()),
    "inf:plugins:personal:list": { extensions: top },
  });
  bridge.answer("inf:settings:layout:set", (layout) => layout);
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);
  await collapse(top);
  await page.viewport(960, 640);
  await userEvent.click(messageBoxLocator());
  await userEvent.keyboard(
    Array.from({ length: 8 }, (_, line) => `line ${line + 1}`).join("{Shift>}{Enter}{/Shift}"),
  );

  useShellStore.setState({ recording: false, transcribing: true, voiceField: null });
  await expect.poll(transcribingLines).toEqual([m.shellPromptTranscribing()]);
  expect(await steadyFrames()).toEqual([]);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
