import { HERE } from "@shared/deviceNames";
import type { HostBrowserPage } from "../host";
import { browserCommand } from "./commandWords";

/**
 * Google's own page refusing a sign-in ("Couldn't sign you in: This browser
 * or app may not be secure"), at `/v3/signin/rejected` and, in its older
 * flow, `/signin/rejected` on accounts.google.com.
 */
const REJECTED_PATH = /^(?:\/v\d+)?\/signin\/rejected(?:\/|$)/;

/**
 * Which kind of browser Google is refusing a sign-in in, while a page rests
 * on its refusal (docs/task-browser.md, "Google's sign-in"). `first` is the
 * browser's first page, the one that names its engine. Google refuses a
 * browser built into an app at the address step whatever Infinitary does, so
 * the built-in engine never poses as Google Chrome: the way out is the
 * installed Chrome, which Google accepts with a window. It refuses that one
 * too while Hide task browsers starts it without, which an installed engine's
 * page shows by having no `showWindow`. Nothing has shown Google refusing one
 * with a window, so that is not claimed.
 */
export function googleRefusalIn(
  url: string,
  first: Pick<HostBrowserPage, "engine" | "showWindow"> | undefined,
): "built-in" | "hidden" | undefined {
  if (!first?.engine || !onRefusalPage(url)) return undefined;
  if (first.engine.kind === "built-in") return "built-in";
  return first.showWindow ? undefined : "hidden";
}

function onRefusalPage(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return (
    parsed.protocol === "https:" &&
    parsed.hostname === "accounts.google.com" &&
    REJECTED_PATH.test(parsed.pathname)
  );
}

/**
 * What the crewmate's first look after the captain returned its browser
 * says when the page is Google's refusal: asking the captain again on this
 * browser cannot help, and the captain needs to hear what does.
 */
export function googleRefusalPageWords(refused: "built-in" | "hidden"): string {
  if (refused === "hidden") {
    // i18n-exempt: served only to the crewmate's model
    return `This page is Google's refusal of the sign-in: Google refuses a browser with no window, and this one has none because Hide task browsers is on. Asking the captain to sign in again in this browser cannot help. Say in your report that turning off Hide task browsers in Settings, Integrations lets task browsers sign in to Google; once it is off, stop this browser with ${browserCommand("stop")} and open the page again with ${browserCommand("open <url>")}, and the new browser has a window.`;
  }
  // i18n-exempt: served only to the crewmate's model
  return `This page is Google's refusal of the sign-in: Google refuses browsers built into apps, and this browser runs Infinitary's built-in engine because no Google Chrome it can use is on ${HERE.this}. Asking the captain to sign in again in this browser cannot help. Say in your report that installing or updating Google Chrome on ${HERE.this} lets task browsers sign in to Google; once it is there, stop this browser with ${browserCommand("stop")} and open the page again with ${browserCommand("open <url>")}, and the new browser uses Chrome.`;
}
