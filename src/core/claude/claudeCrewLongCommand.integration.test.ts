import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { join, resolve } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_CLAUDE_API_KEY } from "../../../tests/e2e/mockClaudeClient";
import {
  answerText,
  beginAnthropicStream,
  finishAnthropicStream,
  type StubApi,
  startStubApi,
  writeAnthropicToolUse,
} from "../../../tests/helpers/anthropicDialect";
import { bundleAxiProcess } from "../../../tests/helpers/axiProcessBundle";
import { crewmateToolDelegate } from "../../../tests/helpers/crewmateToolDelegate";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { AxiChannel } from "../axi/channel";
import { crewmateSessionSpec } from "../orchestrator/crewSession";
import { appPathsFor, crewmateTempDir } from "../paths";
import { loopbackCaller } from "../placed/loopbackCaller";
import { ShellGroups } from "../placed/shellGroups";
import { readWindowsLoopbackOwners, windowsJobs } from "../placed/windowsProcesses";
import { LOCAL_MACHINE_ID } from "../session/session";
import { forkChildProcess } from "../sql/forkChildProcess";
import { SessionRecordStore } from "../storage/sessionRecordStore";
import { resolveClaudeExecutable } from "./claudeCli";
import { CLAUDE_MODEL_PROVIDER } from "./claudeQueryCore";
import { createClaudeSessionFactory } from "./session";

// One client start and one command; a Windows PC starts both slowly.
vi.setConfig({ testTimeout: 90_000 });

/**
 * Infinitary issue 2715: on Windows a Claude crewmate's long command runs, and
 * a program it leaves running is still the crew's (docs/axi-commands.md,
 * "Never the crew's"). Fixture: a crewmate
 * opened through Claude's factory with its task channel's shell, on the real
 * client boxed by the e2e stub, whose one command is long enough that the
 * client sends it in pieces and leaves a real Node program connected to a real
 * server. Failure: the client refuses the command, the command leaves the crew
 * job and its memory ceiling, or the command door cannot
 * tell the program it left from the person's own.
 */
const TASK = "task-long-command";
const AXI_BIN = resolve(__dirname, "../../../resources/axi-bin");

let api: StubApi;

beforeAll(async () => {
  api = await startStubApi();
});

afterAll(async () => {
  await api.close();
});

describe.skipIf(process.platform !== "win32")("a Claude crewmate's long command on Windows", () => {
  it("runs, and what it leaves running is the crew's", async () => {
    const home = scratchDir("infinitary-claude-long-command-");
    const client = resolveClaudeExecutable();
    const cwd = join(home, "worktrees", TASK);
    mkdirSync(cwd, { recursive: true });
    const paths = appPathsFor(join(home, "app"));
    const temp = crewmateTempDir(paths, TASK);
    mkdirSync(temp, { recursive: true });

    const sockets: Socket[] = [];
    const server = createServer((socket) => sockets.push(socket));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const connected = once(server, "connection") as Promise<[Socket]>;
    const program = join(home, "left.js");
    writeFileSync(
      program,
      `require("node:net").connect(${(server.address() as AddressInfo).port},"127.0.0.1");setInterval(()=>{},1000);`,
    );
    const slashed = (path: string) => path.replace(/\\/g, "/");
    const command = [
      `"${slashed(process.execPath)}" "${slashed(program)}" > /dev/null 2>&1 &`,
      `filler='${"x".repeat(12_000)}'`,
      `echo "ran \${#filler}"`,
    ].join("\n");

    const heredocCommand = "cat > /dev/null; cat <<'EOF'\nfrom the heredoc\nEOF\necho after it";

    api.answer((request, res) => {
      if (request.n === 1) {
        beginAnthropicStream(res, 42, request.n);
        writeAnthropicToolUse(res, 0, { id: "toolu_long", name: "Bash", args: { command } });
        finishAnthropicStream(res, "tool_use", 7);
        return;
      }
      if (request.n === 2) {
        beginAnthropicStream(res, 42, request.n);
        writeAnthropicToolUse(res, 0, {
          id: "toolu_heredoc",
          name: "Bash",
          args: { command: heredocCommand, timeout: 10_000 },
        });
        finishAnthropicStream(res, "tool_use", 7);
        return;
      }
      return answerText(request, res, "Aye.");
    });

    // The crew job a running app holds: the command stays under its memory ceiling.
    expect(windowsJobs.openCrew(8 * 1024 ** 3)).toBe(true);
    // It already holds another task's detached shell, as a Pi crewmate's is: the
    // order in which a client Node did not detach cannot join it.
    const other = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
      detached: true,
      stdio: "ignore",
    });
    expect(windowsJobs.lead(other.pid ?? 0, undefined, { owner: "task-other" })).toBeDefined();
    const shells = new ShellGroups();
    const channel = await AxiChannel.open({
      spawner: forkChildProcess(await bundleAxiProcess()),
      binDir: AXI_BIN,
      version: "9.9.9-test",
      keysDir: join(home, "keys"),
      shellGroups: shells,
    });
    const system = ["SystemRoot", "ComSpec", "PATHEXT", "ProgramFiles", "TEMP", "TMP"];
    const env = {
      ...Object.fromEntries(system.map((name) => [name, process.env[name] ?? ""])),
      PATH: process.env.PATH ?? "",
      HOME: home,
      USERPROFILE: home,
      ...(client ? { INFINITARY_CLAUDE_CLI: client } : {}),
    };
    const stores: SessionRecordStore[] = [];
    const factory = createClaudeSessionFactory({
      configDir: join(home, ".claude"),
      env: () => env,
      // The e2e stand-in client is a POSIX script, which Windows cannot start: the real
      // client runs here, handed the stub's address and a dummy key in a boxed home.
      query: ({ prompt, options }) =>
        query({
          prompt,
          options: {
            ...options,
            env: {
              ...options.env,
              HOME: home,
              USERPROFILE: home,
              ANTHROPIC_BASE_URL: api.url,
              ANTHROPIC_API_KEY: MOCK_CLAUDE_API_KEY,
              CLAUDE_CODE_MAX_RETRIES: "0",
              CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
              DISABLE_AUTOUPDATER: "1",
            },
          },
        }),
      clock: { now: () => Date.now(), register: () => () => {} },
      log: () => {},
      records: (dir) => {
        const store = new SessionRecordStore(dir);
        stores.push(store);
        return store;
      },
    });
    const spec = crewmateSessionSpec(
      paths,
      {
        ...crewmateToolDelegate(),
        taskId: TASK,
        machineId: LOCAL_MACHINE_ID,
        cwd,
        tempDir: temp,
        model: { provider: CLAUDE_MODEL_PROVIDER, id: "claude-haiku-4-5" },
      },
      { backend: "claude", accountId: "acct_claude_long_command" },
    );
    let left: number | undefined;
    try {
      const session = await factory.open({ ...spec, shell: channel.grant(TASK, {}) });
      try {
        await session.prompt("Run it.");
        const results = JSON.stringify(api.requests[1]?.body.messages);
        expect(results).toContain("ran 12000");
        const heredocResults = JSON.stringify(api.requests[2]?.body.messages);
        expect(heredocResults).toContain("from the heredoc");
        expect(heredocResults).toContain("after it");
        const [socket] = await connected;
        const ends = { clientPort: socket.remotePort ?? 0, serverPort: socket.localPort ?? 0 };
        [left] = readWindowsLoopbackOwners(ends) ?? [];
        const crew = [...windowsJobs.crewTasks()].find(([, task]) => task.owner === TASK);
        expect(crew, "the client leads a job in the crew job").toBeDefined();
        expect(windowsJobs.members()?.get(crew?.[0] ?? 0)).toContain(left);
        // An app process id none of these descends from, so only the shell's job makes it crew.
        expect(
          await loopbackCaller(ends, { appPid: 4, shells: (group) => shells.of(group) }),
        ).toEqual({ status: "checked", crew: true });
      } finally {
        session.dispose();
        await session.closed();
        await Promise.all(stores.map((store) => store.flushed()));
      }
    } finally {
      if (left) process.kill(left);
      for (const socket of sockets) socket.destroy();
      server.close();
      other.kill();
      channel.close();
    }
  });
});
