import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { GlyphSlot } from '@swole/shared';

export interface GlyphProps {
  size?: number;
  color: string;
}
export type GlyphSet = Record<GlyphSlot, (p: GlyphProps) => React.ReactElement>;

/** Two lifters side by side: your people (the Network tab, and Friends as an audience). */
const twoLifters = ({ size = 20, color }: GlyphProps) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="8.5" cy="8.5" r="3" stroke={color} strokeWidth={2.2} fill="none" />
      <Circle cx="16.5" cy="9.5" r="2.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M3 19.5c.6-3.4 2.8-5.5 5.5-5.5s4.9 2.1 5.5 5.5M14.5 14.6c.6-.3 1.3-.4 2-.4 2.3 0 4 1.7 4.5 4.8" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
);

/** Volt theme glyphs: heavy 2.2 strokes, square ends. Google's "G" keeps its brand colours (Google sign-in branding rules). */
export const voltGlyphs: GlyphSet = {
  'provider.google': ({ size = 20 }) => (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <Path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <Path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </Svg>
  ),
  'provider.email': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="2.5" y="5" width="19" height="14" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M3 6l9 7 9-7" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  'arrow.forward': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3 12h16M13 5l7 7-7 7" stroke={color} strokeWidth={2.8} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  'arrow.back': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M21 12H5M11 5l-7 7 7 7" stroke={color} strokeWidth={2.8} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  'chevron.back': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M15.5 4.5L8 12l7.5 7.5" stroke={color} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'chevron.forward': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M8.5 4.5L16 12l-7.5 7.5" stroke={color} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'chevron.down': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5 9l7 7 7-7" stroke={color} strokeWidth={2.8} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // A superset: two chain links.
  link: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M10 7H7a5 5 0 000 10h3M14 7h3a5 5 0 010 10h-3M8.5 12h7" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // Split up: the same links, pulled apart.
  unlink: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M8 7H7a5 5 0 000 10h1M16 7h1a5 5 0 010 10h-1M12 4v3M12 17v3" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // Put in order: up beside down.
  order: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M8 20V5M4 8.5L8 4.5l4 4M16 4v15M12 15.5l4 4 4-4" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // The knurling of a bar: where a row is held to move it.
  grip: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5 8.5h14M5 15.5h14" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // Progression: a climb in steps.
  trend: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3 19h5v-5h5V9h5M14.5 4.5H20V10" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // Time this: a watch with a start mark in it.
  stopwatch: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="12" cy="13.5" r="7.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M9.5 3h5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Path d="M10.2 10.3l5 3.2-5 3.2z" fill={color} />
    </Svg>
  ),
  // Said aloud: a speaker and its sound.
  voice: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3.5 9.5v5H7l5 4.5v-14L7 9.5z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M15.5 9a4.5 4.5 0 010 6M18.3 6.2a8.4 8.4 0 010 11.6" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  check: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 12.5l5 5L20 6.5" stroke={color} strokeWidth={3} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // Padlock drawn as a collar clip: square body, round shackle.
  lock: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="5" y="10.5" width="14" height="10" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M8 10.5V7.5a4 4 0 018 0v3" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="11" y="14" width="2" height="3" fill={color} />
    </Svg>
  ),
  // Who sees a workout (ADR 0039): two lifters for Friends, a globe for Everyone; Only me is the lock.
  friends: (p) => twoLifters(p),
  globe: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M3.5 12h17M12 3.5c-2.6 2.6-3.6 5.4-3.6 8.5s1 5.9 3.6 8.5M12 3.5c2.6 2.6 3.6 5.4 3.6 8.5s-1 5.9-3.6 8.5" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  // Empty avatar: a plate with no lifter on it yet.
  'avatar.empty': ({ size = 64, color }) => (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Circle cx="32" cy="24" r="10" stroke={color} strokeWidth={3} fill="none" />
      <Path d="M12 56c2-11 10-17 20-17s18 6 20 17" stroke={color} strokeWidth={3} fill="none" />
    </Svg>
  ),
  camera: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3 8h4l2-3h6l2 3h4v12H3z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Circle cx="12" cy="13.5" r="3.5" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  play: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M7 4.5l13 7.5-13 7.5z" fill={color} />
    </Svg>
  ),
  // A plate ring with a lightning bolt through it: the brand mark for this theme.
  'brand.mark': ({ size = 28, color }) => (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <Circle cx="16" cy="16" r="13.5" stroke={color} strokeWidth={3.5} fill="none" />
      <Path d="M18 5.5L9.5 17.5h6l-2 9 9-12.5h-6.2z" fill={color} />
    </Svg>
  ),
  plus: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 4v16M4 12h16" stroke={color} strokeWidth={2.8} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // Three plates on a bar, end-on.
  more: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="3.5" y="10.5" width="3" height="3" fill={color} />
      <Rect x="10.5" y="10.5" width="3" height="3" fill={color} />
      <Rect x="17.5" y="10.5" width="3" height="3" fill={color} />
    </Svg>
  ),
  info: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M12 11v6M12 7.2v.1" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  timer: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="12" cy="13.5" r="7.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M12 13.5V9M9.5 3h5M18.5 6.5l1.5-1.5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  note: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5 3.5h10l4 4v13H5z" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M8.5 11h7M8.5 14.5h7M8.5 18h4" stroke={color} strokeWidth={2} fill="none" />
    </Svg>
  ),
  swap: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  trash: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 6.5h16M9 6.5V3.5h6v3M6.5 6.5l1 14h9l1-14" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  close: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5 5l14 14M19 5L5 19" stroke={color} strokeWidth={2.8} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // Bottom control pane. Same weight as the rest of the set: 2.2 strokes, square ends.
  // Two lifters side by side: your people.
  search: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="10.5" cy="10.5" r="6.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M15.5 15.5l5 5" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  star: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 3.6l2.5 5.3 5.8.7-4.3 4 1.1 5.8L12 16.6l-5.1 2.8 1.1-5.8-4.3-4 5.8-.7z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
    </Svg>
  ),
  'star.filled': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 3.6l2.5 5.3 5.8.7-4.3 4 1.1 5.8L12 16.6l-5.1 2.8 1.1-5.8-4.3-4 5.8-.7z" stroke={color} strokeWidth={2.2} fill={color} strokeLinejoin="miter" />
    </Svg>
  ),
  // Sets: three stacked layers.
  layers: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 3.5l9 4.5-9 4.5L3 8z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M3 12.5l9 4.5 9-4.5M3 17l9 4.5 9-4.5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // Volume: a weight plate with its hole and grip slot.
  plate: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth={2.2} fill="none" />
      <Circle cx="12" cy="12" r="2.6" fill={color} />
      <Path d="M8.2 5.8a7 7 0 017.6 0" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  // An exercise: a dumbbell, square plates.
  dumbbell: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="2.5" y="8" width="3" height="8" fill={color} />
      <Rect x="18.5" y="8" width="3" height="8" fill={color} />
      <Rect x="5.5" y="5.5" width="3" height="13" fill={color} />
      <Rect x="15.5" y="5.5" width="3" height="13" fill={color} />
      <Path d="M8.5 12h7" stroke={color} strokeWidth={2.6} fill="none" />
    </Svg>
  ),
  // Muscles worked: a flexed arm.
  // A route from where you set off to a flag's ring at its end.
  distance: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="5.5" cy="18.5" r="2.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Circle cx="18.5" cy="5.5" r="2.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M8 18.5h7.5a3.25 3.25 0 000-6.5h-7a3.25 3.25 0 010-6.5H16" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  muscle: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M4 20.5c.4-4.6 2.6-7.9 6.6-9.4L9 7.4l1.6-3.9 3.4.6-.6 2.5 1.4 2.9c3.4-.5 6.4 1.6 6.7 5 .3 3.4-2.4 6-6.6 6H4z"
        stroke={color}
        strokeWidth={2.2}
        fill="none"
        strokeLinejoin="round"
      />
      <Path d="M10.6 14.6c1.6-1.6 3.6-2 5.6-1.4" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  // A medal on its ribbon: two straps meeting at a disc.
  medal: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M7.5 2.5l3.2 7M16.5 2.5l-3.2 7" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
      <Circle cx="12" cy="15.5" r="6" fill={color} />
    </Svg>
  ),
  // A box with an arrow leaving it.
  share: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 3v12M7 8l5-5 5 5" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
      <Path d="M5 12v8.5h14V12" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  // A raised fist's flame: a cheer.
  cheer: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 21c-4 0-6.5-2.6-6.5-6 0-3.6 3-5.5 3.5-9 2 1.3 3 3 3 5 1-.6 1.7-1.7 2-3 2.3 1.8 4.5 4.3 4.5 7 0 3.4-2.5 6-6.5 6z" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  'cheer.filled': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 21c-4 0-6.5-2.6-6.5-6 0-3.6 3-5.5 3.5-9 2 1.3 3 3 3 5 1-.6 1.7-1.7 2-3 2.3 1.8 4.5 4.3 4.5 7 0 3.4-2.5 6-6.5 6z" stroke={color} strokeWidth={2.2} fill={color} />
    </Svg>
  ),
  comment: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3.5 4.5h17v12h-9l-5 4v-4h-3z" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  // A heart: what friends did (cheers, comments, requests).
  activity: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 20.5C6 16.2 3 12.9 3 9.1a4.7 4.7 0 019-2 4.7 4.7 0 019 2c0 3.8-3 7.1-9 11.4z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="round" />
    </Svg>
  ),
  qr: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="3.5" y="3.5" width="6.5" height="6.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="14" y="3.5" width="6.5" height="6.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="3.5" y="14" width="6.5" height="6.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M14 14h3v3h-3zM17.5 17.5h3v3h-3z" fill={color} />
    </Svg>
  ),
  'person.add': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="9.5" cy="8" r="3.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M3 20c.6-3.8 3.1-6 6.5-6s5.9 2.2 6.5 6M19 8v6M16 11h6" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  trophy: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M7 3.5h10v5a5 5 0 01-10 0zM7 5.5H3.5c0 3 1.5 4.5 3.8 4.8M17 5.5h3.5c0 3-1.5 4.5-3.8 4.8M12 13.5v4M8 20.5h8" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  // A clipboard with two lines: a saved plan (a template).
  template: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="5" y="5" width="14" height="16" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="9" y="3" width="6" height="4" fill={color} />
      <Path d="M8.5 11.5h7M8.5 15.5h4.5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // A month page with one day filled: a routine's weeks.
  calendar: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="3.5" y="5.5" width="17" height="15" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M3.5 10h17M8 3v4M16 3v4" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Rect x="13" y="13.5" width="4" height="4" fill={color} />
    </Svg>
  ),
  // You: head and shoulders.
  person: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="12" cy="8" r="4" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M4 20.5c.7-4 3.7-6.5 8-6.5s7.3 2.5 8 6.5" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  // A bathroom scale with its needle.
  scale: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="3.5" y="3.5" width="17" height="17" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M7.5 9.5a6.5 6.5 0 019 0M12 11l2-3.2" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // A ruler with its marks.
  ruler: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="2.5" y="7.5" width="19" height="9" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M7 8v3M12 8v4.5M17 8v3" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // A speedometer: distance per time.
  gauge: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4.6 18.5a9 9 0 1114.8 0" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Path d="M12 14l4-4.5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Circle cx="12" cy="14" r="1.8" fill={color} />
    </Svg>
  ),
  // A running shoe: time per distance.
  pace: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3 17.5h18v-3.2l-6.5-2.6L11.5 6H9.8L8.5 9.5H3z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M12.2 10.8l1.8-1.2" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // A bolt: energy burned and eaten.
  energy: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M13.5 3L5.5 13.5h5.2L9.8 21l8.7-11h-5.6z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
    </Svg>
  ),
  // A thermometer.
  thermometer: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M9.2 13.6V5.8a2.8 2.8 0 015.6 0v7.8a4.4 4.4 0 11-5.6 0z" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M12 9.5v6" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Circle cx="12" cy="17" r="1.6" fill={color} />
    </Svg>
  ),
  // A drop: what you drink.
  drop: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 3.2c3.6 4.4 6 7.4 6 10.6a6 6 0 01-12 0c0-3.2 2.4-6.2 6-10.6z" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  // A warm bowl: what you eat.
  food: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3 11.5h18a9 9 0 01-18 0z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M8.5 8c0-2 1.6-2 1.6-4M13.9 8c0-2 1.6-2 1.6-4" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // A heart with its beat: the health store.
  heart: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 20C6.5 16 3.5 12.7 3.5 9a4.4 4.4 0 018.5-1.7A4.4 4.4 0 0120.5 9c0 3.7-3 7-8.5 11z" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M7.5 11.5h2.4l1.5-2.4 1.9 4.2 1.2-1.8h2" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // A shield: who sees what.
  shield: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 3l7.5 3v5.5c0 4.6-3 7.7-7.5 9.5-4.5-1.8-7.5-4.9-7.5-9.5V6z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M8.8 11.8l2.3 2.3 4.1-4.4" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // A spark: an AI agent.
  agent: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M10.5 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M18.5 15.5v5M16 18h5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // Your data: a stack of discs.
  data: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4.5 6c0-1.6 3.4-2.8 7.5-2.8s7.5 1.2 7.5 2.8-3.4 2.8-7.5 2.8S4.5 7.6 4.5 6zM4.5 6v12c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8V6" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M4.5 12c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  // An open book: references.
  book: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 6.5C10 4.9 7.2 4.4 3.5 4.5v14c3.7-.1 6.5.4 8.5 2 2-1.6 4.8-2.1 8.5-2v-14c-3.7-.1-6.5.4-8.5 2zM12 6.5v14" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
    </Svg>
  ),
  // Out through the door.
  exit: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M10 4H4.5v16H10" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Path d="M10 12h9.5M15.5 7.5l4.5 4.5-4.5 4.5" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // A pencil.
  // A disc, half of it filled: one thing in two looks.
  theme: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="12" cy="12" r="8.4" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M12 3.6a8.4 8.4 0 010 16.8z" fill={color} />
    </Svg>
  ),
  // Down onto a line: an update to get.
  download: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 3.5v11.5M7 10.5l5 5 5-5" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
      <Path d="M4.5 20h15" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // A water glass, a bottle, and the last thing taken back.
  glass: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5.5 4h13l-1.6 16H7.1z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M6.4 11h11.2" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  bottle: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M9.5 3h5v4.5l2.5 3V21H7V10.5l2.5-3z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M7 14h10" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  undo: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4.5 9H14a5.5 5.5 0 010 11H8" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M9 4L4 9l5 5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  edit: ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4.5 19.5l1-4.5L16 4.5 19.5 8 9 18.5z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M13.5 7l3.5 3.5" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  'tab.network': (p) => twoLifters(p),
  // Crescent and a leaf stem: sleep, food, the rest of the day.
  'tab.lifestyle': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M15.5 4.2A8 8 0 1019.8 15 6.5 6.5 0 0115.5 4.2z" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M9 15.5c2.5-.2 4-1.7 4.2-4.2-2.5.2-4 1.7-4.2 4.2zM9 15.5l-1.5 1.5" stroke={color} strokeWidth={2} fill="none" strokeLinecap="square" />
    </Svg>
  ),
  // Four blocks, one filled: today at a glance.
  'tab.dashboard': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="4" y="4" width="7" height="9" fill={color} />
      <Rect x="13" y="4" width="7" height="5" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="4" y="15" width="7" height="5" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="13" y="11" width="7" height="9" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
  // Rising bars on a baseline.
  'tab.progress': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3.5 20.5h17" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Rect x="5" y="14" width="3" height="4" fill={color} />
      <Rect x="10.5" y="10" width="3" height="8" fill={color} />
      <Rect x="16" y="5" width="3" height="13" fill={color} />
    </Svg>
  ),
  // Two books upright, one leaning: templates, routines, exercises.
  'tab.library': ({ size = 20, color }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="4" y="4" width="4" height="16" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="10" y="4" width="4" height="16" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M15.5 5.2l3.6-.9 2.9 14.9-3.6.9z" stroke={color} strokeWidth={2.2} fill="none" />
    </Svg>
  ),
};
