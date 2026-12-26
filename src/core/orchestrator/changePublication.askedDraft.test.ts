import { describe, expect, it, vi } from "vitest";
import {
  approvePrerequisitePublication,
  noSurfaceProof,
} from "../../../tests/helpers/liveValidation";
import { FakeForge, insertDirectPrTask, setup } from "../../../tests/helpers/prCiHarness";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import { type ForgeChange, ForgeError, ForgeWriteError } from "../forge";
import { git } from "../workspace/git";
import { DRAFT_OPEN_WORDS } from "./changePublication";

// This file chains real git and is not about the utility-QoS clamp (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

// The ask: a contribution task opens its upstream pull request from the fork
// as a draft when the person asks for one, the app never marks it ready on
// its own, and the crewmate marks it ready once the person authorizes that.
describe("an upstream contribution asked for as a draft", () => {
  class DraftForge extends FakeForge {
    override async openChange(input: Parameters<FakeForge["openChange"]>[0]) {
      const change = await super.openChange(input);
      this.change = { ...change, body: input.body, draft: input.draft === true };
      return this.change;
    }
  }
  const route = {
    upstream: {
      id: 101,
      fullName: "examples/project",
      origin: "https://github.com/examples/project.git",
    },
    fork: {
      id: 102,
      fullName: "contributor/project",
      origin: "https://github.com/contributor/project.git",
    },
    destination: "upstream" as const,
  };
  const openDraft: ForgeChange = {
    number: 23,
    url: "https://github.com/examples/project/pull/23",
    branch: "fm/task-ab12cd34",
    headSha: "feedbeef",
    title: "fix: keep the prompt open",
    draft: true,
  };
  const words = { title: "fix: keep the prompt open", body: "The story." };
  const ready = { title: words.title, ready: true as const };

  async function contribution(opened: ForgeChange | null, routed = true) {
    const forge = new DraftForge();
    forge.change = opened;
    const harness = setup({ forge });
    await insertDirectPrTask(harness.tasks, harness.repos, {
      shape: { kind: "fix", rigor: "reviewed", rigor_ask: "reviewed" },
    });
    if (routed) seedDelivery(harness.tasks, "ab12cd34", { contribution: route });
    return {
      ...harness,
      forge,
      open: (input: Parameters<typeof harness.service.publication.open>[1]) =>
        harness.service.publication.open("ab12cd34", input),
    };
  }
  const writes = (forge: FakeForge) =>
    forge.calls.filter((call) => /^(openChange|updateChangeBody|markReady)/.test(call));

  it("opens the contribution's new pull request as a draft and says who marks it ready", async () => {
    const { forge, open } = await contribution(null);
    const said = await open({ ...words, draft: true });
    expect(said).toContain("Opened pull request #42");
    expect(said).toContain(DRAFT_OPEN_WORDS.kept);
    expect(forge.drafts).toEqual([true]);
  });

  it("sends nothing for draft or ready where neither applies", async () => {
    const own = await contribution(openDraft, false);
    expect(await own.open({ ...words, draft: true })).toBe(DRAFT_OPEN_WORDS.contributionOnly);
    expect(await own.open(ready)).toBe(DRAFT_OPEN_WORDS.contributionOnly);

    const alreadyReady = await contribution({ ...openDraft, draft: false });
    expect(await alreadyReady.open({ ...words, draft: true })).toBe(
      DRAFT_OPEN_WORDS.alreadyReady("#23"),
    );
    expect(await alreadyReady.open(ready)).toBe(DRAFT_OPEN_WORDS.readyAlready("#23"));

    const none = await contribution(null);
    expect(await none.open(ready)).toBe(DRAFT_OPEN_WORDS.nothingOpen("fm/task-ab12cd34"));

    const draft = await contribution(openDraft);
    expect(await draft.open({ ...ready, draft: true })).toBe(DRAFT_OPEN_WORDS.readyAlone);
    expect(await draft.open({ ...ready, body: "New words." })).toBe(DRAFT_OPEN_WORDS.readyAlone);
    expect(await draft.open({ ...ready, branch: "fm/another-task" })).toBe(
      DRAFT_OPEN_WORDS.readyAlone,
    );

    for (const { forge } of [own, alreadyReady, none, draft]) expect(writes(forge)).toEqual([]);
  });

  it("marks the open draft ready when asked, leaving its words as they are", async () => {
    const { forge, open } = await contribution(openDraft);
    expect(await open(ready)).toBe(DRAFT_OPEN_WORDS.markedReady("#23"));
    expect(writes(forge)).toEqual(["markReady feedbeef"]);
    expect(forge.change?.draft).toBe(false);
  });

  // The person's standing direction: reconcile an unknown outcome before a retry, with no second effect.
  it("sends one ready request when its answer is lost, and says why when the host refuses it", async () => {
    const lost = await contribution(openDraft);
    const marking = lost.forge.markReady.bind(lost.forge);
    lost.forge.markReady = async (change, beforeSend) => {
      await marking(change, beforeSend);
      throw new ForgeError("transient", "socket hang up");
    };
    expect(await lost.open(ready)).toBe(DRAFT_OPEN_WORDS.readyUnconfirmed("#23", "socket hang up"));
    expect(await lost.open(ready)).toBe(DRAFT_OPEN_WORDS.readyAlready("#23"));
    expect(writes(lost.forge)).toEqual(["markReady feedbeef"]);

    const refused = await contribution(openDraft);
    const refusal = "GitHub refused permission to send the draft for review.";
    refused.forge.failReady = new ForgeWriteError("failed", "permission", refusal);
    expect(await refused.open(ready)).toBe(DRAFT_OPEN_WORDS.readyUnconfirmed("#23", refusal));
    expect(refused.forge.change?.draft).toBe(true);
  });

  // The reported failure: the opening's answer is lost, the repeat leaves draft
  // out, and an approved prerequisite publication's proof then passes.
  it("stays a draft once a prerequisite publication's proof passes, even when its opening answer was lost", async () => {
    const { forge, tasks, service, open } = await contribution(null);
    const task = tasks.get("ab12cd34");
    if (!task?.branch) throw new Error("The seeded task has no branch.");
    await git(task.repoDir, [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@localhost",
      "commit",
      "--allow-empty",
      "-m",
      "fix: keep the prompt open",
    ]);
    await git(task.repoDir, ["branch", task.branch]);
    const head = await git(task.repoDir, ["rev-parse", task.branch]);
    forge.opened = { ...forge.opened, headSha: head };
    seedDelivery(tasks, task.id, { reviewVerdict: "pass", reviewSha: head });
    approvePrerequisitePublication(tasks, task.id, head);
    const opening = forge.openChange.bind(forge);
    forge.openChange = async (input) => {
      await opening(input);
      throw new ForgeError("transient", "socket hang up");
    };
    expect(await open({ ...words, draft: true })).toContain("socket hang up");
    expect(await open(words)).toContain("already open");
    const permissions = tasks.get(task.id)?.delivery?.liveValidation?.permissions ?? [];
    expect(permissions).toMatchObject([{ state: "succeeded", request: { head } }]);
    seedDelivery(tasks, task.id, {
      liveValidation: { ...noSurfaceProof(head), permissions },
    });
    await service.checkTool.checkForCrew(task.id);
    expect(await open(words)).toContain(DRAFT_OPEN_WORDS.kept);
    expect(forge.calls.filter((call) => call.startsWith("markReady"))).toEqual([]);
    expect(forge.change?.draft).toBe(true);
  });
});
