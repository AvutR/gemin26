import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const base = process.env.APP_URL || 'http://localhost:3000';
const cloud = process.env.CHECK_CLOUD === '1';
const initial = await fetch(base);
assert.equal(initial.status, 200);
assert.match(await initial.text(), /Voice-powered route decisions/);

const liveness = await fetch(new URL('/api/health', base));
assert.equal(liveness.status, 200);
assert.deepEqual(await liveness.json(), { status: 'ok' });
const storageHealth = await fetch(new URL('/api/health?check=storage', base));
assert.equal(storageHealth.status, 200);
assert.deepEqual(await storageHealth.json(), { status: 'ok', storage: cloud ? 'firestore' : 'local' });

const endpoint = new URL('/api/field', base);
const start = await fetch(endpoint);
assert.equal(start.status, 200);
const cookie = start.headers.getSetCookie()[0].split(';', 1)[0];
const bootstrap = await start.json();
assert.equal(bootstrap.cloudEnabled, cloud);
assert.deepEqual(bootstrap.entries.filter(entry => entry.scenario), []);
const request = (body, session = cookie) => fetch(endpoint, body === undefined ? {
  headers: { Cookie: session },
} : {
  method: 'POST',
  headers: { Cookie: session, 'x-routenote': '1', ...(body instanceof FormData ? {} : { 'content-type': 'application/json' }) },
  body: body instanceof FormData ? body : JSON.stringify(body),
});

const demoUrl = new URL('/api/field?view=voice&scenario=demo', base);
const demo = await fetch(demoUrl, { headers: { Cookie: cookie } });
assert.equal(demo.status, 200);
const sample = await demo.json();
assert.equal(sample.scenario, 'Chennai morning route');
assert.equal(sample.overdue, 1);
assert.equal(sample.open, 5);
assert.equal(sample.replenished, 2);
assert.equal(sample.priorities[0].outlet, 'Sri Murugan Stores');
assert.deepEqual((await (await request()).json()).entries, bootstrap.entries);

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
  form.set('scenario', scenario);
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
assert.equal((await (await request()).json()).entries.filter(entry => entry.scenario).length, 2);
assert.deepEqual((await (await request(undefined, '')).json()).entries.filter(entry => entry.scenario), []);
if (!cloud || process.env.CHECK_WORK_QUEUE === '1') {
  const entryId = randomUUID();
  const work = { id: entryId, pair: null, scenario: null, source: 'import', elapsedMs: 0, edits: null, extractionMs: null,
    visit: { outlet: 'Smoke Test Outlet', product: 'Cumin Water 330 ml', units: 8, followUp: '2028-02-29' } };
  const saved = await request(work);
  assert.equal(saved.status, 201);
  assert.equal((await saved.json()).followUpOn, work.visit.followUp);
  const other = (await request(undefined, '')).headers.getSetCookie()[0].split(';', 1)[0];
  const close = { action: 'replenished', entryId, source: 'manual' };
  if (!bootstrap.sharedQueue) assert.equal((await request(close, other)).status, 404);
  if (cloud) {
    const audio = await readFile(new URL('../public/field/tanglish.mp3', import.meta.url));
    const update = new FormData();
    update.set('audio', new Blob([audio], { type: 'audio/mpeg' }), 'stockout-request.mp3');
    update.set('entryId', entryId);
    const draft = await request(update);
    assert.equal(draft.status, 200);
    assert.equal((await draft.json()).fullyReplenished, false, 'A replenishment request must not be interpreted as proof of delivery');
  }
  const tracking = new URL('/api/field?view=voice&outlet=smoke%20test%20outlet&product=Cumin%20Water%20330%20ml', base);
  const tracked = await (await fetch(tracking, { headers: { Cookie: cookie } })).json();
  assert.ok(tracked.matches.some(row => row.id === entryId && row.status === 'pending'));
  if (!bootstrap.sharedQueue) {
    const unshared = await (await fetch(tracking, { headers: { Cookie: other } })).json();
    assert.equal(unshared.count, 0);
  }
  const active = (await (await request()).json()).entries.find(entry => entry.id === entryId);
  assert.equal(active.outcome, undefined);
  const [first, retry] = await Promise.all([request(close), request(close)]);
  assert.equal(first.status, 200);
  assert.equal(retry.status, 200);
  const outcome = await first.json();
  assert.deepEqual(await retry.json(), outcome);
  const refreshed = (await (await request()).json()).entries.find(entry => entry.id === entryId);
  assert.deepEqual(refreshed.outcome, outcome);
}
console.log(`RouteNote ${cloud ? 'cloud' : 'key-free'} smoke passed.`);
