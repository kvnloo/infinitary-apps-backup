import * as m from "@shared/i18n/messages.generated";
import { expect } from "vitest";
import { page, userEvent } from "vitest/browser";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import {
  chevronReachable,
  collapse,
  footPanel,
  layoutBreaches,
  pickFromMore,
  steadyFrames,
  transcribingLines,
} from "./transcribingLine";
import { openSize, openWindow } from "./window";

/**
 * An eight-line draft at 960 × 640 beside seven collapsed panels at the top
 * of the `side` rail, while the transcribing line shows: the layout holds
 * still, neither the box nor the line covers a header, and the lowest top
 * header before dictation, brought back from More if the rail gathered it,
 * has nothing drawn over its expand control's centre. Activity stays at the left rail's foot, so on the right the
 * column has no bottom panel.
 */
export async function expectTallDraftBesideTopColumn(side: "left" | "right"): Promise<void> {
  const size = { width: 960, height: 640 };
  const top = ["one", "two", "three", "four", "five", "six", "seven"].map((id) =>
    footPanel(id, { x: side, y: "top" }),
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
  await page.viewport(size.width, size.height);
  await userEvent.click(messageBoxLocator());
  await userEvent.keyboard(
    Array.from({ length: 8 }, (_, line) => `line ${line + 1}`).join("{Shift>}{Enter}{/Shift}"),
  );
  await expect.poll(() => steadyFrames()).toEqual([]);
  const lowest = top
    .map((panel) => ({
      panel,
      top:
        document.querySelector(`[data-side-panel="${panel.id}"]`)?.getBoundingClientRect().top ??
        Number.NEGATIVE_INFINITY,
    }))
    .reduce((low, next) => (next.top > low.top ? next : low)).panel;

  useShellStore.setState({ recording: false, transcribing: true, voiceField: null });
  await expect.poll(transcribingLines).toEqual([m.shellPromptTranscribing()]);
  expect(await steadyFrames()).toEqual([]);
  expect(layoutBreaches(size)).toEqual([]);
  await pickFromMore(lowest);
  expect(await steadyFrames()).toEqual([]);
  expect(layoutBreaches(size)).toEqual([]);
  expect(chevronReachable(lowest.id)).toBe(true);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
}
