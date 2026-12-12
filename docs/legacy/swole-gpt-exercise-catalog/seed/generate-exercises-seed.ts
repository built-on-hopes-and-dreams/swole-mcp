import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import source from "./catalog/free-exercise-db.json" with { type: "json" };
import {
  catalogIdFor,
  freeExerciseSchema,
  mapCatalog,
} from "./map-catalog";

const SHARE_SUM_TOLERANCE = 0.001;
const GRANDPARENT_COUNT = 7;

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");
const researchDir = path.join(repoRoot, "scripts/seed-research");
const allocationsPath = path.join(researchDir, "researched-allocations.json");
const seedPath = path.join(here, "catalog/exercises-seed.json");

const researchedMuscleSchema = z.object({
  slug: z.string().min(1),
  share: z.number().gt(0).lte(1),
});

const researchedExerciseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  muscles: z.array(researchedMuscleSchema).min(1),
  sources: z.array(z.string().min(1)).min(1),
});
type ResearchedExercise = z.infer<typeof researchedExerciseSchema>;

const grandparentSchema = z.object({
  range: z.tuple([
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
  ]),
  exerciseCount: z.number().int().positive(),
  exercises: z.array(researchedExerciseSchema).min(1),
});

function readJson(filePath: string): unknown {
  return JSON.parse(readFileSync(filePath, "utf8"));
}

function writeJson(filePath: string, value: unknown): void {
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function loadLeafIds(): Set<string> {
  const parsed = z
    .object({
      leaves: z.array(z.object({ id: z.string().min(1) })),
    })
    .parse(readJson(path.join(researchDir, "taxonomy-leaves.json")));
  return new Set(parsed.leaves.map((leaf) => leaf.id));
}

function loadManifest(): { id: string; name: string }[] {
  return z
    .array(z.object({ id: z.string().min(1), name: z.string().min(1) }))
    .parse(readJson(path.join(researchDir, "exercise-manifest.json")));
}

function validateExercise(
  exercise: ResearchedExercise,
  expected: { id: string; name: string } | undefined,
  leafIds: Set<string>,
): void {
  if (expected == null) {
    throw new Error(`research ${exercise.id} is past the end of the manifest`);
  }
  if (exercise.id !== expected.id) {
    throw new Error(`research id ${exercise.id} != manifest ${expected.id}`);
  }
  if (exercise.name !== expected.name) {
    throw new Error(
      `${exercise.id} name ${JSON.stringify(exercise.name)} != ${JSON.stringify(expected.name)}`,
    );
  }
  const slugs = exercise.muscles.map((muscle) => muscle.slug);
  if (new Set(slugs).size !== slugs.length) {
    throw new Error(`${exercise.id} has duplicate muscle slugs`);
  }
  for (const muscle of exercise.muscles) {
    if (!leafIds.has(muscle.slug)) {
      throw new Error(`${exercise.id} unknown leaf ${muscle.slug}`);
    }
  }
  const sum = exercise.muscles.reduce((acc, muscle) => acc + muscle.share, 0);
  if (Math.abs(sum - 1) > SHARE_SUM_TOLERANCE) {
    throw new Error(`${exercise.id} leaf shares sum to ${sum}`);
  }
}

function loadResearchedExercises(
  manifest: { id: string; name: string }[],
  leafIds: Set<string>,
): ResearchedExercise[] {
  const exercises: ResearchedExercise[] = [];
  let nextIndex = 0;
  for (let n = 1; n <= GRANDPARENT_COUNT; n += 1) {
    const relative = `scripts/seed-research/batches/grandparent-${n}.json`;
    const filePath = path.join(repoRoot, relative);
    const batch = grandparentSchema.parse(readJson(filePath));
    if (batch.exercises.length !== batch.exerciseCount) {
      throw new Error(
        `${relative} exerciseCount ${batch.exerciseCount} != ${batch.exercises.length}`,
      );
    }
    if (batch.range[0] !== nextIndex) {
      throw new Error(
        `${relative} range starts at ${batch.range[0]}, expected ${nextIndex}`,
      );
    }
    if (batch.range[1] !== nextIndex + batch.exercises.length - 1) {
      throw new Error(`${relative} range end mismatch`);
    }
    for (const exercise of batch.exercises) {
      validateExercise(exercise, manifest[exercises.length], leafIds);
      exercises.push(exercise);
    }
    nextIndex = batch.range[1] + 1;
  }
  if (exercises.length !== manifest.length) {
    throw new Error(
      `researched ${exercises.length} != manifest ${manifest.length}`,
    );
  }
  return exercises;
}

const leafIds = loadLeafIds();
const manifest = loadManifest();
const researched = loadResearchedExercises(manifest, leafIds);

writeJson(allocationsPath, {
  generatedFrom: {
    taxonomy: "packages/domain/src/muscles/taxonomy.json",
    batches: Array.from(
      { length: GRANDPARENT_COUNT },
      (_, index) =>
        `scripts/seed-research/batches/grandparent-${index + 1}.json`,
    ),
  },
  exerciseCount: researched.length,
  exercises: researched,
});

const mapped = mapCatalog(source);
const byId = new Map(mapped.map((item) => [item.id, item]));
if (!Array.isArray(source)) {
  throw new Error("free-exercise-db snapshot must be an array");
}

const researchedById = new Map(researched.map((item) => [item.id, item]));
const exercises = [];
for (const raw of source) {
  const parsed = freeExerciseSchema.parse(raw);
  const id = catalogIdFor(parsed.id);
  const base = byId.get(id);
  if (base == null) {
    continue;
  }
  const research = researchedById.get(id);
  if (research == null) {
    throw new Error(`mapped ${id} has no researched allocation`);
  }
  if (research.name !== base.name) {
    throw new Error(
      `${id} catalog name ${base.name} != research ${research.name}`,
    );
  }
  exercises.push({
    ...base,
    muscles: research.muscles,
    sources: research.sources,
  });
}

if (exercises.length !== mapped.length) {
  throw new Error(
    `leaf seed ${exercises.length} != mapped catalogue ${mapped.length}`,
  );
}
if (exercises.length !== researched.length) {
  throw new Error(
    `seed ${exercises.length} != researched ${researched.length}`,
  );
}

writeJson(seedPath, {
  generatedFrom: {
    catalog: "swole-gpt-api/src/seed/catalog/free-exercise-db.json",
    taxonomy: "packages/domain/src/muscles/taxonomy.json",
    research: "scripts/seed-research/researched-allocations.json",
  },
  exerciseCount: exercises.length,
  exercises,
});

process.stdout.write(
  `Wrote ${researched.length} allocations to ${allocationsPath}\nWrote ${exercises.length} exercises to ${seedPath}\n`,
);
