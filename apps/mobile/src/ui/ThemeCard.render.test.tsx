// A theme's card is drawn in that theme, whatever theme is in use, and says which one is chosen (ADR 0075).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { THEMES } from '../theme/ThemeProvider';
import { ThemeCard } from './ThemeCard';

for (const theme of THEMES)
  test(`${theme.name}: its own colours, its name, and one press chooses it`, async (t) => {
    let pressed = 0;
    let r!: ReactTestRenderer;
    await act(async () => void (r = create(<ThemeCard theme={theme} on={theme.id === 'slate'} onPress={() => pressed++} />)));
    t.after(() => act(async () => r.unmount()));
    const s = JSON.stringify(r.toJSON());
    for (const c of [theme.colors.canvas, theme.colors.surface, theme.colors.accent, theme.colors.accentEnd]) assert.ok(s.includes(c), c);
    const card = r.root.findAll((n) => n.props?.accessibilityRole === 'radio' && typeof n.props?.onPress === 'function')[0]!;
    assert.equal(card.props.accessibilityState.checked, theme.id === 'slate');
    assert.equal(card.props.accessibilityLabel, theme.name);
    await act(async () => card.props.onPress());
    assert.equal(pressed, 1);
  });
