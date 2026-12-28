import { type RefObject, useEffect, useState } from "react";

/**
 * What the main message's foot stands on (docs/renderer.md, "Collapsed
 * headers under the input"). The input is pinned by its bottom above the
 * window's floor (`--prompt-floor`, design/styles.css), and two things hang
 * there: its own notices, and the collapsed side panels at a rail's foot.
 * A collapsed panel keeps its header on its rail and takes no card room, so
 * in a window narrow enough that the input shares columns with that header,
 * the input would be drawn over it once its foot came down to the header's
 * top: in a short window, or over a stack of collapsed headers.
 *
 * An expanded panel stands on its rail's floor, and the input is centred on
 * the window, so on a page narrow enough that the input shares a rail's
 * columns the panel would run under it. That rail ends above the input
 * instead (`data-rail-lifted`, docs/renderer.md "Expanded panels beside the
 * input"), and its foot holds no header the input could stand on.
 */

/** A box's edges, as `getBoundingClientRect()` gives them. */
type Edges = { left: number; right: number; top: number };

/** Sub-pixel rounding between two boxes laid out by the same engine is no overlap. */
const ROUNDING = 0.5;

/**
 * How high above the floor the highest of `headers` that shares columns
 * with `input` reaches, in px; 0 when none does. A header is drawn only
 * inside its rail, which folds to nothing while a wide card takes the room.
 */
export function headersReach(
  input: Edges,
  headers: readonly { header: Edges; rail: Edges }[],
  floor: number,
): number {
  let top = floor;
  for (const { header, rail } of headers) {
    const left = Math.max(input.left, header.left, rail.left);
    const right = Math.min(input.right, header.right, rail.right);
    if (right - left > ROUNDING) top = Math.min(top, header.top);
  }
  return Math.max(0, floor - top);
}

/** The air the input keeps from a rail's columns before that rail ends above it (`--space-4`). */
const RAIL_AIR = 16;

/**
 * Whether `input` shares `rail`'s columns, with `RAIL_AIR` to spare on
 * either side. A folded rail is drawn nowhere, so it shares nothing.
 */
function sharesColumns(
  input: Pick<Edges, "left" | "right">,
  rail: Pick<Edges, "left" | "right">,
): boolean {
  return (
    rail.right - rail.left > ROUNDING &&
    input.left < rail.right + RAIL_AIR &&
    input.right > rail.left - RAIL_AIR
  );
}

/**
 * A rail's expanded panels, what has the input to clear when it shares their
 * columns. A held one still counts (`data-side-panel-held`: open at the
 * rail's full height, folded only to clear the input, by the lift or the
 * header-only fallback): dropping the mark for that fold would bring the
 * panel back, and the two would take turns. One too tall even there, or that
 * left its rail, does not.
 */
const EXPANDED_PANEL =
  ":scope > [data-side-panel]:not([data-side-panel-off-rail]):is(:not([data-side-panel-collapsed], [hidden]), [data-side-panel-held])";

/**
 * How many headers the room ladder (plugins/Rail.tsx), run over the rail's
 * whole height, leaves at its foot (`FOOT_COUNT`) and, folded to headers
 * only, on all of it (`HEADER_COUNT`), More included. Neither depends on
 * what this hook decides.
 */
export const FOOT_COUNT = "data-rail-foot";
export const HEADER_COUNT = "data-rail-headers";

/**
 * Whether `rail`, ended above a one-line input that stands on `stacked`
 * headers with its notices under it, as `--prompt-floor` puts it, could
 * still show a header for each of its panels. Lifting one that
 * could not would send panels into More with no room to bring any back.
 * The typed draft is left out: counting it would let the answer undo itself.
 */
function liftedRoomShowsHeaders(rail: HTMLElement, stacked: number): boolean {
  const probe = document.createElement("div");
  const gap = Number.parseFloat(getComputedStyle(rail).rowGap) || 0;
  // Outside the rail, whose children these observers watch.
  document.body.append(probe);
  const px = (value: string) => {
    probe.style.cssText = `position:absolute;visibility:hidden;height:${value}`;
    return probe.getBoundingClientRect().height;
  };
  const header = px("var(--rail-header-height)");
  const stack = (count: number) => Math.max(0, count * (header + gap) - gap);
  const standsOn = stacked === 0 ? 0 : stack(stacked) + px("var(--space-4)");
  const taken = px(
    `calc(var(--space-8) + max(var(--prompt-floor-base), calc(${standsOn}px + var(--prompt-notices))) + var(--prompt-height) + 108px + var(--space-4))`,
  );
  probe.remove();
  const slot = rail.querySelector<HTMLElement>("[data-create-panel-slot]:not([hidden])");
  const panels = rail.querySelectorAll(
    ":scope > [data-side-panel]:not([data-side-panel-off-rail])",
  ).length;
  const need = stack(panels) + (slot ? slot.offsetHeight + gap : 0);
  return (rail.parentElement?.clientHeight ?? 0) - taken >= need;
}

/** A rail's panels in its top group, on the rail. */
const TOP_PANEL =
  ':scope > [data-side-panel][data-side-panel-placement-y="top"]:not([data-side-panel-off-rail])';

/**
 * Whether `rail`'s top headers end above a one-line input standing on
 * `stacked` headers with the notices under it, as `--prompt-floor` puts it.
 * Like `liftedRoomShowsHeaders` it reads counts, never where the headers are
 * drawn now, so stacking them at the foot cannot undo the answer.
 */
function topHeadersClear(rail: HTMLElement, stacked: number): boolean {
  const top = rail.querySelectorAll(TOP_PANEL).length;
  if (top === 0) return true;
  const probe = document.createElement("div");
  const gap = Number.parseFloat(getComputedStyle(rail).rowGap) || 0;
  document.body.append(probe);
  const px = (value: string) => {
    probe.style.cssText = `position:absolute;visibility:hidden;height:${value}`;
    return probe.getBoundingClientRect().height;
  };
  const header = px("var(--rail-header-height)");
  const stack = (count: number) => Math.max(0, count * (header + gap) - gap);
  const own = Number(rail.getAttribute(FOOT_COUNT)) || 0;
  const under = Math.max(stacked, own);
  const standsOn = under === 0 ? 0 : stack(under) + px("var(--space-4)");
  const below = px(
    `calc(max(var(--prompt-floor-base), calc(${standsOn}px + var(--prompt-notices))) + var(--prompt-height) + var(--space-4))`,
  );
  const above = px("var(--space-8)");
  probe.remove();
  const slot = rail.querySelector<HTMLElement>("[data-create-panel-slot]:not([hidden])");
  const reach = above + (slot ? slot.offsetHeight + gap : 0) + stack(top);
  return (rail.parentElement?.clientHeight ?? 0) - below >= reach;
}

/**
 * Whether `input` is drawn over the headers on `rail`: the rail inside its
 * padding, without the air a lift keeps.
 */
function overHeaders(input: Pick<Edges, "left" | "right">, rail: HTMLElement): boolean {
  const box = rail.getBoundingClientRect();
  const style = getComputedStyle(rail);
  const left = Math.max(input.left, box.left + (Number.parseFloat(style.paddingLeft) || 0));
  const right = Math.min(input.right, box.right - (Number.parseFloat(style.paddingRight) || 0));
  return right - left > ROUNDING;
}

/**
 * Which of the `wanted` rails have no room for their headers above `input`,
 * and which of the `crowded` rails would have the input and its notices
 * drawn over their top headers. A rail drawn as headers only puts all of
 * them under the input, which can only take room from another, so each pass
 * adds rails and none leaves.
 */
function railsWithoutRoom(
  input: Pick<Edges, "left" | "right">,
  rails: readonly HTMLElement[],
  wanted: ReadonlySet<HTMLElement>,
  crowded: ReadonlySet<HTMLElement>,
  cardUp: boolean,
): ReadonlySet<HTMLElement> {
  const without = new Set<HTMLElement>();
  const stacked = (rail: HTMLElement) =>
    Math.max(
      0,
      ...rails
        .filter((other) => other !== rail && overHeaders(input, other))
        .map((other) => Number(other.getAttribute(without.has(other) ? HEADER_COUNT : FOOT_COUNT))),
    );
  for (let added = true; added; ) {
    added = false;
    for (const rail of wanted) {
      if (without.has(rail) || liftedRoomShowsHeaders(rail, cardUp ? 0 : stacked(rail))) continue;
      without.add(rail);
      added = true;
    }
    for (const rail of crowded) {
      if (without.has(rail) || topHeadersClear(rail, stacked(rail))) continue;
      without.add(rail);
      added = true;
    }
  }
  return without;
}

/** Set on a rail that ends above the input (design/styles.css). */
export const LIFTED = "data-rail-lifted";

/**
 * Set on a rail whose columns the input shares while notices hang under it:
 * their height in px. The room ladder (plugins/Rail.tsx) keeps that and a
 * one-line input free above the rail's foot headers, gathering headers that
 * no longer fit into More, so the notices never cover a header nor push the
 * input under the top bar. With no notice the rail has no mark and is laid
 * out as on a window without one.
 */
export const UNDER_INPUT = "data-rail-under-input";

/**
 * Set instead on a rail that should end above the input and has no room there
 * for its headers, or, while notices show, on one whose top headers the input
 * and its notices would cover: it keeps the window's height with its panels
 * folded to their headers (plugins/Rail.tsx), which the input stands on.
 */
export const HEADERS_ONLY = "data-rail-headers-only";

/**
 * The headers an input can come down onto: collapsed panels at the foot of
 * a rail that does not already end above it, and every header of a rail drawn
 * as headers only, which stacks them all there (design/styles.css).
 */
const FOOT_HEADERS = [
  `[data-rail]:not([${LIFTED}]) > :is([data-side-panel][data-side-panel-collapsed][data-side-panel-placement-y="bottom"], [data-rail-more]):not([hidden])`,
  `[data-rail][${HEADERS_ONLY}] > [data-side-panel][data-side-panel-collapsed]:not([hidden])`,
].join(", ");

/** Set on the document while the input's foot would stand on those headers. */
const ON_PANELS = "data-prompt-on-panels";

function readPx(styles: CSSStyleDeclaration, name: string): number {
  const value = Number.parseFloat(styles.getPropertyValue(name));
  return Number.isFinite(value) ? value : 0;
}

/**
 * Publishes what the input's foot stands on: the notices' height under it
 * as `--prompt-notices`, how high the collapsed headers it shares columns
 * with reach as `--prompt-panels`, and whether they reach the foot the
 * window and the notices give, or the notices hanging under it
 * (`data-prompt-on-panels`). Returns how
 * far the headers lift the foot now, which the composer's growth gives up
 * so its top stays clear of the Firstmate's frame. It also marks each rail
 * with an expanded or held panel whose columns the input shares and room
 * above it for its headers (`data-rail-lifted`), or without that room
 * `data-rail-headers-only`.
 *
 * A header that steps aside while a card is up keeps its box, so what this
 * reads never depends on what it decided, and the two cannot take turns.
 * A rail's mark reads columns, which ending above the input leaves alone,
 * and which panels fit down to the window's bottom, which the room it takes
 * does not change (docs/renderer.md, "Expanded panels beside the input").
 */
export function usePromptFoot(
  dockRef: RefObject<HTMLElement | null>,
  noticesRef: RefObject<HTMLElement | null>,
): number {
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const dock = dockRef.current;
    const notices = noticesRef.current;
    if (!dock || !notices) return;
    const root = document.documentElement;
    const rails = [...document.querySelectorAll<HTMLElement>("[data-rail]")];
    const publish = () => {
      const height = notices.childElementCount > 0 ? notices.getBoundingClientRect().height : 0;
      root.style.setProperty("--prompt-notices", `${height}px`);
      const input = dock.getBoundingClientRect();
      const under = String(Math.ceil(height));
      for (const rail of rails) {
        const shares = height > 0 && sharesColumns(input, rail.getBoundingClientRect());
        if (!shares) rail.removeAttribute(UNDER_INPUT);
        else if (rail.getAttribute(UNDER_INPUT) !== under) rail.setAttribute(UNDER_INPUT, under);
      }
      const wanted = new Set(
        rails.filter(
          (rail) =>
            sharesColumns(input, rail.getBoundingClientRect()) &&
            rail.querySelector(EXPANDED_PANEL) !== null,
        ),
      );
      const cardUp = root.hasAttribute("data-card-stack-open");
      // Only while notices show, and never under a card, which keeps the
      // foot at its base: there the input stands where it does on a window
      // without them.
      const crowded = new Set(
        height > 0 && !cardUp
          ? rails.filter(
              (rail) =>
                !wanted.has(rail) &&
                rail.querySelector(TOP_PANEL) !== null &&
                overHeaders(input, rail),
            )
          : [],
      );
      const without = railsWithoutRoom(input, rails, wanted, crowded, cardUp);
      for (const rail of rails) {
        rail.toggleAttribute(LIFTED, wanted.has(rail) && !without.has(rail));
        rail.toggleAttribute(HEADERS_ONLY, without.has(rail));
      }
      const headers = [...document.querySelectorAll<HTMLElement>(FOOT_HEADERS)].flatMap((header) =>
        header.parentElement
          ? [
              {
                header: header.getBoundingClientRect(),
                rail: header.parentElement.getBoundingClientRect(),
              },
            ]
          : [],
      );
      const reach = headersReach(input, headers, window.innerHeight);
      root.style.setProperty("--prompt-panels", `${reach}px`);
      const styles = getComputedStyle(root);
      const base = readPx(styles, "--prompt-floor-base");
      root.toggleAttribute(ON_PANELS, reach + height > base + ROUNDING);
      const next = Math.max(0, readPx(styles, "--prompt-floor") - base);
      setLift((held) => (Math.abs(held - next) < ROUNDING ? held : next));
    };
    // A rail folding, a panel collapsing or the window changing changes a
    // box's size; a panel coming or going, or moving on its rail, changes
    // the rail's children or the panel's own attributes; a card coming up
    // or the last one going changes where the foot stands. A window only
    // narrowed moves the input across the rails without resizing either.
    const sizes = new ResizeObserver(publish);
    const changes = new MutationObserver(() => {
      watch();
      publish();
    });
    const watch = () => {
      for (const rail of rails)
        changes.observe(rail, { childList: true, attributeFilter: [FOOT_COUNT, HEADER_COUNT] });
      for (const panel of document.querySelectorAll("[data-rail] > *")) {
        sizes.observe(panel);
        changes.observe(panel, {
          attributeFilter: [
            "hidden",
            "data-side-panel-collapsed",
            "data-side-panel-folded",
            "data-side-panel-held",
            "data-side-panel-off-rail",
            "data-side-panel-placement-y",
          ],
        });
      }
    };
    for (const box of [dock, notices, ...rails]) sizes.observe(box);
    changes.observe(root, { attributeFilter: ["data-card-stack-open"] });
    watch();
    window.addEventListener("resize", publish);
    return () => {
      sizes.disconnect();
      changes.disconnect();
      window.removeEventListener("resize", publish);
      root.style.removeProperty("--prompt-notices");
      root.style.removeProperty("--prompt-panels");
      root.removeAttribute(ON_PANELS);
      for (const rail of rails) {
        rail.removeAttribute(LIFTED);
        rail.removeAttribute(HEADERS_ONLY);
        rail.removeAttribute(UNDER_INPUT);
      }
    };
  }, [dockRef, noticesRef]);
  return lift;
}
