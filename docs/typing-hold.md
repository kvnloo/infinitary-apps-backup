# The typing hold

A card that arrives while the person types in the window waits off the stage until they stop, so a decision does not take the window in the middle of a sentence (issue #1801).

| Piece | Where |
| --- | --- |
| Typing | `typingInWindow` in `src/renderer/src/app/typingHold.ts`; the pause, `TYPING_PAUSE_MS`, in `src/shared/typingPause.ts` |
| The hold | `arrivalsWhileTyping`, `holdOf` and `typingHeldCardIds` in `src/renderer/src/app/stackActions.ts`, over the stack's own hold (`reconcileStack` in `stack.ts`) |
| The release | `followTypingHold` and `watchTypingHold` in `typingHold.ts`, and `releaseTypingHold` and `arriveFromTypingHold` in `stackActions.ts` |

## What it holds

A card that arrives while the person types anywhere in the window waits off the stage until they stop (`arrivalsWhileTyping`).
It is held only where it would come to the front: arriving on an empty stage, or declared to take the stage (`holds_place`, `docs/card-authoring.md`, "Declared continuity").
A declared card arriving while the person types in the shown card is not held: it waits as new, one page away, as "Declared continuity" says.
Typing is the window having focus with the caret in a text field of the page,
such as the main message box or a card's reply field,
that holds words and took some within the last ten seconds (`TYPING_PAUSE_MS`).
A card's own frame is left out: the window cannot see its keys, and a card in front already keeps the stage while the person types in it.
The hold uses the stack's held-back cards, as the project focus does (`docs/project-focus.md`, "The card stack"): a held card stays open in its task, and its author's work goes on.
Command search lists a held card as New, where a card the project focus holds says Other project (`cardSearchRows.ts`).
The hold is window memory only and saves nothing.

## When the held cards come

The held cards come once typing stops: after a send or an emptied field, when focus leaves the field or the window, or after ten seconds with no words typed.
They come as if they arrived then (`releaseTypingHold`):
on an empty stage the first comes up,
and a declared card takes the stage,
unless focus then rests in the shown card's own field,
where it waits as new.
A card the person asks for comes at once:
a card they point at,
and the cards Put every card aside or bring them back brings back.
Only that ask comes through the typing hold:
the same card arriving again later while they type waits again.
The hold reads the field every quarter second while it holds a card, because a send clears the field from code, which fires no input event.
