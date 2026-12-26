import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { HookRun } from "@shared/hooks";
import { placedTaskFolders } from "@shared/work";
import { describe, expect, it } from "vitest";
import {
  api,
  model,
  placed,
  sessionHostHooks,
  TASK,
} from "../../../tests/helpers/sessionHostWorld";

sessionHostHooks();

/** Refuses a first finish and lets the retry go, as a script written for Claude Code does. */
const ONCE: HookRun = {
  id: "user-stop",
  name: "~/.claude/settings.json: tests before done",
  event: "Stop",
  matcher: "",
  timeout: 10,
  parts: [
    `input=$(cat); printf '%s\\n' "$input" >> stop-inputs.jsonl; ` +
      `case "$input" in *'"stop_hook_active":true'*) exit 0 ;; esac; ` +
      `echo "run the tests" >&2; exit 2`,
  ],
  files: [],
};

describe("a Stop hook on a computer that runs work", () => {
  // The approved plan's "The check before done": it "runs on the crewmate's
  // computer", from the hooks the home sends with a prompt, and a refused
  // report never reaches the home.
  it("runs there before a finished report is sent, and hands its words back when it refuses", async () => {
    const at = await placed({ homeChanges: ["personal-hooks"] });
    await at.open();
    const report = { name: "report", args: { text: "The footer is blue." } };
    model([{ tools: [report] }, { tools: [report] }, { text: "Reported." }]);
    await at.order("inf:session:prompt", [
      { orderId: "rows:1", task: TASK, text: "Make the footer blue.", hooks: [ONCE] },
    ]);
    await at.ended(1);

    const { work } = placedTaskFolders(join(at.dataDir, "tasks"), TASK);
    const inputs = readFileSync(join(work, "stop-inputs.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(inputs).toMatchObject([
      { hook_event_name: "Stop", stop_hook_active: false, cwd: work },
      { hook_event_name: "Stop", stop_hook_active: true, cwd: work },
    ]);
    const ends = at.home.events.filter(
      (record) => record.event.type === "tool_end" && record.event.toolName === "report",
    );
    expect(ends.map((record) => record.event)).toMatchObject([
      { isError: true },
      { isError: false },
    ]);
    expect(JSON.stringify(api.requests.at(-2)?.body)).toContain("run the tests");
    const sent = at.home.effects.filter((effect) => effect.channel === "inf:work:report");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.request).toMatchObject({ text: "The footer is blue." });
    expect(sent[0]?.after).toBeGreaterThan(ends[0]?.seq ?? Number.NaN);
  });
});
