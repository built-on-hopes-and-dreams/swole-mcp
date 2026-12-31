# 0093 — Progress is training; each Lifestyle subject keeps its own trends

**Date:** 2026-12-30 · **Status:** accepted · **Changes:** 0045 (the Workouts shelf in Progress), 0057 (Progress' five sections)

## Context
"progress tab should be improved, separation of concerns, and compacted. its too cluttered and faulty" (the user).
Progress was one page of five subjects (training, body, diet, sleep, and lifts beside both) under a shelf of workouts, with up to fifteen charts, all drawn at once and all waiting for the slowest read. The same weight chart stood in it and on the Weight page, and once more under
every lift. Food, sleep and steps showed there before, and after, the health-data consent that the Lifestyle tab asks for. Its figures disagreed with the rest of the app: see Faults.

## Decision
- **One subject, one place.** Progress shows training over 4 or 12 weeks: the weeks, the lifts, the muscles, the latest workouts. Weight, body fat, measurements and photos are the Weight page's; food's weeks are Food > Trends, sleep's (with how the lifts went after short nights) Sleep > See weeks,
  steps' the Steps card. Lifestyle's tab stays the day, and its consent now stands before all of them.
- **One chart a subject.** `features/trends/WeeksCard`: the figures over the whole range in a row, the tapped one drawn by week, the tapped bar said in words. Training, food, sleep and steps use it, with the one range switch (`useTrendRange`).
- **Detail on demand.** A lift is a row (its 1-rep max now, how far it moved, its line, its share of body weight); its charts are its own page. Muscle groups are the first five, then all.
- **Until lifts are picked, the three most trained in 12 weeks are followed.** Asking someone to choose before showing anything left the part empty for everyone who had not found it.
- **Nothing logged is one line,** never a chart with nothing in it.
- **Without the health-data consent** the Weight page shows weight alone (0073), and nothing that would be refused; what was logged before a withdrawal is exported or erased in Your data, as before, and photos stay reachable.
- The line of photo days is gone: Progress photos on the Weight page names the latest day and opens the timeline.
- **Charts say when and how much.** `ui/axis` gives the values the width they need, and time charts carry their first and last day.

## Faults this ends
- PRs were counted per record: a set that beat three bests was three "medals" here and one PR on its card. `weeklyTraining` counts achievements.
- A workout with no body weight of its own had its bodyweight sets left out here, and counted with the latest weight on its card and Home. Lifts likewise, and they ignored the exercise's own kg or lb.
- "Since maintenance" named the phase over the change of the range when the phase began before the range.
- A day's weight trend depended on the range asked for, since the average began 14 days before it. It now reads 90 days before (`BODY.trendLeadDays`), after which what is older weighs under 0.01%.
- The change over a range could start from a weigh-in before it. It is now between the range's own weigh-ins, and nothing with fewer than two.
- Today's steps so far pulled the week's daily mean down.
- Two sessions of a lift on one day drew a line straight down, and a light day read as strength lost: a lift is at the best of its latest week, its line runs through the weeks' bests, and each day is one dot.
- A nutrient nothing eaten lists was drawn as 0, a row each; those are one line now. The weight chart ran out of its card, a card in a card, and long values were cut ("8 h 00 …").
- A line across weeks with no reading looked measured: past 14 days it is dashed and quiet. The weight rate said "a week" twice, counted weigh-ins and could read "−0 kg".
- The muscle bars drew the top group's share as a target reached.

## Consequences
- `list_body`'s trend changes slightly at the start of a range, for agents too: the API and the app must both have it.
- A person looking for weight or food in Progress finds them under Lifestyle; What's new says so.

## Later
- 2026-12-31: "can we have a small trend in the strength exersize" (the user, whose lift was trained in one week and showed no line). A lift's line, number and move go by each workout, from the second one on; past 12 workouts in the range they go by each week's best, as before, so that light days don't hide where it goes. One workout is a dot at the end of a faint line.
