import type { ReactNode } from 'react';
import { View } from 'react-native';
import { signOut } from '../auth/session';
import { useTheme } from '../theme/ThemeProvider';
import { PrimaryButton } from '../ui/Button';
import { Masthead } from '../ui/Masthead';
import { ProgressBar } from '../ui/ProgressBar';
import { Screen } from '../ui/Screen';
import { Skeleton } from '../ui/Skeleton';
import { Body, Display } from '../ui/Text';
import { TextButton } from '../ui/TextButton';

/** The signed-in area before it can draw: the app's frame in skeleton, with what it is doing when that can take a while, and how far it is when that is known. */
export function GateSkeleton({ progress }: { progress?: { label: string; value?: number } | null }) {
  const t = useTheme();
  return (
    <Screen scroll={false}>
      <Masthead />
      <View style={{ marginTop: t.space.xl, gap: t.space.md }}>
        {progress ? (
          <View style={{ gap: t.space.sm }}>
            {progress.value === undefined ? <Skeleton width="100%" height={t.size.gate.bar} /> : <ProgressBar value={progress.value} accessibilityLabel={progress.label} />}
            <Body tone="muted">{progress.label}</Body>
          </View>
        ) : (
          // Where the progress bar goes.
          <Skeleton width="100%" height={t.size.gate.bar} />
        )}
        <Skeleton width={t.size.gate.kickerWidth} height={t.size.gate.kicker} />
        <Skeleton width={t.size.gate.titleWidth} height={t.size.gate.row} />
        <Skeleton width={t.size.gate.lineWidth} height={t.size.gate.row} />
      </View>
    </Screen>
  );
}

/** The signed-in area couldn't draw: what went wrong, Try again, and a way out. */
export function GateError({ title, children, retry, retrying }: { title: string; children: ReactNode; retry: () => void; retrying: boolean }) {
  const t = useTheme();
  return (
    <Screen scroll={false} footer={<PrimaryButton label="Try again" busy={retrying} onPress={retry} />}>
      <Masthead right={<TextButton label="Sign out" onPress={signOut} />} />
      <View style={{ marginTop: t.space.xl, gap: t.space.md }}>
        <Display size={t.type.page}>{title}</Display>
        <Body tone="muted">{children}</Body>
      </View>
    </Screen>
  );
}
