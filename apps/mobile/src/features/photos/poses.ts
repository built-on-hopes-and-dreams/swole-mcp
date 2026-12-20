import type { PHOTO_POSES } from '@swole/shared';

export const POSE_LABEL: Record<(typeof PHOTO_POSES)[number], string> = { front: 'Front', side: 'Side', back: 'Back' };
