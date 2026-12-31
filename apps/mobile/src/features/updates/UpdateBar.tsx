import { useEffect } from 'react';
import { View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isTabPath } from '../../navigation/tabs';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { DockedBar } from '../../ui/DockedBar';
import { IconButton } from '../../ui/IconButton';
import { ProgressBar } from '../../ui/ProgressBar';
import { FIXED_TEXT_MAX } from '../../ui/cellSize';
import { notSavedAs } from '../../ui/notice/notSaved';
import { Body, Label } from '../../ui/Text';
import { barBottom } from '../workout/ActiveWorkoutBar';
import { useActiveWorkout } from '../workout/hooks';
import { seenNews, updater, useRestart } from './phone';
import { closeKey } from './updater';
import { useUpdateBar } from './useUpdates';
import { barWords } from './words';

/** The bar over the tabs that says there is an update, or that there was one (ADR 0085). Its button acts, the rest of it opens App updates. */
export function UpdateBar() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const path = usePathname();
  const bar = useUpdateBar();
  const restart = useRestart();
  const running = useActiveWorkout((s) => !!s.workout);
  useEffect(() => {
    updater.setWorkout(running);
    return () => updater.setWorkout(false);
  }, [running]);
  if (!bar || !isTabPath(path)) return null;
  const words = barWords(bar);
  const go = () => void restart().catch(notSavedAs('restart into an update'));
  const open = () => router.push('/profile/updates');
  return (
    <DockedBar onPill bottom={barBottom(path, insets.bottom, t.space.sm)} label={words.label ? `${words.title}. ${words.label}` : words.title} onPress={open}>
      <View pointerEvents="none" style={{ flex: 1, gap: 2 }}>
        <Body weight="700" numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>{words.title}</Body>
        {bar.kind === 'downloading' ? (
          <ProgressBar value={bar.progress} accessibilityLabel={words.title} />
        ) : (
          <Label numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>{words.label}</Label>
        )}
      </View>
      {words.button ? <GhostButton label={words.button} tone="accent" onPress={() => (bar.kind === 'restart' ? go() : open())} /> : null}
      <IconButton glyph="close" accessibilityLabel="Close" onPress={() => (bar.kind === 'updated' ? seenNews() : updater.close(closeKey(bar)))} />
    </DockedBar>
  );
}
