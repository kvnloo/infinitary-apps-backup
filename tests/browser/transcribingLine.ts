import { TOP_BAR_HEIGHT } from "@shared/macWindowButtons";
import type { PersonalExtensionView } from "@shared/personal/manifest";
import { expect } from "vitest";
import { page, userEvent } from "vitest/browser";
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
 * The headers the line or the message box covers, and how the draft leaves
 * the window or the box reaches under the top bar, which drags the window,
 * at `size`.
 */
export function layoutBreaches(size: { width: number; height: number }): string[] {
  const line = notices().querySelector("[data-transcribing-line]");
  const field = messageBox();
  if (!line || !field) return ["no transcribing line or message box"];
  const dock = requireElement("[data-prompt-dock]");
  const over = (name: string, box: Element) =>
    collapsedHeaders()
      .filter((header) => intersects(box.getBoundingClientRect(), header.getBoundingClientRect()))
      .map((header) => `${name} over ${header.textContent}`);
  return [
    ...over("line", line),
    ...over("message box", dock),
    ...within(field.getBoundingClientRect(), windowBox()).map((edge) => `draft past ${edge}`),
    ...(dock.getBoundingClientRect().top < TOP_BAR_HEIGHT - 0.5
      ? ["message box under the top bar"]
      : []),
  ].map((breach) => `${size.width}×${size.height}: ${breach}`);
}

/** A personal panel, at the foot of the left rail unless placed elsewhere. */
export function footPanel(
  id: string,
  placement: PersonalExtensionView["placement"] = { x: "left", y: "bottom" },
): PersonalExtensionView {
  return {
    id,
    source: "yours",
    by: null,
    title: id,
    placement,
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

/** A panel's expand or collapse control, while the panel is on its rail. */
export function chevron(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `[data-side-panel="${id}"]:not([hidden]) header [data-side-panel-chevron]`,
  );
}

/** Collapses each of `panels` through its own control, as a person would. */
export async function collapse(panels: readonly PersonalExtensionView[]): Promise<void> {
  for (const panel of panels) {
    await expect.poll(() => chevron(panel.id) !== null).toBe(true);
    // The rail may already have folded it to its header for want of room.
    if (
      !document
        .querySelector(`[data-side-panel="${panel.id}"]`)
        ?.hasAttribute("data-side-panel-collapsed")
    )
      await userEvent.click(
        page.elementLocator(
          requireElement(`[data-side-panel="${panel.id}"] header [data-side-panel-chevron]`),
        ),
      );
  }
}

/**
 * Whether `id`'s expand control is what a pointer at its centre lands on:
 * nothing is drawn over it. It says nothing of what a click there does.
 */
export function chevronReachable(id: string): boolean {
  const control = chevron(id);
  if (!control) return false;
  const box = control.getBoundingClientRect();
  const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  return hit !== null && control.contains(hit);
}

/** Brings `panel` back from More, as a person would, if the rail gathered it there. */
export async function pickFromMore(panel: PersonalExtensionView): Promise<void> {
  if (!document.querySelector(`[data-side-panel="${panel.id}"]`)?.hasAttribute("hidden")) return;
  await userEvent.click(page.elementLocator(requireElement("[data-rail-more] button")));
  await userEvent.click(page.getByRole("menuitem", { name: panel.title, exact: true }));
  await expect.poll(() => chevron(panel.id) !== null).toBe(true);
}

/** What the rail holds in More and where the draft stands. */
function arrangement(): string {
  const field = messageBox()?.getBoundingClientRect();
  const more = document.querySelector("[data-rail-more-titles]")?.textContent ?? "no More";
  return `${more}; draft at ${field ? Math.round(field.top) : "none"}`;
}

/**
 * The arrangements after the first over ten frames, once the rails' eased
 * moves end and the layout's observers have answered: a band that undid
 * itself would gather headers into More and give them back frame after frame.
 */
export async function steadyFrames(): Promise<string[]> {
  await Promise.all(document.getAnimations().map((motion) => motion.finished.catch(() => {})));
  for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
  const first = arrangement();
  const changed: string[] = [];
  for (let frame = 0; frame < 10; frame += 1) {
    await new Promise(requestAnimationFrame);
    const now = arrangement();
    if (now !== first) changed.push(`frame ${frame}: ${now}, was ${first}`);
  }
  return changed;
}

/** The element `selector` names, which the test needs drawn. */
export function requireElement(selector: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`The window drew no ${selector}`);
  return element;
}
