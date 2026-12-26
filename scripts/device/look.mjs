/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes. Pictures of screens, or, as now, one part of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
process.env.ONLY = 'offline and back';
await import('./everyday.mjs');
