# The disk brake's budget

This row belongs to the table of budgets in `docs/test-cohorts.md`.

| File | Depends on | Budget |
| --- | --- | --- |
| `src/core/placed/diskBrake.integration.test.ts` | the Mac's own `lsof`, listing every open file of the account 30 times in the case that pauses, rearms and closes a writer, so its time grows with the programs running; runs on a Mac only, but for the case on the brake's own clock | 135 s on that case (Mac fastest 26.8 s with about 3,400 programs running); 30 s on each case of a log its holders share, and 60 s on the `beforeAll` that bundles the app's command process |
