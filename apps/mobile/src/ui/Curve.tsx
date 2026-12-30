import { Path, type PathProps } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { curvePieces, type Point } from './monotone';

/**
 * The line of every graph that has one, a smooth curve through its points (ADR 0096). `loose`: a piece that is not
 * settled (it spans weeks without a reading, or ends at a workout still going), told by the point it ends at; it is
 * drawn as `looseLook` says. `floor` fills down to there under the rest. One point draws nothing.
 */
export function Curve({ points, look, loose = () => false, looseLook, floor }: { points: readonly Point[]; look?: PathProps; loose?: (end: number) => boolean; looseLook?: PathProps; floor?: { y: number; fill: string } }) {
  const t = useTheme();
  const parts: { from: number; to: number; loose: boolean; d: string }[] = [];
  curvePieces(points).forEach((piece, i) => {
    const before = parts.at(-1);
    if (before && before.loose === loose(i + 1)) {
      before.to = i + 1;
      before.d += piece;
    } else parts.push({ from: i, to: i + 1, loose: loose(i + 1), d: `M${points[i]!.join(',')}${piece}` });
  });
  return (
    <>
      {floor ? parts.filter((p) => !p.loose).map((p) => <Path key={`f${p.from}`} d={`${p.d}L${points[p.to]![0]},${floor.y}L${points[p.from]![0]},${floor.y}Z`} fill={floor.fill} />) : null}
      {parts.map((p) => (
        <Path key={p.from} d={p.d} fill="none" stroke={t.colors.accent} strokeWidth={t.size.line} strokeLinejoin="round" strokeLinecap="round" {...(p.loose ? looseLook : look)} />
      ))}
    </>
  );
}
