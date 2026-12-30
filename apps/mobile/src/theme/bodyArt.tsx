import { Image, View, type ImageSourcePropType } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { MeasurementKindId, PHOTO_POSES } from '@swole/shared';
import { POSE_BOX, POSE_LINES } from './poses.gen';

export type SiteId = MeasurementKindId;
export type PoseId = (typeof PHOTO_POSES)[number];

export interface SiteArtProps {
  size: number;
  /** The body. */
  color: string;
  /** The tape around it. */
  mark: string;
  /** An icon's line, for what is measured with no tape. */
  ink: string;
  /** For sided sites: which side is shown (the person's own left or right). */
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

/** A site's picture in layers (scripts/body/site-pictures.py, ADR 0091): two shapes the theme colours, and the light on both. */
interface Layers {
  body: ImageSourcePropType;
  tape: ImageSourcePropType;
  light: ImageSourcePropType;
}
const PICTURES: Record<Exclude<SiteId, 'weight' | 'height'>, Layers> = {
  neck: { body: require('../../assets/sites/neck-body.webp'), tape: require('../../assets/sites/neck-tape.webp'), light: require('../../assets/sites/neck-light.webp') },
  shoulders: { body: require('../../assets/sites/shoulders-body.webp'), tape: require('../../assets/sites/shoulders-tape.webp'), light: require('../../assets/sites/shoulders-light.webp') },
  chest: { body: require('../../assets/sites/chest-body.webp'), tape: require('../../assets/sites/chest-tape.webp'), light: require('../../assets/sites/chest-light.webp') },
  upper_arm: { body: require('../../assets/sites/upper_arm-body.webp'), tape: require('../../assets/sites/upper_arm-tape.webp'), light: require('../../assets/sites/upper_arm-light.webp') },
  forearm: { body: require('../../assets/sites/forearm-body.webp'), tape: require('../../assets/sites/forearm-tape.webp'), light: require('../../assets/sites/forearm-light.webp') },
  waist_navel: { body: require('../../assets/sites/waist_navel-body.webp'), tape: require('../../assets/sites/waist_navel-tape.webp'), light: require('../../assets/sites/waist_navel-light.webp') },
  waist_narrowest: { body: require('../../assets/sites/waist_narrowest-body.webp'), tape: require('../../assets/sites/waist_narrowest-tape.webp'), light: require('../../assets/sites/waist_narrowest-light.webp') },
  hips: { body: require('../../assets/sites/hips-body.webp'), tape: require('../../assets/sites/hips-tape.webp'), light: require('../../assets/sites/hips-light.webp') },
  thigh: { body: require('../../assets/sites/thigh-body.webp'), tape: require('../../assets/sites/thigh-tape.webp'), light: require('../../assets/sites/thigh-light.webp') },
  calf: { body: require('../../assets/sites/calf-body.webp'), tape: require('../../assets/sites/calf-tape.webp'), light: require('../../assets/sites/calf-light.webp') },
};

const layer = { position: 'absolute', width: '100%', height: '100%' } as const;

/** The part of the 3D body that is measured, with the tape around it. Drawn for the left side; the right is its mirror. */
function onBody({ body, tape, light }: Layers) {
  return function SiteArt({ size, color, mark, side }: SiteArtProps) {
    return (
      <View style={{ width: size, height: size, transform: side === 'right' ? [{ scaleX: -1 }] : undefined }}>
        <Image source={body} tintColor={color} fadeDuration={0} style={layer} />
        <Image source={tape} tintColor={mark} fadeDuration={0} style={layer} />
        <Image source={light} fadeDuration={0} style={layer} />
      </View>
    );
  };
}

/** An icon's share of the picture's square, so it weighs as much as the pictures under it. */
const ICON = 0.56;

/** What is measured with no tape: an icon in the middle of the same square. */
function icon(d: string) {
  return function IconArt({ size, ink }: SiteArtProps) {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={size * ICON} height={size * ICON} viewBox="0 0 24 24">
          <Path d={d} fill={ink} />
        </Svg>
      </View>
    );
  };
}
/** Material Symbols (Google, Apache License 2.0): monitor_weight and height. */
const MONITOR_WEIGHT =
  'M12 12q1.25 0 2.125-.875T15 9t-.875-2.125T12 6t-2.125.875T9 9t.875 2.125T12 12m-1.85-2.65Q10 9.2 10 9t.15-.35t.35-.15t.35.15T11 9t-.15.35t-.35.15t-.35-.15m1.5 0Q11.5 9.2 11.5 9t.15-.35t.35-.15t.35.15t.15.35t-.15.35t-.35.15t-.35-.15m1.5 0Q13 9.2 13 9t.15-.35t.35-.15t.35.15T14 9t-.15.35t-.35.15t-.35-.15M5 21q-.825 0-1.412-.587T3 19V5q0-.825.588-1.412T5 3h14q.825 0 1.413.588T21 5v14q0 .825-.587 1.413T19 21zm0-2h14V5H5zM5 5v14z';
const HEIGHT = 'm12 21l-4-4l1.4-1.4l1.6 1.575V6.825L9.4 8.4L8 7l4-4l4 4l-1.4 1.425l-1.6-1.6v10.35l1.6-1.575L16 17z';

/** A pose outline's line and its dashes, in the outline's own units. */
const POSE_LINE = { width: 2.4, dash: '8 6' } as const;

/** The outline the user stands inside, traced round the same 3D body. */
function pose(id: PoseId) {
  return function PoseArt({ width, height, color }: PoseArtProps) {
    return (
      <Svg width={width} height={height} viewBox={`0 0 ${POSE_BOX.width} ${POSE_BOX.height}`} preserveAspectRatio="xMidYMid meet">
        <Path d={POSE_LINES[id]} stroke={color} strokeWidth={POSE_LINE.width} strokeDasharray={POSE_LINE.dash} strokeLinecap="round" fill="none" />
      </Svg>
    );
  };
}

/** Every bundled theme's: the same pictures in its own colours. */
export const bodyArt: BodyArt = {
  site: {
    weight: icon(MONITOR_WEIGHT),
    height: icon(HEIGHT),
    neck: onBody(PICTURES.neck),
    shoulders: onBody(PICTURES.shoulders),
    chest: onBody(PICTURES.chest),
    upper_arm: onBody(PICTURES.upper_arm),
    forearm: onBody(PICTURES.forearm),
    waist_navel: onBody(PICTURES.waist_navel),
    waist_narrowest: onBody(PICTURES.waist_narrowest),
    hips: onBody(PICTURES.hips),
    thigh: onBody(PICTURES.thigh),
    calf: onBody(PICTURES.calf),
  },
  pose: { front: pose('front'), side: pose('side'), back: pose('back') },
};
