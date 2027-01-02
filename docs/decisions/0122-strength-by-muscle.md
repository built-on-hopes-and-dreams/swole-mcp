# 0122 — Progress shows each muscle's strength trend on the body

**Date:** 2027-01-02 · **Status:** proposed (branch claude/hip-flexors-neck) · Changes ADR 0093 (the Muscles part of Progress)

## Problem
Progress listed which muscles took how much of the work. The user asked for a body that shows whether each muscle is getting stronger: red for down, green for up, the colours running into each other, worked out from the workouts by a method that holds up, with nothing invented.

## What can be known
A training log holds no measurement of one muscle. Muscle activity (EMG) gives neither a muscle's force nor its part of it (Vigotsky 2018), and strength belongs to the movement that was trained (Saeterbakken 2025: 0.98 in the trained lift, 0.42 in an untrained test). So a muscle's colour is the direction of **the lifts in which it does a main part of the work**, and the screen says so.

## Decision (`packages/shared/src/muscles/strength.ts`)
1. **A point** is a day's best estimated 1-rep max of one lift (Epley, as everywhere in the app). Different exercises are never compared.
2. **A lift's line** is the median of the slopes between every two of its workouts (Theil and Sen), so that a light day or a wrong entry can't bend it. Past 12 workouts it goes by each week's best, as the Strength card already did.
3. **How sure** the direction is follows from the scatter: the published one, and the user's own more and more as workouts come in. It gives the chance that the lift went up. **That chance is the colour**: 0 red, one half amber, 1 green, the same three in every light and every dark theme (`TREND_COLORS`), since a theme's warning colour may be orange.
4. **A muscle** takes its lifts together, each by the part the muscle does in it and by how well its line is known. Where lifts go apart by more than their scatter, that counts as not knowing (DerSimonian and Laird 1986), so one up and one down is "No clear change". Where sets were logged by side, each side has its own line, on the body, in the rows and on the card ("Left +6 kg, right no change"); to the whole group both are one lift, no surer than the less sure of them.
5. **Words** go with the colours, and a mark that differs by shape: "Stronger" and "Weaker" from 90%, "Probably" from 75%, else "No clear change".
6. **The Strength card's "+5 kg" is the same line**, so the card and the body can't contradict each other. Until a lift has a line, the card still shows first to last.

| Number | Value | Where from |
| --- | --- | --- |
| Least days | 15 | Strength counts as unchanged within 14 days (Marzagao 2026) |
| Not done for | 28 days | Strength holds for about 4 weeks without training (Bosquet 2013, 103 studies) |
| Most reps in a set | 20 | The formulas were tested to 20 (Whisenant 2003, Reynolds 2006) |
| Scatter of an estimate | 0.1026 (SD of ln) | Epley: how far one person's estimates of a lift lie from each other within 14 days, the mean of 135,730 such groups (Marzagao 2026) |
| Sets above 10 reps | miss 2.3 times as far | ±23 lb against ±10 lb (Whisenant 2003) |
| Likely, very likely | 75%, 90% | Hopkins 2017 |
| Weight of the published scatter | 10 workouts | Hopkins 2017: ten tests to know one's own error |
| Median of slopes | 95.5% as sharp as least squares | Sen 1968 |

**Judgement, not measurement:**
- 3 workouts at least: two points always make a line; the third is the first that can disagree. Where the last ones are left out (next point) two may remain; how little that tells is in the chance itself.
- A drop counts only as far as it was there before the last 7 days: strength doesn't go in a week, and a light week is normal. The line then ends before them, and the card says to which day. This makes the reading slower to turn red, and lean a little towards "probably stronger" when nothing changed.
- A muscle group counts for a lift when it does at least an even part of it, by the exercise's muscle shares, which a large language model wrote (ADR 0083, 0120). So a bench press speaks for the chest and not for the triceps. One trained only besides stays grey, and a tap says in which lifts it helps. Inside a group that counts, every part the lift works has its colour, by how much: a log can't tell one head from the next.

## Checked on made-up training
600 people each, five lifts of which two train the muscle, twice a week, estimates 5% apart from day to day.

| | 4 weeks | 12 weeks |
| --- | --- | --- |
| Nothing changed | Stronger 7%, probably 20%; Weaker 1%, probably 6% | 5%, 15%; 2%, 10% |
| Nothing changed, a light last week | Weaker 5%, probably 14% | 3%, 15% |
| +1% a week | Stronger 21%, probably 35% | Stronger 97% |
| −1% a week | Weaker 4%, probably 19% | Weaker 91% |
| +2% a week | Stronger 49%, probably 34% | Stronger 100% |
| −2% a week | Weaker 21%, probably 30% | Weaker 100% |

Four weeks are too few to see a small change, and about 3 in 10 muscles that stand still get a "probably" or more: the price of saying anything at 75%.

## What it can't say
- How strong one muscle is by itself.
- Anything from timed holds, cardio or sets above 20 reps. The app's estimate stops rising at 12 reps (ADR 0024), so more reps above that at the same weight don't show.
- It takes each set as about as hard as the last. Lighter training for longer than a week, or going from heavy sets of 5 to lighter ones of 15, can read as weaker. In bodyweight lifts, losing weight counts as lifting less.

## Consequences
- The estimate of the 1-rep max stays as it is everywhere: records are stored with it, so another cap would leave old and new ones apart.
- The list of percentages is gone from Progress. What was trained, and how much, is on Home's body (ADR 0067).
- Progress opens on 12 weeks instead of 4, which seldom are enough to tell.
- A lift opens with the range it was opened from, or its page would say another number.
- The body's renderer has a second scale. A muscle that gets its first colour changes at once: eased, it would pass through red.

## Sources
Marzagao, arXiv 2603.17495 (preprint) · Whisenant et al. 2003, J Strength Cond Res 17(2) · Reynolds et al. 2006, J Strength Cond Res 20(3) · Hopkins 2017, Sportscience 21 · Bosquet et al. 2013, Scand J Med Sci Sports · Saeterbakken et al. 2025, Sports Med · Vigotsky et al. 2018, Front Physiol · Sen 1968, J Am Stat Assoc · DerSimonian and Laird 1986, Control Clin Trials · Grgic et al. 2020, Sports Med Open (a tested 1-rep max repeats within 4.2%).
