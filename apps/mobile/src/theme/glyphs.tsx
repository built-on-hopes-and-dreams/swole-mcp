import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { GlyphSlot } from '@swole/shared';

export interface GlyphProps {
  size?: number;
  color: string;
}
export type GlyphSet = Record<GlyphSlot, (p: GlyphProps) => React.ReactElement>;

/** A glyph on a square grid of `box`, `standard` across where it is given no size. */
const drawn =
  (box: number, standard: number, draw: (color: string) => React.ReactElement) =>
  ({ size = standard, color }: GlyphProps) => (
    <Svg width={size} height={size} viewBox={`0 0 ${box} ${box}`}>
      {draw(color)}
    </Svg>
  );

/** Two lifters side by side: your people (the Network tab, and Friends as an audience). */
const twoLifters = drawn(24, 20, (color) => (
    <>
      <Circle cx="8.5" cy="8.5" r="3" stroke={color} strokeWidth={2.2} fill="none" />
      <Circle cx="16.5" cy="9.5" r="2.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M3 19.5c.6-3.4 2.8-5.5 5.5-5.5s4.9 2.1 5.5 5.5M14.5 14.6c.6-.3 1.3-.4 2-.4 2.3 0 4 1.7 4.5 4.8" stroke={color} strokeWidth={2.2} fill="none" />
    </>
));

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
  'provider.email': drawn(24, 20, (color) => (
    <>
      <Rect x="2.5" y="5" width="19" height="14" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M3 6l9 7 9-7" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  'arrow.forward': drawn(24, 20, (color) => (
    <>
      <Path d="M3 12h16M13 5l7 7-7 7" stroke={color} strokeWidth={2.8} fill="none" strokeLinecap="square" />
    </>
  )),
  'arrow.back': drawn(24, 20, (color) => (
    <>
      <Path d="M21 12H5M11 5l-7 7 7 7" stroke={color} strokeWidth={2.8} fill="none" strokeLinecap="square" />
    </>
  )),
  'chevron.back': drawn(24, 20, (color) => (
    <>
      <Path d="M15.5 4.5L8 12l7.5 7.5" stroke={color} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  )),
  'chevron.forward': drawn(24, 20, (color) => (
    <>
      <Path d="M8.5 4.5L16 12l-7.5 7.5" stroke={color} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  )),
  'chevron.down': drawn(24, 20, (color) => (
    <>
      <Path d="M5 9l7 7 7-7" stroke={color} strokeWidth={2.8} fill="none" strokeLinecap="square" />
    </>
  )),
  // A superset: two chain links.
  link: drawn(24, 20, (color) => (
    <>
      <Path d="M10 7H7a5 5 0 000 10h3M14 7h3a5 5 0 010 10h-3M8.5 12h7" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </>
  )),
  // Split up: the same links, pulled apart.
  unlink: drawn(24, 20, (color) => (
    <>
      <Path d="M8 7H7a5 5 0 000 10h1M16 7h1a5 5 0 010 10h-1M12 4v3M12 17v3" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </>
  )),
  // Put in order: up beside down.
  order: drawn(24, 20, (color) => (
    <>
      <Path d="M8 20V5M4 8.5L8 4.5l4 4M16 4v15M12 15.5l4 4 4-4" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </>
  )),
  // The knurling of a bar: where a row is held to move it.
  grip: drawn(24, 20, (color) => (
    <>
      <Path d="M5 8.5h14M5 15.5h14" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </>
  )),
  // Progression: a climb in steps.
  trend: drawn(24, 20, (color) => (
    <>
      <Path d="M3 19h5v-5h5V9h5M14.5 4.5H20V10" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </>
  )),
  // Time this: a watch with a start mark in it.
  stopwatch: drawn(24, 20, (color) => (
    <>
      <Circle cx="12" cy="13.5" r="7.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M9.5 3h5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Path d="M10.2 10.3l5 3.2-5 3.2z" fill={color} />
    </>
  )),
  // Said aloud: a speaker and its sound.
  voice: drawn(24, 20, (color) => (
    <>
      <Path d="M3.5 9.5v5H7l5 4.5v-14L7 9.5z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M15.5 9a4.5 4.5 0 010 6M18.3 6.2a8.4 8.4 0 010 11.6" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  check: drawn(24, 20, (color) => (
    <>
      <Path d="M4 12.5l5 5L20 6.5" stroke={color} strokeWidth={3} fill="none" strokeLinecap="square" />
    </>
  )),
  // Padlock drawn as a collar clip: square body, round shackle.
  lock: drawn(24, 20, (color) => (
    <>
      <Rect x="5" y="10.5" width="14" height="10" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M8 10.5V7.5a4 4 0 018 0v3" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="11" y="14" width="2" height="3" fill={color} />
    </>
  )),
  // Who sees a workout (ADR 0039): two lifters for Friends, a globe for Everyone; Only me is the lock.
  friends: (p) => twoLifters(p),
  globe: drawn(24, 20, (color) => (
    <>
      <Circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M3.5 12h17M12 3.5c-2.6 2.6-3.6 5.4-3.6 8.5s1 5.9 3.6 8.5M12 3.5c2.6 2.6 3.6 5.4 3.6 8.5s-1 5.9-3.6 8.5" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // Empty avatar: a plate with no lifter on it yet.
  'avatar.empty': drawn(64, 64, (color) => (
    <>
      <Circle cx="32" cy="24" r="10" stroke={color} strokeWidth={3} fill="none" />
      <Path d="M12 56c2-11 10-17 20-17s18 6 20 17" stroke={color} strokeWidth={3} fill="none" />
    </>
  )),
  camera: drawn(24, 20, (color) => (
    <>
      <Path d="M3 8h4l2-3h6l2 3h4v12H3z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Circle cx="12" cy="13.5" r="3.5" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  play: drawn(24, 20, (color) => (
    <>
      <Path d="M7 4.5l13 7.5-13 7.5z" fill={color} />
    </>
  )),
  // A plate ring with a lightning bolt through it: the brand mark for this theme.
  'brand.mark': drawn(32, 28, (color) => (
    <>
      <Circle cx="16" cy="16" r="13.5" stroke={color} strokeWidth={3.5} fill="none" />
      <Path d="M18 5.5L9.5 17.5h6l-2 9 9-12.5h-6.2z" fill={color} />
    </>
  )),
  plus: drawn(24, 20, (color) => (
    <>
      <Path d="M12 4v16M4 12h16" stroke={color} strokeWidth={2.8} fill="none" strokeLinecap="square" />
    </>
  )),
  // Three plates on a bar, end-on.
  more: drawn(24, 20, (color) => (
    <>
      <Rect x="3.5" y="10.5" width="3" height="3" fill={color} />
      <Rect x="10.5" y="10.5" width="3" height="3" fill={color} />
      <Rect x="17.5" y="10.5" width="3" height="3" fill={color} />
    </>
  )),
  info: drawn(24, 20, (color) => (
    <>
      <Circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M12 11v6M12 7.2v.1" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </>
  )),
  timer: drawn(24, 20, (color) => (
    <>
      <Circle cx="12" cy="13.5" r="7.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M12 13.5V9M9.5 3h5M18.5 6.5l1.5-1.5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </>
  )),
  note: drawn(24, 20, (color) => (
    <>
      <Path d="M5 3.5h10l4 4v13H5z" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M8.5 11h7M8.5 14.5h7M8.5 18h4" stroke={color} strokeWidth={2} fill="none" />
    </>
  )),
  swap: drawn(24, 20, (color) => (
    <>
      <Path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </>
  )),
  trash: drawn(24, 20, (color) => (
    <>
      <Path d="M4 6.5h16M9 6.5V3.5h6v3M6.5 6.5l1 14h9l1-14" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // A flag on its pole: something to report.
  flag: drawn(24, 20, (color) => (
    <Path d="M6 21V4h12l-3 4.5 3 4.5H6" stroke={color} strokeWidth={2.2} fill="none" />
  )),
  close: drawn(24, 20, (color) => (
    <>
      <Path d="M5 5l14 14M19 5L5 19" stroke={color} strokeWidth={2.8} fill="none" strokeLinecap="square" />
    </>
  )),
  // Bottom control pane. Same weight as the rest of the set: 2.2 strokes, square ends.
  // Two lifters side by side: your people.
  search: drawn(24, 20, (color) => (
    <>
      <Circle cx="10.5" cy="10.5" r="6.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M15.5 15.5l5 5" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </>
  )),
  star: drawn(24, 20, (color) => (
    <>
      <Path d="M12 3.6l2.5 5.3 5.8.7-4.3 4 1.1 5.8L12 16.6l-5.1 2.8 1.1-5.8-4.3-4 5.8-.7z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
    </>
  )),
  'star.filled': drawn(24, 20, (color) => (
    <>
      <Path d="M12 3.6l2.5 5.3 5.8.7-4.3 4 1.1 5.8L12 16.6l-5.1 2.8 1.1-5.8-4.3-4 5.8-.7z" stroke={color} strokeWidth={2.2} fill={color} strokeLinejoin="miter" />
    </>
  )),
  // Sets: three stacked layers.
  layers: drawn(24, 20, (color) => (
    <>
      <Path d="M12 3.5l9 4.5-9 4.5L3 8z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M3 12.5l9 4.5 9-4.5M3 17l9 4.5 9-4.5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </>
  )),
  // Volume: a weight plate with its hole and grip slot.
  plate: drawn(24, 20, (color) => (
    <>
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth={2.2} fill="none" />
      <Circle cx="12" cy="12" r="2.6" fill={color} />
      <Path d="M8.2 5.8a7 7 0 017.6 0" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // An exercise: a dumbbell, square plates.
  dumbbell: drawn(24, 20, (color) => (
    <>
      <Rect x="2.5" y="8" width="3" height="8" fill={color} />
      <Rect x="18.5" y="8" width="3" height="8" fill={color} />
      <Rect x="5.5" y="5.5" width="3" height="13" fill={color} />
      <Rect x="15.5" y="5.5" width="3" height="13" fill={color} />
      <Path d="M8.5 12h7" stroke={color} strokeWidth={2.6} fill="none" />
    </>
  )),
  // A long bar through a tall plate at each end, its ends out past them.
  barbell: drawn(24, 20, (color) => (
    <>
      <Path d="M0.8 12h22.4" stroke={color} strokeWidth={2} fill="none" />
      <Rect x="4.4" y="3" width="3.4" height="18" fill={color} />
      <Rect x="16.2" y="3" width="3.4" height="18" fill={color} />
    </>
  )),
  // A bell with its handle over it.
  kettlebell: drawn(24, 20, (color) => (
    <>
      <Path d="M8 10.2C6.6 7.2 7.6 3.2 12 3.2s5.4 4 4 7" stroke={color} strokeWidth={2.4} fill="none" />
      <Circle cx="12" cy="15" r="6.2" fill={color} />
    </>
  )),
  // A pulley, its cable and the handle on it.
  cable: drawn(24, 20, (color) => (
    <>
      <Circle cx="9" cy="5.6" r="3.1" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M12.1 5.6v7.6" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M12.1 13.2L6.6 20.4h11z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="round" />
    </>
  )),
  // A frame with its stack of weights and the pin's cable.
  machine: drawn(24, 20, (color) => (
    <>
      <Path d="M4 21.5V3h16v18.5M12 3v7" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M7.8 12.2h8.4M7.8 16h8.4M7.8 19.8h8.4" stroke={color} strokeWidth={2.6} fill="none" />
    </>
  )),
  // A loop pulled wide between two hands.
  band: drawn(24, 20, (color) => (
    <>
      <Path d="M3 7.5c5.5 3.6 12.5 3.6 18 0M3 16.5c5.5-3.6 12.5-3.6 18 0" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M3 5.5v13M21 5.5v13" stroke={color} strokeWidth={2.8} fill="none" />
    </>
  )),
  // A ball with its seams.
  ball: drawn(24, 20, (color) => (
    <>
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M5.6 5.8c3.6 3.4 3.6 9 0 12.4M18.4 5.8c-3.6 3.4-3.6 9 0 12.4" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // A foam roller from its end: a tube with a wide wall.
  roller: drawn(24, 20, (color) => (
    <>
      <Path d="M8 5h9.5a3 7 0 010 14H8" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M8 5a3.6 7 0 010 14a3.6 7 0 010-14z" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M8 10v4" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // Two wheels, a frame and its handlebar.
  bike: drawn(24, 20, (color) => (
    <>
      <Circle cx="5.5" cy="15.5" r="4" stroke={color} strokeWidth={2.2} fill="none" />
      <Circle cx="18.5" cy="15.5" r="4" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M5.5 15.5L9 8.5h6.6l-3.8 7zM18.5 15.5L14.8 5h3M7.2 7.2h3.6" stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" />
    </>
  )),
  // Someone with their arms up: nothing but yourself.
  bodyweight: drawn(24, 20, (color) => (
    <>
      <Circle cx="12" cy="5" r="2.6" fill={color} />
      <Path d="M4 6.5l5 5h6l5-5M12 11.5V16M12 15.5l-4 6M12 15.5l4 6" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="round" />
    </>
  )),
  // Someone running.
  cardio: drawn(24, 20, (color) => (
    <>
      <Circle cx="15.5" cy="4.3" r="2.4" fill={color} />
      <Path d="M6.5 10.2l3.8-2.7 3.9 1.5-2.6 5 4 2.6-1.1 5M11.4 14.2l-2 3.6H4.6M14.2 9l2.1 2.8h3.6" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="round" />
    </>
  )),
  // Muscles worked: a flexed arm.
  // A route from where you set off to a flag's ring at its end.
  distance: drawn(24, 20, (color) => (
    <>
      <Circle cx="5.5" cy="18.5" r="2.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Circle cx="18.5" cy="5.5" r="2.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M8 18.5h7.5a3.25 3.25 0 000-6.5h-7a3.25 3.25 0 010-6.5H16" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  muscle: drawn(24, 20, (color) => (
    <>
      <Path
        d="M4 20.5c.4-4.6 2.6-7.9 6.6-9.4L9 7.4l1.6-3.9 3.4.6-.6 2.5 1.4 2.9c3.4-.5 6.4 1.6 6.7 5 .3 3.4-2.4 6-6.6 6H4z"
        stroke={color}
        strokeWidth={2.2}
        fill="none"
        strokeLinejoin="round"
      />
      <Path d="M10.6 14.6c1.6-1.6 3.6-2 5.6-1.4" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // A medal on its ribbon: two straps meeting at a disc.
  medal: drawn(24, 20, (color) => (
    <>
      <Path d="M7.5 2.5l3.2 7M16.5 2.5l-3.2 7" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
      <Circle cx="12" cy="15.5" r="6" fill={color} />
    </>
  )),
  // A box with an arrow leaving it.
  share: drawn(24, 20, (color) => (
    <>
      <Path d="M12 3v12M7 8l5-5 5 5" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
      <Path d="M5 12v8.5h14V12" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // A raised fist's flame: a cheer.
  cheer: drawn(24, 20, (color) => (
    <>
      <Path d="M12 21c-4 0-6.5-2.6-6.5-6 0-3.6 3-5.5 3.5-9 2 1.3 3 3 3 5 1-.6 1.7-1.7 2-3 2.3 1.8 4.5 4.3 4.5 7 0 3.4-2.5 6-6.5 6z" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  'cheer.filled': drawn(24, 20, (color) => (
    <>
      <Path d="M12 21c-4 0-6.5-2.6-6.5-6 0-3.6 3-5.5 3.5-9 2 1.3 3 3 3 5 1-.6 1.7-1.7 2-3 2.3 1.8 4.5 4.3 4.5 7 0 3.4-2.5 6-6.5 6z" stroke={color} strokeWidth={2.2} fill={color} />
    </>
  )),
  comment: drawn(24, 20, (color) => (
    <>
      <Path d="M3.5 4.5h17v12h-9l-5 4v-4h-3z" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // A heart: what friends did (cheers, comments, requests).
  activity: drawn(24, 20, (color) => (
    <>
      <Path d="M12 20.5C6 16.2 3 12.9 3 9.1a4.7 4.7 0 019-2 4.7 4.7 0 019 2c0 3.8-3 7.1-9 11.4z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="round" />
    </>
  )),
  qr: drawn(24, 20, (color) => (
    <>
      <Rect x="3.5" y="3.5" width="6.5" height="6.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="14" y="3.5" width="6.5" height="6.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="3.5" y="14" width="6.5" height="6.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M14 14h3v3h-3zM17.5 17.5h3v3h-3z" fill={color} />
    </>
  )),
  'person.add': drawn(24, 20, (color) => (
    <>
      <Circle cx="9.5" cy="8" r="3.5" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M3 20c.6-3.8 3.1-6 6.5-6s5.9 2.2 6.5 6M19 8v6M16 11h6" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </>
  )),
  trophy: drawn(24, 20, (color) => (
    <>
      <Path d="M7 3.5h10v5a5 5 0 01-10 0zM7 5.5H3.5c0 3 1.5 4.5 3.8 4.8M17 5.5h3.5c0 3-1.5 4.5-3.8 4.8M12 13.5v4M8 20.5h8" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // A clipboard with two lines: a saved plan (a template).
  template: drawn(24, 20, (color) => (
    <>
      <Rect x="5" y="5" width="14" height="16" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="9" y="3" width="6" height="4" fill={color} />
      <Path d="M8.5 11.5h7M8.5 15.5h4.5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </>
  )),
  // A month page with one day filled: a routine's weeks.
  calendar: drawn(24, 20, (color) => (
    <>
      <Rect x="3.5" y="5.5" width="17" height="15" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M3.5 10h17M8 3v4M16 3v4" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Rect x="13" y="13.5" width="4" height="4" fill={color} />
    </>
  )),
  // You: head and shoulders.
  person: drawn(24, 20, (color) => (
    <>
      <Circle cx="12" cy="8" r="4" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M4 20.5c.7-4 3.7-6.5 8-6.5s7.3 2.5 8 6.5" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // A bathroom scale with its needle.
  scale: drawn(24, 20, (color) => (
    <>
      <Rect x="3.5" y="3.5" width="17" height="17" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M7.5 9.5a6.5 6.5 0 019 0M12 11l2-3.2" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </>
  )),
  // A ruler with its marks.
  ruler: drawn(24, 20, (color) => (
    <>
      <Rect x="2.5" y="7.5" width="19" height="9" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M7 8v3M12 8v4.5M17 8v3" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </>
  )),
  // A speedometer: distance per time.
  gauge: drawn(24, 20, (color) => (
    <>
      <Path d="M4.6 18.5a9 9 0 1114.8 0" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Path d="M12 14l4-4.5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Circle cx="12" cy="14" r="1.8" fill={color} />
    </>
  )),
  // A running shoe: time per distance.
  pace: drawn(24, 20, (color) => (
    <>
      <Path d="M3 17.5h18v-3.2l-6.5-2.6L11.5 6H9.8L8.5 9.5H3z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M12.2 10.8l1.8-1.2" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </>
  )),
  // A bolt: energy burned and eaten.
  energy: drawn(24, 20, (color) => (
    <>
      <Path d="M13.5 3L5.5 13.5h5.2L9.8 21l8.7-11h-5.6z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
    </>
  )),
  // A thermometer.
  thermometer: drawn(24, 20, (color) => (
    <>
      <Path d="M9.2 13.6V5.8a2.8 2.8 0 015.6 0v7.8a4.4 4.4 0 11-5.6 0z" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M12 9.5v6" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Circle cx="12" cy="17" r="1.6" fill={color} />
    </>
  )),
  // A drop: what you drink.
  drop: drawn(24, 20, (color) => (
    <>
      <Path d="M12 3.2c3.6 4.4 6 7.4 6 10.6a6 6 0 01-12 0c0-3.2 2.4-6.2 6-10.6z" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // A warm bowl: what you eat.
  food: drawn(24, 20, (color) => (
    <>
      <Path d="M3 11.5h18a9 9 0 01-18 0z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M8.5 8c0-2 1.6-2 1.6-4M13.9 8c0-2 1.6-2 1.6-4" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </>
  )),
  // A capsule in two halves.
  pill: drawn(24, 20, (color) => (
    <>
      <Path d="M5 13l8-8a4.24 4.24 0 016 6l-8 8a4.24 4.24 0 01-6-6z" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M9 9l6 6" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // A pot under its lid.
  pot: drawn(24, 20, (color) => (
    <>
      <Path d="M4.8 10.5h14.4V16a4 4 0 01-4 4H8.8a4 4 0 01-4-4zM2 12.5h2.8M19.2 12.5H22" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M5.5 7.2h13M12 3.4v3.4" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // A heart with its beat: the health store.
  heart: drawn(24, 20, (color) => (
    <>
      <Path d="M12 20C6.5 16 3.5 12.7 3.5 9a4.4 4.4 0 018.5-1.7A4.4 4.4 0 0120.5 9c0 3.7-3 7-8.5 11z" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M7.5 11.5h2.4l1.5-2.4 1.9 4.2 1.2-1.8h2" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </>
  )),
  // A shield: who sees what.
  shield: drawn(24, 20, (color) => (
    <>
      <Path d="M12 3l7.5 3v5.5c0 4.6-3 7.7-7.5 9.5-4.5-1.8-7.5-4.9-7.5-9.5V6z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M8.8 11.8l2.3 2.3 4.1-4.4" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </>
  )),
  // A spark: an AI agent.
  agent: drawn(24, 20, (color) => (
    <>
      <Path d="M10.5 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M18.5 15.5v5M16 18h5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </>
  )),
  // Your data: a stack of discs.
  data: drawn(24, 20, (color) => (
    <>
      <Path d="M4.5 6c0-1.6 3.4-2.8 7.5-2.8s7.5 1.2 7.5 2.8-3.4 2.8-7.5 2.8S4.5 7.6 4.5 6zM4.5 6v12c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8V6" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M4.5 12c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // An open book: references.
  book: drawn(24, 20, (color) => (
    <>
      <Path d="M12 6.5C10 4.9 7.2 4.4 3.5 4.5v14c3.7-.1 6.5.4 8.5 2 2-1.6 4.8-2.1 8.5-2v-14c-3.7-.1-6.5.4-8.5 2zM12 6.5v14" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
    </>
  )),
  // Out through the door.
  exit: drawn(24, 20, (color) => (
    <>
      <Path d="M10 4H4.5v16H10" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Path d="M10 12h9.5M15.5 7.5l4.5 4.5-4.5 4.5" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </>
  )),
  // A pencil.
  // A disc, half of it filled: one thing in two looks.
  theme: drawn(24, 20, (color) => (
    <>
      <Circle cx="12" cy="12" r="8.4" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M12 3.6a8.4 8.4 0 010 16.8z" fill={color} />
    </>
  )),
  // Down onto a line: an update to get.
  download: drawn(24, 20, (color) => (
    <>
      <Path d="M12 3.5v11.5M7 10.5l5 5 5-5" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
      <Path d="M4.5 20h15" stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="square" />
    </>
  )),
  // A water glass, a bottle, and the last thing taken back.
  glass: drawn(24, 20, (color) => (
    <>
      <Path d="M5.5 4h13l-1.6 16H7.1z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M6.4 11h11.2" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  bottle: drawn(24, 20, (color) => (
    <>
      <Path d="M9.5 3h5v4.5l2.5 3V21H7V10.5l2.5-3z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M7 14h10" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  undo: drawn(24, 20, (color) => (
    <>
      <Path d="M4.5 9H14a5.5 5.5 0 010 11H8" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M9 4L4 9l5 5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
    </>
  )),
  edit: drawn(24, 20, (color) => (
    <>
      <Path d="M4.5 19.5l1-4.5L16 4.5 19.5 8 9 18.5z" stroke={color} strokeWidth={2.2} fill="none" strokeLinejoin="miter" />
      <Path d="M13.5 7l3.5 3.5" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  'tab.network': (p) => twoLifters(p),
  // A crescent.
  sleep: drawn(24, 20, (color) => <Path d="M14.5 3.6A8.8 8.8 0 1020.6 15.4 7.2 7.2 0 0114.5 3.6z" stroke={color} strokeWidth={2.4} strokeLinejoin="round" fill={color} />),
  // Crescent and a leaf stem: sleep, food, the rest of the day.
  'tab.lifestyle': drawn(24, 20, (color) => (
    <>
      <Path d="M15.5 4.2A8 8 0 1019.8 15 6.5 6.5 0 0115.5 4.2z" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M9 15.5c2.5-.2 4-1.7 4.2-4.2-2.5.2-4 1.7-4.2 4.2zM9 15.5l-1.5 1.5" stroke={color} strokeWidth={2} fill="none" strokeLinecap="square" />
    </>
  )),
  // Four blocks, one filled: today at a glance.
  'tab.dashboard': drawn(24, 20, (color) => (
    <>
      <Rect x="4" y="4" width="7" height="9" fill={color} />
      <Rect x="13" y="4" width="7" height="5" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="4" y="15" width="7" height="5" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="13" y="11" width="7" height="9" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
  // Rising bars on a baseline.
  'tab.progress': drawn(24, 20, (color) => (
    <>
      <Path d="M3.5 20.5h17" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="square" />
      <Rect x="5" y="14" width="3" height="4" fill={color} />
      <Rect x="10.5" y="10" width="3" height="8" fill={color} />
      <Rect x="16" y="5" width="3" height="13" fill={color} />
    </>
  )),
  // Two books upright, one leaning: templates, routines, exercises.
  'tab.library': drawn(24, 20, (color) => (
    <>
      <Rect x="4" y="4" width="4" height="16" stroke={color} strokeWidth={2.2} fill="none" />
      <Rect x="10" y="4" width="4" height="16" stroke={color} strokeWidth={2.2} fill="none" />
      <Path d="M15.5 5.2l3.6-.9 2.9 14.9-3.6.9z" stroke={color} strokeWidth={2.2} fill="none" />
    </>
  )),
};
