import { Platform } from 'react-native';
import type { ThemeTokens } from '@swole/shared';

/** Bundled default theme: dark, quiet neutrals, one bumper-plate orange for the primary action (ADR 0017). */
export const iron: ThemeTokens = {
  id: 'iron',
  name: 'Iron',
  colors: {
    canvas: '#12110F',
    surface: '#1C1B18',
    line: '#3A3731',
    ink: '#F1ECE0',
    inkMuted: '#8F897C',
    accent: '#FF5B1F',
    onAccent: '#12110F',
    danger: '#FF8A7A',
    success: '#A6D96A',
    onSuccess: '#12110F',
    gold: '#E8C25A',
    silver: '#BFC3C7',
    bronze: '#C98B5B',
    skeleton: '#26241F',
    scrim: 'rgba(18,17,15,0.55)',
  },
  // Android: family names from the expo-font plugin in app.json. iOS: names inside the font files.
  fonts: Platform.select({
    ios: { display: 'Barlow', body: 'Barlow', mono: 'JetBrainsMono-Medium' },
    default: { display: 'Body', body: 'Body', mono: 'Mono' },
  }),
  space: { xs: 4, sm: 8, md: 16, lg: 24, xl: 40, xxl: 64 },
  radius: { sm: 2, md: 6 },
  motion: { fast: 120, base: 220, spring: { stiffness: 600, damping: 48, mass: 1 } },
};
