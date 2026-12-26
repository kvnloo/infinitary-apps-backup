import {
  type NamedSkill,
  namedSkillsText,
  resolveNamedSkills,
  type ServedSkillPlace,
  skillNamesIn,
} from "../session/namedSkills";
import type { InboxRow } from "../storage/inboxStore";
import type { TaskRecord } from "../storage/taskRecords";

/**
 * Where the skills the captain named reach a crewmate (issue 1387): those a
 * task's ask kept ride its brief, which a restarted conversation reads again;
 * a Crewmate tab line's ride that line; and a restarted conversation is
 * served again the ones the tab named, which its brief does not hold. Each is
 * read from its SKILL.md as the turn is composed, against the skills the open
 * session is served.
 */

/** The text of the skills the task's ask kept, for its brief; undefined when it kept none. */
export function briefSkillsText(
  record: Pick<TaskRecord, "intent"> | undefined,
  place: ServedSkillPlace | undefined,
): string | undefined {
  const named = (record?.intent?.skills ?? []).filter((skill) => !skill.tab);
  return named.length > 0 ? namedSkillsText(resolveNamedSkills(named, place)) : undefined;
}

/** The skills a Crewmate tab line's typed words name. */
export function tabLineSkills(facts: { words: string; captainText?: string }): NamedSkill[] {
  return skillNamesIn(facts.captainText ?? facts.words);
}

/** The text of the skills a Crewmate tab line names, as `place` serves them; undefined when it names none. */
export function tabLineSkillsText(
  facts: { words: string; captainText?: string },
  place: ServedSkillPlace | undefined,
): string | undefined {
  const named = tabLineSkills(facts);
  return named.length > 0 ? namedSkillsText(resolveNamedSkills(named, place)) : undefined;
}

/**
 * `rows` with the named skills' text on each Crewmate tab line that names
 * some, and on each restart's row the skills the tab named, as the turn
 * composed now serves them; the copies are never written back.
 */
export function rowsWithNamedSkills<Row extends Pick<InboxRow, "facts">>(
  rows: readonly Row[],
  record: Pick<TaskRecord, "intent"> | undefined,
  place: ServedSkillPlace | undefined,
): Row[] {
  return rows.map((row) => {
    const facts = row.facts;
    if (facts?.kind === "crewmate-tab-line") {
      const skills = tabLineSkillsText(facts, place);
      return skills ? { ...row, facts: { ...facts, skills } } : row;
    }
    if (facts?.kind === "conversation-restart") {
      const named = (record?.intent?.skills ?? []).filter((skill) => skill.tab);
      const skills =
        named.length > 0 ? namedSkillsText(resolveNamedSkills(named, place)) : undefined;
      return skills ? { ...row, facts: { ...facts, skills } } : row;
    }
    return row;
  });
}
