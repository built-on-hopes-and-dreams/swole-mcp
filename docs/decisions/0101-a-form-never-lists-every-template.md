# 0101 — A form never lists every template: the week is what stands there

**Date:** 2026-12-31 · **Status:** accepted · **Supersedes:** 0098's row of days per template

## Context
0098 gave each template its own row of seven days. The user, with two templates: "IF I HAD 100 TEMPLATED I WILL SEE OF 100 TEMPLATED HERE." Beyond four, the rest hid behind a menu of all of them, with no search. "In turn" had the same menu. Before 0098 it was seven menus, "a long list of inputs".

## Decision
- **What is fixed stands in the form, what grows is behind a tap.** The week is one row of seven days. A day with a workout is lit, one without shows a plus. Under it, a row for each template that has a day, with its days: seven at most.
- **One sheet picks a template** (`features/templates/TemplateSheet`), for a day and for templates in turn. From nine templates on it has a search and keeps one height while its list changes.
- **Several days at once.** The sheet shows the week again with the tapped day lit; more can be lit before a template is picked for all of them. A template opened from its own row starts with all its days lit, and there a day is given or taken at once.
- **A sheet can hold a long list** (`dialog.sheet(…, { fills: true })`): it stands at a drawer's height, its content fills it, draws only the rows in view and ends above the keyboard. A sheet follows its page through `ui/live.ts`, so a template deleted or a day changed meanwhile shows in it.

## Consequences
- The form is as tall with a hundred templates as with one.
- The settings round of the phone check makes a hundred templates and plans a week with them, on a usual and on a narrow phone.
