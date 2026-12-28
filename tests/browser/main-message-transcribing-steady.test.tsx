import { test } from "vitest";
import { expectTallDraftBesideTopColumn } from "./tallDraftTopColumn";

/**
 * Issue #2163's transcribing line beside a tall draft: the room a rail keeps
 * for the line and the main message is the box at its tallest before the
 * headers lift it, never how tall it is drawn, which the lift itself caps,
 * or gathering headers into More would add a More row that raises the lift
 * and shrinks the box, which gives them back, frame after frame. Room for
 * that tallest box keeps it off every top header (docs/renderer.md,
 * "Collapsed headers under the input").
 */

test("a tall draft beside the left column of top headers holds still, each header reachable, while the line shows", async () => {
  await expectTallDraftBesideTopColumn("left");
});
