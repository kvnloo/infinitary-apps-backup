# Open an upstream contribution as a draft, and mark it ready when authorized

A person asked a crewmate to contribute a fix to a project they do not maintain as a draft pull request from their fork, and the crewmate found no way to ask for one: `open_change` had no draft field and left upstream contributions out of the project's own draft rule, so the only supported opening would have made the request ready for review.
Once such a draft was open, no tool could mark it ready either, so the person had to do it on the host.

The crewmate's `open_change` gains two top-level parameters, each its rule's one home:

- `draft`: "Open an upstream contribution's new PR/MR as a draft, when the captain asked."
- `ready`: "Mark that draft ready, once the captain authorized it, even in advance. Pass only title."

The host opens the request as a draft through the same saved-story publisher and never marks a contribution's request ready on its own, a prerequisite publication's included.
Whether the captain authorized `ready` stays the crewmate's reading of their words; the host holds it to the task's own open draft and refuses it beside any field but the title.
Where either does not apply, the answer says nothing was sent and when it does (`DRAFT_OPEN_WORDS`, `src/core/orchestrator/changePublication.ts`).
A computer that runs work refuses both to an older home, and says nothing was sent (`src/shared/contract-changes/open-change-draft.md`).
No first mate text changes, and no served sentence is removed or altered.
The parameters add 70 tokens to a crewmate's fixed context (a direct-pr Careful crewmate on Claude goes from 33,991, already over its 33,792 budget, to 34,061).
