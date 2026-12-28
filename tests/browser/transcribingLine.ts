import { intersects, windowBox, within } from "./layout";
import { messageBox } from "./prompt";

/**
 * The transcribing line under the main message (design/voice/VoiceInput.tsx,
 * TranscribingLine) and what it may cover, as a browser test reads them.
 */

export function notices(): HTMLElement {
  const strip = document.querySelector<HTMLElement>("[data-prompt-notices]");
  if (!strip) throw new Error("The window drew no notices under the message box");
  return strip;
}

export function transcribingLines(): string[] {
  return [...notices().querySelectorAll("[data-transcribing-line]")].map(
    (l) => l.textContent ?? "",
  );
}

/** The collapsed panel headers at the rails' feet the line could be drawn over. */
export function collapsedHeaders(): HTMLElement[] {
  return [
    ...document.querySelectorAll<HTMLElement>(
      "[data-rail] > :is([data-side-panel][data-side-panel-collapsed], [data-rail-more]):not([hidden])",
    ),
  ].filter((header) => header.getBoundingClientRect().width > 0);
}

/**
 * The headers the line or the draft covers, and how the draft leaves the
 * window, at `size`.
 */
export function layoutBreaches(size: { width: number; height: number }): string[] {
  const line = notices().querySelector("[data-transcribing-line]");
  const field = messageBox();
  if (!line || !field) return ["no transcribing line or message box"];
  const over = (name: string, box: Element) =>
    collapsedHeaders()
      .filter((header) => intersects(box.getBoundingClientRect(), header.getBoundingClientRect()))
      .map((header) => `${name} over ${header.textContent}`);
  return [
    ...over("line", line),
    ...over("draft", field),
    ...within(field.getBoundingClientRect(), windowBox()).map((edge) => `draft past ${edge}`),
  ].map((breach) => `${size.width}×${size.height}: ${breach}`);
}
