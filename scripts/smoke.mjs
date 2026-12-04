import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const base = process.env.APP_URL || 'http://localhost:3000';
const cloud = process.env.CHECK_CLOUD === '1';
const initial = await fetch(base);
assert.equal(initial.status, 200);
assert.match(await initial.text(), /Log a shelf stockout/);

const endpoint = new URL('/api/field', base);
const start = await fetch(endpoint);
assert.equal(start.status, 200);
const cookie = start.headers.getSetCookie()[0].split(';', 1)[0];
const bootstrap = await start.json();
assert.equal(bootstrap.cloudEnabled, cloud);
assert.deepEqual(bootstrap.entries, []);
const request = (body, session = cookie) => fetch(endpoint, body === undefined ? {
  headers: { Cookie: session },
} : {
  method: 'POST',
  headers: { Cookie: session, 'x-routenote': '1', ...(body instanceof FormData ? {} : { 'content-type': 'application/json' }) },
  body: body instanceof FormData ? body : JSON.stringify(body),
});

const cases = [
  { scenario: 'tanglish', visit: { outlet: 'Sri Murugan Stores', product: 'Lime Soda 250 ml', units: 24, followUp: 'Tomorrow' } },
  { scenario: 'hinglish', visit: { outlet: 'Gupta Kirana', product: 'Orange Drink 500 ml', units: 12, followUp: 'In two days' } },
];
for (const { scenario, visit } of cases) {
  const clip = new URL(`/field/${scenario}.mp3`, base);
  const response = await fetch(clip);
  assert.equal(response.status, 200);
  const audio = await readFile(new URL(`../public/field/${scenario}.mp3`, import.meta.url));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), audio);
  const form = new FormData();
  form.set('audio', new Blob([audio], { type: 'audio/mpeg' }), `${scenario}.mp3`);
  const extraction = await request(form);
  const result = await extraction.json();
  assert.equal(extraction.status, cloud ? 200 : 503, JSON.stringify(result));
  if (cloud) {
    const { transcript, ...fields } = result.draft;
    assert.ok(transcript.trim());
    const correct = Object.keys(visit).filter(field => fields[field] === visit[field]).length;
    console.log(`${scenario}: ${correct}/4 fields before review; extraction ${result.extractionMs} ms`);
    assert.equal(correct, 4, `${scenario} extraction differs: ${JSON.stringify(fields)}`);
  }
  const record = { id: randomUUID(), pair: randomUUID(), scenario, source: 'manual', elapsedMs: 2000, edits: null, extractionMs: null, visit };
  assert.equal((await request(record, '')).status, 403);
  assert.equal((await request({ ...record, visit: { ...visit, units: 0 } })).status, 400);
  const write = await request(record);
  assert.equal(write.status, 201);
  const saved = await write.json();
  assert.equal(saved.correct, 4);
  assert.match(saved.followUpOn, /^\d{4}-\d{2}-\d{2}$/);
  const retry = await request({ ...record, elapsedMs: 9000 });
  assert.deepEqual(await retry.json(), saved);
}
assert.equal((await (await request()).json()).entries.length, 2);
assert.deepEqual((await (await request(undefined, '')).json()).entries, []);
console.log(`RouteNote ${cloud ? 'cloud' : 'key-free'} smoke passed.`);
