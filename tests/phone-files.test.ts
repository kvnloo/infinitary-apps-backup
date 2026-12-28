import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { editsSince } from "../scripts/affected-phone";
import { checkCommands } from "../scripts/check";
import {
  isPhoneFile,
  PHONE_FILE_RUNS,
  phoneChange,
  phoneVersion,
  writtenPhoneFiles,
} from "../scripts/phone-files";
import { electronBinary } from "./helpers/electronBundle";
import { loadYamlFile } from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * The captain's approved plan for the phone's generated files ("Nowhere: every build writes them and git ignores
 * them"): no version holds them, and a chooser still reads which of them a change alters.
 */
const REPO = join(__dirname, "..");
const STRINGS = "ios/en.lproj/Localizable.strings";
const KOTLIN = "android/kit/Words.generated.kt";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    encoding: "utf8",
  });

function write(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

/**
 * A project whose generators are small stand-ins for the project's own: the message compiler writes one iPhone and one
 * Android file from `words.txt`, the second only while `android.txt` is there.
 */
function project(): string {
  const root = scratchDir("phone-files-");
  git(root, "init", "--quiet", "--initial-branch=main");
  for (const script of [
    "scripts/phone-files.ts",
    "scripts/clone-or-copy.ts",
    "scripts/github-errors.ts",
  ]) {
    mkdirSync(join(root, "scripts"), { recursive: true });
    copyFileSync(join(REPO, script), join(root, script));
  }
  for (const [script] of PHONE_FILE_RUNS) write(root, script!, "");
  write(
    root,
    "scripts/generate-messages.ts",
    `import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync("ios/en.lproj", { recursive: true });
mkdirSync("android/kit", { recursive: true });
writeFileSync("${STRINGS}", readFileSync("words.txt"));
if (existsSync("android.txt")) writeFileSync("${KOTLIN}", readFileSync("android.txt"));
`,
  );
  write(root, "package.json", '{ "type": "module" }\n');
  write(root, ".gitignore", "node_modules\n*.strings\n*.generated.kt\n");
  write(root, "words.txt", "send = Send\n");
  write(root, "android.txt", "val send = 1\n");
  mkdirSync(join(root, "node_modules"));
  git(root, "add", "-A");
  git(root, "commit", "--quiet", "-m", "base");
  return root;
}

function change(root: string, edit: () => void): string {
  const base = git(root, "rev-parse", "HEAD").trim();
  edit();
  git(root, "add", "-A");
  git(root, "commit", "--quiet", "--allow-empty", "-m", "change");
  return base;
}

describe("the phone's generated files", () => {
  it("are ignored and held by no version of this project, unlike the Tailscale notice", () => {
    const notice = "android/app/src/main/assets/licenses/tailscale-NOTICE.txt";
    const generated = [
      "ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit/PhoneContract.generated.swift",
      "ios/Infinitary/InfinitaryKit/Tests/InfinitaryKitTests/Fixtures/PhoneWords.generated.json",
      "ios/Infinitary/InfinitaryApp/de.lproj/Localizable.strings",
      "ios/Infinitary/InfinitaryApp/CardAssets/CardHost.generated.js",
      "android/app/src/main/res/values-night/colors.xml",
      "android/app/src/main/assets/cards/spacegrotesk-latin.woff2",
    ];
    const ignored = spawnSync(
      "git",
      ["-C", REPO, "check-ignore", "--no-index", ...generated, notice],
      { encoding: "utf8" },
    );
    expect(ignored.stdout.split("\n").filter(Boolean)).toEqual(generated);
    expect(
      git(REPO, "ls-files", "--", ...generated, notice)
        .split("\n")
        .filter(Boolean),
    ).toEqual([notice]);
    // What a phone build wrote here, such as at install, is all untracked and ignored.
    const written = writtenPhoneFiles(REPO);
    const shown = git(
      REPO,
      "ls-files",
      "--others",
      "--exclude-standard",
      "--",
      "ios",
      "android",
    ).split("\n");
    expect(written.filter((path) => shown.includes(path))).toEqual([]);
  });

  it("leave git holding no file a build would take for one it wrote", () => {
    // A tracked file under a generated name would pass for a version's own phone files, and the choosers would
    // compare that one file in place of everything the version's generators write.
    expect(
      git(REPO, "ls-files", "-z", "--", "ios", "android").split("\0").filter(isPhoneFile),
    ).toEqual([]);
  });

  // Unlike a failure after generation starts, an unsupported runtime must leave even a partial set alone
  // (docs/testing/phone-files.md). Use a scratch project so a missing guard cannot rewrite the checkout.
  const ios = [STRINGS, '"send" = "Send it";\n'] as const;
  const android = [KOTLIN, "val send = 2\n"] as const;
  for (const existing of [[], [ios], [android], [ios, android]]) {
    const paths = existing.map(([path]) => path).sort();
    it.each([
      { mode: "build", args: [], status: 1 },
      { mode: "install", args: ["--install"], status: 0 },
    ])(
      `refuse Electron's Node during $mode without changing ${paths.join(" and ") || "an empty set"}`,
      ({ args, status }) => {
        const root = project();
        for (const [path, contents] of existing) write(root, path, contents);
        const run = spawnSync(electronBinary(), ["scripts/phone-files.ts", ...args], {
          cwd: root,
          encoding: "utf8",
          env: {
            ...process.env,
            ELECTRON_RUN_AS_NODE: "1",
            INFINITARY_PHONE_FILES: "",
            GITHUB_ACTIONS: "true",
          },
        });
        expect(run.status).toBe(status);
        if (status === 0) {
          expect(run.stderr).not.toContain("::error");
          expect(run.stderr.match(/unsupported runtime: Electron/g)).toHaveLength(1);
        } else {
          expect(run.stderr).toMatch(/^::error .*::.*unsupported runtime: Electron/m);
        }
        expect(run.stderr).toContain("node scripts/phone-files.ts with plain Node");
        expect(writtenPhoneFiles(root).sort()).toEqual(paths);
        for (const [path, contents] of existing)
          expect(readFileSync(join(root, path), "utf8")).toBe(contents);
      },
    );
  }

  // The desktop needs none of these files, so a generator that fails must not stop an install.
  it("are all left unwritten by a generator that fails, which fails the command and only warns an install", {
    timeout: 60_000,
  }, () => {
    const root = project();
    write(root, "scripts/generate-phone-settings.ts", "process.exit(1);\n");
    const run = (...args: string[]) =>
      spawnSync(process.execPath, ["scripts/phone-files.ts", ...args], {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, INFINITARY_PHONE_FILES: "" },
      });
    const install = run("--install");
    expect(install.status).toBe(0);
    expect(install.stderr).toContain("Run node scripts/phone-files.ts");
    expect(writtenPhoneFiles(root)).toEqual([]);
    for (const args of [[], ["--if-none"]]) expect(run(...args).status).not.toBe(0);
    expect(writtenPhoneFiles(root)).toEqual([]);
  });

  // An install only warns, so pnpm check is what refuses a generator that fails. It
  // is all a held batch's fix runs on a batch's version (INF-16542).
  it.each([
    [".github/workflows/ci.yml", "code-checks"],
    [".github/workflows/verify.yml", "lane"],
  ])("are written by pnpm check, which %s runs after its install", (file, job) => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as {
      scripts: { check: string };
    };
    expect(checkCommands(scripts.check).map((words) => words.join(" "))).toContain(
      "node scripts/phone-files.ts --if-none",
    );
    const { jobs } = loadYamlFile(file) as { jobs: Record<string, { steps: { run?: string }[] }> };
    const runs = (jobs[job]?.steps ?? []).map((step) => step.run ?? "");
    expect(runs.indexOf("pnpm check")).toBeGreaterThan(
      runs.indexOf("pnpm install --frozen-lockfile"),
    );
  });

  // The captain's approved plan: the choosers see what they see today. A chooser that reads a change may write both
  // versions' phone files, which fails in a job with nothing installed and then answers that the change reaches the app.
  it("have their generators' packages installed in every job that runs a phone or Android chooser", () => {
    const chooser = /scripts\/affected-(phone|android)\.ts/;
    const bare: string[] = [];
    let found = 0;
    for (const file of readdirSync(".github/workflows").filter((name) => name.endsWith(".yml"))) {
      const { jobs } = loadYamlFile(`.github/workflows/${file}`) as {
        jobs: Record<string, { steps?: { run?: string; uses?: string }[] }>;
      };
      for (const [id, job] of Object.entries(jobs)) {
        const steps = job.steps ?? [];
        const runs = steps.findIndex((step) => chooser.test(step.run ?? ""));
        if (runs < 0) continue;
        found += 1;
        if (!steps.slice(0, runs).some((step) => step.uses === "./.github/actions/phone-files"))
          bare.push(`${file}:${id}`);
      }
    }
    expect(found).toBeGreaterThan(0);
    expect(bare).toEqual([]);
  });

  it("are compared between two versions by what each version's generators write", {
    timeout: 60_000,
  }, () => {
    const root = project();
    const base = change(root, () => write(root, "words.txt", "send = Send it\n"));
    expect(phoneChange(root, base).paths).toEqual([STRINGS]);
  });

  it("show one a version no longer writes, though an earlier build left it behind", {
    timeout: 60_000,
  }, () => {
    const root = project();
    write(root, KOTLIN, "val send = 1\n");
    const base = change(root, () => rmSync(join(root, "android.txt")));
    expect(phoneChange(root, base).paths).toEqual([KOTLIN]);
  });

  it("count a word edited after a pass, in the phone file it is written into", {
    timeout: 60_000,
  }, () => {
    const root = project();
    const base = change(root, () => write(root, "notes.md", "Passed.\n"));
    const passed = change(root, () => write(root, "words.txt", "send = Send it\n"));
    const version = (head: string) => phoneVersion(root, base, head, { sincePass: true });
    const since = editsSince((args) => git(root, ...args), version(passed), version("HEAD"));
    expect(since.files).toEqual([STRINGS, "words.txt"]);
  });

  // phone.yml's release call compares HEAD with HEAD, beside tests that read the project's phone files.
  it("are not written to compare a version with itself", () => {
    const root = project();
    const version = phoneVersion(root, "HEAD", "HEAD");
    expect(version.head).toBe(version.point);
    expect(writtenPhoneFiles(root)).toEqual([]);
  });

  it("are unchanged by a change no generator reads", { timeout: 60_000 }, () => {
    const root = project();
    const base = change(root, () => write(root, "notes.md", "A note.\n"));
    expect(phoneChange(root, base).paths).toEqual([]);
  });
});
