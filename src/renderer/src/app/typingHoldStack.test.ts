import type { Card } from "@shared/cards";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { takeCharacterNotice } from "../character/emoteSignal";
import { shownEntry, stackOf } from "./stack";
import { useShellStore } from "./store";
import { card, DECIDE, resetShell } from "./storeTestKit";

/**
 * Whether the person is typing in the window, as `typingHold.ts` reads it
 * from focus and input events, which a unit test has no page for; its own
 * reading is the typing-hold journey's (tests/e2e/typing-hold.spec.ts).
 */
const typing = vi.hoisted(() => ({ now: false, inShownCard: false, watched: 0 }));
vi.mock("./typingHold", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./typingHold")>()),
  typingInWindow: () => typing.now,
  watchTypingHold: () => {
    typing.watched += 1;
  },
}));
/** Whether that typing is in the shown card's own field, which `typingInCard.ts` reads from focus. */
vi.mock("./typingInCard", () => ({ typingInShownCard: () => typing.inShownCard }));

const ready = (id: string, overrides: Partial<Card> = {}) =>
  card({ id, status: "ready", actions: DECIDE, body: id, ...overrides });
const state = () => useShellStore.getState();
const stackIds = () => stackOf(state()).map((entry) => entry.id);
const shownId = () => shownEntry(state())?.id;

const reset = () => {
  typing.now = false;
  typing.inShownCard = false;
  typing.watched = 0;
  takeCharacterNotice();
  vi.unstubAllGlobals();
  resetShell();
};
beforeEach(reset);
afterEach(reset);

// Issue #1801: while the person types "anywhere in Infinitary, including the
// main message box, no new card comes to the front until they send or stop
// typing".
describe("a card that would take the stage waits while the person types (docs/typing-hold.md)", () => {
  it("holds a card arriving on an empty stage, and shows it once typing stops", () => {
    state().applyCards([]);
    typing.now = true;
    state().applyCards([ready("arrival")]);
    expect(stackIds()).toEqual([]);
    expect(state().typingHeldCardIds).toEqual(["arrival"]);
    expect(typing.watched).toBe(1);

    typing.now = false;
    state().releaseTypingHold();
    expect(stackIds()).toEqual(["arrival"]);
    expect(shownId()).toBe("arrival");
    expect(state().typingHeldCardIds).toEqual([]);
  });

  it("holds a declared continuity card behind the shown one, lets an ordinary card land behind, and brings the held card to the front once typing stops", () => {
    state().applyCards([ready("shown")]);
    typing.now = true;
    const continuity = ready("continuity", { holdsPlace: true });
    state().applyCards([ready("shown"), continuity, ready("ordinary")]);
    expect(stackIds()).toEqual(["shown", "ordinary"]);
    expect(shownId()).toBe("shown");
    expect(state().typingHeldCardIds).toEqual(["continuity"]);

    typing.now = false;
    state().releaseTypingHold();
    expect(stackIds()).toEqual(["shown", "continuity", "ordinary"]);
    expect(shownId()).toBe("continuity");
    expect(state().unreadCardIds).toEqual(["ordinary"]);
  });

  // docs/card-authoring.md, "Declared continuity": a declared card arriving
  // while the person types in the shown card waits as new, one page away.
  it("lets a declared card arriving while the person types in the shown card wait as new, and leaves it there once typing stops", () => {
    state().applyCards([ready("shown")]);
    typing.now = true;
    typing.inShownCard = true;
    const continuity = ready("continuity", { holdsPlace: true });
    state().applyCards([ready("shown"), continuity]);
    expect(stackIds()).toEqual(["shown", "continuity"]);
    expect(state().typingHeldCardIds).toEqual([]);

    typing.now = false;
    typing.inShownCard = false;
    state().releaseTypingHold();
    expect(shownId()).toBe("shown");
    expect(state().unreadCardIds).toEqual(["continuity"]);
  });

  it("leaves a declared card held while typing elsewhere waiting as new when typing stops with focus in the shown card", () => {
    state().applyCards([ready("shown")]);
    typing.now = true;
    const continuity = ready("continuity", { holdsPlace: true });
    state().applyCards([ready("shown"), continuity]);
    expect(state().typingHeldCardIds).toEqual(["continuity"]);

    typing.now = false;
    typing.inShownCard = true;
    state().releaseTypingHold();
    expect(stackIds()).toEqual(["shown", "continuity"]);
    expect(shownId()).toBe("shown");
    expect(state().unreadCardIds).toEqual(["continuity"]);
  });

  it("brings the cards put aside back at once when the person asks while typing, and holds one arriving again later", async () => {
    let owned: Card[] = [ready("first", { minimized: true }), ready("second", { minimized: true })];
    const minimize = vi.fn(async (id: string) => {
      owned = owned.map((item) => (item.id === id ? { ...item, minimized: undefined } : item));
      state().applyCards(owned);
      return { ok: true as const };
    });
    vi.stubGlobal("window", { infinitary: { cards: { minimize, list: async () => owned } } });
    state().applyCards(owned);
    expect(stackIds()).toEqual([]);

    typing.now = true;
    state().bringBackEveryCard();
    await vi.waitFor(() => expect(stackIds()).toEqual(["first", "second"]));
    expect(state().typingHeldCardIds).toEqual([]);
    expect(shownId()).toBe("first");

    state().applyCards([]);
    state().applyCards([ready("second")]);
    expect(stackIds()).toEqual([]);
    expect(state().typingHeldCardIds).toEqual(["second"]);
  });

  it("lets a held card the person points at come at once, and holds it arriving again later", () => {
    state().applyCards([]);
    typing.now = true;
    state().applyCards([ready("arrival")]);
    expect(state().typingHeldCardIds).toEqual(["arrival"]);
    expect(state().focusCard("arrival")).toBe(true);
    expect(stackIds()).toEqual(["arrival"]);
    expect(state().typingHeldCardIds).toEqual([]);

    state().applyCards([]);
    state().applyCards([ready("arrival")]);
    expect(stackIds()).toEqual([]);
    expect(state().typingHeldCardIds).toEqual(["arrival"]);
  });

  it("forgets a held card that leaves before typing stops", () => {
    state().applyCards([]);
    typing.now = true;
    state().applyCards([ready("arrival")]);
    expect(state().typingHeldCardIds).toEqual(["arrival"]);
    state().applyCards([]);
    expect(state().typingHeldCardIds).toEqual([]);
  });
});

/**
 * The rule issue #1801 sets for typing, checked over every order of events
 * up to a bound rather than by examples (docs/typing-hold.md): while the
 * person types, an arriving card never changes which card is shown; once
 * typing stops, every open card is on the stack, and a card that would have
 * come to the front as it arrived comes then: a declared one takes the
 * stage, and on an empty stage one of the held cards comes up.
 *
 * Every sequence of up to `DEPTH` events from `EVENTS` runs on the real store after
 * each of `STARTS`, three cards in play, one declared to take the stage.
 * The person types outside the shown card throughout.
 */
describe("the typing hold over every order of events (bounded check)", () => {
  const DEPTH = 4;
  const CARDS = {
    a: ready("a"),
    b: ready("b"),
    c: ready("c", { holdsPlace: true }),
  } as const;
  type Id = keyof typeof CARDS;
  const IDS = Object.keys(CARDS) as Id[];
  type Event = { kind: "arrive" | "leave" | "point"; id: Id } | { kind: "typing" | "next" };
  const EVENTS: Event[] = [
    ...IDS.flatMap((id) =>
      (["arrive", "leave", "point"] as const).map((kind) => ({ kind, id }) as Event),
    ),
    { kind: "typing" },
    { kind: "next" },
  ];
  const describeEvent = (event: Event) =>
    "id" in event ? `${event.kind} ${event.id}` : event.kind;
  /**
   * The events each sequence follows, checked as it is: none, one card
   * shown, one held as it arrived on an empty stage while the person types,
   * and a declared card held behind a shown one, so the sequences reach
   * further where the typing hold has something to hold.
   */
  const STARTS: Event[][] = [
    [],
    [{ kind: "arrive", id: "a" }],
    [{ kind: "typing" }, { kind: "arrive", id: "a" }],
    [{ kind: "arrive", id: "a" }, { kind: "typing" }, { kind: "arrive", id: "c" }],
  ];

  /** Runs one sequence after its start, returning what broke a rule, if anything did. */
  function run(start: Event[], following: Event[]): string | undefined {
    reset();
    const sequence = [...start, ...following];
    let open: Id[] = [];
    state().applyCards([]);
    // Cards that arrived while the person typed where they would have come to the front.
    let pending: Id[] = [];
    for (const [step, event] of sequence.entries()) {
      const shownBefore = shownId();
      const stackBefore = stackIds();
      const typingBefore = typing.now;
      switch (event.kind) {
        case "arrive":
          if (
            !open.includes(event.id) &&
            typing.now &&
            (stackBefore.length === 0 || CARDS[event.id].holdsPlace === true)
          )
            pending = [...pending, event.id];
          if (!open.includes(event.id)) open = [...open, event.id];
          state().applyCards(open.map((id) => CARDS[id]));
          break;
        case "leave":
          open = open.filter((id) => id !== event.id);
          pending = pending.filter((id) => id !== event.id);
          state().applyCards(open.map((id) => CARDS[id]));
          break;
        case "point":
          if (state().focusCard(event.id)) pending = pending.filter((id) => id !== event.id);
          break;
        case "typing":
          typing.now = !typing.now;
          if (!typing.now) state().releaseTypingHold();
          break;
        case "next":
          state().nextCard();
          break;
      }
      const where = `after ${sequence
        .slice(0, step + 1)
        .map(describeEvent)
        .join(", ")}`;
      const stack = stackIds();
      if (event.kind === "arrive" && typingBefore && shownId() !== shownBefore)
        return `${where}: an arrival while typing showed ${shownId()} in place of ${shownBefore}`;
      if (event.kind === "typing" && !typing.now) {
        const due = pending.filter((id) => open.includes(id));
        pending = [];
        if (open.some((id) => !stack.includes(id)))
          return `${where}: typing stopped and ${open.filter((id) => !stack.includes(id)).join(", ")} stayed held`;
        const declared = due.find((id) => CARDS[id].holdsPlace === true);
        if (declared !== undefined && shownId() !== declared)
          return `${where}: typing stopped and ${declared} stayed behind ${shownId()}`;
        if (due.length > 0 && stackBefore.length === 0 && !due.includes(shownId() as Id))
          return `${where}: typing stopped on an empty stage and ${shownId()} came up in place of ${due.join(" or ")}`;
      }
    }
    return undefined;
  }

  it(`holds for every sequence of up to ${DEPTH} events after each start`, {
    timeout: 60_000,
  }, () => {
    const total = STARTS.length * EVENTS.length ** DEPTH;
    let ran = 0;
    let broken: string | undefined;
    for (const start of STARTS) {
      for (let n = 0; n < EVENTS.length ** DEPTH && !broken; n++) {
        const sequence: Event[] = [];
        for (let rest = n, i = 0; i < DEPTH; i++, rest = Math.floor(rest / EVENTS.length)) {
          sequence.push(EVENTS[rest % EVENTS.length] as Event);
        }
        broken = run(start, sequence);
        ran++;
      }
    }
    expect(broken).toBeUndefined();
    expect(ran).toBe(total);
  });
});
