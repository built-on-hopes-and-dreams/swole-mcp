# Bottom tabs (the pill)

**Status:** in progress (Dashboard, Lifestyle, Progress and Library live; Network is friends)
**Owner area:** mobile | shared

## What
Five tabs on a floating piece of glass, the pill: Network, Lifestyle, Dashboard, Progress, Library. The app
opens on Dashboard. The pill goes away as a page is scrolled down and comes back on the way up and at the top (ADR 0106).
Tap a button to open its tab (ADR 0043, 0064: no swiping); tap the open one to go to the top of its page. Dashboard shows a month of training as a calendar: tap a day for what was
done on it or is planned for it, then a workout to open it; a green tick above each day with a workout done, an empty ring
above a planned one (ADR 0113). Lifestyle shows one day of food, sleep, body and
steps (behind the health-data consent on first use). Progress shows training over 4 or 12
weeks: the weeks, the lifts, the muscles and the latest workouts (ADR 0093).

## Where
- mobile: `apps/mobile/src/app/(app)/(main)/(tabs)/` (layout + one file per tab; Dashboard is `index.tsx`)
- mobile: `apps/mobile/src/navigation/tabs.ts` (order, labels, glyphs)
- mobile: `apps/mobile/src/ui/pill/` (`TabPill.tsx` the bar, `hide.ts` when it goes and comes, `pill.ts` where it stands now, `TabScrollView.tsx` the scroll view of every tab's page, `room.ts`, `useOnPill.ts` for what stands on it), `ui/PlannedList.tsx`, `features/tabs/TabPlaceholder.tsx`
- mobile: `apps/mobile/src/ui/TabSkeleton.tsx` (`TabBody`: a tab's content, a skeleton until first opened), `features/calendar/` (Home's calendar, month by arrows; `MonthDays.tsx`, the one month of days that Home, a routine and every day picker draw; `MonthPage.tsx`, `marks.ts` lifestyle marks)
- mobile: `features/progress/` (`Training.tsx` weeks and strength; `MuscleTrends.tsx` the body; `LiftOverTime.tsx`; `lifts.ts` lifts to follow, phone-only), `app/(app)/(main)/progress/` (`lift`, `lifts`, `workouts`), `features/trends/` (the range and the weeks card every page of trends uses), `ui/WeekBars.tsx`
- shared: `progress.ts` (weeks, weekly training, weekly diet and sleep, relative strength, sessions against the night before)
- shared: `packages/shared/src/theme.ts` (glyph slots `tab.*`); art in `apps/mobile/src/theme/glyphs.tsx`

## Per tab
- Network: search, the heart, the QR code, this week's board, then friends' posts (social.md, ADR 0076).
- Lifestyle: food, sleep, body and steps for a day (diet.md, body.md, sleep.md).
- Dashboard: start workout, routines, the stats card (duration and volume, then workouts and distance, or sets where nothing went a distance, over 7, 14 or 30 days with the change against the days before; ADR 0107), calendar with lifestyle marks, then the 3D body and radar for the same days (ADR 0067).
- Progress (ADR 0093): over 4 or 12 weeks, volume, workouts, sets and time (one drawn by week, a tapped bar says its week with its PRs); Strength, the lifts followed (picked, else the three most trained) with a line through each workout's best, or each week's past 12 workouts (`liftTrend`), each opening its own page with its 1-rep max, strength against body weight and the weight trend; Strength by muscle, whether the lifts that train each go up or down, on the 3D body (ADR 0122), each muscle opening to its lifts; the three latest workouts and See all. With no workout, one line. Body, food, sleep and steps have their trends in Lifestyle (body.md, diet.md, sleep.md).
- Library: templates, routines, exercises.

## Decisions
- Expo Router's bottom tabs (`expo-router/js-tabs`, ADR 0114) (ADR 0043, 0064). The pill blurs the pages, so it is drawn beside them; the navigator's bar draws nothing and hands it the state (`HandToPill`, ADR 0106).
- The light is on the tab the navigator's state says is open, never on where the pages have slid to (ADR 0106). Switching section plays the `go` haptic (ADR 0032).
- Every tab is preloaded at launch as an empty page (Home with its greeting), with no title: the lit tab says where you are (`ui/TabScreen`, ADR 0074). Its content sits in `TabBody`, which shows a skeleton laid out as that tab's content until the tab is first opened (pulsing only while its tab is open), then draws the content a frame after the tab is first focused (ADR 0042, 0044).
- Pushed screens (workout, profile, exercise) live in the `(main)` stack above the tabs and cover the pill.
- Progress and the calendar marks read the phone's store live (shared reads, `useLocal` on the mark tables), so what an agent logs through MCP shows as it syncs. Weeks end on today, called the last 7 days; steps leave today out until it is over; the comparison of short nights against the rest waits for `SLEEP.compareMinEach` sessions each side (ADR 0057).

## Gotchas
- Every tab's page scrolls in `ui/Screen`, which uses `TabScrollView` inside a tab: a page with a scroll view of its own would leave the pill where it is.
- What stands at the bottom of a tab's page sits above the pill (`barBottom`, `useBottomSpace`) and moves with it (`useOnPill`).
- A sideways list inside a tab is a plain sideways `ScrollView`; anything that claims sideways drags itself must give way to an upright one (ADR 0064, `test/swipes.test.mjs`).
- A new tab needs a route file, an entry in `navigation/tabs.ts` and a `tab.*` glyph in every theme.
