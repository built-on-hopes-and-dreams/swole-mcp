# @swole/shared

Types, schemas, constants and pure helpers used by both `apps/api` and `apps/mobile`.

- Platform-agnostic only: no Node, React or React Native imports.
- Relative imports use the `.ts` suffix (Metro needs it; `tsc` rewrites to `.js` on build).
- Mobile (Metro) and API dev (tsx) read `src/` directly via the `react-native` / `@swole/source` export conditions; `dist/` is only for the built API.
