import { closeSync, fstatSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import type { HookCallback } from "@anthropic-ai/claude-agent-sdk";

/**
 * A resumed client's shell starts at the session's working copy, wherever
 * the conversation's last command left it (measured on 2.1.332). The client
 * records the shell's folder as `cwd` on every transcript entry, so a
 * resume puts it back with a `cd` before the first command
 * (docs/claude-client.md, "A waiting client lets go"). The client's own
 * CwdChanged hook is not asked for an app's callback hook, so the
 * transcript is the only source.
 */

/** Entries are short beside this; the newest one with a folder is near the end. */
const TAIL_BYTES = 256 * 1024;

/** The shell folder the newest transcript entry that names one records. */
export function lastRecordedFolder(transcript: string): string | undefined {
  let fd: number | undefined;
  try {
    fd = openSync(transcript, "r");
    const size = fstatSync(fd).size;
    const length = Math.min(size, TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, size - length);
    const lines = buffer.toString("utf8").split("\n");
    // The first line of a cut tail can be partial; JSON.parse refuses it.
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = lines[index]?.trim();
      if (!line) continue;
      try {
        const entry = JSON.parse(line) as { cwd?: unknown };
        if (typeof entry.cwd === "string" && entry.cwd.length > 0) return entry.cwd;
      } catch {}
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * The folder a resume puts the shell back in: the recorded one when it
 * still exists inside the working copy and is not the working copy itself,
 * where the shell starts anyway. Both are compared resolved, since the
 * client records the resolved path (a temporary folder under /var reads
 * /private/var on a Mac).
 */
export function folderToRestore(recorded: string | undefined, cwd: string): string | undefined {
  if (!recorded) return undefined;
  let root: string;
  let folder: string;
  try {
    root = realpathSync(cwd);
    folder = realpathSync(recorded);
  } catch {
    return undefined;
  }
  const inside = relative(root, folder);
  // A folder named like `..build` is inside; only the parent component leaves.
  const leaves = inside === ".." || inside.startsWith(`..${sep}`);
  if (inside === "" || leaves || isAbsolute(inside)) return undefined;
  return folder;
}

function quoted(folder: string): string {
  return `'${folder.replaceAll("'", `'\\''`)}'`;
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * A PreToolUse hook that puts `cd '<folder>' &&` before the first
 * foreground Bash command of the attachment, once; the transcript keeps the
 * model's own command. A background command starts its own shell where the
 * client's shell is, so one before that first foreground command gets the
 * folder too, and leaves the restore for the foreground command. A folder
 * removed since the attach is skipped, and the command runs where it would
 * have.
 */
export function shellFolderRestore(folder: string): HookCallback {
  let spent = false;
  return async (input) => {
    const call = input as { tool_name?: unknown; tool_input?: Record<string, unknown> };
    const command = call.tool_input?.command;
    if (spent || call.tool_name !== "Bash" || typeof command !== "string") return {};
    if (call.tool_input?.run_in_background !== true) spent = true;
    if (!isFolder(folder)) return {};
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        updatedInput: { ...call.tool_input, command: `cd ${quoted(folder)} && ${command}` },
      },
    };
  };
}

/**
 * Windows: Claude crewmate shell commands run without `infinitary-crew-shell`
 * (issue 2715), so this PreToolUse hook restores the empty input that script
 * gives commands on macOS and Linux. When a command holds a heredoc, the
 * client leaves the shell's input open and never writes to it, so a program
 * reading stdin (such as a bare `cat`) would hang; prepending `exec </dev/null`
 * closes stdin without starting a subshell or breaking heredocs, hooks, or
 * stdio tool servers.
 */
export function emptyShellInput(): HookCallback {
  return async (input) => {
    const call = input as { tool_name?: unknown; tool_input?: Record<string, unknown> };
    const command = call.tool_input?.command;
    if (call.tool_name !== "Bash" || typeof command !== "string") return {};
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        updatedInput: { ...call.tool_input, command: `exec </dev/null\n${command}` },
      },
    };
  };
}

/**
 * Chains PreToolUse hooks that rewrite `tool_input` so each hook sees the
 * previous hook's `updatedInput` rather than overwriting it.
 */
export function composeBashInputHooks(
  ...hooks: readonly (HookCallback | undefined)[]
): HookCallback | undefined {
  const active = hooks.filter((hook): hook is HookCallback => hook !== undefined);
  if (active.length === 0) return undefined;
  if (active.length === 1) return active[0];
  return async (input, toolUseID, options) => {
    let current = input;
    let updated: Record<string, unknown> | undefined;
    for (const hook of active) {
      const result = await hook(current, toolUseID, options);
      const next =
        "hookSpecificOutput" in result && result.hookSpecificOutput?.hookEventName === "PreToolUse"
          ? result.hookSpecificOutput.updatedInput
          : undefined;
      if (next) {
        updated = next;
        current = { ...current, tool_input: next };
      }
    }
    return updated
      ? { hookSpecificOutput: { hookEventName: "PreToolUse", updatedInput: updated } }
      : {};
  };
}
