import { startTransition, useActionState, useOptimistic, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View, type TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { credentialsSchema, oauthMethods, type OAuthProviderId } from '@swole/shared';
import { signInWithOAuth } from '../auth/oauth';
import { submitPassword, type PasswordMode } from '../auth/password';
import { useTheme } from '../theme/ThemeProvider';
import { OutlineButton, PrimaryButton } from '../ui/Button';
import { Field } from '../ui/Field';
import { Tabs } from '../ui/Tabs';
import { Masthead } from '../ui/Masthead';
import { Body, Display, Label } from '../ui/Text';

type Intent =
  | { kind: 'oauth'; provider: OAuthProviderId }
  | { kind: 'password'; mode: PasswordMode; email: string; password: string };

const intentKey = (i: Intent) => (i.kind === 'oauth' ? i.provider : 'password');

/**
 * Sign in / create account. No navigation here: success flips the session store and the root
 * guard swaps this screen for the app.
 */
export default function SignIn() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<PasswordMode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useOptimistic<string | null>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  const [error, dispatch] = useActionState(async (_prev: string | null, intent: Intent): Promise<string | null> => {
    setBusy(intentKey(intent));
    if (intent.kind === 'oauth') {
      const r = await signInWithOAuth(intent.provider);
      return r.ok || r.cancelled ? null : (r.message ?? 'Sign-in failed');
    }
    const parsed = credentialsSchema.safeParse(intent);
    if (!parsed.success) return parsed.error.issues[0]?.message ?? 'Check your details';
    return submitPassword(intent.mode, parsed.data);
  }, null);

  const run = (intent: Intent) => startTransition(() => dispatch(intent));
  const isSignUp = mode === 'sign-up';

  return (
    // Top inset on the container (not the scroll content) so nothing scrolls under the status bar.
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: t.colors.canvas, paddingTop: insets.top }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: t.space.md,
          paddingBottom: insets.bottom + t.space.lg,
          paddingHorizontal: t.space.lg,
        }}
      >
        {/* Masthead */}
        <Masthead right={isSignUp ? '02 / New lifter' : '01 / Sign in'} />

        {/* Focal type */}
        <View style={{ marginTop: t.space.xl, marginBottom: t.space.xl }}>
          <Display size={104}>Show up.</Display>
          <Display size={104} tone="accent">Log it.</Display>
          <Body tone="muted" style={{ marginTop: t.space.md, maxWidth: 280 }}>
            {isSignUp ? 'One account for your training log, everywhere you lift.' : 'Pick up where your last set ended.'}
          </Body>
        </View>

        {/* Mode switch */}
        <View style={{ marginBottom: t.space.lg }}>
          <Tabs
            tabs={[
              { key: 'sign-in', label: 'Sign in' },
              { key: 'sign-up', label: 'Create account' },
            ]}
            value={mode}
            onChange={setMode}
          />
        </View>

        {/* Providers (data-driven: add one in @swole/shared AUTH_METHODS) */}
        <View style={{ gap: t.space.sm }}>
          {oauthMethods.map((m) => (
            <OutlineButton
              key={m.id}
              glyph={m.glyph}
              label={`Continue with ${m.label}`}
              busy={busy === m.id}
              disabled={busy !== null}
              onPress={() => run({ kind: 'oauth', provider: m.id })}
            />
          ))}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, marginVertical: t.space.lg }}>
          <View style={{ flex: 1, height: 1, backgroundColor: t.colors.line }} />
          <Label>or with email</Label>
          <View style={{ flex: 1, height: 1, backgroundColor: t.colors.line }} />
        </View>

        <View style={{ gap: t.space.lg }}>
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
          <Field
            ref={passwordRef}
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
            textContentType={isSignUp ? 'newPassword' : 'password'}
            returnKeyType="go"
            onSubmitEditing={() => run({ kind: 'password', mode, email, password })}
          />
        </View>

        <View style={{ minHeight: 44, justifyContent: 'center' }}>
          {error ? <Body tone="danger" accessibilityLiveRegion="polite">{error}</Body> : null}
        </View>

        <View style={{ flex: 1 }} />
        <PrimaryButton
          label={isSignUp ? 'Create account' : 'Sign in'}
          busy={busy === 'password'}
          disabled={busy !== null}
          onPress={() => run({ kind: 'password', mode, email, password })}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
