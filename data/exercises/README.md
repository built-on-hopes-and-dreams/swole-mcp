# Exercise catalog data

| File | What |
|---|---|
| `exercises.json` | **Canonical catalog** — 868 exercises: name, aliases, muscle shares (taxonomy slugs, sum to 1), equipment, categories, movement pattern, metrics, default sets/values, description, image URL, research sources. |
| `source/free-exercise-db.json` | Raw upstream data (876 items). |
| `source/movement-patterns.json` | Exercise id → movement pattern. |
| `research/` | Provenance for the muscle shares (researched allocations, manifest, taxonomy leaves). |

## Sources & licenses
- Base exercises, instructions and images: [yuhonas/free-exercise-db](https://github.com/yuhonas/free-exercise-db), Unlicense (public domain), pinned at commit `a859101d633a01c4a1a920d6a8ce41dabba0705f`.
- Muscle shares / movement patterns: researched in swole-gpt (citations per exercise in `sources`).

## Notes
- `imageUrl` is only where the photo comes from. `npm run catalog:images` copies each one into the public `exercise-images` bucket as `<id>.<ext>` (dev and deploy run it), and the app reads it from there by the exercise's `imagePath`.
- Validated by `apps/api/src/seed/exercises.test.ts` (every muscle slug exists in `@swole/shared`).
