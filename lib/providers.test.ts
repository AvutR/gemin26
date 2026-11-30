import assert from 'node:assert/strict';
import {test} from 'node:test';
import {extractSpokenDetails,transcribe} from './providers';

test('cloud transcription sends a Tamil and English language hint and preserves the transcript',async t=>{
  const oldKey=process.env.AI_API_KEY;
  const oldModel=process.env.AI_TRANSCRIBE_MODEL;
  process.env.AI_API_KEY='test-key';
  process.env.AI_TRANSCRIBE_MODEL='gpt-transcribe';
  t.after(()=>{
    if(oldKey===undefined)delete process.env.AI_API_KEY;else process.env.AI_API_KEY=oldKey;
    if(oldModel===undefined)delete process.env.AI_TRANSCRIBE_MODEL;else process.env.AI_TRANSCRIBE_MODEL=oldModel;
  });
  const transcript='மதுரையில், bus stop பக்கத்துல street light வேலை செய்யல, three days.';
  t.mock.method(globalThis,'fetch',async (url:string,options:RequestInit)=>{
    if(url.endsWith('/audio/transcriptions')) {
      assert.ok(options.body instanceof FormData);
      assert.deepEqual(options.body.getAll('languages[]'),['ta','en']);
      assert.equal(options.body.get('language'),null);
      assert.ok(options.body.get('file') instanceof File);
      return Response.json({text:transcript});
    }
    assert.ok(url.endsWith('/chat/completions'));
    assert.match(String(options.body),/மதுரையில்/);
    return Response.json({choices:[{message:{content:JSON.stringify({location:'bus stop',duration:'three days',category:'Street lighting'})}}]});
  });
  const text=await transcribe(new File(['test'],'recording.webm',{type:'audio/webm'}),'ta');
  assert.equal(text,transcript);
  assert.deepEqual(await extractSpokenDetails(text,'ta',true),{district:'Madurai',location:'bus stop',duration:'three days',category:'Street lighting'});
});
