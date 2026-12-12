import { StyleSheet, View } from "react-native";
import {
  MUSCLE_SLUGS,
  type MuscleRedness,
  type MuscleRoles,
} from "@swole-gpt/domain/muscles";
import type { Skin } from "@/skins/schema";
import { useSkin } from "@/skins/use-skin";
import { useSkinStyles } from "@/skins/use-skin-styles";
import { fillsFromRedness, fillsFromRoles, muscleMapIdleColor } from "./color";
import { MuscleSvg } from "./muscle-svg";
import { BACK_OVERLAY, FRONT_OVERLAY } from "./svg-data";

const SIZES = {
  compact: { width: 72, height: 88, singleWidth: 72 },
  header: { width: 120, height: 240, singleWidth: 168 },
  week: { width: 140, height: 280, singleWidth: 196 },
} as const;

export type MuscleMapPairSize = keyof typeof SIZES;

const EMPTY_REDNESS = Object.fromEntries(
  MUSCLE_SLUGS.map((slug) => [slug, 0]),
) as MuscleRedness;

type MuscleMapPairProps = {
  size?: MuscleMapPairSize;
  /** One front-facing body for 3D fallbacks and rotatable views. */
  single?: boolean;
  redness?: MuscleRedness;
  roles?: MuscleRoles;
};

export function MuscleMapPair({
  redness,
  roles,
  size = "compact",
  single = false,
}: MuscleMapPairProps) {
  const { skin } = useSkin();
  const styles = useSkinStyles(createStyles);
  const box = SIZES[size];
  const idle = muscleMapIdleColor(
    skin.colors.surfaceCard,
    skin.colors.textMuted,
  );
  const fills =
    roles != null
      ? fillsFromRoles(
          roles,
          idle,
          skin.colors.danger,
          skin.colors.setType.cooldown,
        )
      : fillsFromRedness(redness ?? EMPTY_REDNESS, idle, skin.colors.danger);

  if (single) {
    return (
      <View style={styles.single} pointerEvents="none">
        <MuscleSvg
          overlay={FRONT_OVERLAY}
          fills={fills}
          width={box.singleWidth}
          height={box.height}
        />
      </View>
    );
  }

  return (
    <View style={styles.row} pointerEvents="none">
      <MuscleSvg
        overlay={FRONT_OVERLAY}
        fills={fills}
        width={box.width}
        height={box.height}
      />
      <MuscleSvg
        overlay={BACK_OVERLAY}
        fills={fills}
        width={box.width}
        height={box.height}
      />
    </View>
  );
}

const createStyles = (skin: Skin) =>
  StyleSheet.create({
    row: {
      flexDirection: "row",
      alignItems: "flex-end",
      justifyContent: "center",
      gap: skin.space[2],
    },
    single: {
      alignItems: "center",
      justifyContent: "center",
    },
  });
