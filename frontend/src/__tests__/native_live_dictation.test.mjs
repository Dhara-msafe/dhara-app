import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinHeard, volumeToDb } from '../voice/nativeLiveDictationCore.ts';

test('joinHeard keeps earlier rounds, finals and in-progress words in order', () => {
  assert.equal(joinHeard('hey how', ' are you ', 'doing'), 'hey how are you doing');
  assert.equal(joinHeard('', '', ''), '');
});

test('volumeToDb maps -2..10 onto the voice sheet scale', () => {
  assert.equal(volumeToDb(-2), -60);
  assert.equal(volumeToDb(10), 0);
  assert.equal(volumeToDb(99), 0);
});
