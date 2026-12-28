import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { removeTree } from "./removeTree";

/** Names a folder set aside until it is removed. */
const GOING = "going-";

/**
 * Takes folders inside `dir` out of the way at once and removes them, one
 * after another, while orders go on: a large record's folder, or the kept
 * file of every save since a copy went away, takes seconds to a minute to
 * remove, and the home drops a computer that misses its ping meanwhile.
 */
export class FoldersLeaving {
  private going: Promise<void> = Promise.resolve();

  constructor(
    private readonly dir: string,
    private readonly log: (line: string) => void,
  ) {}

  /** The folder's name is free once this returns; throws when the disk refuses the move. */
  take(name: string): void {
    if (!existsSync(join(this.dir, name))) return;
    const aside = `${GOING}${randomUUID()}`;
    renameSync(join(this.dir, name), join(this.dir, aside));
    this.remove(aside);
  }

  /** Removes the folders a stop left on their way out. */
  sweep(): void {
    if (!existsSync(this.dir)) return;
    for (const name of readdirSync(this.dir)) if (name.startsWith(GOING)) this.remove(name);
  }

  /** Resolves once every folder taken so far is gone, or could not be removed. */
  gone(): Promise<void> {
    return this.going;
  }

  private remove(name: string): void {
    const dir = join(this.dir, name);
    this.going = this.going
      .then(() => removeTree(dir))
      .catch((error: unknown) => {
        // i18n-exempt: a developer log line.
        this.log(`could not remove ${dir}, tried again at the next start: ${String(error)}`);
      });
  }
}
