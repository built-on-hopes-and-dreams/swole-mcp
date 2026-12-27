# 0045 — Shelves inside swiped tabs, card panels, history in Progress, feed covers, profile navigation, one small radio

**Date:** 2026-12-18 · **Status:** accepted; superseded by 0074 (`PageHeader`) and 0077 (the open card's outline) · **Builds on:** 0029, 0033, 0034, 0039, 0040, 0041, 0042, 0043, 0044 · **Supersedes:** 0040 on Finished workouts as a row under the Library shelves and on the feed showing every workout in full; 0041 on a shelf keeping the swipe at its end; 0039 on the choice tiles' size

**Nested swipes: superseded by 0064. The workout header and the presets row: by 0065.**

## Context
The user checked the swipeable tabs and the restyle on a device and asked for twelve changes on a
new branch, as a long-term overhaul rather than patches, with native work where it is the right
fix: Library shelves stopped scrolling inside the swipeable tabs; opening a muscle group moved the
page late; Add exercise belonged in the Exercises heading; the set options sheet was bloated, with
the rest picked like a duration; the workout header overflowed past 10 hours; some done rows and the
delete swipe showed square corners; set cards looked plain; workout history belonged in Progress;
the feed showed every workout in full; profiles had no way back; the profile's three preview
buttons looked like a demo; and the end-workout sheet's radio tiles overflowed the screen.

## Decision
- **Nested swipe (native).** A new local Expo module, `modules/nested-swipe` (Android), wraps each
  shelf's horizontal list in `NestedSwipeView`. On touch-down it asks its parents not to take the
  touch, so the Compose pager under the tabs can't steal a sideways drag from a shelf. A vertical
  move hands the touch back (the page scrolls). A sideways drag at the shelf's first or last card
  emits `onEdgeSwipe`, and the shelf moves to the tab beside (`tabBeside` in `navigation/tabs.ts`),
  so the tabs still change from a shelf's end; the shelf knows its tab from `TabBody`
  (`usePageTab`). Needs a native rebuild. On iOS the module draws a plain View: the pager there is
  a UIScrollView, which leaves an inner scroller its drags, and there is no edge hand-over yet.
- **In flow.** `ui/Collapsible` takes `resize`: with `instant` an opened body is in the layout
  flow (`height: 'auto'`) once its spring settles, so what is around it moves in the same frame as
  the content; with `spring` a change of height while open springs, as before. The muscles box is
  `instant`; an exercise card stays `spring`, so a set added still slides the cards below.
  `MuscleSummary` keeps only the showing page in the layout (the other absolute), and after a swipe
  the box eases between the two pages' heights.
- **Exercises heading.** The heading is the dumbbell, "Exercises", the count, and an Add chip at its
  end; the Add exercise button under the list is gone.
- **Rest after a set.** The set options sheet shows the rest as the kit's `DurationCell` (which now
  takes a start value, a maximum, a clear label and a format), opening the duration popover (Off
  clears it), with the presets as one row of equal chips under it. *Since 2026-12-26 a `DurationField`
  row without presets (0024).*
- **Workout header.** One row: back, then the session clock (fits to its column, shrinking to 60%
  before it would overflow) over the workout name, then the timer and End.
- **Card panels.** `cardPanel` makes each exercise card (in a workout and in the template editor,
  which share it) a rounded panel on `surface` with a stroke
  outline (`line` closed, `edge` open, `done` when every set is ticked); its inset is
  `cardContentInset`, which the Exercises heading and the workout header share. A done row's tint is its own clipped layer
  with the checkbox's radius; the delete swipe row and its red underlay keep that radius always, and a held or swiped row
  takes the panel's `surface` so it covers the underlay, and a lifted one adds `accentSoft` behind its content, so it
  stands off the panel while its `raised` cells still show.
- **History in Progress.** Finished workouts leave Library. The Progress tab opens with a Workouts
  shelf of the newest ten (`WorkoutTile`: date and medal, name, exercises, length and headline) and
  See all to `progress/workouts`.
- **Feed covers.** A feed post is a cover: the recap's scoreboard (`PostScore`), up to three
  catalogue photos of its exercises (`PostPhotos`, "+N" more photos on the last), and the exercise names; tap
  opens the post page, which adds the muscles and every set (`PostSets`). There are no photos of
  people on posts in the app, so the photos are the exercises' own.
- **Profile navigation.** A profile opens like every pushed screen: `PageHeader` with Back, the
  avatar, the name, and a line with the username, the account's lock or globe and the friend count,
  in its loading state too; a post's page has Back too. The main stack keys the profile route by username (`getId`), so opening
  a profile that is already in the stack brings that one forward instead of stacking another copy.
- **Share status.** Your own profile shows who sees what (`features/social/ShareStatus`): one line
  per audience with its mark (globe Everyone, friends Friends, lock Only me) and the sections it
  sees as tags, after a private account holds Everyone to Friends; the block opens Privacy. The S7
  preview moves to the corner menu (the place others' profiles have Mute, Block and Report); while
  on, a banner says whose view it is, with Back to you.
- **One small radio.** `ui/Radio` is the one radio mark, sized by the theme's new `type.mark` (18)
  with the theme's stroke. `ChoiceGroup` rows are compact (that size for the glyph or number, the
  label at body size with its tag wrapping), so every choice list, the end-workout audience first,
  fits a phone's sheet.

## Consequences
- The nested swipe and edge hand-over need a native rebuild and are not yet checked on a device.
- A new theme sets `type.mark`.
- Reopening a profile from deeper in the stack moves it to the top; Back from it goes to the screen
  that was under it before.
- What a cover reads from the library comes in as `PostCatalog`, because the share preview is drawn
  in a sheet, outside the signed-in scope.
- 2026-12-27: the catalogue's photos are out of posts (`PostPhotos` is gone). They were our idea, not the user's, and a photo in a post reads as the person's own.
