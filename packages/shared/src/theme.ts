/**
 * Theme contract (ADR 0002). The API will serve manifests of this shape; the app bundles a default.
 * Components read semantic tokens only — never raw palette values.
 */
export interface ThemeTokens {
  id: string;
  name: string;
  colors: {
    /** Screen background. */
    canvas: string;
    /** Raised surfaces (sheets, cards, the control pane). */
    surface: string;
    /** A step above surface: keys, cells, chips, pressed rows. */
    raised: string;
    /** Hairlines and dividers between content. */
    line: string;
    /** The outline of an interactive control (chip, outlined button, input underline): at least 3:1 on canvas. */
    edge: string;
    ink: string;
    inkMuted: string;
    /** The theme's energy colour: actions, live state, selection, progress, records being chased. */
    accent: string;
    /** Second stop of the accent gradient on primary actions, progress fills and chart areas. */
    accentEnd: string;
    /** The accent at low strength (include alpha): selected chips, tinted fills behind active things. */
    accentSoft: string;
    /** The faint accent tint on a hero panel: its header, and the wash that falls from it. Well under `accentSoft`: a tint, not a fill. */
    wash: string;
    /** Colour of the light thrown by lit things (include alpha): primary actions, agent edits, the focused cell. */
    glow: string;
    onAccent: string;
    danger: string;
    /** Done / complete (finished sets, all-sets badge). */
    success: string;
    onSuccess: string;
    /** Medals for records (ADR 0024): 1st, 2nd and 3rd. */
    gold: string;
    silver: string;
    bronze: string;
    /** Skeleton block base colour. */
    skeleton: string;
    /** Tint laid over blurred content behind popovers (include alpha). */
    scrim: string;
  };
  /**
   * Platform font family names (bundled via the expo-font config plugin). `display` is the heavy
   * poster face for titles and hero numbers; `body` everything else, and any figures that must
   * keep their width (running timers, keys).
   */
  fonts: { display: string; body: string; mono: string };
  space: { xs: number; sm: number; md: number; lg: number; xl: number; xxl: number };
  /** sm: keys, cells, chips, buttons. md: cards, sheets. pill: tags and counts. */
  radius: { sm: number; md: number; pill: number };
  /** How lit things are drawn (ADR 0032). */
  effects: {
    /** Angle of the accent gradient, in degrees (CSS: 0 = upward, 90 = to the right). */
    gradientAngle: number;
    /** Blur radius, in px, of the light a lit thing throws: sm for small marks, md for controls and tags, lg for primary actions and sheets. */
    glow: { sm: number; md: number; lg: number };
    /** Width of a bold outline: active chips, lit panels, the agent-edit frame. */
    stroke: number;
    /** Thickness of a progress rail: the active workout's exercise rail. */
    rail: number;
    /** A panel's accent wash (`colors.wash`): how far down it reaches before it is gone, as a share (%) of the panel's height. */
    wash: number;
    /**
     * The diagonal cut that ends a hero panel (ADR 0034, 0036): its height, px, and how strong the line
     * that traces it (`stroke` wide) starts on the left (0–1) before it fades out to the right.
     */
    slash: { height: number; strength: number };
  };
  /** Type rules (ADR 0032). Sizes are px. */
  type: {
    /** From this size up, Display is set in the poster face, in caps. */
    posterMin: number;
    /** Poster face: tracking and line height, each as a share of the size. */
    posterTracking: number;
    posterLeading: number;
    /** Bold body face (Display below posterMin, or tabular): line height as a share of the size. */
    boldLeading: number;
    /** Values in a row of stats (workout totals, dashboard numbers), in the poster face. */
    stat: number;
    /** The one number a screen is about: sets ticked on the active workout. */
    hero: number;
    /** Kicker over a title, and the caps label on compact buttons and slides: size and tracking. */
    kicker: { size: number; tracking: number };
    /** A glyph that leads a Kicker label (a stat's label, a section heading), px. */
    kickerGlyph: number;
    caps: { size: number; tracking: number };
  };
  motion: {
    fast: number;
    base: number;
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
  'check',
  'lock',
  'avatar.empty',
  'camera',
  'plus',
  'more',
  'timer',
  'note',
  'swap',
  'trash',
  'close',
  'info',
  // Exercise library: search field, favourite off / on.
  'search',
  'star',
  'star.filled',
  // Records: a medal on a set, a notice, a list (coloured by rank).
  'medal',
  // Friends (ADR 0029): share, cheer off / on, comments, notifications, a QR code, add a friend, the leaderboard.
  'share',
  'cheer',
  'cheer.filled',
  'comment',
  'bell',
  'qr',
  'person.add',
  'trophy',
  // Workout stats and sections (ADR 0034): sets done, volume, an exercise, muscles worked.
  'layers',
  'plate',
  'dumbbell',
  'muscle',
  // Bottom control pane (one per tab).
  'tab.network',
  'tab.lifestyle',
  'tab.dashboard',
  'tab.progress',
  'tab.library',
] as const;
export type GlyphSlot = (typeof GLYPH_SLOTS)[number];
