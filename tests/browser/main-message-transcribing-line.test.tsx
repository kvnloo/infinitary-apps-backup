import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { transcribeFailedWords } from "../../src/renderer/src/app/composer";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { intersects, windowBox, within } from "./layout";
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

/**
 * 960 × 640, where the main message shares columns with the collapsed
 * Activity header, at 100% and at 150% Size, which draws the same window in
 * two thirds of the CSS pixels.
 */
const SHARED_COLUMNS = [
  { width: 960, height: 640 },
  { width: 640, height: 427 },
];

function notices(): HTMLElement {
  const strip = document.querySelector<HTMLElement>("[data-prompt-notices]");
  if (!strip) throw new Error("The window drew no notices under the message box");
  return strip;
}

function transcribingLines(): string[] {
  return [...notices().querySelectorAll("[data-transcribing-line]")].map(
    (l) => l.textContent ?? "",
  );
}

/** The collapsed panel headers at the rails' feet the line could be drawn over. */
function collapsedHeaders(): HTMLElement[] {
  return [
    ...document.querySelectorAll<HTMLElement>(
      "[data-rail] > :is([data-side-panel][data-side-panel-collapsed], [data-rail-more]):not([hidden])",
    ),
  ].filter((header) => header.getBoundingClientRect().width > 0);
}

/** The headers the line covers, and how the draft leaves the window, at `size`. */
function layoutBreaches(size: { width: number; height: number }): string[] {
  const line = notices().querySelector("[data-transcribing-line]");
  const field = messageBox();
  if (!line || !field) return ["no transcribing line or message box"];
  return [
    ...collapsedHeaders()
      .filter((header) => intersects(line.getBoundingClientRect(), header.getBoundingClientRect()))
      .map((header) => `line over ${header.textContent}`),
    ...within(field.getBoundingClientRect(), windowBox()).map((edge) => `draft past ${edge}`),
  ].map((breach) => `${size.width}×${size.height}: ${breach}`);
}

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
  // Less room above the rail's foot than the box and the line need, as a
  // tall stack of collapsed headers leaves: the headers that do not fit go
  // into More, so every panel stays reachable and nothing is covered.
  const crowded = { width: 960, height: 180 };
  await page.viewport(crowded.width, crowded.height);
  await expect.poll(() => document.querySelector("[data-rail-more]") !== null).toBe(true);
  await expect.poll(() => layoutBreaches(crowded)).toEqual([]);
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
