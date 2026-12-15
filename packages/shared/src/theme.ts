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
    /** Raised surfaces (sheets, inputs on focus). */
    surface: string;
    /** Hairlines, input underlines, dividers. */
    line: string;
    ink: string;
    inkMuted: string;
    accent: string;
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
  /** Platform font family names (bundled via the expo-font config plugin). */
  fonts: { display: string; body: string; mono: string };
  space: { xs: number; sm: number; md: number; lg: number; xl: number; xxl: number };
  radius: { sm: number; md: number };
  motion: {
    fast: number;
    base: number;
    /** Expand/collapse and other physical moves. Near-critical damping = stiff, no bounce. */
    spring: { stiffness: number; damping: number; mass: number };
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
  // Bottom control pane (one per tab).
  'tab.network',
  'tab.lifestyle',
  'tab.dashboard',
  'tab.progress',
  'tab.library',
] as const;
export type GlyphSlot = (typeof GLYPH_SLOTS)[number];
