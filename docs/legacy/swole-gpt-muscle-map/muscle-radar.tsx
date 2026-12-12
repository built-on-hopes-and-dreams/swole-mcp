import {
  StyleSheet,
  View,
} from "react-native";
import { Text } from "@/skins/text";
import { Canvas, Path, Skia } from "@shopify/react-native-skia";
import type { RadarAxis } from "@swole-gpt/domain/muscles";
import type { Skin } from "@/skins/schema";
import { useSkin } from "@/skins/use-skin";
import { useSkinStyles } from "@/skins/use-skin-styles";
import { colord } from "colord";

const SIZE = 220;
const CENTER = SIZE / 2;
const RADIUS = 78;

function polar(index: number, count: number, radius: number) {
  const angle = -Math.PI / 2 + (index / count) * Math.PI * 2;
  return {
    x: CENTER + Math.cos(angle) * radius,
    y: CENTER + Math.sin(angle) * radius,
    angle,
  };
}

function ringPath(count: number, radius: number) {
  const path = Skia.Path.Make();
  for (let index = 0; index < count; index += 1) {
    const point = polar(index, count, radius);
    if (index === 0) {
      path.moveTo(point.x, point.y);
    } else {
      path.lineTo(point.x, point.y);
    }
  }
  path.close();
  return path;
}

function valuePath(axes: readonly RadarAxis[]) {
  const path = Skia.Path.Make();
  axes.forEach((axis, index) => {
    const point = polar(index, axes.length, RADIUS * axis.value);
    if (index === 0) {
      path.moveTo(point.x, point.y);
    } else {
      path.lineTo(point.x, point.y);
    }
  });
  path.close();
  return path;
}

export function MuscleRadar({ axes }: { axes: readonly RadarAxis[] }) {
  const { skin } = useSkin();
  const styles = useSkinStyles(createStyles);
  const count = axes.length;
  const grid = [1 / 3, 2 / 3, 1].map((scale) => ringPath(count, RADIUS * scale));
  const spokes = axes.map((_, index) => polar(index, count, RADIUS));
  const fill = valuePath(axes);
  const gridStroke = colord(skin.colors.text).alpha(0.16).toRgbString();
  const fillColor = colord(skin.colors.danger).alpha(0.28).toRgbString();
  const strokeColor = skin.colors.danger;

  return (
    <View style={styles.root}>
      <Canvas style={styles.canvas}>
        {grid.map((path, index) => (
          <Path
            key={`ring-${index}`}
            path={path}
            style="stroke"
            strokeWidth={1}
            color={gridStroke}
          />
        ))}
        {spokes.map((point, index) => {
          const spoke = Skia.Path.Make();
          spoke.moveTo(CENTER, CENTER);
          spoke.lineTo(point.x, point.y);
          return (
            <Path
              key={`spoke-${index}`}
              path={spoke}
              style="stroke"
              strokeWidth={1}
              color={gridStroke}
            />
          );
        })}
        <Path path={fill} color={fillColor} />
        <Path
          path={fill}
          style="stroke"
          strokeWidth={2}
          color={strokeColor}
        />
      </Canvas>
      {axes.map((axis, index) => {
        const point = polar(index, count, RADIUS + 28);
        return (
          <Text
            key={axis.id}
            style={[
              styles.label,
              {
                left: point.x - 36,
                top: point.y - 8,
              },
            ]}
          >
            {axis.label}
          </Text>
        );
      })}
    </View>
  );
}

const createStyles = (skin: Skin) =>
  StyleSheet.create({
    root: {
      width: SIZE,
      height: SIZE,
      alignSelf: "center",
    },
    canvas: {
      width: SIZE,
      height: SIZE,
    },
    label: {
      position: "absolute",
      width: 72,
      textAlign: "center",
      color: skin.colors.textMuted,
      fontSize: skin.type.caption,
      fontWeight: skin.type.weight.semibold,
    },
  });
