# Lifestyle: diet, body and sleep — design

**Date:** 2026-12-18 · **Status:** proposed, waiting for the owner's approval (branch `claude/lifestyle-design`). No code is written until it is approved.

This document has four parts, written in order and kept apart on purpose:

- **Part 1, Requirements** is the business owner's view: who this is for, what problems it solves, what must be true for it to be worth building, and how we will know it works. It says *what* and *why*, never *how*.
- **Part 2, Design** is the engineering answer to Part 1: data, screens, sources, sync, agents, native work, costs and build order. Design items name the requirement they serve.
- **Part 3, Critique** records the independent review of the first draft (one reviewer reading as a skeptical lifter in India, then as a senior engineer checking claims against the code) and what changed because of it.
- **Part 4, Decisions for the owner** lists what only the owner can decide, with my recommendation for each.

---

# Part 1 — Requirements

## 1.1 Why we are building this

Swole today knows exactly what happens in the gym and nothing about the other 23 hours. A lifter's results are decided as much by what they eat, how they sleep and how their body changes as by the sets they log. Every serious lifter already tracks some of this somewhere else (a calorie app, a watch app, a notes file of weigh-ins, a camera roll of mirror photos), and none of those places know about their training. Their coach, more and more often an AI agent, has to be told everything by hand.

The opportunity is not "another calorie counter". It is **the one place where training, food, body and sleep sit on the same timeline**, readable and writable by the lifter's own agent, so questions like these have answers:

- "I'm cutting. Is my strength holding while my weight drops, and am I losing too fast?"
- "My squat session was terrible. Was it the four hours of sleep or the 1,400 kcal day before?"
- "I'm vegetarian and train six days a week. Am I actually getting enough protein, iron and B12, counting my supplements?"
- "Am I gaining muscle or just weight on this bulk?"

If a feature does not help answer a question like these, it is not in scope.

## 1.2 Who it is for

**Primary: the committed lifter.** Trains 3 to 6 days a week, logs every set in Swole, has a goal with a direction (gain muscle, lose fat, get stronger, peak for a meet or event). Willing to log food for weeks at a time during a phase, then lapses. Owns a phone; many own a watch or band.

Three people the product must serve well:

| Persona | What they do | What they need from us |
|---|---|---|
| **The phase lifter** | Runs cuts and bulks; weighs daily; logs food during a phase; eats out once or twice a week. | Fast logging including restaurant food, an honest weight trend through daily noise, targets that follow the phase, and proof that strength is holding. |
| **The recovery watcher** | Wears a watch, band or ring; reads sleep every morning. | Their device's data pulled in automatically, laid next to training, with plain explanations instead of mystery scores, and honesty about what their device can and can't measure. |
| **The agent user** | Talks to Claude (or another agent) as their coach. | Their agent can read all of it and log on their behalf ("log lunch: two rotis, dal, 150 g chicken"), and the phone shows the change at once. |

**Market note.** The owner and first users are in India. Mixed home-cooked dishes (dal, sabzi, roti, rice, paneer, curd), restaurant and delivery food with more oil and ghee than home food, vegetarian protein, fasting days (vrat, Ramadan, intermittent fasting), six-day work weeks and a different set of packaged brands and watches are normal here. Most Western food databases handle this badly. Indian food coverage is a launch requirement (D-3), not a nice-to-have.

**Not for (non-goals).**
- Clinical use: managing diabetes, kidney disease, eating disorders or any medical condition. Swole is not a medical device and makes no medical claims.
- People under 18 dieting to lose weight (X-6).
- Swole writing meal plans, diets or sleep prescriptions itself. As with training, **Swole records and explains; the user or their agent decides** (same stance as the MCP server's instructions today).
- Social competition on food, body or sleep numbers (no leaderboards for weight loss or calories).

## 1.3 What people use today, and where it fails them

| Today | What fails |
|---|---|
| General calorie apps | Slow logging, ads, Indian home and restaurant food missing or crowd-entered and wrong, no idea what you trained, weight trend is a raw zig-zag. |
| Indian diet apps | Good Indian food data, but built around a paid human coach and weight loss, not training; micronutrients shallow. |
| Micronutrient-heavy apps | Great nutrient depth, Western foods only, no training context. |
| Watch and band apps | Sleep staging of varying quality, an opaque "readiness" number with no link to the session you actually did. |
| Notes app and camera roll | Weigh-ins and photos with no trend, no comparison, photos mixed into the personal gallery. |

Our edge has to be: **training context, honest numbers, agent-native, Indian food that is right, and speed.**

## 1.4 Product principles

1. **Logging is the product.** If logging is slow, nobody gets to the insights. Every common log has a time budget and is tested against it.
2. **Every number is defined and traceable.** Each figure has a written definition (Part 2 gives the formulas), a unit and a source. Tapping a number says where it came from. No black-box scores.
3. **Missing is not zero.** A nutrient a food doesn't list is "not measured", a night without data is a gap, and totals with gaps say "at least".
4. **Swole records and explains; the user or their agent decides.** Swole computes descriptive figures (trend, efficiency, averages, how today compares with your normal). Targets are chosen by the user or set by their agent; Swole's calculator proposes and shows its formula, and Swole never changes a target by itself.
5. **Health-safe by design.** No shaming, no red "over budget" alarms, no streak guilt. Guardrails on extreme targets (X-6). A way to hide numbers.
6. **Private by default.** Body, diet and sleep data is only the user's until they choose otherwise. Progress photos are the most private thing in the app.
7. **Offline first.** Everything that can be logged can be logged with no network, like workouts today.
8. **One truth per day.** When two sources report the same night or weigh-in, the user sees one, and knows which.
9. **Live everywhere.** Anything an agent can change shows up on every open screen at once (standing project rule).
10. **Undo everything.** Every delete, copy and bulk action the user takes can be undone from the snackbar that confirms it.

## 1.5 Requirements — Diet

Each requirement has an id, the requirement, and how we will know it is met.

**D-1 Log what you ate, fast.**
- Search foods by name in English, common Indian names and Hinglish (roti/chapati, dahi/curd, bhindi/okra, "aloo paratha"), with meaning-based matching.
- Log a portion in grams, millilitres, or a household measure ("1 roti", "1 katori", "1 cup", "1 scoop", "half plate", "30 ml peg").
- Re-log in one tap: recent foods, frequent foods per meal, yesterday's same meal, a saved meal.
- Copy a whole meal or day to another day; edit any past day.
- Quick add: calories, macros and alcohol with a label, for meals with no better match.
- *Met when:* a repeat food is logged in at most 2 taps and 3 s; a new food found by search and logged with a measure in under 15 s (median over 20 scripted tries on a mid-range Android phone, measured with timing lines).

**D-2 Mixed dishes and your own recipes.**
- Build a recipe from ingredients by weight, say how many servings it makes or weigh the cooked pot, and log servings or grams of it.
- Make your own food from a nutrition label.
- Saved meals: a group of foods logged together ("usual breakfast").
- *Met when:* a home recipe of 8 ingredients is built in under 2 minutes and logs in one tap afterwards; editing a recipe never changes past logs unless the user chooses to apply it to past entries.

**D-3 Indian food that is right.**
- At launch: the 300 most commonly eaten Indian home dishes, staples, snacks and fasting foods (sabudana, kuttu, singhara), plus 50 restaurant and delivery dishes (butter chicken, paneer tikka masala, biryani, thali, dosa, chole bhature) as restaurant versions with "full plate / half plate" measures. All with sourced values and Indian household measures. (Data source: owner decision O-1.)
- *Met when:* each of a 350-food list written before building is found by its usual name or Hinglish name in the top 3 results; each has energy, protein, fat, carbohydrate and fibre; and 50 of them, checked against published analysed values, are within ±15% on energy and protein.

**D-4 Packaged foods.**
- Scan a barcode to find a packaged food.
- When a barcode is unknown, photograph the nutrition label and have the values read into a new food for the user to check.
- *Met when:* a scanned known product is logged in under 5 s; on 100 Indian labels, the label reader fills energy, protein, fat and carbohydrate correctly in 90% of cases.

**D-5 Describe it in words.**
- Type or dictate "2 rotis, a bowl of dal and 150 g chicken curry" (or "do roti, ek katori dal") and get matching entries to confirm, on the phone, offline.
- An agent can do the same through MCP.
- *Met when:* on a written test set of 100 descriptions, 30 of them Hinglish, the right foods and portions come back for 80% before any correction.

**D-6 Targets that follow training** (calculator: O-12).
- Daily targets for energy, protein, fat, carbohydrate and fibre, optionally different on training days and rest days.
- A day's kind is known in the morning and doesn't jump in the evening: it comes from the routine's plan for that day, or the user's "training day" switch, and is fixed once the day ends.
- Targets tied to a goal phase: cut, maintain, gain, with a chosen weekly rate.
- A setup calculator proposes targets from weight, height, age, sex and activity, shows its formulas, and the user accepts or edits. Agents can propose targets too (X-6 says how an agent's proposal is confirmed).
- *Met when:* a user with a routine sees the training-day target all of Monday (push day) and the rest-day target all of Tuesday without doing anything, and last week's targets never change after the fact.

**D-7 Know your real energy needs.**
- From the weight trend and logged intake over recent weeks, estimate actual daily energy expenditure, with a range, and show how it moves.
- Never auto-change targets from it; offer "update target to match" for the user to accept.
- The estimate is "expenditure in terms of your log": if someone logs 15% less than they eat, the estimate is 15% lower too, which is exactly the number their targets need, since targets are met in logged calories. The app says so in the info sheet.
- *Met when:* with 14 complete days and 10 weigh-ins, the estimate appears; on simulated 8-week datasets with known expenditure, daily weight noise SD 0.5 kg and a steady 10–20% under-reporting, it lands within 150 kcal of (true expenditure − unlogged intake) after the first 4 weeks in 80% of runs.

**D-8 Nutrients beyond macros.**
- All nutrients the food data carries (about 40), with daily reference values for the user's age and sex from India's ICMR-NIN 2020 values. Shown as share of reference, with how much of the day's food had no value for each.
- The nutrients that matter most for the user pinned on top, proposed from the diet type they pick (vegetarian, eggetarian, vegan, non-vegetarian; vegetarian and vegan propose B12, iron, zinc, calcium, vitamin D, omega-3); the rest one tap away.
- *Met when:* any day shows every nutrient with total, reference and coverage.

**D-9 Water.**
- Log water in taps of the user's glass or bottle size, with a daily target.

**D-10 Food around training.**
- Meals carry a time. The day view shows meals and the workout on one timeline: what was eaten before and after the session, and protein per meal.
- *Met when:* the workout recap shows food eaten in the 4 hours before and the 2 hours after.

**D-11 Supplements and daily routines.**
- Supplements are foods with per-serving amounts: creatine, whey, B12, vitamin D, fish oil, iron, multivitamins, pre-workout with its caffeine. They count toward nutrients (a B12 tablet ends a false "low B12").
- A daily stack: a set of items (the supplement stack, "morning chai ×2") that is logged each day with one tap, or automatically if the user chooses.
- *Met when:* a user with a 4-item daily stack logs it in one tap; creatine shows in the day and the supplement list.

**D-12 Fasting days.**
- A day can be marked fasting (vrat, Ramadan, a fasting day of intermittent fasting); it counts as a complete day, uses its own target if the user set one, and isn't shown as "nothing logged".
- Meal slots can be renamed and moved (sehri at 4 am, iftar).

**D-13 Report a wrong value.**
- Any catalogue food has "Report a value" so data errors reach us; the user can also correct it into their own copy.

## 1.6 Requirements — Body

**B-1 Weigh-ins with an honest trend.**
- Log weight in a few taps, any number of times a day, with time and optional note.
- A smoothed trend line that ignores daily water noise, the weekly rate of change (over 14 or 28 days, user's choice), and the change over the current phase.
- Weigh-ins from a smart scale (through Health Connect) arrive by themselves.
- The rate is shown with its range, since two weeks of noisy weigh-ins can't pin it down closely.
- *Met when:* on simulated data with a true 0.5 kg/week loss and daily noise of SD 0.5 kg, the 28-day rate is within ±0.15 kg/week of the truth in 90% of runs and the 14-day rate within ±0.4 kg/week, with the truth inside the shown range in at least 80% of runs; a single 1.5 kg spike moves the trend by at most 0.2 kg.

**B-2 Measurements.**
- Tape measurements at standard sites: neck, shoulders, chest, upper arm (left/right, relaxed and flexed), forearm, waist at navel, waist at narrowest, hips, thigh (left/right), calf (left/right). The user picks which sites they track; each site has a picture of where to measure.
- *Met when:* a round of 8 sites takes under 90 s.

**B-3 Body fat and composition.**
- Log body fat % from any method (scale, DEXA, calipers, estimate), with the method kept, since methods disagree.
- Offer the US Navy circumference estimate from the user's tape measurements, labelled as an estimate.
- Show lean mass and fat mass derived from weight and body fat.
- Import body fat, lean mass, bone mass, body water and BMR from a scale through Health Connect.

**B-4 Progress photos.**
- Front, side and back photos with a guide outline and the last photo faintly overlaid, so poses and distance match.
- Compare any two dates side by side or with a slider; see a timeline.
- Photos never appear in the phone's gallery, carry no location, and are never shared unless the user shares one on purpose.
- *Met when:* a three-pose session takes under 60 s; no other app can see the photos.

**B-5 Body and strength together.**
- Body weight on each workout comes from the user's weigh-ins, not a profile field typed once.
- Progress shows strength relative to body weight and strength next to the weight trend, so a cut can be judged.

**B-6 Height** stays on the profile.

**B-7 Cycle markers (optional).**
- Users who choose to can mark period days (by hand or from Health Connect) so weight changes across the cycle are visible on the weight chart. Off by default; never shared.

## 1.7 Requirements — Sleep

Sleep is not "hours slept". The questions are: how much, how well, how regular, and does it affect training.

**S-1 Every night, from the best source available.**
- Import sleep from Health Connect (any watch, band, ring or phone app that writes there), with stages where the source provides them.
- Manual entry when there is no wearable: fell asleep and woke up (prefilled with the usual times), with "More" for in-bed time, time to fall asleep, awakenings and minutes awake. Naps the same way.
- A morning check-in of 3 taps: how rested (1 to 5), quality (1 to 5), optional tags.
- Before the acceptance criteria are fixed, we test what the 8 best-selling wearable brands in India actually write to Health Connect (stages, heart rate during sleep, HRV, breathing rate, SpO2, skin temperature) and show each user what their source can give.
- *Met when:* a wearable user opens the app in the morning and last night is there within seconds of opening; a manual user logs a night in under 10 s with the two fields.

**S-2 The metrics.** Each night shows, where the data allows (Part 2 defines each one exactly):
- Time in bed, total sleep time, time to fall asleep, time awake after first falling asleep, number of awakenings, sleep efficiency.
- Stage minutes and shares: light, deep, REM, awake.
- Sleep start, sleep end, midpoint (and time in bed, when the source gives it).
- Overnight vitals when a source provides them: lowest heart rate, HRV, breathing rate, blood oxygen, skin temperature change.
- How rested and quality (from the check-in).
- *Met when:* each figure, tapped, shows its definition and source; figures the source can't give are absent, not zero.

**S-3 Over time.**
- Daily total sleep (main sleep plus naps) as the headline; timing metrics from the main sleep.
- 7-day and 28-day averages.
- Sleep need (user-set, with a proposal from age guidance) and sleep debt over the last 7 days.
- Regularity: how much sleep start, sleep end and midpoint move night to night, and a regularity score when the source gives a full sleep/wake record.
- Work-day versus free-day timing difference ("social jet lag"), with work days set by the user.
- Shift workers and split sleepers: any sleep block can be marked main.

**S-4 Recovery signals, explained.**
- Each morning, last night's lowest heart rate, HRV and sleep, and how the past week's average of each compares with the user's own normal, in plain words ("HRV this week lower than your normal"). One night alone swings too much to judge; the week is what's compared.
- Whether there is also a single readiness score is owner decision O-4.

**S-5 What affects sleep.**
- Tags on a night (late caffeine, alcohol, late meal, late training, stress, illness, travel, screens in bed), the first four filled automatically from data we already have.
- After 4 weeks of data, simple comparisons: "nights after training within 3 h of bed: 34 min less sleep on average (9 nights vs 21)", always with counts, only when there are enough nights.

**S-6 Sleep and training.**
- Each workout shows the night before it. Progress lays sleep against session performance.

## 1.8 Cross-cutting requirements

**X-1 Speed.** Opening the Lifestyle tab shows today at once from local data (zero-lag rule).

**X-2 Lifestyle tab.** One place for today: food against target, last night's sleep, latest weight and trend, steps. Each opens its own section. Arrows and a calendar move between days.

**X-3 Progress tab.** Workout history and analysis (as planned in `tabs.md`), plus trends over weeks and months with training: weight and strength, intake and expenditure, sleep and performance, measurements, photo timeline.

**X-4 Dashboard calendar.** Days show small marks for food logged, sleep recorded and a weigh-in, beside workouts.

**X-5 Agents.** An agent with permission can read and write food logs, foods and recipes, supplements, targets (as proposals, X-6), weigh-ins, measurements, body fat, sleep nights and check-ins, through MCP, with versions, undo and audit like workouts. Agents never see progress photos or cycle markers (recommended; O-5). Reading lifestyle data is a separate permission from reading training, chosen by the user. Every agent change shows live on open screens, marked as the agent's.

**X-6 Health safety.**
- An energy target below the floor (Part 2) or a loss rate above 1% of body weight per week saves only after the user confirms in the app once for that plan, and again only if a later change goes further past the line. An agent can propose such a plan; it takes effect when the user confirms it in the app.
- Users under 18 (O-14): no cut phase and no deficit; maintain and gain targets are shown; diet focuses on protein and nutrient quality.
- A "hide numbers" switch hides calories, body weight and every figure that reveals them (Part 2 lists them), keeping trend direction and food logging.
- No language of failure. Over target is "above target", never red.
- All copy is reviewed against these rules before release.

**X-7 Privacy, sharing, deletion.**
- Diet, body and sleep are private by default. The user can show friends a diet, body or sleep summary through privacy settings.
- Progress photos are never in any feed. A user can share one photo on purpose.
- Export all lifestyle data as files. Delete the account, and everything goes, photos included.
- India's Digital Personal Data Protection Act 2023 and its Rules: consent notice for health data, deletion on request, a grievance contact.

**X-8 Sync and devices.** Everything syncs across the user's phones like workouts, including imported wearable data, so agents and a second phone see it.

**X-9 Units.** Food in g or oz, volumes in ml or fl oz, energy in kcal or kJ, tape in cm or in, body weight in kg, lb or st, following existing unit preferences.

**X-10 Data honesty and licences.** Every food shows its source; an attributions page lists all datasets and their licences, and agents receive attribution with Open Food Facts data.

**X-11 Reminders (opt-in).** Weigh-in, meal logging, morning check-in and daily stack reminders, each off by default, using the existing reminder system.

**X-12 Steps** (O-10). Daily steps imported from Health Connect with an optional step target, shown on the day and next to the expenditure estimate.

## 1.9 How we measure success

Measured from synced data the app already stores (which entity, when, written by the app or an agent), plus timing lines in test builds. Whether to add consented in-app analytics is O-9.

| Measure | Target at 8 weeks | If missed |
|---|---|---|
| Activation: active lifters with any lifestyle data in their first 2 weeks | 60% | below 40%: revisit the Lifestyle tab and onboarding |
| Diet retention: users logging food on 5+ days a week, 4 weeks after starting | 35% | below 20%: logging speed and food coverage work before anything else |
| Re-log share: entries made by one-tap re-log, stack or saved meal | 50% | below 30%: the empty-search screen isn't surfacing the right foods |
| Sleep coverage: nights with data in the last 28 | 80% wearable, 50% manual | below 60% / 30%: importer or reminder problem |
| Weigh-in habit: median weigh-ins per week among body users | 4 | below 2: weigh-in flow or reminder |
| Agent share of lifestyle writes | tracked, no target | n/a, informs MCP investment |
| Value reports per 100 active diet users per month | under 2 | above 2: data review before growth |

## 1.10 Scope

Everything in sections 1.5 to 1.8 is in scope. Part 2 gives the order of building; order is not a cut. What the owner must decide is in Part 4; where a decision there touches a requirement here, the requirement names it, and the owner's answer may change it.

---

# Part 2 — Design

## 2.1 Shape of the solution

```
Lifestyle tab (today)            Progress tab (history, analysis, trends)
   │                                  │
   ├── Food day ── log food ── recipe / food editor ── barcode / label scan ── describe
   ├── Sleep night ── manual entry ── check-in
   └── Body ── weigh-in ── measurements ── photos
            │
   per-user SQLite  ◄── Health Connect importer (per user, foreground + background)
            │  outbox / pull (ADR 0008, 0030)        photo upload queue (separate)
   API /sync, /v1/commands  ◄── MCP agents          private Storage bucket
            │
   Postgres (RLS + agent policies)
   Food catalogue: server tables (for agents)  +  food pack (device-wide, read only, same ids)
```

New things follow the patterns the app already has: synced entities in one registry (ADR 0008, 0029), commands with scopes and undo (ADR 0026), live pulls and live editors (ADR 0030), units as data (ADR 0007), theme-styled kit components (ADR 0002, 0032). New ADRs from 0045.

## 2.2 Units (new ADR, superseding ADR 0007 for nutrient masses)

- Body values SI as today: kg, m, ratios 0–1, W for BMR.
- **Energy in joules**, as ADR 0007 and `units.ts` already say (targets, quick add, food data), shown in kcal or kJ. The food data's `energy_kcal` becomes `energy_j` at import (× 4184).
- **Nutrient masses** keep their dictionary unit, named in the key (`protein_g`, `iron_mg`, `vitamin_b12_ug`), per 100 g of food. Converting iron to kg would make every value unreadable to people and agents; the key carries the unit, so a value is self-describing. Food amounts in grams, the second exception, because nutrients are per 100 g; a new quantity `food_mass` (g, oz) in `units.ts` serves X-9. Volumes in m³ like `fluid_volume`.
- MCP server instructions get one paragraph saying exactly this, replacing "every value is SI" with "SI, except nutrient masses, whose unit is in their key, and food amounts, in grams".

## 2.3 Time and days

- Every dated document stores `at` (ISO with offset, the offset where it happened) and `day` (the civil date at `at` in that offset). There is no user-wide time zone today (routines carry their own), and none is added: the offset of the event decides its day, so a weigh-in in Dubai at 7 am belongs to that local morning.
- A sleep block's `day` is the date of waking in the offset at waking (Health Connect gives `endZoneOffset`). Regularity is computed on local clock time; a night with a different offset from the night before is marked `travel` and left out of regularity and social jet lag, but counted in totals.
- A day's **kind** (training or rest, D-6) is stored on a small `day_status` document once the day starts being used (first log, first view after midnight): from the routine's plan for that date (`resolveRoutine`) if the user has an active routine, else rest; the user can switch it. When the day ends it is fixed. A finished workout changes the kind only if the user turned on "a workout makes it a training day" (pref). So targets never move after the fact, even if a routine later carries a missed workout.

## 2.4 Data model

### Storage shape

Today every synced entity has its own Postgres table and its own hand-written branch in `sync_pull`, `sync_push_rows` and `command_commit_rows`, with columns `id, user_id, doc, updated_at, deleted_at, sync_seq, sync_by` (migration `20261217083700_instant_sync.sql`). Adding 13 entities that way is about 50 hand-written SQL branches, against ADR 0008's "registered, not special-cased". Two ways (O-8):

- **A (recommended): one `user_documents` table for every owner-only synced document**, existing ones moved in by a migration (workouts, templates, routines, exercise prefs, the user's own exercises, shares; catalogue exercises stay in their catalogue table, since they have no owner; friends already read shares and workouts only through the security-definer `social_*` functions of ADR 0029, so owner-only RLS holds): `(user_id, entity, id, doc, updated_at, deleted_at, sync_seq, sync_by, day, at, kind)` with `day`, `at`, `kind` filled by a trigger from the doc for indexed range reads, RLS owner-only, agent policies per entity group. `sync_pull`, push and commit become one generic path each. Following AGENTS.md "Overhaul over patch"; pre-launch, so no old tables are kept.
- B: one table per new entity, with the SQL branches generated from the registry by a script and checked by a test.

### Entities

| Entity | Id | What it holds | Serves |
|---|---|---|---|
| `food_entry` | uuid | `day`, `at`, `meal` slot id, `food` ref (id, source, name) or null for quick add, `amount` in the food's basis unit, `portion` (measure label, amount per unit, quantity), `basis` and `nutrients` frozen at logging (quick add: basis 1 unit, amount 1, its own nutrients, alcohol included), `origin` (`search`, `barcode`, `label`, `words`, `recent`, `copy`, `stack`, `saved_meal`, `quick`, `agent`), `note`. | D-1, D-10, D-11 |
| `food` | uuid | The user's own food or supplement: name, brand, barcode, `kind` (`food`, `supplement`, `recipe`), `basis` and `nutrients` (see below), `measures`, `source` (`own`, `label`, `off:<barcode>`, `copy:<catalogue id>`), recipe `ingredients` (food ref, grams, frozen nutrients), `yieldGrams`, `servings`. | D-2, D-4, D-11, D-13 |
| `saved_meal` | uuid | Name and items (food ref, grams, portion). Logging writes one entry per item. | D-1 |
| `daily_stack` | uuid | Name, items, `auto` (log each day by itself), meal slot, time. Auto-logging runs on whichever phone opens first that day (or the background task); each entry's id is a name-based UUID (v5) of stack id + day + item, so two phones make the same ids and the server keeps one. | D-11 |
| `nutrition_plan` | uuid | `from` day, `phase`, `rate` (kg/week), per day kind (`training`, `rest`, `fasting`) energy (J), protein, fat, carbohydrate, fibre, water; `pinned` nutrients; `status` (`active`, `proposed`); `confirmedAt` (set by the app only, see guardrail). A new plan starts on a day; past days keep theirs. | D-6, X-6 |
| `day_status` | uuid | `day`, `kind` (`training`, `rest`, `fasting`), `complete` (bool), `fixed` (bool). | D-6, D-7, D-12 |
| `water_entry` | uuid | `day`, `at`, volume m³. | D-9 |
| `body_entry` | uuid | `day`, `at`, `kind` (`weight`, `body_fat`, `lean_mass`, `bone_mass`, `body_water`, `bmr`, `circumference`), `site` for circumferences, `value` SI, `method` (`scale`, `tape`, `dexa`, `bia`, `calipers`, `navy`, `estimate`, `manual`), `source` (`manual`, `agent`, `hc:<package>`), `externalId`, `note`. | B-1, B-2, B-3 |
| `cycle_marker` | uuid | `day`, `flow` (from Health Connect `MenstruationFlowRecord` or manual), `source`, `externalId`. | B-7 |
| `body_photo` | uuid | `day`, `at`, `pose`, `storagePath`, `width`, `height`, `uploaded` (bool). Image bytes in private Storage, never in the row. | B-4 |
| `sleep_block` | uuid | `day` (waking date), `main` (bool), `inBedAt?`, `outOfBedAt?`, `segments` (`{start, end, stage}`, stage in `awake`, `light`, `deep`, `rem`, `asleep`, `out_of_bed`; always present: a manual night is one `asleep` segment from fell asleep to woke up), `reported` (optional, any source: `trySleepAt`, `awakenings`, `awakeS`); `vitals` with each value's method (`minHr5m` bpm, `hrvRmssdMs`, `respiratoryRate`, `spo2Avg`, `spo2Min`, `skinTempDeltaK`); `source`, `externalId`, `tags`. | S-1, S-2, S-5 |
| `sleep_checkin` | uuid | `day`, `rested` 1–5, `quality` 1–5, `tags`, `note`, `at`. | S-1, S-5 |
| `steps_day` | uuid | `day`, `count`, `source`. | X-12 |
| `lifestyle_prefs` | uuid (one per user) | Diet type, step target, measurement cadence, sleep need, work days, tracked sites, preferred source per kind, hide numbers, glass and bottle sizes, meal slots (name, usual time), protein-per-meal amount, rate window (14/28), calculation basis (see 2.6), cycle markers on/off, reminder switches, "workout makes it a training day". | many |

Derived figures (totals, trend, expenditure, sleep metrics, baselines, comparisons) are **never stored**: they are pure functions in `packages/shared` computed from the entities above, like routines and records today. The phone memoises them per day; nothing derived syncs.

**One nutrient shape.** Every food, catalogue or own, has `nutrients` for one `basis`: `{ amount, unit }` with unit `g`, `ml` or `unit`. Catalogue foods are 100 g (or 100 ml for drinks); a tablet or capsule is 1 unit, so a B12 tablet needs no made-up mass. Entries store the amount in the basis unit, so the total is always nutrients × amount ÷ basis amount, one formula everywhere.

**Frozen nutrients.** An entry copies its food's per-100 g nutrients when logged, so it reads the same after a catalogue or recipe change, needs no join, and an agent gets a whole day in one document. When we correct a catalogue food, or the user edits a recipe, the app offers "apply to past entries" (one command, audited and undoable); nothing changes the past silently.

### Profile body mass is removed (no fallback)

`profiles.body_mass_kg` goes. The user's weight at any moment is the latest `weight` body entry at or before it. One migration, in this order:

1. For each profile with a body mass, insert one `body_entry` (`kind: weight`, `source: manual`) dated at `onboarded_at`.
2. Backfill `workouts.doc.bodyMassKg` where it is null with that profile value, so old workouts keep their bodyweight volume, records and medals.
3. Drop the column, and change `profiles_onboarded_complete` and `isProfileComplete` so onboarding is complete with a first weigh-in instead.

Every reader changes to the weigh-in: onboarding's body step writes a `body_entry`; `active.ts` `finish` (the snapshot is taken at finish today) takes the latest weigh-in at or before the workout's start; `fallbackBodyMassKg` in `exercise-stats.ts` and `performance.ts` and `summaryInputKey` read the weigh-in at each workout's time; `get_profile` output and its description; `log_workout` and `update_workout` ("Omit to use the profile's" becomes "the latest weigh-in before the workout"); the rank fallback; `pg-command-store.ts` and `commands/store.ts`; `records.ts`; the social profile SQL's body row. The build step lists each and greps for any reader left.

### Postgres security

- RLS owner-only on every entity, explicit grants (ADR 0012).
- **Agent reads of lifestyle data need `read:health`.** Agent tokens read tables directly through PostgREST, gated today only by `may_read_own_data()`. A new restrictive policy `may_read_health()` (true for first-party sessions, or an agent whose `agent_access.scopes` contains `read:health`) goes on every lifestyle entity (with option A, on `user_documents` rows whose entity is a lifestyle one). The `agent_access_scopes` check constraint and the consent page gain the new scopes.
- Imported records: unique `(user_id, entity, source, external_id)`.

### Progress photos storage (B-4, O-6)

- New **private** bucket `body-photos`, path `<uid>/<photo id>.jpg`. RLS: owner only, plus restrictive `is_first_party()` policies on select, insert, update and delete, like avatars, so an agent token can never read a photo through the Storage API.
- On the phone before upload: resize to 1,600 px long side, JPEG, **all EXIF removed** (no location, no device).
- Upload through a **separate resumable queue** (Supabase Storage's resumable TUS uploads), not the JSON outbox, so a large upload never holds up other syncs. The `body_photo` row is pushed after its upload succeeds; deleting a photo before its upload finishes cancels the upload.
- Storage: about 300 KB per photo; 3 photos a week is about 45 MB per user per year. Stated in 2.13.

## 2.5 Food catalogue

### Content

1. **swole-gpt's food set** (branch `develop`, `swole-gpt-api/src/seed/foods/foods.ndjson.gz`): 26,979 foods from USDA Foundation and SR Legacy, Canada CNF 2026, UK CoFID 2021, Australia AFCD R3, Swiss 7.1, Germany BLS 4.0; per 100 g; 41 nutrient keys. We bring its pinned, checksummed extract pipeline (`scripts/food-research`) into `data/foods/`, and its domain code (`packages/domain/src/diet`) into `packages/shared/src/diet/`, adapted to our conventions (energy in J).
   - **Duplicates:** the seven tables overlap (about 120 egg rows across sources). Only 15,365 rows have a category, so families are grouped by normalised name (lower case, words sorted, cooking state kept: raw, boiled, fried) and category where present; search shows one main food per family (the source ranked first for the phone's locale region, India → CoFID/USDA, since IFCT isn't in the set), "other sources" behind it.
   - **Measures:** only USDA rows carry household measures (7,818). Our own measures table (below) is attached by category to the rest.
   - **Caffeine:** no row in the set has `caffeine_mg` today, so the extract maps are extended to carry it from USDA (and any other table that publishes it), and tea, coffee and pre-workout rows from other tables get it from our own values with a source note. Coverage is shown, as for every nutrient.
2. **Indian foods** (D-3): the open set has almost none (8 chapati rows, 1 paneer, no idli). The source is O-1. Whatever the source, each of the 350 foods carries: ingredients by weight, a cooked yield factor from published tables (dal and rice gain water, fried foods take up oil), nutrient retention factors where published, household measures with a density per dish (katori ml → g), and a review note. 50 are validated against published analysed values (D-3 acceptance). A nutritionist reviews the set before release (O-1 budget).
3. **Measures table** written by us: katori, roti/chapati/paratha by type, ladle, tablespoon, teaspoon, piece, glass, peg (30/60 ml), bottle (330/650 ml), plate and half plate for restaurant dishes, scoop for supplements; each with its source note.
4. **Aliases file** written by us: Hindi and Hinglish names and common spellings for the 350 foods and common ingredients.
5. **Packaged foods by barcode** (D-4): Open Food Facts API looked up online; the product is saved as the user's own `food` with `source: off:<barcode>` and attribution, which also travels to agents. We do not bulk-copy Open Food Facts into our catalogue.
6. **Supplements** (D-11): a starter list of generic supplements (creatine monohydrate, whey concentrate and isolate, B12, D3 in common strengths, fish oil, iron, caffeine tablet) with per-serving values from label conventions, as catalogue foods.

**Licences (X-10):** USDA CC0, CNF OGL-Canada, CoFID OGL-UK, BLS CC-BY-4.0, Swiss FSVO attribution terms (commercial use to be confirmed with FSVO before release), AFCD CC-BY-SA-3.0-AU (share-alike: O-2), Open Food Facts ODbL (attribution on every result; per-user copies form a derived database we don't publish). If IFCT is licensed (O-1), its terms likely forbid redistribution: the pack is then served by short-lived signed URL from a private bucket.

### Server catalogue (for agents) and the food pack (for the phone)

- **Server:** tables `foods`, `food_measures`, `food_aliases` loaded by the idempotent seed pipeline (ADR 0021 style: versioned seed files), with Postgres full-text search and trigram matching for `find_foods`. Agents search on the server; the API has no embedding model, and none is added: agents are language models and choose from word-matched results. This is not a second path for one client: the phone always uses the pack, agents always use the server, and both read the same seed and ids.
- **Phone:** the **food pack**, a read-only SQLite file built from the same seed (same ids, stable across versions; a retired id keeps a tombstone pointing to its replacement, like `replacements.json` for exercises): foods, measures, aliases, an FTS5 index (`expo-sqlite` is built with FTS5 on by the `enableFTS` config option, checked in the build), int8 MiniLM vectors. ~16 MB compressed. Opened device-wide and attached read-only (`ATTACH`) to the per-user database so search can rank with the user's own recents in one query. This departs from ADR 0008's "only through UserScope" for read-only shared data and gets its own ADR.
- **One path on the phone.** Phone search is always the local pack. How the pack gets there is O-3: bundled in the APK (+16 MB, nothing to wait for), or a required download the first time diet is opened, with size and progress shown, before search opens. Server search is never used by the phone.

### Search (D-1, D-3, D-5)

Reuses the three layers of exercise search (ADR 0027):
- **Layer 1, words:** FTS5 over name, aliases and brand; ranked by word match, then the user's history (frequency, recency half-life 30 days), then family main food first.
- **Layer 2, meaning:** all-MiniLM-L6-v2 on the phone. Food vectors are **made again** with our own `scripts/catalog/embed.py` (swole-gpt's food vectors used transformers.js with special tokens added, which the phone doesn't add; `docs/memory.md` 2026-12-14), with the server/phone agreement check. The blend weights are tuned on a food golden set (300 queries with expected foods, Hinglish included), not copied from exercises.
- **Layer 3, words to entries (D-5):** the on-device assistant (Hammer 2.1 0.5B, ADR 0027) turns a description into `{query, amount, unit}` items under a JSON schema; each item is searched with layers 1–2 and shown as a draft entry. The model never invents nutrient values. ADR 0027's assistant is still to be built, off by default and not offered on low-memory phones; D-5 therefore depends on finishing it, and on phones below its memory floor Describe is not offered (the screen says why). The floor is the one ADR 0027 sets after measuring.

### Barcode and label (D-4)

- **Barcode:** `expo-camera` (already installed) scans EAN-13/UPC. Lookup: the user's own foods by barcode, then Open Food Facts. Unknown → label.
- **Report a value (D-13):** a `food_reports` table (insert-only for the user: food id, nutrient, value seen, value expected, note) behind an API route; we review reports and fix the seed, and "apply to past entries" then reaches users.
- **Label:** Google ML Kit on-device text recognition, **bundled model** (the Play-services variant downloads on first use, which breaks offline). A parser maps energy, protein, total fat, saturated fat, carbohydrate, sugars, fibre and sodium with per-100 g or per-serve columns (Indian FSSAI labels print both) into a food draft that highlights each read value for the user to check. The photo is not kept.

## 2.6 Targets, expenditure and guardrails (D-6, D-7, D-8, X-6)

All formulas in `packages/shared/src/diet/targets.ts`, each with its reference in a comment and in the info sheet the app shows.

**Calculation basis for sex.** Mifflin–St Jeor, the Navy formula, energy floors and reference values all differ by sex. Profiles allow `unspecified`. A user with `unspecified` picks a calculation basis (female or male equations) the first time a calculator needs one, stored in prefs and shown wherever it is used; nothing is calculated until then.

- **Resting energy:** Mifflin–St Jeor (1990); with a body fat entry in the last 30 days, Katch–McArdle is offered too.
- **Starting expenditure:** resting × the activity step the user picks (1.2, 1.375, 1.55, 1.725, 1.9), nothing added for training (the step covers it).
- **Phase:** cut, maintain, gain with a weekly rate; proposals cut 0.5% of body weight/week, gain 0.25%/week. Energy change = rate × 7,700 kcal/kg (labelled as an approximation).
- **Protein:** proposed 1.6 g/kg (cut: 2.0), editable 1.2–2.4 (ISSN 2017; Morton et al. 2018).
- **Fat:** proposed 25% of energy, floor 20%. **Carbohydrate:** the remainder. **Fibre:** 14 g per 1,000 kcal.
- **Fasting days:** the plan always has fasting-day numbers; the calculator proposes them from the rest-day numbers and the user edits them.
- **Expenditure (D-7):** over a rolling 28-day window, a linear regression of daily weight (each day's first weigh-in) on day number gives the weight change rate; expenditure = mean intake on complete days − rate × 7,700 kcal/kg ÷ 7. Reported as the estimate and an 80% interval from the regression's standard error. Needs 14 complete days and 10 weigh-in days in the window. A day is complete only when the user ticks it, or it is a fasting day (one rule). Tested on simulated datasets (D-7 acceptance noise model).
- **Weight trend (B-1):** EWMA of each day's first weigh-in, α = 0.1 per day, with α adjusted for gaps (α_eff = 1 − (1 − α)^days since last weigh-in). Rate = slope of a regression on the weigh-ins over the rate window (14 or 28 days).
- **Micronutrient references:** ICMR-NIN 2020 by age and sex (default, the only set at launch unless O-10 keeps US/EU sets), stored in `data/nutrition/references/` with source.
- **Guardrail (X-6):** the floor is the higher of 1,200 kcal (female basis) / 1,500 kcal (male basis) and the user's resting energy; the rate line is 1% of body weight per week. A plan past either line has `status: proposed` until the user taps Confirm in the app, which sets `confirmedAt`. `confirmedAt` is not in any command's input: an agent's `set_nutrition_plan` past the line saves a proposed plan and returns a notice telling the agent the user must confirm it in the app; the app shows the proposal on the Food day with Confirm and Edit. A later change that goes further past the line needs a new confirmation; changes within the confirmed range don't.
- **Under 18** (from birth date): `cut` and deficits are refused by the schema; maintain and gain targets are shown.

**Hide numbers (X-6)** hides: energy totals and targets, body weight values, the weight rate in kg (direction stays), lean and fat mass, body fat %, expenditure estimate, protein per kg, relative strength, bodyweight-derived workout figures already masked for friends. Food names, portions, protein grams and sleep stay.

## 2.7 Body

- **Sites:** `packages/shared/src/body.ts` with a picture each in theme glyph style; left/right separate; a "both sides" toggle in the form.
- **Navy estimate** (Hodgdon & Beckett 1984): male basis uses neck and waist at navel; female basis uses neck, waist at its narrowest and hips; both with height. Saved as a `body_fat` entry with `method: navy` only when the user taps "save estimate".
- **Lean mass** = weight × (1 − body fat) using the weigh-in of the same day, else none; shown as derived.
- **Charts** filter body fat by method, since a scale's BIA and a DEXA differ by several points.
- **Cycle markers** (B-7) shade the weight chart's days; off by default.
- **Photos:** camera screen (`expo-camera`) with pose outline and the last photo of the pose at 30% opacity, grid, timer; saved to app-private files (never the gallery); upload queue as in 2.4; compare side by side or by slider wipe, pinch zoom on both. Optional biometric lock (O-6). Sharing one photo: after a confirmation, the phone hands it to the system share sheet (`expo-sharing`, already installed); it never goes through our server or a feed.
- **Body in training (B-5):** workout finish snapshots the latest weigh-in at or before the workout's start; relative strength (e1RM ÷ weight at that workout) as a series in `performance.ts`.

## 2.8 Sleep

### Metric definitions (S-2, S-3)

In `packages/shared/src/sleep/metrics.ts`, pure and tested.

| Metric | Definition | Staged source | Manual entry |
|---|---|---|---|
| Time in bed (TIB) | `outOfBedAt − inBedAt` | yes | when "More" gives in-bed times |
| Sleep period | first to last sleep segment | yes | the one segment |
| Total sleep time (TST) | light + deep + REM + unstaged asleep, minus `reported.awakeS` when the source has no awake segments | yes | sleep period − `reported.awakeS`; when awake minutes aren't given, shown as "up to" the sleep period |
| Time to fall asleep (latency) | `reported.trySleepAt`, else `inBedAt`, to first sleep segment | yes | when "tried to sleep" is given |
| Awake after first falling asleep (WASO) | awake time inside the sleep period | yes | `reported.awakeS` |
| Awakenings | awake runs inside the sleep period at least `MIN_AWAKENING_S` long | yes | as entered |
| Efficiency | TST ÷ TIB | yes | when TIB known |
| Stage minutes and shares | per stage, share of TST | when the source stages | no |
| Sleep start, sleep end, midpoint | start and end of the sleep period, and its midpoint (one definition for every source; "in bed" times are shown separately) | yes | yes |
| Lowest heart rate | lowest 5-minute average heart rate inside the sleep period | when the source writes heart rate | no |
| HRV | mean of the source's RMSSD values inside the sleep period | when written | no |
| Breathing rate, SpO2, skin temperature change | mean (SpO2 also lowest) inside the sleep period | when written | no |

One definition per figure: lowest heart rate is always computed from heart-rate samples (Health Connect's own resting-heart-rate records are not used for it), so a baseline never mixes two methods. Baselines are kept per source, since devices measure differently.

Over time:
- **Daily total sleep** = TST of all blocks whose `day` is that day (main plus naps). Timing metrics use the main block; the longest block is main unless the user marks another.
- **Averages:** 7- and 28-day means.
- **Sleep need and debt:** need user-set; proposal 8 h for adults (NSF 2015, 7–9 h), 9 h for 14–17. Debt = Σ over the last 7 days with data of (need − daily total sleep), with the count of days used.
- **Regularity:** circular standard deviation of sleep start, sleep end and midpoint over the last 14 main blocks (excluding travel nights). **Sleep Regularity Index** (Phillips et al. 2017) over the last 7 days, computed only when one source wrote a main sleep for each of the 7 days (time outside recorded sleep counts as awake). 0–100.
- **Social jet lag:** mean midpoint on free days minus mean midpoint on work days over 28 days; work days are set in prefs.

### Recovery signals (S-4)

Per signal and source: baseline = mean and SD of the last 60 nights excluding last night (at least 14 nights); every signal is compared as its 7-night mean against the baseline (HRV as ln(RMSSD)), which is steadier than one night; last night's value is shown beside it. "Within your normal" inside ±1 SD of the baseline, "lower" or "higher" outside it. No combined score unless O-4 says otherwise.

### What affects sleep (S-5)

Automatic tags, each rule shown on the tag: `late_caffeine` (caffeine logged within 8 h before sleep start), `alcohol` (alcohol logged within 6 h before sleep start), `late_meal` (food within 2 h before sleep start), `late_training` (workout ended within 3 h before sleep start). Comparisons for a tag need at least 6 tagged and 6 untagged nights in the last 56 days: difference of means of TST, latency, efficiency and HRV, with counts, worded "on average, on those nights", no significance claims.

### Health Connect importer (S-1, B-1, B-3, B-7, X-12)

- **Library:** `react-native-health-connect` 5.x (6.x needs React Native 0.89; we are on 0.88.2) with its Expo plugin and `expo-build-properties` (minSdk 26 is already set for on-device models). Permission rationale screen in the app (a route the manifest's rationale intent opens) explaining each data type.
- **Read:** `SleepSessionRecord` (stages awake, sleeping, out of bed, light, deep, REM, awake in bed, unknown → our stages, unknown and sleeping → `asleep`), `HeartRateRecord` (only by aggregate, below), `HeartRateVariabilityRmssdRecord`, `RespiratoryRateRecord`, `OxygenSaturationRecord`, `SkinTemperatureRecord` (when the device supports the feature), `WeightRecord`, `BodyFatRecord`, `LeanBodyMassRecord`, `BoneMassRecord`, `BodyWaterMassRecord`, `BasalMetabolicRateRecord`, `StepsRecord` (daily aggregate), `MenstruationFlowRecord` (only when cycle markers are on). Not read: `HeightRecord` (height is on the profile), `NutritionRecord` and `HydrationRecord` (reading other apps' food would double-count our own log).
- **Heart rate volume:** no change token on `HeartRateRecord` (continuous watches write tens of thousands of samples a day). For each new or changed sleep session, one `aggregateGroupByDuration` call (BPM average, 5-minute buckets) over its window; only the lowest bucket is stored on the block.
- **Incremental reads:** a changes token per record type; an expired token (`changesTokenExpired`, about 30 days) triggers a full re-read of the last 30 days. First link reads 30 days; older history with `READ_HEALTH_DATA_HISTORY` only when the user asks.
- **Validation:** each imported record is checked against the same schemas as manual entries; a record outside them (for example a weight outside 20–400 kg) is not imported and is listed under Health Connect → "Not imported" with the reason, so one bad record can never block the user's pulls (ADR 0030 strict reads).
- **Per user:** Health Connect is device-wide, Swole accounts are per user. The link (granted, change tokens, last read) lives in the per-user database; signing in as another user on the same phone starts unlinked and asks again, so one person's data never lands in another's account.
- **When:** on every app foreground (this is what meets S-1's "within seconds of opening", because phone makers' battery managers in India often kill background jobs), and in the background with `READ_HEALTH_DATA_IN_BACKGROUND` (checked with the feature-availability call first) through `expo-background-task`. The background task runs without React or `UserScope`: it opens the per-user database of the last signed-in user from secure storage, imports, adds outbox rows and runs one sync push with the stored session; if the session can't refresh, it imports locally and leaves the push to the next foreground.
- **Preferred source:** when two sources cover the same sleep (overlapping more than half) or weigh-in (within 5 minutes), the preferred source for that kind is shown and the other kept hidden; the first source linked is preferred until the user picks. Nothing is merged across sources.
- **Writes (optional, per kind, off by default):** our food entries as `NutritionRecord`, water as `HydrationRecord`, manual weigh-ins and manual sleep. Each upserts by `clientRecordId` = our id with `clientRecordVersion` from `updatedAt`, and is deleted when ours is deleted, including entries that arrived from an agent or another phone. The importer skips records whose origin is our package.
- **iOS:** Android-first per AGENTS.md; a HealthKit adapter behind the same importer interface if O-7 says iOS is in this build.

## 2.9 Training tie-ins (D-6, D-10, B-5, S-6, X-3, X-4)

- **Workout recap and workout page:** a "Fuel and rest" strip: the night before (total sleep, efficiency, HRV vs normal), food in the 4 h before and 2 h after (energy, protein, carbohydrate), body weight used.
- **Progress tab:** Workouts (history and analysis as `tabs.md` planned), Body (weight trend with phase band and rate, cycle shading if on, measurements as small multiples, photo timeline), Diet (weekly intake vs target vs expenditure, protein per kg, nutrient coverage, steps), Sleep (daily total, efficiency, regularity, HRV over weeks), Together (chosen lifts' e1RM vs weight trend; relative strength; session performance vs the night before, as a scatter with counts).
- **Dashboard calendar:** three small marks under each day: food (logged/complete), sleep, weigh-in.

## 2.10 Screens

Built from the UI kit (`ui/*`), Volt rules (ADR 0032, 0033). Nothing inside the Lifestyle tab scrolls sideways (sideways swipes belong to the tab pager, `tabs.md`); days change by arrows and a calendar picker. Every destructive or bulk action shows an Undo snackbar (principle 10), by writing the previous version back as a new change (one path, whether or not the first change has been pushed yet).

- **Lifestyle tab:** date header with arrows and Today. Food card (energy ring against target, protein bar, carbohydrate and fat bars, water dots, Log food); Sleep card (daily total, efficiency, bed–wake, stage bar, HRV vs normal, Check in when not done); Body card (latest weight, trend arrow and rate, Weigh in; next measurement due if a cadence is set); steps line. Skeletons per card (ADR 0044). A proposed plan from an agent shows here with Confirm and Edit.
- **Food day:** meals as sections in time order (slots from prefs); entry rows with name, portion, energy, protein; long-press to edit, move, copy, delete; totals band (ADR 0033) against target; Nutrients sheet (pinned first, then all); workout marker on the timeline; kind switch (training/rest/fasting) and Complete tick; footer: Log food, Scan, Describe, Quick add, Stack, Copy day.
- **Log food:** search on top, focused; with an empty box: Recent, Frequent for this meal, Saved meals, Stacks, My foods, Supplements. Results show name, source badge, energy per default portion. A pick opens the portion sheet (household measures first, grams, ml; the existing keypad; live macros; Add). Multi-add tray at the bottom ("Add 3"). "Report a value" in the food's sheet.
- **Describe (D-5):** text field (Android's voice keyboard for dictation), draft entries with each match and amount editable, Add all.
- **Scan (D-4):** camera with barcode frame; unknown → "Photograph the label"; results open the food editor with read values highlighted.
- **Food / recipe / supplement editor:** name, brand, barcode, measures, nutrients (macros first, More expands); recipe: ingredients with search-to-add, cooked weight or servings, per-serving preview. Live editor (`useLiveDraft`).
- **Targets:** current plan, phase, rate, training/rest/fasting numbers; Recalculate opens the calculator with each formula visible; plan history; proposed plans with Confirm.
- **Weigh in (sheet):** keypad with last value, time, note. **Measurements (pushed):** tracked sites with picture, keypad, previous value. **Body fat (sheet):** value and method. **Photos (pushed):** pose buttons (no swipe), camera, timeline grid, compare.
- **Sleep day (pushed):** hypnogram, metric grid (tap for definition and source), vitals vs normal, tags, check-in, source line with switch; naps listed. **Manual sleep (sheet):** fell asleep, woke up (prefilled), More (in bed, tried to sleep, awakenings, minutes awake), nap or main. **Check-in (sheet):** rested, quality, tags.
- **Profile additions:** Lifestyle settings (meal slots and times, glass size, sleep need, work days, sites and cadence, hide numbers, calculation basis, rate window, cycle markers, reminders, "a workout makes it a training day"); Health Connect (status, permissions, preferred sources, writes, Not imported list, import history); Your data (export, delete account); Attributions.

## 2.11 Agents (MCP) (X-5)

**Scopes.** `AGENT_SCOPES` becomes explicit `READ_SCOPES = ['read', 'read:health']` and `WRITE_SCOPES = ['write:workouts', 'write:templates', 'write:routines', 'write:exercises', 'write:diet', 'write:body', 'write:sleep']`; `read` stays always granted, `read:health` is chosen on consent (off by default). Every lifestyle write scope requires `read:health`. `undo_change` is offered for write scopes only. `list_changes` leaves out lifestyle documents for an agent without `read:health` (it returns document names). `SCOPE_OF_ENTITY` maps `food_entry`, `food`, `saved_meal`, `daily_stack`, `nutrition_plan`, `day_status`, `water_entry` to `write:diet`; `body_entry` to `write:body`; `sleep_block`, `sleep_checkin` to `write:sleep`; `body_photo`, `cycle_marker`, `steps_day` (imported only) and `lifestyle_prefs` to `null` (no agent writes them). `may_read_health()` also excludes `body_photo` and `cycle_marker`, so no agent reads them whatever it was granted; no command returns photo rows or paths. Whether body weight on workouts stays under `read` is O-13.

**Command context.** `CommandContext` today has `get`, `list` (all of one kind), `workouts`, `catalog` and `profile`. Lifestyle reads by date would load everything, so it gains `range(entity, fromDay, toDay)`, `latestBody(kind, at)` and `foods(query)`, served by the indexed `day`, `at`, `kind` columns and the server catalogue.

**Commands** (typed in `packages/shared/src/commands/`, generated into MCP tools and REST, with versions, idempotency keys, undo and audit):

| Command | Does |
|---|---|
| `find_foods`, `get_food` | Search the server catalogue and the user's own foods; one food with nutrients, measures, source and attribution. |
| `create_food`, `update_food`, `delete_food` | Own foods, supplements, recipes (recipe nutrients computed by Swole from ingredients, never sent by the agent). |
| `log_food`, `update_food_entry`, `delete_food_entry` | Entries by food id + amount or measure + quantity, or quick add; `apply_food_to_past` for corrections. |
| `copy_meal`, `copy_day` | Copy a meal or a whole day to another day (the app's own copy uses the same commands). |
| `log_stack`, `create_stack`, `update_stack`, `delete_stack`; saved meals the same | Stacks and saved meals. |
| `get_day` | One day: entries, totals, target, kind, complete, water, steps, workout time. |
| `set_day_status` | Kind, complete, fasting. |
| `get_nutrition_summary` | Range: daily totals, averages, adherence, expenditure estimate. |
| `get_nutrition_plan`, `set_nutrition_plan` | Read; propose or set targets (guardrail in 2.6). |
| `log_water` | Water. |
| `log_body`, `update_body_entry`, `delete_body_entry`, `list_body` | Weigh-ins, measurements, body fat; `list_body` returns entries, trend and rate. |
| `log_sleep`, `update_sleep`, `delete_sleep`, `list_sleep`, `log_sleep_checkin` | Blocks (manual or segments) and check-ins; `list_sleep` returns per-day metrics, averages, regularity, baselines. |

Server instructions gain the units paragraph (2.2), "Swole records, the agent decides", and "a proposed plan needs the user's confirmation in the app".

**Live updates.** Every new entity is in the sync registry; every screen showing it re-renders on pull; editors (food, recipe, supplement, stack, saved meal, plan, manual sleep, measurements, check-in) use `useLiveDraft` and `ChangedElsewhere`; agent changes are marked with `LiveRow` and `LiveMark` (ADR 0030).

## 2.12 Privacy, sharing, export, deletion (X-7)

- `PRIVACY_KINDS` gains `diet` and `sleep` (Only me or Friends), default Only me; `body` covers weight trend and measurements. Friends see summaries computed at read time (ADR 0029): diet → days logged and protein average, never foods; sleep → average total sleep and regularity; body → trend direction and rate. Never photos, never cycle markers.
- Under-18 accounts stay private (existing rule).
- **Export:** Profile → Your data → Export: CSV per entity and a ZIP of photos, made on the phone, handed to the share sheet.
- **Account deletion** does not exist in the app today and is added: API route deletes all user rows and the `body-photos/<uid>/` and `avatars/<uid>/` folders, signs out every device, then deletes the auth user. Deleting one photo deletes its object.
- **Health data on our server** is declared in Play's Data safety form and the privacy policy (Health Connect requires both); never used for ads; shared only with agents the user connects. DPDP: consent notice for health data at Health Connect link and at first lifestyle use, deletion as above, grievance contact in the privacy policy.

## 2.13 Native work and costs

| Item | Why | Cost |
|---|---|---|
| `react-native-health-connect` 5.x + Expo plugin + `expo-build-properties` | S-1, B-1, B-3, B-7, X-12 | Native rebuild. Play Console Health apps declaration and Data safety update (review up to 7 days). Privacy policy page live and linked. Rationale screen. |
| `expo-background-task` | Background import | Native rebuild; OS decides timing. |
| ML Kit text recognition, bundled model (wrapper or our own Kotlin module) | D-4 | Native rebuild; about 4 MB per ABI in the APK. |
| `expo-local-authentication` | Photo lock (O-6) | Native rebuild. |
| HealthKit adapter | iOS (O-7) | iOS build and Apple review, only if iOS is in this build. |
| Food pack | D-1 offline search | +16 MB in the APK or a 16 MB first download (O-3); Storage bandwidth. |
| Photos | B-4 | ~45 MB per active photo user per year in Storage. |
| Hammer assistant | D-5 | Finishing ADR 0027's assistant is a dependency of D-5. |
| Indian food data | D-3 | IFCT licence fee if chosen, and a nutritionist's review (O-1). |
| Open Food Facts API | D-4 | Free; custom User-Agent naming the app; rate limits. |
| Wearable coverage test | S-1 | Access to 8 devices (or their published Health Connect docs) for the matrix. |

All native items go into one rebuild before the build manifest (standing rule).

## 2.14 Named constants

No hidden heuristics: every number the design chose, each in one shared constant with its source comment.

| Constant | Value | Source / reason |
|---|---|---|
| Trend smoothing α | 0.1 per day, gap-adjusted | Hacker's Diet EWMA |
| Rate window | 14 days default, 28 option | 14 reacts within two weeks; 28 covers a full menstrual cycle |
| Per-day weight | first weigh-in of the day | one rule; morning weigh-ins are the common practice |
| Energy per kg | 7,700 kcal | conventional approximation |
| Expenditure window / minimum | 28 days / 14 complete days + 10 weigh-in days | enough points for a stable slope |
| Expenditure interval | 80% | narrow enough to act on, honest about noise |
| Default cut / gain rate | 0.5% / 0.25% body weight per week | sports-nutrition practice for lean-mass retention / lean gain |
| Katch–McArdle offered | body fat entry within 30 days | recent enough to trust |
| Protein proposal | 1.6 g/kg, cut 2.0 | ISSN 2017; Morton 2018 |
| Fat proposal / floor | 25% / 20% of energy | common practice |
| Fibre | 14 g / 1,000 kcal | US DRI method |
| Energy floor | max(1,200 F / 1,500 M basis, resting energy) | common lower bounds for unsupervised diets |
| Rate line needing confirmation | 1% body weight per week | lean-mass retention guidance |
| `MIN_AWAKENING_S` | 60 s | 2 × 30-s scoring epochs |
| Main sleep | longest block of the day unless marked | standard convention |
| Sleep need proposal | 8 h adults, 9 h 14–17 | NSF 2015 |
| Baseline | 60 nights, minimum 14, HRV as ln(RMSSD) 7-night mean, ±1 SD band | common wearable practice; ±1 SD flags about a third of nights by design, so the wording is "outside your normal", not "warning" |
| Regularity window | 14 main blocks (SD), 7 days (SRI) | Fischer et al. 2021 review |
| Tag rules | caffeine 8 h, alcohol 6 h, meal 2 h, training 3 h before bed | sleep-hygiene guidance |
| Comparison minimum | 6 + 6 nights in 56 days; shown after 4 weeks | avoid noise claims |
| Same-weigh-in window | 5 min | two sources reporting one step on the scale |
| Same-sleep overlap | > 50% | two sources reporting one night |
| Preferred source default | first source linked | user can change |
| First import | 30 days | Health Connect's default read window |
| Recap food windows | 4 h before, 2 h after | peri-workout window |
| Search recency half-life | 30 days | as exercise search |
| Search blend weights | tuned on the food golden set | not copied from exercises |
| Family main food order (India) | CoFID, USDA SR, USDA Foundation, CNF, BLS, Swiss, AFCD | closest cooking style and measures |
| Photo size / quality | 1,600 px long side, JPEG quality 0.85 | detail enough for comparison |
| Photo overlay | 30% opacity | visible without hiding the live view |
| Activity steps | 1.2, 1.375, 1.55, 1.725, 1.9 | standard Harris–Benedict activity factors |
| Protein range | 1.2–2.4 g/kg | ISSN position stand range |
| Under-18 line | 18 years | adult age |
| Import validation | same ranges as manual schemas | one rule for every source |
| Averages | 7 and 28 days | one week, four weeks |
| Debt window | 7 days | one week |
| Social jet lag window | 28 days | four weekends |
| Lowest heart rate buckets | 5 minutes | smooths single-beat artefacts |
| Manual sleep prefill | median sleep start and end of the last 14 manual nights | the user's usual |
| Recent foods | last 20 distinct foods | one screen |
| Frequent per meal | top 10 by count in that slot over 56 days | one screen, recent habits |
| Region for family order | phone locale region | no country on the profile |

## 2.15 Tests

- Shared pure functions: every metric definition, trend with gaps, expenditure on simulated data (noise model in D-7), targets and guardrails, day kind and fixing, regularity across midnight (circular), SRI, source preference, unit conversions, label parser (100 Indian label fixtures), Navy by basis.
- SQL: migrations on the throwaway Postgres harness, RLS, grants, `may_read_health`, photo bucket policies against an agent token, unique import keys, body mass migration (workouts backfilled, entry dated at onboarding).
- Commands: input rules, versions, undo, scopes, `list_changes` filtering, proposed plans, photo rows never returned.
- Mobile: render tests for cards and editors; live update (agent logs a food entry → open Food day shows it marked); importer against a fake Health Connect client (stage mapping, tokens and expiry, dedupe, own-origin skip, rejected records, account switch); undo snackbar.
- Acceptance scripts: 350-food search top-3, 100-description Describe set, food golden set, timings with `[perf]` lines on a real mid-range phone (the owner's, or one named before testing) running production JS (`npm run dev:prod`), not the emulator.

## 2.16 Build order

Order only, nothing cut. Each step ends with typecheck, tests, a review subagent and a push.

1. ADRs for units (energy J), storage shape (O-8), device-wide food pack, lifestyle scopes, Health Connect.
2. Shared: schemas, nutrient keys (+ caffeine, energy J), metrics, targets, constants, references. Profile body mass → body entries (migration and every reader).
3. DB: storage shape, migrations, security policies, sync registry, command context, commands, MCP tools, server instructions, server food catalogue.
4. Food data: pipeline, families, measures, aliases, Indian foods (O-1), supplements, re-embedding, food pack, food golden set.
5. Mobile diet: Lifestyle tab, food day, log food, portions, recipes, supplements, stacks, saved meals, quick add, copy, undo, targets and calculator, proposed plans, water, nutrients, fasting, Describe.
6. Mobile body: weigh-in, trend, measurements, body fat, cycle markers, photos and upload queue.
7. Mobile sleep: manual entry, check-in, sleep day, metrics, averages, regularity, debt, baselines, tags and comparisons.
8. Native: Health Connect importer and writer, background task, ML Kit, barcode flow, photo lock, steps; one native rebuild.
9. Progress tab, dashboard marks, workout tie-ins, privacy kinds, reminders, export, account deletion, attributions, DPDP notices. Before release, the Swiss table's commercial-use terms are confirmed with FSVO in writing; if they don't allow it, that comes to the owner as a new decision.
10. Feature docs (`diet.md`, `body.md`, `sleep.md`, `health-connect.md`), `tabs.md`, AGENTS.md index.

Then the build manifest, then a native build only on the owner's word.

---

# Part 3 — Critique and changes

A separate reviewer read the first draft twice: as a skeptical lifter in India who has used MyFitnessPal, HealthifyMe and a watch app, and as a senior engineer checking every claim against this repo, swole-gpt's `develop` branch and the Health Connect library. It made 40 findings; I checked the engineering ones against the code (they held). What changed:

**From the user's side**
- Supplements and a one-tap daily stack added (D-11); pre-workout caffeine now reaches the late-caffeine tag.
- 50 restaurant and delivery dishes with plate measures added to D-3; quick add takes alcohol; peg and bottle measures added.
- Targets no longer jump in the evening: a day's kind is set in the morning from the routine or a switch and fixed when the day ends (D-6, 2.3).
- Fasting days (vrat, Ramadan, intermittent) added (D-12); vrat foods in the list.
- Cycle markers (B-7) and a 28-day rate option; the wrong "14 days smooths the cycle" reason removed.
- Steps added (X-12).
- Manual sleep cut to two prefilled fields plus More (S-1).
- Daily total sleep (naps included) is the headline; work days are set by the user; any block can be main (S-3).
- Undo on every delete and bulk action (principle 10), opt-in reminders (X-11).
- One under-18 rule: no cut, maintain and gain targets shown.
- Hide numbers lists every figure that reveals weight or calories.
- Guardrail confirmation once per plan, not every edit; agents propose, the user confirms in the app.
- Wearable coverage test before fixing S-1/S-4 acceptance; screens show what each source can give.
- Success measures tied to data we store, with thresholds that trigger action; acceptance criteria tightened (accuracy check on Indian foods, 100 labels, Hinglish set, defined "reacts").
- "Report a value" added (D-13).

**From the engineer's side**
- Phone food search has one path: the local pack. Server search exists only for agents (no fallback).
- Postgres shape corrected (`deleted_at`, `sync_seq`, `sync_by`; no `changed_at`), and the hand-written-SQL-per-entity problem raised as O-8.
- `read:health` enforced by a restrictive database policy, not only in commands; explicit read and write scope lists; `list_changes` filtered.
- Photo bucket closed to agent tokens with `is_first_party()` policies; EXIF stripped; separate resumable upload queue.
- Profile body mass removal fully scoped: dated at onboarding, workouts backfilled, every reader listed, snapshot at finish (as the code does).
- Command context gains range and latest-weigh-in reads; server catalogue specified.
- Food vectors re-made with our embedder (swole-gpt's added special tokens); blend tuned on a food golden set.
- Indian recipes need yield and retention factors, dish densities, validation and a nutritionist review.
- Catalogue duplicates grouped into families; caffeine and measures coverage stated.
- Licences: AFCD share-alike (O-2), IFCT redistribution, Swiss commercial terms, ODbL attribution to agents.
- Imports validated with a visible "Not imported" list so one bad record can't block pulls.
- Health Connect link per user; heart rate read by aggregate only, one definition of lowest heart rate, baselines per source; token expiry, background feature check, foreground import for S-1, headless task design, write upserts and deletes.
- Every dated document has `at` with offset and `day`; sleep day from the waking offset; travel nights handled.
- Expenditure by regression, one completeness rule, first weigh-in per day, gap-adjusted smoothing, simulation noise model.
- Navy waist per sex basis; a calculation basis for `unspecified` sex.
- Energy stored in joules (ADR 0007); nutrient masses keep their keyed unit; MCP instructions updated.
- All remaining numbers moved into the constants table.
- Account deletion added (it doesn't exist yet). DPDP Act added.
- Device-wide pack gets its ADR; Describe's dependency on the unbuilt assistant and its device floor stated; height not imported (profile only); ML Kit bundled model; Progress keeps workout history; "apply to past entries"; check-ins and prefs get uuids.

**Not changed, and why**
- The reviewer suggested cutting EU/US reference sets, SRI, social jet lag, skin temperature and the photo slider as padding. Cutting is the owner's call, so they are in O-10 with my recommendation.

---

# Part 4 — Decisions for the owner

Each has my recommendation. Nothing in Part 2 that depends on one of these is built until it is answered.

| # | Decision | Options | My recommendation |
|---|---|---|---|
| O-1 | Where Indian food values come from | (a) License IFCT 2017 from ICMR-NIN (fee and terms unknown until asked; likely no redistribution). (b) We write 350 recipes and compute them from the open tables, with yield factors, validated against published values, reviewed by a nutritionist (cost of the review). (c) Ask the Indian Nutrient Databank (INDB, 2024, 1,014 recipes built on IFCT) authors for a licence; their repo states none. | (b) now so we aren't blocked, (a) and (c) asked in parallel; swap raw ingredient values to IFCT if licensed. Budget the nutritionist review. |
| O-2 | AFCD (1,588 Australian foods) is share-alike | Keep it and put the food pack under CC-BY-SA, or drop AFCD. | Drop it: little value for Indian users, and it would bind the whole pack. |
| O-3 | Food pack delivery | In the APK (+16 MB, works at once) or a required first download (16 MB, before food search opens). | In the APK: one path, works offline from install. |
| O-4 | Readiness score | None (signals vs your normal only), or one transparent score with its parts shown. | None at launch; signals in plain words fit "no black-box scores". |
| O-5 | Agents and progress photos | Never, or a separate opt-in scope. | Never. |
| O-6 | Photo storage | (a) Private bucket on our server (we could technically see them). (b) Encrypted on the phone before upload (we can't see them; losing the key loses them). (c) Phone only, no sync. Plus: biometric lock yes or no. | (b) plus the lock. Cost: a key per user kept in secure storage and backed up with a recovery phrase the user saves, encryption on upload and decryption on view (no new native module; `expo-crypto` is installed, AES needs a small library or our module), and a recovery screen. Section 2.4 describes (a); choosing (b) adds encryption before the upload queue. |
| O-7 | iOS / Apple Health in this build | Yes or no. | No, Android-first as AGENTS.md says; the importer interface keeps it open. |
| O-8 | Storage shape | (A) One `user_documents` table for all synced entities, moving the existing training tables. (B) A table per new entity with generated SQL. | (A): one sync path, matches "registered, not special-cased"; pre-launch is the cheapest time. |
| O-9 | Measuring success | From synced data only, or add consented in-app analytics. | Synced data only for now. |
| O-10 | Extras I added (reviewer called some padding) | Keep or cut each: US and EU reference sets; Sleep Regularity Index; social jet lag; skin temperature; photo slider wipe; cycle markers; steps; supplements and stacks; fasting days. | Keep supplements, stacks, fasting, steps, cycle markers, SRI, social jet lag. Cut US/EU sets and the slider wipe. Skin temperature: keep, it's free when the device writes it. |
| O-11 | Importing history from MyFitnessPal or HealthifyMe exports | Build it or not. | Not now; ask again after launch if users ask. |
| O-12 | Targets calculator | Swole proposes targets with shown formulas, or targets only from the user or their agent. | Propose: users without agents need a start, and the formulas are shown. |
| O-13 | Body weight on workouts | Stays readable under training `read`, or moves under `read:health`. | Stays under `read`: it is part of the training record (bodyweight volume, records). |
| O-15 | Describe on low-memory phones | D-5 needs the on-device assistant of ADR 0027, which isn't built yet and isn't offered below its memory floor. Options: Describe not offered on those phones (the screen says why), or Describe there goes through the user's connected agent instead. | Not offered on those phones; agents already do this over MCP for anyone who connects one. |
| O-14 | Under-18 rule | No cut, maintain and gain shown (as designed), or no energy targets at all. | As designed. |
