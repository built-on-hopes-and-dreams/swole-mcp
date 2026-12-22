/**
 * Profile form sections. Each is a hook (draft state + validation + the PATCH it produces) and a
 * view (fields only). Onboarding steps and the Profile screen compose the same pairs, so the two
 * can never drift apart. Values are SI throughout; only the fields know about display units.
 */
import { useState } from 'react';
import { View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {
  QUANTITIES,
  SEXES,
  SEX_LABELS,
  UNITS,
  birthDateSchema,
  bodyMassSchema,
  displayNameSchema,
  resolveUnits,
  statureSchema,
  type Profile,
  type QuantityId,
  type ResolvedUnits,
  type Sex,
  type UnitId,
  type UnitPrefs,
  type UnitSystem,
} from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { AvatarPicker } from '../../ui/Avatar';
import { ChoiceGroup } from '../../ui/ChoiceGroup';
import { DateField } from '../../ui/DateField';
import { Field } from '../../ui/Field';
import { QuantityField } from '../../ui/QuantityField';
import { SelectField } from '../../ui/SelectField';
import { Glyph } from '../../theme/ThemeProvider';
import { Body, Label } from '../../ui/Text';
import { uploadAvatar, useProfile, useUpdateProfile, useUsernameStatus, type ProfileUpdate, type UsernameStatus } from './data';

const firstError = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? null : (r.error?.issues[0]?.message ?? 'Invalid');

/** QuantityField reports NaN for an out-of-range sub-unit (e.g. 5 ft 14 in). */
const measureError = (v: number | null, schema: typeof statureSchema, missing: string, submitted: boolean) =>
  v === null ? (submitted ? missing : null) : Number.isNaN(v) ? 'Check the smaller unit' : firstError(schema.safeParse(v));

// ── Basics: picture, username (locked once saved), email (fixed), display name ─────────────────

export function useBasicsForm(profile: Profile) {
  const [username, setUsername] = useState(profile.username ?? '');
  // Saved on the server but its row not on the phone yet (basicsSaveFailure): locked as if it were.
  const [kept, setKept] = useState(false);
  const locked = profile.username !== null || kept;
  const [displayName, setDisplayName] = useState(profile.displayName ?? '');
  const [touched, setTouched] = useState(false);
  const status = useUsernameStatus(username, !locked);
  const dn = displayNameSchema.safeParse(displayName);

  const usernameError =
    locked ? null : status.state === 'taken' ? 'That username is taken' : status.state === 'invalid' && (touched || username.length >= 3) ? status.message : null;
  const valid = dn.success && (locked || status.state === 'available' || status.state === 'unknown');
  const patch: ProfileUpdate = { displayName: dn.data ?? displayName, ...(locked ? null : { username }) };
  const dirty = displayName !== (profile.displayName ?? '') || (!locked && username !== '');

  return {
    locked, username, setUsername, displayName, setDisplayName, status, valid, patch, dirty,
    errors: { username: usernameError, displayName: touched ? firstError(dn) : null },
    touch: () => setTouched(true),
    keepName: () => setKept(true),
  };
}
export type BasicsForm = ReturnType<typeof useBasicsForm>;

function UsernameHint({ status }: { status: UsernameStatus }) {
  const t = useTheme();
  const text =
    status.state === 'checking' ? 'Checking…'
    : status.state === 'available' ? `@${status.username} is yours — it can't be changed later`
    : status.state === 'unknown' ? "Couldn't check right now; we'll confirm when you continue"
    : "3–20 letters, numbers or _. Can't be changed later.";
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
      {status.state === 'available' ? <Glyph name="check" size={14} color={t.colors.accent} /> : null}
      <Body tone={status.state === 'available' ? 'accent' : 'muted'} style={{ fontSize: 13 }}>{text}</Body>
    </View>
  );
}

/** `avatar` off where the picture is edited elsewhere (profile hub). */
export function BasicsFields({ form, email, avatar = true }: { form: BasicsForm; email: string | null; avatar?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.lg }}>
      {avatar ? <AvatarEditor /> : null}
      <Field
        label="Username"
        value={form.username}
        onChangeText={(x) => form.setUsername(x.replace(/\s/g, '').toLowerCase())}
        onBlur={form.touch}
        editable={!form.locked}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username-new"
        maxLength={20}
        placeholder="your_handle"
        error={form.errors.username}
        hint={form.locked ? "Usernames are permanent." : <UsernameHint status={form.status} />}
        right={form.locked ? <Glyph name="lock" size={14} color={t.colors.inkMuted} /> : null}
        leading={<Body tone="muted" style={{ fontSize: 20 }}>@</Body>}
      />
      <Field
        label="Email"
        value={email ?? '—'}
        editable={false}
        right={<Glyph name="lock" size={14} color={t.colors.inkMuted} />}
        hint="From your sign-in. Fixed."
      />
      <Field
        label="Display name"
        value={form.displayName}
        onChangeText={form.setDisplayName}
        onBlur={form.touch}
        autoComplete="name"
        textContentType="name"
        maxLength={40}
        placeholder="What should we call you?"
        error={form.errors.displayName}
        hint="Shown on your profile. Change it any time."
      />
    </View>
  );
}

/** Picks, crops square, uploads, then points the profile at the new file — saved immediately. */
export function AvatarEditor() {
  const { me, profile } = useProfile();
  const update = useUpdateProfile();
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
    if (result.canceled) return;
    const uri = result.assets[0]!.uri;
    setPreview(uri);
    setBusy(true);
    setError(null);
    try {
      const path = await uploadAvatar(me.id, uri);
      await update.mutateAsync({ patch: { avatarPath: path } });
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  return <AvatarPicker uri={preview ?? profile.avatarUrl} busy={busy} error={error} onPress={pick} />;
}

// ── Units ─────────────────────────────────────────────────────────────────────────────────────

const SYSTEM_CHOICES = [
  { value: 'metric', label: 'Metric', detail: 'kg · cm · km · °C' },
  { value: 'imperial', label: 'Imperial', detail: 'lb · ft in · mi · °F' },
  { value: 'custom', label: 'Custom', detail: 'Pick a unit per measurement' },
] as const satisfies readonly { value: UnitSystem; label: string; detail: string }[];

export function useUnitsForm(profile: Profile) {
  const [prefs, setPrefs] = useState<UnitPrefs>(profile.units ?? { system: 'metric', custom: {} });
  const resolved = resolveUnits(prefs);
  const setSystem = (system: UnitSystem) =>
    // Switching to custom starts from what was on screen, so nothing jumps.
    setPrefs((p) => (system === 'custom' && p.system !== 'custom' ? { system, custom: { ...resolveUnits(p) } } : { ...p, system }));
  const setUnit = (q: QuantityId, unit: UnitId) => setPrefs((p) => ({ system: 'custom', custom: { ...p.custom, [q]: unit } }));
  return { prefs, resolved, setSystem, setUnit, patch: { units: prefs } satisfies ProfileUpdate };
}
export type UnitsForm = ReturnType<typeof useUnitsForm>;

export function UnitsFields({ form }: { form: UnitsForm }) {
  const t = useTheme();
  const custom = form.prefs.system === 'custom';
  return (
    <View style={{ gap: t.space.xl }}>
      <ChoiceGroup label="Unit system" value={form.prefs.system} choices={SYSTEM_CHOICES} onChange={form.setSystem} />
      <View style={{ gap: t.space.lg }}>
        <Label>{custom ? 'Choose each unit' : 'What you will see'}</Label>
        {QUANTITIES.map((q) => (
          <SelectField
            key={q.id}
            label={q.label}
            hint={q.hint}
            value={form.resolved[q.id]}
            disabled={!custom || q.units.length < 2}
            options={q.units.map((u) => ({ value: u, label: UNITS[u].label, detail: UNITS[u].symbol }))}
            onChange={(u) => form.setUnit(q.id, u)}
          />
        ))}
      </View>
    </View>
  );
}

// ── Body: height, weight, birth date, sex ───────────────────────────────────────────────────────

const SEX_OPTIONS = SEXES.map((s) => ({ value: s, label: SEX_LABELS[s] }));

export function useBodyForm(profile: Profile) {
  const [statureM, setStatureM] = useState<number | null>(profile.statureM);
  const [bodyMassKg, setBodyMassKg] = useState<number | null>(profile.bodyMassKg);
  const [birthDate, setBirthDate] = useState<string | null>(profile.birthDate);
  const [birthComplete, setBirthComplete] = useState(profile.birthDate !== null);
  const [sex, setSex] = useState<Sex | null>(profile.sex);
  const [submitted, setSubmitted] = useState(false);

  const checks = {
    statureM: measureError(statureM, statureSchema, 'Add your height', submitted),
    bodyMassKg: measureError(bodyMassKg, bodyMassSchema, 'Add your weight', submitted),
    birthDate:
      birthDate === null
        ? submitted || birthComplete ? (birthComplete ? 'That date does not exist' : 'Add your date of birth') : null
        : firstError(birthDateSchema.safeParse(birthDate)),
    sex: sex === null && submitted ? 'Choose one' : null,
  };
  const valid = statureM !== null && bodyMassKg !== null && birthDate !== null && sex !== null && Object.values(checks).every((e) => !e);

  return {
    statureM, setStatureM, bodyMassKg, setBodyMassKg, birthDate, sex, setSex,
    setBirthDate: (iso: string | null, complete: boolean) => { setBirthDate(iso); setBirthComplete(complete); },
    errors: checks,
    valid,
    submit: () => setSubmitted(true),
    patch: { statureM: statureM ?? undefined, bodyMassKg: bodyMassKg ?? undefined, birthDate: birthDate ?? undefined, sex: sex ?? undefined } satisfies ProfileUpdate,
  };
}
export type BodyForm = ReturnType<typeof useBodyForm>;

export function BodyFields({ form, units }: { form: BodyForm; units: ResolvedUnits }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.lg }}>
      <QuantityField key={`h-${units.stature}`} label="Height" unit={units.stature} valueSI={form.statureM} onChangeSI={form.setStatureM} error={form.errors.statureM} />
      <QuantityField
        key={`w-${units.body_mass}`}
        label="Body weight"
        unit={units.body_mass}
        valueSI={form.bodyMassKg}
        onChangeSI={form.setBodyMassKg}
        error={form.errors.bodyMassKg}
        hint="Used for bodyweight exercises like pull-ups and dips."
      />
      <DateField label="Date of birth" value={form.birthDate} onChange={form.setBirthDate} error={form.errors.birthDate} hint="We store the date so your age stays right." />
      <SelectField label="Sex" value={form.sex} options={SEX_OPTIONS} onChange={form.setSex} error={form.errors.sex} hint="Only used for calorie and strength estimates." />
    </View>
  );
}
