import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { captainTurn, renderWake } from "../../src/core/orchestrator/wakes";
import { openDatabase } from "../../src/core/storage/db";
import { repoProjectId } from "../../src/core/storage/projectStore";
import * as panelWords from "../../src/panels/knowledge/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { waitForFirstmateIdle } from "./crew";
import { browserCard, inspector, KNOWLEDGE_PANEL, row, tab } from "./knowledgeBrowser";
import { askFirstmate } from "./lastTurn";
import { launchApp } from "./launch";
import { panelHeaderButton } from "./panelCards";
import { seedProject } from "./projectSeed";
import { latestContext, served } from "./providerRequest";
import { pressKey } from "./windowKeys";

/**
 * Issue #1480: someone grouped several repositories into one project and
 * asked for a rule over all of them but one. The first mate saves it for
 * the project by its task key, leaving the website out, through the same
 * app action every direction change takes; the browser names the project
 * and the repository left out, and the first mate's next context reads it.
 */

const HARBOR = { id: "repo-harbor", name: "harbor", key: "HAR" };
const WEBSITE = { id: "repo-website", name: "website" };
const TIDE = { id: "repo-tide", name: "tide" };
const DOCK = { id: "repo-dock", name: "dock", key: "DOCK" };
const HARBOR_PROJECT = repoProjectId(HARBOR.id);

// e2e-typed-words: the captain's own words for the rule; they only share a phrase with the product's
const ASK = "In the harbor project, never merge on your own, except in the website.";
// e2e-typed-words: the rule the scripted first mate keeps; it only shares a phrase with the product's
const RULE = "Never merge a pull request on your own; the captain merges.";

function gitRepo(dir: string): string {
  mkdirSync(dir, { recursive: true });
  // e2e-fixture: input -- each repository needs a folder with one commit, as a person's clone has
  writeFileSync(join(dir, "README.md"), "# Project\n");
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", dir, "-c", "user.name=T", "-c", "user.email=t@localhost", ...args], {
      stdio: "pipe",
    });
  git("init", "--initial-branch=main");
  git("add", ".");
  git("commit", "-m", "init");
  return dir;
}

test("a direction for a whole project leaves the chosen repository out", async () => {
  const userDataDir = scratchDir("infinitary-project-directions-");
  const db = openDatabase(userDataDir);
  let added = 1;
  for (const repo of [HARBOR, WEBSITE, TIDE, DOCK])
    seedProject(db, {
      ...repo,
      path: gitRepo(join(userDataDir, "projects", repo.name)),
      runsOn: null,
      addedAt: added++,
      ...(repo === WEBSITE || repo === TIDE ? { project: HARBOR_PROJECT } : {}),
    });
  db.close();

  const app = await launchApp({ userDataDir, withMockProvider: true });
  try {
    await waitForFirstmateIdle(app.page);
    if (!app.mockProvider) throw new Error("This journey needs its scripted provider");
    const input = served({
      kind: "user",
      origin: "captain",
      body: renderWake(captainTurn(ASK, false)),
    });
    const answer = app.mockProvider.scriptFirstmateTurn(input, [
      {
        name: "app_change",
        args: {
          action: "direction",
          value: { op: "add", scope: HARBOR.key, except: [WEBSITE.name], text: RULE, from: "turn" },
          evidence: "The captain asked for one rule over the harbor project but the website.",
        },
      },
    ]);
    const start = app.mockProvider.requestBodies().length;
    await askFirstmate(app.page, ASK);
    await expect.poll(() => answer.outcome().state).toBe("closed");
    expect(answer.outcome().results.join("\n")).toContain('"heard"');

    const listed = await app.page.evaluate(() =>
      window.infinitary.plugins.read("knowledge.directions", { scope: "all" }),
    );
    expect(listed.state === "ready" && listed.rows).toEqual([
      expect.objectContaining({
        text: RULE,
        scope: HARBOR_PROJECT,
        scopeName: HARBOR.name,
        except: [{ id: WEBSITE.id, name: WEBSITE.name }],
      }),
    ]);
    const id = listed.state === "ready" ? (listed.rows[0]?.id ?? "") : "";
    const under = async (scope: string) => {
      const page = await app.page.evaluate(
        (scope) => window.infinitary.plugins.read("knowledge.directions", { scope }),
        scope,
      );
      return page.state === "ready" ? page.rows.map((row) => row.id) : [];
    };
    expect(await under(TIDE.id)).toEqual([id]);
    expect(await under(WEBSITE.id)).toEqual([]);
    expect(await under(DOCK.id)).toEqual([]);

    // The first mate's next context carries the changed set whole, naming what it leaves out.
    const later = app.mockProvider.requestBodies().slice(start);
    const contexts = later.map(
      (body) => latestContext(body) as { directions?: string } | undefined,
    );
    expect(contexts.some((context) => context?.directions?.includes(`"except":"website"`))).toBe(
      true,
    );

    const open = panelHeaderButton(app.page, KNOWLEDGE_PANEL, "open").locator("button");
    await expect(open).toBeVisible({ timeout: 30_000 });
    await open.click();
    await expect(tab(app.page, "directions")).toHaveAttribute("aria-selected", "true");
    const named = panelWords.knowledgePanelDirectionScopeExcept({
      scope: HARBOR.name,
      repositories: WEBSITE.name,
    });
    await expect(row(app.page, id)).toContainText(named);
    await pressKey(tab(app.page, "directions"), "Enter");
    await pressKey(row(app.page, id), "Enter");
    await expect(inspector(app.page)).toContainText(named);
    await expect(browserCard(app.page)).toBeVisible();
  } finally {
    await app.close();
  }
});
