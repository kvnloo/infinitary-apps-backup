import { test } from "vitest";
import { expectTallDraftBesideTopColumn } from "./tallDraftTopColumn";

/**
 * Issue #2163's transcribing line beside a tall draft and a column of top
 * headers with no bottom panel under them: the header-only stack the line
 * calls for keeps More with its headers at the rail's foot, never alone
 * under the top bar (docs/renderer.md, "The header-only fallback").
 */

test("a tall draft beside the right column of top headers holds still, each header reachable, while the line shows", async () => {
  await expectTallDraftBesideTopColumn("right");
});
