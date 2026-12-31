# 0108 — A held cheer says who, comments are one box, a post's medals stand where they were earned

**Date:** 2026-12-31 · **Status:** accepted · **Changes:** 0045 and 0076 (the post's page), 0039 (what holding an icon does)

## Context
The user on a post's page: "remove see who cheered. on holding the cheer button it should open a popup showing all people who cheered along with the number on top", "the comment box doesn't look good. delete buttin should be icon and fix the style", "this comment button is redundant, its redirectinf me to same page", and on exercises: "the whole exersize should have pr icons incase of any prs".

## Decision
- **Holding a cheer button opens who cheered**, wherever the button is: the number, then the people, a tap on one opens their profile. Who may see it is as before: whoever may see the post, less people blocked. A tap still cheers. With no cheers a hold says "No cheers yet". A screen reader has "See who cheered" as an action of the button (`IconAction hold`).
- **What a sheet reads comes along:** a sheet is drawn at the app's root, so the list is given the signed-in query client.
- **One box to comment** (`features/social/Comments.tsx`): its placeholder names it, the arrow in it sends, and it grows to five lines. A comment that couldn't be sent stays in it, with why. Each comment is one row; a bin deletes after asking, a flag reports.
- **The comment button opens the post to write**, with the box ready above the keyboard. On the post's own page there is no such button.
- **A post's medals** stand on the exercise and the set that earned them, as on your own workout (`PrsMark`, ADR 0024). A figure its owner keeps back is named without its number.
