import { AccessibilityInfo } from 'react-native';
import { KeyboardEvents } from 'react-native-keyboard-controller';
import { makeMutable, withTiming } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { createStore } from 'zustand/vanilla';
import type { TabName } from '../../navigation/tabs';
import { scrolled, type PillScroll } from './hide';

/** The pill's own height. */
export const PILL_H = 62;
const MS = 220;

/** 0: it stands there; 1: it is away. What stands on it (a running workout, an update, an Undo) moves with it. */
export const pillAway = makeMutable(0);
/**
 * Where it came to rest, for React: a slide moves only what is drawn, and what a tap is measured against follows with the next thing React
 * draws. Without one a tap that moves a little is taken for one that left the button, for a second or more.
 */
export const pillRests = createStore<{ away: boolean }>(() => ({ away: false }));
const rests = (away: boolean) => pillRests.setState({ away });
/** The tab whose page moves the pill. The others stay in memory, and one that was left in full swing goes on scrolling. */
const openTab = makeMutable<TabName | null>(null);
const state = makeMutable<PillScroll>({ hidden: false, turn: 0 });
/** For someone who hears the screen or asked for less motion it never goes; and the same for React, since every page's end then keeps its room. */
const stays = makeMutable(false);
export const pillStays = createStore<{ always: boolean }>(() => ({ always: false }));

const put = (next: PillScroll) => {
  'worklet';
  const was = state.value;
  if (next.hidden !== was.hidden) {
    const away = next.hidden;
    pillAway.value = withTiming(away ? 1 : 0, { duration: MS }, (there) => {
      'worklet';
      if (there) scheduleOnRN(rests, away);
    });
  }
  state.value = next;
};

/** `tab`'s page is at `y` of `end`, without the room it may keep for the pill. */
export const pageAt = (tab: TabName, y: number, end: number) => {
  'worklet';
  if (tab === openTab.value && !stays.value) put(scrolled(state.value, y, end));
};

const back = (only: TabName | null) => {
  'worklet';
  if (only === null || only === openTab.value) put({ hidden: false, turn: Number.MAX_SAFE_INTEGER });
};
/** Back it comes, whatever the page does: a sheet or the keyboard closed. The page has to go down anew to send it away. */
export const showPill = () => scheduleOnUI(back, null);
/** `tab` is open now: the pill comes back, and goes with that tab's page alone. */
export const tabOpened = (tab: TabName) =>
  scheduleOnUI((now: TabName) => {
    'worklet';
    openTab.value = now;
    back(null);
  }, tab);
/** `tab`'s page became too short to scroll. */
export const tooShort = (tab: TabName) => scheduleOnUI(back, tab);

const reasons = { hears: false, calm: false };
const keep = (who: keyof typeof reasons) => (on: boolean) => {
  reasons[who] = on;
  stays.value = reasons.hears || reasons.calm;
  pillStays.setState({ always: stays.value });
  if (stays.value) showPill();
};

/** Followed while the tabs are there. */
export function followPhone(): () => void {
  void AccessibilityInfo.isScreenReaderEnabled().then(keep('hears'));
  void AccessibilityInfo.isReduceMotionEnabled().then(keep('calm'));
  const subs = [
    AccessibilityInfo.addEventListener('screenReaderChanged', keep('hears')),
    AccessibilityInfo.addEventListener('reduceMotionChanged', keep('calm')),
    KeyboardEvents.addListener('keyboardDidHide', showPill),
  ];
  return () => subs.forEach((s) => s.remove());
}

/** How each tab's page gets to its top: a tap on the tab that is open. */
const tops = new Map<TabName, () => void>();
export const toTop = (tab: TabName) => tops.get(tab)?.();
export function hasTop(tab: TabName, go: () => void): () => void {
  tops.set(tab, go);
  return () => {
    if (tops.get(tab) === go) tops.delete(tab);
  };
}
