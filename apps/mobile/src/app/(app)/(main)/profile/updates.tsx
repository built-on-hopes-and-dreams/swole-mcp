import { useEffect } from 'react';
import { View } from 'react-native';
import { useStore } from 'zustand';
import { seenNews, buildNumber, updater } from '../../../../features/updates/phone';
import { InstallLine, News, UpdateButton } from '../../../../features/updates/UpdateOffer';
import { useOffer } from '../../../../features/updates/useUpdates';
import { newIn, WHATS_NEW } from '../../../../features/updates/whatsNew';
import { stateWords, versionText } from '../../../../features/updates/words';
import { appVersion } from '../../../../lib/appInfo';
import { useTheme } from '../../../../theme/ThemeProvider';
import { FormGroup, GroupRow } from '../../../../ui/FormGroup';
import { ProgressBar } from '../../../../ui/ProgressBar';
import { Screen } from '../../../../ui/Screen';
import { Body, Label } from '../../../../ui/Text';

/** Which version this is, whether there is a newer one and the button that gets it, and what each update brought (ADR 0085). */
export default function UpdatesScreen() {
  const t = useTheme();
  const offer = useOffer();
  const checking = useStore(updater, (s) => s.checking);
  const checkFailed = useStore(updater, (s) => s.checkFailed);
  const checkedAt = useStore(updater, (s) => s.checkedAt);
  // Opened: its news is seen.
  useEffect(() => seenNews(), []);
  const news = offer?.kind === 'install' ? newIn(offer.release.whatsNew) : [];
  return (
    <Screen title="App updates" footer={<UpdateButton offer={offer} />}>
      <View style={{ gap: t.space.lg }}>
        <FormGroup>
          <GroupRow>
            <Body weight="700" accessibilityLiveRegion="polite">{stateWords(offer, { checking, checkFailed, checkedAt })}</Body>
            <Label>{`This version: ${versionText(appVersion(), buildNumber())}`}</Label>
            {offer?.kind === 'downloading' ? <ProgressBar value={offer.progress} accessibilityLabel="Getting the update" /> : null}
            {offer?.kind === 'install' ? <InstallLine /> : null}
          </GroupRow>
        </FormGroup>
        <News entries={[...news, ...WHATS_NEW]} />
      </View>
    </Screen>
  );
}
