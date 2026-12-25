# 0078 — Two more dark themes: Orchid and Ronin

**Date:** 2026-12-25 · **Status:** accepted · **Builds on:** 0002, 0038, 0075, 0077

## Context
The user asked for two more themes: a dark one with proper colours, gradients and a premium look, and a dark, red-leaning one in a Japanese samurai mood, each with a proper name.

## Decision
- **Orchid:** plum near black, calm plum cards, rose into soft violet for action, rose gold for records, warm white type.
- **Ronin:** ink black with a breath of red, cards like dark lacquer, vermilion into crimson for action, aged gold for records, type the off-white of rice paper. The mood is colour alone: no script, flag, ray, mask or new font.
- **Each is one more set of values** (`packages/shared/src/{orchid,ronin}.ts`, `apps/mobile/src/theme/`), with nothing changed in a component. Both throw a softer light than Volt (`effects.glow`).
- **Danger must not read as the accent, nor the accent as danger.** In Ronin red is the accent, so danger is amber; in Orchid it is a warm coral. `theme.test.ts` holds every bundled theme to it: danger and a finished set stand at least 20 (CIE76) from both ends of the accent, also to an eye without red or without green cones. A finished set has its tick besides its colour.
- The Themes page is two by two.

## Consequences
The launch picture stays black in every theme (0075).
