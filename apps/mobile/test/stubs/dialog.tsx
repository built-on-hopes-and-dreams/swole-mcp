// The dialog layer without its blur, gestures and keyboard: what was asked to open is kept, for tests to look at.
import type { ReactNode } from 'react';
export const opened: { sheets: (() => ReactNode)[] } = { sheets: [] };
export const useDialog = () => ({
  sheet: (render: () => ReactNode) => void opened.sheets.push(render),
  confirm: async () => true,
});
