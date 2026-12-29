import { join } from "node:path";
import type { HostChildProcess, HostChildSpawner } from "@core/host";
import { hostEnv } from "@core/hostEnv";
import { readFoldersApart } from "@core/workspace/folderReads";
import { utilityProcess } from "electron";

/**
 * The app's folder reads run in a utility process from now on
 * (src/core/workspace/folderReads.ts), from the built `folderReadProcess`
 * entry. The packaged app's run-as-node fuse is off, so Node's own `fork`
 * would start the whole app.
 */
export function readFoldersInUtilityProcess(mainDir: string): void {
  readFoldersApart(folderReadSpawner(join(mainDir, "folderReadProcess.js")));
}

function folderReadSpawner(entryPath: string): HostChildSpawner {
  return {
    spawn: (): HostChildProcess => {
      const child = utilityProcess.fork(entryPath, [], {
        // i18n-exempt: System process name, not app interface text.
        serviceName: "Infinitary Folder Reads",
        stdio: "ignore",
        env: hostEnv(),
      });
      let exited = false;
      const exitListeners: ((code: number | null) => void)[] = [];
      child.once("exit", (code) => {
        exited = true;
        for (const listener of exitListeners) listener(code);
      });
      return {
        get pid() {
          return child.pid;
        },
        postMessage: (message) => {
          if (!exited) child.postMessage(message);
        },
        onMessage: (listener) => child.on("message", listener),
        onExit: (listener) => {
          exitListeners.push(listener);
        },
        // SIGKILL at once: it only reads, so nothing is left half done, and Electron's own kill()
        // waits on the main thread for a process macOS holds (./stopWithoutWaiting.ts).
        kill: () => {
          const pid = child.pid;
          if (exited || pid === undefined) return;
          try {
            process.kill(pid, "SIGKILL");
          } catch {
            // ESRCH: it exited between the pid read and the signal.
          }
        },
      };
    },
  };
}
