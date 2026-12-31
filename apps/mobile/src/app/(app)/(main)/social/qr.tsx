import { CameraGate } from '../../../../ui/CameraGate';
import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { Share, View } from 'react-native';
import { CameraView } from 'expo-camera';
import QRCode from 'react-native-qrcode-svg';
import { inviteAppLink, inviteLink, parseInvite } from '@swole/shared';
import { env } from '../../../../lib/env';
import { useProfile } from '../../../../features/profile/data';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../ui/Button';
import { Screen } from '../../../../ui/Screen';
import { Tabs } from '../../../../ui/Tabs';
import { Body, Label } from '../../../../ui/Text';

/**
 * Add a friend in person (S12): show your code, or scan theirs. The code opens the profile straight in
 * Swole, from any phone camera; the link you share is a page anyone can open (ADR 0111). Works even when search is turned off.
 */
export default function QrCode() {
  const t = useTheme();
  const { profile } = useProfile();
  // Dark on light in every theme: many cameras can't read the reverse.
  const [ink, paper] = t.scheme === 'dark' ? [t.colors.canvas, t.colors.ink] : [t.colors.ink, t.colors.surface];
  const { username } = profile;
  const [tab, setTab] = useState<'mine' | 'scan'>('mine');

  return (
    <Screen title="Add in person">
      <Tabs
        tabs={[
          { key: 'mine', label: 'My code' },
          { key: 'scan', label: 'Scan' },
        ]}
        value={tab}
        onChange={setTab}
      />
      <View style={{ marginTop: t.space.lg, gap: t.space.md }}>
        {tab === 'mine' ? (
          username ? (
            <>
              <View style={{ alignSelf: 'center', padding: t.space.md, backgroundColor: paper, borderRadius: t.radius.lg }} accessibilityLabel={`QR code for @${username}`}>
                <QRCode value={inviteAppLink(username)} size={220} color={ink} backgroundColor={paper} />
              </View>
              <Label style={{ alignSelf: 'center' }}>@{username}</Label>
              <GhostButton label="Share invite link" glyph="share" onPress={() => void Share.share({ message: `Add me on Swole: ${inviteLink(username, env.apiBaseUrl)}` })} />
            </>
          ) : (
            <Body tone="muted">Pick a username in your account first.</Body>
          )
        ) : (
          <CameraGate why="Swole needs the camera to read a friend's code. Nothing is recorded.">
            <Scanner />
          </CameraGate>
        )}
      </View>
    </Screen>
  );
}

function Scanner() {
  const t = useTheme();
  const [wrong, setWrong] = useState(false);
  const done = useRef(false);
  return (
    <View style={{ gap: t.space.sm }}>
      <View style={{ height: 320, borderRadius: t.radius.lg, overflow: 'hidden' }}>
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => {
            if (done.current) return;
            const username = parseInvite(data, env.apiBaseUrl);
            if (!username) return setWrong(true);
            done.current = true;
            router.replace({ pathname: '/social/u/[username]', params: { username } });
          }}
        />
      </View>
      {wrong ? <Label tone="danger" accessibilityLiveRegion="polite">That code isn't a Swole profile.</Label> : null}
    </View>
  );
}
