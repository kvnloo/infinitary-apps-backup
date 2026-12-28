# A direction for a whole project, with chosen repositories left out

Outside issue #1480, which a maintainer marked pr-welcome: someone grouped several repositories into one project and asked for a delivery rule covering all of them but one; saving it for the project, by its task key or its id, was refused, and saving it for one repository could not leave another out.

What the first mate is now told:

- The `direction` line of `app_change` says a direction's scope may be a project by its task key or id, or any of its repositories' ids, and reaches the crewmates of every repository in it.
- The same line says `except` on add or revise leaves some of that project's repositories out, by id or name, so their crewmates never read it; a revise without `except` keeps the list while the project stays, and `except: null` clears it.
- Served directions carry `"except": "<repository names>"` on a direction that leaves repositories out, so the first mate sees where it does not apply; the crewmates of a left-out repository are not served it at all.

Homes: the scope and `except` rules are the `direction` line; what a direction leaves out is the served direction's own field.
The first mate's fixed context grows by about fifty tokens for the `direction` line's words.
