import Svg, { Path } from "react-native-svg";
import type { MuscleFill } from "./color";
import type { MuscleSvgOverlay } from "./svg-data";

type MuscleSvgProps = {
  overlay: MuscleSvgOverlay;
  fills: MuscleFill;
  width: number;
  height: number;
};

export function MuscleSvg({ overlay, fills, width, height }: MuscleSvgProps) {
  return (
    <Svg
      width={width}
      height={height}
      viewBox={overlay.viewBox}
      pointerEvents="none"
    >
      {overlay.paths.map((path) => (
        <Path
          key={path.slug}
          d={path.d}
          fill={fills[path.slug]}
          stroke="none"
        />
      ))}
    </Svg>
  );
}
