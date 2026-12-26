import {
  type NamedSkill,
  namedSkillsText,
  resolveNamedSkills,
  type ServedSkillPlace,
  skillNamesIn,
} from "../session/namedSkills";
import type { InboxRow } from "../storage/inboxStore";
import type { TaskRecord } from "../storage/taskRecords";
import { mapGuidance, type WakeFacts } from "./wakes";

/**
 * Where the skills the captain named reach a crewmate (issue 1387): those a
 * task's ask kept ride its brief, which a restarted conversation reads again;
 * a Crewmate tab line's ride that line; and a restarted conversation is
 * served again the ones the task's Crewmate tab lines named, which its brief
 * does not hold. Each is read from its SKILL.md as the turn is composed,
 * against the skills the open session is served.
 */

type TabLine = Extract<WakeFacts, { kind: "crewmate-tab-line" }>;

/** `named`'s text as `place` serves it; undefined when nothing is named. */
function servedText(
  named: readonly NamedSkill[],
  place: ServedSkillPlace | undefined,
  options?: { earlier?: true },
): string | undefined {
  return named.length > 0 ? namedSkillsText(resolveNamedSkills(named, place), options) : undefined;
}

/** The text of the skills the task's ask kept, for its brief; undefined when it kept none. */
export function briefSkillsText(
  record: Pick<TaskRecord, "intent"> | undefined,
  place: ServedSkillPlace | undefined,
): string | undefined {
  return servedText(record?.intent?.skills ?? [], place);
}

/** The skills a Crewmate tab line's typed words name. */
export function tabLineSkills(facts: {
  words: string;
  captainText?: string;
  through?: string;
}): NamedSkill[] {
  return facts.through ? [] : skillNamesIn(facts.captainText ?? facts.words);
}

/** The Crewmate tab line a lane row carries, beneath its pictures, files or guidance mark. */
export function tabLineOf(facts: WakeFacts): TabLine | undefined {
  let line: TabLine | undefined;
  mapGuidance(facts, (inner) => {
    if (inner.kind === "crewmate-tab-line") line = inner;
    return inner;
  });
  return line;
}

/** The text of the skills a Crewmate tab line names, as `place` serves them; undefined when it names none. */
export function tabLineSkillsText(
  facts: WakeFacts,
  place: ServedSkillPlace | undefined,
): string | undefined {
  const line = tabLineOf(facts);
  return line ? servedText(tabLineSkills(line), place) : undefined;
}

/**
 * The skills a task's Crewmate tab lines named, each once in the order first
 * named, with the arguments of its latest naming, keeping only those `place`
 * serves: an unmatched name was reported on its own line already.
 */
function tabNamedSkills(
  tabWords: readonly string[],
  place: ServedSkillPlace | undefined,
): NamedSkill[] {
  const named = new Map<string, NamedSkill>();
  for (const words of tabWords)
    for (const skill of skillNamesIn(words)) {
      const earlier = named.get(skill.name);
      // A bare $name repeats a skill; it does not take back the arguments a /name gave it.
      named.set(skill.name, skill.arguments || !earlier ? skill : earlier);
    }
  const servedNames = new Set(
    resolveNamedSkills([...named.values()], place).flatMap((skill) =>
      "dir" in skill ? [skill.name] : [],
    ),
  );
  return [...named.values()].filter((skill) => servedNames.has(skill.name));
}

/** Whether a lane row may carry named skills: a restart, or a Crewmate tab line however wrapped. */
export function mayNameSkills(facts: WakeFacts | undefined): boolean {
  return (
    facts !== undefined && (facts.kind === "conversation-restart" || tabLineOf(facts) !== undefined)
  );
}

/**
 * `rows` with the named skills' text on each Crewmate tab line that names
 * some, and on each restart's row the skills the task's Crewmate tab lines
 * named (`tabWords`, in the order sent), as the turn composed now serves
 * them; the copies are never written back.
 */
export function rowsWithNamedSkills<Row extends Pick<InboxRow, "facts">>(
  rows: readonly Row[],
  tabWords: () => readonly string[],
  place: ServedSkillPlace | undefined,
): Row[] {
  return rows.map((row) => {
    const facts = row.facts;
    if (!facts) return row;
    if (facts.kind === "conversation-restart") {
      const skills = servedText(tabNamedSkills(tabWords(), place), place, { earlier: true });
      return skills ? { ...row, facts: { ...facts, skills } } : row;
    }
    if (!tabLineOf(facts)) return row;
    const mapped = mapGuidance(facts, (inner) => {
      if (inner.kind !== "crewmate-tab-line") return inner;
      const skills = servedText(tabLineSkills(inner), place);
      return skills ? { ...inner, skills } : inner;
    });
    return { ...row, facts: mapped };
  });
}
