import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followUpDate, median, pairedResults, scenarios, score, type Entry } from './field';

const visit = scenarios.tanglish.expected;
const entry: Entry = {
  id: 'manual', source: 'manual', pair: 'pair', scenario: 'tanglish', visit, elapsedMs: 20_000,
  edits: null, extractionMs: null, savedAt: '2026-12-04T00:00:00Z', followUpOn: '2026-12-05', correct: 4,
};

test('paired savings require a correct manual run and a correct live extraction on the same scenario', () => {
  const voice = { ...entry, id: 'voice', source: 'vertex' as const, elapsedMs: 14_000 };
  assert.deepEqual(pairedResults([entry, voice]), [{ savedMs: 6000, percent: 30 }]);
  for (const invalid of [
    { ...voice, source: 'rehearsal' as const }, { ...voice, source: 'fallback' as const },
    { ...voice, correct: 3 }, { ...voice, scenario: 'hinglish' as const }, { ...voice, pair: 'other' },
  ]) assert.deepEqual(pairedResults([entry, invalid]), []);
  assert.equal(pairedResults([entry, { ...voice, elapsedMs: 21_000 }])[0].savedMs, -1000);
});

test('the stockout score compares every saved field and the median has no synthetic baseline', () => {
  assert.equal(score(visit, 'tanglish'), 4);
  assert.equal(score({ ...visit, units: 12 }, 'tanglish'), 3);
  assert.equal(score(visit, null), null);
  assert.equal(median([]), null);
  assert.equal(median([10, -4, 2, 6]), 4);
});

test('follow-up dates use the rep’s India calendar day across midnight and month boundaries', () => {
  assert.equal(followUpDate('2026-12-31T18:29:59Z', 'Tomorrow'), '2027-01-01');
  assert.equal(followUpDate('2026-12-31T18:30:00Z', 'In two days'), '2027-01-03');
});
