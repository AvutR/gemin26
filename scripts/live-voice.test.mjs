import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { WebSocket, WebSocketServer } from 'ws';
import { attachLiveVoice } from './live-voice.mjs';

test('live relay forwards PCM and captions without granting the browser upstream credentials', { timeout: 5000 }, async t => {
  const oldProject = process.env.GOOGLE_CLOUD_PROJECT;
  process.env.GOOGLE_CLOUD_PROJECT = 'relay-test';
  const fake = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await once(fake, 'listening');
  const server = createServer();
  attachLiveVoice(server, (_, socket) => socket.destroy(), async (cookie, scenario, query) => {
    assert.match(cookie, /routenote_session=/);
    assert.ok(['demo', 'work'].includes(scenario));
    if (query) {
      const match = { id: 'known-entry', outlet: query.outlet, product: 'Lime Soda', status: 'pending' };
      return query.outlet === 'Ambiguous Market'
        ? { count: 2, pendingCount: 2, uniquePending: null, matches: [match, { ...match, id: 'other' }] }
        : { count: 2, pendingCount: 1, uniquePending: match, matches: [match, { ...match, id: 'old', status: 'replenished' }] };
    }
    return { dueToday: 3, priorities: [{ reference: 'Q1', outlet: 'Known Market' }] };
  }, async () => ({
    upstream: new WebSocket(`ws://127.0.0.1:${fake.address().port}`), model: 'gemini-live-test',
  }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = `127.0.0.1:${server.address().port}`;
  const cookie = 'routenote_session=5dbd86cc-08fe-4e77-9473-961ab8cc5a70';
  const client = new WebSocket(`ws://${host}/api/field/live`, { headers: { Origin: `http://${host}`, Cookie: cookie } });
  t.after(async () => {
    const closed = once(client, 'close');
    client.close();
    await closed;
    for (const peer of fake.clients) peer.terminate();
    fake.close();
    server.close();
    if (oldProject === undefined) delete process.env.GOOGLE_CLOUD_PROJECT;
    else process.env.GOOGLE_CLOUD_PROJECT = oldProject;
  });
  await once(client, 'open');
  const connection = once(fake, 'connection');
  client.send(JSON.stringify({ type: 'start', scenario: 'demo', queue: { dueToday: 900, outlet: 'PRIVATE LABEL' } }));
  const [gemini] = await connection;
  const [setupFrame] = await once(gemini, 'message');
  const { setup } = JSON.parse(setupFrame);
  assert.equal(setup.tools, undefined);
  assert.equal(setup.realtimeInputConfig.automaticActivityDetection.disabled, false);
  assert.match(setup.systemInstruction.parts[0].text, /"dueToday":3/);
  assert.doesNotMatch(setup.systemInstruction.parts[0].text, /PRIVATE LABEL/);

  const ready = once(client, 'message');
  gemini.send(JSON.stringify({ setupComplete: {} }));
  const readyMessage = JSON.parse((await ready)[0]);
  assert.equal(readyMessage.type, 'ready');
  assert.equal(readyMessage.evidence.queue.priorities[0].outlet, 'Known Market');
  assert.equal(readyMessage.evidence.playbook[0].reference, 'P1');
  const pcm = once(gemini, 'message');
  client.send(Buffer.from([0, 0, 1, 0]));
  assert.deepEqual(JSON.parse((await pcm)[0]), {
    realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: 'AAABAA==' } },
  });
  const caption = once(client, 'message');
  gemini.send(JSON.stringify({ serverContent: { outputTranscription: { text: 'Three stockouts are due.' } } }));
  assert.deepEqual(JSON.parse((await caption)[0]), { type: 'insight', text: 'Three stockouts are due.' });

  const work = new WebSocket(`ws://${host}/api/field/live`, { headers: { Origin: `http://${host}`, Cookie: cookie } });
  t.after(() => work.terminate());
  await once(work, 'open');
  const nextGemini = once(fake, 'connection');
  work.send(JSON.stringify({ type: 'start', scenario: 'work' }));
  const [workGemini] = await nextGemini;
  const [workSetup] = await once(workGemini, 'message');
  assert.equal(JSON.parse(workSetup).setup.tools[0].functionDeclarations[0].name, 'prepare_stockout_draft');
  const workReady = once(work, 'message');
  workGemini.send(JSON.stringify({ setupComplete: {} }));
  await workReady;
  const draftMessage = once(work, 'message');
  const result = once(workGemini, 'message');
  workGemini.send(JSON.stringify({ toolCall: { functionCalls: [{
    id: 'draft-1', name: 'prepare_stockout_draft', args: { outlet: 'Test Store', units: 24 },
  }] } }));
  assert.deepEqual(JSON.parse((await draftMessage)[0]), { type: 'draft', id: 'draft-1', draft: { outlet: 'Test Store', units: 24 } });
  assert.deepEqual(JSON.parse((await result)[0]).toolResponse.functionResponses[0].response, { status: 'draft_ready_for_review', saved: false });
  const invalidResult = once(workGemini, 'message');
  workGemini.send(JSON.stringify({ toolCall: { functionCalls: [{
    id: 'draft-2', name: 'prepare_stockout_draft', args: { units: -25 },
  }] } }));
  assert.equal(JSON.parse((await invalidResult)[0]).toolResponse.functionResponses[0].response.status, 'draft_unavailable');
  const sendTool = (id, name, outlet) => {
    workGemini.send(JSON.stringify({ toolCall: { functionCalls: [{ id, name, args: { outlet } }] } }));
  };
  const lookupResult = once(workGemini, 'message');
  sendTool('track-1', 'track_stockout', 'Known Market');
  const lookup = JSON.parse((await lookupResult)[0]).toolResponse.functionResponses[0].response;
  assert.equal(lookup.pendingCount, 1);
  assert.equal(lookup.matches[1].status, 'replenished');
  assert.equal(lookup.matches[0].id, undefined);
  const closure = once(work, 'message');
  const closureResult = once(workGemini, 'message');
  sendTool('close-1', 'prepare_stockout_closure', 'Known Market');
  assert.equal(JSON.parse((await closure)[0]).entryId, 'known-entry');
  assert.deepEqual(JSON.parse((await closureResult)[0]).toolResponse.functionResponses[0].response,
    { status: 'closure_ready_for_review', saved: false });
  const ambiguousResult = once(workGemini, 'message');
  sendTool('close-2', 'prepare_stockout_closure', 'Ambiguous Market');
  assert.equal(JSON.parse((await ambiguousResult)[0]).toolResponse.functionResponses[0].response.status, 'ambiguous');
  work.close();

  const rejected = await new Promise(resolve => {
    const outsider = new WebSocket(`ws://${host}/api/field/live`, { headers: { Origin: 'https://elsewhere.example', Cookie: cookie } });
    outsider.on('unexpected-response', (_, response) => { response.resume(); resolve(response.statusCode); });
  });
  assert.equal(rejected, 403);
});
