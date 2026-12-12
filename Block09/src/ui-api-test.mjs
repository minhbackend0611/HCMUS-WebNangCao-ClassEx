import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
const base='http://127.0.0.1:'+(process.env.PORT||4900);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function state(){return (await fetch(base+'/api/state')).json()}
async function until(fn){for(let n=0;n<900;n++){if(await fn())return;await sleep(100)}throw Error('API test timeout')}
async function post(path,body={}){const r=await fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert.ok(r.ok,path+' HTTP '+r.status);return r.json()}
const results=[];
for(const id of ['F4','F5','F6','F7','F8','F10','H0']) {
 await post('scenarios/'+id,{guided:true});
 await until(async()=>['PAUSED','PASSED','FAILED'].includes((await state()).active?.status));
 let s=await state();
 if(s.active.status==='PAUSED') {
  const snap=s.active.snapshots.at(-1);
  assert.ok(snap.evidence.checks.length>0);
  assert.ok(snap.evidence.checks.every(c=>c.pass),JSON.stringify(snap.evidence.checks));
  if(id==='F4'){
   assert.equal(s.processes.relay.marker,'after_retryable_attempt_commit');
   assert.equal(s.processes.worker.status,'STOPPED');
   assert.deepEqual(snap.receiver.inbox.map(i=>i.status),['RECEIVED']);
   assert.equal(snap.receiver.video_summaries.length,0);
  }
  if(id==='F10')assert.ok(snap.requests.some(r=>r.status===404));
  await post('continue');
  await until(async()=>['PASSED','FAILED'].includes((await state()).active?.status));
  s=await state();
 }
 assert.equal(s.active.status,'PASSED',s.active.error);
 const final=s.active.snapshots.at(-1);
 assert.ok(final.evidence.checks.every(c=>c.pass));
 if(id==='F5')assert.equal(final.requests.filter(r=>r.status===401).length,4);
 if(id==='F6')assert.ok(final.requests.some(r=>r.status===409));
 if(id==='F8')assert.equal(final.evidence.attempts.filter(a=>a.round===1&&a.wait_ms!==null&&a.backoff_ok).length,3);
 assert.equal(s.evidence.phase,'live','Live view must not regrade historical tests');
 results.push({id,status:'PASSED',checks:final.evidence.checks.length});
 console.log(id,'UI API evidence PASS');
}
writeFileSync('evidence/ui-api-results.json',JSON.stringify({status:'PASSED',results,at:new Date().toISOString()},null,2));
