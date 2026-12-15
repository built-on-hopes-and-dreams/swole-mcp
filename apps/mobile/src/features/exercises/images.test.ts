import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseImagePath } from '@swole/shared';
import { exerciseImageUrl } from './images';

test('a catalogue photo is read from the public exercise-images bucket', () => {
  const path = exerciseImagePath('cat-3-4-sit-up', 'https://raw.githubusercontent.com/x/y/exercises/3_4_Sit-Up/0.jpg');
  assert.equal(path, 'cat-3-4-sit-up.jpg');
  assert.equal(exerciseImageUrl(path, 'https://abc.supabase.co/'), 'https://abc.supabase.co/storage/v1/object/public/exercise-images/cat-3-4-sit-up.jpg');
  assert.equal(exerciseImageUrl(null, 'https://abc.supabase.co'), null);
  assert.throws(() => exerciseImagePath('cat-x', 'https://example.com/a.gif'));
});
