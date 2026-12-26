A crewmate's `open_change` gains the optional `draft: true`, which asks the home to open an upstream contribution's new pull request from its fork as a draft, and `ready: true`, which marks that open draft ready for review once the person authorized it (docs/forge.md, "Contributing through an owned fork").
The home never marks a contribution's pull request ready on its own.
A home without this change would drop the unknown field, opening the pull request ready for review or marking nothing, so a computer refuses both to it and sends nothing.
A computer without this change never sends them.
