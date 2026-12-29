import { useEffect, useRef, type PropsWithChildren } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { usePathname } from 'expo-router';
import { isTabPath } from '../../navigation/tabs';
import { useTheme } from '../../theme/ThemeProvider';
import { Masthead } from '../../ui/Masthead';
import { ProgressBar } from '../../ui/ProgressBar';
import { Screen } from '../../ui/Screen';
import { Body, Display } from '../../ui/Text';
import { InstallLine, News, UpdateButton } from './UpdateOffer';
import { UpdatesHost } from './phone';
import type { Offer } from './updater';
import { useHeld } from './useUpdates';
import { newIn } from './whatsNew';

/**
 * Over the whole app while it is too old for the server and an update can be had (updater.ts `heldBy`, ADR 0085). The app
 * stays mounted under it, so what was open is there again when a hold ends without a restart (the connection went).
 * It begins on a tab, never over a form or a recap: a restart would lose what is typed there and not saved yet.
 */
export function UpdateGate({ children }: PropsWithChildren) {
  const offer = useHeld();
  const onTab = isTabPath(usePathname());
  const holding = useRef(false);
  holding.current = !!offer && (holding.current || onTab);
  const shown = holding.current ? offer : null;
  return (
    <View style={{ flex: 1 }}>
      <UpdatesHost />
      {/* A view of its own from the start (ui/Panes.tsx): becoming one when the screen shows would take the whole app out and put it back. */}
      <View collapsable={false} style={{ flex: 1 }} accessibilityElementsHidden={!!shown} importantForAccessibility={shown ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
      {shown ? <Held offer={shown} /> : null}
    </View>
  );
}

function Held({ offer }: { offer: Offer }) {
  const t = useTheme();
  // Back leaves the app, as on its first screen; it never uncovers what is under this one.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, []);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Screen footer={<UpdateButton offer={offer} />}>
        <Masthead />
        <View style={{ marginTop: t.space.xl, gap: t.space.lg }}>
          <View style={{ gap: t.space.md }}>
            <Display size={t.type.page}>Update Swole</Display>
            <Body tone="muted">This version no longer works with Swole's server. Everything you logged is still on this phone.</Body>
          </View>
          {offer.kind === 'downloading' ? <ProgressBar value={offer.progress} accessibilityLabel="Getting the update" /> : null}
          {offer.kind === 'install' ? <InstallLine /> : null}
          {offer.kind === 'install' ? <News entries={newIn(offer.release.whatsNew)} /> : null}
        </View>
      </Screen>
    </View>
  );
}
