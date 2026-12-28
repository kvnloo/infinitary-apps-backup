import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { transcribeFailedWords } from "../../src/renderer/src/app/composer";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { windowBox, within } from "./layout";
import { messageBox, messageBoxLocator } from "./prompt";
import { collapsedHeaders, layoutBreaches, notices, transcribingLines } from "./transcribingLine";
import { openSize, openWindow } from "./window";

/**
 * Issue #2163: with words already in the main message, its placeholder is
 * hidden, so nothing said a dictation was still being transcribed. The line
 * under the box says so while the words come back, and an empty box keeps
 * saying it in its placeholder alone. The store is set as
 * `transcribeRecording` (src/renderer/src/app/composer.ts) sets it, since the
 * page has no microphone to record from.
 */

const DRAFT = "Please look at the failing build and";

/**
 * 960 × 640, where the main message shares columns with the collapsed
 * Activity header, at 100% and at 150% Size, which draws the same window in
 * two thirds of the CSS pixels.
 */
const SHARED_COLUMNS = [
  { width: 960, height: 640 },
  { width: 640, height: 427 },
];

function failed(): void {
  useShellStore.setState({
    transcribing: false,
    voiceNotice: { kind: "error", message: transcribeFailedWords(new Error("no answer")) },
  });
}

test("the main message says it is transcribing under the box when it holds words", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);

  useShellStore.setState({ recording: false, transcribing: true, voiceField: null });
  await expect.poll(() => messageBox()?.placeholder).toBe(m.shellPromptTranscribing());
  expect(transcribingLines()).toEqual([]);
  failed();
  await expect.poll(() => notices().textContent ?? "").toContain(m.shellTranscribeFailed());
  expect(transcribingLines()).toEqual([]);
  expect(messageBox()?.value).toBe("");
  useShellStore.setState({ voiceNotice: null });

  await userEvent.fill(messageBoxLocator(), DRAFT);
  expect(transcribingLines()).toEqual([]);

  useShellStore.setState({ recording: false, transcribing: true, voiceField: null });
  await expect.poll(transcribingLines).toEqual([m.shellPromptTranscribing()]);
  expect(messageBox()?.value).toBe(DRAFT);

  for (const size of SHARED_COLUMNS) {
    await page.viewport(size.width, size.height);
    await expect.poll(() => collapsedHeaders().length).toBeGreaterThan(0);
    await expect.poll(() => layoutBreaches(size)).toEqual([]);
  }
  // Too short even for More: the draft still stays in the window.
  await page.viewport(960, 125);
  await expect
    .poll(() => {
      const field = messageBox();
      return field ? within(field.getBoundingClientRect(), windowBox()) : ["no message box"];
    })
    .toEqual([]);
  await openSize();

  useShellStore.setState({ transcribing: false });
  await expect.poll(transcribingLines).toEqual([]);

  useShellStore.setState({ transcribing: true, voiceField: null });
  await expect.poll(transcribingLines).toEqual([m.shellPromptTranscribing()]);
  failed();
  await expect.poll(transcribingLines).toEqual([]);
  await expect.poll(() => notices().textContent ?? "").toContain(m.shellTranscribeFailed());
  expect(messageBox()?.value).toBe(DRAFT);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
