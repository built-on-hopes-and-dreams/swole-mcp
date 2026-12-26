# 0074 — One calm look, drawn only by shared parts

**Date:** 2026-12-25 · **Status:** accepted · **Changes:** 0032 (poster caps, outlined controls), 0033 (outlined rows), 0040, 0042, 0044, 0045 (`PageHeader`, `TabHeader`),
0073 (input boxes, page headers)

## Context
The user, over a day of real screenshots: "a single rounded floating smokey glass button with a back button similar to Apple design language (for all screens)", "the
header glass button should be full width. yes no outlines", "dashboard … dont need a glass header there", "all caps in library is also distracting, follow apple style",
"dropdowns and inputs fully rounded", "cards/groups look elevated and throw shadow", "i can see a black area above the bottom tabs … wamt to see the screen behind it".
And how: "i dont want minimum change, i want common components to be extracted so that in future such changes need small code change".

## Decision
**A screen says what is on it; parts in `apps/mobile/src/ui` say how it looks.** Changing the look is an edit of one part or one theme value.

| Look | One place |
|---|---|
| Page: header, footer, edges | `Screen` (`FloatingHeader`, `edgeFade`), `PageList` for a page that is a list, `TabScreen` for a main tab, `PageTitle` for Home's greeting |
| A surface (card, group, tile): fill, corners, shadow | `cardLook` in `energy.ts`, used by `Card`, `FormGroup`, `TileGrid` |
| Rows and the line between them | `FormGroup`, `GroupSlice` (a group drawn one row at a time by a long list), `GroupRow`, `RowLine`; `NavRow`, `ToggleRow`, `SettingRow`, `ChoiceGroup` |
| The day or month on show, with its arrows | `PeriodHeader`: nothing in it moves, "Today" keeps its place while hidden |
| Names of parts | `Section`, `Heading` (small, over a group), `SectionTitle` (large, on Home and the tabs) |
| Inputs at rest, edited, wrong | `FieldFrame` (`Field`, `SelectField`, `DateField`, `TimeField`, `DurationField`); numbers: `NumberCell` in `CellField` |
| What opens from an input | `picker/panel.ts`: with the field's own corners, on its edges |
| An exercise's photo | `ExercisePhoto` |
| Amounts against a target | `TargetRing`, `TargetBar`; a day's food: `IntakeChart` |
| Corners inside corners | `nest.ts` |
| Buttons and chips | `Button`, `TextButton`, `Chip` (`softFill`) |
| Words | `Text.tsx`: written as they are read, never in caps; the condensed face is for numbers only (`Figure`) |

- **The page is one sheet from edge to edge.** It runs on behind the glass header, the status bar, the footer's button and the tabs, and darkens toward the edges. Nothing
  cuts it off with a bar. So whatever floats over a page is solid: a button that is off, or a soft one, never lets the page's text show through.
- **A main tab has no title** ("the tab already shows what screen we r on"): no header either, its content starts under the status bar. Home greets you by name instead.
- **Nothing has an outline at rest** but a lone input on a page and a tick box: a group is its rows' frame. An outline means "you are in it" or "this is wrong".
- **A group knows it is one.** Controls ask `usePlace()` and drop their own frame, so the same `SelectField` stands alone or is a row, with nothing passed in.
- **One of a few is `Segmented` or a dropdown; chips are for several at once** or for short lists that wrap.
- **Rounded shapes inside rounded shapes are concentric** ("radius of concentric components must have same center"): inner corner = outer corner less the gap. It follows
  from two theme values, a card's corner (`radius.lg`, 28) and the gap (`space.nest`, 6): a control tucked into a corner has corner 22 and height 44, so it is a full
  pill; a row is 56, so a group of one row is a pill too. `nest.ts` works these out (`controlRadius`, `controlHeight`, `rowHeight`, `tuck`, `tuckEnd`), and nothing is set by hand.
  A picture inside a card's padding has `radius.md` (28 less 16). A tick box keeps its small corner: made concentric it would be a circle, and read as a radio mark.
- **Text keeps 16 on every side; a control keeps 6** (2026-12-26, the user on the exercise list: "the text is too close to the edge. check real design guide"). Apple's
  guide gives lists "a larger row height and padding" so content has "room to breathe", and grouped rows on iOS 26 keep about 15 above and below their text. Rows had 8, so
  the first and last lines of a tall row ran into the 28 corner. `textPad` in `nest.ts` is the one value; `GroupRow control` is for rows that hold inputs, cells or chips, whose
  own corners follow the group's. A mark at a row's end (ⓘ, a star, a lock) stands as far from the edge as the text does.
- **No text explains a feature.** An empty list says it is empty in a few words. Kept in view: errors, what someone agrees to, who sees what.

## Consequences
- `ui/look.test.ts` fails when a screen or feature draws its own shadow, caps, or line under a row. Its short list of exceptions says why each one is there.
- The running workout and the template editor keep their compact docked header (0034 to 0036): the sets need the height, and the clock and Finish stay in it.
- The page header has one line, so a screen's own actions sit at the end of the glass (`action`), its ⓘ too (`about`).
- Tried and dropped: soft colored lights behind every page. Side by side the user chose plain black.
- Rejected: a style prop per screen (the look would drift again); a UI library (none has this look, and each brings its own theming).
