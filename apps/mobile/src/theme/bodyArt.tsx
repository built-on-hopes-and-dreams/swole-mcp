import Svg, { Circle, Line, Path } from 'react-native-svg';
import type { MeasurementKindId, PHOTO_POSES } from '@swole/shared';

export type SiteId = MeasurementKindId;
export type PoseId = (typeof PHOTO_POSES)[number];

export interface SiteArtProps {
  size: number;
  /** The figure's line. */
  color: string;
  /** The tape's band at the site, the height's rule, the scale under the feet. */
  mark: string;
  /** For sided sites: which side the band is drawn on (the person's own left or right). */
  side?: 'left' | 'right';
}
export interface PoseArtProps {
  width: number;
  height: number;
  color: string;
}

/**
 * A theme's body art (ADR 0002: themes carry their art, not only colours): a picture of where each
 * body measurement is taken (B-2) and the outline a progress photo lines up with for each pose
 * (B-4). Components ask for a site or a pose; a theme draws it in its own style.
 */
export interface BodyArt {
  site: Record<SiteId, (p: SiteArtProps) => React.ReactElement>;
  pose: Record<PoseId, (p: PoseArtProps) => React.ReactElement>;
}

// ── Volt: the same heavy 2.2 strokes as its glyphs, square ends ─────────────────

/** A front-view figure in a 60 × 120 box (head, shoulders, arms, torso, legs). Left and right are the person's. */
const FIGURE =
  'M30 4a8 8 0 110 16 8 8 0 010-16zM22 24h16l8 4 4 26-4 1-4-21v26l2 8v38h-8l-2-36h-0l-2 36h-8V66l2-8V34l-4 21-4-1 4-26z';

/** Where each site's band is drawn on FIGURE: y, and x from–to (for sided sites, the figure's right side; mirrored for the left). */
const BANDS: Record<Exclude<SiteId, 'weight' | 'height'>, { y: number; x1: number; x2: number; sided?: boolean }> = {
  neck: { y: 22, x1: 26, x2: 34 },
  shoulders: { y: 27, x1: 15, x2: 45 },
  chest: { y: 34, x1: 20, x2: 40 },
  upper_arm: { y: 38, x1: 40, x2: 49, sided: true },
  forearm: { y: 48, x1: 44, x2: 52 },
  waist_navel: { y: 52, x1: 22, x2: 38 },
  waist_narrowest: { y: 46, x1: 23, x2: 37 },
  hips: { y: 62, x1: 20, x2: 40 },
  thigh: { y: 74, x1: 30, x2: 40, sided: true },
  calf: { y: 96, x1: 31, x2: 39, sided: true },
};

/**
 * Volt's art strokes, in the art's own drawing units (its viewBox, scaled with the picture): the site
 * picture's figure, its measuring mark and the dot that ends it, and a pose's dashed outline.
 */
const ART = { figure: 2.2, mark: 3.2, markEnd: 2.2, pose: 1.6, poseDash: '5 4' } as const;

function voltSite(id: keyof typeof BANDS) {
  return function SiteArt({ size, color, mark, side }: SiteArtProps) {
    const b = BANDS[id];
    // The person's left is the viewer's right (front view): mirror the band about x = 30.
    const mirror = b.sided && side === 'right';
    const [x1, x2] = mirror ? [60 - b.x2, 60 - b.x1] : [b.x1, b.x2];
    return (
      <Svg width={size / 2} height={size} viewBox="0 0 60 120">
        <Path d={FIGURE} stroke={color} strokeWidth={ART.figure} fill="none" strokeLinejoin="miter" />
        <Line x1={x1 - 2} y1={b.y} x2={x2 + 2} y2={b.y} stroke={mark} strokeWidth={ART.mark} strokeLinecap="square" />
        <Circle cx={x2 + 2} cy={b.y} r={ART.markEnd} fill={mark} />
      </Svg>
    );
  };
}

/** A measurement of the whole body: the same figure with its rule beside it, or on a scale. */
function voltWhole(mark: string) {
  return function WholeArt({ size, color, mark: accent }: SiteArtProps) {
    return (
      <Svg width={size / 2} height={size} viewBox="0 0 60 120">
        <Path d={FIGURE} stroke={color} strokeWidth={ART.figure} fill="none" strokeLinejoin="miter" />
        <Path d={mark} stroke={accent} strokeWidth={ART.mark} fill="none" strokeLinecap="square" />
      </Svg>
    );
  };
}

/** Pose outlines in a 100 × 200 box: a dashed figure the user stands inside (front, side, back). */
const POSES: Record<PoseId, string> = {
  front:
    'M50 8a14 14 0 110 28 14 14 0 010-28zM34 42h32l14 7 6 46-7 2-9-38v44l4 14v62H59l-5-58h-8l-5 58H26v-62l4-14V59l-9 38-7-2 6-46z',
  side: 'M52 8a13 13 0 110 26 13 13 0 010-26zM44 40h14l6 10 2 40-4 10 2 8v70h-12l-2-56h-4l-2 56H34v-70l4-18-2-36z',
  back: 'M50 8a14 14 0 110 28 14 14 0 010-28zM34 42h32l14 7 6 46-7 2-9-38v44l4 14v62H59l-5-58h-8l-5 58H26v-62l4-14V59l-9 38-7-2 6-46zM50 44v52',
};

function voltPose(id: PoseId) {
  return function PoseArt({ width, height, color }: PoseArtProps) {
    return (
      <Svg width={width} height={height} viewBox="0 0 100 200" preserveAspectRatio="xMidYMid meet">
        <Path d={POSES[id]} stroke={color} strokeWidth={ART.pose} strokeDasharray={ART.poseDash} fill="none" />
      </Svg>
    );
  };
}

export const voltBodyArt: BodyArt = {
  site: { weight: voltWhole('M14 116h32'), height: voltWhole('M55 5v109M50 4h8M50 115h8'), neck: voltSite('neck'), shoulders: voltSite('shoulders'), chest: voltSite('chest'), upper_arm: voltSite('upper_arm'), forearm: voltSite('forearm'), waist_navel: voltSite('waist_navel'), waist_narrowest: voltSite('waist_narrowest'), hips: voltSite('hips'), thigh: voltSite('thigh'), calf: voltSite('calf') },
  pose: { front: voltPose('front'), side: voltPose('side'), back: voltPose('back') },
};
