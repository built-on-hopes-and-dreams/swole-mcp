import type { PropsWithChildren, ReactNode } from 'react';
import { View } from 'react-native';
import { tabLabel, type TabName } from '../navigation/tabs';
import { Screen } from './Screen';
import { TabPage } from './pill/TabScrollView';
import { TabBody } from './TabSkeleton';

/**
 * The page of a main tab (ADR 0074): the lit tab already says where you are, so it has no title and no header, and
 * its content starts just under the status bar. A screen reader still meets the page's name first. What the page can
 * do lies in its content. Its content comes a frame after it is first opened (TabBody, ADR 0044); `top` is there at once.
 */
export function TabScreen({ tab, top, refresh, children }: PropsWithChildren<{ tab: TabName; top?: ReactNode; refresh?: () => Promise<unknown> }>) {
  return (
    <TabPage value={tab}>
    <Screen refresh={refresh}>
      <View accessible accessibilityRole="header" accessibilityLabel={tabLabel(tab)} style={{ position: 'absolute', top: 0, left: 0, width: 1, height: 1 }} />
      {top}
      <TabBody tab={tab}>{children}</TabBody>
    </Screen>
    </TabPage>
  );
}
