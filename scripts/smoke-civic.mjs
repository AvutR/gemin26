import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const base = process.env.APP_URL || 'http://localhost:3000';

function client() {
  const cookies = new Map();
  return async (path, body, expected = 200) => {
    const res = await fetch(base + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Cookie: Array.from(cookies, ([key, value]) => key + '=' + value).join('; '),
        ...(body instanceof FormData ? {} : {'Content-Type':'application/json'}),
      },
      body: body === undefined || body instanceof FormData ? body : JSON.stringify(body),
    });
    for (const header of res.headers.getSetCookie()) {
      const token = header.split(';')[0];
      const index = token.indexOf('=');
      cookies.set(token.slice(0,index), token.slice(index+1));
    }
    assert.equal(res.status, expected, path + ' returned ' + res.status);
    return res.headers.get('content-type')?.includes('application/json') ? res.json() : res.arrayBuffer();
  };
}

const citizen = client();
const stranger = client();
const initial = await citizen('bootstrap');
assert.equal(initial.demo,true,'Use a local running demo instance');
assert.equal(initial.ai,false,'Use the key-free configuration for this test');
await stranger('bootstrap');
const input = {
  transcript:'A tree branch is hanging over live wires with sparks.', language:'en',
  district:'Coimbatore', location:'Demo north entrance', duration:'Since this morning',
};
const {analysis,route} = await citizen('analyze',{input,optIn:false});
assert.equal(analysis.category,'Electricity');
assert.equal(analysis.priority,'Urgent');
assert.equal(route.channel,'demo');
const creation = {input:{...input,location:''},analysis,requestId:randomUUID()};
const {id} = await citizen('create',creation);
assert.equal((await citizen('create',creation)).id,id);
await citizen('dispatch/'+id,{},400);
await citizen('draft/'+id,{input,analysis});
await stranger('officer/'+id,{status:'Resolved'},403);

const file = new FormData();
file.set('file',new File([Buffer.from('%PDF-1.4\n% Smoke test payload\n')],'test.pdf',{type:'application/pdf'}));
await citizen('media/'+id,file);
const saved = (await citizen('bootstrap')).reports.find(report=>report.id===id);
assert.equal(saved.media.length,1);
const mediaPath='media/'+id+'/'+saved.media[0].id;
assert.ok((await citizen(mediaPath)).byteLength>0);
await stranger(mediaPath,undefined,404);
await citizen('dispatch/'+id,{});
await citizen('dispatch/'+id,{});

await citizen('role',{role:'officer'});
await citizen('officer/'+id,{status:'Resolved',message:'Too early'},409);
await citizen('officer/'+id,{status:'Assigned',assignee:'Test team'});
await citizen('officer/'+id,{status:'In progress'});
await citizen('officer/'+id,{message:'Private test note',internal:true});
await citizen('officer/'+id,{status:'Resolved',message:'Sample issue resolved.'});
await citizen('role',{role:'citizen'});
await citizen('citizen/'+id,{command:'Confirm resolution'});
let report=(await citizen('bootstrap')).reports.find(item=>item.id===id);
assert.equal(report.confirmed,true);
assert.ok(!report.events.some(event=>event.internal||event.text==='Private test note'));
assert.equal(report.events.filter(event=>event.status==='Dispatched').length,1);
await citizen('citizen/'+id,{command:'Reopen'});
report=(await citizen('bootstrap')).reports.find(item=>item.id===id);
assert.equal(report.status,'Reopened');
assert.equal(report.confirmed,false);
assert.ok(!(await stranger('bootstrap')).reports.some(item=>item.id===id));
console.log('Key-free citizen-to-resolution smoke test passed:',id);
