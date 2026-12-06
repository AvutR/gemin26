import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('muted mic emits no data and flushing preserves the partial PCM frame before the end marker', async () => {
  const outputs = [];
  let Processor;
  runInNewContext(await readFile(new URL('../public/field/live-mic.js', import.meta.url), 'utf8'), {
    sampleRate: 48000,
    AudioWorkletProcessor: class {
      port = { postMessage: value => outputs.push(value) };
    },
    registerProcessor: (_, implementation) => { Processor = implementation; },
  });
  const capture = new Processor();
  const input = [[new Float32Array(1500).fill(0.5)]];
  capture.process(input);
  assert.equal(outputs.length, 0);
  capture.port.onmessage({ data: 'start' });
  capture.process(input);
  assert.equal(outputs.length, 0);
  capture.port.onmessage({ data: 'stop' });
  assert.equal(outputs[0].byteLength, 1000);
  assert.equal(new DataView(outputs[0]).getInt16(0, true), 16383);
  assert.equal(outputs[1], 'flushed');
  capture.process(input);
  assert.equal(outputs.length, 2);
});
