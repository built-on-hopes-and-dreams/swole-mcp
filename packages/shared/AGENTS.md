# @swole/shared

Types, schemas, constants and pure helpers used by both `apps/api` and `apps/mobile`.

- No fallbacks while in development: no legacy method, shim, old version kept beside a new one, old data format still accepted or silent default. Replace and migrate outright. Full rule in the root `AGENTS.md` (Rules); only the owner lifts it, by saying the project is live.
- Platform-agnostic only: no Node, React or React Native imports.
- Relative imports use the `.ts` suffix (Metro needs it; `tsc` rewrites to `.js` on build).
- Mobile (Metro) and API dev (tsx) read `src/` directly via the `react-native` / `@swole/source` export conditions; `dist/` is only for the built API.
