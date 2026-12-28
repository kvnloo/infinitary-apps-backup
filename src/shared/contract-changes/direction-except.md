A standing direction may be saved for a whole project, named by its id or task key, and may leave some of that project's repositories out: a direction change takes an optional `except` listing those repositories by id or name, a direction's row carries `except` with each left-out repository's id and name, and each revision in its history carries `except` with their ids.
An older side never sends `except`, and reads a direction without it as one that leaves no repository out.
An older side asked to save a direction for a project's id or task key refuses it, as it did before.
