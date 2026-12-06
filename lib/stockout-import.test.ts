import assert from 'node:assert/strict';
import test from 'node:test';
import { previewImport, textRows } from './stockout-import';

const now = '2026-12-06T00:00:00Z';

test('Excel columns may be reordered and Excel dates preserve their calendar day', () => {
  const result = previewImport([
    ['Units', 'Follow-up', 'Outlet', 'Product'],
    [24, new Date('2026-12-07T00:00:00Z'), 'Nila Stores', 'Lime Soda'],
  ], now, true);
  assert.deepEqual(result, {
    visits: [{ outlet: 'Nila Stores', product: 'Lime Soda', units: 24, followUp: '2026-12-07' }], errors: [],
  });
});

test('pasted rows support pipes and tabs and identify duplicate or invalid rows', () => {
  const cells = textRows('Nila Stores | Lime Soda | 24 | tomorrow\nNila Stores\tLime Soda\t24\t2026-12-07\nBad | Quantity | -5 | Today');
  const result = previewImport(cells, now, false);
  assert.equal(result.visits.length, 1);
  assert.match(result.errors[0], /^Row 2: .*already/);
  assert.match(result.errors[1], /^Row 3:/);
});
