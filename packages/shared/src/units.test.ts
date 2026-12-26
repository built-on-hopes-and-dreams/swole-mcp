import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSI, joinToSI, resolveUnits, splitSI, toSI, fromSI, unitPrefsSchema } from './units.ts';
import { measurementUnit } from './body.ts';
import { effectiveLoadKg } from './metrics.ts';
import { ageOnDay, onboardingStep, usernameSchema } from './profile.ts';
import { updateProfile } from './commands/profile.ts';

const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('linear + affine round trips', () => {
  close(toSI('lb', 1), 0.45359237);
  close(fromSI('lb', toSI('lb', 225)), 225);
  close(toSI('c', 0), 273.15);
  close(toSI('f', 212), 373.15);
  close(fromSI('f', 273.15), 32);
});

test('compound units split, carry and join', () => {
  assert.deepEqual(splitSI('ft_in', joinToSI('ft_in', [5, 11])), [5, 11]);
  assert.deepEqual(splitSI('ft_in', 1.8287), [6, 0]); // 5ft 11.996in rounds up and carries
  assert.deepEqual(splitSI('st_lb', joinToSI('st_lb', [12, 6.5])), [12, 6.5]);
  assert.equal(formatSI('clock', 3900), '1:05:00');
  assert.equal(formatSI('clock', 95), '1:35');
  assert.equal(formatSI('min_per_km', 0.33), '5:30 min/km');
  assert.equal(formatSI('ft_in', 1.8034), '5 ft 11 in');
  assert.equal(formatSI('kg', 82.5), '82.5 kg');
});

test('unit prefs resolve per system; custom names every quantity, never filled in', () => {
  // A height is a body measurement: the same unit as the rest, read as feet and inches where that is inches.
  assert.equal(measurementUnit('height', resolveUnits({ system: 'imperial', custom: {} })), 'ft_in');
  assert.equal(measurementUnit('waist_navel', resolveUnits({ system: 'imperial', custom: {} })), 'in');
  assert.equal(measurementUnit('height', resolveUnits(null)), 'cm');
  assert.equal(measurementUnit('weight', resolveUnits(null)), 'kg');
  const full = { ...resolveUnits({ system: 'metric', custom: {} }), load: 'lb' };
  const r = resolveUnits(unitPrefsSchema.parse({ system: 'custom', custom: full }));
  assert.equal(r.load, 'lb');
  assert.equal(r.body_mass, 'kg');
  assert.equal(resolveUnits(null).distance, 'km');
  assert.equal(unitPrefsSchema.safeParse({ system: 'custom', custom: { load: 'lb' } }).success, false);
  assert.equal(unitPrefsSchema.safeParse({ system: 'custom', custom: { ...full, load: 'km' } }).success, false);
});

test('assistance reduces effective load; added increases it', () => {
  assert.equal(effectiveLoadKg({ assistance: 20 }, { bodyFraction: 1, bodyMassKg: 80 }), 60);
  assert.equal(effectiveLoadKg({ added_load: 20 }, { bodyFraction: 1, bodyMassKg: 80 }), 100);
  assert.equal(effectiveLoadKg({ load: 100 }, { bodyFraction: 0, bodyMassKg: null }), 100);
  assert.equal(effectiveLoadKg({}, { bodyFraction: 1, bodyMassKg: null }), null);
  assert.equal(effectiveLoadKg({ assistance: 120 }, { bodyFraction: 1, bodyMassKg: 80 }), 0);
});

test('profile rules', () => {
  assert.equal(usernameSchema.parse('  Iron_Mike '), 'iron_mike');
  assert.equal(usernameSchema.safeParse('1abc').success, false);
  assert.equal(usernameSchema.safeParse('ab').success, false);
  assert.equal(ageOnDay('2000-06-15', '2026-06-14'), 25);
  assert.equal(ageOnDay('2000-06-15', '2026-06-15'), 26);
  assert.equal(ageOnDay('2000-02-29', '2027-02-28'), 26);
  assert.equal(updateProfile.input.safeParse({ birthDate: '2020-01-01' }).success, false);
  assert.equal(updateProfile.input.safeParse({ email: 'x@y.z' }).success, false); // strict
  const base = { username: null, displayName: null, avatarUrl: null, birthDate: null, sex: null, statureM: null, bodyMassKg: null, units: null, onboardedAt: null };
  assert.equal(onboardingStep(base), 'basics');
  assert.equal(onboardingStep({ ...base, username: 'a', displayName: 'A' }), 'units');
  assert.equal(onboardingStep({ ...base, username: 'a', displayName: 'A', units: { system: 'metric', custom: {} } }), 'body');
});

test('a load reads as it was typed, down to the smallest plates; one from another unit is rounded', () => {
  assert.equal(formatSI('kg', 61.25, true), '61.25 kg');
  assert.deepEqual(splitSI('kg', 1.25, true), [1.25]);
  assert.equal(formatSI('kg', joinToSI('lb', [135]), true), '61.2 kg');
  assert.equal(formatSI('lb', joinToSI('lb', [2.25]), true), '2.25 lb');
  assert.equal(formatSI('kg', 80, true), '80 kg');
  assert.equal(formatSI('kg', 0.49), '0.5 kg', 'worked out: a rate, a trend');
});
