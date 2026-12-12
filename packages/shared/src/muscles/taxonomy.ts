import { z } from "zod";
import taxonomyJson from "./taxonomy.json" with { type: "json" };

const muscleNodeSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("muscle"),
  label: z.string().min(1),
  include: z.boolean(),
  meshes: z.array(z.string().min(1)),
  legacyGymSlug: z.string().min(1),
});

type TaxonomyNode =
  | z.infer<typeof muscleNodeSchema>
  | {
      id: string;
      kind: "group";
      label: string;
      include: boolean;
      children: TaxonomyNode[];
    };

const groupNodeSchema: z.ZodType<TaxonomyNode> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    kind: z.literal("group"),
    label: z.string().min(1),
    include: z.boolean(),
    children: z.array(z.union([muscleNodeSchema, groupNodeSchema])),
  }),
);

const taxonomyDocumentSchema = z.object({
  groups: z.array(groupNodeSchema),
});

export type MuscleLeaf = {
  id: string;
  label: string;
  groupId: string;
  topLevelGroupId: string;
  meshes: readonly string[];
  legacyGymSlug: string;
};

export type MuscleGroup = {
  id: string;
  label: string;
  parentId: string | null;
  topLevelGroupId: string;
  childGroupIds: readonly string[];
  leafIds: readonly string[];
};

const document = taxonomyDocumentSchema.parse(taxonomyJson);

const leaves: MuscleLeaf[] = [];
const groups: MuscleGroup[] = [];
const leafById = new Map<string, MuscleLeaf>();
const groupById = new Map<string, MuscleGroup>();
const meshToLeaf = new Map<string, string>();

function walk(
  nodes: readonly TaxonomyNode[],
  parentId: string | null,
  topLevelGroupId: string,
): { groupIds: string[]; leafIds: string[] } {
  const groupIds: string[] = [];
  const leafIds: string[] = [];
  for (const node of nodes) {
    if (!node.include) {
      continue;
    }
    if (node.kind === "muscle") {
      const leaf: MuscleLeaf = {
        id: node.id,
        label: node.label,
        groupId: parentId ?? node.id,
        topLevelGroupId,
        meshes: node.meshes,
        legacyGymSlug: node.legacyGymSlug,
      };
      leaves.push(leaf);
      leafById.set(leaf.id, leaf);
      leafIds.push(leaf.id);
      for (const mesh of node.meshes) {
        if (meshToLeaf.has(mesh)) {
          throw new Error(`duplicate taxonomy mesh ${mesh}`);
        }
        meshToLeaf.set(mesh, leaf.id);
      }
      continue;
    }
    const childTop = parentId == null ? node.id : topLevelGroupId;
    const nested = walk(node.children, node.id, childTop);
    const group: MuscleGroup = {
      id: node.id,
      label: node.label,
      parentId,
      topLevelGroupId: childTop,
      childGroupIds: nested.groupIds,
      leafIds: nested.leafIds,
    };
    groups.push(group);
    groupById.set(group.id, group);
    groupIds.push(node.id);
    leafIds.push(...nested.leafIds);
  }
  return { groupIds, leafIds };
}

walk(document.groups, null, "");

if (leaves.length === 0) {
  throw new Error("taxonomy has no included muscles");
}

/** One row of the muscle picker: a group that expands, or a muscle. */
export type MuscleTreeNode = {
  id: string;
  label: string;
  kind: "group" | "muscle";
  /** Every muscle under this one (itself, for a muscle). */
  leafIds: readonly string[];
  children: readonly MuscleTreeNode[];
};

function treeOf(nodes: readonly TaxonomyNode[]): MuscleTreeNode[] {
  return nodes.flatMap((node): MuscleTreeNode[] => {
    if (!node.include) {
      return [];
    }
    if (node.kind === "muscle") {
      return [{ id: node.id, label: node.label, kind: "muscle", leafIds: [node.id], children: [] }];
    }
    const children = treeOf(node.children);
    return [
      {
        id: node.id,
        label: node.label,
        kind: "group",
        leafIds: children.flatMap((child) => child.leafIds),
        children,
      },
    ];
  });
}

/**
 * The muscles as a tree for picking: Chest, and under it the muscles of the
 * chest; Calves, and under it the calf groups and their muscles.
 */
export const MUSCLE_TREE: readonly MuscleTreeNode[] = treeOf(document.groups);

/** A muscle or group in the picker tree, by its id. */
export function findMuscleNode(id: string): MuscleTreeNode | undefined {
  const find = (nodes: readonly MuscleTreeNode[]): MuscleTreeNode | undefined => {
    for (const node of nodes) {
      if (node.id === id) {
        return node;
      }
      const inner = find(node.children);
      if (inner != null) {
        return inner;
      }
    }
    return undefined;
  };
  return find(MUSCLE_TREE);
}

export const MUSCLE_SLUGS = leaves.map((leaf) => leaf.id) as [
  string,
  ...string[],
];
export type MuscleSlug = (typeof MUSCLE_SLUGS)[number];

export const MUSCLE_GROUP_IDS = groups.map((group) => group.id) as [
  string,
  ...string[],
];
export type MuscleGroupId = (typeof MUSCLE_GROUP_IDS)[number];

export const MUSCLE_TOP_LEVEL_GROUP_IDS = groups
  .filter((group) => group.parentId == null)
  .map((group) => group.id) as [string, ...string[]];

const LEGACY_GYM_SLUG_SET = new Set(leaves.map((leaf) => leaf.legacyGymSlug));
export const LEGACY_GYM_SLUGS = [...LEGACY_GYM_SLUG_SET] as [
  string,
  ...string[],
];
export type LegacyGymSlug = (typeof LEGACY_GYM_SLUGS)[number];

const SHARE_SLUGS = [
  ...new Set([...MUSCLE_SLUGS, ...MUSCLE_GROUP_IDS, ...LEGACY_GYM_SLUGS]),
] as [string, ...string[]];
export type MuscleShareSlug = (typeof SHARE_SLUGS)[number];

const leafIdSet = new Set<string>(MUSCLE_SLUGS);
const groupIdSet = new Set<string>(MUSCLE_GROUP_IDS);
const shareSlugSet = new Set<string>(SHARE_SLUGS);

export const MUSCLE_SLUG_LABELS: Record<MuscleSlug, string> = Object.fromEntries(
  leaves.map((leaf) => [leaf.id, leaf.label]),
) as Record<MuscleSlug, string>;

const GROUP_LABELS: Record<string, string> = Object.fromEntries(
  groups.map((group) => [group.id, group.label]),
);

const LEGACY_GYM_LABELS: Record<string, string> = {
  chest: "Chest",
  biceps: "Biceps",
  triceps: "Triceps",
  deltoids: "Shoulders",
  trapezius: "Traps",
  forearm: "Forearms",
  abs: "Abs",
  obliques: "Obliques",
  "upper-back": "Upper back",
  "lower-back": "Lower back",
  quadriceps: "Quads",
  hamstring: "Hamstrings",
  gluteal: "Glutes",
  adductors: "Adductors",
  abductors: "Abductors",
  calves: "Calves",
  tibialis: "Tibialis",
};

const leavesByLegacy = new Map<string, MuscleSlug[]>();
for (const leaf of leaves) {
  const current = leavesByLegacy.get(leaf.legacyGymSlug) ?? [];
  current.push(leaf.id);
  leavesByLegacy.set(leaf.legacyGymSlug, current);
}

export function isMuscleSlug(value: string): value is MuscleSlug {
  return leafIdSet.has(value);
}

export function isMuscleGroupId(value: string): value is MuscleGroupId {
  return groupIdSet.has(value);
}

export function isLegacyGymSlug(value: string): value is LegacyGymSlug {
  return LEGACY_GYM_SLUG_SET.has(value);
}

export function isMuscleShareSlug(value: string): value is MuscleShareSlug {
  return shareSlugSet.has(value);
}

export function muscleSlugLabel(slug: string): string {
  if (isMuscleSlug(slug)) {
    return MUSCLE_SLUG_LABELS[slug];
  }
  if (isMuscleGroupId(slug)) {
    return GROUP_LABELS[slug] ?? slug;
  }
  return LEGACY_GYM_LABELS[slug] ?? slug;
}

export function muscleLeaf(slug: MuscleSlug): MuscleLeaf {
  const leaf = leafById.get(slug);
  if (leaf == null) {
    throw new Error(`unknown muscle ${slug}`);
  }
  return leaf;
}

export function muscleGroup(id: MuscleGroupId): MuscleGroup {
  const group = groupById.get(id);
  if (group == null) {
    throw new Error(`unknown muscle group ${id}`);
  }
  return group;
}

export function leavesOfGroup(id: MuscleGroupId): MuscleSlug[] {
  return [...muscleGroup(id).leafIds];
}

export function leavesOfLegacyGymSlug(slug: string): MuscleSlug[] {
  return [...(leavesByLegacy.get(slug) ?? [])];
}

export function leavesOfShareSlug(slug: string): MuscleSlug[] {
  if (isMuscleSlug(slug)) {
    return [slug];
  }
  // Frozen gym-region copies use the 17 legacy slugs. `upper-back` is also a
  // narrower group (no lats); legacy mapping wins so stored rows keep lats.
  if (isLegacyGymSlug(slug)) {
    return leavesOfLegacyGymSlug(slug);
  }
  if (isMuscleGroupId(slug)) {
    return leavesOfGroup(slug);
  }
  return [];
}

export function topLevelGroupIdOf(slug: MuscleSlug): MuscleGroupId {
  const id = muscleLeaf(slug).topLevelGroupId;
  if (!isMuscleGroupId(id)) {
    throw new Error(`${slug} has no top-level group`);
  }
  return id;
}

export function leafIdForMesh(meshName: string): MuscleSlug | undefined {
  const id = meshToLeaf.get(meshName);
  return id != null && isMuscleSlug(id) ? id : undefined;
}

export const ABS_OBLIQUE_BLEND_SLUGS: ReadonlySet<MuscleSlug> = new Set([
  ...leavesOfGroup("abs"),
  ...leavesOfGroup("obliques"),
]);

export const muscleLeafSlugSchema = z
  .string()
  .refine((value): value is MuscleSlug => isMuscleSlug(value), {
    message: "unknown muscle",
  });

export const muscleShareSlugSchema = z
  .string()
  .refine((value): value is MuscleShareSlug => isMuscleShareSlug(value), {
    message: "unknown muscle",
  });

export const muscleGroupIdSchema = z
  .string()
  .refine((value): value is MuscleGroupId => isMuscleGroupId(value), {
    message: "unknown muscle group",
  });
