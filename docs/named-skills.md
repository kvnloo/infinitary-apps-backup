# Skills the person names

Issue 1387:
a crewmate runs one of the person's skills when they name it in their own typed words,
including a skill whose front matter keeps it from the model unasked (`disable-model-invocation: true`).
The owner is `src/core/session/namedSkills.ts`; where the text rides is `src/core/orchestrator/servedSkills.ts`.

## How a name is written

- `/name` as a message's first word names one skill; the words after it are its arguments.
- `$name` names a skill anywhere, as many times as the person likes: `$deploy $release-notes`.
- A name is lowercase letters, digits and hyphens, starting with a letter, so `$5` and `$HOME` name nothing.
- Code never counts: fenced blocks and inline code spans are read past.
- `/feedback` stays the app's own command (`src/shared/feedback.ts`).

Only words the person typed in an Infinitary window count:
a message box's own words,
never words spoken on a call,
words sent through the person's own command (`infinitary-axi`,
which a script or an agent of theirs may run),
a message taken back,
a pasted text or a file that rode the message.

## Where the words come from

- **A task's Crewmate tab.**
  A line that names skills carries each skill's text in the turn that serves the line, whether the lane serves it or a native steer takes it into a running turn.
  A conversation that replaces the open one is served them again on its restart row,
  read from the task's Crewmate tab lines on its record:
  each served name once,
  with the arguments of its latest naming,
  under words saying the captain named them earlier and not to redo what the record shows done.
  A name that matched nothing was reported on its own line and is not repeated there.
- **The message that starts or files a task.**
  The first mate's turn on a message naming skills carries a note asking it to keep each name in `user_words` as typed (`SKILL_NAMES_NOTE`, `wakes.ts`).
  When it starts or plans the task,
  the host keeps on the intent each name that `user_words` holds and the person's typed words of that turn hold too (`typedSkills.ts`);
  the first mate's own words can never name a skill on their own.
  When the first mate plans first, every part filed from the approved plan carries every skill the plan's ask kept, and follows those its goal calls for.
  Those skills ride the task's brief, which a restarted conversation reads again, and a retry of the task on a stronger model keeps them.
  A review started from the task's merge card reads the task's intent without them, since nobody named them for the review.

Card replies are not a place a name is read.

## What a crewmate receives

A name matches only a skill the crewmate's session is already served:
the working copy's skills (`projectResources.ts`),
then the person's own under Global instructions and skills (`docs/personal-resources.md`),
a project name winning.
An administrator's `disableRepositorySkills` and `disablePersonalResources` keys still decide which exist.
Plugin skills are not matched by name.

Each served skill arrives whole in a `<named_skill>` tag naming its folder, front matter included.
Its `SKILL.md` is read off the main thread before the turn is composed:
a brief's when the brief is written,
a Crewmate tab line's when the line is sent,
and every skill the task's Crewmate tab lines named, those still waiting on its lane included, when its conversation opens (`servedSkills.ts`).
`$ARGUMENTS` becomes the words after `/name` as typed,
code included;
`$ARGUMENTS[N]` and `$N` become the Nth of those words counting from 0,
a quoted span counting as one;
and `${CLAUDE_SKILL_DIR}` becomes the skill's folder.
Arguments a skill names no place for follow its text as `ARGUMENTS: ...`, as Claude Code does.
The app runs none of a skill's `!command` lines; the crewmate runs what fits its task with its own shell.
The words before the skills tell the crewmate not to call a Skill tool for them, so Claude follows a user-only skill without the refused call.

A name that matches nothing arrives as a line saying it is not served and why:
no skill of that name is served,
its `SKILL.md` is unreadable or larger than 128 KB,
or the task runs on another computer,
whose files the home cannot read.
The crewmate tells the person in its report.

Antigravity lists the skills it is served in its instructions, and leaves out every user-only skill there (`docs/antigravity-client.md`, "Instructions"), as Claude and Pi leave them out of theirs.

## Checks

`namedSkills.test.ts` holds how names are read and what a crewmate receives;
`typedSkills.test.ts` holds which names a started task keeps;
`namedSkills.crew.test.ts` drives a Crewmate tab line,
a task's first prompt and a restarted conversation through the crew harness;
`antigravitySession.integration.test.ts` holds the Antigravity list;
and the journey `tests/e2e/named-skills.spec.ts` reads the stand-in model's requests on a Pi crewmate.
