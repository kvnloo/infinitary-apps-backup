import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { FEEDBACK_WORD } from "@shared/feedback";
import { PERSONAL_FILE_BYTES, personalResources } from "./personalResources";
import { projectSkillFolders, type SkillPlace } from "./projectResources";

/**
 * Skills the captain names in their own typed words (issue 1387): `/name`
 * as a message's first word names one skill, the words after it its
 * arguments; `$name` names one anywhere, as often as they like. The app
 * serves each named skill's SKILL.md whole in the crewmate's turn, so a
 * skill whose front matter keeps it from the model unasked
 * (`disable-model-invocation: true`) runs on every provider once the person
 * asks for it by name. A name matches only a skill the crewmate's session is
 * already served - the working copy's, then the person's own under Global
 * instructions and skills - so Settings and an administrator's policies still
 * decide which skills exist for it. Code is for the typed fact of a name;
 * whether the words mean to run it stays the crewmate's judgment.
 */

/** One skill named in typed words; `arguments` are the words after a leading `/name`. */
export type NamedSkill = { name: string; arguments?: string };

// Skill names as the Agent Skills format writes them: lowercase letters,
// digits and hyphens, starting with a letter. Requiring the letter keeps a
// price ($5) and a shell variable ($HOME) out.
const NAME = "[a-z](?:[a-z0-9-]*[a-z0-9])?";
const LEADING_SLASH = new RegExp(`^\\s*/(${NAME})(?=\\s|$)([\\s\\S]*)$`);
// A dollar word stands alone: nothing word-like before the sign, and the name
// ends where a character no name holds begins (`$lint,` names lint).
const DOLLAR = new RegExp(`(?<![\\w$])\\$(${NAME})(?![\\w-])`, "g");
// In a task's ask a /name may stand past the first word, since the first
// mate's copy of the captain's words may lead with its own; the typed words
// still decide which names count (`namedInBoth`).
const ANY_SLASH = new RegExp(`(?<!\\S)/(${NAME})(?![\\w/-])`, "g");

/** Typed words without their code: fenced blocks, then inline spans, never count. */
function withoutCode(text: string): string {
  return text
    .replace(/(^|\n)[ \t]*(```|~~~)[\s\S]*?(\n[ \t]*\2[^\n]*|$)/g, "$1")
    .replace(/(`+)[^`]*?\1/g, "");
}

/**
 * The skills `typed` names, each once, in the order first named. `/feedback`
 * stays the app's own command (`src/shared/feedback.ts`), never a skill.
 */
export function skillNamesIn(typed: string): NamedSkill[] {
  const text = withoutCode(typed);
  const named = new Map<string, NamedSkill>();
  const slash = LEADING_SLASH.exec(text);
  if (slash?.[1] && `/${slash[1]}` !== FEEDBACK_WORD) {
    const args = (slash[2] ?? "").trim();
    named.set(slash[1], { name: slash[1], ...(args ? { arguments: args } : {}) });
  }
  for (const match of text.matchAll(DOLLAR)) {
    const name = match[1];
    if (name && !named.has(name)) named.set(name, { name });
  }
  return [...named.values()];
}

/**
 * The skills of `asked` that `typed` names too, each with the arguments its
 * typed words give: a task's ask is the first mate's copy of the captain's
 * words, so only a name the captain typed counts there.
 */
export function namedInBoth(asked: string, typed: readonly string[]): NamedSkill[] {
  const inAsk = new Set(skillNamesIn(asked).map((skill) => skill.name));
  for (const match of withoutCode(asked).matchAll(ANY_SLASH)) if (match[1]) inAsk.add(match[1]);
  const found = new Map<string, NamedSkill>();
  for (const words of typed)
    for (const skill of skillNamesIn(words))
      if (inAsk.has(skill.name) && !found.has(skill.name)) found.set(skill.name, skill);
  return [...found.values()];
}

/** A skill's front matter, the block between its file's opening `---` lines. */
function frontMatter(text: string): string {
  const match = /^﻿?---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/.exec(text);
  return match?.[1] ?? "";
}

/** Whether a SKILL.md's front matter keeps the skill from its model unasked. */
export function isUserOnly(text: string): boolean {
  return /^disable-model-invocation:\s*["']?true["']?\s*$/im.test(frontMatter(text));
}

/** Whether the skill in `dir` is user-only; an unreadable one is not. */
export function isUserOnlySkill(dir: string): boolean {
  try {
    return isUserOnly(readFileSync(join(dir, "SKILL.md"), "utf8"));
  } catch {
    return false;
  }
}

/**
 * Where a crewmate's session finds the skills it is served, as its spec
 * holds them; `elsewhere` when the session runs on another computer, whose
 * files this one cannot read.
 */
export type ServedSkillPlace =
  | (SkillPlace & { personalResources?: boolean; personalRoot?: string })
  | { elsewhere: true };

/**
 * The skill folders a session is served, by name: the working copy's, then
 * the person's own under the opt-in, a project name winning as every
 * provider decides it. Plugin skills are not named this way.
 */
export function servedSkillFolders(
  place: SkillPlace & { personalResources?: boolean; personalRoot?: string },
): { name: string; dir: string }[] {
  const project = projectSkillFolders(place);
  if (!place.personalResources) return project;
  const personal = personalResources(
    place.personalRoot,
    new Set(project.map((skill) => skill.name)),
    { none: true },
  ).skills;
  return [...project, ...personal];
}

/** Why a named skill was not served. */
export type NotServedReason = "none" | "elsewhere" | "unreadable";

// i18n-exempt: served to the crewmate's model, never shown
const NOT_SERVED_WORDS: Record<NotServedReason, string> = {
  none: "no skill of that name is served to you: none of the working copy's skills has it, nor any of the user's own while Global instructions and skills is on",
  elsewhere:
    "your task runs on another computer, and the app reads named skills only on the computer the first mate lives on",
  unreadable: `its SKILL.md could not be read, or is larger than ${PERSONAL_FILE_BYTES / 1024} KB`,
};

export type ResolvedSkill =
  | { name: string; dir: string; text: string; arguments?: string }
  | { name: string; notServed: NotServedReason };

/** Each named skill as `place` serves it: its text and folder, or why not. */
export function resolveNamedSkills(
  named: readonly NamedSkill[],
  place: ServedSkillPlace | undefined,
): ResolvedSkill[] {
  if (!place || "elsewhere" in place)
    return named.map((skill) => ({
      name: skill.name,
      notServed: place ? ("elsewhere" as const) : ("none" as const),
    }));
  const folders = new Map(servedSkillFolders(place).map((skill) => [skill.name, skill.dir]));
  return named.map((skill): ResolvedSkill => {
    const dir = folders.get(skill.name);
    if (!dir) return { name: skill.name, notServed: "none" };
    const file = join(dir, "SKILL.md");
    try {
      if (statSync(file).size > PERSONAL_FILE_BYTES)
        return { name: skill.name, notServed: "unreadable" };
      const text = readFileSync(file, "utf8").replace(/^﻿/, "");
      return {
        name: skill.name,
        dir,
        text,
        ...(skill.arguments ? { arguments: skill.arguments } : {}),
      };
    } catch {
      return { name: skill.name, notServed: "unreadable" };
    }
  });
}

// i18n-exempt: served to the crewmate's model, never shown
const NAMED_SKILLS_LEAD =
  "The captain named these skills in their own typed words, so the app serves each one here whole, one kept for the user alone included. Follow each one now as part of your task, in the order named, with your own tools and under your usual rules; do not call a Skill tool for them, since their text is below. Where a skill says to run a command, run it with your shell if it fits your task.";

/** A served skill's text with what Claude Code fills in: its arguments and its own folder. */
function filled(skill: Extract<ResolvedSkill, { dir: string }>): string {
  const args = skill.arguments ?? "";
  const text = skill.text
    .trimEnd()
    .replaceAll(`\${CLAUDE_SKILL_DIR}`, skill.dir)
    .replaceAll("$ARGUMENTS", args);
  // As Claude Code does, arguments a skill names no place for follow its text.
  return args && !skill.text.includes("$ARGUMENTS") ? `${text}\n\nARGUMENTS: ${args}` : text;
}

/**
 * What a crewmate's turn carries for the skills the captain named: each
 * served one's text in its folder's tag, then one line for each name not
 * served, with the reason; undefined when nothing was named.
 */
export function namedSkillsText(resolved: readonly ResolvedSkill[]): string | undefined {
  if (resolved.length === 0) return undefined;
  const served = resolved.filter(
    (skill): skill is Extract<ResolvedSkill, { dir: string }> => "dir" in skill,
  );
  const missing = resolved.filter(
    (skill): skill is Extract<ResolvedSkill, { notServed: NotServedReason }> =>
      "notServed" in skill,
  );
  const parts: string[] = [];
  if (served.length > 0)
    parts.push(
      NAMED_SKILLS_LEAD,
      ...served.map(
        (skill) =>
          `<named_skill name=${JSON.stringify(skill.name)} folder=${JSON.stringify(skill.dir)}>\n${filled(skill)}\n</named_skill>`,
      ),
    );
  for (const skill of missing)
    parts.push(
      // i18n-exempt: served to the crewmate's model, never shown
      `The captain also named the skill ${skill.name}, which is not served: ${NOT_SERVED_WORDS[skill.notServed]}. Tell the captain so in your report, and go on with the rest of their words.`,
    );
  return parts.join("\n\n");
}
