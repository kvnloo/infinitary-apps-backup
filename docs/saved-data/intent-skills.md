# The skills a task's intent keeps

A task's saved intent (`task_specifications.intent_json`) may carry `skills`: each skill the person named for it, by `name`, with the `arguments` a leading `/name` gave and `tab` on one a Crewmate tab line named (`docs/named-skills.md`).
No migration adds it: an intent saved before it carries no skills, so its task serves none again.
A Crewmate tab line that names a skill writes the intent once more with it, as a new revision of the task's specification.
A build from before it ignores the field, so a task it opens serves the skills its brief already holds and none again after a restart.
An export carries the intent without `skills`, so a task imports with none.
