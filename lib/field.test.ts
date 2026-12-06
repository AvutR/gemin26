import assert from 'node:assert/strict';
import { test } from 'node:test';
import { confirmedFullDelivery, followUpDate, matchesStockout, median, pairedResults, replenishmentScorecard, scenarios, score, submissionSchema, visitSchema, voiceQueueContext, type Entry } from './field';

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

test('scorecard includes overdue open stockouts and excludes current-day and fixture entries', () => {
  const work = { ...entry, scenario: null, savedAt: '2026-12-02T09:00:00Z', followUpOn: '2026-12-03' };
  const outcome = { id: work.id, entryId: work.id, action: 'replenished' as const, source: 'manual' as const };
  const result = replenishmentScorecard([
    { ...work, outcome: { ...outcome, savedAt: '2026-12-03T18:29:59Z' } },
    { ...work, outcome: { ...outcome, savedAt: '2026-12-03T18:30:00Z' } },
    work,
    { ...work, followUpOn: '2026-12-04' },
    { ...work, followUpOn: '2026-11-19' },
    { ...work, scenario: 'tanglish' },
  ], '2026-12-04T00:00:00Z');
  assert.deepEqual(result, { due: 3, onTime: 1, medianTurnaroundMs: 120_599_500 });
  assert.deepEqual(replenishmentScorecard([], '2026-12-04T00:00:00Z'), { due: 0, onTime: 0, medianTurnaroundMs: null });
});

test('a voice draft cannot override a partial quantity or conflicting delivery details', () => {
  const full = { explicitlyComplete: true, conflictingDetails: false, deliveredUnits: 24 };
  assert.equal(confirmedFullDelivery(full, 24), true);
  assert.equal(confirmedFullDelivery({ ...full, deliveredUnits: null }, 24), true);
  assert.equal(confirmedFullDelivery({ ...full, deliveredUnits: 23 }, 24), false);
  assert.equal(confirmedFullDelivery({ ...full, conflictingDetails: true }, 24), false);
  assert.equal(confirmedFullDelivery({ ...full, explicitlyComplete: false }, 24), false);
});

test('an exact India follow-up date survives retries while fixtures use relative options', () => {
  const exact = { ...visit, followUp: '2028-02-29' };
  assert.equal(visitSchema.safeParse(exact).success, true);
  assert.equal(visitSchema.safeParse({ ...exact, followUp: '2027-02-29' }).success, false);
  assert.equal(followUpDate('2028-03-01T01:00:00Z', exact.followUp), exact.followUp);
  const id = 'ffaebe12-5f0d-4f61-a7ee-122d44c131a2';
  assert.equal(submissionSchema.safeParse({ ...entry, id, pair: id, visit: exact }).success, false);
  assert.equal(submissionSchema.safeParse({ ...entry, id, pair: null, scenario: null, visit: exact }).success, true);
});

test('queue search matches words across outlet and product in any order', () => {
  assert.equal(matchesStockout(visit, ' 250   MURUGAN '), true);
  assert.equal(matchesStockout(visit, 'murugan mango'), false);
  assert.equal(matchesStockout(visit, ' '), true);
});

test('voice context uses only prioritized due operational stockouts', () => {
  const work = { ...entry, scenario: null, followUpOn: '2026-12-04' };
  const closed = { ...work, outcome: { id: work.id, entryId: work.id, action: 'replenished' as const, source: 'manual' as const, savedAt: work.savedAt } };
  const result = voiceQueueContext([
    work, { ...work, visit: { ...work.visit, units: 80 } },
    { ...work, followUpOn: '2026-12-03' }, { ...work, followUpOn: '2026-12-06' }, closed, entry,
  ], '2026-12-04T00:00:00Z');
  assert.equal(result.open, 4);
  assert.equal(result.dueToday, 2);
  assert.equal(result.overdue, 1);
  assert.deepEqual(result.priorities.map(row => [row.reference, row.units]), [['Q1', 24], ['Q2', 80], ['Q3', 24]]);
});
