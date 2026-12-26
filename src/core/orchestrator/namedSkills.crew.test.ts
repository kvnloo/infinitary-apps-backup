import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { conversationRestartWake } from "./turnWakes";
import { renderWake } from "./wakes";

// Intent: issue 1387. A crewmate runs a skill kept for the user alone when
// the captain names it: a Crewmate tab line `/deploy staging` or
// `$deploy $release-notes` carries each SKILL.md whole into the crewmate's
// next turn, a task started from their typed `/deploy` carries it in its
// first prompt, and a rebuilt conversation is served those skills again.

fakeCrewTimersEachTest();

// User-only skills as Claude Code's skills documentation writes them.
const DEPLOY = `---
name: deploy
description: Deploy the application to production
disable-model-invocation: true
---

Deploy $ARGUMENTS to production:

1. Run the test suite
2. Build the application
3. Push to the deployment target
`;
const RELEASE_NOTES = `---
name: release-notes
description: Write the release note for the current branch
disable-model-invocation: true
---

Read the branch's commits and write one release note in release-notes/changes/.
`;

/** A harness whose task working copies hold the deploy and release-notes skills. */
function withSkills() {
  const crewmate = fakeCrewmate();
  const h = setup(crewmate);
  const created = vi.mocked(h.workspace.createTaskWorktree);
  const make = created.getMockImplementation();
  if (!make) throw new Error("The harness's working copy stand-in has no implementation.");
  created.mockImplementation(async (...args) => {
    const worktree = await make(...args);
    for (const [name, text] of [
      ["deploy", DEPLOY],
      ["release-notes", RELEASE_NOTES],
    ] as const) {
      const dir = join(worktree.cwd, ".claude", "skills", name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "SKILL.md"), text);
    }
    return worktree;
  });
  return { crewmate, h };
}

/** Everything the crewmate was handed: its prompts and its steers. */
function served(crewmate: ReturnType<typeof fakeCrewmate>): string {
  return [
    ...crewmate.promptCalls,
    ...crewmate.steer.mock.calls.map((call) => String(call[0])),
  ].join("\n");
}

describe("skills the captain names reach the crewmate (issue 1387)", () => {
  it("serves a /name Crewmate tab line's skill with its arguments", async () => {
    const { crewmate, h } = withSkills();
    const { taskId } = await h.supervisor.intake.commission({
      title: "Ship the release",
      intent: intentOf("Ship the release"),
    });
    await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
    expect(served(crewmate)).not.toContain("<named_skill");
    expect(await h.supervisor.steer.steerFromCrewmateTab(taskId, "/deploy staging")).toEqual({
      ok: true,
    });
    await vi.waitFor(() => expect(served(crewmate)).toContain('<named_skill name="deploy"'));
    expect(served(crewmate)).toContain("Deploy staging to production:");
    await h.supervisor.sessions.interruptCrewmate(taskId, "cancel");
    await tick();
  });

  it("serves every $name of a Crewmate tab line, and says which it could not", async () => {
    const { crewmate, h } = withSkills();
    const { taskId } = await h.supervisor.intake.commission({
      title: "Ship the release",
      intent: intentOf("Ship the release"),
    });
    await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
    await h.supervisor.steer.steerFromCrewmateTab(taskId, "$deploy $release-notes $lint");
    await vi.waitFor(() => expect(served(crewmate)).toContain('<named_skill name="release-notes"'));
    expect(served(crewmate)).toContain('<named_skill name="deploy"');
    expect(served(crewmate)).toContain(
      "The captain also named the skill lint, which is not served",
    );
    await h.supervisor.sessions.interruptCrewmate(taskId, "cancel");
    await tick();
  });

  it("serves the skills a task's ask kept in its first prompt", async () => {
    const { crewmate, h } = withSkills();
    await h.supervisor.intake.commission({
      title: "Ship the release",
      intent: {
        ...intentOf("/deploy staging"),
        skills: [{ name: "deploy", arguments: "staging" }],
      },
    });
    await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
    expect(crewmate.promptCalls[0]).toContain('<named_skill name="deploy"');
    expect(crewmate.promptCalls[0]).toContain("Deploy staging to production:");
  });

  it("serves a rebuilt conversation the skills the Crewmate tab named", async () => {
    const { crewmate, h } = withSkills();
    const { taskId } = await h.supervisor.intake.commission({
      title: "Ship the release",
      intent: intentOf("Ship the release"),
    });
    await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
    expect(await h.supervisor.steer.steerFromCrewmateTab(taskId, "$release-notes")).toEqual({
      ok: true,
    });
    await vi.waitFor(() => expect(served(crewmate)).toContain('<named_skill name="release-notes"'));
    expect(h.tasks.get(taskId)?.intent?.skills).toEqual([{ name: "release-notes", tab: true }]);
    // The turn a replacing conversation opens on serves its restart row as
    // every turn is composed (`CrewSessions.withStandingNow`).
    const restart = conversationRestartWake({
      restart: { from: "earlier-conversation", changed: "context" },
      taskKey: "INF-1",
    });
    const [row] = h.supervisor.sessions.withStandingNow(taskId, [restart]);
    if (!row) throw new Error("The restart row was not served.");
    expect(renderWake(row)).toContain('<named_skill name="release-notes"');
    expect(renderWake(row)).toContain("Read the branch's commits and write one release note");
    await h.supervisor.sessions.interruptCrewmate(taskId, "cancel");
    await tick();
  });
});
