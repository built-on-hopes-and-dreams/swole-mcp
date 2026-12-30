import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appFiles, copies } from './copies.mjs';

const card = (name, more = '') => `import { View } from 'react-native';
export function ${name}({ title, open, onPress }) {
  ${more}
  return (
    <View style={{ gap: 8, padding: 12, borderRadius: 16 }}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Body weight="700" numberOfLines={2}>{title}</Body>
        <Glyph name={open ? 'chevron.up' : 'chevron.down'} size={18} />
      </Pressable>
    </View>
  );
}
`;

test('a card written out in a second file is a copy, and it says where', () => {
  const [found, ...rest] = copies([{ name: 'A.tsx', text: card('A') }, { name: 'B.tsx', text: card('B', 'const t = useTheme();') }]);
  assert.ok(found.length >= 45);
  assert.deepEqual(found.at.map((x) => x.split(':')[0]), ['A.tsx', 'B.tsx']);
  assert.equal(rest.length, 0, 'one copy is said once');
});

test('comments and line breaks hide no copy, and a copy inside one file counts', () => {
  const again = card('B').replaceAll('>\n', '>\n\n  {/* the same */}\n').replaceAll(' style=', '\n    style=');
  assert.equal(copies([{ name: 'A.tsx', text: card('A') + again.replace(/^import.*/, '') }]).length > 0, true);
});

test('screens that use the same parts are no copies', () => {
  const screen = (title, to) => `export default () => <Screen title="${title}"><NavList><NavRow title="${title}s" onPress={() => router.push('${to}')} /></NavList></Screen>;`;
  assert.deepEqual(copies([{ name: 'a.tsx', text: screen('Meal', '/meals') }, { name: 'b.tsx', text: screen('Stack', '/stacks') }]), []);
});

test('the app writes everything once', () => {
  assert.deepEqual(copies(appFiles('apps/mobile/src')).map((c) => c.at.join(' and ')), []);
});
