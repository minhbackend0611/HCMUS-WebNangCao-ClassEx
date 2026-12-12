import {readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

// Exercises the real renderer with saved PostgreSQL evidence. This is not a layout/browser test.
const source=readFileSync('public/app.js','utf8');
let count=0;
for(const page of ['app','dashboard']) {
 const html=readFileSync(page==='app'?'public/index.html':'public/dashboard.html','utf8');
 const elements=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{innerHTML:'',textContent:'',value:'live',style:{},classList:{add(){},remove(){}},addEventListener(){}}]));
 elements.set('continue',{disabled:true});
 const context=vm.createContext({console,Date,JSON,Set,Blob,URL,setTimeout(){},document:{body:{dataset:{page}},getElementById:id=>elements.get(id)||null,querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}},EventSource:class {constructor(){context.stream=this}}});
 vm.runInContext(source+'\n globalThis.testRender=render;globalThis.testSelect=(k)=>{viewKey=k;render(current,true)};',context);
 for(const id of ['H0','F1','F2','F3','F4','F5','F6','F7','F8','F9','F10']) {
  const file=readdirSync('evidence').filter(f=>f.startsWith(id+'-')&&f.endsWith('.json')).sort((a,b)=>statSync('evidence/'+b).mtimeMs-statSync('evidence/'+a).mtimeMs).find(f=>JSON.parse(readFileSync('evidence/'+f,'utf8')).status==='PASSED');
  assert.ok(file,'No passing evidence for '+id);
  const active=JSON.parse(readFileSync('evidence/'+file,'utf8'));
  const final=active.snapshots.at(-1);
  const state={...final,active,processes:Object.fromEntries(['sender','relay','receiver','worker'].map(r=>[r,{status:'RUNNING',pid:123}])),logs:active.process_log||[]};
  context.testRender(state);
  for(let i=0;i<active.snapshots.length;i++) {
   context.testSelect(String(i));
   if(page==='dashboard'&&id==='F10'&&active.snapshots[i].evidence?.phase==='checkpoint') {
    assert.ok(elements.get('db-stages').innerHTML.includes('RECEIVED'));
    assert.ok(elements.get('db-stages').innerHTML.includes('Chưa có bản ghi trong video_summaries'));
   }
  }
  assert.ok(!elements.get('toast').textContent.startsWith('Không hiển thị'),'Renderer threw '+elements.get('toast').textContent);
  const rendered=[...elements.values()].map(e=>e.innerHTML||'').join('');
  assert.ok(!rendered.includes('&quot;event_id&quot;:'),'Raw payload leaked into UI');
  if(page==='dashboard') {
   assert.ok(elements.get('scenarios').innerHTML.includes('Chạy tình huống'),'Missing explicit run action');
   const renderedTables=elements.get('db-stages').innerHTML;
   for(const name of ['jobs','outbox','delivery_attempts','inbox','video_summaries'])assert.ok(renderedTables.includes('<h3>'+name+'</h3>'));
   for(const row of final.sender.jobs)assert.ok(renderedTables.includes(row.status));
   for(const row of final.sender.outbox)assert.ok(renderedTables.includes(row.status));
   for(const row of final.sender.delivery_attempts)assert.ok(renderedTables.includes(row.outcome));
   for(const row of final.receiver.inbox)assert.ok(renderedTables.includes(row.status));
   if(id==='F5')assert.ok(renderedTables.includes('Chưa có bản ghi trong inbox'));
   if(id==='F3')assert.ok(renderedTables.includes('UNKNOWN'));
   assert.ok(!html.includes('id="download"')&&!html.includes('id="manual-controls"')&&!html.includes('id="checks"'),'Removed controls reappeared');
  }
  count++;
 }
}
console.log('Renderer smoke PASS:',count,'page/scenario combinations; database status tables, checkpoints, no raw payload blocks.');
writeFileSync('evidence/render-results.json',JSON.stringify({status:'PASSED',combinations:count,browser_layout_verified:false,at:new Date().toISOString()},null,2));
