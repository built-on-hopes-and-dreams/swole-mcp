# 0027 — Smart exercise search: three layers, suggested chips, context

**Date:** 2026-12-14 · **Status:** accepted · Supersedes the search parts of 0021 (layer 1 and "Later")

## Decision
Search follows the design doc "Search + on-device assistant": three layers behind one `ExerciseRanker`, each adding to the one before, none waiting for the next.

- **Layer 1, instant, plain code** (`features/exercises/search.ts`, under 5 ms on the catalogue). Gym words are read as *suggested chips*, never as hidden strict filters: "db chest" suggests Dumbbell and Chest, "no equipment" suggests Bodyweight, "push"/"pull" suggest their movement-pattern families. From "no", "not", "without", "avoid" or "except" to the end of the query is what to leave out: it makes no chip and matches no names ("squat no barbell or dumbbell" lists what "squat" lists); turning it into avoid chips is the assistant's job (layer 3). "no equipment" stays a phrase (Bodyweight). A suggested chip only re-ranks (what fits it comes first); tapping it makes it a strict filter, the cross removes it. Chips of one kind are alternatives; chip words count once (through the chip, not again as name words).
- **Filters** the user taps: muscle group, equipment, type, movement pattern, Yours, Favourites, and avoids (equipment, muscle, pattern). Values the single pickers can't show (a second value, an avoid) appear as removable chips.
- **Context**, one `SearchContext` per list: mode `add` / `replace` / `browse`; favourites, sessions done and how recently (half-life 30 days); when replacing, the same movement pattern and the replaced exercise's main muscle first; when adding, muscles the workout already trains are shown less (10 working sets = fully trained), complementary groups (`COMPLEMENTARY_MUSCLES`) and gear already in use lifted, exercises already in the workout lowered.
- **Empty box**: replace → Similar; add → Suggested for this workout, Favourites, Recent; then all exercises A–Z.
- **Layer 2, meaning** (to build): after ~150 ms of no typing, all-MiniLM-L6-v2 (react-native-executorch, int8 XNNPACK) embeds the query on the phone. Catalogue vectors are made on the server with the *same* model file and tokenizer, shipped with the catalogue, and checked by a test (cover every exercise, not stale) and by an on-device agreement check on probe texts. Own exercises are embedded on the phone when saved. Blend from swole-gpt: 0.75 × cosine + 0.25 × words + 0.2 when the query names the exercise's pattern; a row with no word or pattern hit needs cosine ≥ 0.22. multi-qa-MiniLM-L6-cos-v1 is compared on the golden queries before the model is fixed.
- **Layer 3, assistant** (to build): Hammer 2.1 0.5B (react-native-executorch, 8da4w), downloaded on Wi-Fi while the app is open, resumable, with a settings line showing progress and Remove; not offered on low-memory phones (limit set after measuring). After ~600 ms with no typing it writes a filter (muscles, equipment, pattern, avoids, from fixed lists) under a JSON schema; the answer is checked with zod and shown as suggested chips (`assistantChips`), never applied. On a new custom exercise it fills equipment, category, movement pattern and metrics from the name; muscle shares are copied from the nearest catalogue exercise with the same pattern and equipment by embeddings, never written by the model. Off by default until measured on a mid-tier phone. Backup if Hammer measures too slow: FunctionGemma 270M on LiteRT-LM through our own Kotlin module.

## Why
- Hidden strict intents (0021) dropped good results when a word was read wrongly ("pull up bar" removed everything but one gear). Suggested chips keep the reading visible and undoable.
- Server-made vectors keep the phone from embedding 900 exercises on first run; the agreement check catches a model or tokenizer drift between server and phone.

## Why not
- Ranking with the language model: too slow for typing, and its mistakes would hide results. It only suggests chips.
- A remote search API: search must work offline and instantly.
