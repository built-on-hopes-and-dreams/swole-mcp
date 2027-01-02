import type { SetTypeId } from './set-types.ts';

/**
 * Theme contract (ADR 0002). The API will serve manifests of this shape; the app bundles a default.
 * Components read semantic tokens only — never raw palette values.
 */
export interface ThemeTokens {
  id: string;
  name: string;
  /** What the phone draws around the app (the status bar's clock, the system's own dialogs) and how glass blurs. */
  scheme: 'dark' | 'light';
  colors: {
    /** Screen background. */
    canvas: string;
    /** Raised surfaces (sheets, cards, the control pane). */
    surface: string;
    /** A step above surface: keys, cells, chips, pressed rows. */
    raised: string;
    /** What opens over the app on a field: a list, wheels, a hold menu. */
    panel: string;
    /** Hairlines and dividers between content: `surface` with the theme's accent mixed in (`defineTheme`, ADR 0038). */
    line: string;
    /**
     * The outline of an interactive control (chip, outlined button): at least 3:1 on canvas.
     * A neutral grey with the theme's accent mixed in (`defineTheme`, ADR 0038).
     */
    edge: string;
    /** The ground of an input on a card: darker than the card in every theme, so it reads as sunk into it, and never like a loading block. Derived. */
    well: string;
    ink: string;
    inkMuted: string;
    /** The theme's energy colour: actions, live state, selection, progress, records being chased. */
    accent: string;
    /** Second stop of the accent gradient on primary actions, progress fills and chart areas. */
    accentEnd: string;
    /** The accent at low strength: selected chips, tinted fills behind active things. Derived (ADR 0038). */
    accentSoft: string;
    /** What is past a target, beside the accent that filled up to it (a bar's end, a ring's second lap): apart from the accent and from the empty track. */
    over: string;
    /** The faint accent tint on a hero panel: its header, and the wash that falls from it. Well under `accentSoft`: a tint, not a fill. Derived (ADR 0038). */
    wash: string;
    /** Colour of the light thrown by lit things: primary actions, agent edits, the focused cell. Derived (ADR 0038). */
    glow: string;
    /** What is washed across the one card a page opens on: the accent gradient with the colours that lie on either side of it. Derived. */
    aura: readonly [string, string, string, string];
    onAccent: string;
    danger: string;
    /** Done / complete (finished sets, all-sets badge). */
    success: string;
    onSuccess: string;
    /** A finished set in the workout (ADR 0042): its row's gradient and its ticked checkbox. Green. */
    done: string;
    /** The tick on a `done` checkbox. */
    onDone: string;
    /** Medals for records (ADR 0024): 1st, 2nd and 3rd. */
    gold: string;
    silver: string;
    bronze: string;
    /** The light that falls on raised and glass things from above. */
    light: string;
    /** The smoke in a floating glass control (ui/Glass): laid over the blurred content under it. Derived. */
    glass: string;
    /** Glass's rim, and the light along its top edge. Derived. */
    glassEdge: string;
    /** The shadow a raised card throws (ui/energy cardLook). */
    shade: string;
    /** The light caught by a raised card's top edge. Derived. */
    topLight: string;
    /** Skeleton block base colour. */
    skeleton: string;
    /** Laid over the app behind whatever opens over it: lists, wheels, menus, sheets, drawers (include alpha). The page stays readable (ADR 0077). */
    scrim: string;
    /**
     * One colour per set type (ADR 0039): the set's number or letter, its box, the type menus. A set
     * keeps its type's colour when done. Each clears 4.5:1 on surface and raised.
     */
    setType: Record<SetTypeId, string>;
    /**
     * The exercises of a superset (ADR 0070), in order: A, B, C… (past the last, round again). An exercise's
     * badge is this colour with `onAccent` on it, its rail the colour alone: each clears 4.5:1 on surface and
     * raised, and carries `onAccent` at 4.5:1.
     */
    superset: readonly string[];
    /** One colour per sleep stage (the hypnogram, the stage bar): deep the darkest-reading, awake the warmest. */
    sleepStage: { awake: string; light: string; deep: string; rem: string; asleep: string; out_of_bed: string };
  };
  /**
   * Platform font family names (bundled via the expo-font config plugin). One face for
   * words and numbers alike (ADR 0115); `mono` for codes.
   */
  fonts: { body: string; mono: string };
  /** xxs: the gap between a row's name and its detail line. nest: around a control tucked into a card's corner (ui/nest). */
  space: { nest: number; xxs: number; xs: number; sm: number; md: number; lg: number; xl: number; xxl: number };
  /**
   * Corners. `lg`: groups, cards and open lists. What lies in their corners is worked out from it (ui/nest): `md` is a
   * picture inside a card's padding, so it is `lg` less `space.md`. `field`: a number cell, a chip. `sm`: small
   * marks. `pill`: buttons.
   */
  radius: { sm: number; md: number; lg: number; field: number; pill: number };
  /** How lit things are drawn (ADR 0032). */
  effects: {
    /** Angle of the accent gradient, in degrees (CSS: 0 = upward, 90 = to the right). */
    gradientAngle: number;
    /** Blur radius, in px, of the light a lit thing throws: sm for small marks, md for controls and tags, lg for primary actions and sheets. */
    glow: { sm: number; md: number; lg: number };
    /** Width of a bold outline: active chips, lit panels, the agent-edit frame. */
    stroke: number;
    /** Width of a thin rule: a row's divider, a card's frame, a chart's axis. */
    hairline: number;
    /** Dash pattern (SVG strokeDasharray, px) of a chart's guide line: a marked day, a reference value. */
    dash: { guide: string };
    /**
     * A set type's mark in its colour (ADR 0039): the colour's opacity (0–1) for its fill and
     * border in menus and lists, and for a hold-menu option under the finger.
     */
    typeBox: { fill: number; border: number; pressed: number };
    /** Floating glass (ui/Glass): how strongly it blurs what is under it (0–100). */
    glassBlur: number;
    /** How much of the surface lies in the tabs' pill, so its names read over any page (0–1). */
    pillFill: number;
    /**
     * The one card a page opens on, in `colors.aura`: how strong the wash across its surface is, and what each upper corner adds (0–1), how far
     * a corner reaches, px, and the hint of light at its edge: its strength (0–1) and reach, px.
     */
    aura: { wash: number; corner: number; corners: number; hint: { strength: number; reach: number } };
    /** How far a page fades to its canvas behind its floating footer, at the bottom edge (0–1). */
    edgeShade: number;
    /** How strong an input's outline is while nobody types in it (0–1), and the accent behind marked words. */
    atRest: number;
    marked: number;
    /** How far a raised card stands off the page: its shadow's drop and blur, px. */
    elevation: { drop: number; blur: number };
    /** Thickness of a progress rail: the active workout's exercise rail. */
    rail: number;
    /** The done colour in a done set's glass (0–1): its share at the top edge, where the light falls, and at the foot. */
    doneTint: { from: number; to: number };
    /** How far a raised row stands off its card: its shadow's drop and blur, px. */
    rowLift: { drop: number; blur: number };
    /** How strongly the app is blurred behind a sheet, over the scrim (0–100). */
    backdropBlur: number;
    /** The share (0–1) of the scrim that a layer over another layer adds: a list open in a sheet. */
    scrimOver: number;
    /** Opacity of what fades back while a field elsewhere is being typed in (the spotlight, ui/focus/FocusDim). */
    focusDim: number;
    /** Opacity of a control under the finger, or with nothing to do now. */
    held: number;
    /** Opacity of what is shown but out of scope: a calendar day outside the month shown. */
    faded: number;
    /** A panel's accent wash (`colors.wash`): how far down it reaches before it is gone, as a share (%) of the panel's height. */
    wash: number;
  };
  /**
   * The app's type scale (ADR 0115), px: 11, 12, 13, 16, 18, 22, 28, and 44 for a clock that is the whole page. Every size on a screen
   * is one of these by its name here (look.test.ts).
   */
  type: {
    /** A number's line height as a share of its size. */
    figureLeading: number;
    /** Bold text's (titles, button labels). */
    boldLeading: number;
    /** What stands on a picture or in a badge: a tab's count, a chart's ends. */
    tiny: number;
    /** The names on a figure drawn as a picture (the radar's corners, a time wheel's columns). */
    caption: number;
    /** Quiet text: field and column names, metadata, a hint. */
    detail: number;
    /** Everything read. */
    body: number;
    /** The text of a button or slide. */
    button: number;
    /** A page's title inside its floating header, and the text of a grouped row (ui/FormGroup). */
    bar: number;
    /** A small heading in a sheet (the calendar's month). */
    heading: number;
    /** The name of a part of a page (ui/SectionTitle). */
    section: number;
    /** A card's headline figure, a number being typed. */
    cardValue: number;
    /** A drawer's or sheet's title. */
    title: number;
    /** The words a page opens with (Home's greeting, a step). */
    page: number;
    /** Values in a row of stats (workout totals, dashboard numbers). */
    stat: number;
    /** The one number a screen is about: sets ticked on the active workout. */
    hero: number;
    /** A clock that is the whole page. */
    clock: number;
    /** A glyph that leads a small label (a stat's label, a section heading). */
    kickerGlyph: number;
    /** A choice's marks (ADR 0045): the radio ring at its end and the glyph or number that leads it. */
    mark: number;
    /** The figure inside the Food card's energy ring, and the smaller size once it is longer than `longFrom` characters. */
    ring: { size: number; longSize: number; longFrom: number };
  };
  /** Sizes of drawn figures, px (lifestyle body and sleep screens). */
  size: {
    /** Height of a chart over time (the weight trend, body fat, a measurement). */
    chart: number;
    /** Height of weeks side by side (ui/WeekBars). */
    weeks: number;
    /** The least width two small stats need beside a large figure; with less they go under it. */
    statsBeside: number;
    /** Height of a small chart beside or under another. */
    chartSmall: number;
    /** The most a week's bar is wide, so four weeks are bars and not blocks. */
    barMost: number;
    /** A trend line in a row of a list: its width and height. */
    rowTrend: { width: number; height: number };
    /** Height of a night's stage chart (the hypnogram). */
    hypnogram: number;
    /** Height of a measurement site's picture. */
    sitePicture: number;
    /** A photo's tile in the timeline grid: its height (width follows the photo's shape). */
    photoTile: number;
    /** The dot of one data point on a chart. */
    dot: number;
    /** Width of a trend line, and of the slider wipe's handle line. */
    line: number;
    /** The Food card's energy ring (its diameter). */
    ring: number;
    /** A day's "logged" dot under the calendar sheet's date. */
    calendarDot: number;
    /** The mark above a day's number (a workout done, planned, missed). */
    dayMark: number;
    /** A checkbox inside a row (the Food day's "Everything I ate is logged"). */
    checkSmall: number;
    /** The least height of a line in a list that is only read, and the width of its last column (a share of a reference). */
    readRow: number;
    readShare: number;
    /**
     * Placeholder heights while a screen's reads load, one per shape it stands in for, so a screen and
     * its tab's skeleton (ui/TabSkeleton) draw the same: a line of text, the day's arrows, a row, a
     * stat, a card, a list, a form, a sheet's body, the Food card, a whole settings page.
     */
    skeleton: { line: number; dayBar: number; row: number; stat: number; card: number; list: number; form: number; sheet: number; foodCard: number; page: number };
    /** Widths as a share of the row: a field two or three to a row, a narrow cell beside a wide one, an amount cell, a title's placeholder, a short line's. */
    columns: { two: `${number}%`; amount: `${number}%`; title: `${number}%`; short: `${number}%` };
    /**
     * The signed-in gate's skeleton (user/Gate.tsx), the app's frame before a user's data opens: where
     * the progress bar goes (`bar` high), a kicker, a title and a line, each a share of the row wide.
     */
    gate: { bar: number; kicker: number; row: number; kickerWidth: `${number}%`; titleWidth: `${number}%`; lineWidth: `${number}%` };
    /** A drawer's height as a share of the screen, by how much it holds (xl is the default). */
    drawer: { xs: number; sm: number; md: number; lg: number; xl: number };
  };
  motion: {
    fast: number;
    base: number;
    /** A reading easing to a new value: a timer ring filling up as a countdown starts, or after +/- seconds. */
    slow: number;
    /** Expand/collapse and other physical moves. Near-critical damping = stiff, no bounce. */
    spring: { stiffness: number; damping: number; mass: number };
    /** A pressed control springing back on release: a little overshoot, for life. */
    pop: { stiffness: number; damping: number; mass: number };
    /** How far a pressed control sinks: its scale while held (1 = not at all). */
    pressScale: number;
  };
  /** Optional time box for seasonal/event themes (ISO dates). */
  startsAt?: string;
  endsAt?: string;
}

/**
 * Named glyph slots every theme must fill. Themes swap the art (e.g. samurai → ninja glyphs);
 * components ask for a slot name.
 */
export const GLYPH_SLOTS = [
  'provider.google',
  'provider.email',
  'arrow.forward',
  'arrow.back',
  'brand.mark',
  'chevron.down',
  'chevron.back',
  'chevron.forward',
  // Supersets, progression and timers (ADRs 0069 to 0071): exercises done together, split up again, put in order, a row's grip, weight going up, time this set, spoken aloud.
  'link',
  'unlink',
  'order',
  'grip',
  'trend',
  'stopwatch',
  'voice',
  'check',
  'lock',
  'friends',
  'globe',
  'avatar.empty',
  'camera',
  // A video (ADR 0088).
  'play',
  'plus',
  'more',
  'timer',
  'note',
  'swap',
  'trash',
  'flag',
  'close',
  'info',
  // Exercise library: search field, favourite off / on.
  'search',
  'star',
  'star.filled',
  // Records: a medal on a set, a notice, a list (coloured by rank).
  'medal',
  // Friends (ADR 0029): share, cheer off / on, comments, what friends did, a QR code, add a friend, the leaderboard.
  'share',
  'cheer',
  'cheer.filled',
  'comment',
  'activity',
  'qr',
  'person.add',
  'trophy',
  // Workout stats and sections (ADR 0034): sets done, volume, an exercise, muscles worked; distance covered (ADR 0067).
  'layers',
  'plate',
  'dumbbell',
  // What an exercise is done with (features/exercises/present.ts): the rest of its kinds.
  'barbell',
  'kettlebell',
  'cable',
  'machine',
  'band',
  'ball',
  'roller',
  'bike',
  'bodyweight',
  'cardio',
  'muscle',
  'distance',
  // Library shelves (ADR 0040): a saved plan, a calendar month (routines).
  'template',
  'calendar',
  // Settings and what is measured (ADR 0073): you, a scale, a ruler, distance per time, time per distance, energy, warmth, a drink, a meal, health, who sees what, an agent, your data, references, leaving, change, the app's look, a photo.
  'person',
  'scale',
  'ruler',
  'gauge',
  'pace',
  'energy',
  'thermometer',
  'drop',
  'food',
  // What kind of food it is, beside a plain one: a supplement, something cooked from a recipe.
  'pill',
  'pot',
  // A night's sleep.
  'sleep',
  'heart',
  'shield',
  'agent',
  'data',
  'book',
  'exit',
  'edit',
  'theme',
  // An update of the app to get.
  'download',
  // Water: a glass, a bottle, and taking the last back.
  'glass',
  'bottle',
  'undo',
  // Bottom control pane (one per tab).
  'tab.network',
  'tab.lifestyle',
  'tab.dashboard',
  'tab.progress',
  'tab.library',
] as const;
export type GlyphSlot = (typeof GLYPH_SLOTS)[number];

/** The colours the framework works out from a theme's accent (ADR 0038); a source does not write them. */
export type DerivedColor = 'line' | 'well' | 'accentSoft' | 'wash' | 'glow' | 'aura' | 'glass' | 'glassEdge' | 'topLight';

/**
 * What a theme author writes (ADR 0038). Colours that should carry the accent are not chosen
 * freely: the framework mixes the theme's accent into them, so every theme's gridlines, tints and
 * glow take its own hue and a new theme can't end up with grey lines against a coloured accent.
 * - `colors.edge` here is the neutral outline grey before the accent goes in.
 * - `line` is `surface` with `tint.line` of the accent mixed in; `edge` is the neutral edge with
 *   `tint.edge` of it.
 * - `well` is the darker of `canvas` and `raised`: an input is sunk into the card it lies on, in a light theme too.
 * - `glass` and `topLight` are `light` at `tint.glass` and `tint.topLight` opacity, `glassEdge` the `ink` at `tint.glassEdge`: glass has no colour of its own.
 * - `accentSoft`, `wash` and `glow` are the accent at `tint.soft`, `tint.wash` and `tint.glow` opacity.
 */
export type ThemeSourceColors = Omit<ThemeTokens['colors'], DerivedColor>;
export interface ThemeTint {
  line: number;
  edge: number;
  soft: number;
  wash: number;
  glow: number;
  glass: number;
  glassEdge: number;
  topLight: number;
}
export type ThemeSource = Omit<ThemeTokens, 'colors'> & { colors: ThemeSourceColors; tint: ThemeTint };

/** A theme's tokens from its source (ADR 0038). Throws on a colour that is not #RRGGBB. */
export function defineTheme({ tint, colors, ...rest }: ThemeSource): ThemeTokens {
  return { ...rest, colors: themeColors(colors, tint) };
}

/** The full palette from a source's colours: lines, outlines, tints and glow take the accent. */
export function themeColors(colors: ThemeSourceColors, tint: ThemeTint): ThemeTokens['colors'] {
  return {
    ...colors,
    line: mixColor(colors.surface, colors.accent, tint.line),
    edge: mixColor(colors.edge, colors.accent, tint.edge),
    well: luminance(colors.canvas) < luminance(colors.raised) ? colors.canvas : colors.raised,
    accentSoft: withAlpha(colors.accent, tint.soft),
    wash: withAlpha(colors.accent, tint.wash),
    glow: withAlpha(colors.accent, tint.glow),
    aura: [turnHue(colors.accent, -AURA_TURN), colors.accent, colors.accentEnd, turnHue(colors.accentEnd, AURA_TURN)],
    glass: withAlpha(colors.light, tint.glass),
    glassEdge: withAlpha(colors.ink, tint.glassEdge),
    topLight: withAlpha(colors.light, tint.topLight),
  };
}

/** How far beside the accent gradient the outer colours of `aura` lie, degrees. */
const AURA_TURN = 45;

/** A colour turned round the colour wheel, as light and as strong as before. */
export function turnHue(hex: string, degrees: number): string {
  const [r, g, b] = rgb(hex).map((v) => v / 255) as [number, number, number];
  const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
  const d = hi - lo;
  if (d === 0) return hex;
  const at = hi === r ? ((g - b) / d) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const h = (((at * 60 + degrees) % 360) + 360) % 360;
  const x = lo + d * (1 - Math.abs(((h / 60) % 2) - 1));
  const turned = [[hi, x, lo], [x, hi, lo], [lo, hi, x], [lo, x, hi], [x, lo, hi], [hi, lo, x]][Math.floor(h / 60)]!;
  return '#' + turned.map((v) => Math.round(v * 255).toString(16).padStart(2, '0').toUpperCase()).join('');
}

/**
 * Strength going down, staying and going up (ADR 0122): red, amber and green in every theme, where a theme's own warning or medal colour
 * may be orange or tan. They fill muscles and marks, never words; a mark's shape says the same.
 */
export const TREND_COLORS = {
  light: { down: '#9E0F28', level: '#B57A00', up: '#329B4C' },
  dark: { down: '#F0434E', level: '#F5C542', up: '#3DDC84' },
} as const;

/** `from` moved `amount` (0–1) of the way to `to`, per channel. Both must be #RRGGBB. */
export function mixColor(from: string, to: string, amount: number): string {
  const a = rgb(from);
  const b = rgb(to);
  share(amount);
  return '#' + a.map((v, i) => Math.round(v + (b[i]! - v) * amount).toString(16).padStart(2, '0').toUpperCase()).join('');
}

/** A #RRGGBB colour at `alpha` (0–1) opacity, as rgba(). */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex);
  share(alpha);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** WCAG contrast ratio between two #RRGGBB colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** How light a #RRGGBB colour is to the eye (WCAG relative luminance, 0–1). */
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function share(n: number) {
  if (!(n >= 0 && n <= 1)) throw new Error(`theme: share ${n} is outside 0–1`);
}

function rgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(hex);
  if (!m) throw new Error(`theme: ${hex} is not #RRGGBB`);
  return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
}
