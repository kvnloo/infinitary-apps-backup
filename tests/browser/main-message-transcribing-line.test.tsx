import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { transcribeFailedWords } from "../../src/renderer/src/app/composer";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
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

function transcribingLines(): string[] {
  const notices = document.querySelector("[data-prompt-notices]");
  if (!notices) throw new Error("The window drew no notices under the message box");
  return [...notices.querySelectorAll("[data-transcribing-line]")].map((l) => l.textContent ?? "");
}

test("the main message says it is transcribing under the box when it holds words", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);

  // An empty box says it in its placeholder, and nothing under it repeats it.
  useShellStore.setState({ recording: false, transcribing: true, voiceField: null });
  await expect.poll(() => messageBox()?.placeholder).toBe(m.shellPromptTranscribing());
  expect(transcribingLines()).toEqual([]);
  useShellStore.setState({ transcribing: false });

  await userEvent.fill(messageBoxLocator(), DRAFT);
  expect(transcribingLines()).toEqual([]);

  useShellStore.setState({ recording: false, transcribing: true, voiceField: null });
  await expect.poll(transcribingLines).toEqual([m.shellPromptTranscribing()]);
  expect(messageBox()?.value).toBe(DRAFT);

  // The words landing ends it.
  useShellStore.setState({ transcribing: false });
  await expect.poll(transcribingLines).toEqual([]);

  // A failed pass ends it too, and the failure line says so with the draft kept.
  useShellStore.setState({ transcribing: true, voiceField: null });
  await expect.poll(transcribingLines).toEqual([m.shellPromptTranscribing()]);
  useShellStore.setState({
    transcribing: false,
    voiceNotice: { kind: "error", message: transcribeFailedWords(new Error("no answer")) },
  });
  await expect.poll(transcribingLines).toEqual([]);
  await expect
    .poll(() => document.querySelector("[data-prompt-notices]")?.textContent ?? "")
    .toContain(m.shellTranscribeFailed());
  expect(messageBox()?.value).toBe(DRAFT);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
