A task's `workPosture` gains the optional `held: true` beside the active `timed-wait` posture, when the wait is a hold the first mate set and not the task's own check-back.
A view that reads it counts the task as idle and draws the idle mark, and offers no Continue on a held task after an interruption.
An older view ignores it, keeps the task working, and offers what it offered before.
