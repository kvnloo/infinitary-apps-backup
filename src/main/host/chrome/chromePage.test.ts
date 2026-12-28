import type { HostPageEvents } from "@core/host";
import { describe, expect, it, vi } from "vitest";
import { CdpError, type CdpPipe, SESSION_GONE } from "./cdpPipe";
import { type ChromePage, type ChromePageInput, driveChromePage } from "./chromePage";

const TARGET = "target";
const SESSION = "session";

/**
 * A stand-in Chrome over the page's session that answers every command
 * empty, and a page open in it as Chrome orders the page's events. For a
 * move within the document it answers with no loader, then tells of the
 * move and its stop in a later read of the pipe: the order a bare Chrome
 * showed in five rounds of five (INF-17783's move-then-open probe).
 */
async function chromeWithPage(
  quietMoves = false,
): Promise<{ page: ChromePage; navigated: string[] }> {
  const navigated: string[] = [];
  let chrome: ChromePage | undefined;
  const event = (method: string, params: Record<string, unknown>) =>
    chrome?.message(method, params, SESSION);
  let loaders = 0;
  const pipe = {
    send: async (method: string, params: Record<string, unknown> = {}) => {
      if (method !== "Page.navigate") return {};
      const url = String(params.url);
      if (url.includes("#") && quietMoves) {
        setTimeout(() => event("Page.navigatedWithinDocument", { frameId: TARGET, url }), 5);
        return { frameId: TARGET };
      }
      event("Page.frameStartedLoading", { frameId: TARGET });
      if (url.includes("#")) {
        setTimeout(() => {
          event("Page.navigatedWithinDocument", { frameId: TARGET, url });
          event("Page.frameStoppedLoading", { frameId: TARGET });
        }, 5);
        return { frameId: TARGET };
      }
      setTimeout(() => {
        event("Page.frameNavigated", { frame: { id: TARGET, url, securityOrigin: url } });
        event("Page.loadEventFired", {});
        event("Page.frameStoppedLoading", { frameId: TARGET });
      }, 40);
      return { frameId: TARGET, loaderId: `loader-${++loaders}` };
    },
  } as unknown as CdpPipe;
  const events = new Proxy(
    { onNavigated: (url: string) => navigated.push(url) },
    { get: (own, name) => Reflect.get(own, name) ?? (() => undefined) },
  ) as unknown as HostPageEvents;
  chrome = await driveChromePage({
    pipe,
    sessionId: SESSION,
    targetId: TARGET,
    events,
    open: { allow: () => true, onRefused: () => undefined },
    viewport: { width: 1280, height: 800 },
    pictureFromStream: false,
    claims: () => false,
    showWindow: async () => undefined,
    close: () => undefined,
  } as unknown as ChromePageInput);
  return { page: chrome, navigated };
}

describe("a Chrome page's load", () => {
  it("answers an open right after a move within the page with the page it opened", async () => {
    const { page, navigated } = await chromeWithPage();
    expect(await page.page.load("https://a.test/")).toEqual({ ok: true });
    expect(await page.page.load("https://a.test/#moved")).toEqual({ ok: true });
    expect(page.page.url()).toBe("https://a.test/#moved");
    expect(await page.page.load("https://b.test/")).toEqual({ ok: true });
    expect(page.page.url()).toBe("https://b.test/");
    expect(navigated).toEqual(["https://a.test/", "https://a.test/#moved", "https://b.test/"]);
  });

  it("ends a move's wait at once when Chrome starts no load for it", async () => {
    const { page } = await chromeWithPage(true);
    await page.page.load("https://a.test/");
    const started = Date.now();
    expect(await page.page.load("https://a.test/#moved")).toEqual({ ok: true });
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

/**
 * Issue 2623: on a 2x screen Chrome sends a click aimed at a frame nested in
 * another site's frame to the outer frame, so a pointer event goes on the
 * session of the frame under the point, at the same place in that frame. The
 * stand-in Chrome answers only the hit test and box of one frame whose
 * content starts at (100, 100) on the page; `inputTo` answers an input.
 */
async function pageWithFrame(inputTo: (session: string | undefined) => Promise<unknown>): Promise<{
  chrome: ChromePage;
  heard: { session?: string; type: string; x: number; y: number }[];
}> {
  const heard: { session?: string; type: string; x: number; y: number }[] = [];
  const pipe = {
    send: async (method: string, params: Record<string, unknown> = {}, session?: string) => {
      switch (method) {
        case "Input.dispatchMouseEvent":
          heard.push({
            ...(session ? { session } : {}),
            type: String(params.type),
            x: Number(params.x),
            y: Number(params.y),
          });
          return inputTo(session);
        case "Page.getLayoutMetrics":
          return { cssLayoutViewport: { pageX: 0, pageY: 0 } };
        case "DOM.getNodeForLocation":
          return { backendNodeId: session === SESSION ? 5 : 2 };
        case "DOM.describeNode":
          return { node: params.backendNodeId === 5 ? { frameId: "frame-target" } : {} };
        case "DOM.getFrameOwner":
          return { backendNodeId: 5 };
        case "DOM.getBoxModel":
          return {
            model: {
              border: [100, 100, 500, 100, 500, 300, 100, 300],
              content: [100, 100, 500, 100, 500, 300, 100, 300],
              width: 400,
              height: 200,
            },
          };
        default:
          return {};
      }
    },
  } as unknown as CdpPipe;
  const events = new Proxy(
    {},
    { get: (own, name) => Reflect.get(own, name) ?? (() => undefined) },
  ) as unknown as HostPageEvents;
  const chrome = await driveChromePage({
    pipe,
    sessionId: SESSION,
    targetId: TARGET,
    events,
    open: { allow: () => true, onRefused: () => undefined },
    viewport: { width: 1280, height: 800 },
    pictureFromStream: false,
    claims: () => false,
    showWindow: async () => undefined,
    close: () => undefined,
  } as unknown as ChromePageInput);
  chrome.message(
    "Target.attachedToTarget",
    { sessionId: "frame", targetInfo: { type: "iframe", targetId: "frame-target" } },
    SESSION,
  );
  // The frame is known once it is prepared, a few commands after it attaches.
  await vi.waitFor(async () => {
    heard.length = 0;
    await chrome.page.click({ x: 150, y: 120 }).catch(() => undefined);
    expect(heard.map((event) => event.session)).toContain("frame");
  });
  heard.length = 0;
  return { chrome, heard };
}

describe("a Chrome page's click over a frame from another site", () => {
  it("goes on the frame's own session at the point inside the frame", async () => {
    const { chrome, heard } = await pageWithFrame(async () => ({}));
    await chrome.page.click({ x: 150, y: 120 });
    expect(heard.filter((event) => event.type !== "mouseMoved")).toEqual([
      { session: "frame", type: "mousePressed", x: 50, y: 20 },
      { session: "frame", type: "mouseReleased", x: 50, y: 20 },
    ]);
  });

  it("lands when the press closes its own frame, though Chrome never answers it", async () => {
    const { chrome } = await pageWithFrame(async (session) => {
      if (session === "frame") throw new CdpError("Input.dispatchMouseEvent", SESSION_GONE);
      return {};
    });
    await expect(chrome.page.click({ x: 150, y: 120 })).resolves.toBeUndefined();
  });
});
