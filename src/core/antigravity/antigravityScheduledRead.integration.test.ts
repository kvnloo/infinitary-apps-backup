import { describe, expect, test, vi } from "vitest";
import { SAVED_ID, savedAccountVault } from "../../../tests/helpers/antigravitySavedAccount";
import { freshDatabase as openInMemoryDatabase } from "../../../tests/helpers/database";
import { deferred } from "../../../tests/helpers/deferred";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { buildModelsCatalog } from "../quota/catalog";
import { PushedQuotaStore } from "../quota/pushedQuota";
import { QuotaService } from "../quota/quotaService";
import { AntigravityHome } from "./antigravityHome";
import type { UsageRead } from "./antigravityUsage";

describe("the Antigravity allowance on the quota schedule", () => {
  // Intent: issue 855 - the allowance is read when the quota schedule asks, as
  // Claude's and Codex's are, with no turn and no press.
  test("is read for the active account when the home's quota service starts its schedule", async () => {
    const vault = savedAccountVault();
    await vault.status(SAVED_ID);
    const reads: (string | undefined)[] = [];
    const home = new AntigravityHome({
      readUsage: async (account): Promise<UsageRead> => {
        reads.push(account?.id);
        return { status: "unreadable", detail: "not read here" };
      },
    });
    const quota = new QuotaService({
      refresh: async () => {
        throw new Error("no sensor here");
      },
      db: openInMemoryDatabase(),
      broadcast: () => {},
    });
    home.connect(vault, new PushedQuotaStore(), quota, () => {}, {
      served: { refresh: async () => undefined },
      accountsDir: scratchDir("infinitary-vault-"),
    });

    await quota.refresh("startup").catch(() => undefined);
    await vi.waitFor(() => expect(reads).toEqual([SAVED_ID]));

    await quota.refresh("demand").catch(() => undefined);
    await quota.refresh("interval").catch(() => undefined);
    // The second scheduled ask comes within five minutes of the first read.
    expect(reads).toEqual([SAVED_ID]);
  });
});

/** Lets every step already able to run do so; a held read or check stays held. */
const settleSteps = () => new Promise<void>((resolve) => setImmediate(resolve));

// Intent: the maintainers' review of #1898 - agy renews its one sign-in token
// in any run, and two runs renewing at once can lose it (#1789), so the
// schedule's read and the offer check never run together.
describe("the schedule's read and the offer check", () => {
  async function world() {
    const vault = savedAccountVault();
    await vault.status(SAVED_ID);
    const runs: string[] = [];
    const read = deferred<void>();
    const check = deferred<void>();
    const home = new AntigravityHome({
      readUsage: async (): Promise<UsageRead> => {
        runs.push("read starts");
        await read.promise;
        runs.push("read ends");
        return { status: "unreadable", detail: "not read here" };
      },
    });
    vi.spyOn(home.backend, "checkOffers").mockImplementation(async () => {
      runs.push("check starts");
      await check.promise;
      runs.push("check ends");
      return { outcome: "skipped", why: "missing" };
    });
    home.connect(
      vault,
      new PushedQuotaStore(),
      { latest: () => undefined, refresh: async () => undefined },
      () => {},
      { served: { refresh: async () => undefined }, accountsDir: scratchDir("infinitary-vault-") },
    );
    await home.settled();
    return { home, runs, read, check };
  }

  test("starts the read only once a running offer check has ended", async () => {
    const { home, runs, read, check } = await world();
    const checking = home.checkOffers();
    await vi.waitFor(() => expect(runs).toEqual(["check starts"]));

    home.scheduled();
    await settleSteps();
    expect(runs).toEqual(["check starts"]);

    // The waiting run starts before any later event can ask for another one.
    check.resolve();
    await settleSteps();
    expect(runs).toEqual(["check starts", "check ends", "read starts"]);
    read.resolve();
    await checking;
  });

  test.each([
    ["the background check", (home: AntigravityHome) => home.checkOffers()],
    ["Check for new models", (home: AntigravityHome) => home.checkAccount(SAVED_ID)],
  ])("starts %s only once a running read has ended", async (_name, ask) => {
    const { home, runs, read, check } = await world();
    home.scheduled();
    await vi.waitFor(() => expect(runs).toEqual(["read starts"]));

    const checking = ask(home);
    await settleSteps();
    expect(runs).toEqual(["read starts"]);

    read.resolve();
    await settleSteps();
    expect(runs).toEqual(["read starts", "read ends", "check starts"]);
    check.resolve();
    await checking;
    expect(runs).toEqual(["read starts", "read ends", "check starts", "check ends"]);
  });
});

// Intent: the maintainers' review of #1898 - the schedule has just asked every
// other provider, so showing the read it started asks none of them again.
describe("showing the schedule's read", () => {
  test("shows the reading on the home without asking the other providers again", async () => {
    const vault = savedAccountVault();
    await vault.status(SAVED_ID);
    const read = deferred<void>();
    const home = new AntigravityHome({
      readUsage: async (): Promise<UsageRead> => {
        await read.promise;
        return {
          status: "ok",
          windows: [{ windowId: "model:gemini:7d", utilization: 0.25, at: 1_800_000_000_000 }],
        };
      },
    });
    const sensor = vi.fn(async () => {
      const snapshot = {
        generatedAt: "2027-01-15T08:00:00Z",
        fetchedAt: 1_800_000_000_000,
        providers: [],
      };
      return { snapshot, catalog: buildModelsCatalog([], [], snapshot.generatedAt) };
    });
    const quota = new QuotaService({
      refresh: sensor,
      db: openInMemoryDatabase(),
      broadcast: () => {},
    });
    home.connect(vault, new PushedQuotaStore(), quota, () => {}, {
      served: { refresh: async () => undefined },
      accountsDir: scratchDir("infinitary-vault-"),
    });

    await quota.refresh("interval");
    read.resolve();

    await vi.waitFor(() =>
      expect(quota.latest()?.providers).toMatchObject([
        { accountId: SAVED_ID, windows: [{ percentRemaining: 75 }] },
      ]),
    );
    await settleSteps();
    expect(sensor).toHaveBeenCalledTimes(1);
  });

  // Intent: the review of #1898 - a press can keep a newer reading while the
  // scheduled one waits for the other providers to be shown.
  test("keeps a newer reading taken while the scheduled one waited", async () => {
    const vault = savedAccountVault();
    await vault.status(SAVED_ID);
    const sensed = deferred<void>();
    const reading = (utilization: number, at: number) => ({
      windowId: "model:gemini:7d",
      utilization,
      at,
    });
    const home = new AntigravityHome({
      readUsage: async (): Promise<UsageRead> => ({
        status: "ok",
        windows: [reading(0.25, 1_800_000_000_000)],
      }),
    });
    const pushed = new PushedQuotaStore();
    const quota = new QuotaService({
      refresh: async () => {
        await sensed.promise;
        const generatedAt = "2027-01-15T08:00:00Z";
        return {
          snapshot: {
            generatedAt,
            fetchedAt: 1_800_000_000_000,
            providers: [],
          },
          catalog: buildModelsCatalog([], [], generatedAt),
        };
      },
      db: openInMemoryDatabase(),
      broadcast: () => {},
    });
    home.connect(vault, pushed, quota, () => {}, {
      served: { refresh: async () => undefined },
      accountsDir: scratchDir("infinitary-vault-"),
    });

    const refreshing = quota.refresh("interval");
    await vi.waitFor(() => expect(pushed.windowsFor(SAVED_ID)).toHaveLength(1));
    await settleSteps();
    pushed.replace(SAVED_ID, [reading(0.6, 1_800_000_060_000)]);
    sensed.resolve();
    await refreshing;
    await settleSteps();

    expect(quota.latest()?.providers).toMatchObject([
      { accountId: SAVED_ID, windows: [{ percentRemaining: 40 }] },
    ]);
  });
});
