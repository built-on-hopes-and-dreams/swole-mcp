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
  ageOnDay,
  birthDateSchema,
  bodyMassSchema,
  deviceDay,
  displayNameSchema,
  measurementUnit,
  resolveUnits,
  statureSchema,
  type GlyphSlot,
  type Profile,
  type QuantityId,
  type ResolvedUnits,
  type Sex,
  type UnitId,
  type UnitPrefs,
  type UnitSystem,
} from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { useUserScope } from '../../user/UserScope';
import { AvatarPicker } from '../../ui/Avatar';
import { DateField } from '../../ui/DateField';
import { Field } from '../../ui/Field';
import { FieldStack } from '../../ui/FormGroup';
import { LockedField } from '../../ui/LockedField';
import { useOpenPicker } from '../../ui/picker/PickerHost';
import { QuantityField } from '../../ui/QuantityField';
import { Segmented } from '../../ui/Segmented';
import { SelectField } from '../../ui/SelectField';
import { TileGrid, type TileRects } from '../../ui/TileGrid';
import { Glyph } from '../../theme/ThemeProvider';
import { Body, Label } from '../../ui/Text';
import { uploadAvatar, useProfile, useSavedUsername, useUpdateProfile, useUsernameStatus, type ProfileUpdate, type UsernameStatus } from './data';
import { usePageWidth } from '../../ui/page';

const firstError = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? null : (r.error?.issues[0]?.message ?? 'Invalid');

/** QuantityField reports NaN for an out-of-range sub-unit (e.g. 5 ft 14 in). */
const measureError = (v: number | null, schema: typeof statureSchema, missing: string, submitted: boolean) =>
  v === null ? (submitted ? missing : null) : Number.isNaN(v) ? 'Check the smaller unit' : firstError(schema.safeParse(v));

// ── Basics: picture, username (locked once saved), email (fixed), display name ─────────────────

export function useBasicsForm(profile: Profile) {
  const [typed, setUsername] = useState('');
  const saved = useSavedUsername(profile);
  const locked = saved !== null;
  const username = saved ?? typed;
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
  };
}
export type BasicsForm = ReturnType<typeof useBasicsForm>;

function UsernameHint({ status }: { status: UsernameStatus }) {
  const t = useTheme();
  const text =
    status.state === 'checking' ? 'Checking…'
    : status.state === 'available' ? `@${status.username} is free`
    : status.state === 'unknown' ? "Couldn't check right now; we'll confirm when you continue"
    : null;
  if (!text) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
      {status.state === 'available' ? <Glyph name="check" size={14} color={t.colors.accent} /> : null}
      <Body tone={status.state === 'available' ? 'accent' : 'muted'} style={{ fontSize: 13 }}>{text}</Body>
    </View>
  );
}

/** `avatar` off where the picture is edited elsewhere (profile hub). */
export function BasicsFields({ form, email, avatar = true }: { form: BasicsForm; email: string | null; avatar?: boolean }) {
  return (
    <FieldStack>
      {avatar ? <AvatarEditor /> : null}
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
      />
      {form.locked ? (
        <LockedField label="Username" value={`@${form.username}`} why="People find you by it, so it stays yours for good." />
      ) : (
        <Field
          label="Username"
          about="3 to 20 letters, numbers or _. People find you by it, so it can't be changed once you've picked it."
          value={form.username}
          onChangeText={(x) => form.setUsername(x.replace(/\s/g, '').toLowerCase())}
          onBlur={form.touch}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username-new"
          maxLength={20}
          placeholder="your_handle"
          error={form.errors.username}
          hint={<UsernameHint status={form.status} />}
          leading={<Body tone="muted" style={{ fontSize: 20 }}>@</Body>}
        />
      )}
      {email ? <LockedField label="Email" value={email} why="It comes from the account you sign in with." /> : null}
    </FieldStack>
  );
}

/** Picks, crops square, uploads, then points the profile at the new file — saved immediately. */
export function AvatarEditor() {
  const { profile } = useProfile();
  const { userId } = useUserScope();
  const update = useUpdateProfile({ said: true });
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
      const path = await uploadAvatar(userId, uri);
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

const SYSTEMS = [
  { value: 'metric', label: 'Metric' },
  { value: 'imperial', label: 'Imperial' },
  { value: 'custom', label: 'Custom' },
] as const satisfies readonly { value: UnitSystem; label: string }[];

/** A unit in a word or symbol ("kg", "h:mm:ss"). */
const unitName = (u: UnitId) => (u === 'clock' ? 'h:mm:ss' : u === 'min_per_km' ? 'min/km' : u === 'min_per_mi' ? 'min/mi' : UNITS[u].symbol);

/** Each quantity's icon. */
const QUANTITY_GLYPH: Record<QuantityId, GlyphSlot> = {
  load: 'dumbbell',
  body_mass: 'scale',
  body_length: 'ruler',
  distance: 'distance',
  pace: 'pace',
  speed: 'gauge',
  duration: 'timer',
  energy: 'energy',
  temperature: 'thermometer',
  fluid_volume: 'drop',
  food_mass: 'food',
};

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

/** Room for the quantity's name above its list of units. */
const LIST_LABEL_H = 22;

/** The three systems in one row, and every quantity with its unit: facts at a glance, or in Custom, a choice each. */
export function UnitsFields({ form }: { form: UnitsForm }) {
  const t = useTheme();
  const open = useOpenPicker();
  const pageWidth = usePageWidth();
  const custom = form.prefs.system === 'custom';
  return (
    <View style={{ gap: t.space.lg }}>
      <Segmented label="Unit system" options={SYSTEMS} value={form.prefs.system} onChange={form.setSystem} />
      <TileGrid
        label="Units"
        tiles={QUANTITIES.map((q) => {
          const unit = form.resolved[q.id];
          const pick = (at: TileRects) =>
            open<UnitId>({
              label: q.label,
              labelRect: { ...at, y: at.y - LIST_LABEL_H, height: LIST_LABEL_H },
              anchor: at,
              // The list names units in full, which a tile is too narrow for.
              width: Math.min(300, pageWidth),
              options: q.units.map((u) => ({ value: u, label: UNITS[u].label, detail: UNITS[u].symbol })),
              selected: unit,
              onSelect: (u) => form.setUnit(q.id, u),
              onClose: () => {},
            });
          // A quantity with one unit has nothing to choose, so it stays a fact.
          return { key: q.id, glyph: QUANTITY_GLYPH[q.id], title: q.label, value: unitName(unit), ...(custom && q.units.length > 1 ? { onPress: pick, picks: true } : {}) };
        })}
      />
    </View>
  );
}

// ── Birth date and sex ─────────────────────────────────────────────────────────────────────────

const SEX_OPTIONS = SEXES.map((s) => ({ value: s, label: SEX_LABELS[s] }));

export function useAboutYouForm(profile: Profile) {
  const [birthDate, setBirthDate] = useState<string | null>(profile.birthDate);
  const [birthComplete, setBirthComplete] = useState(profile.birthDate !== null);
  const [sex, setSex] = useState<Sex | null>(profile.sex);
  const [submitted, setSubmitted] = useState(false);
  const errors = {
    birthDate:
      birthDate === null
        ? submitted || birthComplete ? (birthComplete ? 'That date does not exist' : 'Add your date of birth') : null
        : firstError(birthDateSchema.safeParse(birthDate)),
    sex: sex === null && submitted ? 'Choose one' : null,
  };
  return {
    birthDate, sex, setSex, errors,
    setBirthDate: (iso: string | null, complete: boolean) => { setBirthDate(iso); setBirthComplete(complete); },
    values: birthDate !== null && sex !== null && !errors.birthDate ? { birthDate, sex } : null,
    dirty: birthDate !== profile.birthDate || sex !== profile.sex,
    submit: () => setSubmitted(true),
  };
}
export type AboutYouForm = ReturnType<typeof useAboutYouForm>;

export function AboutYouFields({ form }: { form: AboutYouForm }) {
  const age = form.birthDate && !form.errors.birthDate ? ageOnDay(form.birthDate, deviceDay(new Date())) : null;
  return (
    <FieldStack>
      <DateField label="Date of birth" value={form.birthDate} onChange={form.setBirthDate} error={form.errors.birthDate} right={age === null ? null : <Label tone="ink">{`${age} years`}</Label>} />
      <SelectField label="Sex" about="Used for calorie and strength estimates." value={form.sex} options={SEX_OPTIONS} onChange={form.setSex} error={form.errors.sex} />
    </FieldStack>
  );
}

// ── The first weight and height (onboarding; later ones are body measurements) ────────────────

export function useFirstMeasurementsForm(profile: Profile) {
  const [statureM, setStatureM] = useState<number | null>(profile.statureM);
  const [bodyMassKg, setBodyMassKg] = useState<number | null>(profile.bodyMassKg);
  const [submitted, setSubmitted] = useState(false);
  const errors = {
    statureM: measureError(statureM, statureSchema, 'Add your height', submitted),
    bodyMassKg: measureError(bodyMassKg, bodyMassSchema, 'Add your weight', submitted),
  };
  return {
    statureM, setStatureM, bodyMassKg, setBodyMassKg, errors,
    values: statureM !== null && bodyMassKg !== null && !errors.statureM && !errors.bodyMassKg ? { statureM, bodyMassKg } : null,
    submit: () => setSubmitted(true),
  };
}
export type FirstMeasurementsForm = ReturnType<typeof useFirstMeasurementsForm>;

export function FirstMeasurementsFields({ form, units }: { form: FirstMeasurementsForm; units: ResolvedUnits }) {
  const t = useTheme();
  const height = measurementUnit('height', units);
  const weight = measurementUnit('weight', units);
  return (
    <View style={{ gap: t.space.lg }}>
      <QuantityField key={`h-${height}`} label="Height" unit={height} valueSI={form.statureM} onChangeSI={form.setStatureM} error={form.errors.statureM} />
      <QuantityField key={`w-${weight}`} label="Weight" about="Used for bodyweight exercises like pull-ups and dips." unit={weight} valueSI={form.bodyMassKg} onChangeSI={form.setBodyMassKg} error={form.errors.bodyMassKg} />
    </View>
  );
}
