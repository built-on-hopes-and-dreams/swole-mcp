/**
 * Every number the lifestyle design chose (lifestyle.md 2.14), one named constant each with its
 * source or reason. Formulas in diet/, body/ and sleep/ read them from here; nothing else holds a
 * tuning number. Energy is in joules (ADR 0007, ADR 0052): `KCAL` converts a published kcal figure.
 */

/** Joules per thermochemical kilocalorie (ISO 80000-5). */
export const KCAL = 4184;
export const DAY_MS = 86_400_000;

export const BODY = {
  /** EWMA weight of a new day's weigh-in (Hacker's Diet trend line, J. Walker 1991), gap-adjusted: α_eff = 1 − (1 − α)^days. */
  trendAlpha: 0.1,
  /** Days of weigh-ins read before a range so that a day's trend is the same in every range: what is older weighs (1 − α)^90, under 0.01%. */
  trendLeadDays: 90,
  /** Rate windows (days): 14 reacts within two weeks (default); 28 covers a full menstrual cycle. */
  rateWindows: [14, 28] as const,
  defaultRateWindow: 14 as const,
  /** Two-sided coverage of the rate's interval: honest about noise, narrow enough to read (2.14, same as expenditure). */
  rateInterval: 0.8,
  /** Fewest weigh-in days a rate needs (a line through fewer points says nothing). */
  rateMinDays: 4,
  /** Two weigh-ins from two sources this close are one step on the scale (2.14). */
  sameWeighInMs: 5 * 60_000,
  /** A body-fat reading this recent lets the calculator offer Katch–McArdle (2.14: "recent enough to trust"). */
  katchMcArdleMaxAgeDays: 30,
} as const;

export const ENERGY = {
  /** Energy stored per kg of body-weight change, the conventional approximation (7,700 kcal/kg). */
  perKgJ: 7700 * KCAL,
  /** Expenditure (D-7): rolling window and the data it needs (2.14: enough points for a stable slope). */
  expenditureWindowDays: 28,
  expenditureMinCompleteDays: 14,
  expenditureMinWeighInDays: 10,
  /** Two-sided coverage of the expenditure interval (2.14). */
  expenditureInterval: 0.8,
} as const;

export const TARGETS = {
  /** Standard Harris–Benedict activity factors (sedentary … extra active). */
  activityFactors: [1.2, 1.375, 1.55, 1.725, 1.9] as const,
  /** Proposed weekly rate, share of body weight (sports-nutrition practice: lean-mass retention / lean gain). */
  cutRateShare: 0.005,
  gainRateShare: 0.0025,
  /** Protein proposal g per kg body weight (ISSN position stand 2017; Morton et al. 2018), cut phase higher. */
  proteinPerKg: 1.6,
  proteinPerKgCut: 2.0,
  /** Editable protein range g/kg (ISSN position stand range). */
  proteinRangePerKg: [1.2, 2.4] as const,
  /** Fat share of energy: proposal and floor (common practice). */
  fatShare: 0.25,
  fatShareFloor: 0.2,
  /** Fibre per 1,000 kcal (US DRI method: 14 g / 1,000 kcal). */
  fibrePerKcal: 14 / 1000,
  /** Energy floor for an unsupervised diet by calculation basis (common lower bounds), J. */
  energyFloorJ: { female: 1200 * KCAL, male: 1500 * KCAL } as const,
  /** Loss rate past which a plan needs the user's confirmation: share of body weight per week. */
  lossLineShare: 0.01,
  /** Adult age: under it no cut and no deficit (X-6, O-14). */
  adultAge: 18,
  /** Atwater general factors, kcal per g: energy of protein, carbohydrate, fat (FAO 2003, Food energy: methods of analysis and conversion factors). */
  atwater: { protein: 4, carbohydrate: 4, fat: 9 } as const,
} as const;

export const DIET = {
  /**
   * The basis a food's values are per: 100 g or 100 ml, the basis every food table, Open Food Facts'
   * per-100 g fields and nutrition labels (per 100 g / 100 ml column) use; a supplement's values are per
   * 1 unit (a tablet, a capsule, a scoop), as its label gives them per serving.
   */
  foodBasisAmount: 100,
  supplementBasisAmount: 1,
  /** Recap windows around a workout (peri-workout window): food in the 4 h before and 2 h after. */
  recapBeforeMs: 4 * 3_600_000,
  recapAfterMs: 2 * 3_600_000,
  /** Search: recency half-life of the user's own history (as exercise search). */
  searchRecencyHalfLifeDays: 30,
  /** Empty-search lists: last 20 distinct foods; top 10 per meal slot by count over 56 days. */
  recentFoods: 20,
  frequentPerMeal: 10,
  frequentWindowDays: 56,
  /**
   * Search list sizes the design leaves open (numbers chosen in the phase 2 review, ADR 0055): Log
   * food shows the best 40 (a few screens of rows; past them a longer query finds it faster); an
   * inline picker (recipe ingredients, saved-meal and stack items) the best 8 under its field once 2
   * characters are typed (one letter matches too much to help); Describe offers 5 matches per food
   * said (the first is picked, the rest one tap away in one row of chips).
   */
  searchResults: 40,
  pickerResults: 8,
  pickerMinChars: 2,
  describeMatches: 5,
  /**
   * Family main food order for India (closest cooking style and measures). AFCD is dropped (owner's
   * O-2 recommendation: share-alike would bind the whole pack). The Indian set ranks first: it is the
   * dishes as eaten.
   */
  familyOrderIndia: ['indian_set', 'supplements', 'cofid', 'usda_sr', 'usda_fdc', 'cnf', 'bls', 'fsvo'] as const,
  /** Elsewhere: USDA first (the deepest nutrient coverage). */
  familyOrderDefault: ['usda_fdc', 'usda_sr', 'cnf', 'cofid', 'bls', 'fsvo', 'indian_set', 'supplements'] as const,
  /**
   * Adherence (get_nutrition_summary): a complete day is on target when its energy is within ±10% of
   * the day's energy target. A product choice, not a published figure: wide enough to absorb the
   * error of a carefully kept log (table and label energy values differ from what was eaten by about
   * that much), narrow enough that "on target" still means something.
   */
  adherenceBand: 0.1,
  /**
   * Nutrients pinned on top of the day's nutrients, proposed from the diet type (D-8: "vegetarian and
   * vegan propose B12, iron, zinc, calcium, vitamin D, omega-3"). Eggetarian takes the vegetarian list
   * (eggs do not cover iron, zinc or omega-3); non-vegetarian proposes none beyond the macros the day
   * always shows. The plan's own pinned list replaces the proposal once set.
   */
  pinnedByDiet: {
    vegetarian: ['vitamin_b12_ug', 'iron_mg', 'zinc_mg', 'calcium_mg', 'vitamin_d_ug', 'omega3_g'],
    vegan: ['vitamin_b12_ug', 'iron_mg', 'zinc_mg', 'calcium_mg', 'vitamin_d_ug', 'omega3_g'],
    eggetarian: ['vitamin_b12_ug', 'iron_mg', 'zinc_mg', 'calcium_mg', 'vitamin_d_ug', 'omega3_g'],
    non_vegetarian: [],
  } as const,
} as const;

/**
 * The westernmost civil UTC offset (UTC−12:00). A day nothing was written on yet carries no offset of
 * its own (2.3: the offset of the first write decides when a day ends), so it counts as ended only
 * once it has ended everywhere.
 */
export const WESTERNMOST_OFFSET_MIN = -720;

export const SLEEP = {
  /** An awake run inside the sleep period counts as an awakening from this long: 2 × 30-s scoring epochs. */
  minAwakeningS: 60,
  /** Sleep need proposal (National Sleep Foundation 2015): 8 h adults (7–9), 9 h ages 14–17 (8–10). */
  needAdultS: 8 * 3600,
  needTeenS: 9 * 3600,
  teenUntilAge: 18,
  /** Averages over one and four weeks. */
  averageWindows: [7, 28] as const,
  debtWindowDays: 7,
  /** Regularity (Fischer et al. 2021 review): circular SD over 14 main blocks; SRI over 7 days. */
  regularityBlocks: 14,
  sriDays: 7,
  /** Social jet lag: four weekends. */
  socialJetLagWindowDays: 28,
  /** Recovery baselines (common wearable practice): 60 nights, at least 14, last night left out, 7-night mean, ±1 SD band. */
  baselineNights: 60,
  baselineMinNights: 14,
  baselineCompareNights: 7,
  baselineBandSd: 1,
  /** Automatic tags (sleep-hygiene guidance): hours before sleep start. */
  tagCaffeineMs: 8 * 3_600_000,
  tagAlcoholMs: 6 * 3_600_000,
  tagMealMs: 2 * 3_600_000,
  tagTrainingMs: 3 * 3_600_000,
  /** Tag comparisons: at least 6 tagged and 6 untagged nights in the last 56, shown after 4 weeks of data. */
  compareMinEach: 6,
  compareWindowDays: 56,
  compareAfterDays: 28,
  /** Two sources report one night when their sessions overlap more than half of the shorter. */
  sameSleepOverlap: 0.5,
  /** Manual entry prefill: median sleep start and end of the last 14 manual nights. */
  prefillNights: 14,
  /** Lowest heart rate is the lowest 5-minute average (smooths single-beat artefacts). */
  hrBucketS: 300,
} as const;

export const IMPORT = {
  /** First Health Connect read: its default read window. An expired change token re-reads the same window. */
  firstReadDays: 30,
  /**
   * Records in one import_health_records command (a night with its stages goes alone): each is one
   * pushed mutation, and a push of SYNC_PUSH_MAX mutations stays well inside the API's 1 MiB request
   * limit (Fastify's default) at about 200 bytes a record.
   */
  batchRecords: 20,
  /** "Not imported" records the phone keeps listed (newest first): enough to see a pattern, small enough to read. */
  notImportedKept: 100,
  /** Import runs the Health Connect screen lists (newest first): about a week of daily runs. */
  historyKept: 20,
  /**
   * A written-back food entry or glass of water is a moment, but Health Connect's nutrition and
   * hydration records are intervals that must end after they start: they end this long after the entry.
   */
  writeSpanMs: 60_000,
} as const;

export const PHOTOS = {
  /** Detail enough for comparison. */
  longSidePx: 1600,
  jpegQuality: 0.85,
  /** The last photo of the pose over the live view: visible without hiding it. */
  overlayOpacity: 0.3,
  /** Self-timer choices, s: 3 to step back into the pose with the phone propped up, 10 to walk to a mirror distance. */
  timerSeconds: [3, 10] as const,
  /** The camera's guide grid: thirds, the usual camera grid, so the body lands in the same place each time. */
  gridLines: 3,
} as const;

/** Opt-in lifestyle reminders (X-11): local notifications planned on the phone, like routine reminders (ADR 0025). */
export const REMINDERS = {
  /**
   * Days ahead scheduled. The foreground and the background task (BACKGROUND_INTERVAL_MIN) re-plan
   * them, so a week covers a phone left closed for days while keeping the count low.
   */
  horizonDays: 7,
  /**
   * Most lifestyle reminders scheduled at once, soonest first. iOS keeps only 64 pending local
   * notifications per app and routine reminders take up to REMINDER_LIMIT (40) of them: 24 is what is left.
   */
  limit: 24,
  /**
   * The time a reminder starts at when turned on (the user changes it beside the switch): weigh in on
   * waking, before breakfast; the check-in after waking; the stack with breakfast. A meal slot's
   * reminder starts at the slot's usual time.
   */
  defaultTimes: { weigh_in: '07:00', sleep_checkin: '08:00', daily_stack: '09:00' } as const,
} as const;
