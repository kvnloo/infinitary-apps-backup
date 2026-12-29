/**
 * Issue #1480: a direction saved for a whole project shows the project's
 * name, so renaming the project has every Knowledge reader read again and
 * name it anew, as a direction write does.
 */
import { describe, expect, it } from "vitest";
import { projectGroup, projectTogether } from "../knowledge/homeKnowledge";
import { KnowledgeService } from "../knowledge/knowledgeService";
import { openInMemoryDatabase } from "../storage/db";
import { ProjectStore, repoProjectId } from "../storage/projectStore";
import { RepoRegistry } from "../workspace/repoRegistry";
import { seedProject } from "../workspace/seedProject";
import { renameProject } from "./projectRename";

describe("renaming a project", () => {
  it("has Knowledge read again and name a whole project's direction anew", () => {
    const db = openInMemoryDatabase();
    seedProject(db, { id: "repo-harbor", name: "harbor", key: "HAR", path: "/work/harbor" });
    seedProject(db, {
      id: "repo-tide",
      name: "tide",
      path: "/work/tide",
      project: repoProjectId("repo-harbor"),
    });
    const store = new ProjectStore(db);
    const repos = new RepoRegistry(db, "/work");
    let told = 0;
    const knowledge = new KnowledgeService({
      projects: {
        get: (id) => repos.nameAndPath(id),
        list: () => repos.namesAndPaths(),
        together: projectTogether(store),
        group: projectGroup(store),
      },
      changed: () => {
        told += 1;
      },
    });
    knowledge.directions.change({
      op: "add",
      id: "harbor-replies",
      scope: "HAR",
      except: ["tide"],
      text: "Reply on issues once a fix merged.",
      reason: "The captain said so in their own words.",
    });
    const scopeName = () => {
      const read = knowledge.directions.read({ id: "harbor-replies" });
      return read.state === "ready" ? read.direction.scopeName : undefined;
    };
    expect(scopeName()).toBe("harbor");
    const before = told;

    renameProject(
      { repos, tasks: { invalidatePresentation: () => {} }, knowledge } as unknown as Parameters<
        typeof renameProject
      >[0],
      repoProjectId("repo-harbor"),
      "Port",
    );

    expect(told).toBe(before + 1);
    expect(scopeName()).toBe("Port");
  });
});
