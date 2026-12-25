import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { Share, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import QRCode from 'react-native-qrcode-svg';
import { inviteLink, parseInvite } from '@swole/shared';
import { useProfile } from '../../../../features/profile/data';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../ui/Button';
import { Screen } from '../../../../ui/Screen';
import { Tabs } from '../../../../ui/Tabs';
import { Body, Label } from '../../../../ui/Text';

/**
 * Add a friend in person (S12): show your code, or scan theirs. The code is a swole://u/<username>
 * link, so a phone camera opens Swole on the profile too. Works even when search is turned off.
 */
export default function QrCode() {
  const t = useTheme();
  const { profile } = useProfile();
  // Dark on light in every theme: many cameras can't read the reverse.
  const [ink, paper] = t.scheme === 'dark' ? [t.colors.canvas, t.colors.ink] : [t.colors.ink, t.colors.surface];
  const [tab, setTab] = useState<'mine' | 'scan'>('mine');
  const link = profile.username ? inviteLink(profile.username) : null;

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
          link ? (
            <>
              <View style={{ alignSelf: 'center', padding: t.space.md, backgroundColor: paper, borderRadius: t.radius.lg }} accessibilityLabel={`QR code for @${profile.username}`}>
                <QRCode value={link} size={220} color={ink} backgroundColor={paper} />
              </View>
              <Label style={{ alignSelf: 'center' }}>@{profile.username}</Label>
              <GhostButton label="Share invite link" glyph="share" onPress={() => void Share.share({ message: `Add me on Swole: ${link}` })} />
            </>
          ) : (
            <Body tone="muted">Pick a username in your account first.</Body>
          )
        ) : (
          <Scanner />
        )}
      </View>
    </Screen>
  );
}

function Scanner() {
  const t = useTheme();
  const [permission, ask] = useCameraPermissions();
  const [wrong, setWrong] = useState(false);
  const done = useRef(false);
  if (!permission) return null;
  if (!permission.granted)
    return (
      <View style={{ gap: t.space.md }}>
        <Body>Swole needs the camera to read a friend's code. Nothing is recorded.</Body>
        {permission.canAskAgain ? <GhostButton label="Allow camera" tone="accent" solid onPress={() => void ask()} /> : <Body tone="muted">Turn the camera on for Swole in your phone's settings.</Body>}
      </View>
    );
  return (
    <View style={{ gap: t.space.sm }}>
      <View style={{ height: 320, borderRadius: t.radius.lg, overflow: 'hidden' }}>
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => {
            if (done.current) return;
            const username = parseInvite(data);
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
